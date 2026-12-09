const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('three');
const PixameSkins = require('../player-skins.js');
const PixameSuperOutfits = require('../super-outfits.js');
const PixameCookingContent = require('../cooking-content.js');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
const aimStart = source.indexOf('        function findAimedBlock()');
const aimEnd = source.indexOf('        function minedItemType(', aimStart);
const localAimStart = source.indexOf('        function updateLocalAvatarAim(target)');
const localAimEnd = source.indexOf('        const viewDirection', localAimStart);
const start = source.indexOf('        function updateThirdPersonFollow(dt)');
const end = source.indexOf("        window.addEventListener('keydown'", start);
assert.ok(aimStart !== -1 && aimEnd !== -1 && localAimStart !== -1 &&
  localAimEnd !== -1 && start !== -1 && end !== -1);

test('village characters animate their legs while moving and dogs wag their tails', () => {
  const createStart = source.indexOf('        const villageEntityMaterials =');
  const createEnd = source.indexOf('        function clearVillageEntities()', createStart);
  const updateStart = source.indexOf('        function updateVillageEntities(dt)');
  const updateEnd = source.indexOf('        function interactVillageEntity()', updateStart);
  assert.ok(createStart !== -1 && createEnd !== -1 && updateStart !== -1 && updateEnd !== -1);
  const context = vm.createContext({THREE, scene: new THREE.Scene(), villageEntityMeshes: new Map()});
  vm.runInContext(source.slice(createStart, createEnd) + source.slice(updateStart, updateEnd), context);
  for (const kind of ['villager', 'dog']) {
    const entity = context.createVillageEntity(kind);
    context.villageEntityMeshes.set(kind, entity);
    entity.target.set(3, 0, 0);
    context.updateVillageEntities(0.1);
    assert.ok(entity.limbs.some(limb => Math.abs(limb.pivot.rotation.x) > 0.1));
    assert.ok(entity.limbs[0].pivot.rotation.x * entity.limbs[1].pivot.rotation.x < 0);
    if (kind === 'dog') assert.ok(Math.abs(entity.tail.rotation.y) > 0.01);
    entity.target.copy(entity.root.position);
    for (let i = 0; i < 10; i++) context.updateVillageEntities(0.1);
    assert.ok(entity.limbs.every(limb => Math.abs(limb.pivot.rotation.x) < 0.001));
    context.villageEntityMeshes.clear();
  }
});

test('new key defaults do not replace older saved custom bindings', () => {
  const start = source.indexOf("        const perspectiveModes =");
  const end = source.indexOf('        const gameSettings = loadGameSettings();', start);
  assert.ok(start !== -1 && end !== -1);
  function load(saved) {
    const context = vm.createContext({
      console, PixameSkins, localStorage: {getItem: () => saved === null ? null : JSON.stringify(saved)}
    });
    vm.runInContext(source.slice(start, end), context);
    return context.loadGameSettings();
  }
  const defaults = load(null).keybindings;
  assert.deepEqual(Array.from(defaults.inventory), ['Tab', 'KeyE']);
  assert.deepEqual(Array.from(defaults.togglePerspective), ['KeyP']);
  const older = load({keybindings: {moveForward: ['KeyP'], sprint: ['Tab']}}).keybindings;
  assert.deepEqual(Array.from(older.moveForward), ['KeyP']);
  assert.deepEqual(Array.from(older.sprint), ['Tab']);
  assert.deepEqual(Array.from(older.inventory), ['KeyE']);
  assert.deepEqual(Array.from(older.togglePerspective), ['KeyV']);
  const occupiedNine = load({keybindings: {moveForward: ['Digit9']}}).keybindings;
  assert.deepEqual(Array.from(occupiedNine.moveForward), ['Digit9']);
  assert.deepEqual(Array.from(occupiedNine.hotbar9), ['Numpad9']);
});

test('graphics options preserve defaults for older settings and restore saved choices', () => {
  const start = source.indexOf('        const perspectiveModes =');
  const end = source.indexOf('        const gameSettings = loadGameSettings();', start);
  assert.ok(start !== -1 && end !== -1);
  function load(saved) {
    const context = vm.createContext({console, PixameSkins, localStorage: {getItem: () => JSON.stringify(saved)}});
    vm.runInContext(source.slice(start, end), context);
    return context.loadGameSettings();
  }
  const older = load({});
  assert.equal(older.shadowsEnabled, true);
  assert.equal(older.pixelatedShadows, false);
  assert.equal(older.shadowPixelsPerBlock, 8);
  assert.equal(older.antialias, true);
  const saved = load({shadowsEnabled: false, pixelatedShadows: true, shadowPixelsPerBlock: 16, antialias: false});
  assert.equal(saved.shadowsEnabled, false);
  assert.equal(saved.pixelatedShadows, true);
  assert.equal(saved.shadowPixelsPerBlock, 16);
  assert.equal(saved.antialias, false);
  assert.equal(load({skin: 'frost'}).skin, 'frost');
  assert.equal(load({skin: 'unknown'}).skin, 'classic');
});

test('new ores require the correct pickaxe and drop the intended item', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf('        function performBlockAction(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({PixameCookingContent});
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.minedItemType('coal_ore', 'wooden_pickaxe'), 'coal');
  assert.equal(context.minedItemType('coal_ore', undefined), null);
  for (const type of ['gold_ore', 'diamond_ore']) {
    assert.equal(context.minedItemType(type, 'wooden_pickaxe'), null);
    assert.equal(context.minedItemType(type, 'stone_pickaxe'), type === 'gold_ore' ? type : 'diamond');
  }
  assert.equal(context.minedItemType('iron_ore', undefined), 'iron_ore');
});

test('protector crafting requires eight stone around one diamond', () => {
  const start = source.indexOf('        const craftingGrid =');
  const end = source.indexOf('        let activePalettePage', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({PixameEquipment: {recipes: []},
    PixameMechanicalRecipes: require('../mods/mechanics/recipes.js'), treeSpecies: []});
  const recipe = vm.runInContext(`${source.slice(start, end)}\ncraftingRecipes.find(recipe => recipe.id === 'protector')`, context);
  assert.deepEqual(Array.from(recipe.pattern), ['stone', 'stone', 'stone', 'stone', 'diamond', 'stone', 'stone', 'stone', 'stone']);
  assert.deepEqual(JSON.parse(JSON.stringify(recipe.ingredients)), {stone: 8, diamond: 1});
  assert.equal(recipe.output.type, 'protector');
  assert.equal(recipe.output.count, 1);
});

test('mining a diamond vein respects tool and inventory capacity', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  assert.ok(start !== -1 && end !== -1);
  const drops = [], edits = [];
  const context = vm.createContext({
    hotbarItems: [{type: 'wooden_pickaxe'}], selectedHotbarIndex: 0,
    PixameCookingContent, plantBlockTypes: new Set(PixameCookingContent.plantBlockTypes),
    worldBottomY: -32, placedBlocks: new Map(), placedColumns: new Map(), removedBlocks: new Set(),
    blockKey: (x, y, z) => `${x},${y},${z}`, canStoreItem: () => context.hasSpace,
    hasSpace: true, storeItem: item => drops.push(item), updateHotbar() {}, showItemNotification() {},
    blockEditPending: false, blockEditUncertain: false, furnacePending: false, furnaceSaveUncertain: false,
    roomMessage: {}, window: {alert() {}},
    applyWorldEdit: edit => context.removedBlocks.add(`${edit.x},${edit.y},${edit.z}`),
    currentWorldEdit: (x, y, z) => ({x, y, z}),
    socket: {connected: true, timeout: () => ({emit: (event, edit, callback) => {
      edits.push(edit); callback(null, {ok: true, edit});
    }})}
  });
  vm.runInContext(source.slice(start, end), context);
  const ore = x => ({type: 'diamond_ore', x, y: -20, z: 0});
  context.performBlockAction(0, ore(0));
  assert.deepEqual(drops, []);
  assert.ok(context.removedBlocks.has('0,-20,0'));
  context.hotbarItems[0] = {type: 'stone_pickaxe'};
  context.hasSpace = false;
  context.performBlockAction(0, ore(1));
  assert.equal(context.removedBlocks.has('1,-20,0'), false);
  context.hasSpace = true;
  context.performBlockAction(0, ore(1));
  assert.deepEqual(drops, ['diamond']);
  assert.ok(context.removedBlocks.has('1,-20,0'));
  assert.equal(edits.length, 2);
});

test('grass drops wheat by server result and wild tomato plants return fruit', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  const drops = [];
  const context = vm.createContext({
    THREE, PixameCookingContent, plantBlockTypes: new Set(PixameCookingContent.plantBlockTypes),
    worldBottomY: -32, hotbarItems: [null], selectedHotbarIndex: 0, placedBlocks: new Map(), removedBlocks: new Set(),
    blockKey: (x, y, z) => `${x},${y},${z}`, canStoreItem: () => true,
    storeItem: type => drops.push(type), updateHotbar() {}, showItemNotification() {},
    blockEditPending: false, blockEditUncertain: false, furnacePending: false, furnaceSaveUncertain: false,
    roomMessage: {}, window: {alert() {}}, applyWorldEdit() {},
    currentWorldEdit: (x, y, z) => ({x, y, z}),
    socket: {connected: true, timeout: () => ({emit: (event, edit, callback) => {
      const drop = edit.harvestedType === 'fern' ? 'wheat' :
        edit.harvestedType === 'wild_tomato' ? 'tomato' : null;
      callback(null, {ok: true, edit, drop});
    }})}
  });
  vm.runInContext(source.slice(start, end), context);
  context.performBlockAction(0, {type: 'fern', x: 2, y: 1, z: 3});
  context.performBlockAction(0, {type: 'wild_tomato', x: 4, y: 1, z: 3});
  assert.deepEqual(drops, ['fern', 'wheat', 'tomato']);
});

function cameraContext(mode, pitch, yaw, obstructionDistance) {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(12, 8, -9);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
  const viewCamera = new THREE.PerspectiveCamera();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()));
  const context = vm.createContext({
    THREE, camera, viewCamera, playerAvatar: { root }, playerEyeHeight: 1.8,
    perspectiveModes: ['first', 'thirdBack', 'thirdFront'], perspectiveModeIndex: mode,
    thirdPersonYaw: yaw, previousPerspectiveMode: ['first', 'thirdBack', 'thirdFront'][mode],
    avatarFacingYaw: yaw, wasMovementFacing: false,
    shoulderOffset: 0.85, shoulderHeightOffset: 0.35,
    thirdPersonAimHeight: 1.5, thirdPersonFaceHeight: 1.75,
    gameSettings: { shoulderSide: 'right', thirdPersonDistance: 4.5 },
    avatarFactory: {
      setFacingYaw(avatar, yaw) { avatar.facingYaw = yaw; },
      setShadowOnly(avatar, value) { avatar.shadowOnly = value; }
    },
    heldItemModel: { visible: false, children: [{}] }, heldItemArm: { visible: false },
    playerInventoryOpen: false, workbenchOpen: false, furnaceOpen: false,
    blockPalette: { hidden: true }, document: { getElementById: () => ({ hidden: true }) },
    look: { pitch, yaw }, chunkSize: 32, terrainChunks: new Map([['0,-1', { group: {} }]]),
    viewDirection: new THREE.Vector3(), viewRight: new THREE.Vector3(), viewTarget: new THREE.Vector3(),
    viewRayDirection: new THREE.Vector3(),
    viewCollisionOrigin: new THREE.Vector3(), viewCollisionDirection: new THREE.Vector3(),
    viewDesiredPosition: new THREE.Vector3(),
    viewRaycaster: { set() {}, intersectObjects: () => obstructionDistance === undefined ? [] : [{ distance: obstructionDistance }] }
  });
  vm.runInContext(source.slice(start, end), context);
  return context;
}

test('third-person cameras remain aimed at the player at all vertical angles', () => {
  for (const mode of [1, 2]) for (const pitch of [-1.4, -0.7, 0, 0.7, 1.4]) {
    for (const obstructionDistance of [undefined, 2]) {
      const context = cameraContext(mode, pitch, 0.8, obstructionDistance);
      const view = context.updatePerspectiveCamera();
      const direction = view.getWorldDirection(new THREE.Vector3());
      const towardPlayer = context.viewTarget.clone().sub(view.position).normalize();
      assert.ok(direction.dot(towardPlayer) > 0.999999, `mode=${mode} pitch=${pitch} obstruction=${obstructionDistance}`);
      const expectedY = Math.sin(pitch) * (mode === 1 ? -1 : 1);
      assert.ok(Math.abs(context.viewRayDirection.y - expectedY) < 1e-10);
    }
  }
});

test('first-person view selects shadow-only avatar rendering', () => {
  const context = cameraContext(0, 0.7, 0.8);
  assert.equal(context.updatePerspectiveCamera(), context.camera);
  assert.equal(context.playerAvatar.root.visible, true);
  assert.equal(context.playerAvatar.shadowOnly, true);
  assert.equal(context.heldItemModel.visible, true);
  assert.equal(context.heldItemArm.visible, true);

  const thirdPerson = cameraContext(1, 0, 0);
  thirdPerson.updatePerspectiveCamera();
  assert.equal(thirdPerson.playerAvatar.shadowOnly, false);
  assert.equal(thirdPerson.heldItemArm.visible, false);
});

test('Safari gesture suppression is limited to active gameplay surfaces', () => {
  const start = source.indexOf('        function suppressGameplayZoom(event)');
  const end = source.indexOf("        document.addEventListener('gesturestart'", start);
  assert.ok(start !== -1 && end !== -1);
  const canvas = {}, button = {}, hotbar = {}, input = {};
  const context = vm.createContext({
    active: true, canUseMobileControls: () => context.active,
    renderer: {domElement: canvas}, mobileControls: {contains: target => target === button},
    document: {getElementById: () => ({contains: target => target === hotbar})}
  });
  vm.runInContext(source.slice(start, end), context);
  for (const target of [canvas, button, hotbar, input]) {
    let prevented = false;
    context.suppressGameplayZoom({target, preventDefault() { prevented = true; }});
    assert.equal(prevented, target !== input);
  }
  context.active = false;
  let prevented = false;
  context.suppressGameplayZoom({target: canvas, preventDefault() { prevented = true; }});
  assert.equal(prevented, false);
});

test('Enter and T focus chat without switching from another open social panel', () => {
  const start = source.indexOf("        window.addEventListener('keydown', e => {");
  const end = source.indexOf("        window.addEventListener('keyup'", start);
  assert.ok(start !== -1 && end !== -1);
  const body = {}, input = {};
  let handler, opened = false, calls = 0;
  const context = vm.createContext({
    window: {addEventListener: (name, callback) => { handler = callback; }},
    document: {body, getElementById: () => ({hidden: true})},
    renderer: {domElement: {}}, roomSwitching: false,
    social: {isOpen: () => opened, openChat: () => { opened = true; calls++; }},
    isTextInputTarget: target => target === input,
    settingsScreen: {hidden: true}, playerInventoryOpen: false, workbenchOpen: false,
    furnaceOpen: false, blockPalette: {hidden: true}
  });
  vm.runInContext(source.slice(start, end), context);
  const press = (target, code = 'Enter') => {
    let prevented = false;
    handler({code, key: code === 'Enter' ? 'Enter' : 't', target, preventDefault() { prevented = true; }});
    return prevented;
  };
  assert.equal(press(body), true);
  assert.equal(calls, 1);
  assert.equal(press(input), false);
  assert.equal(calls, 1);
  assert.equal(press(body), false);
  assert.equal(calls, 1);
  opened = false;
  assert.equal(press(body, 'KeyT'), true);
  assert.equal(calls, 2);
});

test('settings categories switch independently and cancel pending key capture', () => {
  const start = source.indexOf("        const settingsTabs = settingsScreen.querySelectorAll('[data-settings-tab]')");
  const end = source.indexOf("        coordinatesSelect.addEventListener('change'", start);
  assert.ok(start !== -1 && end !== -1);
  const names = ['controls', 'graphics', 'camera', 'room', 'mods'];
  const tabs = names.map(name => ({
    dataset: {settingsTab: name},
    addEventListener(event, callback) { this.click = callback; },
    setAttribute(attribute, value) { this[attribute] = value; }
  }));
  const pages = names.map(name => ({dataset: {settingsPage: name}, hidden: name !== 'controls'}));
  let renders = 0;
  let refreshes = 0;
  const roomSettings = {hidden: false, open: false};
  const browseButton = {addEventListener() {}};
  const context = vm.createContext({
    settingsScreen: {querySelectorAll: selector => selector === '[data-settings-tab]' ? tabs : pages},
    pendingKeybinding: 'moveForward', settingsMessage: {textContent: 'Press a key'},
    renderKeybindings: () => { renders++; }, roomSettings,
    roomManagement: () => { refreshes++; },
    document: {getElementById: () => browseButton}
  });
  vm.runInContext(source.slice(start, end), context);
  tabs[1].click();
  assert.deepEqual(pages.map(page => page.hidden), [true, false, true, true, true]);
  assert.deepEqual(tabs.map(tab => tab['aria-pressed']), ['false', 'true', 'false', 'false', 'false']);
  assert.equal(context.pendingKeybinding, null);
  assert.equal(context.settingsMessage.textContent, '');
  assert.equal(renders, 1);
  tabs[2].click();
  assert.deepEqual(pages.map(page => page.hidden), [true, true, false, true, true]);
  assert.equal(renders, 1);
  tabs[3].click();
  assert.equal(pages[3].hidden, false);
  assert.equal(roomSettings.open, true);
  tabs[3].click();
  assert.equal(refreshes, 1);
  roomSettings.hidden = true;
  tabs[3].click();
  assert.equal(refreshes, 1);
});

test('mods settings show verified server status, browse the catalog and report failures', async () => {
  const start = source.indexOf("        const settingsTabs = settingsScreen.querySelectorAll('[data-settings-tab]')");
  const end = source.indexOf("        coordinatesSelect.addEventListener('change'", start);
  const element = () => ({
    children: [], hidden: false, textContent: '',
    replaceChildren() { this.children = []; },
    appendChild(child) { this.children.push(child); },
    addEventListener(event, callback) { this[event] = callback; },
    setAttribute(name, value) { this[name] = value; }
  });
  const elements = Object.fromEntries(['settings-browse-mods', 'settings-mod-catalog', 'settings-loaded-mods',
    'settings-available-mods', 'settings-mods-message'].map(id => [id, element()]));
  elements['settings-mod-catalog'].hidden = true;
  let response = {ok: true, json: async () => ({loaded: [
    {id: 'pixame.mechanics', name: 'Mechanics', version: '1.0.0', source: 'official'}
  ]})};
  const errors = [];
  const context = vm.createContext({
    settingsScreen: {querySelectorAll: () => []},
    document: {getElementById: id => elements[id], createElement: element},
    fetch: async () => response, console: {error: (...args) => errors.push(args)}
  });
  vm.runInContext(source.slice(start, end), context);
  await context.refreshSettingsMods();
  assert.match(elements['settings-loaded-mods'].children[0].textContent, /Mechanics 1\.0\.0.*ACTIVE IN ALL ROOMS/);
  assert.equal(elements['settings-available-mods'].children.length, 1);
  elements['settings-browse-mods'].click();
  assert.equal(elements['settings-mod-catalog'].hidden, false);
  assert.equal(elements['settings-browse-mods']['aria-expanded'], 'true');
  response = {ok: false, status: 404};
  await context.refreshSettingsMods();
  assert.equal(elements['settings-loaded-mods'].children.length, 0);
  assert.match(elements['settings-mods-message'].textContent, /Could not load/);
  assert.equal(errors.length, 1);
});

test('room settings respond to permission changes and refresh after access is restored', () => {
  const start = source.indexOf("        socket.on('roomPermissions'");
  const end = source.indexOf("        socket.on('moderationAction'", start);
  assert.ok(start !== -1 && end !== -1);
  let handler;
  let refreshes = 0;
  const roomSettings = {hidden: false, open: true};
  const notice = {hidden: true};
  const context = vm.createContext({
    socket: {on(event, callback) { handler = callback; }}, isRoomCreative: false,
    roomSettings, roomSettingsUnavailable: notice,
    document: {getElementById: () => ({hidden: false})},
    roomManagement: () => { refreshes++; }, setAdminStatus() {}, isPlayerAdmin: false,
    creativeActive: true, setBlockPaletteOpen() {}
  });
  vm.runInContext(source.slice(start, end), context);
  handler({role: 'member', creative: false});
  assert.equal(roomSettings.hidden, true);
  assert.equal(notice.hidden, false);
  handler({role: 'co-owner', creative: false});
  assert.equal(roomSettings.hidden, false);
  assert.equal(notice.hidden, true);
  assert.equal(refreshes, 1);
});

test('skin selection ignores outdated loads and reports a failed texture', async () => {
  const start = source.indexOf('        let playerAvatar = null;');
  const end = source.indexOf('        function updateEquipmentAppearance()', start);
  assert.ok(start !== -1 && end !== -1);
  const loads = {};
  const selected = [];
  const context = vm.createContext({
    PixameSkins, selected, gameSettings: {skin: 'classic'},
    settingsMessage: {textContent: ''}, settingsLoadError: '', roomMessage: {textContent: ''},
    heldItemArms: {}, socket: {connected: false}, renderInventoryPreview() {}, saveGameSettings() {},
    console: {error() {}},
    THREE: {TextureLoader: class {
      load(url, resolve, progress, reject) { loads[url] = {resolve, reject}; }
    }}
  });
  vm.runInContext(source.slice(start, end), context);
  vm.runInContext("playerAvatar = {}; avatarFactory = {setSkin: (_, texture) => selected.push(texture)};", context);
  const old = context.selectPlayerSkin('frost');
  const current = context.selectPlayerSkin('mechanic');
  const texture = {image: {width: 64, height: 64}};
  loads[PixameSkins.catalog.mechanic.path].resolve(texture);
  await current;
  loads[PixameSkins.catalog.frost.path].resolve({image: {width: 64, height: 64}});
  await old;
  assert.deepEqual(selected, [texture]);
  assert.equal(context.gameSettings.skin, 'mechanic');
  const failed = context.selectPlayerSkin('ranger');
  loads[PixameSkins.catalog.ranger.path].reject(new Error('Network failed'));
  await failed;
  assert.equal(context.gameSettings.skin, 'mechanic');
  assert.match(context.settingsMessage.textContent, /Could not load/);
});

test('floating joystick scales movement with displacement and resets on release', () => {
  const start = source.indexOf('        function updateMobileJoystick(event)');
  const end = source.indexOf('        function jump()', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    joystick: {x: 0, y: 0, centerX: 0, centerY: 0, radius: 1},
    joystickPointer: null, mobileKnob: {style: {}},
    mobileJoystick: {style: {}, hidden: true, getBoundingClientRect: () => ({width: 100})},
    move: {sprint: false}, sprintBrake: {}, wasSprintingOnGround: true
  });
  vm.runInContext(source.slice(start, end), context);
  context.startMobileJoystick({pointerId: 7, clientX: 100, clientY: 200});
  assert.equal(context.mobileJoystick.hidden, false);
  context.updateMobileJoystick({clientX: 116, clientY: 200});
  assert.equal(context.joystick.x, 0.5);
  assert.equal(context.joystick.y, 0);
  assert.equal(context.move.sprint, false);
  context.updateMobileJoystick({clientX: 164, clientY: 200});
  assert.equal(context.joystick.x, 1);
  assert.equal(context.move.sprint, true);
  context.releaseJoystick({pointerId: 8});
  assert.equal(context.joystick.x, 1);
  context.releaseJoystick({pointerId: 7});
  assert.equal(context.joystick.x, 0);
  assert.equal(context.mobileJoystick.hidden, true);
  assert.equal(context.wasSprintingOnGround, false);
});

function firstPersonAnimationContext() {
  const start = source.indexOf('        const heldItemSwingDuration =');
  const end = source.indexOf('        function updateCameraRotation()', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    THREE, camera: {fov: 60, aspect: 16 / 9}, heldItemModel: new THREE.Group(),
    heldItemArm: new THREE.Group(), firstPersonHandOffset: new THREE.Vector3(), firstPersonArmScale: 0.82,
    playerAvatar: null, grounded: true, crouching: false, flying: false, velocityY: 0, jumpSpeed: 8,
    move: {sprint: false}, miningActive: false
  });
  vm.runInContext(source.slice(start, end), context);
  return context;
}

function assertHandAttached(context, side = 1) {
  const hand = new THREE.Vector3(0, -10 / 16, 0).applyEuler(context.heldItemArm.rotation)
    .multiplyScalar(context.firstPersonArmScale).add(context.heldItemArm.position);
  const target = context.heldItemModel.position.clone().add(new THREE.Vector3(side * 0.02, 0.02, -0.02));
  assert.ok(hand.distanceTo(target) < 1e-10);
}

test('first-person mining repeats and placement uses a distinct attached-hand motion', () => {
  const context = firstPersonAnimationContext();
  context.updateHeldItemAnimation(0.016, 0, true);
  const rest = context.heldItemModel.rotation.x;
  const restDepth = context.heldItemModel.position.z;
  context.miningActive = true;
  context.startHeldItemSwing();
  const peaks = [];
  let extended = false;
  for (let i = 0; i < 60; i++) {
    context.updateHeldItemAnimation(0.016, 0, true);
    if (context.heldItemModel.rotation.x < rest - 0.4) peaks.push(i);
    if (context.heldItemModel.position.z < restDepth - 0.1) extended = true;
    assertHandAttached(context);
  }
  assert.ok(peaks.some(i => i < 20) && peaks.some(i => i > 40));
  assert.ok(extended);
  context.miningActive = false;
  context.startHeldItemSwing('place');
  context.updateHeldItemAnimation(0.12, 0, true);
  context.updateHeldItemAnimation(0.016, 0, true);
  assert.ok(context.heldItemModel.rotation.x > rest + 0.1);
  assert.ok(context.heldItemModel.position.z < -0.86);
  assertHandAttached(context);
  context.updateHeldItemAnimation(0.3, 0, false);
  context.updateHeldItemAnimation(0.016, 0, true);
  assert.ok(Math.abs(context.heldItemModel.rotation.x - rest) < 1e-10);
});

test('first-person walking gently bobs and stops when movement stops', () => {
  const context = firstPersonAnimationContext();
  const positions = [];
  for (let i = 0; i < 120; i++) {
    context.updateHeldItemAnimation(1 / 60, 0.05, true);
    positions.push(context.heldItemModel.position.x);
    assertHandAttached(context);
  }
  assert.ok(Math.max(...positions) - Math.min(...positions) > 0.01);
  for (let i = 0; i < 60; i++) context.updateHeldItemAnimation(1 / 60, 0, true);
  const atRest = context.heldItemModel.position.x;
  context.updateHeldItemAnimation(1 / 60, 0, true);
  assert.ok(Math.abs(context.heldItemModel.position.x - atRest) < 0.00001);
});

test('left-handed first-person view mirrors the held item and keeps the hand attached', () => {
  const right = firstPersonAnimationContext(), left = firstPersonAnimationContext();
  right.updateHeldItemAnimation(0.016, 0, true, 'right');
  left.updateHeldItemAnimation(0.016, 0, true, 'left');
  assert.equal(left.heldItemModel.position.x, -right.heldItemModel.position.x);
  assert.equal(left.heldItemModel.rotation.z, -right.heldItemModel.rotation.z);
  assertHandAttached(left, -1);
});
test('first-person hand cadence remains independent of faster third-person legs', () => {
  const first = firstPersonAnimationContext();
  const second = firstPersonAnimationContext();
  first.playerAvatar = {phase: 0};
  second.playerAvatar = {phase: 0};
  first.move.sprint = second.move.sprint = true;
  for (let i = 0; i < 120; i++) {
    first.playerAvatar.phase += 12.5 / 60;
    second.playerAvatar.phase += 18 / 60;
    first.updateHeldItemAnimation(1 / 60, 0.1, true);
    second.updateHeldItemAnimation(1 / 60, 0.1, true);
    assert.ok(first.heldItemModel.position.distanceTo(second.heldItemModel.position) < 1e-10);
  }
});

test('placing a block triggers first-person placement motion only on success', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  assert.ok(start !== -1 && end !== -1);
  const actions = [], emitted = [];
  const selected = {type: 'stone', count: 2};
  const context = vm.createContext({
    THREE, hotbarItems: [selected], selectedHotbarIndex: 0, placeableBlockTypes: new Set(['stone']), mechanicalTypes: new Set(),
    plantBlockTypes: new Set(['short_grass', 'tall_grass', 'fern']),
    placedBlocks: new Map(), placedColumns: new Map(), removedBlocks: new Set(),
    blockKey: (x, y, z) => `${x},${y},${z}`, terrainColumnKey: (x, z) => `${x},${z}`,
    findAimedBlock: () => null, isSolidBlockAt: () => false,
    createPlayerBox: () => new THREE.Box3(), camera: {position: new THREE.Vector3()},
    boxesOverlapStrict: () => false, creativeActive: false,
    startHeldItemSwing: action => actions.push(action),
    blockEditPending: false, blockEditUncertain: false, furnacePending: false, furnaceSaveUncertain: false,
    roomMessage: {}, window: {alert() {}}, applyWorldEdit() {},
    updateHotbar() {},
    currentWorldEdit: (x, y, z) => ({x, y, z}),
    socket: {connected: true, timeout: () => ({emit: (event, edit, callback) => {
      emitted.push(edit); callback(null, {ok: true, edit});
    }})}
  });
  vm.runInContext(source.slice(start, end), context);
  const target = {type: 'grass', x: 0, y: 1, z: 0, normal: {x: 1, y: 0, z: 0}};
  context.performBlockAction(2, target);
  assert.deepEqual(actions, ['place']);
  assert.equal(selected.count, 1);
  assert.equal(emitted.length, 1);
  context.hotbarItems[0] = null;
  context.performBlockAction(2, target);
  assert.deepEqual(actions, ['place']);
});

test('block placement waits for confirmation and does not consume items on rejection', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  let acknowledge;
  const selected = {type: 'stone', count: 2};
  const applied = [];
  const context = vm.createContext({
    THREE, hotbarItems: [selected], selectedHotbarIndex: 0, placeableBlockTypes: new Set(['stone']), mechanicalTypes: new Set(),
    plantBlockTypes: new Set(['short_grass', 'tall_grass', 'fern']),
    placedBlocks: new Map(), removedBlocks: new Set(), creativeActive: false,
    blockEditPending: false, blockEditUncertain: false, furnacePending: false, furnaceSaveUncertain: false,
    blockKey: (x, y, z) => `${x},${y},${z}`, isSolidBlockAt: () => false,
    createPlayerBox: () => new THREE.Box3(), camera: {position: new THREE.Vector3()},
    boxesOverlapStrict: () => false, startHeldItemSwing() {}, updateHotbar() {},
    currentWorldEdit: () => ({removed: false, placedType: null}),
    applyWorldEdit: edit => applied.push(edit), roomMessage: {}, window: {alert() {}},
    socket: {connected: true, timeout: () => ({emit: (event, edit, callback) => { acknowledge = callback; }})}
  });
  vm.runInContext(source.slice(start, end), context);
  const target = {type: 'grass', x: 0, y: 1, z: 0, normal: {x: 1, y: 0, z: 0}};
  context.performBlockAction(2, target);
  assert.equal(selected.count, 2);
  assert.equal(applied.length, 0);
  acknowledge(null, {error: 'This chunk is protected.'});
  assert.equal(selected.count, 2);
  assert.equal(applied.length, 0);
  assert.match(context.roomMessage.textContent, /protected/);
  context.performBlockAction(2, target);
  acknowledge(new Error('timeout'));
  assert.equal(selected.count, 2);
  assert.equal(context.blockEditUncertain, true);
  assert.match(context.roomMessage.textContent, /Reload/);
});

test('mechanical placement follows the clicked face and crank interactions do not place a block', () => {
  const start = source.indexOf('        function minedItemType(');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  const events = [];
  const selected = {type: 'turn_crank', count: 2};
  const context = vm.createContext({
    THREE, hotbarItems: [selected], selectedHotbarIndex: 0,
    placeableBlockTypes: new Set(['turn_crank']), mechanicalTypes: new Set(['turn_crank']),
    plantBlockTypes: new Set(['short_grass', 'tall_grass', 'fern']),
    placedBlocks: new Map(), removedBlocks: new Set(), creativeActive: false,
    blockEditPending: false, blockEditUncertain: false, furnacePending: false, furnaceSaveUncertain: false,
    blockKey: (x, y, z) => `${x},${y},${z}`, isSolidBlockAt: () => false,
    createPlayerBox: () => new THREE.Box3(), camera: {position: new THREE.Vector3()},
    boxesOverlapStrict: () => false, startHeldItemSwing() {}, updateHotbar() {}, applyWorldEdit() {},
    currentWorldEdit: () => ({removed: false, placedType: null}), roomMessage: {}, window: {alert() {}},
    socket: {connected: true, timeout: () => ({emit: (event, data, callback) => {
      events.push({event, data}); callback(null, event === 'blockEdit' ? {ok: true, edit: data} : {ok: true});
    }})}
  });
  vm.runInContext(source.slice(start, end), context);
  context.performBlockAction(2, {type: 'stone', x: 0, y: 1, z: 0, normal: {x: 0, y: 0, z: -1}});
  assert.equal(events[0].data.axis, 'z');
  assert.equal(events[0].data.facing, -1);
  context.performBlockAction(2, {type: 'turn_crank', x: 0, y: 1, z: -1});
  assert.equal(events[1].event, 'turnCrank');
  assert.equal(events.length, 2);
  assert.equal(selected.count, 1);
});

test('sprint braking travels half a block with smooth, frame-independent deceleration', () => {
  const start = source.indexOf('        const speed = 4;');
  const end = source.indexOf('        const jumpSpeed =', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({});
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.stepBrake = advanceSprintBrake;`, context);
  for (const step of [0.005, 0.016, 0.05]) {
    const brake = {elapsed: 0};
    const distances = [];
    while (brake.elapsed < 0.36) distances.push(context.stepBrake(brake, step));
    assert.ok(Math.abs(distances.reduce((a, b) => a + b, 0) - 0.5) < 1e-10);
    assert.ok(distances[0] > distances[distances.length - 1]);
  }
});

test('horizontal movement remains blocked by walls while sliding along them', () => {
  const start = source.indexOf('        function movePlayerHorizontally(');
  const end = source.indexOf("        window.addEventListener('mouseup'", start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({canMoveTo: position => position.x <= 0.8});
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.7, 2, 0);
  const result = context.movePlayerHorizontally(position, new THREE.Vector3(0.2, 0, 0.3));
  assert.equal(result.blockedX, true);
  assert.equal(result.blockedZ, false);
  assert.deepEqual(position.toArray(), [0.7, 2, 0.3]);
});

test('player collision box blocks trees while fitting through a one-block passage', () => {
  const start = source.indexOf('        function createBodyProbe(');
  const end = source.indexOf('        function isSolidBlockAt(', start);
  const radius = source.match(/const playerRadius = ([\d.]+);/);
  assert.ok(start !== -1 && end !== -1 && radius);
  const context = vm.createContext({
    THREE, playerRadius: Number(radius[1]), playerEyeHeight: 1.8, playerBodyHeight: 1.8,
    isSolidBlockAt: (x, y) => (x === -1 || x === 1) && y >= 0 && y <= 1
  });
  vm.runInContext(source.slice(start, end), context);
  const centered = new THREE.Vector3(0.5, 1.8, 0.5);
  const forward = centered.clone().add(new THREE.Vector3(0, 0, 0.2));
  assert.equal(context.canMoveTo(forward, centered), true);
  const intoTree = centered.clone().add(new THREE.Vector3(0.11, 0, 0));
  assert.equal(context.canMoveTo(intoTree, centered), false);
  assert.ok(Math.abs(context.createBodyProbe(centered).max.x - 0.9) < 1e-10);
});

test('falling lands on blocks under any part of the player footprint', () => {
  const start = source.indexOf('        function worldGroundEyeY(');
  const end = source.indexOf('        function isSolidBlockAt(', start);
  assert.ok(start !== -1 && end !== -1);
  const solid = new Set(['0,0,0', '1,0,0', '1,1,0']);
  const context = vm.createContext({
    THREE, playerRadius: 0.4, playerEyeHeight: 1.8, playerBodyHeight: 1.8,
    playerStandOffset: 0, worldBottomY: -32,
    isSolidBlockAt: (x, y, z) => solid.has(`${x},${y},${z}`)
  });
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.75, 5.8, 0.5);
  let velocity = 0;
  for (let i = 0; i < 100; i++) {
    const ground = context.worldGroundEyeY(position.x, position.z, position.y - 1.8);
    velocity -= 20 * 0.05;
    const nextY = position.y + velocity * 0.05;
    if (nextY <= ground) {
      position.y = ground;
      break;
    }
    position.y = nextY;
  }
  assert.equal(position.y, 3.8);
  assert.equal(context.playerOverlappingBlocks(position).length, 0);
  assert.equal(context.worldGroundEyeY(0.6, 0.5, 4), 2.8);
  assert.equal(context.worldGroundEyeY(0.601, 0.5, 4), 3.8);
  assert.equal(context.worldGroundEyeY(5, 5, 4), -Infinity);
});

test('a saved player embedded at a block edge is moved to a clear position', () => {
  const start = source.indexOf('        function worldGroundEyeY(');
  const end = source.indexOf('        function isSolidBlockAt(', start);
  assert.ok(start !== -1 && end !== -1);
  const solid = new Set(['0,0,0', '1,0,0', '1,1,0']);
  const context = vm.createContext({
    THREE, playerRadius: 0.4, playerEyeHeight: 1.8, playerBodyHeight: 1.8,
    playerStandOffset: 0, worldBottomY: -32,
    isSolidBlockAt: (x, y, z) => solid.has(`${x},${y},${z}`)
  });
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.75, 2.8, 0.5);
  assert.ok(context.playerOverlappingBlocks(position).length);
  assert.equal(context.recoverEmbeddedPlayer(position), true);
  assert.equal(context.playerOverlappingBlocks(position).length, 0);
  assert.ok(position.distanceTo(new THREE.Vector3(0.75, 2.8, 0.5)) <= 1);
  assert.equal(context.worldGroundEyeY(position.x, position.z, position.y - 1.8), position.y);
});

test('standing player has the requested collision size and falls through a one-block shaft', () => {
  const constantsStart = source.indexOf('        const standingPlayerEyeHeight =');
  const constantsEnd = source.indexOf('        const spawnColumn', constantsStart);
  const functionsStart = source.indexOf('        function worldGroundEyeY(');
  const functionsEnd = source.indexOf('        function isSolidBlockAt(', functionsStart);
  assert.ok(constantsStart !== -1 && constantsEnd !== -1 && functionsStart !== -1 && functionsEnd !== -1);
  const context = vm.createContext({
    THREE, savedPlayerCrouching: false, worldBottomY: -32,
    isSolidBlockAt: (x, y, z) => y === -3 || (y >= -2 && y <= 0 && (x !== 0 || z !== 0))
  });
  vm.runInContext(`${source.slice(constantsStart, constantsEnd)}\n${source.slice(functionsStart, functionsEnd)}`, context);
  const position = new THREE.Vector3(0.59, 3.8, 0.5);
  const box = context.createPlayerBox(position);
  assert.ok(Math.abs(box.max.x - box.min.x - 0.8) < 1e-10);
  assert.ok(Math.abs(box.max.z - box.min.z - 0.8) < 1e-10);
  assert.ok(Math.abs(box.max.y - box.min.y - 1.8) < 1e-10);
  let velocity = 0;
  for (let i = 0; i < 100; i++) {
    const ground = context.worldGroundEyeY(position.x, position.z, position.y - 1.8);
    velocity -= 20 * 0.05;
    const nextY = position.y + velocity * 0.05;
    if (nextY <= ground) { position.y = ground; break; }
    position.y = nextY;
    assert.equal(context.playerOverlappingBlocks(position).length, 0);
  }
  assert.ok(Math.abs(position.y - (-0.2)) < 1e-10);
  assert.equal(context.worldGroundEyeY(0.61, 0.5, 2), 2.8);
});

test('remote players receive movement and selected mining hand', () => {
  const start = source.indexOf('        function updateRemotePlayer(');
  const end = source.indexOf("        socket.on('state'", start);
  assert.ok(start !== -1 && end !== -1);
  const outfitsApplied = [];
  const context = vm.createContext({
    THREE, PixameSkins, PixameSuperOutfits, standingPlayerEyeHeight: 1.8, crouchedPlayerEyeHeight: 1.5,
    avatarFactory: {setFacingYaw() {}, setEquipment() {}, setOutfit(avatar, outfit) { outfitsApplied.push(outfit); }}
  });
  vm.runInContext(source.slice(start, end), context);
  const remote = {avatar: {root: new THREE.Group()}, tag: new THREE.Group(), skin: 'classic', lastPosition: new THREE.Vector3(), username: 'Player'};
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.8, z: 0, braking: true, hand: 'left'});
  assert.equal(remote.animation.moving, true);
  assert.equal(remote.animation.braking, true);
  assert.equal(remote.animation.hand, 'left');
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.8, z: 0, braking: false});
  assert.equal(remote.animation.braking, false);
  assert.equal(remote.animation.hand, 'right');
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.5, z: 0, crouching: true});
  assert.equal(remote.animation.crouching, true);
  assert.equal(remote.avatar.root.position.y, 0);
  context.updateRemotePlayer(remote, {x: 0.8, y: 1.5, z: 0, moving: false, horizontalSpeed: 0});
  assert.equal(remote.animation.moving, false);
  assert.equal(remote.animation.horizontalSpeed, 0);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, moving: true, horizontalSpeed: 6.2});
  assert.equal(remote.animation.moving, true);
  assert.equal(remote.animation.horizontalSpeed, 6.2);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, outfit: {model: 'robot', accessory: 'wings'}});
  assert.equal(outfitsApplied.length, 2);
  assert.equal(outfitsApplied[1].model, 'robot');
  assert.equal(remote.tag.position.y, 2.34);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, outfit: {model: 'comet', accessory: 'none'}});
  assert.equal(remote.tag.position.y, 3.05);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, outfit: {model: 'comet', accessory: 'bunny'}});
  assert.equal(remote.tag.position.y, 3.25);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, outfit: {model: 'frost', accessory: 'bunny'}});
  assert.equal(remote.tag.position.y, 2.75);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, outfit: {model: 'invalid', accessory: 'wings'}});
  assert.equal(outfitsApplied.length, 6);
  assert.equal(outfitsApplied[5].model, 'none');
});

test('crouching preserves foot position and cannot stand through a ceiling', () => {
  const stanceStart = source.indexOf('        function restorePlayerStance(');
  const collisionEnd = source.indexOf('        function canMoveTo(', stanceStart);
  assert.ok(stanceStart !== -1 && collisionEnd !== -1);
  let ceiling = true;
  const camera = {position: new THREE.Vector3(0.5, 2.1, 0.5)};
  const context = vm.createContext({
    THREE, camera, standingPlayerEyeHeight: 1.8, crouchedPlayerEyeHeight: 1.5,
    standingPlayerBodyHeight: 1.8, crouchedPlayerBodyHeight: 1.6,
    playerEyeHeight: 1.8, playerBodyHeight: 1.8, playerRadius: 0.2, crouching: false,
    isSolidBlockAt: (x, y, z) => ceiling && x === 0 && y === 2 && z === 0
  });
  vm.runInContext(source.slice(stanceStart, collisionEnd), context);
  context.updatePlayerStance(true);
  assert.ok(Math.abs(camera.position.y - 1.8) < 1e-8);
  assert.equal(context.crouching, true);
  context.updatePlayerStance(false);
  assert.equal(context.crouching, true);
  assert.ok(Math.abs(camera.position.y - 1.8) < 1e-8);
  ceiling = false;
  context.updatePlayerStance(false);
  assert.equal(context.crouching, false);
  assert.ok(Math.abs(camera.position.y - 2.1) < 1e-8);
});

test('standing from crouch succeeds when exactly 1.8 blocks of height are clear', () => {
  const start = source.indexOf('        function restorePlayerStance(');
  const end = source.indexOf('        function canMoveTo(', start);
  const camera = {position: new THREE.Vector3(0.5, 1.7, 0.5)};
  const context = vm.createContext({
    THREE, camera, standingPlayerEyeHeight: 1.8, crouchedPlayerEyeHeight: 1.5,
    standingPlayerBodyHeight: 1.8, crouchedPlayerBodyHeight: 1.6,
    playerEyeHeight: 1.5, playerBodyHeight: 1.6, playerRadius: 0.4, crouching: true,
    isSolidBlockAt: (x, y, z) => x === 0 && y === 2 && z === 0
  });
  vm.runInContext(source.slice(start, end), context);
  context.updatePlayerStance(false);
  assert.equal(context.crouching, false);
  assert.ok(Math.abs(camera.position.y - 2) < 1e-10);
  assert.ok(Math.abs(context.createPlayerBox(camera.position).max.y - 2) < 1e-10);
});

test('teleport loads destination collision data and refuses unsafe landings', () => {
  const start = source.indexOf('        function worldGroundEyeY(');
  const end = source.indexOf('        function isSolidBlockAt(', start);
  const trees = new Set();
  const context = vm.createContext({
    THREE, accountReady: true, socket: {connected: true}, worldEditsReceived: true,
    roomSwitching: false, furnacePending: false, furnaceSaveUncertain: false,
    blockEditPending: false, blockEditUncertain: false, chunkSize: 32, waterLevel: 0,
    playerRadius: 0.4, playerEyeHeight: 1.8, playerBodyHeight: 1.8,
    standingPlayerEyeHeight: 1.8, playerStandOffset: 0, worldBottomY: -32,
    camera: {position: new THREE.Vector3(100, 2.8, 100)}, velocityY: 4, grounded: false,
    terrainChunks: new Map(), activeTreeBlocks: trees, activeWaterCells: new Set(),
    floorGroup: {add() {}}, updateBlockShadowCasting() {}, removeTerrainChunk() {},
    buildTerrainChunk: (cx, cz) => ({chunkX: cx, chunkZ: cz, group: {}, waterKeys: [],
      treeKeys: cx === 0 && cz === 0 ? ['0,1,0', '0,2,0'] : []}),
    isSolidBlockAt: (x, y, z) => y === 0 || trees.has(`${x},${y},${z}`),
    isWaterAt: () => false, resetMobileInput() {}, stopMining() {}, schedulePlayerSave() {}, console
  });
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.teleportToPosition({x: 0.5, y: 2.8, z: 0.5}).ok, true);
  assert.notDeepEqual(context.camera.position.toArray(), [0.5, 2.8, 0.5]);
  assert.equal(context.playerOverlappingBlocks(context.camera.position).length, 0);
  assert.equal(context.velocityY, 0);
  const previous = context.camera.position.clone();
  context.isSolidBlockAt = (x, y) => y >= 0 && y <= 10;
  assert.match(context.teleportToPosition({x: 0.5, y: 2.8, z: 0.5}).error, /safe landing/);
  assert.deepEqual(context.camera.position.toArray(), previous.toArray());
  context.worldEditsReceived = false;
  assert.match(context.teleportToPosition({x: 0.5, y: 2.8, z: 0.5}).error, /Wait/);
});

test('water controls dive below the surface and ascend while held', () => {
  const start = source.indexOf('        function waterVerticalVelocity(');
  const end = source.indexOf("        window.addEventListener('mouseup'", start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({speed: 4, gravity: 20});
  vm.runInContext(source.slice(start, end), context);
  let feet = 0.2, velocity = 0;
  for (let i = 0; i < 50; i++) {
    const immersion = Math.max(0, Math.min(1, (1 - feet) / 1.9));
    velocity = context.waterVerticalVelocity(velocity, immersion, false, true, 0.016);
    feet = Math.max(-1, feet + velocity * 0.016);
  }
  assert.ok(feet + 1.8 < 1, 'eyes must reach below the water surface');
  for (let i = 0; i < 20; i++) {
    velocity = context.waterVerticalVelocity(velocity, 1, true, false, 0.016);
    feet += velocity * 0.016;
  }
  assert.ok(feet > -0.5);
  assert.ok(context.waterVerticalVelocity(0, 0.8, false, false, 0.016) > 0);
});

test('third-person camera yaw smoothly follows the player while first person stays immediate', () => {
  const thirdPerson = cameraContext(1, 0, 0);
  thirdPerson.look.yaw = 1;
  thirdPerson.updateThirdPersonFollow(0.1);
  assert.ok(thirdPerson.thirdPersonYaw > 0 && thirdPerson.thirdPersonYaw < 1);

  const firstPerson = cameraContext(0, 0, 0);
  firstPerson.look.yaw = 1;
  firstPerson.updateThirdPersonFollow(0.1);
  assert.equal(firstPerson.thirdPersonYaw, 1);
});

test('optional movement facing turns smoothly, stays put at rest and preserves first person', () => {
  const context = cameraContext(1, 0, 0);
  context.gameSettings.thirdPersonFacing = 'movement';
  const right = new THREE.Vector3(1, 0, 0);
  const yaw = context.updateAvatarFacing(0.1, right);
  assert.ok(yaw < 0 && yaw > -Math.PI / 2);
  context.updatePerspectiveCamera();
  assert.equal(context.playerAvatar.facingYaw, yaw);
  assert.equal(context.updateAvatarFacing(0.1, new THREE.Vector3()), yaw);
  context.look.yaw = 1;
  assert.equal(context.updateAvatarFacing(0.1, new THREE.Vector3()), yaw);
  context.gameSettings.thirdPersonFacing = 'camera';
  assert.equal(context.updateAvatarFacing(0.1, right), 1);
  context.gameSettings.thirdPersonFacing = 'movement';
  context.perspectiveModeIndex = 0;
  assert.equal(context.updateAvatarFacing(0.1, right), 1);
});

test('movement-facing yaw follows the shortest rotation across the angle boundary', () => {
  const context = cameraContext(1, 0, Math.PI - 0.1);
  context.gameSettings.thirdPersonFacing = 'movement';
  context.wasMovementFacing = true;
  const desired = -Math.PI + 0.1;
  const yaw = context.updateAvatarFacing(0.1, new THREE.Vector3(-Math.sin(desired), 0, -Math.cos(desired)));
  assert.ok(yaw > Math.PI - 0.1 && yaw < Math.PI + 0.1);
});

test('camera turn blur is direction independent and increases with yaw speed', () => {
  const context = cameraContext(0, 0, 0);
  const still = context.cameraMotionBlurForYawDelta(0, 0.016);
  const slow = context.cameraMotionBlurForYawDelta(0.01, 0.016);
  const left = context.cameraMotionBlurForYawDelta(-0.1, 0.016);
  const right = context.cameraMotionBlurForYawDelta(0.1, 0.016);
  const fast = context.cameraMotionBlurForYawDelta(1, 0.016);
  assert.equal(still, 0);
  assert.equal(slow, 0);
  assert.ok(left > 0);
  assert.equal(left, right);
  assert.ok(fast > right);
  assert.equal(context.cameraMotionBlurForYawDelta(10, 0.016), 1.6);
});

test('shoulder selection offsets the camera target to opposite sides', () => {
  const context = cameraContext(1, 0, 0);
  context.updatePerspectiveCamera();
  const rightShoulderX = context.viewTarget.x;
  assert.equal(context.viewTarget.y, 8 - 1.8 + 1.5);
  assert.ok(Math.abs(
    context.viewCamera.position.y - context.viewTarget.y - context.shoulderHeightOffset
  ) < 1e-10);
  context.gameSettings.shoulderSide = 'left';
  context.updatePerspectiveCamera();
  assert.ok(Math.abs((rightShoulderX - context.viewTarget.x) - 1.7) < 1e-10);
});

test('third-person distance controls framing and collision follows the actual shoulder camera path', () => {
  const context = cameraContext(1, 0, 0);
  let ray;
  context.viewRaycaster.set = (origin, direction) => { ray = new THREE.Ray(origin.clone(), direction.clone()); };
  context.gameSettings.thirdPersonDistance = 7;
  context.updatePerspectiveCamera();
  assert.ok(Math.abs(context.viewCamera.position.distanceTo(context.viewTarget) -
    Math.hypot(7, context.shoulderHeightOffset)) < 1e-10);
  assert.ok(ray.distanceToPoint(context.viewCamera.position) < 1e-10);
  context.viewRaycaster.intersectObjects = () => [{distance: 0.1}];
  context.updatePerspectiveCamera();
  assert.ok(context.viewCamera.position.distanceTo(context.viewCollisionOrigin) < 1e-10);
  assert.equal(context.playerAvatar.shadowOnly, true);
  context.viewRaycaster.intersectObjects = () => [];
  context.updatePerspectiveCamera();
  assert.equal(context.playerAvatar.shadowOnly, false);
});

test('third-person camera stays in front of a wall between the player and camera', () => {
  const context = cameraContext(1, 0, 0);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 0.2), new THREE.MeshBasicMaterial());
  wall.position.set(12, 8, -7);
  wall.updateMatrixWorld(true);
  context.terrainChunks = new Map([['0,-1', {group: wall}]]);
  context.viewRaycaster = new THREE.Raycaster();
  context.updatePerspectiveCamera();
  assert.ok(context.viewCamera.position.z < -7.1);
  assert.ok(context.viewCamera.position.distanceTo(context.viewCollisionOrigin) < 3);
});

test('front third person centers the face without shoulder framing', () => {
  const context = cameraContext(2, 0, 0);
  context.thirdPersonYaw = 0.8;
  context.look.yaw = 0.2;
  context.updatePerspectiveCamera();
  assert.equal(context.viewTarget.x, context.camera.position.x);
  assert.equal(context.viewTarget.y, 8 - 1.8 + 1.75);
  assert.equal(context.viewCamera.position.y, context.viewTarget.y);
  assert.equal(context.playerAvatar.facingYaw, context.thirdPersonYaw);
});

test('aim camera matches the selected rendered perspective', () => {
  const firstPerson = cameraContext(0, 0.2, 0.4);
  assert.equal(firstPerson.getAimCamera(), firstPerson.camera);

  const thirdPerson = cameraContext(2, 0.2, 0.4);
  assert.equal(thirdPerson.getAimCamera(), thirdPerson.viewCamera);
});

test('third-person block aiming extends reach beyond the camera offset', () => {
  const camera = new THREE.PerspectiveCamera();
  const viewCamera = new THREE.PerspectiveCamera();
  viewCamera.position.set(0, 1.5, -4.8);
  const context = vm.createContext({
    THREE, camera, viewCamera,
    screenCenter: new THREE.Vector2(),
    getAimCamera: () => viewCamera,
    viewTarget: new THREE.Vector3(0, 1.5, 0),
    blockReach: 5,
    blockRaycaster: { setFromCamera() {}, intersectObjects: () => [] },
    terrainChunks: new Map(), chunkSize: 32, worldBottomY: -64
  });
  vm.runInContext(source.slice(aimStart, aimEnd), context);
  context.findAimedBlock();
  assert.ok(Math.abs(context.blockRaycaster.far - 9.8) < 1e-10);
  context.getAimCamera = () => camera;
  context.findAimedBlock();
  assert.equal(context.blockRaycaster.far, 5);
});

test('local head aim direction follows the actual block hit point', () => {
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 1.8, 0);
  const context = vm.createContext({
    camera, look: {yaw: 0, pitch: 0}, localAimDirection: null,
    perspectiveModes: ['first', 'thirdBack', 'thirdFront'], perspectiveModeIndex: 1
  });
  vm.runInContext(source.slice(localAimStart, localAimEnd), context);
  context.updateLocalAvatarAim({aimPoint: {x: -3, y: 3, z: -4}});
  const expectedLength = Math.hypot(3, 1.2, 4);
  assert.ok(Math.abs(context.localAimDirection.x + 3 / expectedLength) < 1e-10);
  assert.ok(Math.abs(context.localAimDirection.y - 1.2 / expectedLength) < 1e-10);
  assert.ok(Math.abs(context.localAimDirection.z + 4 / expectedLength) < 1e-10);
});

test('front third person turns the player head toward the camera instead of the cursor', () => {
  const camera = new THREE.PerspectiveCamera();
  const context = vm.createContext({
    camera, look: {yaw: 0.2, pitch: 0.5}, thirdPersonYaw: 0.8, localAimDirection: {x: 1, y: 1, z: 1},
    perspectiveModes: ['first', 'thirdBack', 'thirdFront'], perspectiveModeIndex: 2
  });
  vm.runInContext(source.slice(localAimStart, localAimEnd), context);
  context.updateLocalAvatarAim({aimPoint: {x: 4, y: 1, z: -3}});
  const cosPitch = Math.cos(0.5);
  assert.ok(Math.abs(context.localAimDirection.x + Math.sin(0.8) * cosPitch) < 1e-10);
  assert.ok(Math.abs(context.localAimDirection.y - Math.sin(0.5)) < 1e-10);
  assert.ok(Math.abs(context.localAimDirection.z + Math.cos(0.8) * cosPitch) < 1e-10);
});
