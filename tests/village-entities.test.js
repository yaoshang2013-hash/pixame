const test = require('node:test');
const assert = require('node:assert/strict');
const terrain = require('../terrain.js');
const villages = require('../villages.js');
const entities = require('../village-entities.js');

const owner = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function fixture(save = () => {}) {
  const village = villages.create(1, terrain.create(1).sampleTerrainColumn).villageAt(-5, 4);
  const state = {};
  const edits = new Map();
  const simulation = entities.create(1, edits, state, save);
  const player = {accountId: owner, x: village.centerX + 0.5, y: village.height + 2.8, z: village.centerZ + 0.5};
  simulation.update({player});
  return {village, simulation, state, player, edits};
}

test('villagers and multiple dogs are shared, and dog ownership survives reload', () => {
  let saved;
  const {village, simulation, state, player} = fixture(value => { saved = structuredClone(value); });
  const initial = simulation.snapshot(player);
  assert.equal(initial.filter(entity => entity.kind === 'villager').length, village.houseCount);
  const dogs = initial.filter(entity => entity.kind === 'dog');
  assert.equal(dogs.length, 2);
  for (const dog of dogs) {
    Object.assign(player, {x: dog.x, y: dog.y + 1.8, z: dog.z});
    assert.deepEqual(simulation.tame(dog.id, player), {ok: true});
  }
  assert.equal(Object.keys(saved).length, 2);
  assert.deepEqual(state, saved);
  assert.match(simulation.tame(dogs[0].id, {...player, accountId: other}).error, /owner|closer/);
  const restarted = entities.create(1, new Map(), structuredClone(saved), () => {});
  restarted.update({player});
  assert.deepEqual(restarted.snapshot(player).filter(entity => entity.kind === 'dog').map(dog => dog.owner), [owner, owner]);
});

test('taming rejects distant players and save errors without changing ownership', () => {
  const {simulation, player, state} = fixture(() => { throw new Error('test failure'); });
  const dog = simulation.snapshot(player).find(entity => entity.kind === 'dog');
  assert.match(simulation.tame(dog.id, {...player, x: dog.x + 10, y: dog.y, z: dog.z}).error, /closer/);
  const previous = console.error;
  console.error = () => {};
  try {
    assert.match(simulation.tame(dog.id, {...player, x: dog.x, y: dog.y + 1.8, z: dog.z}).error, /save/);
  } finally {
    console.error = previous;
  }
  assert.deepEqual(state, {});
  assert.equal(simulation.snapshot(player).find(entity => entity.id === dog.id).owner, null);
});

test('villagers walk on village roads and owned dogs move toward their owner', () => {
  const {simulation, player} = fixture();
  const initial = simulation.snapshot(player);
  const villager = initial.find(entity => entity.kind === 'villager');
  const dog = initial.find(entity => entity.kind === 'dog');
  Object.assign(player, {x: dog.x, y: dog.y + 1.8, z: dog.z});
  assert.equal(simulation.tame(dog.id, player).ok, true);
  player.x += 8;
  for (let i = 0; i < 8; i++) simulation.update({player});
  const after = simulation.snapshot(player);
  const walked = after.find(entity => entity.id === villager.id);
  const followed = after.find(entity => entity.id === dog.id);
  assert.ok(walked.x !== villager.x || walked.z !== villager.z);
  assert.ok(Math.hypot(followed.x - player.x, followed.z - player.z) < 8);
});

test('a dog cannot walk through player-built blocks', () => {
  const {simulation, player, edits} = fixture();
  const dog = simulation.snapshot(player).find(entity => entity.kind === 'dog');
  Object.assign(player, {x: dog.x, y: dog.y + 1.8, z: dog.z});
  assert.equal(simulation.tame(dog.id, player).ok, true);
  const x = Math.floor(dog.x), z = Math.floor(dog.z);
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    for (let dy = 0; dy <= 2; dy++) {
      edits.set(`${x + dx},${dog.y + dy},${z + dz}`, {placedType: 'stone', removed: false});
    }
  }
  player.x += 8;
  for (let i = 0; i < 6; i++) simulation.update({player});
  const after = simulation.snapshot(player).find(entity => entity.id === dog.id);
  assert.deepEqual([after.x, after.y, after.z], [dog.x, dog.y, dog.z]);
});

test('wandering animals and villagers cannot walk through player-built blocks', () => {
  for (const kind of ['dog', 'villager']) {
    const {simulation, player, edits} = fixture();
    const entity = simulation.snapshot(player).find(item => item.kind === kind);
    const x = Math.floor(entity.x), z = Math.floor(entity.z);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      for (let dy = 0; dy <= 2; dy++) {
        edits.set(`${x + dx},${entity.y + dy},${z + dz}`, {placedType: 'stone', removed: false});
      }
    }
    for (let i = 0; i < 16; i++) simulation.update({player});
    const after = simulation.snapshot(player).find(item => item.id === entity.id);
    assert.deepEqual([after.x, after.y, after.z], [entity.x, entity.y, entity.z]);
  }
});

test('wild dogs and villagers wander beyond a short back-and-forth path in lobby3', () => {
  const simulation = entities.create(3, new Map(), {}, () => {});
  const player = {accountId: owner, x: 55, y: 8, z: 186};
  const visited = new Map(), previous = new Map();
  for (let tick = 0; tick < 80; tick++) {
    simulation.update({player});
    for (const entity of simulation.snapshot(player)) {
      if (!visited.has(entity.id)) visited.set(entity.id, new Set());
      visited.get(entity.id).add(`${entity.x},${entity.y},${entity.z}`);
      const last = previous.get(entity.id);
      if (last) {
        assert.ok(Math.abs(entity.x - last.x) + Math.abs(entity.z - last.z) <= 1);
        assert.ok(Math.abs(entity.y - last.y) <= 1);
      }
      previous.set(entity.id, entity);
    }
  }
  const dogs = [...visited].filter(([id]) => id.startsWith('dog:0,1:'));
  const villagers = [...visited].filter(([id]) => id.startsWith('villager:0,1:'));
  assert.equal(dogs.length, 2);
  assert.equal(villagers.length, 8);
  for (const [id, positions] of [...dogs, ...villagers]) {
    assert.ok(positions.size >= 5, `${id} wandered only ${positions.size} positions`);
  }
});
