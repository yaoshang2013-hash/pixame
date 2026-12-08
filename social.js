'use strict';

function createSocialUI({socket, canOpen, prepareInput, currentRoom, joinRoom, onDisconnect, onRenamed,
    onTribeUpdate = () => {}, onTeleportPosition = () => ({error: 'Enter a room first.'}),
    chatEnabled = true, onSocialNotice = () => {}}) {
    const socialPanel = document.getElementById('social-panel');
    const specialWindow = document.getElementById('special-window');
    const playersWindow = document.getElementById('players-window');
    const specialOpen = document.getElementById('special-open');
    const friendsOpen = document.getElementById('friends-open');
    friendsOpen.hidden = !!currentRoom;
    const chatLog = document.getElementById('chat-log');
    const chatForm = document.getElementById('chat-form');
    const chatInput = document.getElementById('chat-input');
    chatLog.hidden = !chatEnabled;
    chatForm.hidden = !chatEnabled;
    const friendsPanel = document.getElementById('friends-panel');
    const playersMessage = document.getElementById('players-message');
    const friendsList = document.getElementById('friends-list');
    const friendsMessage = document.getElementById('friends-message');
    const tribePanel = document.getElementById('tribe-panel');
    const tribeMessage = document.getElementById('tribe-message');
    const tribeButton = document.getElementById('chat-tribe');
    tribeButton.hidden = !currentRoom;
    document.getElementById('special-tabs').hidden = !currentRoom;
    specialWindow.classList.toggle('room-special', !!currentRoom);
    const teleportButton = document.getElementById('chat-teleport');
    const teleportPanel = document.getElementById('teleport-panel');
    const teleportMessage = document.getElementById('teleport-message');
    teleportButton.hidden = !currentRoom;
    const incomingTeleports = new Map();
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
    let tribeRequest = 0;
    let knownTribeInvites = new Set();
    let knownAnnouncement = null;
    const privateSeen = new Set();
    function addChatLine(text) {
        if (!chatEnabled) {
            onSocialNotice(text);
            return;
        }
        const line = document.createElement('div');
        line.textContent = text;
        chatLog.appendChild(line);
        while (chatLog.children.length > 100) chatLog.firstElementChild.remove();
        chatLog.scrollTop = chatLog.scrollHeight;
    }
    function openChat() {
        if (!chatEnabled || !canOpen()) return;
        chatInput.focus();
    }
    function closePrivate() {
        privateTarget = null;
        privateRequest++;
        privateLoading = false;
        privateHistoryReady = false;
        privatePending = [];
        privatePanel.hidden = true;
    }
    function selectSocialTab(selected) {
        for (const id of ['chat-friends', 'chat-tribe', 'chat-teleport']) {
            document.getElementById(id).setAttribute('aria-pressed', String(id === selected));
        }
    }
    function closeChat() {
        closePrivate();
        playersWindow.hidden = true;
        socialPanel.classList.remove('social-modal-open');
        specialWindow.hidden = true;
        friendsPanel.hidden = true;
        tribePanel.hidden = true;
        teleportPanel.hidden = true;
        if (chatForm.contains(document.activeElement)) document.activeElement.blur();
    }
    chatInput.addEventListener('focus', prepareInput);
    document.getElementById('players-close').addEventListener('click', closeChat);
    document.getElementById('special-close').addEventListener('click', closeChat);
    document.getElementById('chat-friends').addEventListener('click', () => {
        selectSocialTab('chat-friends');
        friendsPanel.hidden = false;
        tribePanel.hidden = true;
        teleportPanel.hidden = true;
        refreshFriends();
        document.getElementById('friend-username').focus();
    });
    tribeButton.addEventListener('click', () => {
        closePrivate();
        selectSocialTab('chat-tribe');
        friendsPanel.hidden = true;
        tribePanel.hidden = false;
        teleportPanel.hidden = true;
        refreshTribe();
    });
    teleportButton.addEventListener('click', () => {
        closePrivate();
        selectSocialTab('chat-teleport');
        friendsPanel.hidden = true;
        tribePanel.hidden = true;
        teleportPanel.hidden = false;
        refreshTeleportPoints();
        renderTeleportRequests();
    });
    document.getElementById('players-open').addEventListener('click', () => {
        if (!currentRoom || !canOpen()) return;
        closeChat();
        prepareInput();
        playersWindow.hidden = false;
        socialPanel.classList.add('social-modal-open');
        refreshFriends();
    });
    specialOpen.addEventListener('click', () => {
        if (!currentRoom || !canOpen()) return;
        closeChat();
        prepareInput();
        specialWindow.hidden = false;
        socialPanel.classList.add('social-modal-open');
        tribeButton.click();
    });
    friendsOpen.addEventListener('click', () => {
        if (!canOpen()) return;
        closeChat();
        prepareInput();
        specialWindow.hidden = false;
        document.getElementById('chat-friends').click();
    });
    if (chatEnabled) {
        chatForm.addEventListener('submit', event => {
            event.preventDefault();
            if (!socket.connected) return addChatLine('Not connected to the server.');
            const text = chatInput.value.trim();
            if (!text) return;
            const generation = socialGeneration;
            socket.timeout(5000).emit('chatMessage', text, (error, result) => {
                if (generation !== socialGeneration) return;
                if (error || !result?.ok) addChatLine(result?.error || 'Message could not be sent.');
                else if (chatInput.value.trim() === text) {
                    chatInput.value = '';
                    if (chatForm.contains(document.activeElement)) document.activeElement.blur();
                }
            });
        });
        socket.on('chatMessage', message => addChatLine(`${message.username}: ${message.text}`));
        socket.on('socialNotice', message => addChatLine(`${message.username} ${message.joined ? 'joined' : 'left'} the server.`));
    }
    socket.on('socialPending', notice => {
        if (notice.error) addChatLine(notice.error);
        if (notice.requests) addChatLine(`You have ${notice.requests} pending friend request(s).`);
        if (notice.unread) addChatLine(`You have unread messages from ${notice.unread} friend(s).`);
    });
    socket.on('connect', () => {
        socialPanel.hidden = !canOpen();
        if (!friendsPanel.hidden || !playersWindow.hidden) refreshFriends();
        if (currentRoom) refreshTribe();
        if (currentRoom && !teleportPanel.hidden) refreshTeleportPoints();
        if (privateTarget) openPrivateChat(privateTarget);
    });
    socket.on('disconnect', () => {
        tribeRequest++;
        teleportPointsRequest++;
        chatLog.replaceChildren();
        addChatLine('Disconnected from server.');
        if (!friendsPanel.hidden || !playersWindow.hidden) {
            friendsMessage.textContent = playersMessage.textContent = 'Disconnected from server.';
        }
        incomingTeleports.clear();
        renderTeleportRequests();
        teleportMessage.textContent = 'Disconnected from server.';
        onDisconnect();
    });
    socket.on('accountRenamed', ({username}) => {
        onRenamed(username);
    });
    function friendAction(action, target) {
        if (!socket.connected) { friendsMessage.textContent = playersMessage.textContent = 'Disconnected from server.'; return; }
        const generation = socialGeneration;
        socket.timeout(5000).emit('friendAction', {action, ...target}, (error, result) => {
            if (generation !== socialGeneration) return;
            friendsMessage.textContent = playersMessage.textContent = error ? 'Friend action timed out.' :
                result?.ok ? (action === 'request' ? 'Friend request sent.' : '') : result?.error || 'Friend action failed.';
            if (!error && result?.ok) {
                if (action === 'request') document.getElementById('friend-username').value = '';
                refreshFriends();
            }
        });
    }
    function refreshFriends() {
        if (!socket.connected) { friendsMessage.textContent = playersMessage.textContent = 'Disconnected from server.'; return; }
        const generation = socialGeneration;
        const request = ++friendsRequest;
        socket.timeout(5000).emit('friendsList', (error, result) => {
            if (generation !== socialGeneration || request !== friendsRequest) return;
            if (error || result?.error || !result?.friends) { friendsMessage.textContent = playersMessage.textContent = result?.error || 'Could not load friends.'; return; }
            mySocialId = result.code;
            document.getElementById('friend-code').textContent = `Your friend code: ${result.code}`;
            const roomPlayers = document.getElementById('room-player-list');
            roomPlayers.replaceChildren();
            if (result.roomPlayers) {
                const heading = document.createElement('strong');
                heading.textContent = 'PLAYERS IN THIS ROOM';
                roomPlayers.appendChild(heading);
                if (result.self) {
                    const self = document.createElement('div');
                    self.className = 'friend-row';
                    self.textContent = `${result.self.username} (YOU)`;
                    roomPlayers.appendChild(self);
                }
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
                    for (const [label, direction] of [['TP TO', 'to-player'], ['BRING', 'bring']]) {
                        const button = document.createElement('button');
                        button.type = 'button';
                        button.textContent = label;
                        button.addEventListener('click', () => {
                            socket.timeout(5000).emit('teleportRequest', {id: player.id, direction}, (error, result) => {
                                playersMessage.textContent = error ? 'Teleport request timed out.' :
                                    result?.ok ? 'Teleport request sent.' : result?.error || 'Teleport request failed.';
                            });
                        });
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
    socket.on('friendsChanged', () => { if (!friendsPanel.hidden || !playersWindow.hidden) refreshFriends(); });
    function updateSpecialBadge() {
        const pending = knownTribeInvites.size + incomingTeleports.size;
        specialOpen.classList.toggle('has-pending', pending > 0);
        specialOpen.setAttribute('aria-label', pending
            ? `Special: tribe and teleport, ${pending} pending` : 'Special: tribe and teleport');
    }
    function renderTeleportRequests() {
        const container = document.getElementById('teleport-requests');
        container.replaceChildren();
        teleportButton.textContent = incomingTeleports.size ? `TP (${incomingTeleports.size})` : 'TP';
        updateSpecialBadge();
        for (const request of incomingTeleports.values()) {
            const row = document.createElement('div');
            row.className = 'friend-row';
            const label = document.createElement('span');
            label.textContent = request.direction === 'to-player'
                ? `${request.username} wants to teleport to you.`
                : `${request.username} invites you to teleport to them.`;
            row.appendChild(label);
            for (const [text, accept] of [['ACCEPT', true], ['DECLINE', false]]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = text;
                button.addEventListener('click', () => {
                    if (!socket.connected) { teleportMessage.textContent = 'Disconnected from server.'; return; }
                    row.querySelectorAll('button').forEach(item => { item.disabled = true; });
                    socket.timeout(5000).emit('teleportRespond', {id: request.id, accept}, (error, result) => {
                        incomingTeleports.delete(request.id);
                        renderTeleportRequests();
                        teleportMessage.textContent = error ? 'Response timed out.' :
                            result?.ok ? (accept ? 'Teleport accepted.' : 'Teleport declined.') : result?.error || 'Response failed.';
                    });
                });
                row.appendChild(button);
            }
            container.appendChild(row);
        }
    }
    socket.on('teleportIncoming', request => {
        incomingTeleports.set(request.id, request);
        renderTeleportRequests();
        addChatLine(`${request.username} sent a teleport request. Open SPECIAL → TP to respond.`);
    });
    socket.on('teleportClosed', ({id, message}) => {
        incomingTeleports.delete(id);
        renderTeleportRequests();
        addChatLine(message);
    });
    socket.on('teleportNotice', ({message}) => {
        teleportMessage.textContent = message;
        addChatLine(message);
    });
    socket.on('teleportExecute', (payload, acknowledge) => {
        if (typeof acknowledge !== 'function') return;
        acknowledge(onTeleportPosition(payload?.position, payload?.nearPlayer === true));
    });
    let teleportPointsRequest = 0;
    function teleportPointAction(payload) {
        if (!socket.connected) { teleportMessage.textContent = 'Disconnected from server.'; return; }
        const generation = socialGeneration;
        const request = ++teleportPointsRequest;
        socket.timeout(5000).emit('teleportPoints', payload, (error, result) => {
            if (generation !== socialGeneration || request !== teleportPointsRequest) return;
            if (error || !result?.ok) {
                teleportMessage.textContent = error ? 'Point request timed out. Refresh the list to check its state.' : result?.error || 'Point request failed.';
                return;
            }
            if (payload.action === 'use') {
                const outcome = onTeleportPosition(result.position, false);
                teleportMessage.textContent = outcome.ok ? 'Teleported.' : outcome.error;
                return;
            }
            if (payload.action === 'save') document.getElementById('teleport-point-name').value = '';
            teleportMessage.textContent = payload.action === 'list' ? '' : 'Saved.';
            const points = document.getElementById('teleport-points');
            points.replaceChildren();
            for (const point of result.points) {
                const row = document.createElement('div');
                row.className = 'friend-row';
                const label = document.createElement('span');
                label.textContent = point.name;
                row.appendChild(label);
                for (const [text, action] of [['GO', 'use'], ['DELETE', 'delete']]) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.textContent = text;
                    button.addEventListener('click', () => teleportPointAction({action, id: point.id}));
                    row.appendChild(button);
                }
                points.appendChild(row);
            }
        });
    }
    function refreshTeleportPoints() { teleportPointAction({action: 'list'}); }
    document.getElementById('teleport-point-form').addEventListener('submit', event => {
        event.preventDefault();
        teleportPointAction({action: 'save', name: document.getElementById('teleport-point-name').value});
    });
    let tribeBusy = false;
    async function tribeRequestJson(body) {
        const response = await fetch('/api/tribe', {
            method: body ? 'POST' : 'GET',
            headers: {
                Authorization: `Bearer ${socket.auth.token}`,
                'X-Pixame-Room': currentRoom,
                ...(body ? {'Content-Type': 'application/json'} : {})
            },
            ...(body ? {body: JSON.stringify(body)} : {}),
            cache: 'no-store'
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'Tribe request failed.');
        return data;
    }
    async function refreshTribe() {
        if (!currentRoom || !socket.connected) {
            tribeMessage.textContent = 'Disconnected from server.';
            return;
        }
        const request = ++tribeRequest;
        const generation = socialGeneration;
        try {
            const data = await tribeRequestJson();
            if (request === tribeRequest && generation === socialGeneration) updateTribe(data);
        } catch (error) {
            console.error('Could not load tribe:', error);
            if (request === tribeRequest && generation === socialGeneration) {
                tribeMessage.textContent = error.message;
                if (tribePanel.hidden) addChatLine(`Could not load tribe invitations: ${error.message}`);
            }
        }
    }
    async function tribeAction(body) {
        if (tribeBusy) return;
        if (!socket.connected) { tribeMessage.textContent = 'Disconnected from server.'; return; }
        tribeBusy = true;
        ++tribeRequest;
        const generation = socialGeneration;
        try {
            const data = await tribeRequestJson(body);
            if (generation === socialGeneration) {
                tribeMessage.textContent = 'Saved.';
                updateTribe(data);
            }
        } catch (error) {
            console.error('Tribe action failed:', error);
            if (generation === socialGeneration) {
                tribeMessage.textContent = `${error.message} Refresh the tribe page to check its current state.`;
            }
        } finally {
            tribeBusy = false;
            if (generation === socialGeneration) refreshTribe();
        }
    }
    function updateTribe(data) {
        onTribeUpdate(data.tribe);
        const announcement = data.tribe?.announcement || '';
        if (announcement && knownAnnouncement !== null && announcement !== knownAnnouncement) {
            addChatLine(`Tribe announcement: ${announcement}`);
        }
        knownAnnouncement = announcement;
        const nextInvites = new Set(data.invites.map(invite => invite.id));
        if (data.invites.some(invite => !knownTribeInvites.has(invite.id))) {
            addChatLine('Tribe invitation received. Open SPECIAL → TRIBE to respond.');
        }
        knownTribeInvites = nextInvites;
        const count = data.invites.length;
        tribeButton.textContent = count ? `TRIBE (${count})` : 'TRIBE';
        updateSpecialBadge();
        renderTribe(data);
    }
    function renderTribe(data) {
        const details = document.getElementById('tribe-details');
        const invitations = document.getElementById('tribe-invitations');
        details.replaceChildren();
        invitations.replaceChildren();
        const button = (text, action, parent) => {
            const element = document.createElement('button');
            element.type = 'button';
            element.textContent = text;
            element.addEventListener('click', action);
            parent.appendChild(element);
        };
        const nameForm = (label, action) => {
            const form = document.createElement('form');
            const input = document.createElement('input');
            input.placeholder = label;
            input.setAttribute('aria-label', label);
            input.maxLength = 24;
            input.required = true;
            form.appendChild(input);
            button(action === 'create' ? 'CREATE' : 'INVITE', () => form.requestSubmit(), form);
            form.addEventListener('submit', event => {
                event.preventDefault();
                tribeAction(action === 'create' ? {action, name: input.value} : {action, username: input.value});
            });
            details.appendChild(form);
        };
        if (!data.tribe) {
            nameForm('Tribe name', 'create');
        } else {
            const heading = document.createElement('strong');
            heading.textContent = `TRIBE: ${data.tribe.name}`;
            details.appendChild(heading);
            const ranks = {member: 0, admin: 1, 'co-owner': 2, owner: 3};
            const rank = ranks[data.tribe.role] || 0;
            if (data.tribe.announcement) {
                const announcement = document.createElement('p');
                announcement.textContent = `ANNOUNCEMENT: ${data.tribe.announcement}`;
                details.appendChild(announcement);
            }
            if (rank >= 2) {
                const form = document.createElement('form');
                const input = document.createElement('input');
                input.placeholder = 'Tribe announcement';
                input.setAttribute('aria-label', 'Tribe announcement');
                input.maxLength = 200;
                input.required = true;
                form.appendChild(input);
                button('ANNOUNCE', () => form.requestSubmit(), form);
                form.addEventListener('submit', event => {
                    event.preventDefault();
                    tribeAction({action: 'announce', text: input.value});
                });
                details.appendChild(form);
            }
            for (const member of data.tribe.members) {
                const row = document.createElement('div');
                row.className = 'friend-row';
                const name = document.createElement('span');
                name.textContent = `${member.username} (${member.title || member.role})`;
                row.appendChild(name);
                const memberRank = ranks[member.role] || 0;
                if (rank >= 1 && rank > memberRank) {
                    button('REMOVE', () => tribeAction({action: 'remove', id: member.id}), row);
                }
                if (rank >= 2 && rank > memberRank) {
                    for (const [role, label] of [['member', 'MEMBER'], ['admin', 'ADMIN'], ['co-owner', 'CO-OWNER']]) {
                        if (ranks[role] < rank && role !== member.role) {
                            button(label, () => tribeAction({action: 'role', id: member.id, role}), row);
                        }
                    }
                    if (member.role === 'admin') {
                        button('TITLE', () => {
                            const title = window.prompt('Administrator title (up to 24 characters):', member.title || '');
                            if (title !== null) tribeAction({action: 'title', id: member.id, title});
                        }, row);
                    }
                }
                details.appendChild(row);
            }
            if (rank >= 1) {
                nameForm('Player username', 'invite');
            }
            if (rank >= 2) {
                for (const removed of data.tribe.removed) {
                    const row = document.createElement('div');
                    row.className = 'friend-row';
                    const name = document.createElement('span');
                    name.textContent = `REMOVED: ${removed.username}`;
                    row.appendChild(name);
                    button('RESTORE', () => tribeAction({action: 'restore', id: removed.id}), row);
                    details.appendChild(row);
                }
            }
            if (data.tribe.isLeader) {
                button('DISBAND', () => {
                    if (window.confirm('Disband this tribe?')) tribeAction({action: 'disband'});
                }, details);
            } else button('LEAVE', () => tribeAction({action: 'leave'}), details);
        }
        for (const invite of data.invites) {
            const row = document.createElement('div');
            row.className = 'friend-row';
            const label = document.createElement('span');
            label.textContent = `${invite.name} — ${invite.leader}`;
            row.appendChild(label);
            button('JOIN', () => tribeAction({action: 'accept', tribeId: invite.id}), row);
            button('DECLINE', () => tribeAction({action: 'decline', tribeId: invite.id}), row);
            invitations.appendChild(row);
        }
    }
    socket.on('tribeChanged', () => { if (currentRoom && !tribeBusy) refreshTribe(); });
    socket.on('tribeInvitation', invitation => {
        if (invitation.room !== currentRoom) {
            addChatLine(`${invitation.leader} invited you to tribe ${invitation.name} in room ${invitation.room}. Enter that room and open SPECIAL → TRIBE to respond.`);
        }
    });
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
        tribeRequest++;
        knownTribeInvites.clear();
        tribeButton.textContent = 'TRIBE';
        closeChat();
        mySocialId = null;
        chatLog.replaceChildren();
        friendsList.replaceChildren();
        document.getElementById('friend-invites').replaceChildren();
        document.getElementById('friend-search-results').replaceChildren();
        friendsMessage.textContent = '';
        playersMessage.textContent = '';
        document.getElementById('room-player-list').replaceChildren();
        tribeMessage.textContent = '';
        document.getElementById('tribe-details').replaceChildren();
        document.getElementById('tribe-invitations').replaceChildren();
        incomingTeleports.clear();
        teleportPointsRequest++;
        renderTeleportRequests();
        document.getElementById('teleport-points').replaceChildren();
        teleportMessage.textContent = '';
        socialPanel.hidden = true;
    }
    return {openChat, closeChat, isOpen: () => !specialWindow.hidden || !playersWindow.hidden ||
        chatForm.contains(document.activeElement), reset};
}
