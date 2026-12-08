const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const vm = require('node:vm');
const crypto = require('node:crypto');
const fflate = require('fflate');
const { once } = require('node:events');
const { io } = require('../node_modules/socket.io/client-dist/socket.io.js');

const root = path.resolve(__dirname, '..');
const clientId = 'test-client.apps.googleusercontent.com';
const stub = `
  const { OAuth2Client } = require('google-auth-library');
  if (process.env.PIXAME_TEST_FAIL_WORLD || process.env.PIXAME_TEST_FAIL_TRIBE || process.env.PIXAME_TEST_FAIL_TELEPORT || process.env.PIXAME_TEST_FAIL_ACCOUNT) {
    const fs = require('node:fs');
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      if (process.env.PIXAME_TEST_FAIL_WORLD && to.endsWith('world.json')) throw new Error('Simulated world save failure');
      if (process.env.PIXAME_TEST_FAIL_TRIBE && to.endsWith('tribes.json')) throw new Error('Simulated tribe save failure');
      if (process.env.PIXAME_TEST_FAIL_TELEPORT && to.endsWith('teleports.json')) throw new Error('Simulated teleport save failure');
      if (process.env.PIXAME_TEST_FAIL_ACCOUNT && to.endsWith('accounts.json')) throw new Error('Simulated account save failure');
      return rename(from, to);
    };
  }
  OAuth2Client.prototype.verifyIdToken = async ({ idToken, audience }) => {
    if (audience !== process.env.GOOGLE_CLIENT_ID || !['valid-test-token', 'admin-token', 'unverified-token'].includes(idToken)) throw new Error('Invalid token');
    const sub = idToken === 'valid-test-token' ? 'test-google-subject' : idToken;
    return { getPayload: () => ({ sub, email: 'admin@example.test', email_verified: idToken === 'admin-token' }) };
  };
  require('./server.js');
`;

test('furnace smelts gold without mixing incompatible outputs', () => {
  const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const start = source.indexOf('const smeltDuration =');
  const end = source.indexOf('function getFurnaceKey(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({mechanicalContent: require('../mods/mechanics/content.js')});
  vm.runInContext(source.slice(start, end), context);
  const furnace = {input: {type: 'gold_ore', count: 2}, fuel: {type: 'coal', count: 2}, output: null, endAt: null};
  context.advanceFurnace(furnace, 1000);
  context.advanceFurnace(furnace, 11000);
  assert.equal(furnace.output.type, 'gold_ingot');
  assert.equal(furnace.output.count, 1);
  context.advanceFurnace(furnace, 21000);
  assert.equal(furnace.output.count, 2);
  assert.equal(furnace.fuel, null);
  furnace.input = {type: 'iron_ore', count: 1};
  furnace.fuel = {type: 'coal', count: 1};
  context.advanceFurnace(furnace, 22000);
  assert.equal(furnace.endAt, null);
  assert.equal(furnace.fuel.count, 1);
  assert.equal(furnace.output.type, 'gold_ingot');
});

test('furnace smelts zinc ore into zinc ingots', () => {
  const source = fs.readFileSync(path.join(root, 'server.js'), 'utf8');
  const start = source.indexOf('const smeltDuration =');
  const end = source.indexOf('function getFurnaceKey(', start);
  const context = vm.createContext({mechanicalContent: require('../mods/mechanics/content.js')});
  vm.runInContext(source.slice(start, end), context);
  const furnace = {input: {type: 'zinc_ore', count: 1}, fuel: {type: 'coal', count: 1}, output: null, endAt: null};
  context.advanceFurnace(furnace, 1000);
  context.advanceFurnace(furnace, 11000);
  assert.equal(furnace.output.type, 'zinc_ingot');
  assert.equal(furnace.output.count, 1);
});

test('server serves mechanical client scripts from the verified package', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-mod-test-'));
  const port = await unusedPort();
  const server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const {entries, manifest} = require('../mods/mechanics-package.js').loadOfficialMechanics();
  const modsResponse = await fetch(`http://127.0.0.1:${port}/api/mods`);
  assert.equal(modsResponse.status, 200);
  assert.deepEqual(await modsResponse.json(), {loaded: [{
    id: manifest.id, name: manifest.name, version: manifest.version, source: 'official'
  }]});
  for (const name of ['content.js', 'recipes.js', 'visuals.js']) {
    const response = await fetch(`http://127.0.0.1:${port}/mods/mechanics/${name}`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), Buffer.from(entries[name]));
  }
});

test('new metal items and press workbench survive a server restart', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-metal-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guestResponse = await fetch(base + '/api/auth/guest', {method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}});
  const cookie = guestResponse.headers.get('set-cookie').split(';')[0];
  const guest = await guestResponse.json();
  const types = ['zinc_ore', 'zinc_ingot', 'iron_nugget', 'zinc_nugget', 'galvanized_iron_ingot', 'press_table'];
  const profile = {hotbarItems: [...types.map(type => ({type, count: 1})), ...Array(3).fill(null)],
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: {x: 1, y: 10, z: 2}};
  const save = await fetch(base + '/api/player-profile', {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1',
      Authorization: `Bearer ${guest.token}`, 'X-Profile-Revision': '0'}, body: JSON.stringify(profile)
  });
  assert.equal(save.status, 200);
  let socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: guest.token}});
  const ready = once(socket, 'worldEdits');
  socket.connect();
  await ready;
  const edit = {x: 0, y: 2, z: 1, removed: false, placedType: 'press_table'};
  assert.deepEqual(await socket.timeout(3000).emitWithAck('blockEdit', edit), {ok: true});
  socket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await (await fetch(base + '/api/auth/guest', {
    method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}
  })).json();
  assert.deepEqual(restored.profile.hotbarItems, profile.hotbarItems);
  socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: restored.token}});
  t.after(() => socket.disconnect());
  const world = once(socket, 'worldEdits');
  socket.connect();
  assert.ok((await world)[0].some(saved => saved.placedType === 'press_table' && saved.x === 0 && saved.y === 2 && saved.z === 1));
});

test('mechanical turns synchronize within a room and orientations survive restart', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-mechanical-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guestResponse = await fetch(base + '/api/auth/guest', {method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}});
  const cookie = guestResponse.headers.get('set-cookie').split(';')[0];
  const guest = await guestResponse.json();
  async function connect(token, room) {
    const socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room}, auth: {token}});
    sockets.push(socket);
    const world = once(socket, 'worldEdits');
    const snapshot = once(socket, 'mechanicalSnapshot');
    socket.connect();
    return {socket, world: (await world)[0], snapshot: (await snapshot)[0]};
  }
  const first = await connect(guest.token, 'lobby1');
  const second = await connect(guest.token, 'lobby1');
  const elsewhere = await connect(guest.token, 'lobby2');
  let outsideEvents = 0;
  elsewhere.socket.on('mechanicalTurn', () => outsideEvents++);
  const crank = {x: 0, y: 2, z: 0, removed: false, placedType: 'turn_crank', axis: 'x', facing: -1};
  const large = {x: 1, y: 2, z: 0, removed: false, placedType: 'large_gear', axis: 'x'};
  const small = {x: 1, y: 3, z: 0, removed: false, placedType: 'small_gear', axis: 'x'};
  for (const edit of [crank, large, small]) assert.equal((await first.socket.timeout(3000).emitWithAck('blockEdit', edit)).ok, true);
  assert.match((await first.socket.timeout(3000).emitWithAck('blockEdit', {...crank, axis: 'bad'})).error, /Invalid/);
  first.socket.emit('move', {x: 0.5, y: 3, z: 0.5});
  const fromFirst = once(first.socket, 'mechanicalTurn');
  const fromSecond = once(second.socket, 'mechanicalTurn');
  assert.equal((await first.socket.timeout(3000).emitWithAck('turnCrank', crank)).ok, true);
  const a = (await fromFirst)[0], b = (await fromSecond)[0];
  assert.deepEqual(a, b);
  assert.equal(a.turn.duration, 1875);
  assert.equal(a.turn.parts.find(part => part.key === '1,3,0').multiplier, -2);
  assert.equal(outsideEvents, 0);
  assert.match((await first.socket.timeout(3000).emitWithAck('turnCrank', crank)).error, /still turning/);
  assert.match((await first.socket.timeout(3000).emitWithAck('blockEdit',
    {...large, placedType: null, axis: undefined})).error, /stops turning/);
  const late = await connect(guest.token, 'lobby1');
  assert.equal(late.snapshot.active.length, 1);
  first.socket.emit('move', {x: 100, y: 3, z: 0});
  assert.match((await first.socket.timeout(3000).emitWithAck('turnCrank', crank)).error, /closer/);
  for (const socket of sockets) socket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await (await fetch(base + '/api/auth/guest', {
    method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}
  })).json();
  const after = await connect(restored.token, 'lobby1');
  assert.deepEqual(after.world.find(edit => edit.placedType === 'turn_crank'), crank);
  assert.equal(after.snapshot.active.length, 0);
});

test('social notices remain available when lobby chat is disabled', () => {
  const source = fs.readFileSync(path.join(root, 'social.js'), 'utf8');
  const start = source.indexOf('    function addChatLine(');
  const end = source.indexOf('    function closePrivate()', start);
  assert.ok(start !== -1 && end !== -1);
  const notices = [], lines = [];
  let focused = false;
  const context = vm.createContext({
    chatEnabled: false, onSocialNotice: text => notices.push(text),
    chatLog: {children: lines, appendChild: line => lines.push(line), scrollHeight: 1},
    chatInput: {focus() { focused = true; }},
    canOpen: () => true,
    document: {createElement: () => ({textContent: ''})}
  });
  vm.runInContext(source.slice(start, end), context);
  context.addChatLine('Friend request received');
  context.openChat();
  assert.deepEqual(notices, ['Friend request received']);
  assert.equal(lines.length, 0);
  assert.equal(focused, false);
  context.chatEnabled = true;
  context.addChatLine('In-game message');
  context.openChat();
  assert.equal(lines[0].textContent, 'In-game message');
  assert.equal(focused, true);
});

test('texture pack selection persists and resolves provided textures with classic fallbacks', () => {
  const packs = require('../texture-packs.js');
  const values = new Map();
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value)
  };
  assert.equal(packs.selected(storage), 'classic');
  packs.select(storage, 'detailed-pixel');
  assert.equal(packs.selected(storage), 'detailed-pixel');
  for (const [kind, name, file] of [
    ['block', 'stone', 'stone'],
    ['block', 'pixame_workbench_front', 'crafting_table_front'],
    ['block', 'short_grass', 'short_grass'],
    ['item', 'wooden_pickaxe', 'wooden_pickaxe']
  ]) {
    assert.equal(packs.url('detailed-pixel', kind, name), `/assets(new%20tpack)/${kind}/${file}.png`);
    assert.ok(fs.existsSync(path.join(root, 'assets(new tpack)', kind, `${file}.png`)));
  }
  for (const kind of ['block', 'item']) {
    for (const file of fs.readdirSync(path.join(root, 'assets(new tpack)', kind)).filter(name => name.endsWith('.png'))) {
      assert.equal(packs.url('detailed-pixel', kind, path.basename(file, '.png')), `/assets(new%20tpack)/${kind}/${file}`);
    }
  }
  assert.equal(packs.url('detailed-pixel', 'block', 'snow'), '/assets/textures/block/snow.png');
  assert.equal(packs.url('detailed-pixel', 'item', 'wooden_axe'), '/assets/textures/item/wooden_axe.png');
  assert.equal(packs.url('classic', 'block', 'stone'), '/assets/textures/block/stone.png');
  packs.select(storage, 'classic');
  assert.equal(packs.selected(storage), 'classic');
  assert.throws(() => packs.select(storage, 'unknown'), /Unknown texture pack/);
  assert.throws(() => packs.url('classic', 'block', '../stone'), /Invalid texture path/);
  storage.setItem('pixame.texture-pack.v1', 'unknown');
  assert.throws(() => packs.selected(storage), /Unknown texture pack/);
});

test('resource search combines category and case-insensitive text matching', () => {
  const source = fs.readFileSync(path.join(root, 'menu.js'), 'utf8');
  const start = source.indexOf('function matchesMarketCard(');
  const end = source.indexOf('function updateMarketResults()', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({});
  vm.runInContext(source.slice(start, end), context);
  const card = {
    dataset: {hubTitle: 'MECHANICAL WORKSHOP', hubDescription: 'Gears and shafts', marketCategory: 'mods'},
    textContent: 'Get creative with gears'
  };
  assert.equal(context.matchesMarketCard(card, 'mods', '  WoRkShOp  '), true);
  assert.equal(context.matchesMarketCard(card, 'all', 'creative'), true);
  assert.equal(context.matchesMarketCard(card, 'textures', 'workshop'), false);
  assert.equal(context.matchesMarketCard(card, 'mods', 'missing'), false);
  const skins = {dataset: {hubTitle: 'PLAYER SKINS', hubDescription: 'Pick a skin',
    marketCategory: 'mods', marketAlias: 'skins'}, textContent: ''};
  assert.equal(context.matchesMarketCard(skins, 'mods', 'skin'), true);
  assert.equal(context.matchesMarketCard(skins, 'skins', 'skin'), true);
});

test('lobby skin selection preserves other settings and rejects malformed storage', () => {
  const skins = require('../player-skins.js');
  const values = new Map();
  const storage = {
    getItem: key => values.has(key) ? values.get(key) : null,
    setItem: (key, value) => values.set(key, value)
  };
  assert.equal(skins.selected(storage), 'classic');
  storage.setItem('pixame.settings.v1', JSON.stringify({cameraView: 'thirdBack', keybindings: {jump: ['KeyJ']}}));
  skins.select(storage, 'frost');
  assert.equal(skins.selected(storage), 'frost');
  assert.deepEqual(JSON.parse(values.get('pixame.settings.v1')),
    {cameraView: 'thirdBack', keybindings: {jump: ['KeyJ']}});
  const pixels = Buffer.alloc(64 * 64 * 4, 17);
  const pack = {id: `custom-${crypto.createHash('sha256').update(pixels).digest('hex')}`,
    name: 'Test skin', pixels: pixels.toString('base64')};
  skins.install(storage, pack);
  assert.throws(() => skins.install(storage, pack), /already loaded/);
  skins.select(storage, pack.id);
  assert.equal(skins.selected(storage), pack.id);
  skins.uninstall(storage, pack.id);
  assert.equal(skins.selected(storage), 'classic');
  assert.equal(skins.packages(storage).length, 0);
  assert.throws(() => skins.select(storage, '../invalid'), /Unknown player skin/);
  values.set('pixame.skin-packages.v1', '{broken');
  assert.throws(() => skins.select(storage, 'ember'), SyntaxError);
  assert.equal(values.get('pixame.skin-packages.v1'), '{broken');
});

test('skin archives accept only bounded manifests and 64x64 PNG files', () => {
  const packages = require('../skin-package.js');
  const png = fs.readFileSync(path.join(root, 'assets', 'skins', 'frost.png'));
  const archive = files => fflate.zipSync(files);
  const manifest = fflate.strToU8(JSON.stringify({format: 1, name: 'Ice'}));
  const good = archive({'manifest.json': manifest, 'skin.png': png});
  assert.equal(packages.unpack(good, fflate).name, 'Ice');
  assert.throws(() => packages.unpack(archive({'manifest.json': manifest, 'skin.png': png,
    'script.js': fflate.strToU8('bad')}), fflate), /unexpected/);
  assert.throws(() => packages.unpack(archive({'manifest.json': fflate.strToU8('x'.repeat(1025)),
    'skin.png': png}), fflate), /oversized/);
  const wrongSize = Buffer.from(png);
  wrongSize.writeUInt32BE(128, 16);
  assert.throws(() => packages.unpack(archive({'manifest.json': manifest, 'skin.png': wrongSize}), fflate), /64 by 64/);
  assert.throws(() => packages.unpack(new Uint8Array(32769), fflate), /32 KB/);
  for (const id of ['frost', 'mechanic', 'ranger', 'ember']) {
    const bytes = fs.readFileSync(path.join(root, 'assets', 'skins', 'packages', `${id}.pixskin`));
    const unpacked = packages.unpack(bytes, fflate);
    assert.ok(unpacked.name);
    assert.deepEqual(Buffer.from(unpacked.png), fs.readFileSync(path.join(root, 'assets', 'skins', `${id}.png`)));
  }
});

test('custom skin pixels are shared only with players in the same room', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-skins-test-'));
  const port = await unusedPort();
  const server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guest = await (await fetch(base + '/api/auth/guest', {method: 'POST',
    headers: {'X-Pixame-Room': 'lobby1'}})).json();
  const created = await fetch(base + '/api/rooms/create', {method: 'POST',
    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${guest.token}`},
    body: JSON.stringify({id: 'privateskins'})});
  assert.equal(created.status, 201);
  async function connect(room) {
    const socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room}, auth: {token: guest.token}});
    sockets.push(socket);
    const ready = once(socket, 'worldEdits');
    socket.connect();
    await ready;
    return socket;
  }
  const first = await connect('lobby1');
  const peer = await connect('lobby1');
  const privateFirst = await connect('privateskins');
  const privatePeer = await connect('privateskins');
  const pixels = Buffer.alloc(64 * 64 * 4, 45);
  const id = `custom-${crypto.createHash('sha256').update(pixels).digest('hex')}`;
  const payload = {id, pixels: pixels.toString('base64')};
  assert.match((await peer.timeout(3000).emitWithAck('setPlayerSkin', {...payload, id: `custom-${'0'.repeat(64)}`})).error, /Invalid/);
  peer.emit('move', {x: 0, y: 3, z: 0, skin: id});
  const spoofed = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing unregistered skin state')), 3000);
    const handler = state => {
      if (!state[peer.id]) return;
      clearTimeout(timer);
      first.off('state', handler);
      resolve(state[peer.id]);
    };
    first.on('state', handler);
  });
  assert.equal(spoofed.skin, 'classic');
  for (const [source, viewer] of [[first, peer], [privateFirst, privatePeer]]) {
    assert.deepEqual(await source.timeout(3000).emitWithAck('setPlayerSkin', payload), {ok: true});
    source.emit('move', {x: 0, y: 3, z: 0, skin: id});
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Missing custom skin state')), 3000);
      const handler = state => {
        if (state[source.id]?.skin !== id) return;
        clearTimeout(timer);
        viewer.off('state', handler);
        resolve();
      };
      viewer.on('state', handler);
    });
    assert.deepEqual(await viewer.timeout(3000).emitWithAck('getPlayerSkin', {player: source.id, id}),
      {ok: true, pixels: payload.pixels});
  }
  assert.match((await peer.timeout(3000).emitWithAck('getPlayerSkin', {player: privateFirst.id, id})).error, /unavailable/);
  const firstId = first.id;
  first.disconnect();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.match((await peer.timeout(3000).emitWithAck('getPlayerSkin', {player: firstId, id})).error, /unavailable/);
});

test('lobby room cards show real room names and join the selected room', () => {
  const source = fs.readFileSync(path.join(root, 'menu.js'), 'utf8');
  const start = source.indexOf('function renderRoomList()');
  const end = source.indexOf('function resetRoomList()', start);
  assert.ok(start !== -1 && end !== -1);
  function element() {
    return {
      children: [], textContent: '', disabled: false,
      replaceChildren() { this.children = []; },
      append(...children) { this.children.push(...children); },
      addEventListener(name, callback) { this[name] = callback; }
    };
  }
  const list = element();
  const calls = [];
  const context = vm.createContext({
    document: {getElementById: () => list, createElement: element},
    roomLists: {public: [{id: '<room>', private: false, requiresPassword: true}], mine: []},
    roomListTab: 'public', roomListState: 'ready', session: {token: 'test'}, busy: false,
    roomInput: {value: ''}, clearRoomPassword: () => calls.push('clear'),
    enterRoom: id => calls.push(id)
  });
  vm.runInContext(source.slice(start, end), context);
  context.renderRoomList();
  const [label, title, button] = list.children[0].children;
  assert.equal(label.textContent, 'PASSWORD PROTECTED');
  assert.equal(title.textContent, '<room>');
  button.click();
  assert.equal(context.roomInput.value, '<room>');
  assert.deepEqual(calls, ['clear', '<room>']);
  context.roomListState = 'error';
  context.renderRoomList();
  assert.match(list.children[0].textContent, /Could not load rooms/);
});

test('room join asks for a password only when required and clears it when switching rooms', async () => {
  const source = fs.readFileSync(path.join(root, 'menu.js'), 'utf8');
  const clearStart = source.indexOf('function clearRoomPassword()');
  const clearEnd = source.indexOf("menu.addEventListener('click'", clearStart);
  const enterStart = source.indexOf('async function enterRoom(');
  const enterEnd = source.indexOf('async function initialize()', enterStart);
  assert.ok(clearStart !== -1 && clearEnd !== -1 && enterStart !== -1 && enterEnd !== -1);
  const requests = [], destinations = [];
  let response = 'ROOM_PASSWORD_REQUIRED';
  const context = vm.createContext({
    URL, session: {token: 'test-token'}, busy: false,
    roomPassword: {value: '', required: false, focus() {}}, roomPasswordRow: {hidden: true},
    message: {textContent: ''}, renderSession() {}, console: {error() {}},
    location: {href: 'http://localhost/', assign: url => destinations.push(url)},
    requestJson: async (url, init) => {
      requests.push(JSON.parse(init.body));
      if (response) throw Object.assign(new Error('Password needed'), {code: response});
      return {id: 'lobby1'};
    }
  });
  vm.runInContext(source.slice(clearStart, clearEnd) + source.slice(enterStart, enterEnd), context);
  await context.enterRoom('locked');
  assert.deepEqual(requests[0], {id: 'locked'});
  assert.equal(context.roomPasswordRow.hidden, false);
  assert.equal(context.roomPassword.required, true);
  context.roomPassword.value = 'wrong';
  response = 'ROOM_PASSWORD_INCORRECT';
  await context.enterRoom('locked');
  assert.deepEqual(requests[1], {id: 'locked', password: 'wrong'});
  assert.equal(context.roomPasswordRow.hidden, false);
  context.clearRoomPassword();
  response = null;
  await context.enterRoom('lobby1');
  assert.deepEqual(requests[2], {id: 'lobby1'});
  assert.equal(context.roomPassword.value, '');
  assert.match(destinations[0], /room=lobby1/);
});

test('room management buttons switch the current player without a username and show errors in settings', async () => {
  const source = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
  const start = source.indexOf('        async function roomManagement(');
  const end = source.indexOf('        async function leaveRoomAndGo(', start);
  assert.ok(start !== -1 && end !== -1);
  const handlers = {}, elements = {}, requests = [];
  for (const id of ['room-management-message', 'room-management-list', 'room-management-form',
    'room-management-player', 'room-management-role', 'room-creative-on', 'room-creative-off',
    'room-self-creative-on', 'room-self-creative-off', 'room-management-refresh']) {
    elements[id] = {
      value: '', textContent: '', children: [],
      addEventListener(type, handler) { handlers[`${id}:${type}`] = handler; },
      replaceChildren() { this.children = []; },
      appendChild(child) { this.children.push(child); }
    };
  }
  let fail = false;
  const context = vm.createContext({
    accountReady: true, accountSession: {token: 'token'}, roomId: '321', socket: {connected: true},
    roomSettings: {addEventListener() {}},
    document: {getElementById: id => elements[id], createElement: () => ({textContent: ''})},
    fetch: async (url, init) => {
      requests.push(init.body ? JSON.parse(init.body) : null);
      return {ok: !fail, json: async () => fail ? {error: 'Permission denied.'} :
        {players: [{username: 'Owner', role: 'owner', creative: true}]}};
    },
    console: {error() {}}
  });
  vm.runInContext(source.slice(start, end), context);
  await handlers['room-self-creative-on:click']();
  assert.equal(JSON.stringify(requests[0]), JSON.stringify({action: 'mode', self: true, creative: true}));
  assert.match(elements['room-management-list'].children[0].textContent, /Owner: owner \/ CREATIVE/);
  assert.match(elements['room-management-message'].textContent, /updated/);
  fail = true;
  await handlers['room-self-creative-off:click']();
  assert.equal(JSON.stringify(requests[2]), JSON.stringify({action: 'mode', self: true, creative: false}));
  assert.equal(elements['room-management-message'].textContent, 'Permission denied.');
});

test('tribe invitations notify players and update the special badge without duplicates', () => {
  const source = fs.readFileSync(path.join(root, 'social.js'), 'utf8');
  const start = source.indexOf('    function updateTribe(data)');
  const end = source.indexOf('    function renderTribe(data)', start);
  const badgeStart = source.indexOf('    function updateSpecialBadge()');
  const badgeEnd = source.indexOf('    function renderTeleportRequests()', badgeStart);
  assert.ok(start !== -1 && end !== -1 && badgeStart !== -1 && badgeEnd !== -1);
  const tribeButton = {}, notices = [], badge = {pending: false};
  const context = vm.createContext({
    knownTribeInvites: new Set(), incomingTeleports: new Map(), tribeButton,
    specialOpen: {
      classList: {toggle: (name, value) => { badge.pending = value; }},
      setAttribute: (name, value) => { badge.label = value; }
    },
    addChatLine: notice => notices.push(notice), renderTribe() {},
    onTribeUpdate() {}, knownAnnouncement: null
  });
  vm.runInContext(source.slice(badgeStart, badgeEnd) + source.slice(start, end), context);
  context.updateTribe({invites: [{id: 'first'}]});
  assert.equal(badge.pending, true);
  assert.match(badge.label, /1 pending/);
  assert.equal(tribeButton.textContent, 'TRIBE (1)');
  assert.equal(notices.length, 1);
  context.updateTribe({invites: [{id: 'first'}]});
  assert.equal(notices.length, 1);
  context.incomingTeleports.set('request', {});
  context.updateTribe({invites: []});
  assert.equal(badge.pending, true);
  context.incomingTeleports.clear();
  context.updateSpecialBadge();
  assert.equal(badge.pending, false);
  assert.doesNotMatch(badge.label, /pending/);
  assert.equal(tribeButton.textContent, 'TRIBE');
});

async function unusedPort() {
  const socket = net.createServer();
  socket.listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

async function startServer(directory, port, extraEnv = {}) {
  const child = spawn(process.execPath, ['-e', stub], {
    cwd: root,
    env: { ...process.env, PORT: String(port), PIXAME_SAVE_DIRECTORY: directory, GOOGLE_CLIENT_ID: clientId, ...extraEnv },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  for (let attempt = 0; attempt < 300; attempt++) {
    if (child.exitCode !== null) throw new Error(`Test server exited: ${output}`);
    if (output.includes('Server listening')) return child;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  child.kill();
  throw new Error(`Test server did not start: ${output}`);
}

async function stopServer(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

test('menu ads load only on a large home screen and hide on other screens', async () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const squareTemplate = fs.readFileSync(path.join(root, 'menu-square-ad.html'), 'utf8');
  const nativeTemplate = fs.readFileSync(path.join(root, 'menu-native-ad.html'), 'utf8');
  assert.match(html, /id="menu-square-ad-frame"[^>]*sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"/s);
  assert.match(html, /id="menu-native-ad-frame"[^>]*sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"/s);
  assert.match(squareTemplate, /'height'\s*:\s*250/);
  assert.match(squareTemplate, /'width'\s*:\s*300/);
  assert.match(squareTemplate, /https:\/\/bauval\.org\/22\/8720f0288ea41d6e44119471ed368fd9/);
  assert.match(nativeTemplate, /https:\/\/bauval\.org\/21\/48d62869ea0332b2ed5cdf7f89bdcbb6/);
  assert.match(nativeTemplate, /id="container-48d62869ea0332b2ed5cdf7f89bdcbb6"/);
  const source = fs.readFileSync(path.join(root, 'menu.js'), 'utf8');
  const start = source.indexOf('function updateMenuAd()');
  const end = source.indexOf('function showMenuSection(', start);
  assert.ok(start !== -1 && end !== -1);
  const home = {hidden: false};
  const menu = {hidden: false, querySelector: () => home};
  function makeAd(template) {
    let src;
    return {
      container: {hidden: true},
      frame: {hasAttribute: () => src !== undefined, get src() { return src; }, set src(value) { src = value; }},
      viewport: {matches: false, addEventListener(event, callback) { this.onResize = callback; }},
      template, markup: null, loading: false
    };
  }
  const banner = makeAd('/menu-ad.html');
  const square = makeAd('/menu-square-ad.html');
  const native = makeAd('/menu-native-ad.html');
  const menuAds = [banner, square, native];
  const pending = new Map();
  const fetch = url => new Promise(resolve => { pending.set(url, resolve); });
  const context = vm.createContext({home, menu, menuAds, fetch});
  vm.runInContext(source.slice(start, end), context);
  assert.equal(banner.frame.src, undefined);
  assert.equal(square.frame.src, undefined);
  assert.equal(native.frame.src, undefined);
  banner.viewport.matches = true;
  banner.viewport.onResize();
  assert.equal(banner.container.hidden, false);
  assert.equal(square.container.hidden, true);
  assert.equal(pending.has('/menu-square-ad.html'), false);
  assert.equal(pending.has('/menu-native-ad.html'), false);
  square.viewport.matches = true;
  square.viewport.onResize();
  assert.equal(square.container.hidden, false);
  assert.equal(native.container.hidden, true);
  native.viewport.matches = true;
  native.viewport.onResize();
  assert.equal(native.container.hidden, false);
  home.hidden = true;
  context.updateMenuAd();
  assert.equal(banner.container.hidden, true);
  assert.equal(square.container.hidden, true);
  assert.equal(native.container.hidden, true);
  pending.get('/menu-ad.html')({ok: true, text: async () => '<p>banner</p>'});
  pending.get('/menu-square-ad.html')({ok: true, text: async () => '<p>square</p>'});
  pending.get('/menu-native-ad.html')({ok: true, text: async () => '<p>native</p>'});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(banner.frame.src, undefined);
  assert.equal(square.frame.src, undefined);
  assert.equal(native.frame.src, undefined);
  home.hidden = false;
  menu.hidden = true;
  context.updateMenuAd();
  assert.equal(banner.container.hidden, true);
  assert.equal(square.container.hidden, true);
  assert.equal(native.container.hidden, true);
  menu.hidden = false;
  context.updateMenuAd();
  assert.equal(banner.frame.src, `data:text/html;charset=utf-8,${encodeURIComponent('<p>banner</p>')}`);
  assert.equal(square.frame.src, `data:text/html;charset=utf-8,${encodeURIComponent('<p>square</p>')}`);
  assert.equal(native.frame.src, `data:text/html;charset=utf-8,${encodeURIComponent('<p>native</p>')}`);
  native.viewport.matches = false;
  native.viewport.onResize();
  assert.equal(native.container.hidden, true);
  assert.equal(square.container.hidden, false);
  square.viewport.matches = false;
  square.viewport.onResize();
  assert.equal(square.container.hidden, true);
  assert.equal(banner.container.hidden, false);

  const retry = makeAd('/retry.html');
  retry.viewport.matches = true;
  context.menuAds = [retry];
  const errors = [];
  context.console = {error: (...args) => errors.push(args)};
  context.fetch = async () => ({ok: false, status: 503});
  context.updateMenuAd();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retry.frame.src, undefined);
  assert.equal(errors.length, 1);
  context.fetch = async () => ({ok: true, text: async () => '<p>retry</p>'});
  context.updateMenuAd();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(retry.frame.src, `data:text/html;charset=utf-8,${encodeURIComponent('<p>retry</p>')}`);
});

test('corrupt legacy saves prevent startup without changing the files', {timeout: 30000}, async t => {
  const cases = [
    ['accounts.json', '{"broken"'],
    ['accounts.json', '[]'],
    ['players.json', '{"broken"'],
    ['players.json', '[]'],
    ['world.json', '{"broken"'],
    ['world.json', '{}'],
    ['furnace-state.json', '{"profiles":[],"furnaces":{}}']
  ];
  for (const [filename, contents] of cases) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-invalid-save-'));
    t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
    const file = path.join(directory, filename);
    fs.writeFileSync(file, contents);
    const port = await unusedPort();
    await assert.rejects(async () => {
      const server = await startServer(directory, port);
      await stopServer(server);
    }, /refusing to overwrite/i);
    assert.equal(fs.readFileSync(file, 'utf8'), contents);
  }
});

test('invalid room state is not loaded or overwritten', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-invalid-room-'));
  const roomDirectory = path.join(directory, 'rooms', 'lobby1');
  fs.mkdirSync(roomDirectory, {recursive: true});
  const file = path.join(roomDirectory, 'furnace-state.json');
  const contents = '{"profiles":[],"furnaces":{},"revisions":{}}';
  fs.writeFileSync(file, contents);
  const port = await unusedPort();
  const server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/auth/guest`, {
    method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}
  });
  assert.equal(response.status, 500);
  assert.equal(fs.readFileSync(file, 'utf8'), contents);
});

test('failed account saves do not create an in-memory account', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-account-failure-'));
  const port = await unusedPort();
  const server = await startServer(directory, port, {PIXAME_TEST_FAIL_ACCOUNT: '1'});
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(`http://127.0.0.1:${port}/api/auth/signup`, {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({username: 'SaveFailure', password: 'password123'})
    });
    assert.equal(response.status, 500);
  }
  assert.equal(fs.existsSync(path.join(directory, 'accounts.json')), false);
});

test('village dogs synchronize, have one owner and persist independently by room', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-dogs-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  async function guest(cookie) {
    const response = await fetch(base + '/api/auth/guest', {
      method: 'POST', headers: cookie ? {Cookie: cookie} : {}
    });
    assert.equal(response.status, 200);
    return {account: await response.json(), cookie: response.headers.get('set-cookie').split(';')[0]};
  }
  async function connect(token, room) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
      query: {room}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    const connected = once(socket, 'connect');
    socket.connect();
    await connected;
    return socket;
  }
  function waitForDog(socket, predicate) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.off('villageEntities', listener); reject(new Error('Timed out waiting for dog')); }, 8000);
      function listener(entities) {
        const dog = entities.find(entity => entity.kind === 'dog' && predicate(entity));
        if (!dog) return;
        clearTimeout(timer);
        socket.off('villageEntities', listener);
        resolve(dog);
      }
      socket.on('villageEntities', listener);
    });
  }
  function tame(socket, id) {
    return new Promise((resolve, reject) => socket.timeout(5000).emit('tameDog', id,
      (error, result) => error ? reject(error) : resolve(result)));
  }
  const alice = await guest(), bob = await guest();
  const first = await connect(alice.account.token, 'lobby1');
  const second = await connect(bob.account.token, 'lobby1');
  const dogPromise = waitForDog(first, dog => dog.id === 'dog:-5,4:0');
  first.emit('move', {x: -587, y: 6.8, z: 566});
  second.emit('move', {x: -587, y: 6.8, z: 566});
  const dog = await dogPromise;
  const position = {x: dog.x, y: dog.y + 1.8, z: dog.z};
  first.emit('move', position);
  second.emit('move', position);
  const results = await Promise.all([tame(first, dog.id), tame(second, dog.id)]);
  assert.equal(results.filter(result => result.ok).length, 1);
  assert.match(results.find(result => result.error).error, /owner/);
  const winner = results[0].ok ? alice : bob;
  const dogFile = path.join(directory, 'rooms', 'lobby1', 'village-dogs.json');
  const stored = JSON.parse(fs.readFileSync(dogFile, 'utf8'));
  assert.ok(stored[dog.id].owner);
  assert.equal(fs.existsSync(path.join(directory, 'rooms', 'lobby2', 'village-dogs.json')), false);
  const third = await connect(bob.account.token, 'lobby2');
  const otherRoomDog = waitForDog(third, item => item.id === dog.id);
  third.emit('move', {x: -586, y: 6.8, z: 567});
  const separate = await otherRoomDog;
  assert.equal(separate.owner, null);
  third.emit('move', {x: separate.x, y: separate.y + 1.8, z: separate.z});
  assert.equal((await tame(third, separate.id)).ok, true);
  assert.ok(fs.existsSync(path.join(directory, 'rooms', 'lobby2', 'village-dogs.json')));
  first.disconnect(); second.disconnect(); third.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await guest(winner.cookie);
  const socket = await connect(restored.account.token, 'lobby1');
  const restoredDog = waitForDog(socket, item => item.id === dog.id && item.owner === stored[dog.id].owner);
  socket.emit('move', position);
  assert.equal((await restoredDog).owner, stored[dog.id].owner);
  socket.disconnect();
  await stopServer(server);
  fs.writeFileSync(dogFile, '{"invalid":{}}');
  server = await startServer(directory, port);
  assert.equal((await fetch(base + '/api/auth/session', {headers: {'X-Pixame-Room': 'lobby1'}})).status, 500);
  assert.equal(fs.readFileSync(dogFile, 'utf8'), '{"invalid":{}}');
});

test('the local chat backup is not served by the game server', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-chat-privacy-test-'));
  const port = await unusedPort();
  const server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  for (const pathname of ['/chat.json', '/CHAT.JSON', '/%63hat.json']) {
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
    assert.equal(response.status, 404);
  }
});

test('local inventory converts legacy sticks and preserves other stacks', () => {
  const source = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
  const start = source.indexOf('        function readSavedSlots(');
  const end = source.indexOf('        try {', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({itemDefinitions: {wood: {label: 'Wood'}, planks: {label: 'Planks'}}});
  vm.runInContext(source.slice(start, end), context);
  const slots = [{type: 'spark:furniture/chair/black', count: 2}, {type: 'wood', count: 3}];
  assert.deepEqual(JSON.parse(JSON.stringify(context.readSavedSlots(slots, 2))), [null, slots[1]]);
  const oldHotbar = [{type: 'wood', count: 3}, ...Array(7).fill(null)];
  assert.deepEqual(JSON.parse(JSON.stringify(context.readSavedSlots(oldHotbar, 9))), [...oldHotbar, null]);
  const mixed = [{type: 'sticks', count: 99}, {type: 'planks', count: 3}, {type: 'sticks', count: 1}];
  assert.deepEqual(JSON.parse(JSON.stringify(context.readSavedSlots(mixed, 3))),
    [{type: 'planks', count: 99}, {type: 'planks', count: 3}, {type: 'planks', count: 1}]);
});

test('legacy stick stacks migrate once and stale clients cannot restore them', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-stick-migration-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guestResponse = await fetch(base + '/api/auth/guest', {method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}});
  const cookie = guestResponse.headers.get('set-cookie').split(';')[0];
  const guest = await guestResponse.json();
  const headers = {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1', Authorization: `Bearer ${guest.token}`};
  const profile = {hotbarItems: [{type: 'planks', count: 2}, ...Array(8).fill(null)],
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: {x: 1, y: 10, z: 2}};
  const save = (value, revision) => fetch(base + '/api/player-profile', {
    method: 'POST', headers: {...headers, 'X-Profile-Revision': String(revision)}, body: JSON.stringify(value)
  });
  assert.equal((await save(profile, 0)).status, 200);
  await stopServer(server);
  const statePath = path.join(directory, 'rooms', 'lobby1', 'furnace-state.json');
  const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  const id = Object.keys(state.profiles)[0];
  state.profiles[id].hotbarItems[0] = {type: 'sticks', count: 99};
  state.profiles[id].backpackItems[4] = {type: 'sticks', count: 3};
  fs.writeFileSync(statePath, JSON.stringify(state));
  server = await startServer(directory, port);
  const restored = await (await fetch(base + '/api/auth/guest', {
    method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}
  })).json();
  assert.deepEqual(restored.profile.hotbarItems[0], {type: 'planks', count: 99});
  assert.deepEqual(restored.profile.backpackItems[4], {type: 'planks', count: 3});
  assert.equal(restored.revision, 2);
  const stored = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.deepEqual(stored.profiles[id], restored.profile);
  assert.equal(stored.revisions[id], 2);
  const staleHeaders = {...headers, Authorization: `Bearer ${restored.token}`, 'X-Profile-Revision': '1'};
  const stale = await fetch(base + '/api/player-profile', {method: 'POST', headers: staleHeaders, body: JSON.stringify(profile)});
  assert.equal(stale.status, 409);
  const obsolete = {...restored.profile, hotbarItems: [{type: 'sticks', count: 1}, ...Array(8).fill(null)]};
  const oldClient = await fetch(base + '/api/player-profile', {
    method: 'POST', headers: {...staleHeaders, 'X-Profile-Revision': '2'}, body: JSON.stringify(obsolete)
  });
  assert.equal(oldClient.status, 409);
  assert.match((await oldClient.json()).error, /refresh/i);
  const socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: restored.token}});
  t.after(() => socket.disconnect());
  const ready = once(socket, 'worldEdits');
  socket.connect();
  await ready;
  const furnace = {x: 0, y: 2, z: 1, removed: false, placedType: 'furnace'};
  assert.deepEqual(await socket.timeout(3000).emitWithAck('blockEdit', furnace), {ok: true});
  const oldFurnace = await fetch(base + '/api/furnace', {
    method: 'POST', headers: {...headers, Authorization: `Bearer ${restored.token}`},
    body: JSON.stringify({...furnace, action: 'insert', slot: 'fuel', container: 'hotbarItems',
      index: 0, revision: 2, profile: obsolete})
  });
  assert.equal(oldFurnace.status, 409);
  assert.match((await oldFurnace.json()).error, /refresh/i);
  socket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  await fetch(base + '/api/auth/guest', {method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}});
  assert.equal(JSON.parse(fs.readFileSync(statePath, 'utf8')).revisions[id], 2);
});

test('nine-slot profiles survive restart and reject outdated eight-slot writes', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-hotbar-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  let socket;
  t.after(async () => {
    if (socket) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guestResponse = await fetch(base + '/api/auth/guest', {method: 'POST'});
  const cookie = guestResponse.headers.get('set-cookie').split(';')[0];
  const guest = await guestResponse.json();
  const headers = {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1', Authorization: `Bearer ${guest.token}`};
  const oldProfile = {
    hotbarItems: [{type: 'stone', count: 2}, ...Array(7).fill(null)],
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: {x: 1, y: 10, z: 2}
  };
  const save = (profile, revision) => fetch(base + '/api/player-profile', {
    method: 'POST', headers: {...headers, 'X-Profile-Revision': String(revision)}, body: JSON.stringify(profile)
  });
  assert.equal((await save(oldProfile, 0)).status, 200);
  const updated = {...oldProfile, hotbarItems: [...oldProfile.hotbarItems, {type: 'coal', count: 3}], selectedHotbarIndex: 8};
  assert.equal((await save(updated, 1)).status, 200);
  const stale = await save({...oldProfile, hotbarItems: Array(8).fill(null)}, 2);
  assert.equal(stale.status, 409);
  assert.match((await stale.json()).error, /refresh/i);
  socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: guest.token}});
  const ready = once(socket, 'worldEdits');
  socket.connect();
  await ready;
  const furnace = {x: 0, y: 2, z: 1, removed: false, placedType: 'furnace'};
  assert.deepEqual(await socket.timeout(3000).emitWithAck('blockEdit', furnace), {ok: true});
  const furnaceAction = {x: 0, y: 2, z: 1, action: 'insert', slot: 'fuel', container: 'hotbarItems', index: 0, revision: 2};
  const useFurnace = profile => fetch(base + '/api/furnace', {
    method: 'POST', headers, body: JSON.stringify({...furnaceAction, profile, index: profile.hotbarItems.length - 1})
  });
  assert.equal((await useFurnace(oldProfile)).status, 409);
  const inserted = await useFurnace(updated);
  assert.equal(inserted.status, 200);
  const furnaceResult = await inserted.json();
  assert.equal(furnaceResult.profile.hotbarItems[8].count, 2);
  updated.hotbarItems[8].count = 2;
  socket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await (await fetch(base + '/api/auth/guest', {
    method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}
  })).json();
  assert.deepEqual(restored.profile.hotbarItems, updated.hotbarItems);
  assert.equal(restored.profile.selectedHotbarIndex, 8);
});

test('retired Spark data is removed from old rooms without losing other saved data', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-retired-block-test-'));
  const roomDirectory = path.join(directory, 'rooms', 'lobby1');
  fs.mkdirSync(roomDirectory, {recursive: true});
  const world = [
    {x: 1, y: 2, z: 3, removed: true, placedType: 'spark:furniture/chair/black'},
    {x: 2, y: 2, z: 3, removed: false, placedType: 'spark:nature/flower'},
    {x: 3, y: 2, z: 3, removed: false, placedType: 'stone'}
  ];
  const profile = {
    hotbarItems: [{type: 'spark:furniture/chair/black', count: 2}, {type: 'wood', count: 3}, ...Array(6).fill(null)],
    backpackItems: [{type: 'spark:nature/flower', count: 1}, ...Array(26).fill(null)],
    selectedHotbarIndex: 1, position: {x: 1, y: 5, z: 3}
  };
  const state = {profiles: {player: profile}, furnaces: {'3,2,3': {input: null, fuel: null, output: null, endAt: null}},
    revisions: {player: 4}, extra: 'preserved'};
  for (const dir of [directory, roomDirectory]) {
    fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(world));
    fs.writeFileSync(path.join(dir, 'furnace-state.json'), JSON.stringify(state));
  }
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const guest = await fetch(`${base}/api/auth/guest`, {method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}});
  assert.equal(guest.status, 200);
  const {token} = await guest.json();
  const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
    query: {room: 'lobby1'}, auth: {token}, timeout: 3000});
  t.after(() => socket.disconnect());
  const worldEdits = once(socket, 'worldEdits');
  socket.connect();
  const [delivered] = await worldEdits;
  assert.deepEqual(delivered, [{...world[0], placedType: null}, {...world[1], placedType: null}, world[2]]);
  socket.disconnect();
  for (const dir of [directory, roomDirectory]) {
    const savedWorld = JSON.parse(fs.readFileSync(path.join(dir, 'world.json'), 'utf8'));
    assert.deepEqual(savedWorld, [{...world[0], placedType: null}, {...world[1], placedType: null}, world[2]]);
    const savedState = JSON.parse(fs.readFileSync(path.join(dir, 'furnace-state.json'), 'utf8'));
    assert.equal(savedState.profiles.player.hotbarItems[0], null);
    assert.deepEqual(savedState.profiles.player.hotbarItems[1], {type: 'wood', count: 3});
    assert.equal(savedState.profiles.player.backpackItems[0], null);
    assert.deepEqual(savedState.furnaces, state.furnaces);
    assert.deepEqual(savedState.revisions, state.revisions);
    assert.equal(savedState.extra, 'preserved');
    assert.deepEqual(savedState.profiles.player.position, profile.position);
  }
  assert.equal((await fetch(`${base}/api/spark-blocks`)).status, 404);
  assert.equal((await fetch(`${base}/api/spark-block-models`)).status, 404);
  await stopServer(server);
  server = await startServer(directory, port);
  assert.equal((await fetch(`${base}/api/auth/guest`, {method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}})).status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(roomDirectory, 'world.json'), 'utf8')),
    [{...world[0], placedType: null}, {...world[1], placedType: null}, world[2]]);
});

test('failed retired block migration refuses to load without overwriting the old room', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-retired-block-failure-'));
  const roomDirectory = path.join(directory, 'rooms', 'lobby1');
  fs.mkdirSync(roomDirectory, {recursive: true});
  const worldPath = path.join(roomDirectory, 'world.json');
  const world = [{x: 1, y: 2, z: 3, removed: true, placedType: 'spark:furniture/chair/black'}];
  fs.writeFileSync(worldPath, JSON.stringify(world));
  const port = await unusedPort();
  const server = await startServer(directory, port, {PIXAME_TEST_FAIL_WORLD: '1'});
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const response = await fetch(`http://127.0.0.1:${port}/api/auth/guest`, {
    method: 'POST', headers: {'X-Pixame-Room': 'lobby1'}
  });
  assert.equal(response.status, 500);
  assert.deepEqual(JSON.parse(fs.readFileSync(worldPath, 'utf8')), world);
});

test('tribes are room-scoped, leader-managed and survive restart', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-tribe-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const request = (url, body, token, room = 'lobby1') => fetch(base + url, {
    method: body ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json', 'X-Pixame-Room': room, ...(token ? {Authorization: `Bearer ${token}`} : {})},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  const sign = async (endpoint, username) => {
    const response = await request(`/api/auth/${endpoint}`, {username, password: 'password123'});
    assert.equal(response.status, endpoint === 'signup' ? 201 : 200);
    return (await response.json()).token;
  };
  let alice = await sign('signup', 'TribeAlice');
  let bob = await sign('signup', 'TribeBob');
  const bobMenu = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {scope: 'menu'}, auth: {token: bob}, timeout: 3000});
  const aliceMenu = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {scope: 'menu'}, auth: {token: alice}, timeout: 3000});
  t.after(() => { bobMenu.disconnect(); aliceMenu.disconnect(); });
  bobMenu.connect();
  aliceMenu.connect();
  await Promise.all([once(bobMenu, 'connect'), once(aliceMenu, 'connect')]);
  const unexpectedInvites = [];
  aliceMenu.on('tribeInvitation', invite => unexpectedInvites.push(invite));
  const post = (token, body, room) => request('/api/tribe', body, token, room);
  assert.equal((await request('/api/tribe')).status, 401);
  assert.equal((await post(alice, {action: 'create', name: 'Builders'})).status, 200);
  assert.equal((await post(alice, {action: 'create', name: 'Other'})).status, 409);
  assert.equal((await post(bob, {action: 'create', name: 'builders'})).status, 409);
  assert.equal((await post(bob, {action: 'disband'})).status, 403);
  const inviteNotice = once(bobMenu, 'tribeInvitation');
  assert.equal((await post(alice, {action: 'invite', username: 'TribeBob'})).status, 200);
  assert.deepEqual((await inviteNotice)[0], {room: 'lobby1', name: 'Builders', leader: 'TribeAlice'});
  assert.deepEqual(unexpectedInvites, []);
  await stopServer(server);
  server = await startServer(directory, port);
  alice = await sign('login', 'TribeAlice');
  bob = await sign('login', 'TribeBob');
  let view = await (await request('/api/tribe', null, bob)).json();
  assert.equal(view.invites.length, 1);
  const tribeId = view.invites[0].id;
  assert.equal((await post(bob, {action: 'accept', tribeId})).status, 200);
  assert.equal((await post(bob, {action: 'accept', tribeId})).status, 404);
  assert.equal((await post(bob, {action: 'invite', username: 'TribeAlice'})).status, 403);
  assert.equal((await post(alice, {action: 'leave'})).status, 403);
  view = await (await request('/api/tribe', null, bob, 'lobby2')).json();
  assert.equal(view.tribe, null);
  assert.equal((await post(bob, {action: 'create', name: 'Separate'}, 'lobby2')).status, 200);

  await stopServer(server);
  server = await startServer(directory, port);
  alice = await sign('login', 'TribeAlice');
  bob = await sign('login', 'TribeBob');
  view = await (await request('/api/tribe', null, alice)).json();
  assert.equal(view.tribe.name, 'Builders');
  assert.equal(view.tribe.members.length, 2);
  const member = view.tribe.members.find(entry => entry.username === 'TribeBob');
  assert.equal((await post(alice, {action: 'remove', id: member.id})).status, 200);
  assert.equal((await (await request('/api/tribe', null, bob)).json()).tribe, null);
  assert.equal((await post(alice, {action: 'disband'})).status, 200);
  assert.equal((await (await request('/api/tribe', null, alice)).json()).tribe, null);
  assert.equal((await (await request('/api/tribe', null, bob, 'lobby2')).json()).tribe.name, 'Separate');
});

test('room and tribe roles, creative mode and protected chunks persist and enforce permissions', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-permissions-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const request = (url, body, token, room = '321') => fetch(base + url, {
    method: body ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json', 'X-Pixame-Room': room, ...(token ? {Authorization: `Bearer ${token}`} : {})},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  const sign = async (endpoint, username) => {
    const response = await request(`/api/auth/${endpoint}`, {username, password: 'password123'}, null, 'lobby1');
    assert.equal(response.status, endpoint === 'signup' ? 201 : 200);
    return (await response.json()).token;
  };
  let owner = await sign('signup', 'RoleOwner');
  let deputy = await sign('signup', 'RoleDeputy');
  let member = await sign('signup', 'RoleMember');
  assert.equal((await request('/api/rooms/join', {id: '321'}, owner, 'lobby1')).status, 200);
  const manage = (token, body) => request('/api/rooms/management', body, token);
  assert.equal((await manage(owner, {action: 'role', username: 'RoleDeputy', role: 'co-owner'})).status, 200);
  assert.equal((await manage(deputy, {action: 'role', username: 'RoleOwner', role: 'member'})).status, 403);
  assert.equal((await manage(deputy, {action: 'role', username: 'RoleMember', role: 'admin'})).status, 200);
  assert.equal((await manage(member, {action: 'mode', username: 'RoleMember', creative: true})).status, 403);
  assert.equal((await manage(member, {action: 'mode', self: true, creative: true})).status, 403);
  assert.equal((await manage(deputy, {action: 'mode', username: 'RoleMember', creative: true})).status, 200);
  assert.equal((await (await request('/api/rooms/current?id=321', null, member)).json()).creative, true);
  assert.equal((await request('/api/admin/status', null, member)).status, 403);
  const tribe = (token, body) => request('/api/tribe', body, token);
  assert.equal((await tribe(owner, {action: 'create', name: 'Guardians'})).status, 200);
  assert.equal((await tribe(owner, {action: 'invite', username: 'RoleDeputy'})).status, 200);
  let view = await (await tribe(deputy, null)).json();
  const tribeId = view.invites[0].id;
  assert.equal((await tribe(deputy, {action: 'accept', tribeId})).status, 200);
  view = await (await tribe(owner, null)).json();
  const deputyId = view.tribe.members.find(item => item.username === 'RoleDeputy').id;
  assert.equal((await tribe(owner, {action: 'role', id: deputyId, role: 'co-owner'})).status, 200);
  assert.equal((await tribe(deputy, {action: 'announce', text: 'Build safely'})).status, 200);
  assert.equal((await (await tribe(owner, null)).json()).tribe.announcement, 'Build safely');
  assert.equal((await tribe(deputy, {action: 'invite', username: 'RoleMember'})).status, 200);
  assert.equal((await tribe(member, {action: 'accept', tribeId})).status, 200);
  view = await (await tribe(owner, null)).json();
  const memberId = view.tribe.members.find(item => item.username === 'RoleMember').id;
  assert.equal((await tribe(deputy, {action: 'role', id: memberId, role: 'co-owner'})).status, 403);
  assert.equal((await tribe(deputy, {action: 'role', id: memberId, role: 'admin'})).status, 200);
  assert.equal((await tribe(deputy, {action: 'title', id: memberId, title: 'Builder'})).status, 200);
  assert.equal((await (await tribe(member, null)).json()).tribe.members.find(item => item.id === memberId).title, 'Builder');
  const connect = async token => {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {room: '321'}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    const initialPermissions = once(socket, 'roomPermissions');
    socket.connect();
    await once(socket, 'connect');
    await initialPermissions;
    return socket;
  };
  let a = await connect(owner);
  let b = await connect(deputy);
  const secondOwner = await connect(owner);
  let ownerPermissions = once(a, 'roomPermissions');
  const secondOwnerPermissions = once(secondOwner, 'roomPermissions');
  assert.equal((await manage(owner, {action: 'mode', self: true, username: 'RoleMember', creative: true})).status, 200);
  assert.deepEqual((await ownerPermissions)[0], {role: 'owner', creative: true});
  assert.deepEqual((await secondOwnerPermissions)[0], {role: 'owner', creative: true});
  assert.equal((await (await request('/api/rooms/current?id=321', null, owner)).json()).creative, true);
  assert.equal((await manage(deputy, {action: 'mode', username: 'RoleOwner', creative: false})).status, 403);
  assert.equal((await manage(owner, {action: 'mode', username: 'RoleOwner', creative: false})).status, 200);
  assert.equal((await (await request('/api/rooms/current?id=321', null, owner)).json()).creative, false);
  assert.equal((await manage(owner, {action: 'mode', username: 'RoleOwner', creative: true})).status, 200);
  assert.equal((await manage(deputy, {action: 'mode', self: true, creative: true})).status, 200);
  assert.equal((await (await request('/api/rooms/current?id=321', null, deputy)).json()).creative, true);
  const edit = (socket, x, z, placedType) => socket.timeout(3000).emitWithAck('blockEdit', {x, y: 3, z, removed: false, placedType});
  assert.deepEqual(await edit(a, -2, -2, 'furnace'), {ok: true});
  assert.deepEqual(await edit(a, -1, -1, 'protector'), {ok: true});
  const conflict = await a.timeout(3000).emitWithAck('blockEdit', {
    x: -2, y: 3, z: -2, removed: false, placedType: null,
    expected: {removed: false, placedType: null}
  });
  assert.match(conflict.error, /changed/);
  assert.match((await edit(b, -2, -2, null)).error, /protected/);
  assert.deepEqual(await edit(b, 0, -1, 'stone'), {ok: true});
  assert.equal((await request('/api/furnace', {x: -2, y: 3, z: -2, action: 'view'}, deputy)).status, 403);
  assert.equal((await tribe(owner, {action: 'disband'})).status, 409);
  await stopServer(server);
  server = await startServer(directory, port);
  owner = await sign('login', 'RoleOwner');
  deputy = await sign('login', 'RoleDeputy');
  member = await sign('login', 'RoleMember');
  assert.equal((await (await request('/api/rooms/current?id=321', null, member)).json()).creative, true);
  assert.equal((await (await request('/api/rooms/current?id=321', null, owner)).json()).creative, true);
  view = await (await tribe(owner, null)).json();
  assert.equal(view.tribe.announcement, 'Build safely');
  assert.equal(view.tribe.members.find(item => item.id === memberId).title, 'Builder');
  a = await connect(owner);
  b = await connect(deputy);
  ownerPermissions = once(a, 'roomPermissions');
  assert.equal((await manage(owner, {action: 'mode', self: true, creative: false})).status, 200);
  assert.deepEqual((await ownerPermissions)[0], {role: 'owner', creative: false});
  assert.match((await edit(b, -3, -1, 'stone')).error, /protected/);
  assert.deepEqual(await edit(a, -1, -1, null), {ok: true});
  assert.deepEqual(await edit(b, -3, -1, 'stone'), {ok: true});
  assert.equal((await tribe(deputy, {action: 'remove', id: memberId})).status, 200);
  assert.equal((await tribe(member, {action: 'create', name: 'OtherTribe'})).status, 200);
  assert.equal((await tribe(deputy, {action: 'restore', id: memberId})).status, 409);
  assert.equal((await tribe(member, {action: 'disband'})).status, 200);
  assert.equal((await tribe(deputy, {action: 'restore', id: memberId})).status, 200);
});

test('teleport requests require the intended player to consent and stay in the same room', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-teleport-requests-'));
  const port = await unusedPort();
  const server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  async function connect(username, room) {
    const response = await fetch(`${base}/api/auth/signup`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1'},
      body: JSON.stringify({username, password: 'password123'})
    });
    const {token} = await response.json();
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {room}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    const {code} = await socket.timeout(3000).emitWithAck('friendsList');
    socket.emit('move', {x: room === 'lobby1' ? 10 : 30, y: 4.5, z: 8, crouching: true});
    return {socket, code};
  }
  const alice = await connect('TeleportAlice', 'lobby1');
  const bob = await connect('TeleportBob', 'lobby1');
  const outsider = await connect('TeleportOutsider', 'lobby2');
  assert.match((await alice.socket.timeout(3000).emitWithAck('teleportRequest', {id: outsider.code, direction: 'to-player'})).error, /unavailable/);
  let incoming = once(bob.socket, 'teleportIncoming');
  assert.deepEqual(await alice.socket.timeout(3000).emitWithAck('teleportRequest', {id: bob.code, direction: 'to-player'}), {ok: true});
  let [request] = await incoming;
  assert.match((await outsider.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true})).error, /no longer/);
  assert.deepEqual(await bob.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: false}), {ok: true});
  assert.match((await bob.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true})).error, /no longer/);
  await new Promise(resolve => setTimeout(resolve, 2050));
  incoming = once(bob.socket, 'teleportIncoming');
  const executed = new Promise(resolve => alice.socket.once('teleportExecute', (payload, acknowledge) => {
    acknowledge({ok: true});
    resolve(payload);
  }));
  assert.deepEqual(await alice.socket.timeout(3000).emitWithAck('teleportRequest', {id: bob.code, direction: 'to-player'}), {ok: true});
  [request] = await incoming;
  assert.deepEqual(await bob.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true}), {ok: true});
  assert.deepEqual(await executed, {position: {x: 10, y: 4.8, z: 8}, nearPlayer: true});
  incoming = once(alice.socket, 'teleportIncoming');
  const brought = new Promise(resolve => alice.socket.once('teleportExecute', (payload, acknowledge) => {
    acknowledge({ok: true});
    resolve(payload);
  }));
  assert.deepEqual(await bob.socket.timeout(3000).emitWithAck('teleportRequest', {id: alice.code, direction: 'bring'}), {ok: true});
  [request] = await incoming;
  assert.deepEqual(await alice.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true}), {ok: true});
  assert.deepEqual(await brought, {position: {x: 10, y: 4.8, z: 8}, nearPlayer: true});
  await new Promise(resolve => setTimeout(resolve, 2050));
  incoming = once(bob.socket, 'teleportIncoming');
  assert.deepEqual(await alice.socket.timeout(3000).emitWithAck('teleportRequest', {id: bob.code, direction: 'bring'}), {ok: true});
  [request] = await incoming;
  assert.deepEqual(await bob.socket.timeout(3000).emitWithAck('friendAction', {action: 'block', id: alice.code}), {ok: true});
  assert.match((await bob.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true})).error, /no longer/);
  assert.deepEqual(await bob.socket.timeout(3000).emitWithAck('friendAction', {action: 'unblock', id: alice.code}), {ok: true});
  await new Promise(resolve => setTimeout(resolve, 2050));
  incoming = once(bob.socket, 'teleportIncoming');
  assert.deepEqual(await alice.socket.timeout(3000).emitWithAck('teleportRequest', {id: bob.code, direction: 'bring'}), {ok: true});
  [request] = await incoming;
  const closed = once(bob.socket, 'teleportClosed');
  alice.socket.disconnect();
  assert.equal((await closed)[0].id, request.id);
  assert.match((await bob.socket.timeout(3000).emitWithAck('teleportRespond', {id: request.id, accept: true})).error, /no longer/);
});

test('personal teleport points are limited, private, room-scoped and persist', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-teleport-points-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    for (const socket of sockets) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  async function sign(endpoint, username) {
    const response = await fetch(`${base}/api/auth/${endpoint}`, {
      method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1'},
      body: JSON.stringify({username, password: 'password123'})
    });
    assert.equal(response.status, endpoint === 'signup' ? 201 : 200);
    return (await response.json()).token;
  }
  async function connect(token, room) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {room}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    socket.emit('move', {x: -50, y: 2.5, z: 21, crouching: true});
    return socket;
  }
  let token = await sign('signup', 'WaypointOwner');
  const otherToken = await sign('signup', 'WaypointOther');
  let owner = await connect(token, 'lobby1');
  const other = await connect(otherToken, 'lobby1');
  const differentRoom = await connect(token, 'lobby2');
  const call = (socket, payload) => socket.timeout(3000).emitWithAck('teleportPoints', payload);
  for (let i = 1; i <= 5; i++) assert.equal((await call(owner, {action: 'save', name: `Point${i}`})).points.length, i);
  assert.match((await call(owner, {action: 'save', name: 'Sixth'})).error, /five/);
  const {points} = await call(owner, {action: 'list'});
  assert.deepEqual(points[0].position, {x: -50, y: 2.8, z: 21});
  assert.equal((await call(other, {action: 'list'})).points.length, 0);
  assert.match((await call(other, {action: 'use', id: points[0].id})).error, /not found/);
  assert.equal((await call(differentRoom, {action: 'list'})).points.length, 0);
  assert.deepEqual((await call(owner, {action: 'use', id: points[0].id})).position, points[0].position);
  assert.equal((await call(owner, {action: 'delete', id: points[0].id})).points.length, 4);
  assert.match((await call(owner, {action: 'save', name: 'point2'})).error, /already in use/);
  await stopServer(server);
  server = await startServer(directory, port);
  token = await sign('login', 'WaypointOwner');
  owner = await connect(token, 'lobby1');
  assert.equal((await call(owner, {action: 'list'})).points.length, 4);
  assert.equal((await call(owner, {action: 'save', name: 'New point'})).points.length, 5);
});

test('teleport point save failures and corrupt files do not silently replace data', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-teleport-errors-'));
  const port = await unusedPort();
  let server = await startServer(directory, port, {PIXAME_TEST_FAIL_TELEPORT: '1'});
  let socket;
  t.after(async () => {
    socket?.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const signup = await fetch(`${base}/api/auth/signup`, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1'},
    body: JSON.stringify({username: 'TeleportFailure', password: 'password123'})
  });
  const {token} = await signup.json();
  socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token}, timeout: 3000});
  socket.connect();
  await once(socket, 'connect');
  socket.emit('move', {x: 0.5, y: 3.8, z: 0.5});
  assert.match((await socket.timeout(3000).emitWithAck('teleportPoints', {action: 'save', name: 'Home'})).error, /Could not save/);
  assert.equal((await socket.timeout(3000).emitWithAck('teleportPoints', {action: 'list'})).points.length, 0);
  socket.disconnect();
  await stopServer(server);
  const savePath = path.join(directory, 'rooms', 'lobby1', 'teleports.json');
  fs.mkdirSync(path.dirname(savePath), {recursive: true});
  const invalid = '{"version":1,"players":{"bad":"invalid"}}';
  fs.writeFileSync(savePath, invalid);
  server = await startServer(directory, port);
  const response = await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1'},
    body: JSON.stringify({username: 'TeleportFailure', password: 'password123'})
  });
  assert.equal(response.status, 500);
  assert.equal(fs.readFileSync(savePath, 'utf8'), invalid);
});

test('tribe save errors and invalid files do not silently replace data', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-tribe-error-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port, {PIXAME_TEST_FAIL_TRIBE: '1'});
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const request = (url, body, token, room = 'lobby1') => fetch(base + url, {
    method: body ? 'POST' : 'GET',
    headers: {'Content-Type': 'application/json', 'X-Pixame-Room': room, ...(token ? {Authorization: `Bearer ${token}`} : {})},
    ...(body ? {body: JSON.stringify(body)} : {})
  });
  let response = await request('/api/auth/signup', {username: 'TribeTester', password: 'password123'});
  let token = (await response.json()).token;
  response = await request('/api/tribe', {action: 'create', name: '测试部落'}, token);
  assert.equal(response.status, 500);
  assert.equal((await (await request('/api/tribe', null, token)).json()).tribe, null);
  await stopServer(server);
  const tribeFile = path.join(directory, 'rooms', 'lobby1', 'tribes.json');
  fs.mkdirSync(path.dirname(tribeFile), {recursive: true});
  fs.writeFileSync(tribeFile, '{"version":1,"tribes":"invalid"}');
  server = await startServer(directory, port);
  response = await request('/api/auth/login', {username: 'TribeTester', password: 'password123'}, null, 'legacy');
  token = (await response.json()).token;
  assert.equal((await request('/api/tribe', null, token)).status, 500);
  assert.equal(fs.readFileSync(tribeFile, 'utf8'), '{"version":1,"tribes":"invalid"}');
});

test('equipment profiles persist and player combat respects armor, reach and respawn', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-equipment-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, headers = {}) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1', ...headers},
    body: JSON.stringify(body)
  });
  const signup = async username => (await (await post('/api/auth/signup', {username, password: 'password123'})).json());
  const alice = await signup('CombatAlice');
  const bob = await signup('CombatBob');
  const makeProfile = () => ({
    hotbarItems: Array(8).fill(null), backpackItems: Array(27).fill(null),
    equipment: Array(4).fill(null), selectedHotbarIndex: 0, position: {x: 0, y: 2, z: 0}
  });
  const attacker = makeProfile(), victim = makeProfile();
  attacker.hotbarItems[0] = {type: 'stone_sword', count: 1};
  victim.equipment[0] = {type: 'iron_helmet', count: 1};
  victim.backpackItems[0] = {type: 'diamond_boots', count: 1};
  const authA = {Authorization: `Bearer ${alice.token}`, 'X-Profile-Revision': '0'};
  const authB = {Authorization: `Bearer ${bob.token}`, 'X-Profile-Revision': '0'};
  assert.equal((await post('/api/player-profile', attacker, authA)).status, 200);
  assert.equal((await post('/api/player-profile', victim, authB)).status, 200);
  const invalid = structuredClone(victim);
  invalid.equipment[0] = {type: 'diamond_boots', count: 1};
  assert.equal((await post('/api/player-profile', invalid, {...authB, 'X-Profile-Revision': '1'})).status, 400);
  const legacy = structuredClone(victim);
  delete legacy.equipment;
  assert.equal((await post('/api/player-profile', legacy, {...authB, 'X-Profile-Revision': '1'})).status, 200);
  async function connect(token) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
      query: {room: 'lobby1'}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    return socket;
  }
  const a = await connect(alice.token);
  const b = await connect(bob.token);
  a.emit('move', {x: 0, y: 2, z: 0});
  b.emit('move', {x: 10, y: 2, z: 0});
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.match((await a.timeout(3000).emitWithAck('attackPlayer', b.id)).error, /reach/);
  b.emit('move', {x: 1, y: 2, z: 0});
  await new Promise(resolve => setTimeout(resolve, 150));
  for (let hit = 0; hit < 5; hit++) {
    const notice = once(b, 'combatHealth');
    assert.deepEqual(await a.timeout(3000).emitWithAck('attackPlayer', b.id), {ok: true});
    const [health] = await notice;
    if (hit === 0) {
      assert.ok(Math.abs(health.health - 15.4) < 1e-8);
      assert.match((await a.timeout(3000).emitWithAck('attackPlayer', b.id)).error, /cooling/);
    }
    if (hit === 4) assert.deepEqual({health: health.health, dead: health.dead}, {health: 20, dead: true});
    if (hit < 4) await new Promise(resolve => setTimeout(resolve, 650));
  }
  assert.match((await a.timeout(3000).emitWithAck('attackPlayer', b.id)).error, /cooling|protected/);
  sockets.forEach(socket => socket.disconnect());
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await (await post('/api/auth/login', {username: 'CombatBob', password: 'password123'})).json();
  assert.deepEqual(restored.profile.equipment, victim.equipment);
  assert.deepEqual(restored.profile.backpackItems, victim.backpackItems);
});

test('new ores, coal fuel and gold smelting survive a room restart', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-ore-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  let socket;
  t.after(async () => {
    if (socket) socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, headers = {}) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1', ...headers},
    body: JSON.stringify(body)
  });
  let login = await (await post('/api/auth/google', {credential: 'valid-test-token'})).json();
  let auth = {Authorization: `Bearer ${login.token}`};
  const profile = {
    hotbarItems: ['gold_ore', 'coal', 'diamond', 'coal_ore', 'diamond_ore']
      .map(type => ({type, count: 1})).concat(Array(3).fill(null)),
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: {x: 1, y: 10, z: 2}
  };
  assert.equal((await post('/api/player-profile', profile, {...auth, 'X-Profile-Revision': '0'})).status, 200);
  socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: login.token}});
  const ready = once(socket, 'worldEdits');
  socket.connect();
  await ready;
  const edits = ['furnace', 'coal_ore', 'gold_ore', 'diamond_ore']
    .map((placedType, x) => ({x, y: 2, z: 1, removed: false, placedType}));
  for (const edit of edits) assert.deepEqual(await socket.timeout(3000).emitWithAck('blockEdit', edit), {ok: true});
  let response = await post('/api/furnace', {...edits[0], action: 'insert', slot: 'input',
    container: 'hotbarItems', index: 0, profile, revision: 1}, auth);
  assert.equal(response.status, 200);
  let state = await response.json();
  response = await post('/api/furnace', {...edits[0], action: 'insert', slot: 'fuel',
    container: 'hotbarItems', index: 1, profile: state.profile, revision: state.revision}, auth);
  assert.equal(response.status, 200);
  state = await response.json();
  assert.ok(state.furnace.endAt);
  socket.disconnect();
  await stopServer(server);
  const statePath = path.join(directory, 'rooms', 'lobby1', 'furnace-state.json');
  const persisted = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  persisted.furnaces['0,2,1'].endAt = Date.now() - 1;
  fs.writeFileSync(statePath, JSON.stringify(persisted));
  server = await startServer(directory, port);
  login = await (await post('/api/auth/google', {credential: 'valid-test-token'})).json();
  auth = {Authorization: `Bearer ${login.token}`};
  assert.equal(login.profile.hotbarItems[2].type, 'diamond');
  assert.equal(login.profile.hotbarItems[3].type, 'coal_ore');
  assert.equal(login.profile.hotbarItems[4].type, 'diamond_ore');
  response = await post('/api/furnace', {...edits[0], action: 'view'}, auth);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).furnace.output, {type: 'gold_ingot', count: 1});
  socket = io(base, {autoConnect: false, transports: ['websocket'], query: {room: 'lobby1'}, auth: {token: login.token}});
  const restored = once(socket, 'worldEdits');
  socket.connect();
  assert.deepEqual((await restored)[0], edits);
});

test('guest cookie restores its separate profile after logout and restart', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-guest-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const guestResponse = await fetch(base + '/api/auth/guest', {method: 'POST'});
  const cookie = guestResponse.headers.get('set-cookie').split(';')[0];
  assert.match(guestResponse.headers.get('set-cookie'), /HttpOnly/i);
  const guest = await guestResponse.json();
  assert.match(guest.username, /^[A-Z][a-z]+[A-Z][a-z]+\d{5}$/);
  const profile = {
    hotbarItems: [{type: 'wood', count: 3}, ...Array(7).fill(null)],
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: {x: 1, y: 10, z: 2}
  };
  const saved = await fetch(base + '/api/player-profile', {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1',
      'X-Profile-Revision': '0', Authorization: `Bearer ${guest.token}`},
    body: JSON.stringify(profile)
  });
  assert.equal(saved.status, 200);
  const signup = await fetch(base + '/api/auth/signup', {
    method: 'POST', headers: {'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1'},
    body: JSON.stringify({username: 'SeparateUser', password: 'password123'})
  });
  const registered = await signup.json();
  assert.equal(registered.profile, null);
  const logout = await fetch(base + '/api/auth/logout', {method: 'POST', headers: {Authorization: `Bearer ${registered.token}`}});
  assert.equal(logout.status, 200);
  assert.equal((await fetch(base + '/api/auth/session', {headers: {Authorization: `Bearer ${registered.token}`}})).status, 401);
  await stopServer(server);
  server = await startServer(directory, port);
  const restored = await (await fetch(base + '/api/auth/guest', {
    method: 'POST', headers: {Cookie: cookie, 'X-Pixame-Room': 'lobby1'}
  })).json();
  assert.equal(restored.username, guest.username);
  assert.equal(restored.provider, 'guest');
  assert.deepEqual(restored.profile.hotbarItems, profile.hotbarItems);
  assert.ok(!fs.readFileSync(path.join(directory, 'accounts.json'), 'utf8').includes(cookie.split('=')[1]));
});

test('custom save directories inside the project are not served as static files', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(root, 'pixame-test-save-'));
  const port = await unusedPort();
  const server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await fetch(base + '/api/auth/guest', {method: 'POST'})).status, 200);
  const directoryName = path.basename(directory);
  assert.equal((await fetch(`${base}/${directoryName}/accounts.json`)).status, 404);
  assert.equal((await fetch(`${base}/%70${directoryName.slice(1)}/accounts.json`)).status, 404);
  assert.equal((await fetch(`${base}/index.html`)).status, 200);
});

test('renaming preserves identity and changes local account login', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-rename-test-'));
  const port = await unusedPort();
  const legacyId = 'c75b76ac-dede-4bb1-bc41-52a938b0e292';
  fs.writeFileSync(path.join(directory, 'accounts.json'), JSON.stringify({
    'google:test-google-subject': {id: legacyId, username: 'Google player', googleSub: 'test-google-subject', verifiedEmail: null}
  }));
  let server = await startServer(directory, port);
  t.after(async () => { await stopServer(server); fs.rmSync(directory, {recursive: true, force: true}); });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, token) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json', ...(token ? {Authorization: `Bearer ${token}`} : {})},
    body: JSON.stringify(body)
  });
  const google = await (await post('/api/auth/google', {credential: 'valid-test-token'})).json();
  assert.match(google.username, /^[A-Z][a-z]+[A-Z][a-z]+\d{5}$/);
  const stored = JSON.parse(fs.readFileSync(path.join(directory, 'accounts.json'), 'utf8'));
  assert.equal(stored['google:test-google-subject'].id, legacyId);
  const local = await (await post('/api/auth/signup', {username: 'OldName', password: 'password123'})).json();
  assert.equal((await post('/api/auth/rename', {username: google.username}, local.token)).status, 409);
  assert.equal((await post('/api/auth/rename', {username: 'not valid!'}, local.token)).status, 400);
  assert.equal((await post('/api/auth/rename', {username: 'NewName'}, local.token)).status, 200);
  assert.equal((await post('/api/auth/login', {username: 'OldName', password: 'password123'})).status, 401);
  assert.equal((await post('/api/auth/login', {username: 'NewName', password: 'password123'})).status, 200);
  await stopServer(server);
  server = await startServer(directory, port);
  assert.equal((await (await post('/api/auth/google', {credential: 'valid-test-token'})).json()).username, google.username);
  assert.equal((await post('/api/auth/login', {username: 'NewName', password: 'password123'})).status, 200);
});

test('friends can search, invite, block and retain private messages across restarts', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-private-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)
  });
  const signup = async username => (await (await post('/api/auth/signup', {username, password: 'password123'})).json());
  const alice = await signup('SocialAlice');
  const bob = await signup('SocialBob');
  const outsider = await signup('Outsider');
  async function connect(token, room, menu = false) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: menu ? {scope: 'menu'} : {room}, auth: {token}, timeout: 3000});
    socket.pendingNotices = [];
    socket.on('socialPending', notice => socket.pendingNotices.push(notice));
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    return socket;
  }
  const a = await connect(alice.token, 'lobby1');
  const b = await connect(bob.token, 'lobby2');
  const c = await connect(outsider.token, 'lobby3');
  const aId = (await a.timeout(3000).emitWithAck('friendsList')).code;
  const bId = (await b.timeout(3000).emitWithAck('friendsList')).code;
  const cId = (await c.timeout(3000).emitWithAck('friendsList')).code;
  const menu = await connect(alice.token, null, true);
  const menuList = await menu.timeout(3000).emitWithAck('friendsList');
  assert.equal(menuList.code, aId);
  assert.equal(menuList.roomPlayers, null);
  assert.equal(menuList.self, null);
  const roomList = await a.timeout(3000).emitWithAck('friendsList');
  assert.deepEqual(roomList.self, {id: aId, username: 'SocialAlice'});
  assert.deepEqual(roomList.roomPlayers, []);
  await connect(bob.token, 'lobby1');
  await connect(bob.token, 'lobby1');
  assert.deepEqual((await a.timeout(3000).emitWithAck('friendsList')).roomPlayers,
    [{id: bId, username: 'SocialBob', canRequest: true}]);
  assert.match((await menu.timeout(3000).emitWithAck('friendInvite', bId)).error, /enter a room/i);
  assert.match((await menu.timeout(3000).emitWithAck('blockEdit', {x: 1, y: 1, z: 1, removed: true, placedType: null})).error, /enter a room/i);
  assert.match((await menu.timeout(3000).emitWithAck('roomSwitchBarrier')).error, /not in a room/i);
  const general = once(c, 'chatMessage');
  assert.deepEqual(await menu.timeout(3000).emitWithAck('chatMessage', 'hello from menu'), {ok: true});
  assert.equal((await general)[0].text, 'hello from menu');
  assert.equal((await a.timeout(3000).emitWithAck('playerSearch', 'cialBo')).results[0].id, bId);
  assert.match((await c.timeout(3000).emitWithAck('privateHistory', {id: aId})).error, /friends/i);
  const request = once(b, 'friendRequest');
  assert.deepEqual(await a.timeout(3000).emitWithAck('friendAction', {action: 'request', username: bId}), {ok: true});
  assert.equal((await a.timeout(3000).emitWithAck('friendsList')).roomPlayers[0].canRequest, false);
  assert.equal((await request)[0].username, 'SocialAlice');
  assert.deepEqual(await b.timeout(3000).emitWithAck('friendAction', {action: 'accept', id: aId}), {ok: true});
  const incoming = once(b, 'privateMessage');
  assert.deepEqual(await a.timeout(3000).emitWithAck('privateMessage', {id: bId, text: 'permanent hello'}), {ok: true});
  const firstMessage = (await incoming)[0];
  assert.equal(firstMessage.text, 'permanent hello');
  assert.equal((await a.timeout(3000).emitWithAck('friendsList')).friends[0].unread, false);
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).friends[0].unread, true);
  await new Promise(resolve => setTimeout(resolve, 510));
  assert.deepEqual(await a.timeout(3000).emitWithAck('privateMessage', {id: bId, text: 'second message'}), {ok: true});
  const menuMessage = once(b, 'privateMessage');
  assert.deepEqual(await menu.timeout(3000).emitWithAck('privateMessage', {id: bId, text: 'menu private'}), {ok: true});
  assert.equal((await menuMessage)[0].text, 'menu private');
  assert.equal((await menu.timeout(3000).emitWithAck('privateHistory', {id: bId})).messages.length, 3);
  assert.deepEqual(await b.timeout(3000).emitWithAck('privateRead', {id: aId, through: firstMessage.end}), {ok: true});
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).friends[0].unread, true);
  assert.match((await b.timeout(3000).emitWithAck('privateRead', {id: aId, through: Number.MAX_SAFE_INTEGER})).error, /position/i);
  const invited = once(b, 'friendInvite');
  assert.deepEqual(await a.timeout(3000).emitWithAck('friendInvite', bId), {ok: true});
  const invitation = (await invited)[0];
  assert.match((await c.timeout(3000).emitWithAck('acceptInvite', invitation.id)).error, /no longer available/);
  assert.equal((await b.timeout(3000).emitWithAck('acceptInvite', invitation.id)).room, 'lobby1');
  assert.deepEqual(await b.timeout(3000).emitWithAck('friendAction', {action: 'block', id: aId}), {ok: true});
  assert.deepEqual((await a.timeout(3000).emitWithAck('friendsList')).roomPlayers, []);
  assert.match((await a.timeout(3000).emitWithAck('privateMessage', {id: bId, text: 'blocked'})).error, /unavailable/);
  assert.equal((await a.timeout(3000).emitWithAck('playerSearch', 'SocialBob')).results.length, 0);
  assert.match((await a.timeout(3000).emitWithAck('friendInvite', bId)).error, /unavailable/);
  const delivered = [];
  b.on('chatMessage', message => delivered.push(message));
  await a.timeout(3000).emitWithAck('chatMessage', 'blocked public chat');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.deepEqual(delivered, []);
  assert.deepEqual(await b.timeout(3000).emitWithAck('friendAction', {action: 'unblock', id: aId}), {ok: true});
  assert.match((await c.timeout(3000).emitWithAck('privateMessage', {id: aId, text: 'no'})).error, /unavailable/);
  assert.notEqual(cId, aId);
  sockets.forEach(socket => socket.disconnect());
  await stopServer(server);
  server = await startServer(directory, port);
  const login = await (await post('/api/auth/login', {username: 'SocialBob', password: 'password123'})).json();
  const restored = await connect(login.token, 'lobby2');
  assert.equal((await restored.timeout(3000).emitWithAck('friendsList')).friends[0].unread, true);
  assert.equal(restored.pendingNotices[0].unread, 1);
  const history = await restored.timeout(3000).emitWithAck('privateHistory', {id: aId});
  assert.equal(history.messages.length, 3);
  assert.equal(history.messages[0].text, 'permanent hello');
  assert.equal((await restored.timeout(3000).emitWithAck('friendsList')).friends[0].unread, false);
  restored.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const loginAgain = await (await post('/api/auth/login', {username: 'SocialBob', password: 'password123'})).json();
  const readRestored = await connect(loginAgain.token, 'lobby2');
  assert.equal((await readRestored.timeout(3000).emitWithAck('friendsList')).friends[0].unread, false);
  assert.deepEqual(readRestored.pendingNotices, []);
});

test('social chat and friendships work across rooms and persist without chat history', {timeout: 60000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-social-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body) => fetch(base + url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  const signup = async username => {
    const response = await post('/api/auth/signup', {username, password: 'password123'});
    assert.equal(response.status, 201);
    return response.json();
  };
  const alice = await signup('Alice');
  const bob = await signup('Bob');
  const connect = async (token, room, onChat) => {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'], query: {room}, auth: {token}, timeout: 3000});
    if (onChat) socket.on('chatMessage', onChat);
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    return socket;
  };
  const a = await connect(alice.token, 'lobby1');
  const joinNotice = once(a, 'socialNotice');
  const b = await connect(bob.token, 'lobby2');
  assert.deepEqual((await joinNotice)[0], {username: 'Bob', joined: true});
  const message = once(b, 'chatMessage');
  assert.deepEqual(await a.timeout(3000).emitWithAck('chatMessage', 'Hello!'), {ok: true});
  assert.deepEqual((await message)[0], {username: 'Alice', text: 'Hello!'});
  assert.match((await a.timeout(3000).emitWithAck('chatMessage', 'x'.repeat(201))).error, /200/);
  const replayed = [];
  const duplicate = await connect(alice.token, 'lobby1', message => replayed.push(message));
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.deepEqual(replayed, []);
  const state = new Promise(resolve => {
    duplicate.on('state', players => {
      if (players[a.id]) resolve(players[a.id]);
    });
  });
  a.emit('move', {x: 1, y: 2, z: 3, username: 'Imposter'});
  assert.equal((await state).username, 'Alice');
  const aList = await a.timeout(3000).emitWithAck('friendsList');
  const bList = await b.timeout(3000).emitWithAck('friendsList');
  assert.match(aList.code, /^[\da-f-]{36}$/i);
  const googleOne = await (await post('/api/auth/google', {credential: 'valid-test-token'})).json();
  const googleTwo = await (await post('/api/auth/google', {credential: 'unverified-token'})).json();
  const googleSocket = await connect(googleOne.token, 'lobby3');
  const googleCode = (await googleSocket.timeout(3000).emitWithAck('friendsList')).code;
  assert.notEqual(googleOne.username, googleTwo.username);
  assert.match(googleOne.username, /^[A-Z][a-z]+[A-Z][a-z]+\d{5}$/);
  assert.deepEqual(await a.timeout(3000).emitWithAck('friendAction', {action: 'request', username: googleCode}), {ok: true});
  assert.deepEqual(await googleSocket.timeout(3000).emitWithAck('friendAction', {action: 'reject', id: aList.code}), {ok: true});
  assert.deepEqual(await a.timeout(3000).emitWithAck('friendAction', {action: 'request', username: bList.code}), {ok: true});
  assert.match((await a.timeout(3000).emitWithAck('friendAction', {action: 'accept', id: bList.code})).error, /incoming/);
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).incoming[0].username, 'Alice');
  assert.deepEqual(await b.timeout(3000).emitWithAck('friendAction', {action: 'reject', id: aList.code}), {ok: true});
  assert.deepEqual(await a.timeout(3000).emitWithAck('friendAction', {action: 'request', username: 'Bob'}), {ok: true});
  assert.deepEqual(await b.timeout(3000).emitWithAck('friendAction', {action: 'accept', id: aList.code}), {ok: true});
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).friends[0].online, true);
  a.disconnect();
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).friends[0].online, true);
  const notices = [];
  b.on('socialNotice', notice => notices.push(notice));
  duplicate.disconnect();
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await b.timeout(3000).emitWithAck('friendsList')).friends[0].online, false);
  const reconnected = await connect(alice.token, 'lobby3');
  await new Promise(resolve => setTimeout(resolve, 5200));
  assert.deepEqual(notices, []);
  const leave = once(b, 'socialNotice');
  reconnected.disconnect();
  assert.deepEqual((await leave)[0], {username: 'Alice', joined: false});
  b.disconnect();
  googleSocket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  const login = await (await post('/api/auth/login', {username: 'Alice', password: 'password123'})).json();
  const restarted = await connect(login.token, 'lobby1');
  const restored = await restarted.timeout(3000).emitWithAck('friendsList');
  assert.equal(restored.friends[0].username, 'Bob');
  assert.equal(restored.friends[0].online, false);
  assert.deepEqual(await restarted.timeout(3000).emitWithAck('friendAction', {action: 'remove', id: bList.code}), {ok: true});
  assert.equal((await restarted.timeout(3000).emitWithAck('friendsList')).friends.length, 0);
});

test('creative palette adds blocks only in creative mode', () => {
  const source = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
  const start = source.indexOf('        function addPaletteBlock(');
  const end = source.indexOf('        const adminItemSelect', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    creativeActive: false, placeableBlockTypes: new Set(['stone']),
    hotbarItems: Array(8).fill(null), selectedHotbarIndex: 0,
    updateHotbar() {}, showItemNotification() {}, setBlockPaletteOpen() {}
  });
  vm.runInContext(source.slice(start, end), context);
  context.addPaletteBlock('stone');
  assert.equal(context.hotbarItems[0], null);
  context.creativeActive = true;
  context.addPaletteBlock('stone');
  assert.equal(context.hotbarItems[0].type, 'stone');
  assert.equal(context.hotbarItems[0].count, 64);
});

test('room switch barrier reports a failed world save', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-room-failure-test-'));
  const port = await unusedPort();
  const server = await startServer(directory, port, { PIXAME_TEST_FAIL_WORLD: '1' });
  const base = `http://127.0.0.1:${port}`;
  const login = await fetch(base + '/api/auth/google', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential: 'valid-test-token' })
  });
  const { token } = await login.json();
  const socket = io(base, { autoConnect: false, transports: ['websocket'], query: { room: 'lobby1' }, auth: { token }, timeout: 3000 });
  t.after(async () => {
    socket.disconnect();
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  socket.connect();
  await once(socket, 'connect');
  const result = await socket.timeout(3000).emitWithAck('blockEdit', { x: 1, y: 1, z: 1, removed: false, placedType: 'wood' });
  assert.match(result.error, /save/i);
  const barrier = await socket.timeout(3000).emitWithAck('roomSwitchBarrier');
  assert.match(barrier.error, /could not be saved/i);
});

test('admin privileges require a Google-verified configured identity', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-admin-test-'));
  const port = await unusedPort();
  const server = await startServer(directory, port, { PIXAME_ADMIN_GOOGLE_EMAIL: 'admin@example.test' });
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const login = async credential => {
    const response = await fetch(base + '/api/auth/google', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ credential })
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  const ordinary = await login('unverified-token');
  assert.equal(ordinary.isAdmin, false);
  const admin = await login('admin-token');
  assert.equal(admin.isAdmin, true);
  const session = await fetch(base + '/api/auth/session', { headers: { Authorization: `Bearer ${admin.token}` } });
  assert.equal((await session.json()).isAdmin, true);
});

test('admin moderation and room archive are authorized and preserve saves', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-moderation-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port, { PIXAME_ADMIN_GOOGLE_EMAIL: 'admin@example.test' });
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, token, room = 'lobby1') => fetch(base + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Pixame-Room': room, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  });
  const googleLogin = async credential => (await post('/api/auth/google', { credential })).json();
  let admin = await googleLogin('admin-token');
  const signup = await post('/api/auth/signup', { username: 'ordinary', password: 'password123' });
  const user = await signup.json();
  assert.equal((await post('/api/admin/rooms', { id: 'secret' })).status, 401);
  assert.equal((await post('/api/admin/rooms', { id: 'secret' }, user.token)).status, 403);
  assert.equal((await post('/api/admin/moderation', { action: 'ban', accountId: 'made-up', hours: null }, user.token)).status, 403);
  const rejected = io(base, { autoConnect: false, reconnection: false, transports: ['websocket'], query: { room: 'lobby1' } });
  sockets.push(rejected);
  const rejection = once(rejected, 'connect_error');
  rejected.connect();
  assert.match((await rejection)[0].message, /sign in/i);
  const created = await post('/api/admin/rooms', { id: 'testroom' }, admin.token);
  assert.equal(created.status, 201);
  const { seed } = await created.json();
  const profile = {
    hotbarItems: [{ type: 'wood', count: 3 }, ...Array(7).fill(null)],
    backpackItems: Array(27).fill(null), selectedHotbarIndex: 0, position: { x: 1, y: 10, z: 2 }
  };
  const saved = await fetch(base + '/api/player-profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Pixame-Room': 'testroom', 'X-Profile-Revision': '0', Authorization: `Bearer ${user.token}` },
    body: JSON.stringify(profile)
  });
  assert.equal(saved.status, 200);
  async function connect(token, room) {
    const socket = io(base, { autoConnect: false, reconnection: false, transports: ['websocket'], query: { room }, auth: { token }, timeout: 3000 });
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    return socket;
  }
  const first = await connect(user.token, 'testroom');
  const second = await connect(user.token, 'lobby2');
  await connect(admin.token, 'lobby1');
  const status = await (await fetch(base + '/api/admin/status', { headers: { Authorization: `Bearer ${admin.token}` } })).json();
  assert.equal(status.online.length, 3);
  const accountId = status.online.find(player => player.username === 'ordinary').accountId;
  const adminId = status.online.find(player => player.username === admin.username).accountId;
  assert.equal((await post('/api/admin/moderation', { action: 'ban', accountId: adminId, hours: null }, admin.token)).status, 400);
  const edit = { x: 4, y: 5, z: 6, removed: false, placedType: 'wood' };
  assert.deepEqual(await first.timeout(3000).emitWithAck('blockEdit', edit), { ok: true });
  const furnaceEdit = { x: 5, y: 5, z: 6, removed: false, placedType: 'furnace' };
  assert.deepEqual(await first.timeout(3000).emitWithAck('blockEdit', furnaceEdit), { ok: true });
  const adminProfile = { ...profile, hotbarItems: [{ type: 'iron_ore', count: 1 }, ...Array(7).fill(null)] };
  const adminInsert = await post('/api/furnace', {
    ...furnaceEdit, action: 'insert', slot: 'input', container: 'hotbarItems', index: 0, profile: adminProfile, revision: 0
  }, admin.token, 'testroom');
  assert.equal(adminInsert.status, 200);
  const inserted = await adminInsert.json();
  assert.equal(inserted.furnace.input.count, 1);
  assert.equal(inserted.profile.hotbarItems[0].count, 1);
  assert.equal((await post('/api/admin/rooms/archive', { id: 'testroom' }, admin.token)).status, 409);
  const kicked1 = once(first, 'moderationAction');
  const kicked2 = once(second, 'moderationAction');
  assert.equal((await post('/api/admin/moderation', { action: 'kick', accountId }, admin.token)).status, 200);
  assert.match((await kicked1)[0].message, /removed/i);
  assert.match((await kicked2)[0].message, /removed/i);
  const third = await connect(user.token, 'testroom');
  const fourth = await connect(user.token, 'lobby2');
  const disconnected1 = once(third, 'disconnect');
  const disconnected2 = once(fourth, 'disconnect');
  const bannedMessage = once(third, 'moderationAction');
  assert.equal((await post('/api/admin/moderation', { action: 'ban', accountId, hours: null }, admin.token)).status, 200);
  await Promise.all([disconnected1, disconnected2]);
  assert.match((await bannedMessage)[0].message, /banned/i);
  assert.equal((await post('/api/auth/login', { username: 'ordinary', password: 'password123' })).status, 403);
  assert.equal((await fetch(base + '/api/auth/session', { headers: { Authorization: `Bearer ${user.token}` } })).status, 401);
  assert.equal((await post('/api/admin/rooms/archive', { id: 'testroom' }, admin.token)).status, 200);
  assert.equal((await fetch(base + '/api/rooms').then(response => response.json())).some(room => room.id === 'testroom'), false);
  assert.equal((await post('/api/rooms/join', { id: 'testroom' }, admin.token)).status, 404);
  await stopServer(server);
  server = await startServer(directory, port, { PIXAME_ADMIN_GOOGLE_EMAIL: 'admin@example.test' });
  admin = await googleLogin('admin-token');
  assert.equal((await post('/api/auth/login', { username: 'ordinary', password: 'password123' })).status, 403);
  const restored = await post('/api/admin/rooms', { id: 'testroom' }, admin.token);
  assert.equal((await restored.json()).seed, seed);
  assert.equal((await post('/api/admin/moderation', { action: 'unban', accountId }, admin.token)).status, 200);
  const relogin = await post('/api/auth/login', { username: 'ordinary', password: 'password123' }, null, 'testroom');
  const returned = await relogin.json();
  assert.deepEqual(returned.profile, profile);
  const reconnected = io(base, { autoConnect: false, reconnection: false, transports: ['websocket'], query: { room: 'testroom' }, auth: { token: returned.token } });
  sockets.push(reconnected);
  const edits = once(reconnected, 'worldEdits');
  reconnected.connect();
  assert.deepEqual((await edits)[0], [edit, furnaceEdit]);
  assert.equal((await post('/api/admin/moderation', { action: 'ban', accountId, hours: 0.00001 }, admin.token)).status, 200);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal((await post('/api/auth/login', { username: 'ordinary', password: 'password123' })).status, 200);
});

test('Google sign-in verifies identity and retains its separate profile after restart', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-google-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  t.after(async () => {
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, headers = {}) => fetch(base + url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  });

  assert.deepEqual(await (await fetch(base + '/api/auth/google-config')).json(), { clientId });
  assert.equal((await post('/api/auth/google', {})).status, 400);
  assert.equal((await post('/api/auth/google', { credential: 'invalid' })).status, 401);

  const first = await (await post('/api/auth/google', { credential: 'valid-test-token' })).json();
  assert.equal(first.profile, null);
  assert.equal(first.revision, 0);
  const profile = {
    hotbarItems: [{ type: 'wood', count: 3 }, ...Array(7).fill(null)],
    backpackItems: Array(27).fill(null),
    selectedHotbarIndex: 0,
    position: { x: 1, y: 10, z: 2 }
  };
  const saved = await post('/api/player-profile', profile, {
    Authorization: `Bearer ${first.token}`, 'X-Profile-Revision': '0'
  });
  assert.equal(saved.status, 200);

  const legacy = await post('/api/auth/signup', { username: 'testplayer', password: 'password123' });
  assert.equal(legacy.status, 201);
  assert.equal((await post('/api/auth/login', { username: 'testplayer', password: 'password123' })).status, 200);
  await stopServer(server);
  server = await startServer(directory, port);
  const second = await (await post('/api/auth/google', { credential: 'valid-test-token' })).json();
  assert.deepEqual(second.profile, profile);
  assert.equal(second.revision, 1);
  const session = await fetch(base + '/api/auth/session', { headers: { Authorization: `Bearer ${second.token}` } });
  assert.equal(session.status, 200);
  assert.deepEqual((await session.json()).profile, profile);
});

test('numbered and owned rooms enforce access and preserve invitations across restarts', {timeout: 30000}, async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-owned-room-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, {recursive: true, force: true});
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, token, room) => fetch(base + url, {
    method: 'POST', headers: {'Content-Type': 'application/json',
      ...(token ? {Authorization: `Bearer ${token}`} : {}), ...(room ? {'X-Pixame-Room': room} : {})},
    body: JSON.stringify(body)
  });
  const signup = async username => (await (await post('/api/auth/signup', {username, password: 'password123'})).json());
  const owner = await signup('RoomOwner');
  const friend = await signup('RoomFriend');
  const visitor = await signup('RoomVisitor');
  const login = async username => (await (await post('/api/auth/login', {username, password: 'password123'})).json());
  async function connect(token, room) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
      query: room ? {room} : {scope: 'menu'}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    socket.connect();
    await once(socket, 'connect');
    return socket;
  }
  async function deniedSocket(token, room) {
    const socket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
      query: {room}, auth: {token}, timeout: 3000});
    sockets.push(socket);
    const rejected = once(socket, 'connect_error');
    socket.connect();
    assert.match((await rejected)[0].message, /room access/i);
  }
  const auth = token => ({Authorization: `Bearer ${token}`});
  const numbered = '123456789012345678901234';
  const numberResponse = await post('/api/rooms/join', {id: numbered}, owner.token);
  assert.equal(numberResponse.status, 200);
  const numberSeed = (await numberResponse.json()).seed;
  assert.equal((await (await post('/api/rooms/join', {id: numbered}, friend.token)).json()).seed, numberSeed);
  assert.equal((await post('/api/rooms/join', {id: '0123'}, owner.token)).status, 404);
  assert.equal((await post('/api/rooms/join', {id: '../bad'}, owner.token)).status, 400);
  const numberSocket = await connect(owner.token, numbered);
  const edit = {x: 2, y: 3, z: 4, removed: false, placedType: 'stone'};
  assert.deepEqual(await numberSocket.timeout(3000).emitWithAck('blockEdit', edit), {ok: true});
  numberSocket.disconnect();

  assert.equal((await post('/api/rooms/create', {id: 'myroom'}, owner.token)).status, 201);
  assert.equal((await post('/api/rooms/create', {id: 'myroom'}, friend.token)).status, 409);
  assert.equal((await fetch(base + '/api/rooms').then(r => r.json())).some(room => room.id === 'myroom'), false);
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, visitor.token)).status, 403);
  assert.equal((await fetch(base + '/api/auth/session', {headers: {...auth(visitor.token), 'X-Pixame-Room': 'myroom'}})).status, 403);
  await deniedSocket(visitor.token, 'myroom');
  assert.equal((await post('/api/rooms/settings', {id: 'myroom', private: false, password: null}, owner.token)).status, 403);
  const ownerSocket = await connect(owner.token, 'myroom');
  assert.equal((await post('/api/rooms/settings', {id: 'myroom', private: false, password: 'roompassword'}, friend.token)).status, 403);
  assert.equal((await post('/api/rooms/settings', {id: 'myroom', private: false, password: 'roompassword'}, owner.token)).status, 200);
  const missingPassword = await post('/api/rooms/join', {id: 'myroom'}, visitor.token);
  assert.equal(missingPassword.status, 400);
  assert.equal((await missingPassword.json()).code, 'ROOM_PASSWORD_REQUIRED');
  for (let attempt = 0; attempt < 10; attempt++) {
    assert.equal((await post('/api/rooms/join', {id: 'myroom'}, visitor.token)).status, 400);
  }
  const wrongPassword = await post('/api/rooms/join', {id: 'myroom', password: 'wrong'}, visitor.token);
  assert.equal(wrongPassword.status, 403);
  assert.equal((await wrongPassword.json()).code, 'ROOM_PASSWORD_INCORRECT');
  await deniedSocket(visitor.token, 'myroom');
  assert.equal((await post('/api/rooms/join', {id: 'myroom', password: 'roompassword'}, visitor.token)).status, 200);
  const visitorSocket = await connect(visitor.token, 'myroom');
  assert.equal((await post('/api/rooms/settings', {id: 'myroom', private: true, password: null}, owner.token)).status, 200);
  assert.equal((await fetch(base + '/api/auth/session', {headers: {...auth(visitor.token), 'X-Pixame-Room': 'myroom'}})).status, 200);
  await deniedSocket(visitor.token, 'myroom');
  visitorSocket.disconnect();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal((await fetch(base + '/api/auth/session', {headers: {...auth(visitor.token), 'X-Pixame-Room': 'myroom'}})).status, 403);

  const friendMenu = await connect(friend.token, null);
  const ownerId = (await ownerSocket.timeout(3000).emitWithAck('friendsList')).code;
  const friendId = (await friendMenu.timeout(3000).emitWithAck('friendsList')).code;
  assert.deepEqual(await ownerSocket.timeout(3000).emitWithAck('friendAction', {action: 'request', username: friendId}), {ok: true});
  assert.deepEqual(await friendMenu.timeout(3000).emitWithAck('friendAction', {action: 'accept', id: ownerId}), {ok: true});
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, friend.token)).status, 403);
  const invited = once(friendMenu, 'friendInvite');
  assert.deepEqual(await ownerSocket.timeout(3000).emitWithAck('friendInvite', friendId), {ok: true});
  const invitation = (await invited)[0];
  assert.equal((await friendMenu.timeout(3000).emitWithAck('acceptInvite', invitation.id)).room, 'myroom');
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, friend.token)).status, 200);
  assert.ok((await fetch(base + '/api/rooms/mine', {headers: auth(friend.token)}).then(r => r.json()))
    .some(room => room.id === 'myroom'));
  const storedRegistry = fs.readFileSync(path.join(directory, 'rooms.json'), 'utf8');
  assert.ok(!storedRegistry.includes('roompassword'));
  sockets.forEach(socket => socket.disconnect());
  await stopServer(server);
  server = await startServer(directory, port);
  const ownerAgain = await login('RoomOwner');
  const friendAgain = await login('RoomFriend');
  const visitorAgain = await login('RoomVisitor');
  assert.equal((await (await post('/api/rooms/join', {id: numbered}, ownerAgain.token)).json()).seed, numberSeed);
  const restoredSocket = io(base, {autoConnect: false, reconnection: false, transports: ['websocket'],
    query: {room: numbered}, auth: {token: ownerAgain.token}, timeout: 3000});
  sockets.push(restoredSocket);
  const edits = once(restoredSocket, 'worldEdits');
  restoredSocket.connect();
  await once(restoredSocket, 'connect');
  assert.deepEqual((await edits)[0], [edit]);
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, friendAgain.token)).status, 200);
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, visitorAgain.token)).status, 403);
  const ownerRoomAgain = await connect(ownerAgain.token, 'myroom');
  const friendRoom = await connect(friendAgain.token, 'myroom');
  const revoked = once(friendRoom, 'roomAccessRevoked');
  assert.deepEqual(await ownerRoomAgain.timeout(3000).emitWithAck('friendAction', {action: 'remove', id: friendId}), {ok: true});
  assert.match((await revoked)[0].message, /access ended/i);
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, friendAgain.token)).status, 403);
  await deniedSocket(friendAgain.token, 'myroom');
  const friendMenuAgain = await connect(friendAgain.token, null);
  assert.deepEqual(await ownerRoomAgain.timeout(3000).emitWithAck('friendAction', {action: 'request', username: friendId}), {ok: true});
  assert.deepEqual(await friendMenuAgain.timeout(3000).emitWithAck('friendAction', {action: 'accept', id: ownerId}), {ok: true});
  assert.equal((await post('/api/rooms/join', {id: 'myroom'}, friendAgain.token)).status, 403);
  assert.equal((await post('/api/rooms/settings', {id: 'myroom', private: false, password: 'anotherpassword'}, ownerAgain.token)).status, 200);
  sockets.forEach(socket => socket.disconnect());
  await stopServer(server);
  server = await startServer(directory, port);
  const visitorAfterRestart = await login('RoomVisitor');
  assert.equal((await post('/api/rooms/join', {id: 'myroom', password: 'wrong'}, visitorAfterRestart.token)).status, 403);
  assert.equal((await post('/api/rooms/join', {id: 'myroom', password: 'anotherpassword'}, visitorAfterRestart.token)).status, 200);
  assert.ok(!fs.readFileSync(path.join(directory, 'rooms.json'), 'utf8').includes('anotherpassword'));
});

test('tree species, cave blocks, relic blocks and short grass survive profile and world saves', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-species-test-'));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, headers = {}) => fetch(base + url, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Pixame-Room': 'lobby1', ...headers }, body: JSON.stringify(body)
  });
  let login = await (await post('/api/auth/google', { credential: 'valid-test-token' })).json();
  const treeTypes = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak']
    .flatMap(species => [`${species}_wood`, `${species}_leaves`, `${species}_planks`]);
  const profile = {
    hotbarItems: [{ type: 'spruce_wood', count: 3 }, { type: 'cherry_leaves', count: 2 },
      { type: 'packed_ice', count: 1 }, { type: 'short_grass', count: 3 },
      { type: 'relic_stone', count: 2 }, { type: 'prism_tile', count: 1 }, {type: 'spruce_planks', count: 3}, null],
    backpackItems: [...treeTypes.map(type => ({ type, count: 1 })), ...Array(27 - treeTypes.length).fill(null)],
    selectedHotbarIndex: 0, position: { x: 1, y: 10, z: 2 }
  };
  let auth = { Authorization: `Bearer ${login.token}` };
  assert.equal((await post('/api/player-profile', profile, { ...auth, 'X-Profile-Revision': '0' })).status, 200);
  async function connect(token) {
    const socket = io(base, { autoConnect: false, transports: ['websocket'], query: { room: 'lobby1' }, auth: { token }, timeout: 3000 });
    sockets.push(socket);
    const edits = once(socket, 'worldEdits');
    socket.connect();
    await once(socket, 'connect');
    return { socket, edits: (await edits)[0] };
  }
  const first = await connect(login.token);
  const edits = [...treeTypes, 'packed_ice', 'moss_block', 'glow_mushroom', 'mushroom_stem', 'short_grass', 'relic_stone', 'prism_tile', 'furnace']
    .map((placedType, x) => ({ x, y: 2, z: 1, removed: placedType === 'short_grass', placedType }));
  for (const edit of edits) assert.deepEqual(await first.socket.timeout(3000).emitWithAck('blockEdit', edit), { ok: true });
  const furnace = edits[edits.length - 1];
  const fuel = await post('/api/furnace', {
    ...furnace, action: 'insert', slot: 'fuel', container: 'hotbarItems', index: 0, profile, revision: 1
  }, auth);
  assert.equal(fuel.status, 200);
  const fueled = await fuel.json();
  assert.equal(fueled.profile.hotbarItems[0].count, 2);
  const taken = await (await post('/api/furnace', {
    ...furnace, action: 'take', slot: 'fuel', profile: fueled.profile, revision: fueled.revision
  }, auth)).json();
  const plankFuel = await post('/api/furnace', {
    ...furnace, action: 'insert', slot: 'fuel', container: 'hotbarItems', index: 6,
    profile: taken.profile, revision: taken.revision
  }, auth);
  assert.equal(plankFuel.status, 200);
  assert.equal((await plankFuel.json()).furnace.fuel.type, 'spruce_planks');
  first.socket.disconnect();
  await stopServer(server);
  server = await startServer(directory, port);
  login = await (await post('/api/auth/google', { credential: 'valid-test-token' })).json();
  assert.equal(login.profile.hotbarItems[0].type, 'spruce_wood');
  assert.equal(login.profile.hotbarItems[1].type, 'cherry_leaves');
  assert.equal(login.profile.hotbarItems[2].type, 'packed_ice');
  assert.equal(login.profile.hotbarItems[3].type, 'short_grass');
  assert.equal(login.profile.hotbarItems[4].type, 'relic_stone');
  assert.equal(login.profile.hotbarItems[5].type, 'prism_tile');
  assert.equal(login.profile.hotbarItems[6].type, 'spruce_planks');
  assert.deepEqual(login.profile.backpackItems.slice(0, treeTypes.length).map(item => item.type), treeTypes);
  auth = {Authorization: `Bearer ${login.token}`};
  const restoredFuel = await post('/api/furnace', {...furnace, action: 'view'}, auth);
  assert.equal((await restoredFuel.json()).furnace.fuel.type, 'spruce_planks');
  const restored = await connect(login.token);
  assert.deepEqual(restored.edits, edits);
});

test('rooms isolate players, world edits, furnaces and player profiles across restarts', async t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-rooms-test-'));
  const legacyWorld = [{ x: 9, y: 1, z: 9, removed: false, placedType: 'wood' }];
  fs.writeFileSync(path.join(directory, 'world.json'), JSON.stringify(legacyWorld));
  const port = await unusedPort();
  let server = await startServer(directory, port);
  const sockets = [];
  t.after(async () => {
    sockets.forEach(socket => socket.disconnect());
    await stopServer(server);
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = (url, body, room, headers = {}) => fetch(base + url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Pixame-Room': room, ...headers },
    body: JSON.stringify(body)
  });
  const login = await post('/api/auth/google', { credential: 'valid-test-token' }, 'lobby1');
  let { token } = await login.json();
  const auth = { Authorization: `Bearer ${token}` };
  const getSession = room => fetch(base + '/api/auth/session', { headers: { ...auth, 'X-Pixame-Room': room } });
  assert.equal((await getSession('lobby2')).status, 200);
  assert.equal((await (await getSession('lobby2')).json()).profile, null);
  assert.equal((await getSession('not-a-room')).status, 400);
  const profile = count => ({
    hotbarItems: [{ type: 'iron_ore', count }, ...Array(7).fill(null)],
    backpackItems: Array(27).fill(null),
    selectedHotbarIndex: 0,
    position: { x: count, y: 10, z: 2 }
  });
  for (const [room, count] of [['lobby1', 3], ['lobby2', 7]]) {
    const saved = await post('/api/player-profile', profile(count), room, { ...auth, 'X-Profile-Revision': '0' });
    assert.equal(saved.status, 200);
  }
  assert.deepEqual((await (await getSession('lobby1')).json()).profile, profile(3));
  assert.deepEqual((await (await getSession('lobby2')).json()).profile, profile(7));
  assert.equal((await (await getSession('lobby3')).json()).profile, null);

  async function connect(room) {
    const socket = io(base, { autoConnect: false, transports: ['websocket'], query: { room }, auth: { token }, timeout: 3000 });
    sockets.push(socket);
    const edits = once(socket, 'worldEdits');
    socket.connect();
    await once(socket, 'connect');
    return { socket, edits: (await edits)[0] };
  }
  const first = await connect('lobby1');
  const peer = await connect('lobby1');
  const second = await connect('lobby2');
  assert.deepEqual(first.edits, []);
  assert.deepEqual(second.edits, []);
  let leakedEdit = false;
  second.socket.on('blockEdit', () => { leakedEdit = true; });
  const observed = once(peer.socket, 'blockEdit');
  const edit = { x: 1, y: 2, z: 3, removed: false, placedType: 'furnace' };
  assert.deepEqual(await first.socket.timeout(3000).emitWithAck('blockEdit', edit), { ok: true });
  assert.deepEqual((await observed)[0], edit);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(leakedEdit, false);
  first.socket.emit('move', { x: 2, y: 3, z: 4, swimming: true, floating: true, skin: 'frost' });
  const peerState = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing room player state')), 3000);
    peer.socket.on('state', state => {
      if (state[first.socket.id]) {
        clearTimeout(timer);
        resolve(state);
      }
    });
  });
  assert.ok(peerState[first.socket.id]);
  assert.equal(peerState[first.socket.id].swimming, true);
  assert.equal(peerState[first.socket.id].floating, true);
  assert.equal(peerState[first.socket.id].skin, 'frost');
  first.socket.emit('move', {x: 2, y: 3, z: 4, skin: '../untrusted'});
  const invalidSkinState = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Missing sanitized player skin')), 3000);
    const handler = state => {
      if (state[first.socket.id]?.skin !== 'classic') return;
      clearTimeout(timer);
      peer.socket.off('state', handler);
      resolve(state);
    };
    peer.socket.on('state', handler);
  });
  assert.equal(invalidSkinState[first.socket.id].skin, 'classic');
  const otherState = (await once(second.socket, 'state'))[0];
  assert.equal(otherState[first.socket.id], undefined);
  assert.deepEqual(await first.socket.timeout(3000).emitWithAck('roomSwitchBarrier'), { ok: true });

  const furnaceAction = { ...edit, action: 'insert', slot: 'input', container: 'hotbarItems', index: 0, profile: profile(3), revision: 1 };
  const inserted = await post('/api/furnace', furnaceAction, 'lobby1', auth);
  assert.equal(inserted.status, 200);
  assert.equal((await inserted.json()).furnace.input.count, 1);
  assert.equal((await post('/api/furnace', { ...edit, action: 'view' }, 'lobby2', auth)).status, 404);
  sockets.forEach(socket => socket.disconnect());
  await stopServer(server);
  server = await startServer(directory, port);
  const relogin = await post('/api/auth/google', { credential: 'valid-test-token' }, 'lobby1');
  token = (await relogin.json()).token;
  const newAuth = { Authorization: `Bearer ${token}` };
  const room1 = await fetch(base + '/api/auth/session', { headers: { ...newAuth, 'X-Pixame-Room': 'lobby1' } });
  const room2 = await fetch(base + '/api/auth/session', { headers: { ...newAuth, 'X-Pixame-Room': 'lobby2' } });
  assert.equal((await room1.json()).profile.hotbarItems[0].count, 2);
  assert.deepEqual((await room2.json()).profile, profile(7));
  const furnace = await post('/api/furnace', { ...edit, action: 'view' }, 'lobby1', newAuth);
  assert.equal((await furnace.json()).furnace.input.count, 1);
  const reconnected = await connect('lobby1');
  assert.deepEqual(reconnected.edits, [edit]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(directory, 'world.json'), 'utf8')), legacyWorld);
});
