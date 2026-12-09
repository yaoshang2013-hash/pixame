const express = require('express');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Server } = require('socket.io');
const { OAuth2Client } = require('google-auth-library');
const equipment = require('./equipment.js');
const cookingContent = require('./cooking-content.js');
const playerSkins = require('./player-skins.js');
const superOutfits = require('./super-outfits.js');
const { chunkSize } = require('./biomes.js');
const villageEntities = require('./village-entities.js');
const {loadOfficialMechanics} = require('./mods/mechanics-package.js');
const mechanicalPackage = loadOfficialMechanics();
const mechanics = mechanicalPackage.runtime;
const mechanicalContent = mechanicalPackage.content;

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const saveDirectory = path.resolve(process.env.PIXAME_SAVE_DIRECTORY || path.join(__dirname, 'save-data'));
if (saveDirectory === path.resolve(__dirname)) throw new Error('The save directory must not be the project root.');

app.use(express.json({ limit: '64kb' }));
app.use('/save-data', (request, response) => response.sendStatus(404));
app.get('/mods/mechanics/:file', (request, response, next) => {
  if (!['content.js', 'recipes.js', 'visuals.js'].includes(request.params.file)) return next();
  response.type('js').send(Buffer.from(mechanicalPackage.entries[request.params.file]));
});
app.get('/api/mods', (request, response) => {
  const {id, name, version} = mechanicalPackage.manifest;
  response.json({loaded: [{id, name, version, source: 'official'}]});
});
app.use((request, response, next) => {
  let pathname;
  try {
    pathname = decodeURIComponent(request.path);
  } catch {
    return response.sendStatus(400);
  }
  const requestedPath = path.resolve(__dirname, `.${pathname.replace(/\\/g, '/')}`);
  if (!path.relative(path.join(__dirname, 'chat.json'), requestedPath)) return response.sendStatus(404);
  try {
    const saved = fs.existsSync(saveDirectory) ? fs.realpathSync(saveDirectory) : saveDirectory;
    const requested = fs.existsSync(requestedPath) ? fs.realpathSync(requestedPath) : requestedPath;
    const relative = path.relative(saved, requested);
    if (!relative || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))) {
      return response.sendStatus(404);
    }
  } catch (error) {
    console.error('Failed to check the private save path:', error);
    return response.sendStatus(500);
  }
  next();
});
app.use(express.static(__dirname));

const treeSpecies = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak'];
const treeWoodTypes = new Set(['wood', ...treeSpecies.map(species => `${species}_wood`)]);
const plankTypes = new Set(['planks', ...treeSpecies.map(species => `${species}_planks`)]);
const blockTypes = new Set(['grass', ...cookingContent.plantBlockTypes, ...cookingContent.blockTypes, 'dirt', 'sand', 'snow', 'stone', 'iron_ore', 'coal_ore', 'gold_ore', 'diamond_ore', 'wood', 'leaves', 'planks', 'crafting_table', 'furnace', ...mechanicalContent.blockTypes,
  'moss_block', 'packed_ice', 'glow_mushroom', 'mushroom_stem', 'relic_stone', 'prism_tile', 'protector',
  ...treeSpecies.flatMap(species => [`${species}_wood`, `${species}_leaves`, `${species}_planks`])]);
const itemTypes = new Set([...blockTypes, 'iron_ingot', 'gold_ingot', ...cookingContent.itemTypes, ...mechanicalContent.itemTypes, 'coal', 'diamond', 'wooden_pickaxe', 'stone_pickaxe', 'wooden_axe', 'stone_axe', 'wooden_sword', 'stone_sword', 'torch', ...Object.keys(equipment.definitions)]);
const accountSavePath = path.join(saveDirectory, 'accounts.json');
const playerSavePath = path.join(saveDirectory, 'players.json');
const furnaceSavePath = path.join(saveDirectory, 'furnace-state.json');
const roomRegistryPath = path.join(saveDirectory, 'rooms.json');
const bansPath = path.join(saveDirectory, 'bans.json');
const friendsPath = path.join(saveDirectory, 'friends.json');
const privateMessagesDirectory = path.join(saveDirectory, 'private-messages');
const privateReadsPath = path.join(saveDirectory, 'private-reads.json');
const sessions = new Map();
const adminGoogleEmail = (process.env.PIXAME_ADMIN_GOOGLE_EMAIL || '').trim().toLowerCase();
const googleClientId = process.env.GOOGLE_CLIENT_ID || '751302852382-vn0e9d0qb6sp8v5h52i9cr37ctt20197.apps.googleusercontent.com';
const googleClient = new OAuth2Client(googleClientId);

app.get('/api/auth/google-config', (request, response) => {
  response.json({ clientId: googleClientId });
});

app.get('/api/legacy-block-textures', (request, response) => {
  response.json({ available: fs.existsSync(path.join(__dirname, 'block', 'stone.png')) });
});

function loadJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`Failed to load ${filePath}; refusing to overwrite the save.`, { cause: error });
  }
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function saveJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(value, null, 2));
  fs.renameSync(temporaryPath, filePath);
}

const accounts = loadJson(accountSavePath, {});
if (!isRecord(accounts) || !Object.values(accounts).every(account =>
  isRecord(account) && typeof account.id === 'string' && typeof account.username === 'string')) {
  throw new Error(`Invalid account data at ${accountSavePath}; refusing to overwrite it.`);
}
const privateReads = fs.existsSync(privateReadsPath) ? JSON.parse(fs.readFileSync(privateReadsPath, 'utf8')) : {};
if (!privateReads || typeof privateReads !== 'object' || Array.isArray(privateReads) ||
    !Object.entries(privateReads).every(([key, value]) => /^[a-f0-9-]{36}:[a-f0-9-]{36}$/i.test(key) &&
      Number.isSafeInteger(value) && value >= 0)) {
  throw new Error('Invalid private message read state; refusing to overwrite it.');
}
const friends = fs.existsSync(friendsPath) ? JSON.parse(fs.readFileSync(friendsPath, 'utf8')) : { friendships: [], requests: [] };
if (friends && friends.blocks === undefined) friends.blocks = [];
if (!friends || !Array.isArray(friends.friendships) || !Array.isArray(friends.requests) ||
    !Array.isArray(friends.blocks) || ![...friends.friendships, ...friends.requests, ...friends.blocks].every(pair =>
      Array.isArray(pair) && pair.length === 2 && pair.every(id => typeof id === 'string') && pair[0] !== pair[1])) {
  throw new Error('Invalid friend data; refusing to overwrite it.');
}
const bans = fs.existsSync(bansPath) ? JSON.parse(fs.readFileSync(bansPath, 'utf8')) : {};
if (!bans || typeof bans !== 'object' || Array.isArray(bans) ||
    !Object.values(bans).every(ban => ban && (ban.until === null || Number.isFinite(ban.until) && ban.until > 0))) {
  throw new Error('Invalid ban state; refusing to ignore bans.');
}
let savedFurnaceState = null;
if (fs.existsSync(furnaceSavePath)) {
  savedFurnaceState = JSON.parse(fs.readFileSync(furnaceSavePath, 'utf8'));
  if (!isRecord(savedFurnaceState) || !isRecord(savedFurnaceState.profiles) ||
      !isRecord(savedFurnaceState.furnaces) ||
      (savedFurnaceState.revisions !== undefined && !isRecord(savedFurnaceState.revisions))) {
    throw new Error('Invalid furnace state save; refusing to overwrite player data.');
  }
}
app.use('/api', (request, response, next) => {
  const roomId = request.get('x-pixame-room') || 'legacy';
  const entry = roomId === 'legacy' ? null : roomRegistry[roomId];
  if (roomId !== 'legacy' && (!Object.hasOwn(roomRegistry, roomId) || !entry.active)) {
    return response.status(400).json({ error: 'Invalid room.' });
  }
  if (entry?.owner && !roomAccessAllowed(roomId, getAccountFromRequest(request), requestToken(request), true)) {
    return response.status(403).json({ error: 'Room access is required.' });
  }
  let room;
  try {
    room = getRoom(roomId);
  } catch (error) {
    console.error('Failed to load room:', error);
    return response.status(500).json({ error: 'Could not load room data.' });
  }
  if (!room) return response.status(400).json({ error: 'Invalid room.' });
  request.room = room;
  next();
});

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function createSession(accountId) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, accountId);
  return token;
}

function requestToken(request) {
  const header = request.get('authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7) : '';
}

function getAccountFromRequest(request) {
  const token = requestToken(request);
  const accountId = sessions.get(token);
  if (!accountId) return null;
  const account = Object.values(accounts).find(entry => entry.id === accountId);
  return account && !isBanned(account.id) ? account : null;
}

function isBanned(accountId) {
  const ban = bans[accountId];
  return !!ban && (ban.until === null || ban.until > Date.now());
}

function isAdmin(account) {
  return !!(adminGoogleEmail && account?.googleSub && account.verifiedEmail === adminGoogleEmail);
}

function validSlots(slots, expectedLength) {
  return Array.isArray(slots) && slots.length === expectedLength && slots.every(slot => slot === null ||
    slot && itemTypes.has(slot.type) && Number.isInteger(slot.count) && slot.count >= 1 && slot.count <= 99);
}

function validPlayerProfile(profile) {
  return profile && (validSlots(profile.hotbarItems, 8) || validSlots(profile.hotbarItems, 9)) && validSlots(profile.backpackItems, 27) &&
    (profile.equipment === undefined || equipment.validEquipment(profile.equipment)) &&
    Number.isInteger(profile.selectedHotbarIndex) && profile.selectedHotbarIndex >= 0 && profile.selectedHotbarIndex < profile.hotbarItems.length &&
    profile.position && ['x', 'y', 'z'].every(axis => Number.isFinite(profile.position[axis]) && Math.abs(profile.position[axis]) < 100000);
}

function containsLegacySticks(profile) {
  return ['hotbarItems', 'backpackItems'].some(key =>
    Array.isArray(profile?.[key]) && profile[key].some(slot => slot?.type === 'sticks'));
}

function mergePlayerProfile(profile, existing) {
  const merged = structuredClone(profile);
  if (merged.equipment === undefined && equipment.validEquipment(existing?.equipment)) {
    merged.equipment = structuredClone(existing.equipment);
  }
  return merged;
}

function validTeleportPosition(position) {
  return position && ['x', 'y', 'z'].every(axis =>
    Number.isFinite(position[axis]) && Math.abs(position[axis]) < 100000);
}

function loadTeleportPoints(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const uuid = /^[a-f0-9-]{36}$/i;
  if (!saved || saved.version !== 1 || !saved.players || typeof saved.players !== 'object' ||
      Array.isArray(saved.players) || !Object.entries(saved.players).every(([id, points]) =>
        uuid.test(id) && Array.isArray(points) && points.length <= 5 &&
        points.every(point => point && typeof point.id === 'string' && uuid.test(point.id) &&
          typeof point.name === 'string' && point.name.trim() === point.name &&
          point.name.length >= 1 && point.name.length <= 24 && !/[\u0000-\u001f\u007f]/.test(point.name) &&
          validTeleportPosition(point.position)) &&
        new Set(points.map(point => point.id)).size === points.length &&
        new Set(points.map(point => point.name.toLowerCase())).size === points.length)) {
    throw new Error(`Invalid teleport points at ${filePath}; refusing to overwrite them.`);
  }
  return saved.players;
}

function randomPlayerName() {
  const adjectives = ['Extreme', 'Swift', 'Brave', 'Bright', 'Lucky', 'Quiet', 'Wild', 'Happy', 'Clever', 'Cosmic', 'Golden', 'Flying'];
  const nouns = ['Mango', 'Panda', 'Fox', 'Tiger', 'Wolf', 'Dragon', 'Apple', 'Cloud', 'Penguin', 'Falcon', 'Dolphin', 'Otter'];
  let username;
  do {
    username = adjectives[crypto.randomInt(adjectives.length)] + nouns[crypto.randomInt(nouns.length)] + crypto.randomInt(10000, 100000);
  } while (Object.values(accounts).some(entry => entry.username.toLowerCase() === username.toLowerCase()));
  return username;
}

app.post('/api/auth/guest', (request, response) => {
  const { playerProfiles, profileRevisions } = request.room;
  const cookie = (request.get('cookie') || '').match(/(?:^|;\s*)pixame_guest=([a-f0-9]{64})(?:;|$)/);
  const secret = cookie ? cookie[1] : crypto.randomBytes(32).toString('hex');
  const key = `guest:${crypto.createHash('sha256').update(secret).digest('hex')}`;
  let account = accounts[key];
  if (account && isBanned(account.id)) return response.status(403).json({ error: 'This guest is banned.' });
  if (!account) {
    account = { id: crypto.randomUUID(), username: randomPlayerName(), guest: true };
    try {
      saveJson(accountSavePath, { ...accounts, [key]: account });
    } catch (error) {
      console.error('Failed to save guest account:', error);
      return response.status(500).json({ error: 'Could not save guest identity.' });
    }
    accounts[key] = account;
  }
  response.cookie('pixame_guest', secret, {
    httpOnly: true, sameSite: 'lax', secure: request.secure, path: '/api/auth/guest', maxAge: 365 * 24 * 60 * 60 * 1000
  });
  return response.json({ token: createSession(account.id), username: account.username, provider: 'guest',
    isAdmin: false, profile: playerProfiles[account.id] || null, revision: profileRevisions[account.id] || 0 });
});

app.post('/api/auth/logout', (request, response) => {
  const header = request.get('authorization') || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7);
    sessions.delete(token);
    roomPasswordGrants.delete(token);
    for (const socket of io.sockets.sockets.values()) {
      if (socket.handshake.auth?.token === token) socket.disconnect(true);
    }
  }
  response.json({ ok: true });
});

app.post('/api/auth/signup', (request, response) => {
  const username = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  const accountKey = username.toLowerCase();
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) return response.status(400).json({ error: 'Username must be 3-24 letters, numbers, or underscores.' });
  if (password.length < 8 || password.length > 128) return response.status(400).json({ error: 'Password must be 8-128 characters.' });
  if (accounts[accountKey] || Object.values(accounts).some(entry => entry.username.toLowerCase() === accountKey)) {
    return response.status(409).json({ error: 'That username is already in use.' });
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const account = { id: crypto.randomUUID(), username, salt, passwordHash: hashPassword(password, salt) };
  try {
    saveJson(accountSavePath, { ...accounts, [accountKey]: account });
  } catch (error) {
    console.error('Failed to save account:', error);
    return response.status(500).json({ error: 'Could not create the account.' });
  }
  accounts[accountKey] = account;
  return response.status(201).json({ token: createSession(account.id), username: account.username, isAdmin: false, profile: null, revision: 0 });
});

app.post('/api/auth/login', (request, response) => {
  const { playerProfiles, profileRevisions } = request.room;
  const username = typeof request.body.username === 'string' ? request.body.username.trim() : '';
  const password = typeof request.body.password === 'string' ? request.body.password : '';
  const account = accounts[username.toLowerCase()];
  if (!account) return response.status(401).json({ error: 'Invalid username or password.' });
  if (isBanned(account.id)) return response.status(403).json({ error: 'This account is banned.' });
  const submittedHash = hashPassword(password, account.salt);
  if (!crypto.timingSafeEqual(Buffer.from(submittedHash, 'hex'), Buffer.from(account.passwordHash, 'hex'))) {
    return response.status(401).json({ error: 'Invalid username or password.' });
  }
  return response.json({ token: createSession(account.id), username: account.username, isAdmin: false, profile: playerProfiles[account.id] || null, revision: profileRevisions[account.id] || 0 });
});

app.post('/api/auth/google', async (request, response) => {
  const { playerProfiles, profileRevisions } = request.room;
  const credential = request.body && request.body.credential;
  if (typeof credential !== 'string' || credential.length === 0 || credential.length > 16384) {
    return response.status(400).json({ error: 'Invalid Google credential.' });
  }
  let payload;
  try {
    const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: googleClientId });
    payload = ticket.getPayload();
    if (!payload || typeof payload.sub !== 'string' || payload.sub.length === 0 || payload.sub.length > 255) {
      return response.status(401).json({ error: 'Invalid Google identity.' });
    }
  } catch (error) {
    console.error('Google sign-in verification failed.');
    return response.status(401).json({ error: 'Google sign-in could not be verified. Please try again.' });
  }
  const accountKey = `google:${payload.sub}`;
  let account = accounts[accountKey];
  if (account && isBanned(account.id)) return response.status(403).json({ error: 'This account is banned.' });
  const verifiedEmail = adminGoogleEmail && payload.email_verified === true && typeof payload.email === 'string' &&
    payload.email.trim().toLowerCase() === adminGoogleEmail ? adminGoogleEmail : null;
  if (!account || account.verifiedEmail !== verifiedEmail || account.username === 'Google player') {
    const updated = account
      ? { ...account, verifiedEmail, username: account.username === 'Google player' ? randomPlayerName() : account.username }
      : { id: crypto.randomUUID(), username: randomPlayerName(), googleSub: payload.sub, verifiedEmail };
    try {
      saveJson(accountSavePath, { ...accounts, [accountKey]: updated });
    } catch (error) {
      console.error('Failed to save Google account:', error);
      return response.status(500).json({ error: 'Could not create the Google account.' });
    }
    if (account) Object.assign(account, updated);
    else account = updated;
    accounts[accountKey] = account;
  }
  return response.json({ token: createSession(account.id), username: account.username, isAdmin: isAdmin(account), profile: playerProfiles[account.id] || null, revision: profileRevisions[account.id] || 0 });
});

app.post('/api/auth/rename', (request, response) => {
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({ error: 'Sign in is required.' });
  const username = typeof request.body?.username === 'string' ? request.body.username.trim() : '';
  if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
    return response.status(400).json({ error: 'Username must be 3-24 letters, numbers, or underscores.' });
  }
  const newKey = username.toLowerCase();
  if (Object.values(accounts).some(entry => entry.id !== account.id && entry.username.toLowerCase() === newKey)) {
    return response.status(409).json({ error: 'That username is already in use.' });
  }
  const oldKey = Object.keys(accounts).find(key => accounts[key].id === account.id);
  const passwordAccount = !account.guest && !account.googleSub;
  if (passwordAccount && oldKey !== newKey && accounts[newKey]) {
    return response.status(409).json({ error: 'That username is already in use.' });
  }
  const next = { ...accounts };
  if (passwordAccount) delete next[oldKey];
  next[passwordAccount ? newKey : oldKey] = { ...account, username };
  try {
    saveJson(accountSavePath, next);
  } catch (error) {
    console.error('Failed to rename account:', error);
    return response.status(500).json({ error: 'Could not save your new name.' });
  }
  if (passwordAccount) delete accounts[oldKey];
  account.username = username;
  accounts[passwordAccount ? newKey : oldKey] = account;
  io.emit('friendsChanged');
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.account.id === account.id) socket.emit('accountRenamed', { username });
  }
  return response.json({ username });
});

app.get('/api/auth/session', (request, response) => {
  const { playerProfiles, profileRevisions } = request.room;
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({ error: 'Sign in is required.' });
  return response.json({ username: account.username, provider: account.guest ? 'guest' : account.googleSub ? 'google' : 'password', isAdmin: isAdmin(account), profile: playerProfiles[account.id] || null, revision: profileRevisions[account.id] || 0 });
});

app.post('/api/player-profile', (request, response) => {
  const { playerProfiles, profileRevisions, furnaces, furnaceSavePath } = request.room;
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({ error: 'Sign in is required.' });
  if (containsLegacySticks(request.body)) return response.status(409).json({ error: 'Sticks have been converted to planks. Refresh before saving your inventory.' });
  if (!validPlayerProfile(request.body)) return response.status(400).json({ error: 'Invalid player profile.' });
  const revision = profileRevisions[account.id] || 0;
  if (request.get('x-profile-revision') !== String(revision)) return response.status(409).json({ error: 'Player data changed in another session. Sign in again.' });
  if (request.body.hotbarItems.length === 8 && playerProfiles[account.id]?.hotbarItems?.length === 9) {
    return response.status(409).json({ error: 'Your game is out of date. Refresh before saving your inventory.' });
  }
  const profile = mergePlayerProfile(request.body, playerProfiles[account.id]);
  const nextRevisions = { ...profileRevisions, [account.id]: revision + 1 };
  try {
    saveJson(furnaceSavePath, { profiles: { ...playerProfiles, [account.id]: profile }, furnaces, revisions: nextRevisions });
  } catch (error) {
    console.error('Failed to save player profile:', error);
    return response.status(500).json({ error: 'Could not save the player profile.' });
  }
  playerProfiles[account.id] = profile;
  profileRevisions[account.id] = revision + 1;
  return response.json({ revision: revision + 1 });
});

function isValidWorldEdit(edit) {
  return edit && Number.isInteger(edit.x) && Number.isInteger(edit.y) && Number.isInteger(edit.z)
    && typeof edit.removed === 'boolean'
    && (edit.placedType === null || blockTypes.has(edit.placedType))
    && (mechanics.types.has(edit.placedType) ? mechanics.axes.has(edit.axis) : edit.axis === undefined)
    && (edit.placedType === 'turn_crank' ? edit.facing === 1 || edit.facing === -1 : edit.facing === undefined)
    && (edit.placedType === 'protector'
      ? typeof edit.protectorTribe === 'string' && /^[a-f0-9-]{36}$/i.test(edit.protectorTribe)
      : edit.protectorTribe === undefined);
}

function isRetiredBlockType(type) {
  return typeof type === 'string' && type.startsWith('spark:');
}

function loadWorldEdits(worldSavePath) {
  let edits;
  let removedCount = 0;
  try {
    const savedEdits = JSON.parse(fs.readFileSync(worldSavePath, 'utf8'));
    if (!Array.isArray(savedEdits)) throw new Error('World save must contain an array of edits.');
    edits = new Map();
    for (const edit of savedEdits) {
      const retired = isRetiredBlockType(edit?.placedType);
      const migrated = retired ? { ...edit, placedType: null } : edit;
      if (!isValidWorldEdit(migrated)) throw new Error('World save contains an invalid edit.');
      if (retired) removedCount++;
      edits.set(`${migrated.x},${migrated.y},${migrated.z}`, migrated);
    }
    console.log(`Loaded ${edits.size} world edits from ${worldSavePath}`);
  } catch (error) {
    if (error.code === 'ENOENT') return new Map();
    throw new Error(`Failed to load world save at ${worldSavePath}; refusing to overwrite it.`, { cause: error });
  }
  if (removedCount) {
    saveJson(worldSavePath, Array.from(edits.values()));
    console.log(`Removed ${removedCount} retired blocks from ${worldSavePath}`);
  }
  return edits;
}

function removeRetiredInventoryItems(profiles) {
  let removedCount = 0;
  for (const profile of Object.values(profiles)) {
    if (!profile || typeof profile !== 'object') continue;
    for (const key of ['hotbarItems', 'backpackItems']) {
      if (!Array.isArray(profile[key])) continue;
      profile[key] = profile[key].map(slot => {
        if (!isRetiredBlockType(slot?.type)) return slot;
        removedCount++;
        return null;
      });
    }
  }
  return removedCount;
}

function migrateSticksToPlanks(profiles, revisions) {
  let converted = 0;
  for (const [id, profile] of Object.entries(profiles)) {
    if (!profile || typeof profile !== 'object') continue;
    let changed = false;
    for (const key of ['hotbarItems', 'backpackItems']) {
      if (!Array.isArray(profile[key])) continue;
      for (const slot of profile[key]) {
        if (slot?.type !== 'sticks') continue;
        if (!Number.isInteger(slot.count) || slot.count < 1 || slot.count > 99) {
          throw new Error(`Invalid legacy stick stack in player profile ${id}; refusing to migrate.`);
        }
        slot.type = 'planks';
        converted++;
        changed = true;
      }
    }
    if (changed) revisions[id] = (revisions[id] || 0) + 1;
  }
  return converted;
}

function loadTribes(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const saved = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const uuid = /^[a-f0-9-]{36}$/i;
  const members = new Set();
  const ids = new Set();
  const names = new Set();
  if (!saved || saved.version !== 1 || !Array.isArray(saved.tribes) ||
      !saved.tribes.every(tribe => {
        if (!tribe || typeof tribe.id !== 'string' || !uuid.test(tribe.id) || ids.has(tribe.id) ||
            typeof tribe.name !== 'string' || !/^[\p{L}\p{N}_-]{1,24}$/u.test(tribe.name) ||
            names.has(tribe.name.toLowerCase()) || typeof tribe.owner !== 'string' || !uuid.test(tribe.owner) ||
            !Array.isArray(tribe.members) || !Array.isArray(tribe.invited) ||
            !tribe.members.includes(tribe.owner) ||
            !tribe.members.every(id => typeof id === 'string' && uuid.test(id) && !members.has(id) && !!members.add(id)) ||
            !tribe.invited.every(id => typeof id === 'string' && uuid.test(id)) ||
            new Set(tribe.invited).size !== tribe.invited.length ||
            tribe.invited.some(id => tribe.members.includes(id)) ||
            (tribe.roles !== undefined && (!tribe.roles || typeof tribe.roles !== 'object' || Array.isArray(tribe.roles) ||
              !Object.entries(tribe.roles).every(([id, value]) => id !== tribe.owner && tribe.members.includes(id) &&
                value && ['co-owner', 'admin'].includes(value.role) &&
                typeof value.title === 'string' && value.title.length <= 24))) ||
            (tribe.removed !== undefined && (!Array.isArray(tribe.removed) ||
              new Set(tribe.removed).size !== tribe.removed.length ||
              !tribe.removed.every(id => typeof id === 'string' && uuid.test(id) && !tribe.members.includes(id)))) ||
            (tribe.announcement !== undefined && (typeof tribe.announcement !== 'string' || tribe.announcement.length > 200))) return false;
        ids.add(tribe.id);
        names.add(tribe.name.toLowerCase());
        return true;
      })) {
    throw new Error(`Invalid tribe data at ${filePath}; refusing to overwrite it.`);
  }
  return saved.tribes;
}

function createRoom(id, seed = id === 'legacy' ? 1 : roomRegistry[id].seed) {
  const legacy = id === 'legacy';
  const directory = legacy ? saveDirectory : path.join(saveDirectory, 'rooms', id);
  const worldPath = path.join(directory, 'world.json');
  const furnacePath = path.join(directory, 'furnace-state.json');
  let state = legacy ? savedFurnaceState : null;
  if (!legacy && fs.existsSync(furnacePath)) {
    state = JSON.parse(fs.readFileSync(furnacePath, 'utf8'));
    if (!isRecord(state) || !isRecord(state.profiles) || !isRecord(state.furnaces) || !isRecord(state.revisions)) {
      throw new Error(`Invalid room state for ${id}; refusing to overwrite player data.`);
    }
  }
  const worldEdits = loadWorldEdits(worldPath);
  const playerProfiles = structuredClone(state ? state.profiles : legacy ? loadJson(playerSavePath, {}) : {});
  if (!isRecord(playerProfiles)) throw new Error(`Invalid player data at ${playerSavePath}; refusing to overwrite it.`);
  const profileRevisions = structuredClone(state?.revisions || {});
  const removedItems = removeRetiredInventoryItems(playerProfiles);
  const convertedSticks = migrateSticksToPlanks(playerProfiles, profileRevisions);
  if (convertedSticks) {
    state = { ...state, profiles: playerProfiles, furnaces: state?.furnaces || {}, revisions: profileRevisions };
    saveJson(furnacePath, state);
    console.log(`Converted ${convertedSticks} legacy stick stacks to planks in ${furnacePath}`);
  } else if (removedItems) {
    const profilePath = state ? furnacePath : playerSavePath;
    saveJson(profilePath, state ? { ...state, profiles: playerProfiles } : playerProfiles);
    console.log(`Removed ${removedItems} retired inventory stacks from ${profilePath}`);
  }
  const tribes = loadTribes(path.join(directory, 'tribes.json'));
  const teleportSavePath = path.join(directory, 'teleports.json');
  const teleportPoints = loadTeleportPoints(teleportSavePath);
  const dogsSavePath = path.join(directory, 'village-dogs.json');
  const savedDogs = fs.existsSync(dogsSavePath) ? JSON.parse(fs.readFileSync(dogsSavePath, 'utf8')) : {};
  if (!savedDogs || typeof savedDogs !== 'object' || Array.isArray(savedDogs) ||
      !Object.entries(savedDogs).every(([dogId, dog]) =>
        /^dog:-?\d+,-?\d+:[01]$/.test(dogId) && dog &&
        typeof dog.owner === 'string' && /^[a-f0-9-]{36}$/i.test(dog.owner) &&
        dog.home && ['x', 'y', 'z'].every(axis =>
          Number.isFinite(dog.home[axis]) && Math.abs(dog.home[axis]) < 100000))) {
    throw new Error(`Invalid village dog data at ${dogsSavePath}; refusing to overwrite it.`);
  }
  const claims = new Map();
  for (const edit of worldEdits.values()) {
    if (edit.placedType !== 'protector') continue;
    const key = `${Math.floor(edit.x / chunkSize)},${Math.floor(edit.z / chunkSize)}`;
    if (claims.has(key) || !tribes.some(tribe => tribe.id === edit.protectorTribe)) {
      throw new Error(`Invalid protected chunk in ${worldPath}; refusing to load the room.`);
    }
    claims.set(key, edit);
  }
  return {
    id,
    worldSavePath: worldPath,
    furnaceSavePath: furnacePath,
    tribeSavePath: path.join(directory, 'tribes.json'),
    teleportSavePath,
    teleportPoints,
    tribes,
    claims,
    worldEdits,
    mechanicalRuntime: mechanics.createRuntime(),
    villageEntities: villageEntities.create(seed, worldEdits, savedDogs,
      dogs => saveJson(dogsSavePath, dogs)),
    playerProfiles,
    furnaces: state ? state.furnaces : {},
    profileRevisions,
    players: {},
    combat: new Map()
  };
}
const initialRoomRegistry = {
  lobby1: { seed: 1, active: true },
  lobby2: { seed: 2, active: true },
  lobby3: { seed: 3, active: true }
};
let roomRegistry = fs.existsSync(roomRegistryPath) ? JSON.parse(fs.readFileSync(roomRegistryPath, 'utf8')) : initialRoomRegistry;
if (!roomRegistry || typeof roomRegistry !== 'object' || Array.isArray(roomRegistry) ||
    !Object.entries(roomRegistry).every(([id, room]) => /^[a-z0-9_-]{1,24}$/.test(id) && id !== 'legacy' &&
      room && Number.isInteger(room.seed) && room.seed >= 1 && room.seed <= 2147483647 && typeof room.active === 'boolean' &&
      (room.owner === undefined ? room.private === undefined :
        typeof room.owner === 'string' && /^[a-f0-9-]{36}$/i.test(room.owner) &&
        typeof room.private === 'boolean' && Array.isArray(room.invited) &&
        room.invited.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id)) &&
        (room.staff === undefined || room.staff && typeof room.staff === 'object' && !Array.isArray(room.staff) &&
          Object.entries(room.staff).every(([id, role]) => /^[a-f0-9-]{36}$/i.test(id) && id !== room.owner &&
            (role === 'co-owner' || role === 'admin'))) &&
        (room.creative === undefined || Array.isArray(room.creative) &&
          new Set(room.creative).size === room.creative.length &&
          room.creative.every(id => typeof id === 'string' && /^[a-f0-9-]{36}$/i.test(id))) &&
        (room.invitedBy === undefined || room.invitedBy && typeof room.invitedBy === 'object' &&
          !Array.isArray(room.invitedBy) && Object.entries(room.invitedBy).every(([id, issuer]) =>
            room.invited.includes(id) && typeof issuer === 'string' && /^[a-f0-9-]{36}$/i.test(issuer))) &&
        Number.isSafeInteger(room.accessVersion) && room.accessVersion >= 0 &&
        ((room.passwordSalt === null && room.passwordHash === null) ||
          (!room.private && /^[a-f0-9]{32}$/.test(room.passwordSalt) && /^[a-f0-9]{128}$/.test(room.passwordHash))))) ||
    !Object.values(roomRegistry).some(room => room.active)) {
  throw new Error('Invalid room registry; refusing to overwrite room data.');
}
const rooms = new Map([['legacy', createRoom('legacy')]]);
const roomPasswordGrants = new Map();
const roomGrandfathered = new Map();
const roomAttempts = new Map();
function roomRank(entry, accountId) {
  if (!entry?.owner || !accountId) return 0;
  if (entry.owner === accountId) return 3;
  return entry.staff?.[accountId] === 'co-owner' ? 2 : entry.staff?.[accountId] === 'admin' ? 1 : 0;
}
function roomCreative(roomId, account) {
  return isAdmin(account) || !!roomRegistry[roomId]?.creative?.includes(account.id);
}
function validRoomInvitation(entry, accountId, relationships = friends) {
  if (!entry.invited.includes(accountId)) return false;
  const issuer = entry.invitedBy?.[accountId] || entry.owner;
  return roomRank(entry, issuer) >= 1 &&
    relationships.friendships.some(pair => pair.includes(issuer) && pair.includes(accountId)) &&
    !relationships.blocks.some(([a, b]) =>
      (a === issuer && b === accountId) || (a === accountId && b === issuer) ||
      (a === entry.owner && b === accountId) || (a === accountId && b === entry.owner));
}
function getRoom(id) {
  if (id !== 'legacy' && (!Object.hasOwn(roomRegistry, id) || !roomRegistry[id].active)) return null;
  if (!rooms.has(id)) rooms.set(id, createRoom(id));
  const room = rooms.get(id);
  room.lastUsed = Date.now();
  return room;
}
function roomAccessAllowed(id, account, token, allowExisting = false) {
  const entry = Object.hasOwn(roomRegistry, id) ? roomRegistry[id] : null;
  if (!entry?.active) return false;
  if (!entry.owner) return true;
  if (!account) return false;
  if (roomRank(entry, account.id)) return !blockedBetween(entry.owner, account.id);
  if (allowExisting && roomGrandfathered.get(id)?.has(account.id) &&
      Array.from(io.sockets.sockets.values()).some(socket => socket.data.room?.id === id && socket.data.account.id === account.id)) return true;
  if (entry.private) return validRoomInvitation(entry, account.id);
  if (!entry.passwordHash) return true;
  return roomPasswordGrants.get(token)?.get(id) === entry.accessVersion;
}
function roomDescription(id, entry) {
  return {id, seed: entry.seed, requiresPassword: !!entry.passwordHash, private: !!entry.private};
}
function roomRateLimit(key, limit, interval) {
  const now = Date.now();
  const recent = (roomAttempts.get(key) || []).filter(time => time > now - interval);
  if (recent.length >= limit) return false;
  recent.push(now);
  roomAttempts.set(key, recent);
  return true;
}
setInterval(() => {
  const now = Date.now();
  for (const [key, times] of roomAttempts) if (times[times.length - 1] < now - 3600000) roomAttempts.delete(key);
  for (const [id, room] of rooms) {
    if (id !== 'legacy' && room.lastUsed < now - 60000 &&
        !Array.from(io.sockets.sockets.values()).some(socket => socket.data.room === room)) rooms.delete(id);
  }
}, 60000).unref();

app.get('/api/rooms', (request, response) => {
  response.json(Object.entries(roomRegistry).filter(([id, room]) => room.active && !room.private && !/^[1-9]\d*$/.test(id))
    .map(([id, room]) => roomDescription(id, room)));
});

function requireAccount(request, response, next) {
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({error: 'Sign in is required.'});
  request.account = account;
  next();
}

app.get('/api/rooms/mine', requireAccount, (request, response) => {
  response.json(Object.entries(roomRegistry).filter(([id, room]) => room.active && room.owner &&
    (room.owner === request.account.id || room.private && roomAccessAllowed(id, request.account, requestToken(request))))
    .map(([id, room]) => roomDescription(id, room)));
});

app.get('/api/rooms/current', requireAccount, (request, response) => {
  const id = request.query.id;
  if (typeof id !== 'string' || !roomAccessAllowed(id, request.account, requestToken(request), true)) {
    return response.status(403).json({error: 'Room access is required.'});
  }
  const entry = roomRegistry[id];
  response.json({...roomDescription(id, entry), isOwner: entry.owner === request.account.id,
    role: ['member', 'admin', 'co-owner', 'owner'][roomRank(entry, request.account.id)],
    creative: roomCreative(id, request.account)});
});

app.post('/api/rooms/join', requireAccount, async (request, response) => {
  const id = typeof request.body?.id === 'string' ? request.body.id.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{1,24}$/.test(id) || id === 'legacy') return response.status(400).json({error: 'Invalid room ID.'});
  let entry = Object.hasOwn(roomRegistry, id) ? roomRegistry[id] : null;
  if (!entry) {
    if (!/^[1-9]\d{0,23}$/.test(id)) return response.status(404).json({error: 'Room not found.'});
    if (!roomRateLimit(`create:${request.account.id}`, 5, 60000) ||
        !roomRateLimit(`create-ip:${request.ip}`, 20, 60000)) return response.status(429).json({error: 'Please wait before creating more rooms.'});
    if (Object.keys(roomRegistry).length >= 10000) return response.status(503).json({error: 'The server room limit has been reached.'});
    entry = {seed: crypto.randomInt(1, 2147483647), active: true, owner: request.account.id,
      private: false, invited: [], passwordSalt: null, passwordHash: null, accessVersion: 0};
    try {
      saveJson(roomRegistryPath, {...roomRegistry, [id]: entry});
      roomRegistry = {...roomRegistry, [id]: entry};
    } catch (error) {
      console.error('Failed to create numbered room:', error);
      return response.status(500).json({error: 'Could not create the room.'});
    }
  }
  if (!entry.active) return response.status(404).json({error: 'Room not found.'});
  if (!roomAccessAllowed(id, request.account, requestToken(request))) {
    if (entry.private || !entry.passwordHash) return response.status(403).json({error: 'This room requires an invitation from its owner.'});
    const password = request.body?.password;
    if (typeof password !== 'string' || password.length > 128) return response.status(400).json({error: 'Enter the room password.', code: 'ROOM_PASSWORD_REQUIRED'});
    if (!roomRateLimit(`password:${request.account.id}`, 10, 60000) ||
        !roomRateLimit(`password-ip:${request.ip}`, 30, 60000)) return response.status(429).json({error: 'Please wait before trying another password.'});
    const actual = await new Promise((resolve, reject) => crypto.scrypt(password, entry.passwordSalt, 64, (error, key) => error ? reject(error) : resolve(key)));
    if (!crypto.timingSafeEqual(actual, Buffer.from(entry.passwordHash, 'hex'))) return response.status(403).json({error: 'Incorrect room password.', code: 'ROOM_PASSWORD_INCORRECT'});
    if (roomRegistry[id] !== entry || getAccountFromRequest(request)?.id !== request.account.id) return response.status(409).json({error: 'Room settings or session changed. Please try again.'});
    const token = requestToken(request);
    if (!roomPasswordGrants.has(token)) roomPasswordGrants.set(token, new Map());
    roomPasswordGrants.get(token).set(id, entry.accessVersion);
  }
  response.json(roomDescription(id, entry));
});

app.post('/api/rooms/create', requireAccount, (request, response) => {
  const id = typeof request.body?.id === 'string' ? request.body.id.trim().toLowerCase() : '';
  if (!/^[a-z][a-z0-9_-]{2,23}$/.test(id) || id === 'legacy') return response.status(400).json({error: 'Room ID must start with a letter and contain 3-24 letters, numbers, underscores or hyphens.'});
  if (Object.hasOwn(roomRegistry, id)) return response.status(409).json({error: 'Room ID is already in use.'});
  if (!roomRateLimit(`create:${request.account.id}`, 5, 60000) ||
      !roomRateLimit(`create-ip:${request.ip}`, 20, 60000)) return response.status(429).json({error: 'Please wait before creating more rooms.'});
  if (Object.keys(roomRegistry).length >= 10000) return response.status(503).json({error: 'The server room limit has been reached.'});
  const entry = {seed: crypto.randomInt(1, 2147483647), active: true, owner: request.account.id,
    private: true, invited: [], passwordSalt: null, passwordHash: null, accessVersion: 0};
  try {
    saveJson(roomRegistryPath, {...roomRegistry, [id]: entry});
    roomRegistry = {...roomRegistry, [id]: entry};
  } catch (error) {
    console.error('Failed to create player room:', error);
    return response.status(500).json({error: 'Could not create the room.'});
  }
  response.status(201).json(roomDescription(id, entry));
});

app.post('/api/rooms/settings', requireAccount, async (request, response) => {
  const {id, private: isPrivate, password} = request.body || {};
  const entry = typeof id === 'string' && Object.hasOwn(roomRegistry, id) ? roomRegistry[id] : null;
  if (!entry?.active || roomRank(entry, request.account.id) < 2) return response.status(403).json({error: 'Only the room owner or co-owner can change its settings.'});
  if (!Array.from(io.sockets.sockets.values()).some(socket => socket.data.room?.id === id && socket.data.account.id === request.account.id)) {
    return response.status(403).json({error: 'Enter the room to change its settings.'});
  }
  if (typeof isPrivate !== 'boolean' || (password !== null && (typeof password !== 'string' || password.length < 8 || password.length > 128)) ||
      (isPrivate && password !== null)) return response.status(400).json({error: 'Use a password of 8-128 characters for a public room, or leave it empty.'});
  if (!roomRateLimit(`settings:${request.account.id}`, 10, 60000)) return response.status(429).json({error: 'Please wait before changing settings again.'});
  let salt = null, hash = null;
  if (password !== null) {
    salt = crypto.randomBytes(16).toString('hex');
    hash = (await new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (error, key) => error ? reject(error) : resolve(key)))).toString('hex');
  }
  if (roomRegistry[id] !== entry || getAccountFromRequest(request)?.id !== request.account.id ||
      !Array.from(io.sockets.sockets.values()).some(socket => socket.data.room?.id === id && socket.data.account.id === request.account.id)) {
    return response.status(409).json({error: 'Room settings or session changed. Please try again.'});
  }
  const updated = {...entry, private: isPrivate, passwordSalt: salt, passwordHash: hash, accessVersion: entry.accessVersion + 1};
  try {
    saveJson(roomRegistryPath, {...roomRegistry, [id]: updated});
    roomRegistry = {...roomRegistry, [id]: updated};
  } catch (error) {
    console.error('Failed to save room settings:', error);
    return response.status(500).json({error: 'Could not save room settings.'});
  }
  if ((!entry.private && isPrivate) || (!isPrivate && hash)) {
    roomGrandfathered.set(id, new Set(Array.from(io.sockets.sockets.values())
      .filter(socket => socket.data.room?.id === id).map(socket => socket.data.account.id)));
  }
  response.json(roomDescription(id, updated));
});

app.get('/api/rooms/management', requireAccount, (request, response) => {
  const entry = roomRegistry[request.room.id];
  const rank = roomRank(entry, request.account.id);
  if (rank < 1) return response.status(403).json({error: 'Room staff access is required.'});
  const ids = new Set([entry.owner, ...Object.keys(entry.staff || {}), ...(entry.creative || [])]);
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.room === request.room) ids.add(socket.data.account.id);
  }
  const players = Array.from(ids, id => {
    const account = Object.values(accounts).find(item => item.id === id);
    return account ? {id, username: account.username,
      role: ['member', 'admin', 'co-owner', 'owner'][roomRank(entry, id)],
      creative: !!entry.creative?.includes(id)} : null;
  }).filter(Boolean);
  response.json({players, role: ['member', 'admin', 'co-owner', 'owner'][rank]});
});

app.post('/api/rooms/management', requireAccount, (request, response) => {
  const room = request.room;
  const entry = roomRegistry[room.id];
  const rank = roomRank(entry, request.account.id);
  if (rank < 2) return response.status(403).json({error: 'Only the room owner or co-owner can manage roles and modes.'});
  const name = typeof request.body?.username === 'string' ? request.body.username.trim().toLowerCase() : '';
  const target = request.body?.action === 'mode' && request.body?.self === true ? request.account :
    Object.values(accounts).find(item => item.id === request.body?.id ||
      name && (item.username.toLowerCase() === name || item.id.toLowerCase() === name));
  if (!target) return response.status(404).json({error: 'Player not found.'});
  const targetRank = roomRank(entry, target.id);
  const updated = {...entry, staff: {...entry.staff}, creative: [...(entry.creative || [])]};
  if (request.body.action === 'role') {
    const role = request.body.role;
    const newRank = role === 'co-owner' ? 2 : role === 'admin' ? 1 : role === 'member' ? 0 : -1;
    if (newRank < 0) return response.status(400).json({error: 'Invalid room role.'});
    if (target.id === request.account.id || targetRank >= rank || newRank >= rank) {
      return response.status(403).json({error: 'You can only manage lower room roles.'});
    }
    if (newRank) updated.staff[target.id] = role;
    else delete updated.staff[target.id];
  } else if (request.body.action === 'mode') {
    if (typeof request.body.creative !== 'boolean') return response.status(400).json({error: 'Invalid game mode.'});
    if (target.id !== request.account.id && targetRank >= rank) {
      return response.status(403).json({error: 'You can only change the mode of a lower-ranked player.'});
    }
    updated.creative = updated.creative.filter(id => id !== target.id);
    if (request.body.creative) updated.creative.push(target.id);
  } else return response.status(400).json({error: 'Invalid room management action.'});
  try {
    saveJson(roomRegistryPath, {...roomRegistry, [room.id]: updated});
    roomRegistry = {...roomRegistry, [room.id]: updated};
  } catch (error) {
    console.error('Failed to save room permissions:', error);
    return response.status(500).json({error: 'Could not save room permissions.'});
  }
  for (const socket of io.sockets.sockets.values()) {
    if (socket.data.room !== room) continue;
    socket.emit('roomPermissions', {
      role: ['member', 'admin', 'co-owner', 'owner'][roomRank(updated, socket.data.account.id)],
      creative: roomCreative(room.id, socket.data.account)
    });
    if (updated.private && request.body.action === 'role' &&
        (socket.data.account.id === target.id || updated.invitedBy?.[socket.data.account.id] === target.id) &&
        !roomAccessAllowed(room.id, socket.data.account, socket.handshake.auth?.token, true)) {
      roomGrandfathered.get(room.id)?.delete(socket.data.account.id);
      socket.emit('roomAccessRevoked', {message: 'Room access ended after a role change.'});
      socket.disconnect(true);
    }
  }
  response.json({ok: true});
});

function requireAdmin(request, response, next) {
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({ error: 'Sign in is required.' });
  if (!isAdmin(account)) return response.status(403).json({ error: 'Administrator access is required.' });
  request.admin = account;
  next();
}

app.get('/api/admin/status', requireAdmin, (request, response) => {
  const online = Array.from(io.sockets.sockets.values()).map(socket => ({
    accountId: socket.data.account.id, username: socket.data.account.username, room: socket.data.room?.id || null
  }));
  const activeBans = Object.entries(bans).filter(([id]) => isBanned(id)).map(([accountId, ban]) => ({ accountId, until: ban.until }));
  const visibleRooms = Object.fromEntries(Object.entries(roomRegistry).map(([id, room]) =>
    [id, {seed: room.seed, active: room.active}]));
  response.json({ online, bans: activeBans, rooms: visibleRooms });
});

app.post('/api/admin/rooms', requireAdmin, (request, response) => {
  const id = typeof request.body.id === 'string' ? request.body.id.trim().toLowerCase() : '';
  if (!/^[a-z0-9_-]{1,24}$/.test(id) || id === 'legacy') return response.status(400).json({ error: 'Invalid room name.' });
  const existing = Object.hasOwn(roomRegistry, id) ? roomRegistry[id] : null;
  if (existing?.active) return response.status(409).json({ error: 'Room already exists.' });
  const entry = existing || { seed: crypto.randomInt(1, 2147483647), active: false };
  const next = { ...roomRegistry, [id]: { ...entry, active: true } };
  try {
    const room = createRoom(id, entry.seed);
    saveJson(roomRegistryPath, next);
    roomRegistry = next;
    rooms.set(id, room);
  } catch (error) {
    console.error('Failed to create room:', error);
    return response.status(500).json({ error: 'Could not create or restore the room.' });
  }
  return response.status(201).json({ id, seed: entry.seed });
});

app.post('/api/admin/rooms/archive', requireAdmin, (request, response) => {
  const id = request.body.id;
  if (typeof id !== 'string' || !Object.hasOwn(roomRegistry, id) || !roomRegistry[id].active) return response.status(404).json({ error: 'Room not found.' });
  if (Object.values(roomRegistry).filter(room => room.active).length <= 1) return response.status(400).json({ error: 'At least one room must remain.' });
  if (Array.from(io.sockets.sockets.values()).some(socket => socket.data.room?.id === id)) {
    return response.status(409).json({ error: 'Room must be empty before archiving.' });
  }
  const next = { ...roomRegistry, [id]: { ...roomRegistry[id], active: false } };
  try {
    saveJson(roomRegistryPath, next);
  } catch (error) {
    console.error('Failed to archive room:', error);
    return response.status(500).json({ error: 'Could not archive the room.' });
  }
  roomRegistry = next;
  rooms.delete(id);
  response.json({ ok: true });
});

app.post('/api/admin/moderation', requireAdmin, (request, response) => {
  const { action, accountId, hours } = request.body;
  const target = Object.values(accounts).find(account => account.id === accountId);
  if (!target || target.id === request.admin.id || isAdmin(target)) return response.status(400).json({ error: 'Invalid target account.' });
  if (!['kick', 'ban', 'unban'].includes(action)) return response.status(400).json({ error: 'Invalid moderation action.' });
  if (action === 'ban' && !(hours === null || Number.isFinite(hours) && hours > 0 && hours <= 87600)) {
    return response.status(400).json({ error: 'Ban duration must be positive hours or permanent.' });
  }
  if (action !== 'kick') {
    const next = { ...bans };
    if (action === 'ban') next[accountId] = { until: hours === null ? null : Date.now() + hours * 3600000 };
    else delete next[accountId];
    try {
      saveJson(bansPath, next);
    } catch (error) {
      console.error('Failed to save moderation state:', error);
      return response.status(500).json({ error: 'Could not save moderation state.' });
    }
    if (action === 'ban') bans[accountId] = next[accountId];
    else delete bans[accountId];
  }
  if (action !== 'unban') {
    if (action === 'ban') for (const [token, id] of sessions) if (id === accountId) sessions.delete(token);
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.account.id !== accountId) continue;
      socket.emit('moderationAction', { message: action === 'ban' ? 'Your account has been banned.' : 'You were removed by an administrator.' });
      socket.disconnect(true);
    }
  }
  response.json({ ok: true });
});

function tribeRank(tribe, accountId) {
  if (!tribe?.members.includes(accountId)) return 0;
  if (tribe.owner === accountId) return 3;
  return tribe.roles?.[accountId]?.role === 'co-owner' ? 2 : tribe.roles?.[accountId]?.role === 'admin' ? 1 : 0;
}

function tribeView(room, accountId) {
  const accountName = id => Object.values(accounts).find(account => account.id === id)?.username || 'Unknown player';
  const tribe = room.tribes.find(entry => entry.members.includes(accountId));
  return {
    tribe: tribe ? {
      id: tribe.id, name: tribe.name, isLeader: tribe.owner === accountId,
      role: ['member', 'admin', 'co-owner', 'owner'][tribeRank(tribe, accountId)],
      announcement: tribe.announcement || '',
      removed: tribeRank(tribe, accountId) >= 2 ? (tribe.removed || []).map(id => ({id, username: accountName(id)})) : [],
      members: tribe.members.map(id => ({id, username: accountName(id), isLeader: id === tribe.owner,
        role: ['member', 'admin', 'co-owner', 'owner'][tribeRank(tribe, id)], title: tribe.roles?.[id]?.title || ''}))
    } : null,
    invites: room.tribes.filter(entry => entry.invited.includes(accountId))
      .map(entry => ({id: entry.id, name: entry.name, leader: accountName(entry.owner)}))
  };
}

app.get('/api/tribe', requireAccount, (request, response) => {
  response.json(tribeView(request.room, request.account.id));
});

app.post('/api/tribe', requireAccount, (request, response) => {
  const room = request.room;
  const accountId = request.account.id;
  const action = request.body?.action;
  const tribes = structuredClone(room.tribes);
  const own = tribes.find(entry => entry.members.includes(accountId));
  let invitationTarget = null;
  const leaderOnly = () => own && own.owner === accountId;
  const rank = tribeRank(own, accountId);
  if (action === 'create') {
    const name = typeof request.body.name === 'string' ? request.body.name.trim() : '';
    if (own) return response.status(409).json({error: 'You already belong to a tribe in this room.'});
    if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(name)) {
      return response.status(400).json({error: 'Tribe names must be 1-24 letters, numbers, underscores or hyphens.'});
    }
    if (tribes.some(entry => entry.name.toLowerCase() === name.toLowerCase())) {
      return response.status(409).json({error: 'That tribe name is already in use.'});
    }
    for (const entry of tribes) entry.invited = entry.invited.filter(id => id !== accountId);
    tribes.push({id: crypto.randomUUID(), name, owner: accountId, members: [accountId], invited: [], roles: {}, removed: [], announcement: ''});
  } else if (action === 'invite' || action === 'remove') {
    if (rank < 1) return response.status(403).json({error: 'Only tribe staff can manage members.'});
    const name = typeof request.body.username === 'string' ? request.body.username.trim().toLowerCase() : '';
    const target = action === 'remove'
      ? Object.values(accounts).find(entry => entry.id === request.body.id)
      : Object.values(accounts).find(entry => entry.username.toLowerCase() === name);
    if (!target || target.id === accountId) return response.status(400).json({error: 'Choose another existing player.'});
    if (action === 'invite') {
      if (blockedBetween(accountId, target.id)) return response.status(403).json({error: 'That player cannot be invited.'});
      if (tribes.some(entry => entry.members.includes(target.id))) {
        return response.status(409).json({error: 'That player already belongs to a tribe in this room.'});
      }
      if (own.invited.includes(target.id)) return response.status(409).json({error: 'That player is already invited.'});
      own.invited.push(target.id);
      invitationTarget = target.id;
    } else {
      if (!own.members.includes(target.id)) return response.status(404).json({error: 'That player is not a tribe member.'});
      if (tribeRank(own, target.id) >= rank) return response.status(403).json({error: 'You can only remove lower-ranked members.'});
      own.members = own.members.filter(id => id !== target.id);
      if (own.roles) delete own.roles[target.id];
      own.removed = [...new Set([...(own.removed || []), target.id])];
    }
  } else if (action === 'role') {
    if (rank < 2) return response.status(403).json({error: 'Only tribe leaders can manage roles.'});
    const target = request.body.id;
    const role = request.body.role;
    const newRank = role === 'co-owner' ? 2 : role === 'admin' ? 1 : role === 'member' ? 0 : -1;
    if (!own.members.includes(target)) return response.status(404).json({error: 'That player is not a tribe member.'});
    if (newRank < 0) return response.status(400).json({error: 'Invalid tribe role.'});
    if (target === accountId || tribeRank(own, target) >= rank || newRank >= rank) {
      return response.status(403).json({error: 'You can only manage lower tribe roles.'});
    }
    own.roles ||= {};
    if (newRank) own.roles[target] = {role, title: newRank === 1 ? own.roles[target]?.title || '' : ''};
    else delete own.roles[target];
  } else if (action === 'title') {
    if (rank < 2) return response.status(403).json({error: 'Only tribe leaders can set administrator titles.'});
    const target = request.body.id;
    const title = typeof request.body.title === 'string' ? request.body.title.trim() : null;
    if (tribeRank(own, target) !== 1) return response.status(400).json({error: 'Choose a tribe administrator.'});
    if (title === null || title.length > 24 || /[\u0000-\u001f\u007f]/.test(title)) return response.status(400).json({error: 'Title must be at most 24 characters on one line.'});
    own.roles[target].title = title;
  } else if (action === 'announce') {
    if (rank < 2) return response.status(403).json({error: 'Only tribe leaders can post announcements.'});
    const text = typeof request.body.text === 'string' ? request.body.text.trim() : null;
    if (!text || text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) return response.status(400).json({error: 'Announcement must contain 1-200 characters on one line.'});
    own.announcement = text;
  } else if (action === 'restore') {
    if (rank < 2) return response.status(403).json({error: 'Only tribe leaders can restore members.'});
    const target = request.body.id;
    if (!(own.removed || []).includes(target)) return response.status(404).json({error: 'Player is not on the removed list.'});
    if (tribes.some(entry => entry.members.includes(target))) return response.status(409).json({error: 'That player already belongs to a tribe in this room.'});
    if (blockedBetween(own.owner, target) || blockedBetween(accountId, target)) return response.status(403).json({error: 'That player cannot be restored.'});
    own.members.push(target);
    own.removed = own.removed.filter(id => id !== target);
    for (const entry of tribes) entry.invited = entry.invited.filter(id => id !== target);
  } else if (action === 'accept' || action === 'decline') {
    const invited = tribes.find(entry => entry.id === request.body.tribeId && entry.invited.includes(accountId));
    if (!invited) return response.status(404).json({error: 'Invitation not found.'});
    if (action === 'accept') {
      if (own) return response.status(409).json({error: 'You already belong to a tribe in this room.'});
      if (blockedBetween(invited.owner, accountId)) return response.status(403).json({error: 'This invitation is no longer available.'});
      invited.members.push(accountId);
      if (invited.removed) invited.removed = invited.removed.filter(id => id !== accountId);
      for (const entry of tribes) entry.invited = entry.invited.filter(id => id !== accountId);
    } else invited.invited = invited.invited.filter(id => id !== accountId);
  } else if (action === 'leave') {
    if (!own) return response.status(404).json({error: 'You are not in a tribe.'});
    if (leaderOnly()) return response.status(403).json({error: 'The leader must disband the tribe instead.'});
    own.members = own.members.filter(id => id !== accountId);
    if (own.roles) delete own.roles[accountId];
  } else if (action === 'disband') {
    if (!leaderOnly()) return response.status(403).json({error: 'Only the tribe leader can disband the tribe.'});
    if ([...room.claims.values()].some(claim => claim.protectorTribe === own.id)) {
      return response.status(409).json({error: 'Remove your tribe protectors before disbanding.'});
    }
    tribes.splice(tribes.indexOf(own), 1);
  } else {
    return response.status(400).json({error: 'Invalid tribe action.'});
  }
  try {
    saveJson(room.tribeSavePath, {version: 1, tribes});
  } catch (error) {
    console.error('Failed to save tribe data:', error);
    return response.status(500).json({error: 'Could not save tribe data.'});
  }
  room.tribes = tribes;
  io.to(room.id).emit('tribeChanged');
  if (invitationTarget) {
    emitToAccount(invitationTarget, 'tribeInvitation', {room: room.id, name: own.name, leader: request.account.username});
  }
  response.json(tribeView(room, accountId));
});

const smeltDuration = 10000;
const smeltResults = {iron_ore: 'iron_ingot', gold_ore: 'gold_ingot', ...mechanicalContent.smeltResults};

function advanceFurnace(furnace, now) {
  let time = furnace.endAt || now;
  while (true) {
    const result = furnace.input && smeltResults[furnace.input.type];
    const canSmelt = result && (!furnace.output || furnace.output.type === result && furnace.output.count < 99);
    if (!canSmelt) {
      furnace.endAt = null;
      return;
    }
    if (!furnace.endAt) {
      if (!furnace.fuel) return;
      if (--furnace.fuel.count === 0) furnace.fuel = null;
      furnace.endAt = time + smeltDuration;
    }
    if (furnace.endAt > now) return;
    time = furnace.endAt;
    if (--furnace.input.count === 0) furnace.input = null;
    if (furnace.output) furnace.output.count++;
    else furnace.output = { type: result, count: 1 };
    furnace.endAt = null;
  }
}

function getFurnaceKey(body) {
  if (!body || !['x', 'y', 'z'].every(axis => Number.isInteger(body[axis]) && Math.abs(body[axis]) < 100000)) return null;
  return `${body.x},${body.y},${body.z}`;
}

function emptyFurnace() {
  return { input: null, fuel: null, output: null, endAt: null };
}

function claimAt(room, x, z) {
  return room.claims.get(`${Math.floor(x / chunkSize)},${Math.floor(z / chunkSize)}`);
}

function canEditClaim(room, accountId, x, z) {
  const claim = claimAt(room, x, z);
  if (!claim) return true;
  return room.tribes.some(tribe => tribe.id === claim.protectorTribe && tribe.owner === accountId);
}

app.post('/api/furnace', (request, response) => {
  const { worldEdits, furnaces, playerProfiles, profileRevisions, furnaceSavePath } = request.room;
  const account = getAccountFromRequest(request);
  if (!account) return response.status(401).json({ error: 'Sign in is required.' });
  const key = getFurnaceKey(request.body);
  if (!key || worldEdits.get(key)?.placedType !== 'furnace') return response.status(404).json({ error: 'Furnace no longer exists.' });
  if (!canEditClaim(request.room, account.id, request.body.x, request.body.z)) {
    return response.status(403).json({error: 'This chunk is protected by a tribe.'});
  }
  const furnace = structuredClone(furnaces[key] || emptyFurnace());
  advanceFurnace(furnace, Date.now());
  let profile = null;
  const action = request.body.action;
  if (action !== 'view') {
    if (containsLegacySticks(request.body.profile)) return response.status(409).json({ error: 'Sticks have been converted to planks. Refresh before using the furnace.' });
    if (!validPlayerProfile(request.body.profile)) return response.status(400).json({ error: 'Invalid player profile.' });
    if (request.body.revision !== (profileRevisions[account.id] || 0)) return response.status(409).json({ error: 'Player data changed in another session. Sign in again.' });
    if (request.body.profile.hotbarItems.length === 8 && playerProfiles[account.id]?.hotbarItems?.length === 9) {
      return response.status(409).json({ error: 'Your game is out of date. Refresh before using the furnace.' });
    }
    profile = mergePlayerProfile(request.body.profile, playerProfiles[account.id]);
    const slot = request.body.slot;
    if (!['input', 'fuel', 'output'].includes(slot)) return response.status(400).json({ error: 'Invalid furnace slot.' });
    if (action === 'insert') {
      if (!['hotbarItems', 'backpackItems'].includes(request.body.container) ||
          !Number.isInteger(request.body.index) || request.body.index < 0 ||
          request.body.index >= profile[request.body.container].length || slot === 'output') {
        return response.status(400).json({ error: 'Invalid inventory selection.' });
      }
      const source = profile[request.body.container][request.body.index];
      const allowed = source && (slot === 'input' ? Object.hasOwn(smeltResults, source.type) : source.type === 'coal' || plankTypes.has(source.type) || treeWoodTypes.has(source.type));
      if (!allowed || furnace[slot] && (furnace[slot].type !== source.type || furnace[slot].count >= 99)) {
        return response.status(400).json({ error: 'Select a compatible item and an available slot.' });
      }
      if (furnace[slot]) furnace[slot].count++;
      else furnace[slot] = { type: source.type, count: 1 };
      if (!roomCreative(request.room.id, account) && --source.count === 0) profile[request.body.container][request.body.index] = null;
    } else if (action === 'take') {
      const source = furnace[slot];
      if (!source) return response.status(400).json({ error: 'The furnace slot is empty.' });
      const all = [...profile.hotbarItems, ...profile.backpackItems];
      let destination = all.find(item => item && item.type === source.type && item.count < 99);
      if (destination) destination.count++;
      else {
        const container = [profile.hotbarItems, profile.backpackItems].find(items => items.includes(null));
        if (!container) return response.status(400).json({ error: 'Inventory is full.' });
        container[container.indexOf(null)] = { type: source.type, count: 1 };
      }
      if (--source.count === 0) furnace[slot] = null;
    } else {
      return response.status(400).json({ error: 'Invalid furnace action.' });
    }
    advanceFurnace(furnace, Date.now());
  }
  const nextProfiles = profile ? { ...playerProfiles, [account.id]: profile } : playerProfiles;
  const nextFurnaces = { ...furnaces, [key]: furnace };
  const nextRevision = (profileRevisions[account.id] || 0) + (profile ? 1 : 0);
  const nextRevisions = profile ? { ...profileRevisions, [account.id]: nextRevision } : profileRevisions;
  if (profile || JSON.stringify(furnace) !== JSON.stringify(furnaces[key] || emptyFurnace())) {
    try {
      saveJson(furnaceSavePath, { profiles: nextProfiles, furnaces: nextFurnaces, revisions: nextRevisions });
    } catch (error) {
      console.error('Failed to save furnace:', error);
      return response.status(500).json({ error: 'Could not save furnace state.' });
    }
  }
  if (profile) playerProfiles[account.id] = profile;
  if (profile) profileRevisions[account.id] = nextRevision;
  furnaces[key] = furnace;
  return response.json({ furnace, profile, revision: nextRevision, serverTime: Date.now() });
});

function saveWorldEdits(room) {
  const { worldSavePath, worldEdits } = room;
  fs.mkdirSync(path.dirname(worldSavePath), { recursive: true });
  const temporaryPath = `${worldSavePath}.tmp`;
  fs.writeFileSync(temporaryPath, JSON.stringify(Array.from(worldEdits.values()), null, 2));
  fs.renameSync(temporaryPath, worldSavePath);
}

io.use((socket, next) => {
  const menu = socket.handshake.query.scope === 'menu';
  const roomId = socket.handshake.query.room || 'legacy';
  const accountId = sessions.get(socket.handshake.auth?.token);
  const account = Object.values(accounts).find(entry => entry.id === accountId);
  if (!account || isBanned(account.id)) return next(new Error('Sign in is required or your account is banned.'));
  if (!menu && roomId !== 'legacy' && !roomAccessAllowed(roomId, account, socket.handshake.auth?.token)) {
    return next(new Error('Room access is required.'));
  }
  let room;
  try {
    room = menu ? null : getRoom(roomId);
  } catch (error) {
    console.error('Failed to load socket room:', error);
    return next(new Error('Could not load room data.'));
  }
  if (!menu && !room) return next(new Error('Invalid room.'));
  socket.data.room = room;
  socket.data.account = account;
  next();
});

const pendingDepartures = new Map();
const roomInvites = new Map();
const teleportRequests = new Map();
function blockedBetween(a, b) {
  return friends.blocks.some(([from, to]) => (from === a && to === b) || (from === b && to === a));
}
function areFriends(a, b) {
  return friends.friendships.some(pair => pair.includes(a) && pair.includes(b));
}
function emitToAccount(id, event, payload) {
  for (const recipient of io.sockets.sockets.values()) {
    if (recipient.data.account.id === id) recipient.emit(event, payload);
  }
}
function emitSocialNotice(account, joined, exceptSocket = null) {
  for (const recipient of io.sockets.sockets.values()) {
    if (recipient.id !== exceptSocket && !blockedBetween(account.id, recipient.data.account.id)) {
      recipient.emit('socialNotice', {username: account.username, joined});
    }
  }
}
function notifyFriends(account, online) {
  for (const pair of friends.friendships) {
    if (!pair.includes(account.id)) continue;
    const id = pair[0] === account.id ? pair[1] : pair[0];
    if (!blockedBetween(account.id, id)) {
      emitToAccount(id, 'friendPresence', { id: account.id, username: account.username, online });
    }
  }
}
function conversationPath(a, b) {
  if (![a, b].every(id => /^[a-f0-9-]{36}$/i.test(id))) throw new Error('Invalid account id in private messages.');
  return path.join(privateMessagesDirectory, `${[a, b].sort().join('_')}.jsonl`);
}
function privateSize(a, b) {
  const file = conversationPath(a, b);
  return fs.existsSync(file) ? fs.statSync(file).size : 0;
}
function hasUnread(a, b) {
  return privateSize(a, b) > (privateReads[`${a}:${b}`] || 0);
}
function markPrivateRead(a, b, size) {
  const key = `${a}:${b}`;
  if ((privateReads[key] || 0) >= size) return;
  const next = {...privateReads, [key]: size};
  saveJson(privateReadsPath, next);
  privateReads[key] = size;
}
io.on('connection', socket => {
  const room = socket.data.room;
  const { players, worldEdits, furnaces, worldSavePath } = room || {};
  if (room) socket.join(room.id);
  const account = socket.data.account;
  const otherConnections = () => Array.from(io.sockets.sockets.values())
    .filter(other => other.id !== socket.id && other.data.account.id === account.id);
  const pendingDeparture = pendingDepartures.get(account.id);
  if (pendingDeparture) {
    clearTimeout(pendingDeparture);
    pendingDepartures.delete(account.id);
  } else if (!otherConnections().length) {
    emitSocialNotice(account, true, socket.id);
    notifyFriends(account, true);
  }
  io.emit('friendsChanged');
  console.log('player connected', socket.id);
  try {
    const requests = friends.requests.filter(pair => pair[1] === account.id).length;
    const unread = friends.friendships.filter(pair => pair.includes(account.id)).reduce((count, pair) => {
      const id = pair[0] === account.id ? pair[1] : pair[0];
      return count + (!blockedBetween(account.id, id) && hasUnread(account.id, id) ? 1 : 0);
    }, 0);
    if (requests || unread) socket.emit('socialPending', {requests, unread});
  } catch (error) {
    console.error('Failed to check social notifications:', error);
    socket.emit('socialPending', {error: 'Could not load social notifications.'});
  }

  // send current players to the new client
  if (room) {
    if (!room.combat.has(account.id)) room.combat.set(account.id, {health: 20, protectedUntil: 0});
    socket.emit('combatHealth', {health: room.combat.get(account.id).health});
    socket.emit('state', players);
    socket.emit('worldEdits', Array.from(worldEdits.values()));
    socket.emit('mechanicalSnapshot', room.mechanicalRuntime.snapshot(Date.now()));
    socket.emit('roomPermissions', {
      role: ['member', 'admin', 'co-owner', 'owner'][roomRank(roomRegistry[room.id], account.id)],
      creative: roomCreative(room.id, account)
    });
  }

  let lastSkinUploadAt = 0;
  let skinRequestsAt = 0;
  let skinRequests = 0;
  socket.on('setPlayerSkin', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || !payload || !playerSkins.custom(payload.id) || !playerSkins.validPixels(payload.pixels)) {
      return reply({error: 'Invalid skin data.'});
    }
    if (Date.now() - lastSkinUploadAt < 1000) return reply({error: 'Please wait before changing skins.'});
    lastSkinUploadAt = Date.now();
    const pixels = Buffer.from(payload.pixels, 'base64');
    if (pixels.length !== 64 * 64 * 4 || pixels.toString('base64') !== payload.pixels ||
        `custom-${crypto.createHash('sha256').update(pixels).digest('hex')}` !== payload.id) {
      return reply({error: 'Invalid skin data.'});
    }
    socket.data.customSkin = {id: payload.id, pixels: payload.pixels};
    reply({ok: true});
  });
  socket.on('getPlayerSkin', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || !payload || typeof payload.player !== 'string' || payload.player.length > 80 ||
        !playerSkins.custom(payload.id)) return reply({error: 'Invalid skin request.'});
    if (Date.now() - skinRequestsAt >= 5000) {
      skinRequestsAt = Date.now();
      skinRequests = 0;
    }
    if (++skinRequests > 50) return reply({error: 'Too many skin requests.'});
    const target = io.sockets.sockets.get(payload.player);
    if (!target || target.data.room !== room || !players[payload.player] ||
        target.data.customSkin?.id !== payload.id) return reply({error: 'Player skin is unavailable.'});
    reply({ok: true, pixels: target.data.customSkin.pixels});
  });

  socket.on('move', pos => {
    if (!room) return;
    if (!pos || typeof pos !== 'object' ||
        !['x', 'y', 'z'].every(axis => Number.isFinite(pos[axis]))) return;
    const savedEquipment = room.playerProfiles[account.id]?.equipment;
    players[socket.id] = {...pos, username: account.username, accountId: account.id,
      skin: playerSkins.valid(pos.skin) && (!playerSkins.custom(pos.skin) ||
        socket.data.customSkin?.id === pos.skin) ? pos.skin : 'classic',
      outfit: superOutfits.valid(pos.outfit)
        ? {model: pos.outfit.model, accessory: pos.outfit.accessory} : superOutfits.defaults(),
      equipment: equipment.validEquipment(savedEquipment) ? savedEquipment : [null, null, null, null]};
  });

  socket.on('tameDog', (id, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || typeof id !== 'string' || id.length > 64 || !players[socket.id]) {
      return reply({error: 'Your position or dog is not available.'});
    }
    return reply(room.villageEntities.tame(id, players[socket.id]));
  });

  socket.on('teleportPoints', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || !payload || !['list', 'save', 'delete', 'use'].includes(payload.action)) {
      return reply({error: 'Invalid teleport point action.'});
    }
    const points = room.teleportPoints[account.id] || [];
    if (payload.action === 'list') return reply({ok: true, points});
    if (payload.action === 'use') {
      const point = points.find(item => item.id === payload.id);
      return point ? reply({ok: true, position: point.position}) : reply({error: 'Teleport point not found.'});
    }
    let updated;
    if (payload.action === 'save') {
      const name = typeof payload.name === 'string' ? payload.name.trim() : '';
      const position = players[socket.id];
      if (!name || name.length > 24 || /[\u0000-\u001f\u007f]/.test(name)) {
        return reply({error: 'Point names must be 1-24 characters on one line.'});
      }
      if (points.length >= 5) return reply({error: 'You can save at most five points in this room.'});
      if (points.some(point => point.name.toLowerCase() === name.toLowerCase())) return reply({error: 'That point name is already in use.'});
      if (!validTeleportPosition(position)) return reply({error: 'Your current position is not available.'});
      const savedPosition = {x: position.x, y: position.y + (position.crouching ? 0.3 : 0), z: position.z};
      if (!validTeleportPosition(savedPosition)) return reply({error: 'Your current position cannot be saved.'});
      updated = [...points, {id: crypto.randomUUID(), name, position: savedPosition}];
    } else {
      updated = points.filter(point => point.id !== payload.id);
      if (updated.length === points.length) return reply({error: 'Teleport point not found.'});
    }
    const next = {...room.teleportPoints, [account.id]: updated};
    try {
      saveJson(room.teleportSavePath, {version: 1, players: next});
    } catch (error) {
      console.error('Failed to save teleport points:', error);
      return reply({error: 'Could not save teleport points.'});
    }
    room.teleportPoints = next;
    reply({ok: true, points: updated});
  });

  let lastTeleportRequestAt = 0;
  socket.on('teleportRequest', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || !payload || typeof payload.id !== 'string' || !['to-player', 'bring'].includes(payload.direction)) {
      return reply({error: 'Invalid teleport request.'});
    }
    if (Date.now() - lastTeleportRequestAt < 2000) return reply({error: 'Please wait before sending another teleport request.'});
    const target = Array.from(io.sockets.sockets.values()).find(other =>
      other.data.room === room && other.data.account.id === payload.id && other.data.account.id !== account.id &&
      validTeleportPosition(players[other.id]));
    if (!target || blockedBetween(account.id, target.data.account.id) || !validTeleportPosition(players[socket.id])) {
      return reply({error: 'That player is unavailable in this room.'});
    }
    if ([...teleportRequests.values()].filter(request => request.from === socket.id || request.to === socket.id).length >= 5 ||
        [...teleportRequests.values()].filter(request => request.from === target.id || request.to === target.id).length >= 5) {
      return reply({error: 'Too many pending teleport requests.'});
    }
    lastTeleportRequestAt = Date.now();
    const id = crypto.randomUUID();
    const timer = setTimeout(() => {
      if (!teleportRequests.delete(id)) return;
      socket.emit('teleportNotice', {message: 'Teleport request expired.'});
      target.emit('teleportClosed', {id, message: 'Teleport request expired.'});
    }, 60000);
    timer.unref();
    teleportRequests.set(id, {from: socket.id, to: target.id, direction: payload.direction, timer});
    target.emit('teleportIncoming', {id, username: account.username, direction: payload.direction});
    reply({ok: true});
  });

  socket.on('teleportRespond', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    const request = payload && teleportRequests.get(payload.id);
    if (!request || request.to !== socket.id || typeof payload.accept !== 'boolean') {
      return reply({error: 'Teleport request is no longer available.'});
    }
    clearTimeout(request.timer);
    teleportRequests.delete(payload.id);
    const from = io.sockets.sockets.get(request.from);
    if (!from || !room || from.data.room !== room || blockedBetween(account.id, from.data.account.id)) {
      from?.emit('teleportNotice', {message: 'Teleport request is no longer available.'});
      return reply({error: 'That player is no longer available.'});
    }
    if (!payload.accept) {
      from.emit('teleportNotice', {message: `${account.username} declined your teleport request.`});
      return reply({ok: true});
    }
    const traveler = request.direction === 'to-player' ? from : socket;
    const destination = request.direction === 'to-player' ? socket : from;
    const position = players[destination.id];
    if (!validTeleportPosition(position)) {
      from.emit('teleportNotice', {message: 'Teleport destination is no longer available.'});
      return reply({error: 'The destination is no longer available.'});
    }
    const destinationPosition = {
      x: position.x, y: position.y + (position.crouching ? 0.3 : 0), z: position.z
    };
    if (!validTeleportPosition(destinationPosition)) {
      from.emit('teleportNotice', {message: 'Teleport destination is no longer available.'});
      return reply({error: 'The destination is no longer available.'});
    }
    traveler.timeout(15000).emit('teleportExecute', {position: destinationPosition, nearPlayer: true}, (error, result) => {
      const message = error ? 'Teleport confirmation timed out.' : result?.ok ? 'Teleport completed.' : result?.error || 'Teleport failed.';
      from.emit('teleportNotice', {message});
      socket.emit('teleportNotice', {message});
    });
    reply({ok: true});
  });

  let lastAttackAt = 0;
  socket.on('attackPlayer', (targetId, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || typeof targetId !== 'string' || targetId === socket.id) return reply({error: 'Invalid target.'});
    const target = io.sockets.sockets.get(targetId);
    const sourcePosition = players[socket.id];
    const targetPosition = players[targetId];
    if (!target || target.data.room !== room || target.data.account.id === account.id || !sourcePosition || !targetPosition) {
      return reply({error: 'Target is unavailable.'});
    }
    if (Math.hypot(sourcePosition.x - targetPosition.x, sourcePosition.y - targetPosition.y, sourcePosition.z - targetPosition.z) > 5) {
      return reply({error: 'Target is out of reach.'});
    }
    const now = Date.now();
    if (now - lastAttackAt < 600) return reply({error: 'Attack is cooling down.'});
    const health = room.combat.get(target.data.account.id);
    if (!health || health.protectedUntil > now) return reply({error: 'Target is protected after respawning.'});
    if (roomCreative(room.id, target.data.account)) return reply({error: 'Target is in creative mode.'});
    lastAttackAt = now;
    const attackerProfile = room.playerProfiles[account.id];
    const weapon = attackerProfile?.hotbarItems?.[attackerProfile.selectedHotbarIndex]?.type;
    const targetProfile = room.playerProfiles[target.data.account.id];
    health.health = Math.max(0, Math.round((health.health - equipment.damage(weapon, targetProfile?.equipment)) * 100) / 100);
    const dead = health.health <= 0;
    if (dead) {
      health.health = 20;
      health.protectedUntil = now + 2000;
    }
    for (const recipient of io.sockets.sockets.values()) {
      if (recipient.data.room === room && recipient.data.account.id === target.data.account.id) {
        recipient.emit('combatHealth', {health: health.health, dead, attacker: account.username});
      }
    }
    reply({ok: true});
  });

  let lastChatAt = 0;
  socket.on('chatMessage', (text, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (typeof text !== 'string' || !text.trim() || text.length > 200 || /[\u0000-\u001f\u007f]/.test(text)) {
      return reply({error: 'Message must contain 1-200 characters on one line.'});
    }
    if (Date.now() - lastChatAt < 500) return reply({error: 'Please wait before sending another message.'});
    lastChatAt = Date.now();
    for (const recipient of io.sockets.sockets.values()) {
      if (!blockedBetween(account.id, recipient.data.account.id)) {
        recipient.emit('chatMessage', {username: account.username, text: text.trim()});
      }
    }
    reply({ok: true});
  });

  socket.on('friendsList', acknowledge => {
    if (typeof acknowledge !== 'function') return;
    const findAccount = id => Object.values(accounts).find(item => item.id === id);
    const online = new Set(Array.from(io.sockets.sockets.values(), other => other.data.account.id));
    try {
      const describe = (id, includeUnread = false) => {
        const target = findAccount(id);
        const blocked = blockedBetween(account.id, id);
        return target ? {id, username: target.username, online: online.has(id) && !blocked,
          unread: includeUnread && !blocked && hasUnread(account.id, id)} : null;
      };
      const roomPlayers = new Map();
      if (room) {
        for (const other of io.sockets.sockets.values()) {
          const target = other.data.account;
          if (other.data.room !== room || target.id === account.id || blockedBetween(account.id, target.id)) continue;
          const related = friends.friendships.some(pair => pair.includes(account.id) && pair.includes(target.id)) ||
            friends.requests.some(pair => pair.includes(account.id) && pair.includes(target.id));
          roomPlayers.set(target.id, {id: target.id, username: target.username, canRequest: !related});
        }
      }
      acknowledge({
        code: account.id,
        self: room ? {id: account.id, username: account.username} : null,
        roomPlayers: room ? Array.from(roomPlayers.values()) : null,
        friends: friends.friendships.filter(pair => pair.includes(account.id))
          .map(pair => describe(pair[0] === account.id ? pair[1] : pair[0], true)).filter(Boolean),
        incoming: friends.requests.filter(pair => pair[1] === account.id).map(pair => describe(pair[0])).filter(Boolean),
        outgoing: friends.requests.filter(pair => pair[0] === account.id).map(pair => describe(pair[1])).filter(Boolean),
        blocked: friends.blocks.filter(pair => pair[0] === account.id).map(pair => describe(pair[1])).filter(Boolean)
      });
    } catch (error) {
      console.error('Failed to load friend status:', error);
      acknowledge({error: 'Could not load friend status.'});
    }
  });

  socket.on('friendAction', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!payload || !['request', 'accept', 'reject', 'remove', 'block', 'unblock'].includes(payload.action)) {
      return reply({error: 'Invalid friend action.'});
    }
    let target;
    if (payload.action === 'request') {
      const username = typeof payload.username === 'string' ? payload.username.trim().toLowerCase() : '';
      const matches = Object.values(accounts).filter(item => item.id.toLowerCase() === username || item.username.toLowerCase() === username);
      if (matches.length !== 1) return reply({error: 'Username or friend code not found or ambiguous.'});
      target = matches[0];
    } else {
      target = Object.values(accounts).find(item => item.id === payload.id);
    }
    if (!target || target.id === account.id) return reply({error: 'Invalid friend account.'});
    const pair = [account.id, target.id];
    const isPair = entry => entry.includes(pair[0]) && entry.includes(pair[1]);
    const next = {friendships: friends.friendships.map(entry => [...entry]), requests: friends.requests.map(entry => [...entry]),
      blocks: friends.blocks.map(entry => [...entry])};
    const existing = next.friendships.some(isPair);
    const incoming = next.requests.some(entry => entry[0] === target.id && entry[1] === account.id);
    const outgoing = next.requests.some(entry => entry[0] === account.id && entry[1] === target.id);
    if (blockedBetween(account.id, target.id) && !['block', 'unblock', 'remove'].includes(payload.action)) {
      return reply({error: 'This player is unavailable.'});
    }
    if (payload.action === 'request') {
      if (existing || incoming || outgoing) return reply({error: 'A friendship or request already exists.'});
      next.requests.push(pair);
    } else if (payload.action === 'accept' || payload.action === 'reject') {
      if (!incoming) return reply({error: 'No incoming request from this player.'});
      next.requests = next.requests.filter(entry => !(entry[0] === target.id && entry[1] === account.id));
      if (payload.action === 'accept') next.friendships.push(pair);
    } else if (payload.action === 'remove') {
      if (!existing) return reply({error: 'This player is not your friend.'});
      next.friendships = next.friendships.filter(entry => !isPair(entry));
    } else if (payload.action === 'block') {
      if (next.blocks.some(entry => entry[0] === account.id && entry[1] === target.id)) {
        return reply({error: 'This player is already blocked.'});
      }
      next.blocks.push(pair);
      next.requests = next.requests.filter(entry => !isPair(entry));
    } else {
      if (!next.blocks.some(entry => entry[0] === account.id && entry[1] === target.id)) {
        return reply({error: 'This player is not blocked.'});
      }
      next.blocks = next.blocks.filter(entry => !(entry[0] === account.id && entry[1] === target.id));
    }
    if (payload.action === 'remove' || payload.action === 'block') {
      const updatedRooms = {...roomRegistry};
      let changed = false;
      for (const [id, entry] of Object.entries(roomRegistry)) {
        if (!entry.owner) continue;
        const invited = entry.invited.filter(invitee => validRoomInvitation(entry, invitee, next));
        if (invited.length === entry.invited.length) continue;
        const invitedBy = Object.fromEntries(Object.entries(entry.invitedBy || {}).filter(([invitee]) => invited.includes(invitee)));
        updatedRooms[id] = {...entry, invited, invitedBy};
        changed = true;
      }
      if (changed) {
        try {
          saveJson(roomRegistryPath, updatedRooms);
          roomRegistry = updatedRooms;
        } catch (error) {
          console.error('Failed to revoke room invitations:', error);
          return reply({error: 'Could not revoke room invitations.'});
        }
      }
    }
    try {
      saveJson(friendsPath, next);
    } catch (error) {
      console.error('Failed to save friends:', error);
      return reply({error: 'Could not save friend changes.'});
    }
    friends.friendships = next.friendships;
    friends.requests = next.requests;
    friends.blocks = next.blocks;
    if (payload.action === 'remove' || payload.action === 'block') {
      for (const other of io.sockets.sockets.values()) {
        const entry = roomRegistry[other.data.room?.id];
        if (!entry?.private || !pair.includes(other.data.account.id) ||
            roomAccessAllowed(other.data.room.id, other.data.account, other.handshake.auth?.token)) continue;
        roomGrandfathered.get(other.data.room.id)?.delete(other.data.account.id);
        other.emit('roomAccessRevoked', {message: 'Room access ended because the friendship was removed or blocked.'});
        other.disconnect(true);
      }
    }
    io.emit('friendsChanged');
    if (payload.action === 'request') emitToAccount(target.id, 'friendRequest', {id: account.id, username: account.username});
    reply({ok: true});
  });

  socket.on('playerSearch', (query, acknowledge) => {
    if (typeof acknowledge !== 'function') return;
    const term = typeof query === 'string' ? query.trim().toLowerCase() : '';
    if (term.length < 2 || term.length > 36) return acknowledge({error: 'Search needs 2-36 characters.'});
    const results = Object.values(accounts).filter(target => target.id !== account.id &&
      !blockedBetween(account.id, target.id) &&
      (target.username.toLowerCase().includes(term) || target.id.toLowerCase() === term))
      .slice(0, 20).map(target => ({id: target.id, username: target.username}));
    acknowledge({results});
  });

  socket.on('privateHistory', (payload, acknowledge) => {
    if (typeof acknowledge !== 'function') return;
    const target = Object.values(accounts).find(item => item.id === payload?.id);
    if (!target || !areFriends(account.id, target.id)) return acknowledge({error: 'Only friends can view private messages.'});
    const before = payload.before;
    if (before !== undefined && (!Number.isSafeInteger(before) || before < 0)) return acknowledge({error: 'Invalid history cursor.'});
    try {
      const file = conversationPath(account.id, target.id);
      const raw = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (raw && !raw.endsWith('\n')) throw new Error('Incomplete private message journal.');
      const lines = raw ? raw.slice(0, -1).split('\n') : [];
      const end = before === undefined ? lines.length : Math.min(before, lines.length);
      const start = Math.max(0, end - 50);
      const messages = lines.slice(start, end).map(line => JSON.parse(line));
      if (!messages.every(message => message && [account.id, target.id].includes(message.from) &&
          [account.id, target.id].includes(message.to) && message.from !== message.to &&
          typeof message.text === 'string' && Number.isFinite(message.at))) throw new Error('Invalid private message journal.');
      if (before === undefined) markPrivateRead(account.id, target.id, Buffer.byteLength(raw));
      acknowledge({messages, before: start > 0 ? start : null});
    } catch (error) {
      console.error('Failed to read private messages:', error);
      acknowledge({error: 'Could not read private messages.'});
    }
  });

  let lastPrivateAt = 0;
  socket.on('privateRead', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    const target = Object.values(accounts).find(item => item.id === payload?.id);
    if (!target || !areFriends(account.id, target.id)) return reply({error: 'Only friends can read private messages.'});
    try {
      if (!Number.isSafeInteger(payload.through) || payload.through < 0 ||
          payload.through > privateSize(account.id, target.id)) return reply({error: 'Invalid read position.'});
      markPrivateRead(account.id, target.id, payload.through);
      reply({ok: true});
      emitToAccount(account.id, 'friendsChanged');
    } catch (error) {
      console.error('Failed to save private read state:', error);
      reply({error: 'Could not save private message read status.'});
    }
  });
  socket.on('privateMessage', (payload, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    const target = Object.values(accounts).find(item => item.id === payload?.id);
    if (!target || !areFriends(account.id, target.id) || blockedBetween(account.id, target.id)) {
      return reply({error: 'This friend is unavailable.'});
    }
    const text = payload.text;
    if (typeof text !== 'string' || !text.trim() || text.length > 500 || /[\u0000-\u001f\u007f]/.test(text)) {
      return reply({error: 'Message must contain 1-500 characters on one line.'});
    }
    if (Date.now() - lastPrivateAt < 500) return reply({error: 'Please wait before sending another message.'});
    const message = {id: crypto.randomUUID(), from: account.id, to: target.id, text: text.trim(), at: Date.now()};
    let sizeBefore = 0;
    const line = `${JSON.stringify(message)}\n`;
    try {
      const file = conversationPath(account.id, target.id);
      fs.mkdirSync(privateMessagesDirectory, {recursive: true});
      if (fs.existsSync(file)) {
        const fd = fs.openSync(file, 'r');
        try {
          sizeBefore = fs.fstatSync(fd).size;
          if (sizeBefore) {
            const last = Buffer.alloc(1);
            fs.readSync(fd, last, 0, 1, sizeBefore - 1);
            if (last[0] !== 10) throw new Error('Incomplete private message journal.');
          }
        } finally {
          fs.closeSync(fd);
        }
      }
      fs.appendFileSync(file, line);
    } catch (error) {
      console.error('Failed to save private message:', error);
      return reply({error: 'Could not save your private message.'});
    }
    let warning = '';
    try {
      if ((privateReads[`${account.id}:${target.id}`] || 0) >= sizeBefore) {
        markPrivateRead(account.id, target.id, sizeBefore + Buffer.byteLength(line));
      }
    } catch (error) {
      console.error('Failed to save private read state:', error);
      warning = 'Message saved, but read status could not be saved.';
    }
    lastPrivateAt = Date.now();
    const delivered = {...message, end: sizeBefore + Buffer.byteLength(line)};
    emitToAccount(account.id, 'privateMessage', delivered);
    emitToAccount(target.id, 'privateMessage', delivered);
    io.emit('friendsChanged');
    reply(warning ? {ok: true, warning} : {ok: true});
  });

  let lastInviteAt = 0;
  socket.on('friendInvite', (targetId, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room) return reply({error: 'Enter a room before inviting a friend.'});
    const entry = roomRegistry[room.id];
    if (entry?.private && roomRank(entry, account.id) < 1) return reply({error: 'Only room staff can invite players to this private room.'});
    const target = Object.values(accounts).find(item => item.id === targetId);
    if (!target || !areFriends(account.id, target.id) || blockedBetween(account.id, target.id) ||
        !Array.from(io.sockets.sockets.values()).some(other => other.data.account.id === target.id)) {
      return reply({error: 'This friend is unavailable or offline.'});
    }
    if (Date.now() - lastInviteAt < 2000) return reply({error: 'Please wait before inviting again.'});
    const id = crypto.randomUUID();
    roomInvites.set(id, {from: account.id, to: target.id, room: room.id, expires: Date.now() + 120000});
    setTimeout(() => roomInvites.delete(id), 120000).unref();
    lastInviteAt = Date.now();
    emitToAccount(target.id, 'friendInvite', {id, username: account.username, room: room.id});
    reply({ok: true});
  });

  socket.on('acceptInvite', (id, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    const invite = roomInvites.get(id);
    const entry = invite?.room === 'legacy' ? {active: true} :
      invite && Object.hasOwn(roomRegistry, invite.room) ? roomRegistry[invite.room] : null;
    if (!invite || invite.to !== account.id || invite.expires < Date.now() || !entry?.active ||
        !areFriends(invite.from, invite.to) || blockedBetween(invite.from, invite.to)) {
      return reply({error: 'This invitation is no longer available.'});
    }
    if (entry.private) {
      if (roomRank(entry, invite.from) < 1 || blockedBetween(entry.owner, account.id)) return reply({error: 'This invitation is no longer available.'});
      if (!validRoomInvitation(entry, account.id)) {
        if (entry.invited.length >= 500) return reply({error: 'This room has reached its invitation limit.'});
        const updated = {...entry, invited: [...new Set([...entry.invited, account.id])],
          invitedBy: {...entry.invitedBy, [account.id]: invite.from}};
        try {
          saveJson(roomRegistryPath, {...roomRegistry, [invite.room]: updated});
          roomRegistry = {...roomRegistry, [invite.room]: updated};
        } catch (error) {
          console.error('Failed to save room invitation:', error);
          return reply({error: 'Could not save your room invitation.'});
        }
      }
    } else if (entry.passwordHash && !roomAccessAllowed(invite.room, account, socket.handshake.auth?.token)) {
      return reply({error: 'This room requires its password. Join it from the main menu.'});
    }
    roomInvites.delete(id);
    reply({room: invite.room});
  });

  socket.on('turnCrank', (position, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room || !position || !['x', 'y', 'z'].every(axis => Number.isInteger(position[axis]))) {
      return reply({error: 'Invalid crank position.'});
    }
    const player = players[socket.id];
    if (!player || Math.hypot(player.x - position.x - 0.5, player.y - position.y - 0.5,
      player.z - position.z - 0.5) > 6) return reply({error: 'Move closer to the crank.'});
    if (!canEditClaim(room, account.id, position.x, position.z)) {
      return reply({error: 'This chunk is protected by a tribe.'});
    }
    const result = room.mechanicalRuntime.begin(worldEdits, mechanics.key(position.x, position.y, position.z), Date.now());
    if (result.error) return reply(result);
    io.to(room.id).emit('mechanicalTurn', result);
    reply({ok: true});
  });

  socket.on('blockEdit', (edit, acknowledge) => {
    const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
    if (!room) {
      return reply({error: 'Enter a room before editing the world.'});
    }
    if (!edit || !Number.isInteger(edit.x) || !Number.isInteger(edit.y) || !Number.isInteger(edit.z) ||
        edit.y === -32 || typeof edit.removed !== 'boolean' ||
        (edit.placedType !== null && !blockTypes.has(edit.placedType)) ||
        (edit.harvestedType !== undefined &&
          (!cookingContent.isPlantBlock(edit.harvestedType) || edit.placedType !== null)) ||
        (mechanics.types.has(edit.placedType) ? !mechanics.axes.has(edit.axis) : edit.axis !== undefined) ||
        (edit.placedType === 'turn_crank' ? edit.facing !== 1 && edit.facing !== -1 : edit.facing !== undefined)) {
      return reply({error: 'Invalid world edit.'});
    }
    const key = `${edit.x},${edit.y},${edit.z}`;
    if (!canEditClaim(room, account.id, edit.x, edit.z)) {
      if (typeof acknowledge === 'function') acknowledge({error: 'This chunk is protected by a tribe.'});
      return;
    }
    const previousEdit = worldEdits.get(key);
    if (edit.expected && (edit.expected.removed !== (previousEdit?.removed || false) ||
        edit.expected.placedType !== (previousEdit?.placedType || null) ||
        edit.expected.axis !== previousEdit?.axis || edit.expected.facing !== previousEdit?.facing)) {
      return reply({error: 'This block changed. Try again.'});
    }
    if ((mechanics.types.has(previousEdit?.placedType) || mechanics.types.has(edit.placedType)) &&
        room.mechanicalRuntime.locked(edit.x, edit.y, edit.z, Date.now())) {
      return reply({error: 'Wait until the nearby machinery stops turning.'});
    }
    const claimKey = `${Math.floor(edit.x / chunkSize)},${Math.floor(edit.z / chunkSize)}`;
    let protectorTribe;
    if (edit.placedType === 'protector') {
      const tribe = room.tribes.find(entry => entry.owner === account.id);
      if (!tribe || room.claims.has(claimKey)) {
        if (typeof acknowledge === 'function') acknowledge({error: 'Only a tribe leader can place one protector in an unclaimed chunk.'});
        return;
      }
      protectorTribe = tribe.id;
    }
    if (worldEdits.get(key)?.placedType === 'furnace' && edit.placedType !== 'furnace') {
      const furnace = furnaces[key];
      if (furnace && (furnace.input || furnace.fuel || furnace.output || furnace.endAt)) {
        if (typeof acknowledge === 'function') acknowledge({ error: 'Empty the furnace before breaking it.' });
        return;
      }
    }

    const worldEdit = {
      x: edit.x,
      y: edit.y,
      z: edit.z,
      removed: edit.removed,
      placedType: edit.placedType,
      ...(mechanics.types.has(edit.placedType) ? {axis: edit.axis} : {}),
      ...(edit.placedType === 'turn_crank' ? {facing: edit.facing} : {}),
      ...(protectorTribe ? {protectorTribe} : {})
    };
    worldEdits.set(key, worldEdit);
    try {
      saveWorldEdits(room);
    } catch (error) {
      if (previousEdit) worldEdits.set(key, previousEdit);
      else worldEdits.delete(key);
      socket.data.worldEditError = 'A world change could not be saved. Reload before switching rooms.';
      console.error(`Failed to save world edits to ${worldSavePath}:`, error);
      if (typeof acknowledge === 'function') acknowledge({ error: 'Could not save the world edit.' });
      return;
    }
    if (previousEdit?.placedType === 'furnace' && edit.placedType !== 'furnace') delete furnaces[key];
    if (mechanics.types.has(previousEdit?.placedType)) room.mechanicalRuntime.remove(key);
    if (previousEdit?.placedType === 'protector') room.claims.delete(claimKey);
    if (protectorTribe) room.claims.set(claimKey, worldEdit);
    socket.broadcast.to(room.id).emit('blockEdit', worldEdit);
    const result = edit.expected ? {ok: true, edit: worldEdit} : {ok: true};
    const drop = edit.harvestedType
      ? cookingContent.harvestDrop(edit.harvestedType, Math.random()) : null;
    if (drop) result.drop = drop;
    reply(result);
  });

  socket.on('disconnect', () => {
    console.log('player disconnected', socket.id);
    for (const [id, request] of teleportRequests) {
      if (request.from !== socket.id && request.to !== socket.id) continue;
      clearTimeout(request.timer);
      teleportRequests.delete(id);
      const other = io.sockets.sockets.get(request.from === socket.id ? request.to : request.from);
      other?.emit('teleportClosed', {id, message: 'Teleport request cancelled because a player disconnected.'});
    }
    if (room) {
      delete players[socket.id];
      socket.broadcast.to(room.id).emit('playerDisconnected', socket.id);
      if (!Array.from(io.sockets.sockets.values()).some(other => other.id !== socket.id &&
          other.data.room === room && other.data.account.id === account.id)) roomGrandfathered.get(room.id)?.delete(account.id);
    }
    if (!otherConnections().length) {
      pendingDepartures.set(account.id, setTimeout(() => {
        pendingDepartures.delete(account.id);
        emitSocialNotice(account, false);
        notifyFriends(account, false);
      }, 5000));
    }
    io.emit('friendsChanged');
  });

  socket.on('roomSwitchBarrier', acknowledge => {
    if (typeof acknowledge === 'function') {
      acknowledge(!room ? {error: 'Not in a room.'} :
        socket.data.worldEditError ? { error: socket.data.worldEditError } : { ok: true });
    }
  });
});

setInterval(() => {
  for (const room of rooms.values()) io.to(room.id).emit('state', room.players);
}, 100);

setInterval(() => {
  for (const room of rooms.values()) {
    if (!Object.keys(room.players).length) continue;
    room.villageEntities.update(room.players);
    for (const [id, player] of Object.entries(room.players)) {
      io.to(id).emit('villageEntities', room.villageEntities.snapshot(player));
    }
  }
}, 500);

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Server listening on http://127.0.0.1:${port}`));
