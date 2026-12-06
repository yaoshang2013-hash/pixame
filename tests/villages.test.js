const test = require('node:test');
const assert = require('node:assert/strict');
const terrain = require('../terrain.js');
const villages = require('../villages.js');

test('villages vary by biome and size while staying dry and supported', () => {
  const sampler = terrain.create(1).sampleTerrainColumn;
  const generator = villages.create(1, sampler);
  const first = generator.villageAt(-5, 4);
  const snowy = generator.villageAt(-6, -2);
  assert.ok(first);
  assert.ok(snowy);
  assert.notEqual(first.biome, snowy.biome);
  assert.ok(first.houseCount >= 3 && first.houseCount <= 15);
  assert.equal(first.villagers.length, first.houseCount);
  assert.equal(first.chests.length, Math.min(first.houseCount, 3));
  assert.deepEqual(first, villages.create(1, sampler).villageAt(-5, 4));
  assert.equal(new Set(first.blocks.map(([x, y, z]) => `${x},${y},${z}`)).size, first.blocks.length);
  assert.ok(first.blocks.some(([, , , type]) => type === 'dirt'));
  assert.ok(first.blocks.some(([, , , type]) => type.endsWith('planks')));
  for (const [x, y, z] of first.blocks) {
    const column = sampler(x, z);
    assert.equal(column.isWater, false);
    assert.ok(y >= column.height);
  }
});

test('chunk partitions reproduce one village without missing or duplicated blocks', () => {
  const generator = villages.create(1, terrain.create(1).sampleTerrainColumn);
  const village = generator.villageAt(-5, 4);
  assert.ok(village);
  const assembled = [];
  for (let x = -20; x < -16; x++) for (let z = 16; z < 20; z++) {
    assembled.push(...generator.forChunk(x, z).blocks);
  }
  const key = ([x, y, z, type]) => `${x},${y},${z},${type}`;
  assert.deepEqual(assembled.map(key).sort(), village.blocks.map(key).sort());
});

test('default room seeds have villages within a reasonable distance of spawn', () => {
  for (const seed of [1, 2, 3]) {
    const generator = villages.create(seed, terrain.create(seed).sampleTerrainColumn);
    const nearby = [];
    for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
      const village = generator.villageAt(x, z);
      if (village) nearby.push(Math.hypot(village.centerX, village.centerZ));
    }
    assert.ok(nearby.some(distance => distance <= 600), `seed ${seed}: no nearby village`);
  }
});

test('irregular houses have varied roofs and connected roads to every entrance', () => {
  const sampler = terrain.create(1).sampleTerrainColumn;
  const generator = villages.create(1, sampler);
  const villagesToCheck = [generator.villageAt(-5, 4), generator.villageAt(-8, -7)];
  assert.equal(villagesToCheck[1].houseCount, 15);
  assert.ok(new Set(villagesToCheck[1].houses.map(house => house.height)).size > 1);
  for (const village of villagesToCheck) {
    const blocks = new Map(village.blocks.map(([x, y, z, type]) => [`${x},${y},${z}`, type]));
    const typeAt = (x, y, z) => blocks.get(`${village.centerX + x},${y},${village.centerZ + z}`);
    const species = sampler(village.centerX, village.centerZ).treeSpecies;
    const wood = species && species !== 'oak' ? `${species}_wood` : 'wood';
    const planks = species && species !== 'oak' ? `${species}_planks` : 'planks';
    assert.ok(new Set(village.houses.map(house => house.style)).size >= 3);
    assert.ok(new Set(village.houses.map(house => house.facing)).size >= 2);
    assert.ok(new Set(village.houses.map(house => house.x)).size >= 5);
    assert.ok(new Set(village.houses.map(house => house.z)).size >= 5);

    const road = new Map(village.blocks.filter(([, , , type]) => type === 'dirt')
      .map(([x, y, z]) => [`${x - village.centerX},${z - village.centerZ}`, y]));
    const connected = new Set(['0,0']);
    const queue = [[0, 0]];
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${z + dz}`;
        if (road.has(key) && !connected.has(key) &&
            Math.abs(road.get(key) - road.get(`${x},${z}`)) <= 1) {
          connected.add(key);
          queue.push([x + dx, z + dz]);
        }
      }
    }
    for (const center of village.roadCenters) {
      const x = center.x - village.centerX, z = center.z - village.centerZ;
      assert.ok(connected.has(`${x},${z}`));
      const heights = [];
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        assert.ok(road.has(`${x + dx},${z + dz}`), 'road center must have a 3×3 footprint');
        heights.push(road.get(`${x + dx},${z + dz}`));
      }
      assert.ok(Math.max(...heights) - Math.min(...heights) <= 1, 'road must not have cliffs across its width');
    }
    for (const [index, house] of village.houses.entries()) {
      assert.ok(connected.has(`${house.entranceX},${house.entranceZ}`));
      assert.equal(typeAt(house.doorX, house.height + 1, house.doorZ), undefined);
      assert.equal(typeAt(house.doorX, house.height + 2, house.doorZ), undefined);
      assert.equal(typeAt(house.x, house.height + 4, house.z), planks);
      assert.equal(typeAt(house.x, house.height + 6, house.z), house.style === 0 ? undefined : wood);
      const direction = [[1, 0], [0, 1], [-1, 0], [0, -1]][house.facing];
      for (let offset = -1; offset <= 1; offset++) {
        assert.equal(road.get(`${house.entranceX + direction[1] * offset},${house.entranceZ + direction[0] * offset}`), house.height);
      }
      const villager = village.villagers[index];
      assert.equal(villager.x, village.centerX + house.entranceX + 0.5);
      assert.equal(villager.z, village.centerZ + house.entranceZ + 0.5);
      for (const other of village.houses.slice(index + 1)) {
        assert.ok(Math.abs(house.x - other.x) > house.halfX + other.halfX + 4 ||
          Math.abs(house.z - other.z) > house.halfZ + other.halfZ + 4);
      }
    }
  }
});
