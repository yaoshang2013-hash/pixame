const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('three');

const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
const aimStart = source.indexOf('        function findAimedBlock()');
const aimEnd = source.indexOf('        let furnaceBreakPending = false;', aimStart);
const localAimStart = source.indexOf('        function updateLocalAvatarAim(target)');
const localAimEnd = source.indexOf('        const viewDirection', localAimStart);
const start = source.indexOf('        function updateThirdPersonFollow(dt)');
const end = source.indexOf("        window.addEventListener('keydown'", start);
assert.ok(aimStart !== -1 && aimEnd !== -1 && localAimStart !== -1 &&
  localAimEnd !== -1 && start !== -1 && end !== -1);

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
    shoulderOffset: 0.85, shoulderHeightOffset: 0.35,
    thirdPersonAimHeight: 1.5, thirdPersonFaceHeight: 1.75,
    gameSettings: { shoulderSide: 'right' },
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

function assertHandAttached(context) {
  const hand = new THREE.Vector3(0, -10 / 16, 0).applyEuler(context.heldItemArm.rotation)
    .multiplyScalar(context.firstPersonArmScale).add(context.heldItemArm.position);
  const target = context.heldItemModel.position.clone().add(new THREE.Vector3(0.02, 0.02, -0.02));
  assert.ok(hand.distanceTo(target) < 1e-10);
}

test('first-person mining repeats and placement uses a distinct attached-hand motion', () => {
  const context = firstPersonAnimationContext();
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  const rest = context.heldItemModel.rotation.x;
  context.miningActive = true;
  context.startHeldItemSwing();
  const peaks = [];
  for (let i = 0; i < 60; i++) {
    context.updateHeldItemAnimation(0.016, 0, true, false, false);
    if (context.heldItemModel.rotation.x < rest - 0.4) peaks.push(i);
    assertHandAttached(context);
  }
  assert.ok(peaks.some(i => i < 20) && peaks.some(i => i > 40));
  context.miningActive = false;
  context.startHeldItemSwing('place');
  context.updateHeldItemAnimation(0.12, 0, true, false, false);
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  assert.ok(context.heldItemModel.rotation.x > rest + 0.1);
  assert.ok(context.heldItemModel.position.z < -0.86);
  assertHandAttached(context);
  context.updateHeldItemAnimation(0.3, 0, false, false, false);
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  assert.ok(Math.abs(context.heldItemModel.rotation.x - rest) < 1e-10);
});

test('first-person walking, jumping, landing and swimming have distinct motion', () => {
  const context = firstPersonAnimationContext();
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  const restY = context.heldItemModel.position.y;
  const walkX = [];
  for (let i = 0; i < 60; i++) {
    context.updateHeldItemAnimation(0.016, 0.05, true, false, false);
    walkX.push(context.heldItemModel.position.x);
    assertHandAttached(context);
  }
  assert.ok(Math.max(...walkX) - Math.min(...walkX) > 0.01);
  context.grounded = false;
  context.velocityY = 7;
  for (let i = 0; i < 12; i++) context.updateHeldItemAnimation(0.016, 0, true, false, false);
  assert.ok(context.heldItemModel.position.y > restY + 0.02);
  context.velocityY = -7;
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  context.grounded = true;
  context.velocityY = 0;
  context.updateHeldItemAnimation(0.016, 0, true, false, false);
  assert.ok(context.heldItemModel.position.y < restY);
  context.grounded = false;
  const swimY = [];
  for (let i = 0; i < 100; i++) {
    context.updateHeldItemAnimation(0.016, 0, true, true, false);
    if (i > 30) swimY.push(context.heldItemModel.position.y);
    assertHandAttached(context);
  }
  assert.ok(Math.max(...swimY) - Math.min(...swimY) > 0.04);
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
    first.updateHeldItemAnimation(1 / 60, 0.1, true, false, false);
    second.updateHeldItemAnimation(1 / 60, 0.1, true, false, false);
    assert.ok(first.heldItemModel.position.distanceTo(second.heldItemModel.position) < 1e-10);
  }
});

test('placing a block triggers first-person placement motion only on success', () => {
  const start = source.indexOf('        let furnaceBreakPending = false;');
  const end = source.indexOf("        renderer.domElement.addEventListener('contextmenu'", start);
  assert.ok(start !== -1 && end !== -1);
  const actions = [], emitted = [];
  const selected = {type: 'stone', count: 2};
  const context = vm.createContext({
    THREE, hotbarItems: [selected], selectedHotbarIndex: 0, placeableBlockTypes: new Set(['stone']),
    placedBlocks: new Map(), placedColumns: new Map(), removedBlocks: new Set(),
    blockKey: (x, y, z) => `${x},${y},${z}`, terrainColumnKey: (x, z) => `${x},${z}`,
    findAimedBlock: () => null, isSolidBlockAt: () => false,
    createPlayerBox: () => new THREE.Box3(), camera: {position: new THREE.Vector3()},
    boxesOverlapStrict: () => false, isPlayerAdmin: false,
    startHeldItemSwing: action => actions.push(action),
    updateHotbar() {}, rebuildTerrainAroundEdit() {},
    currentWorldEdit: (x, y, z) => ({x, y, z}), socket: {emit: (...args) => emitted.push(args)}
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

test('wall animation detects side proximity and distinguishes frontal impacts', () => {
  const start = source.indexOf('        function wallAnimationContact(');
  const end = source.indexOf('        function waterVerticalVelocity(', start);
  assert.ok(start !== -1 && end !== -1);
  const blocks = new Set(['1,1,0']);
  const context = vm.createContext({
    THREE, playerEyeHeight: 1.8, playerBodyHeight: 1.9,
    createBodyProbe: position => new THREE.Box3(
      new THREE.Vector3(position.x - 0.48, position.y - 1.72, position.z - 0.48),
      new THREE.Vector3(position.x + 0.48, position.y + 0.1, position.z + 0.48)),
    isSolidBlockAt: (x, y, z) => blocks.has(`${x},${y},${z}`)
  });
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.5, 1.8, 0.5);
  const right = new THREE.Vector3(1, 0, 0);
  const displacement = new THREE.Vector3(0, 0, -0.1);
  const near = context.wallAnimationContact(position, right, displacement, false, false, true, true);
  assert.equal(near.wallContact, 'near');
  assert.equal(near.wallSide, 1);
  assert.equal(near.wallLevel, 'upper');
  assert.equal(near.wallFront, false);
  const left = context.wallAnimationContact(position, right.clone().negate(), displacement, false, false, true, true);
  assert.equal(left.wallSide, -1);
  assert.equal(context.wallAnimationContact(position, right, displacement, false, false, true, false).wallContact, null);
  position.x = 0.2;
  assert.equal(context.wallAnimationContact(position, right, displacement, false, false, true, true).wallContact, null);
  blocks.add('0,1,-1');
  const hit = context.wallAnimationContact(position, right, displacement, false, true, false, true);
  assert.equal(hit.wallContact, 'hit');
  assert.equal(hit.wallSide, 0);
  assert.equal(hit.wallLevel, 'upper');
  position.x = 0.5;
  const slide = context.wallAnimationContact(position, right, new THREE.Vector3(0.1, 0, -0.1), true, false, true, true);
  assert.equal(slide.wallContact, 'slide');
  assert.equal(slide.wallSide, 1);
});

test('wall contact identifies lower, upper and combined obstacle heights', () => {
  const start = source.indexOf('        function wallAnimationContact(');
  const end = source.indexOf('        function waterVerticalVelocity(', start);
  const blocks = new Set();
  const context = vm.createContext({
    THREE, playerEyeHeight: 1.8, playerBodyHeight: 1.9,
    createBodyProbe: position => new THREE.Box3(
      new THREE.Vector3(position.x - 0.48, position.y - 1.72, position.z - 0.48),
      new THREE.Vector3(position.x + 0.48, position.y + 0.1, position.z + 0.48)),
    isSolidBlockAt: (x, y, z) => blocks.has(`${x},${y},${z}`)
  });
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.5, 1.8, 0.5);
  const right = new THREE.Vector3(1, 0, 0);
  const displacement = new THREE.Vector3(0.1, 0, 0);
  for (const [heights, expected] of [[[0], 'lower'], [[1], 'upper'], [[0, 1], 'both']]) {
    blocks.clear();
    for (const y of heights) blocks.add(`1,${y},0`);
    const hit = context.wallAnimationContact(position, right, displacement, true, false, false, true);
    assert.equal(hit.wallLevel, expected);
    const near = context.wallAnimationContact(position, right, displacement, false, false, false, true);
    assert.equal(near.wallLevel, expected);
    if (expected === 'lower') {
      assert.equal(hit.wallBlock.x, 1);
      assert.equal(hit.wallBlock.y, 0);
      assert.equal(hit.wallBlock.z, 0);
      assert.equal(near.wallBlock.y, 0);
    } else {
      assert.equal(hit.wallBlock, null);
      assert.equal(near.wallBlock, null);
    }
  }
  blocks.clear();
  blocks.add('1,-1,0');
  blocks.add('1,2,0');
  assert.equal(context.wallAnimationContact(position, right, displacement, false, false, false, true).wallContact, null);
  blocks.clear();
  blocks.add('1,1,1');
  position.z = 0.8;
  assert.equal(context.wallAnimationContact(position, right, displacement, true, false, false, true).wallLevel, 'upper');
  blocks.add('1,0,0');
  const mixed = context.wallAnimationContact(position, right, displacement, true, false, false, true);
  assert.equal(mixed.wallLevel, 'both');
  assert.equal(mixed.wallBlock.y, 0);
  assert.equal(mixed.wallBlock.z, 0);
  position.y += 0.25;
  assert.equal(context.wallAnimationContact(position, right, displacement, true, false, false, true).wallLevel, 'both');
  blocks.clear();
  blocks.add('0,0,-1');
  position.set(0.5, 1.8, 0.5);
  const forwardCollision = new THREE.Vector3(0, 0, -0.1);
  for (const [degrees, expected] of [[0, true], [40, true], [60, false]]) {
    const yaw = degrees * Math.PI / 180;
    const facingRight = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const hit = context.wallAnimationContact(position, facingRight, forwardCollision, false, true, false, true);
    assert.equal(hit.wallFront, expected);
  }
});

test('facing a nearby block detects its height without movement input', () => {
  const start = source.indexOf('        function wallAnimationContact(');
  const end = source.indexOf('        function waterVerticalVelocity(', start);
  const blocks = new Set();
  const context = vm.createContext({
    THREE, playerEyeHeight: 1.8, playerBodyHeight: 1.9,
    createBodyProbe: position => new THREE.Box3(
      new THREE.Vector3(position.x - 0.48, position.y - 1.72, position.z - 0.48),
      new THREE.Vector3(position.x + 0.48, position.y + 0.1, position.z + 0.48)),
    isSolidBlockAt: (x, y, z) => blocks.has(`${x},${y},${z}`)
  });
  vm.runInContext(source.slice(start, end), context);
  const position = new THREE.Vector3(0.5, 1.8, 0.6);
  const right = new THREE.Vector3(1, 0, 0);
  const stopped = new THREE.Vector3();
  for (const [heights, level] of [[[0], 'lower'], [[1], 'upper'], [[0, 1], 'both']]) {
    blocks.clear();
    for (const y of heights) blocks.add(`0,${y},-1`);
    const contact = context.wallAnimationContact(position, right, stopped, false, false, false, true);
    assert.equal(contact.wallContact, 'near');
    assert.equal(contact.wallSide, 0);
    assert.equal(contact.wallFront, true);
    assert.equal(contact.wallLevel, level);
    if (level === 'lower') assert.equal(contact.wallBlock.y, 0);
  }
  position.x = 0.1;
  blocks.clear();
  blocks.add('0,1,-1');
  blocks.add('-1,0,0');
  const corner = context.wallAnimationContact(position, right, stopped, false, false, false, true);
  assert.equal(corner.wallFront, true);
  assert.equal(corner.wallLevel, 'upper');
  assert.equal(corner.wallBlock, null);
  position.x = 0.5;
  blocks.clear();
  blocks.add('0,1,-1');
  assert.equal(context.wallAnimationContact(position, right, stopped, false, false, false, false).wallContact, null);
  position.z = 0.9;
  assert.equal(context.wallAnimationContact(position, right, stopped, false, false, false, true).wallContact, null);
  position.z = 0.6;
  blocks.clear();
  blocks.add('0,0,1');
  assert.equal(context.wallAnimationContact(position, right, stopped, false, false, false, true).wallContact, null);
});

test('player collision box blocks trees while fitting through a one-block passage', () => {
  const start = source.indexOf('        function createBodyProbe(');
  const end = source.indexOf('        function isSolidBlockAt(', start);
  const radius = source.match(/const playerRadius = ([\d.]+);/);
  assert.ok(start !== -1 && end !== -1 && radius);
  const context = vm.createContext({
    THREE, playerRadius: Number(radius[1]), playerEyeHeight: 1.8, playerBodyHeight: 1.9,
    isSolidBlockAt: (x, y) => (x === -1 || x === 1) && y >= 0 && y <= 1
  });
  vm.runInContext(source.slice(start, end), context);
  const centered = new THREE.Vector3(0.5, 1.8, 0.5);
  const forward = centered.clone().add(new THREE.Vector3(0, 0, 0.2));
  assert.equal(context.canMoveTo(forward, centered), true);
  const intoTree = centered.clone().add(new THREE.Vector3(0.03, 0, 0));
  assert.equal(context.canMoveTo(intoTree, centered), false);
  assert.ok(Math.abs(context.createBodyProbe(centered).max.x - 0.98) < 1e-10);
});

test('remote players receive sprint braking state', () => {
  const start = source.indexOf('        function updateRemotePlayer(');
  const end = source.indexOf("        socket.on('state'", start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    THREE, standingPlayerEyeHeight: 1.8, crouchedPlayerEyeHeight: 1.5, avatarFactory: {setFacingYaw() {}}
  });
  vm.runInContext(source.slice(start, end), context);
  const remote = {avatar: {root: new THREE.Group()}, lastPosition: new THREE.Vector3()};
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.8, z: 0, braking: true});
  assert.equal(remote.animation.moving, true);
  assert.equal(remote.animation.braking, true);
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.8, z: 0, braking: false});
  assert.equal(remote.animation.braking, false);
  context.updateRemotePlayer(remote, {x: 0.2, y: 1.5, z: 0, crouching: true});
  assert.equal(remote.animation.crouching, true);
  assert.equal(remote.avatar.root.position.y, 0);
  context.updateRemotePlayer(remote, {x: 0.8, y: 1.5, z: 0, moving: false, horizontalSpeed: 0});
  assert.equal(remote.animation.moving, false);
  assert.equal(remote.animation.horizontalSpeed, 0);
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, moving: true, horizontalSpeed: 6.2});
  assert.equal(remote.animation.moving, true);
  assert.equal(remote.animation.horizontalSpeed, 6.2);
  const wallBlock = {x: -1, y: 0, z: 0};
  context.updateRemotePlayer(remote, {x: 0.9, y: 1.5, z: 0, wallContact: 'near', wallSide: -1, wallLevel: 'lower', wallBlock, wallFront: true});
  assert.equal(remote.animation.wallContact, 'near');
  assert.equal(remote.animation.wallSide, -1);
  assert.equal(remote.animation.wallLevel, 'lower');
  assert.equal(remote.animation.wallBlock, wallBlock);
  assert.equal(remote.animation.wallFront, true);
});

test('crouching preserves foot position and cannot stand through a ceiling', () => {
  const stanceStart = source.indexOf('        function restorePlayerStance(');
  const collisionEnd = source.indexOf('        function canMoveTo(', stanceStart);
  assert.ok(stanceStart !== -1 && collisionEnd !== -1);
  let ceiling = true;
  const camera = {position: new THREE.Vector3(0.5, 2.1, 0.5)};
  const context = vm.createContext({
    THREE, camera, standingPlayerEyeHeight: 1.8, crouchedPlayerEyeHeight: 1.5,
    playerEyeHeight: 1.8, playerBodyHeight: 1.9, playerRadius: 0.2, crouching: false,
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
