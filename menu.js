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
const menuAds = [
    {container: document.getElementById('menu-ad'), frame: document.getElementById('menu-ad-frame'),
        viewport: window.matchMedia('(min-width: 776px) and (min-height: 600px)'), template: '/menu-ad.html', markup: null, loading: false},
    {container: document.getElementById('menu-square-ad'), frame: document.getElementById('menu-square-ad-frame'),
        viewport: window.matchMedia('(min-width: 1280px) and (min-height: 700px)'), template: '/menu-square-ad.html', markup: null, loading: false},
    {container: document.getElementById('menu-native-ad'), frame: document.getElementById('menu-native-ad-frame'),
        viewport: window.matchMedia('(min-width: 1600px) and (min-height: 700px)'), template: '/menu-native-ad.html', markup: null, loading: false}
];
let session = null;
let signingUp = false;
let busy = false;
let googleStarted = false;
let roomLists = {public: [], mine: []};
let roomListTab = 'public';
let roomListState = 'loading';
let roomListRequest = 0;
const socket = io({autoConnect: false, query: {scope: 'menu'}});
const social = createSocialUI({
    socket,
    chatEnabled: false,
    onSocialNotice: notice => { message.textContent = notice; },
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
menu.querySelector('.hub-sidebar').insertBefore(document.getElementById('social-panel'), menu.querySelector('.hub-account-actions'));
window.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape' && social.isOpen()) {
        social.closeChat();
        event.preventDefault();
    }
});
socket.on('connect_error', error => { message.textContent = `Chat connection failed: ${error.message}`; });
socket.on('moderationAction', ({message: reason}) => {
    socket.disconnect();
    social.reset();
    session = null;
    resetRoomList();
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
    for (const ad of menuAds) {
        const visible = ad.viewport.matches && !menu.hidden && !home.hidden;
        ad.container.hidden = !visible;
        if (!visible || ad.frame.hasAttribute('src')) continue;
        if (ad.markup !== null) {
            ad.frame.src = `data:text/html;charset=utf-8,${encodeURIComponent(ad.markup)}`;
        } else if (!ad.loading) {
            loadMenuAd(ad);
        }
    }
}

async function loadMenuAd(ad) {
    ad.loading = true;
    try {
        const response = await fetch(ad.template);
        if (!response.ok) throw new Error(`Advertisement template returned HTTP ${response.status}`);
        ad.markup = await response.text();
    } catch (error) {
        console.error(`Could not load advertisement template ${ad.template}:`, error);
    } finally {
        ad.loading = false;
    }
    if (ad.markup !== null) updateMenuAd();
}
menuAds.forEach(ad => ad.viewport.addEventListener('change', updateMenuAd));
updateMenuAd();

function showMenuSection(name) {
    menu.querySelectorAll('[data-menu-section]').forEach(section => {
        section.hidden = section.dataset.menuSection !== name;
    });
    updateMenuAd();
    if (name !== 'play') clearRoomPassword();
    message.textContent = '';
    document.getElementById('auth-screen').scrollTop = 0;
    if (name === 'play' && session) refreshRooms(session.token);
}

function clearRoomPassword() {
    roomPassword.value = '';
    roomPassword.required = false;
    roomPasswordRow.hidden = true;
}

menu.addEventListener('click', event => {
    const button = event.target.closest('button[data-menu-open]');
    if (button) {
        if (button.dataset.menuOpen === 'market') {
            setMarketView('discover');
            if (button.dataset.marketOpen) {
                marketSearch.value = '';
                setMarketFilter(button.dataset.marketOpen);
            }
        }
        showMenuSection(button.dataset.menuOpen);
    }
});

const marketSearch = document.getElementById('market-search');
let marketCategory = 'all';
function matchesMarketCard(card, category, query) {
    const text = `${card.dataset.hubTitle} ${card.dataset.hubDescription} ${card.dataset.marketCategory} ${card.textContent}`.toLowerCase();
    return (category === 'all' || card.dataset.marketCategory === category || card.dataset.marketAlias === category) &&
        text.includes(query.trim().toLowerCase());
}
function updateMarketResults() {
    const cards = [...menu.querySelectorAll('[data-market-category]')];
    let visible = 0;
    for (const card of cards) {
        card.hidden = !matchesMarketCard(card, marketCategory, marketSearch.value);
        if (!card.hidden) visible++;
    }
    document.getElementById('market-result-count').textContent = `${visible} ${visible === 1 ? 'RESOURCE' : 'RESOURCES'}`;
    document.getElementById('market-empty').hidden = visible !== 0;
}
function setMarketFilter(category) {
    marketCategory = category;
    menu.querySelectorAll('[data-market-filter]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.marketFilter === category));
    });
    updateMarketResults();
}
function setMarketView(view) {
    menu.querySelectorAll('.market-views [data-market-view]').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.marketView === view));
    });
    menu.querySelectorAll('[data-market-panel]').forEach(panel => {
        panel.hidden = panel.dataset.marketPanel !== view;
    });
}
menu.querySelectorAll('[data-market-filter]').forEach(button => {
    button.addEventListener('click', () => setMarketFilter(button.dataset.marketFilter));
});
menu.querySelectorAll('[data-market-view]').forEach(button => {
    button.addEventListener('click', () => setMarketView(button.dataset.marketView));
});
marketSearch.addEventListener('input', updateMarketResults);
updateMarketResults();
const detail = document.getElementById('hub-detail');
const textureSelect = document.getElementById('hub-select-texture');
const textureMessage = document.getElementById('hub-texture-message');
const skinControls = document.getElementById('hub-skin-controls');
const skinSelect = document.getElementById('hub-skin-select');
const skinButton = document.getElementById('hub-select-skin');
const skinMessage = document.getElementById('hub-skin-message');
const loadedSkins = document.getElementById('hub-loaded-skins');
const officialSkins = document.getElementById('hub-official-skins');
const skinImport = document.getElementById('hub-import-skin');
let selectedTexturePack = null;
let detailTexturePack = null;
let selectedSkin = null;
function updateSkinButton() {
    skinButton.disabled = skinSelect.value === selectedSkin;
    skinButton.textContent = skinButton.disabled ? 'SELECTED' : 'USE SKIN';
}
function showSkinMessage(text) {
    skinMessage.textContent = text;
    skinMessage.hidden = false;
}
function renderSkinPackages() {
    selectedSkin = PixameSkins.selected(localStorage);
    const packages = PixameSkins.packages(localStorage);
    skinSelect.replaceChildren();
    loadedSkins.replaceChildren();
    function option(id, name) {
        const element = document.createElement('option');
        element.value = id;
        element.textContent = name;
        skinSelect.appendChild(element);
    }
    option('classic', 'CLASSIC');
    if (selectedSkin !== 'classic' && !PixameSkins.custom(selectedSkin)) {
        option(selectedSkin, `${PixameSkins.catalog[selectedSkin].name} (LEGACY)`);
    }
    for (const pack of packages) {
        option(pack.id, pack.name);
        const row = document.createElement('div');
        row.className = 'hub-skin-row';
        const name = document.createElement('span');
        name.textContent = pack.name;
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.textContent = 'UNLOAD';
        remove.addEventListener('click', () => {
            try {
                PixameSkins.uninstall(localStorage, pack.id);
                renderSkinPackages();
                showSkinMessage('Package unloaded. If it was selected, Classic is now active.');
            } catch (error) {
                console.error('Could not unload skin package:', error);
                showSkinMessage(`Could not unload package: ${error.message}`);
            }
        });
        row.append(name, remove);
        loadedSkins.appendChild(row);
    }
    if (!packages.length) loadedSkins.textContent = 'No skin packages loaded.';
    skinSelect.value = selectedSkin;
    skinSelect.disabled = false;
    updateSkinButton();
}
async function installSkinPackage(bytes) {
    const pack = await PixameSkinPackage.decode(bytes, fflate);
    PixameSkins.install(localStorage, pack);
    renderSkinPackages();
    showSkinMessage(`${pack.name} loaded. Select it above to use it.`);
}
for (const id of ['frost', 'mechanic', 'ranger', 'ember']) {
    const row = document.createElement('div');
    row.className = 'hub-skin-row';
    const name = document.createElement('span');
    name.textContent = PixameSkins.catalog[id].name;
    const load = document.createElement('button');
    load.type = 'button';
    load.textContent = 'LOAD';
    const download = document.createElement('a');
    download.href = `/assets/skins/packages/${id}.pixskin`;
    download.download = `${id}.pixskin`;
    download.textContent = 'DOWNLOAD';
    load.addEventListener('click', async () => {
        load.disabled = true;
        try {
            const response = await fetch(download.href);
            if (!response.ok) throw new Error(`Package request failed: HTTP ${response.status}`);
            await installSkinPackage(new Uint8Array(await response.arrayBuffer()));
        } catch (error) {
            console.error('Could not load official skin package:', error);
            showSkinMessage(`Could not load package: ${error.message}`);
        } finally {
            load.disabled = false;
        }
    });
    row.append(name, load, download);
    officialSkins.appendChild(row);
}
skinImport.addEventListener('change', async () => {
    const file = skinImport.files[0];
    if (!file) return;
    try {
        if (file.size > PixameSkinPackage.maxArchiveBytes) throw new Error('Skin package must be at most 32 KB.');
        await installSkinPackage(new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
        console.error('Could not import skin package:', error);
        showSkinMessage(`Could not import package: ${error.message}`);
    } finally {
        skinImport.value = '';
    }
});
try {
    selectedTexturePack = PixameTexturePacks.selected(localStorage);
} catch (error) {
    console.error('Could not read the texture pack selection:', error);
    message.textContent = 'Could not read your texture pack selection. Select a pack again.';
}
function updateTexturePackCards() {
    menu.querySelectorAll('[data-texture-pack]').forEach(card => {
        card.querySelector('[data-pack-status]').textContent = card.dataset.texturePack === selectedTexturePack ? 'SELECTED' : 'AVAILABLE';
    });
}
updateTexturePackCards();
menu.querySelectorAll('[data-hub-title]').forEach(button => button.addEventListener('click', () => {
    document.getElementById('hub-detail-title').textContent = button.dataset.hubTitle;
    document.getElementById('hub-detail-description').textContent = button.dataset.hubDescription;
    const meta = document.getElementById('hub-detail-meta');
    meta.textContent = button.dataset.hubMeta || (button.dataset.marketCategory ? 'CONCEPT SHOWCASE · NOT AVAILABLE FOR DOWNLOAD' : '');
    meta.hidden = !meta.textContent;
    detailTexturePack = button.dataset.texturePack || null;
    textureSelect.hidden = !detailTexturePack;
    textureSelect.disabled = detailTexturePack === selectedTexturePack;
    textureSelect.textContent = textureSelect.disabled ? 'SELECTED' : 'USE TEXTURE PACK';
    textureMessage.hidden = true;
    textureMessage.textContent = '';
    skinControls.hidden = button.dataset.hubSkinPicker === undefined;
    skinMessage.hidden = true;
    skinMessage.textContent = '';
    if (!skinControls.hidden) {
        try {
            renderSkinPackages();
        } catch (error) {
            console.error('Could not read the player skin selection:', error);
            selectedSkin = null;
            skinSelect.disabled = true;
            showSkinMessage('Could not read saved skin packages. Check browser storage.');
        }
        if (skinSelect.disabled) skinButton.disabled = true;
    }
    detail.showModal();
}));
textureSelect.addEventListener('click', () => {
    if (!detailTexturePack) return;
    try {
        PixameTexturePacks.select(localStorage, detailTexturePack);
        selectedTexturePack = detailTexturePack;
        updateTexturePackCards();
        textureSelect.disabled = true;
        textureSelect.textContent = 'SELECTED';
        textureMessage.textContent = 'Selected for this browser. It will be used when you enter a room.';
    } catch (error) {
        console.error('Could not save the texture pack selection:', error);
        textureMessage.textContent = 'Could not save the texture pack selection. Check browser storage and try again.';
    }
    textureMessage.hidden = false;
});
skinSelect.addEventListener('change', () => {
    skinMessage.hidden = true;
    updateSkinButton();
});
skinButton.addEventListener('click', () => {
    try {
        PixameSkins.select(localStorage, skinSelect.value);
        selectedSkin = skinSelect.value;
        updateSkinButton();
        skinMessage.textContent = 'Selected for this browser. It will be used when you enter a room.';
    } catch (error) {
        console.error('Could not save the player skin selection:', error);
        skinMessage.textContent = 'Could not save the skin. Check browser storage and try again.';
    }
    skinMessage.hidden = false;
});
document.getElementById('hub-detail-close').addEventListener('click', () => detail.close());
document.getElementById('hub-focus-room').addEventListener('click', () => roomInput.focus());
document.getElementById('hub-friends').addEventListener('click', () => {
    if (!socket.connected) {
        message.textContent = 'Connect to the server to view friends.';
        return;
    }
    document.getElementById('friends-open').click();
});
menu.querySelectorAll('[data-room-tab]').forEach(button => button.addEventListener('click', () => {
    roomListTab = button.dataset.roomTab;
    menu.querySelectorAll('[data-room-tab]').forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
    renderRoomList();
}));
document.getElementById('hub-refresh-rooms').addEventListener('click', () => {
    if (session) refreshRooms(session.token);
    else message.textContent = 'Connect to the server to load rooms.';
});

function renderRoomList() {
    const list = document.getElementById('hub-room-list');
    list.replaceChildren();
    if (roomListState !== 'ready' || roomLists[roomListTab].length === 0) {
        const empty = document.createElement('div');
        empty.className = 'hub-room-empty';
        empty.textContent = roomListState === 'loading' ? 'Loading rooms…' :
            roomListState === 'error' ? 'Could not load rooms. Try refreshing.' :
            roomListTab === 'mine' ? 'No owned or accessible private rooms yet.' : 'No public rooms to display.';
        list.append(empty);
        return;
    }
    for (const room of roomLists[roomListTab]) {
        const card = document.createElement('article');
        card.className = 'hub-room-card';
        const kind = document.createElement('small');
        kind.textContent = room.private ? 'PRIVATE ROOM' : room.requiresPassword ? 'PASSWORD PROTECTED' : 'PUBLIC ROOM';
        const title = document.createElement('h3');
        title.textContent = room.id;
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'JOIN ROOM →';
        button.disabled = !session || busy;
        button.addEventListener('click', () => {
            roomInput.value = room.id;
            clearRoomPassword();
            enterRoom(room.id);
        });
        card.append(kind, title, button);
        list.append(card);
    }
}

function resetRoomList() {
    roomListRequest++;
    roomLists = {public: [], mine: []};
    roomListState = 'loading';
    availableRooms.replaceChildren();
    renderRoomList();
}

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
    renderRoomList();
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
    const request = ++roomListRequest;
    roomListState = 'loading';
    renderRoomList();
    try {
        const [publicRooms, ownRooms] = await Promise.all([
            requestJson('/api/rooms'),
            requestJson('/api/rooms/mine', {headers: {Authorization: `Bearer ${token}`}})
        ]);
        if (session?.token !== token || request !== roomListRequest) return;
        roomLists = {public: publicRooms, mine: ownRooms};
        roomListState = 'ready';
        const combined = new Map([...publicRooms, ...ownRooms].map(room => [room.id, room]));
        availableRooms.replaceChildren(...Array.from(combined.values(), room =>
            new Option(`${room.id}${room.private ? ' (PRIVATE)' : room.requiresPassword ? ' (PASSWORD)' : ''}`, room.id)));
        renderSession();
    } catch (error) {
        if (session?.token !== token || request !== roomListRequest) return;
        console.error('Could not refresh rooms:', error);
        roomLists = {public: [], mine: []};
        roomListState = 'error';
        availableRooms.replaceChildren();
        renderRoomList();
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
                resetRoomList();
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
