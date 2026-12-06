const terrain = require('./terrain.js');
const villages = require('./villages.js');
const caves = require('./caves.js');
const biomes = require('./biomes.js');

function create(seed, worldEdits, savedDogs, saveDogs) {
  const sampler = terrain.create(seed).sampleTerrainColumn;
  const generator = villages.create(seed, sampler);
  const solidCache = new WeakMap();
  const entities = new Map();
  let step = 0;

  function villageBlocks(village) {
    if (!solidCache.has(village)) {
      solidCache.set(village, new Set(village.blocks.map(([x, y, z]) => `${x},${y},${z}`)));
    }
    return solidCache.get(village);
  }

  function solid(x, y, z) {
    const key = `${x},${y},${z}`;
    const edit = worldEdits.get(key);
    if (edit?.placedType) return edit.placedType !== 'short_grass';
    if (edit?.removed) return false;
    const village = generator.villageAt(Math.floor(x / villages.regionSize), Math.floor(z / villages.regionSize));
    if (village && villageBlocks(village).has(key)) return true;
    if (y === -32) return true;
    if (y < -32) return false;
    const column = sampler(x, z);
    if (y < -4) return !caves.contains(caves.sample(x, z, seed, biomes.sampleClimate(x, z, seed)), y);
    if (column.isWater) return y === -3 || y === -2;
    if (y < 0) return true;
    if (y >= column.height) return false;
    const mountain = caves.mountainProfile(x, z, seed, sampler);
    return !caves.contains(mountain, y) ||
      !!mountain && (mountain.support && y >= mountain.floor && y <= mountain.ceiling ||
        mountain.beam && y === mountain.ceiling);
  }

  function standAt(x, z, nearY, height = 1) {
    const base = Math.round(nearY);
    for (const offset of [0, 1, -1, 2, -2]) {
      const y = base + offset;
      if (solid(x, y - 1, z) && !solid(x, y, z) &&
          (height === 1 || !solid(x, y + 1, z))) return y;
    }
    return null;
  }

  function addVillage(village) {
    const nodes = new Map(village.roadCenters.map(node => [`${node.x},${node.z}`, node]));
    for (const villager of village.villagers) {
      if (entities.has(`villager:${villager.id}`)) continue;
      if (standAt(Math.floor(villager.x), Math.floor(villager.z), villager.y, 2) !== villager.y) continue;
      entities.set(`villager:${villager.id}`, {id: `villager:${villager.id}`, kind: 'villager',
        x: villager.x, y: villager.y, z: villager.z, nodes});
    }
    for (let i = 0; i < Math.min(2, village.roadCenters.length); i++) {
      const id = `dog:${village.id}:${i}`;
      if (entities.has(id)) continue;
      const home = village.roadCenters[Math.floor(village.roadCenters.length * (i + 1) / 3)];
      if (standAt(home.x, home.z, home.y) !== home.y) continue;
      const saved = savedDogs[id];
      entities.set(id, {id, kind: 'dog', x: home.x + 0.5, y: home.y, z: home.z + 0.5,
        owner: saved?.owner || null, nodes, home: {x: home.x + 0.5, y: home.y, z: home.z + 0.5}});
    }
  }

  function nearbyVillages(players) {
    for (const player of players) {
      if (!Number.isFinite(player.x) || !Number.isFinite(player.z) ||
          Math.abs(player.x) >= 100000 || Math.abs(player.z) >= 100000) continue;
      const regionX = Math.floor(player.x / villages.regionSize);
      const regionZ = Math.floor(player.z / villages.regionSize);
      for (let x = regionX - 1; x <= regionX + 1; x++) for (let z = regionZ - 1; z <= regionZ + 1; z++) {
        const village = generator.villageAt(x, z);
        if (village && Math.hypot(player.x - village.centerX, player.z - village.centerZ) <= 120) {
          addVillage(village);
        }
      }
    }
  }

  function wander(entity) {
    if (!entity.nodes) return;
    const salt = Array.from(entity.id).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0);
    if ((step + salt) % 4 !== 0) return;
    const x = Math.floor(entity.x), z = Math.floor(entity.z);
    let neighbors = [[1, 0], [0, 1], [-1, 0], [0, -1]]
      .map(([dx, dz]) => entity.nodes.get(`${x + dx},${z + dz}`))
      .filter(node => node && Math.abs(node.y - entity.y) <= 1 &&
        (entity.kind !== 'dog' || Math.hypot(node.x + 0.5 - entity.home.x, node.z + 0.5 - entity.home.z) <= 10) &&
        standAt(node.x, node.z, node.y, entity.kind === 'villager' ? 2 : 1) === node.y);
    if (neighbors.length > 1) {
      const forward = neighbors.filter(node => `${node.x},${node.z}` !== entity.previousCell);
      if (forward.length) neighbors = forward;
    }
    if (!neighbors.length) return;
    const next = neighbors[(Math.floor((step + salt) / 4) + salt) % neighbors.length];
    entity.previousCell = `${x},${z}`;
    entity.x = next.x + 0.5;
    entity.y = next.y;
    entity.z = next.z + 0.5;
  }

  function update(players) {
    step++;
    const online = Object.values(players).filter(player => ['x', 'y', 'z'].every(axis =>
      Number.isFinite(player[axis]) && Math.abs(player[axis]) < 100000));
    nearbyVillages(online);
    for (const [id, dog] of Object.entries(savedDogs)) {
      if (!entities.has(id) && online.some(player => player.accountId === dog.owner)) {
        entities.set(id, {id, kind: 'dog', ...dog.home, home: dog.home, owner: dog.owner});
      }
    }
    for (const [id, entity] of entities) {
      const owner = entity.owner && online.find(player => player.accountId === entity.owner);
      if (!owner && !online.some(player => Math.hypot(player.x - entity.x, player.z - entity.z) <= 140)) {
        entities.delete(id);
        continue;
      }
      if (entity.kind === 'villager') {
        wander(entity);
      } else if (owner) {
        const distance = Math.hypot(owner.x - entity.x, owner.z - entity.z);
        if (distance <= 2.5) continue;
        const ownerFeet = owner.y - (owner.crouching ? 1.5 : 1.8);
        const targetX = Math.floor(owner.x), targetZ = Math.floor(owner.z);
        if (distance > 16 || Math.abs(ownerFeet - entity.y) > 5) {
          for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1]]) {
            const x = targetX + dx, z = targetZ + dz;
            const y = standAt(x, z, ownerFeet);
            if (y === null) continue;
            entity.x = x + 0.5; entity.y = y; entity.z = z + 0.5;
            break;
          }
        } else {
          const x = Math.floor(entity.x), z = Math.floor(entity.z);
          const candidates = [[1, 0], [-1, 0], [0, 1], [0, -1]]
            .map(([dx, dz]) => ({x: x + dx, z: z + dz}))
            .sort((a, b) => Math.hypot(a.x - owner.x, a.z - owner.z) -
              Math.hypot(b.x - owner.x, b.z - owner.z));
          for (const next of candidates) {
            const y = standAt(next.x, next.z, entity.y);
            if (y === null || Math.abs(y - entity.y) > 1) continue;
            entity.x = next.x + 0.5; entity.y = y; entity.z = next.z + 0.5;
            break;
          }
        }
      } else {
        wander(entity);
      }
    }
  }

  function snapshot(player) {
    return Array.from(entities.values())
      .filter(entity => Math.hypot(player.x - entity.x, player.z - entity.z) <= 100)
      .map(({id, kind, x, y, z, owner}) => ({id, kind, x, y, z, owner: owner || null}));
  }

  function tame(id, player) {
    const dog = entities.get(id);
    if (!dog || dog.kind !== 'dog') return {error: 'Dog not found.'};
    if (Math.hypot(player.x - dog.x, player.y - dog.y, player.z - dog.z) > 5) {
      return {error: 'Move closer to the dog.'};
    }
    if (dog.owner) return {error: dog.owner === player.accountId ? 'This dog already follows you.' : 'This dog already has an owner.'};
    const next = {...savedDogs, [id]: {owner: player.accountId, home: dog.home}};
    try {
      saveDogs(next);
    } catch (error) {
      console.error('Failed to save tamed dog:', error);
      return {error: 'Could not save your dog.'};
    }
    savedDogs[id] = next[id];
    dog.owner = player.accountId;
    return {ok: true};
  }

  return {update, snapshot, tame};
}

module.exports = {create};
