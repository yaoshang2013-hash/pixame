'use strict';

const storageKey = 'pixame.account-session.v1';
const menu = document.getElementById('main-menu');
const options = document.getElementById('account-options');
const playerLabel = document.getElementById('menu-player');
const roomInput = document.getElementById('menu-room');
const availableRooms = document.getElementById('available-rooms');
const play = document.getElementById('menu-play');
const login = document.getElementById('menu-login');
const logout = document.getElementById('menu-logout');
const retry = document.getElementById('menu-retry');
const message = document.getElementById('auth-message');
const form = document.getElementById('auth-form');
const submit = document.getElementById('auth-submit');
const switchButton = document.getElementById('auth-switch');
const username = document.getElementById('auth-username');
const password = document.getElementById('auth-password');
const roomPassword = document.getElementById('menu-room-password');
const roomPasswordRow = document.getElementById('room-password-row');
const joinRoomForm = document.getElementById('join-room-form');
const createRoomForm = document.getElementById('create-room-form');
const menuAd = document.getElementById('menu-ad');
const menuAdFrame = document.getElementById('menu-ad-frame');
const adViewport = window.matchMedia('(min-width: 776px) and (min-height: 600px)');
let adMarkup = null;
let adLoading = false;
let session = null;
let signingUp = false;
let busy = false;
let googleStarted = false;
const socket = io({autoConnect: false, query: {scope: 'menu'}});
const social = createSocialUI({
    socket,
    canOpen: () => !!session && !menu.hidden,
    prepareInput: () => {},
    currentRoom: null,
    joinRoom: room => {
        const url = new URL(location.href);
        url.searchParams.set('play', '1');
        url.searchParams.set('room', room);
        location.assign(url.href);
    },
    onDisconnect: () => {},
    onRenamed: name => {
        if (!session) return;
        try { saveSession({...session, username: name}); }
        catch (error) { console.error('Could not save updated name:', error); message.textContent = 'Could not save updated name locally.'; }
    }
});
window.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && social.isOpen()) {
        social.closeChat();
        event.preventDefault();
    } else if ((event.code === 'Enter' || event.code === 'KeyT') && !event.repeat &&
        event.target === document.body && session && !menu.hidden && !social.isOpen()) {
        event.preventDefault();
        social.openChat();
    }
});
socket.on('connect_error', error => { message.textContent = `Chat connection failed: ${error.message}`; });
socket.on('moderationAction', ({message: reason}) => {
    socket.disconnect();
    social.reset();
    session = null;
    localStorage.removeItem(storageKey);
    renderSession();
    message.textContent = reason;
});

const requestedRoom = new URLSearchParams(location.search).get('room');
if (requestedRoom) roomInput.value = requestedRoom;
menu.hidden = false;
options.hidden = true;

function updateMenuAd() {
    const home = menu.querySelector('[data-menu-section="home"]');
    const visible = adViewport.matches && !menu.hidden && !home.hidden;
    menuAd.hidden = !visible;
    if (!visible || menuAdFrame.hasAttribute('src')) return;
    if (adMarkup !== null) {
        menuAdFrame.src = `data:text/html;charset=utf-8,${encodeURIComponent(adMarkup)}`;
    } else if (!adLoading) {
        loadMenuAd();
    }
}

async function loadMenuAd() {
    adLoading = true;
    try {
        const response = await fetch('/menu-ad.html');
        if (!response.ok) throw new Error(`Advertisement template returned HTTP ${response.status}`);
        adMarkup = await response.text();
    } catch (error) {
        console.error('Could not load advertisement template:', error);
    } finally {
        adLoading = false;
    }
    if (adMarkup !== null) updateMenuAd();
}
adViewport.addEventListener('change', updateMenuAd);
updateMenuAd();

function showMenuSection(name) {
    menu.querySelectorAll('[data-menu-section]').forEach(section => {
        section.hidden = section.dataset.menuSection !== name;
    });
    updateMenuAd();
    if (name !== 'play') clearRoomPassword();
    message.textContent = '';
}

function clearRoomPassword() {
    roomPassword.value = '';
    roomPassword.required = false;
    roomPasswordRow.hidden = true;
}

menu.addEventListener('click', event => {
    const button = event.target.closest('button[data-menu-open]');
    if (button) showMenuSection(button.dataset.menuOpen);
});

function showMenu() {
    options.hidden = true;
    menu.hidden = false;
    showMenuSection('home');
    password.value = '';
    message.textContent = '';
    document.getElementById('social-panel').hidden = !socket.connected;
}

function renderSession() {
    playerLabel.textContent = session ? `${session.username} (${session.provider === 'guest' ? 'GUEST' : 'SIGNED IN'})` : 'Not connected';
    play.disabled = !session || busy;
    roomInput.disabled = busy;
    roomPassword.disabled = busy;
    document.getElementById('create-room-id').disabled = busy;
    createRoomForm.querySelector('button').disabled = !session || busy;
    login.hidden = !!session && session.provider !== 'guest';
    logout.hidden = !session || session.provider === 'guest';
}

function saveSession(payload) {
    const next = {token: payload.token, username: payload.username, provider: payload.provider};
    localStorage.setItem(storageKey, JSON.stringify(next));
    if (session?.token !== next.token) {
        socket.disconnect();
        social.reset();
        socket.auth = {token: next.token};
        socket.connect();
    }
    session = next;
    renderSession();
    refreshRooms(next.token);
}

async function requestJson(url, init) {
    const response = await fetch(url, init);
    const body = await response.json();
    if (!response.ok) {
        const error = new Error(body.error || 'Server request failed.');
        error.code = body.code;
        throw error;
    }
    return body;
}

async function refreshRooms(token) {
    try {
        const [publicRooms, ownRooms] = await Promise.all([
            requestJson('/api/rooms'),
            requestJson('/api/rooms/mine', {headers: {Authorization: `Bearer ${token}`}})
        ]);
        if (session?.token !== token) return;
        const combined = new Map([...publicRooms, ...ownRooms].map(room => [room.id, room]));
        availableRooms.replaceChildren(...Array.from(combined.values(), room =>
            new Option(`${room.id}${room.private ? ' (PRIVATE)' : room.requiresPassword ? ' (PASSWORD)' : ''}`, room.id)));
        renderSession();
    } catch (error) {
        if (session?.token !== token) return;
        console.error('Could not refresh rooms:', error);
        message.textContent = 'Could not refresh your room list.';
    }
}

async function enterRoom(id, create = false) {
    if (!session || busy) return;
    busy = true;
    message.textContent = '';
    renderSession();
    try {
        const room = await requestJson(create ? '/api/rooms/create' : '/api/rooms/join', {
            method: 'POST',
            headers: {'Content-Type': 'application/json', Authorization: `Bearer ${session.token}`},
            body: JSON.stringify(create ? {id} : roomPasswordRow.hidden ? {id} : {id, password: roomPassword.value})
        });
        clearRoomPassword();
        const url = new URL(location.href);
        url.searchParams.set('play', '1');
        url.searchParams.set('room', room.id);
        location.assign(url.href);
    } catch (error) {
        console.error('Could not enter room:', error);
        message.textContent = error.message;
        if (!create && (error.code === 'ROOM_PASSWORD_REQUIRED' || error.code === 'ROOM_PASSWORD_INCORRECT')) {
            roomPasswordRow.hidden = false;
            roomPassword.required = true;
        }
    } finally {
        busy = false;
        renderSession();
        if (!roomPasswordRow.hidden) roomPassword.focus();
    }
}

async function initialize() {
    busy = true;
    retry.hidden = true;
    renderSession();
    try {
        const saved = JSON.parse(localStorage.getItem(storageKey) || 'null');
        if (saved?.token) {
            const response = await fetch('/api/auth/session', {headers: {Authorization: `Bearer ${saved.token}`}});
            if (response.ok) {
                const payload = await response.json();
                saveSession({...payload, token: saved.token});
            } else if (response.status === 401) {
                localStorage.removeItem(storageKey);
                session = null;
            } else {
                throw new Error('Could not restore the player session.');
            }
        }
        if (!session) saveSession(await requestJson('/api/auth/guest', {method: 'POST'}));
        message.textContent = window.pixameRoomError || '';
        window.pixameRoomError = '';
    } catch (error) {
        console.error('Could not initialize player:', error);
        message.textContent = error.message;
        retry.hidden = false;
    } finally {
        busy = false;
        renderSession();
    }
}

retry.addEventListener('click', initialize);
document.getElementById('rename-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!session || busy) return;
    busy = true;
    renderSession();
    try {
        const result = await requestJson('/api/auth/rename', {
            method: 'POST',
            headers: {'Content-Type': 'application/json', Authorization: `Bearer ${session.token}`},
            body: JSON.stringify({username: document.getElementById('rename-name').value})
        });
        saveSession({...session, username: result.username});
        document.getElementById('rename-name').value = '';
        message.textContent = session.provider === 'password' ? 'Use the new name to sign in.' : 'Name changed.';
    } catch (error) {
        console.error('Could not change name:', error);
        message.textContent = error.message;
    } finally {
        busy = false;
        renderSession();
    }
});
login.addEventListener('click', () => {
    menu.hidden = true;
    options.hidden = false;
    updateMenuAd();
    social.closeChat();
    document.getElementById('social-panel').hidden = true;
    message.textContent = '';
    username.focus();
    if (!googleStarted) {
        googleStarted = true;
        initializeGoogle();
    }
});
document.getElementById('menu-back').addEventListener('click', showMenu);
roomInput.addEventListener('input', clearRoomPassword);
joinRoomForm.addEventListener('submit', event => {
    event.preventDefault();
    enterRoom(roomInput.value.trim());
});
createRoomForm.addEventListener('submit', event => {
    event.preventDefault();
    enterRoom(document.getElementById('create-room-id').value, true);
});
logout.addEventListener('click', async () => {
    if (!session || busy) return;
    busy = true;
    renderSession();
    try {
        await requestJson('/api/auth/logout', {method: 'POST', headers: {Authorization: `Bearer ${session.token}`}});
        localStorage.removeItem(storageKey);
        session = null;
        socket.disconnect();
        social.reset();
        showMenu();
    } catch (error) {
        console.error('Logout failed:', error);
        message.textContent = error.message;
        busy = false;
        renderSession();
        return;
    }
    busy = false;
    await initialize();
});

switchButton.addEventListener('click', () => {
    signingUp = !signingUp;
    document.getElementById('auth-title').textContent = signingUp ? 'CREATE ACCOUNT' : 'SIGN IN';
    document.getElementById('auth-description').textContent = signingUp
        ? 'Create a local server account.' : 'Sign in to your local server account.';
    submit.textContent = signingUp ? 'CREATE ACCOUNT' : 'SIGN IN';
    switchButton.textContent = signingUp ? 'Already have an account? Sign in' : 'Need an account? Sign up';
    password.autocomplete = signingUp ? 'new-password' : 'current-password';
    message.textContent = '';
});

async function finishLogin(payload, provider) {
    saveSession({...payload, provider});
    showMenu();
}

form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    submit.disabled = true;
    message.textContent = '';
    try {
        const payload = await requestJson(signingUp ? '/api/auth/signup' : '/api/auth/login', {
            method: 'POST', headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({username: username.value, password: password.value})
        });
        await finishLogin(payload, 'password');
    } catch (error) {
        message.textContent = error.message;
    } finally {
        busy = false;
        submit.disabled = false;
        renderSession();
    }
});

async function initializeGoogle() {
    try {
        const config = await requestJson('/api/auth/google-config');
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.onload = () => {
            google.accounts.id.initialize({
                client_id: config.clientId,
                callback: async ({credential}) => {
                    if (busy) return;
                    busy = true;
                    submit.disabled = true;
                    try {
                        const payload = await requestJson('/api/auth/google', {
                            method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({credential})
                        });
                        await finishLogin(payload, 'google');
                    } catch (error) {
                        message.textContent = error.message;
                    } finally {
                        busy = false;
                        submit.disabled = false;
                        renderSession();
                    }
                }
            });
            google.accounts.id.renderButton(document.getElementById('google-sign-in'), {theme: 'outline', size: 'large'});
        };
        script.onerror = () => { message.textContent = 'Google sign-in could not be loaded.'; };
        document.head.appendChild(script);
    } catch (error) {
        console.error('Failed to initialize Google sign-in:', error);
        message.textContent = error.message;
    }
}

initialize();
