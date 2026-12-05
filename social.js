'use strict';

function createSocialUI({socket, canOpen, prepareInput, currentRoom, joinRoom, onDisconnect, onRenamed}) {
    const socialPanel = document.getElementById('social-panel');
    const chatWindow = document.getElementById('chat-window');
    const chatLog = document.getElementById('chat-log');
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    const friendsPanel = document.getElementById('friends-panel');
    const friendsList = document.getElementById('friends-list');
    const friendsMessage = document.getElementById('friends-message');
    const privatePanel = document.getElementById('private-panel');
    const privateLog = document.getElementById('private-log');
    const privateInput = document.getElementById('private-input');
    const privateOlder = document.getElementById('private-older');
    let mySocialId = null;
    let privateTarget = null;
    let privateBefore = null;
    let privateRequest = 0;
    let privateLoading = false;
    let privateHistoryReady = false;
    let privatePending = [];
    let socialGeneration = 0;
    let friendsRequest = 0;
    const privateSeen = new Set();
    function addChatLine(text) {
        const line = document.createElement('div');
        line.textContent = text;
        chatLog.appendChild(line);
        while (chatLog.children.length > 100) chatLog.firstElementChild.remove();
        chatLog.scrollTop = chatLog.scrollHeight;
    }
    function openSocialInput() {
        prepareInput();
    }
    function openChat() {
        if (!canOpen()) return;
        openSocialInput();
        chatWindow.hidden = false;
        socialPanel.classList.add('social-page-open');
        showNormal();
    }
    function closePrivate() {
        privateTarget = null;
        privateRequest++;
        privateLoading = false;
        privateHistoryReady = false;
        privatePending = [];
        privatePanel.hidden = true;
    }
    function showNormal() {
        closePrivate();
        chatLog.hidden = false;
        chatForm.hidden = false;
        friendsPanel.hidden = true;
        chatInput.focus();
    }
    function closeChat() {
        closePrivate();
        chatWindow.hidden = true;
        socialPanel.classList.remove('social-page-open');
        chatForm.hidden = true;
        friendsPanel.hidden = true;
        chatLog.hidden = false;
    }
    document.getElementById('chat-open').addEventListener('click', openChat);
    document.getElementById('chat-close').addEventListener('click', closeChat);
    document.getElementById('chat-normal').addEventListener('click', showNormal);
    document.getElementById('chat-friends').addEventListener('click', () => {
        chatLog.hidden = true;
        chatForm.hidden = true;
        friendsPanel.hidden = false;
        refreshFriends();
        document.getElementById('friend-username').focus();
    });
    chatForm.addEventListener('submit', event => {
        event.preventDefault();
        if (!socket.connected) return addChatLine('Not connected to the server.');
        const text = chatInput.value.trim();
        if (!text) return;
        const generation = socialGeneration;
        socket.timeout(5000).emit('chatMessage', text, (error, result) => {
            if (generation !== socialGeneration) return;
            if (error || !result?.ok) addChatLine(result?.error || 'Message could not be sent.');
            else if (chatInput.value.trim() === text) chatInput.value = '';
        });
    });
    socket.on('chatMessage', message => addChatLine(`${message.username}: ${message.text}`));
    socket.on('socialNotice', message => addChatLine(`${message.username} ${message.joined ? 'joined' : 'left'} the server.`));
    socket.on('socialPending', notice => {
        if (notice.error) addChatLine(notice.error);
        if (notice.requests) addChatLine(`You have ${notice.requests} pending friend request(s).`);
        if (notice.unread) addChatLine(`You have unread messages from ${notice.unread} friend(s).`);
    });
    socket.on('connect', () => {
        socialPanel.hidden = !canOpen();
        if (!friendsPanel.hidden) refreshFriends();
        if (privateTarget) openPrivateChat(privateTarget);
    });
    socket.on('disconnect', () => {
        chatLog.replaceChildren();
        addChatLine('Disconnected from server.');
        if (!friendsPanel.hidden) friendsMessage.textContent = 'Disconnected from server.';
        onDisconnect();
    });
    socket.on('accountRenamed', ({username}) => {
        onRenamed(username);
    });
    function friendAction(action, target) {
        if (!socket.connected) { friendsMessage.textContent = 'Disconnected from server.'; return; }
        const generation = socialGeneration;
        socket.timeout(5000).emit('friendAction', {action, ...target}, (error, result) => {
            if (generation !== socialGeneration) return;
            friendsMessage.textContent = error ? 'Friend action timed out.' : result?.ok ? '' : result?.error || 'Friend action failed.';
            if (!error && result?.ok) {
                if (action === 'request') document.getElementById('friend-username').value = '';
                refreshFriends();
            }
        });
    }
    function refreshFriends() {
        if (!socket.connected) { friendsMessage.textContent = 'Disconnected from server.'; return; }
        const generation = socialGeneration;
        const request = ++friendsRequest;
        socket.timeout(5000).emit('friendsList', (error, result) => {
            if (generation !== socialGeneration || request !== friendsRequest) return;
            if (error || result?.error || !result?.friends) { friendsMessage.textContent = result?.error || 'Could not load friends.'; return; }
            mySocialId = result.code;
            document.getElementById('friend-code').textContent = `Your friend code: ${result.code}`;
            const roomPlayers = document.getElementById('room-player-list');
            roomPlayers.replaceChildren();
            if (result.roomPlayers) {
                const heading = document.createElement('strong');
                heading.textContent = 'PLAYERS IN THIS ROOM';
                roomPlayers.appendChild(heading);
                for (const player of result.roomPlayers) {
                    const row = document.createElement('div');
                    row.className = 'friend-row';
                    const name = document.createElement('span');
                    name.textContent = player.username;
                    row.appendChild(name);
                    if (player.canRequest) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = 'ADD';
                        button.addEventListener('click', () => friendAction('request', {username: player.id}));
                        row.appendChild(button);
                    }
                    roomPlayers.appendChild(row);
                }
            }
            friendsList.replaceChildren();
            for (const [label, entries] of [['FRIENDS', result.friends], ['REQUESTS', result.incoming],
                ['SENT', result.outgoing], ['BLOCKED', result.blocked]]) {
                const heading = document.createElement('strong');
                heading.textContent = label;
                friendsList.appendChild(heading);
                for (const friend of entries) {
                    const row = document.createElement('div');
                    row.className = 'friend-row';
                    const name = document.createElement('span');
                    name.textContent = `${friend.username} (${friend.online ? 'online' : 'offline'})${friend.unread ? ' - NEW MESSAGE' : ''}`;
                    row.appendChild(name);
                    const actions = label === 'REQUESTS' ? [['ACCEPT', 'accept'], ['REJECT', 'reject'], ['BLOCK', 'block']]
                        : label === 'FRIENDS' ? [['CHAT', 'chat'], ['INVITE', 'invite'], ['REMOVE', 'remove'], ['BLOCK', 'block']]
                        : label === 'BLOCKED' ? [['UNBLOCK', 'unblock']] : [];
                    for (const [text, action] of actions) {
                        if (action === 'invite' && !currentRoom) continue;
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = text;
                        button.addEventListener('click', () => {
                            if (action === 'chat') openPrivateChat(friend);
                            else if (action === 'invite') {
                                socket.timeout(5000).emit('friendInvite', friend.id, (error, result) => {
                                    friendsMessage.textContent = error ? 'Invitation timed out.' : result?.ok ? 'Invitation sent.' : result?.error || 'Invitation failed.';
                                });
                            } else friendAction(action, {id: friend.id});
                        });
                        row.appendChild(button);
                    }
                    friendsList.appendChild(row);
                }
            }
        });
    }
    socket.on('friendsChanged', () => { if (!friendsPanel.hidden) refreshFriends(); });
    document.getElementById('friend-form').addEventListener('submit', event => {
        event.preventDefault();
        const generation = socialGeneration;
        socket.timeout(5000).emit('playerSearch', document.getElementById('friend-username').value, (error, result) => {
            if (generation !== socialGeneration) return;
            const list = document.getElementById('friend-search-results');
            list.replaceChildren();
            if (error || result?.error || !result?.results) {
                friendsMessage.textContent = result?.error || 'Search failed.';
                return;
            }
            friendsMessage.textContent = result.results.length ? '' : 'No players found.';
            for (const player of result.results) {
                const row = document.createElement('div');
                row.className = 'friend-row';
                const name = document.createElement('span');
                name.textContent = player.username;
                row.appendChild(name);
                for (const [label, action] of [['ADD', 'request'], ['BLOCK', 'block']]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = label;
                    button.addEventListener('click', () => friendAction(action, action === 'request'
                        ? {username: player.id} : {id: player.id}));
                    row.appendChild(button);
                }
                list.appendChild(row);
            }
        });
    });
    function appendPrivateMessage(message, prepend = false) {
        if (privateSeen.has(message.id)) return;
        privateSeen.add(message.id);
        const line = document.createElement('div');
        line.textContent = `${message.from === mySocialId ? 'You' : privateTarget.username}: ${message.text}`;
        if (prepend) privateLog.prepend(line);
        else { privateLog.appendChild(line); privateLog.scrollTop = privateLog.scrollHeight; }
    }
    function markPrivateMessageRead(message) {
        if (!privateHistoryReady || !privateTarget || message.from !== privateTarget.id || !Number.isSafeInteger(message.end)) return;
        socket.timeout(5000).emit('privateRead', {id: privateTarget.id, through: message.end}, (error, result) => {
            if (error || !result?.ok) friendsMessage.textContent = result?.error || 'Could not save private message read status.';
        });
    }
    function loadPrivateHistory(older = false) {
        if (!privateTarget || !socket.connected) return;
        const target = privateTarget;
        const request = ++privateRequest;
        if (!older) privateLoading = true;
        socket.timeout(5000).emit('privateHistory', {id: target.id, ...(older ? {before: privateBefore} : {})}, (error, result) => {
            if (request !== privateRequest || privateTarget?.id !== target.id) return;
            if (error || result?.error || !result?.messages) {
                friendsMessage.textContent = result?.error || 'Could not load private messages.';
            } else {
                privateBefore = result.before;
                privateOlder.hidden = privateBefore === null;
                if (older) {
                    for (const message of [...result.messages].reverse()) appendPrivateMessage(message, true);
                } else {
                    for (const message of result.messages) appendPrivateMessage(message);
                    privateHistoryReady = true;
                    if (!friendsPanel.hidden) refreshFriends();
                }
            }
            if (!older) {
                privateLoading = false;
                for (const message of privatePending) {
                    appendPrivateMessage(message);
                    markPrivateMessageRead(message);
                }
                privatePending = [];
            }
        });
    }
    function openPrivateChat(friend) {
        privateTarget = friend;
        privateSeen.clear();
        privateLog.replaceChildren();
        privateBefore = null;
        privateLoading = false;
        privateHistoryReady = false;
        privatePending = [];
        privateOlder.hidden = true;
        document.getElementById('private-title').textContent = `PRIVATE: ${friend.username}`;
        privatePanel.hidden = false;
        loadPrivateHistory();
        privateInput.focus();
    }
    document.getElementById('private-close').addEventListener('click', closePrivate);
    privateOlder.addEventListener('click', () => loadPrivateHistory(true));
    document.getElementById('private-form').addEventListener('submit', event => {
        event.preventDefault();
        if (!privateTarget || !socket.connected) { friendsMessage.textContent = 'Disconnected from server.'; return; }
        const text = privateInput.value.trim();
        if (!text) return;
        const generation = socialGeneration;
        const target = privateTarget;
        socket.timeout(5000).emit('privateMessage', {id: privateTarget.id, text}, (error, result) => {
            if (generation !== socialGeneration || privateTarget?.id !== target.id) return;
            if (error || !result?.ok) friendsMessage.textContent = result?.error || 'Could not send private message.';
            else {
                if (result.warning) friendsMessage.textContent = result.warning;
                if (privateInput.value.trim() === text) privateInput.value = '';
            }
        });
    });
    socket.on('privateMessage', message => {
        if (privateTarget && (message.from === privateTarget.id || message.to === privateTarget.id)) {
            if (privateLoading) privatePending.push(message);
            else {
                appendPrivateMessage(message);
                markPrivateMessageRead(message);
            }
        } else if (message.from !== mySocialId) {
            addChatLine('New private message. Open FRIENDS to read it.');
        }
    });
    socket.on('friendRequest', ({username}) => addChatLine(`Friend request from ${username}.`));
    socket.on('friendPresence', ({username, online}) => addChatLine(`${username} is ${online ? 'online' : 'offline'}.`));
    socket.on('friendInvite', invite => {
        addChatLine(`${invite.username} invited you to ${invite.room}. Open FRIENDS to respond.`);
        const row = document.createElement('div');
        row.className = 'friend-row';
        const label = document.createElement('span');
        label.textContent = `${invite.username}: ${invite.room}`;
        const accept = document.createElement('button');
        accept.type = 'button';
        accept.textContent = 'JOIN';
        accept.addEventListener('click', () => {
            socket.timeout(5000).emit('acceptInvite', invite.id, (error, result) => {
                if (error || !result?.room) { friendsMessage.textContent = result?.error || 'Invitation failed.'; return; }
                if (result.room === currentRoom) { row.remove(); friendsMessage.textContent = 'Already in that room.'; return; }
                joinRoom(result.room);
            });
        });
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.textContent = 'DISMISS';
        dismiss.addEventListener('click', () => row.remove());
        row.append(label, accept, dismiss);
        document.getElementById('friend-invites').appendChild(row);
    });
    function reset() {
        socialGeneration++;
        closeChat();
        mySocialId = null;
        chatLog.replaceChildren();
        friendsList.replaceChildren();
        document.getElementById('friend-invites').replaceChildren();
        document.getElementById('friend-search-results').replaceChildren();
        friendsMessage.textContent = '';
        socialPanel.hidden = true;
    }
    return {openChat, closeChat, isOpen: () => !chatWindow.hidden, reset};
}
