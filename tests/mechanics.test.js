const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const THREE = require('three');
const {loadOfficialMechanics, unpackOfficialMechanics} = require('../mods/mechanics-package.js');
const mechanics = loadOfficialMechanics().runtime;
const createMechanicalVisuals = require('../mods/mechanics/visuals.js');

test('only the unchanged official mechanics package can be loaded', () => {
  const file = path.join(__dirname, '..', 'mods', 'mechanics.pixmod');
  const bytes = fs.readFileSync(file);
  const entries = unpackOfficialMechanics(bytes);
  for (const name of ['content.js', 'recipes.js', 'runtime.js', 'visuals.js']) {
    assert.deepEqual(Buffer.from(entries[name]), fs.readFileSync(path.join(__dirname, '..', 'mods', 'mechanics', name)));
  }
  for (const name of Object.keys(entries).filter(name => name.startsWith('textures/'))) {
    assert.deepEqual(Buffer.from(entries[name]), fs.readFileSync(path.join(__dirname, '..', 'assets', name)));
  }
  const tampered = Buffer.from(bytes);
  tampered[tampered.length - 1] ^= 1;
  assert.throws(() => unpackOfficialMechanics(tampered), /integrity hash/);
});

function world(parts) {
  return new Map(parts.map(([x, y, z, placedType, axis = 'x']) => [
    mechanics.key(x, y, z), {x, y, z, placedType, axis}
  ]));
}

test('shafts transmit along their axis and gears reverse and change speed', () => {
  const blocks = world([
    [0, 0, 0, 'turn_crank'], [1, 0, 0, 'shaft'], [2, 0, 0, 'large_gear'],
    [2, 1, 0, 'small_gear'], [3, 1, 0, 'shaft'], [2, 2, 0, 'large_gear'],
    [1, 0, 1, 'shaft'], [4, 1, 0, 'shaft', 'y']
  ]);
  const {speeds} = mechanics.network(blocks, '0,0,0');
  assert.equal(speeds.get('1,0,0'), 1);
  assert.equal(speeds.get('2,0,0'), 1);
  assert.equal(speeds.get('2,1,0'), -2);
  assert.equal(speeds.get('3,1,0'), -2);
  assert.equal(speeds.get('2,2,0'), 1);
  assert.equal(speeds.has('1,0,1'), false);
  assert.equal(speeds.has('4,1,0'), false);
});

test('incompatible loops stop rather than assign contradictory speeds', () => {
  const blocks = world([
    [0, 0, 0, 'turn_crank'], [1, 0, 0, 'small_gear'], [2, 0, 0, 'small_gear'],
    [1, 1, 0, 'large_gear'], [2, 1, 0, 'small_gear']
  ]);
  assert.match(mechanics.network(blocks, '0,0,0').error, /Conflicting/);
});

test('oversized networks report an error instead of partially transmitting', () => {
  const blocks = world(Array.from({length: 2049}, (_, x) => [x, 0, 0, x ? 'shaft' : 'turn_crank']));
  assert.match(mechanics.network(blocks, '0,0,0').error, /too large/);
  assert.match(mechanics.createRuntime().begin(blocks, '0,0,0', 0).error, /too large/);
});

test('turns last one 32 RPM revolution, reject overlapping sources and preserve final angles', () => {
  const blocks = world([[0, 0, 0, 'turn_crank'], [1, 0, 0, 'small_gear'],
    [1, 1, 0, 'large_gear'], [2, 1, 0, 'turn_crank']]);
  const runtime = mechanics.createRuntime();
  const first = runtime.begin(blocks, '0,0,0', 1000);
  assert.equal(first.turn.duration, 1875);
  assert.equal(first.turn.parts.find(part => part.key === '1,1,0').multiplier, -0.5);
  assert.match(runtime.begin(blocks, '2,1,0', 2874).error, /still turning/);
  assert.equal(runtime.locked(1, 2, 0, 2874), true);
  assert.equal(runtime.snapshot(2000).active.length, 1);
  assert.equal(runtime.locked(1, 2, 0, 2875), false);
  const second = runtime.begin(blocks, '0,0,0', 2875);
  assert.equal(second.turn.parts.find(part => part.key === '1,1,0').angle, -Math.PI);
  assert.equal(mechanics.crankCapacity, 256);
});

test('mechanical models preserve axis, facing and hit information', () => {
  const createMechanicalModel = createMechanicalVisuals(THREE, new Set(), mechanics.key,
    {createElement: () => ({getContext: () => ({fillRect() {}})})});
  for (const [type, axis, facing] of [['shaft', 'x', 1], ['turn_crank', 'x', -1],
    ['small_gear', 'y', 1], ['large_gear', 'z', 1]]) {
    const root = createMechanicalModel(type, 2, 3, 4, {axis, facing});
    const direction = new THREE.Vector3(1, 0, 0).applyQuaternion(root.quaternion);
    const expected = new THREE.Vector3(axis === 'x' ? facing : 0, axis === 'y' ? facing : 0, axis === 'z' ? facing : 0);
    assert.ok(direction.distanceTo(expected) < 1e-10);
    let meshes = 0;
    root.traverse(object => {
      if (!object.isMesh) return;
      meshes++;
      assert.equal(object.userData.blockType, type);
      assert.equal(object.userData.worldPos.x, 2);
      assert.equal(object.userData.worldPos.y, 3);
      assert.equal(object.userData.worldPos.z, 4);
    });
    assert.ok(meshes > 0);
  }
  for (const type of ['small_gear', 'large_gear']) {
    for (const axis of ['x', 'y', 'z']) {
      const root = createMechanicalModel(type, 2, 3, 4, {axis});
      root.updateMatrixWorld(true);
      const axle = root.children[0].children.find(mesh => mesh.scale.x === 1);
      assert.ok(axle, `${type} must reach both block faces`);
      const bounds = new THREE.Box3().setFromObject(axle);
      const coordinate = {x: 2, y: 3, z: 4}[axis];
      assert.ok(Math.abs(bounds.min[axis] - coordinate) < 1e-6);
      assert.ok(Math.abs(bounds.max[axis] - coordinate - 1) < 1e-6);
    }
  }
});
