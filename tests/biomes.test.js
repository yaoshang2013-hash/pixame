const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const THREE = require('three');
const biomes = require('../biomes.js');
const caves = require('../caves.js');
const terrain = require('../terrain.js');
const villages = require('../villages.js');
const ruins = require('../ruins.js');

test('ordinary and cave ore veins have different sizes and frequencies', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const oreVeinCache =');
  const end = source.indexOf('        function addGroupedBlock(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    worldBottomY: -32, roomId: 'room', roomSeeds: {room: 1},
    caveProfileAt: x => x >= 0 ? {floor: -28, ceiling: -5} : null,
    mountainProfileAt: () => null
  });
  vm.runInContext(source.slice(start, end), context);
  const counts = new Map(), veins = new Map();
  for (let x = -32; x < 32; x++) for (let z = -32; z < 32; z++) for (let y = -31; y < 0; y++) {
    const type = context.undergroundBlockType(x, y, z);
    if (type === 'gold_ore') assert.ok(y <= -8);
    if (type === 'diamond_ore') assert.ok(y <= -15);
    if (type !== 'stone') {
      counts.set(type, (counts.get(type) || 0) + 1);
      const key = `${Math.floor(x / 4)},${Math.floor(y / 4)},${Math.floor(z / 4)},${type}`;
      veins.set(key, (veins.get(key) || 0) + 1);
    }
    assert.equal(context.undergroundBlockType(x, y, z), type);
  }
  for (const type of ['iron_ore', 'coal_ore', 'gold_ore', 'diamond_ore', 'zinc_ore']) assert.ok(counts.get(type) > 10, type);
  let ordinaryVeins = 0, caveVeins = 0;
  for (let vx = -16; vx < 16; vx++) for (let vy = -6; vy <= -3; vy++) for (let vz = -8; vz < 8; vz++) {
    const blocks = [];
    for (let x = vx * 4; x < vx * 4 + 4; x++) for (let y = vy * 4; y < vy * 4 + 4; y++) {
      for (let z = vz * 4; z < vz * 4 + 4; z++) {
        if (context.undergroundBlockType(x, y, z) !== 'stone') blocks.push([x, y, z]);
      }
    }
    if (!blocks.length) continue;
    assert.equal(blocks.length, vx < 0 ? 8 : 3);
    if (vx < 0) ordinaryVeins++; else caveVeins++;
    const connected = new Set([blocks[0].join(',')]);
    for (let previous = 0; previous !== connected.size;) {
      previous = connected.size;
      for (const [x, y, z] of blocks) {
        if ([[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]]
          .some(([dx,dy,dz]) => connected.has(`${x + dx},${y + dy},${z + dz}`))) connected.add(`${x},${y},${z}`);
      }
    }
    assert.equal(connected.size, blocks.length);
  }
  assert.ok(caveVeins > ordinaryVeins * 1.8);
  assert.equal(context.undergroundBlockType(-1, -32, -1), 'bedrock');
  const firstRoom = context.undergroundBlockType(6, -20, -9);
  context.roomSeeds.room = 2;
  assert.ok(Array.from({length: 32}, (_, x) => context.undergroundBlockType(x, -20, -9))
    .some((type, x) => {
      context.roomSeeds.room = 1;
      const original = context.undergroundBlockType(x, -20, -9);
      context.roomSeeds.room = 2;
      return type !== original;
    }));
  context.roomSeeds.room = 1;
  assert.equal(context.undergroundBlockType(6, -20, -9), firstRoom);
});

test('ruins are deterministic, stay away from spawn and avoid unsuitable terrain', () => {
  const land = () => ({height: 12, isWater: false});
  assert.deepEqual(ruins.blocksForChunk(0, 0, 1, land), []);
  const sites = [];
  for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) {
    const blocks = ruins.blocksForChunk(x, z, 1, land);
    if (blocks.length) {
      sites.push({x, z, blocks});
      assert.deepEqual(blocks, ruins.blocksForChunk(x, z, 1, land));
      assert.ok(blocks.every(([bx, , bz]) => Math.floor(bx / 32) === x && Math.floor(bz / 32) === z));
    }
  }
  assert.ok(sites.length > 10);
  const site = sites[0];
  assert.deepEqual(ruins.blocksForChunk(site.x, site.z, 1, () => ({height: 1, isWater: true})), []);
});

test('new ruins have varied layouts, terrain materials and supported foundations', () => {
  const land = () => ({height: 12, isWater: false, surfaceType: 'grass', snowWeight: 0});
  const sites = [[-15, -10], [-15, 1], [-15, 10], [-14, -15]];
  const layouts = sites.map(([x, z]) => ruins.blocksForChunk(x, z, 1, land));
  const shapes = layouts.map(blocks => {
    const minX = Math.min(...blocks.map(block => block[0]));
    const minZ = Math.min(...blocks.map(block => block[2]));
    return blocks.map(([x, y, z]) => `${x - minX},${y - 12},${z - minZ}`).sort().join(';');
  });
  assert.equal(new Set(shapes).size, 4);
  for (const [index, [x, z]] of sites.entries()) {
    const blocks = layouts[index];
    assert.ok(blocks.length > 40);
    assert.deepEqual(blocks, ruins.blocksForChunk(x, z, 1, land));
    assert.ok(blocks.every(([bx, , bz]) => Math.floor(bx / 32) === x && Math.floor(bz / 32) === z));
    assert.equal(new Set(blocks.map(([bx, y, bz]) => `${bx},${y},${bz}`)).size, blocks.length);
    const desert = ruins.blocksForChunk(x, z, 1, () => ({...land(), surfaceType: 'sand'}));
    const snow = ruins.blocksForChunk(x, z, 1, () => ({...land(), snowWeight: 1}));
    assert.ok(desert.some(block => block[3] === 'sand'));
    assert.ok(snow.some(block => block[3] === 'stone'));
    const sloped = (bx, bz) => ({...land(), height: 12 + Math.abs((bx + bz) % 3)});
    const supported = ruins.blocksForChunk(x, z, 1, sloped);
    const floorColumns = new Set(blocks.filter(([, y]) => y === 12)
      .map(([bx, , bz]) => `${bx},${bz}`));
    const lowest = new Map();
    for (const [bx, y, bz] of supported) {
      const key = `${bx},${bz}`;
      lowest.set(key, Math.min(lowest.get(key) ?? Infinity, y));
    }
    assert.ok(lowest.size > 0);
    for (const [key, y] of lowest) {
      if (!floorColumns.has(key)) continue;
      const [bx, bz] = key.split(',').map(Number);
      assert.equal(y, sloped(bx, bz).height);
    }
    assert.deepEqual(ruins.blocksForChunk(x, z, 1, (bx, bz) => ({
      ...land(), isWater: bx === blocks[0][0] && bz === blocks[0][2]
    })), []);
    assert.deepEqual(ruins.blocksForChunk(x, z, 1, (bx, bz) => ({
      ...land(), height: bx === blocks[0][0] && bz === blocks[0][2] ? 20 : 12
    })), []);
  }
  const shelter = layouts[2];
  const centerX = (Math.min(...shelter.map(block => block[0])) + Math.max(...shelter.map(block => block[0]))) / 2;
  const centerZ = (Math.min(...shelter.map(block => block[2])) + Math.max(...shelter.map(block => block[2]))) / 2;
  const raised = ruins.blocksForChunk(sites[2][0], sites[2][1], 1, (x, z) => ({
    ...land(), height: Math.abs(x - centerX) <= 3 && Math.abs(z - centerZ) <= 3 ? 14 : 12
  }));
  const steps = new Map();
  for (const [x, y, z] of raised) {
    if (Math.abs(x - centerX) <= 3 && Math.abs(z - centerZ) <= 3) continue;
    const key = `${x},${z}`;
    steps.set(key, Math.max(steps.get(key) ?? -Infinity, y));
  }
  assert.deepEqual([...steps.values()].sort((a, b) => a - b), [12, 13]);
  assert.deepEqual(ruins.blocksForChunk(-15, -12, 1, land), [
    [-473,12,-363], [-473,13,-363], [-473,14,-363], [-469,12,-363], [-469,13,-363],
    [-473,12,-359], [-473,13,-359], [-469,12,-359], [-469,13,-359], [-469,14,-359], [-471,12,-361]
  ]);
  for (const seed of [1, 2, 3]) {
    let count = 0;
    for (let x = -20; x <= 20; x++) for (let z = -20; z <= 20; z++) {
      if (ruins.blocksForChunk(x, z, seed, land).length) count++;
    }
    assert.ok(count > 400 && count < 800, `seed ${seed}: ${count}`);
  }
});

test('biome regions span multiple 32-block chunks, including negative coordinates', () => {
  assert.equal(biomes.chunkSize, 32);
  assert.equal(biomes.regionSize, 128);
  const counts = new Map();
  for (let x = -384; x <= 384; x += 32) for (let z = -384; z <= 384; z += 32) {
    const region = biomes.sampleRegion(x + 16, z + 16, 1);
    counts.set(region.name, (counts.get(region.name) || 0) + 1);
  }
  for (const count of counts.values()) assert.ok(count >= 4);
});

test('terrain LOD switches directly from full-resolution surface to distant terrain', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const fullDetailRadius = 80;');
  const end = source.indexOf('        function removeTerrainChunk(', start);
  assert.ok(start !== -1 && end !== -1);
  const projection = { updateProjectionMatrix() {} };
  const context = vm.createContext({
    chunkSize: 32, camera: {...projection}, viewCamera: {...projection},
    gameSettings: {highRenderRadius: 15, lowRenderRadius: 128}
  });
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.lodApi = {terrainLodAtDistance, selectTerrainChunkLods};`, context);
  const distances = [0, 80, 80.1, 480, 480.1, 4096, 4096.1];
  const candidates = distances.map((distance, index) => ({key: String(index), chunkX: index, chunkZ: 0, distance}));
  const selected = context.lodApi.selectTerrainChunkLods(candidates);
  assert.deepEqual(Array.from(selected, chunk => chunk.lod),
    ['high', 'high', 'surface', 'surface']);
  assert.equal(context.lodApi.terrainLodAtDistance(480.1), 'far');
  assert.equal(context.lodApi.terrainLodAtDistance(4096), 'far');
  assert.equal(context.lodApi.terrainLodAtDistance(4096.1), null);
});

test('old and invalid saved render settings preserve other preferences', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const perspectiveModes =');
  const end = source.indexOf('        const gameSettings = loadGameSettings();', start);
  assert.ok(start !== -1 && end !== -1);
  function load(saved) {
    const warnings = [];
    const context = vm.createContext({
      localStorage: {getItem: () => JSON.stringify(saved)},
      console: {warn: message => warnings.push(message), error: message => warnings.push(message)}
    });
    vm.runInContext(`${source.slice(start, end)}\nglobalThis.result = loadGameSettings(); globalThis.error = settingsLoadError;`, context);
    return {settings: context.result, error: context.error, warnings};
  }
  const old = load({cameraSensitivity: 1.5, cameraView: 'thirdBack'});
  assert.equal(old.settings.highRenderRadius, 15);
  assert.equal(old.settings.lowRenderRadius, 128);
  assert.equal(old.settings.renderScale, 1);
  assert.equal(old.settings.cameraSensitivity, 1.5);
  assert.equal(old.settings.cameraView, 'thirdBack');
  assert.equal(old.settings.thirdPersonFacing, 'camera');
  assert.equal(old.settings.thirdPersonDistance, 4.5);
  assert.equal(old.settings.sunRaytrace, false);
  assert.equal(old.settings.lightingQuality, 'off');
  assert.equal(old.error, '');
  const migrated = load({keybindings: {toggleShoulder: ['KeyC'], moveForward: ['KeyI']}});
  assert.deepEqual(Array.from(migrated.settings.keybindings.crouch), ['KeyC']);
  assert.deepEqual(Array.from(migrated.settings.keybindings.toggleShoulder), ['KeyX']);
  assert.deepEqual(Array.from(migrated.settings.keybindings.moveForward), ['KeyI']);
  const conflict = load({keybindings: {toggleShoulder: ['KeyC'], moveForward: ['KeyX']}});
  assert.deepEqual(Array.from(conflict.settings.keybindings.crouch), ['KeyC']);
  assert.deepEqual(Array.from(conflict.settings.keybindings.toggleShoulder), ['KeyZ']);
  assert.deepEqual(Array.from(conflict.settings.keybindings.moveForward), ['KeyX']);
  const valid = load({highRenderRadius: 4, lowRenderRadius: 20});
  assert.equal(valid.settings.highRenderRadius, 4);
  assert.equal(valid.settings.lowRenderRadius, 20);
  assert.equal(load({highRenderRadius: 8, lowRenderRadius: 128}).settings.highRenderRadius, 8);
  const partial = load({lowRenderRadius: 12});
  assert.equal(partial.settings.highRenderRadius, 11);
  assert.equal(partial.settings.lowRenderRadius, 12);
  assert.equal(partial.error, '');
  assert.equal(load({sunRaytrace: true}).settings.sunRaytrace, true);
  assert.equal(load({lightingQuality: 'ultra', godrays: true}).settings.lightingQuality, 'ultra');
  assert.equal(load({thirdPersonFacing: 'movement'}).settings.thirdPersonFacing, 'movement');
  assert.equal(load({thirdPersonDistance: 7}).settings.thirdPersonDistance, 7);
  assert.equal(load({thirdPersonDistance: 100}).settings.thirdPersonDistance, 8);
  assert.equal(load({renderScale: 0.75}).settings.renderScale, 0.75);
  assert.equal(load({renderScale: 4}).settings.renderScale, 1);
  const invalidLighting = load({lightingQuality: 'invalid'});
  assert.equal(invalidLighting.settings.lightingQuality, 'off');
  assert.match(invalidLighting.error, /lighting quality/i);
  for (const bad of [{highRenderRadius: 4.5, lowRenderRadius: 20}, {highRenderRadius: 8, lowRenderRadius: 8},
    {highRenderRadius: 2, lowRenderRadius: 20}, {highRenderRadius: 8, lowRenderRadius: 257}]) {
    const result = load({...bad, cameraSensitivity: 1.5});
    assert.equal(result.settings.highRenderRadius, 15);
    assert.equal(result.settings.lowRenderRadius, 128);
    assert.equal(result.settings.cameraSensitivity, 1.5);
    assert.ok(result.error);
    assert.equal(result.warnings.length, 1);
  }
});

test('low-power preset reduces render cost without changing unrelated settings', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf("        lowPowerPresetButton.addEventListener('click'");
  const end = source.indexOf("        cameraPerspectiveSelect.addEventListener('change'", start);
  assert.ok(start !== -1 && end !== -1);
  let handler;
  const calls = [];
  const context = vm.createContext({
    lowPowerPresetButton: {addEventListener: (name, callback) => { handler = callback; }},
    gameSettings: {cameraView: 'thirdBack', highRenderRadius: 8, lowRenderRadius: 128,
      renderScale: 1, sunRaytrace: true, godrays: true, lightingQuality: 'high'},
    applySunRaytraceSettings: () => calls.push('sun'),
    applyGodraysSettings: () => calls.push('godrays'),
    applyLightingSettings: () => calls.push('lighting'),
    applyTerrainRenderSettings: () => calls.push('terrain'),
    renderSettings: () => calls.push('render'),
    saveGameSettings: () => { calls.push('save'); return true; },
    settingsMessage: {textContent: ''}
  });
  vm.runInContext(source.slice(start, end), context);
  handler();
  assert.equal(context.gameSettings.highRenderRadius, 4);
  assert.equal(context.gameSettings.lowRenderRadius, 32);
  assert.equal(context.gameSettings.renderScale, 0.75);
  assert.equal(context.gameSettings.sunRaytrace, false);
  assert.equal(context.gameSettings.godrays, false);
  assert.equal(context.gameSettings.lightingQuality, 'off');
  assert.equal(context.gameSettings.cameraView, 'thirdBack');
  assert.deepEqual(calls, ['sun', 'godrays', 'lighting', 'terrain', 'render', 'save']);
  assert.match(context.settingsMessage.textContent, /applied/);
});

test('lower render distances unload chunks and cancel obsolete far terrain generation', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const fullDetailRadius = 80;');
  const end = source.indexOf('        scene.add(floorGroup);', start);
  assert.ok(start !== -1 && end !== -1);
  const scheduled = [], removed = [];
  let samples = 0, geometryDisposed = 0, materialDisposed = 0;
  const oldMesh = {traverse() {}, geometry: {dispose: () => geometryDisposed++}, material: {dispose: () => materialDisposed++}};
  const oldChunk = {group: {traverse() {}}, waterKeys: ['water'], treeKeys: ['tree'], lod: 'surface', caveDetail: false};
  const context = vm.createContext({
    THREE, chunkSize: 32, gameSettings: {highRenderRadius: 8, lowRenderRadius: 128},
    camera: {position: {x: 0, y: 2, z: 0}, updateProjectionMatrix() {}},
    viewCamera: {updateProjectionMatrix() {}},
    scene: {background: {setHex() {}}},
    terrainChunks: new Map([['20,0', oldChunk]]), activeWaterCells: new Set(['water']), activeTreeBlocks: new Set(['tree']),
    floorGroup: {add() {}, remove: object => removed.push(object)},
    disposeTerrainGeometries() {}, updateBlockShadowCasting() {},
    requestAnimationFrame: callback => scheduled.push(callback), performance: {now: () => 0},
    sampleTerrainColumn: (x, z) => {
      samples++;
      const tree = x >= 320 && x < 328 && z >= 8 && z < 16;
      return {isWater: false, height: x < 0 ? 2 : 10, surfaceType: 'grass',
        treeSpecies: tree ? 'oak' : null, treeDensity: tree ? 1 : 0};
    },
    treeGeometries: {}, woodGeo: new THREE.BoxGeometry(), leavesGeo: new THREE.BoxGeometry(),
    blockMat: new THREE.MeshBasicMaterial(), leavesMaterial: new THREE.MeshBasicMaterial(),
    waterLevel: 0, blockTexture: new THREE.Texture(), atlasTileCount: 48, roomId: 'test', lastTerrainLodX: 0, lastTerrainLodZ: 0,
    currentTerrainChunkX: 0, currentTerrainChunkZ: 0, lastCaveView: false
  });
  vm.runInContext(`${source.slice(start, end)}\nglobalThis.setMesh = mesh => { distantTerrainMesh = mesh; };
    globalThis.getState = () => ({chunkSearchRadius, pendingTerrainChunks, distantTerrainMesh, distantTerrainGeneration});`, context);
  context.updateDistantTerrain(0, 0);
  const obsolete = scheduled.shift();
  context.setMesh(oldMesh);
  context.gameSettings.highRenderRadius = 3;
  context.gameSettings.lowRenderRadius = 12;
  context.applyTerrainRenderSettings();
  assert.ok(removed.includes(oldMesh));
  assert.ok(removed.includes(oldChunk.group));
  assert.equal(geometryDisposed, 1);
  assert.equal(materialDisposed, 1);
  assert.equal(context.terrainChunks.size, 0);
  assert.equal(context.activeWaterCells.size, 0);
  assert.equal(context.activeTreeBlocks.size, 0);
  assert.equal(context.getState().chunkSearchRadius, 4);
  assert.ok(context.getState().pendingTerrainChunks.every(chunk => chunk.distance <= 3 * 32));
  assert.equal(context.camera.far, 20 * 32);
  assert.equal(context.viewCamera.far, context.camera.far);
  assert.equal(context.scene.fog.far, 12 * 32);
  const currentSamples = samples;
  obsolete();
  assert.equal(samples, currentSamples);
  while (!context.getState().distantTerrainMesh) {
    const rowIndex = scheduled.findIndex(callback => callback.name === 'buildRows' || callback.name === 'buildCells');
    assert.notEqual(rowIndex, -1);
    scheduled.splice(rowIndex, 1)[0]();
  }
  const mesh = context.getState().distantTerrainMesh;
  const grid = mesh.userData.terrainGrid;
  assert.equal(mesh.geometry.getAttribute('position').count, grid.offsets[grid.offsets.length - 1] * 12);
  const positions = mesh.geometry.getAttribute('position');
  let verticalSide = false, fineCell = false;
  for (let vertex = 0; vertex < positions.count; vertex += 12) {
    assert.equal(positions.getY(vertex), positions.getY(vertex + 1));
    assert.equal(positions.getY(vertex), positions.getY(vertex + 2));
    assert.equal(positions.getY(vertex), positions.getY(vertex + 3));
    for (const side of [4, 6, 8, 10]) {
      assert.ok(positions.getY(vertex + side) <= positions.getY(vertex));
      if (positions.getY(vertex + side) < positions.getY(vertex)) verticalSide = true;
    }
    if (positions.getX(vertex + 1) - positions.getX(vertex) === 4) fineCell = true;
  }
  assert.ok(verticalSide && fineCell);
  assert.equal(mesh.geometry.getAttribute('terrainType').count, positions.count);
  const shader = {uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>',
    fragmentShader: '#include <common>\n#include <color_fragment>'};
  mesh.material.onBeforeCompile(shader);
  assert.equal(shader.uniforms.terrainAtlas.value, context.blockTexture);
  assert.match(shader.fragmentShader, /texture2D\(terrainAtlas/);
  assert.equal(mesh.userData.terrainTrees.length, 1);
  const treeCount = mesh.userData.terrainTrees[0].trunks.count;
  assert.ok(treeCount > 0);
  context.camera.position.x = 320;
  context.updateDistantTerrainIndices(mesh);
  assert.equal(mesh.userData.terrainTrees[0].trunks.count, 0);
  context.camera.position.x = 0;
  context.updateDistantTerrainIndices(mesh);
  assert.equal(mesh.userData.terrainTrees[0].trunks.count, treeCount);
  context.camera.position.y = -1;
  context.updateTerrainChunks();
  context.gameSettings.lowRenderRadius = 4;
  context.applyTerrainRenderSettings();
  assert.equal(context.scene.fog.near, 24);
  assert.equal(context.scene.fog.far, 55);
});

test('distant terrain cells match chunk boundaries after player movement', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function updateDistantTerrainIndices(');
  const end = source.indexOf('        function updateDistantTerrain(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    camera: {position: {x: 0, z: 0}}, chunkSize: 32,
    highQualityRadius: 15 * 32, distantTerrainRadius: 128 * 32
  });
  vm.runInContext(source.slice(start, end), context);
  const gridIntervals = 40, startX = -20 * 32, startZ = -20 * 32;
  const geometry = new THREE.BufferGeometry();
  const offsets = new Uint32Array(gridIntervals ** 2 + 1);
  for (let i = 0; i < offsets.length - 1; i++) offsets[i + 1] = offsets[i] + (i % 3 === 0 ? 16 : 1);
  geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(offsets[offsets.length - 1] * 30), 1));
  const mesh = {geometry, userData: {terrainGrid: {startX, startZ, gridIntervals, offsets}}};
  for (const [x, z] of [[0, 0], [17, -29], [250, 190]]) {
    context.camera.position = {x, z};
    context.updateDistantTerrainIndices(mesh);
    const actual = new Set();
    for (let i = 0; i < geometry.drawRange.count; i += 30) actual.add(geometry.index.array[i] / 12);
    for (let row = 0; row < gridIntervals; row++) for (let col = 0; col < gridIntervals; col++) {
      const minX = startX + col * 32, minZ = startZ + row * 32;
      const dx = Math.max(minX - x, 0, x - minX - 32);
      const dz = Math.max(minZ - z, 0, z - minZ - 32);
      const distance = Math.hypot(dx, dz);
      assert.equal(actual.has(offsets[row * gridIntervals + col]), distance > 480 && distance <= 4096);
    }
  }
});

test('relic textures use the active atlas stone tile as their base', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function drawRelicTextures(context)');
  const end = source.indexOf('        drawRelicTextures(actx);', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({tile: 16, relicTileStart: 44});
  vm.runInContext(source.slice(start, end), context);
  for (const canvas of [{name: 'fallback'}, {name: 'loaded texture pack'}]) {
    const draws = [];
    context.drawRelicTextures({canvas, drawImage: (...args) => draws.push(args), fillRect() {}});
    assert.deepEqual(draws, [
      [canvas, 192, 0, 16, 16, 704, 0, 16, 16],
      [canvas, 192, 0, 16, 16, 720, 0, 16, 16]
    ]);
  }
});

test('block atlas preserves supplied 8x8 pixels and reduces generated tiles to the same grid', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function pixelateAtlas(');
  const end = source.indexOf('        let blockTexture =', start);
  assert.ok(start !== -1 && end !== -1);
  function makeCanvas() {
    const canvas = {width: 0, height: 0, pixels: []};
    canvas.getContext = () => ({
      imageSmoothingEnabled: true,
      drawImage(image, dx, dy, width, height) {
        assert.equal(this.imageSmoothingEnabled, false);
        canvas.pixels = Array.from({length: height}, (_, y) =>
          Array.from({length: width}, (_, x) => image.pixels[Math.floor((y + 0.5) * image.height / height)]
            [Math.floor((x + 0.5) * image.width / width)]));
      }
    });
    return canvas;
  }
  const context = vm.createContext({
    atlasTileCount: 2, atlasW: 32, atlasH: 16,
    document: {createElement: () => makeCanvas()}
  });
  vm.runInContext(source.slice(start, end), context);
  const input = {
    width: 32, height: 16,
    pixels: Array.from({length: 16}, (_, y) => Array.from({length: 32}, (_, x) =>
      x < 16 ? `${Math.floor(x / 2)},${Math.floor(y / 2)}` : `${x},${y}`))
  };
  const result = context.pixelateAtlas(input);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 32; x++) {
    if (x < 16) assert.equal(result.pixels[y][x], input.pixels[y][x]);
    assert.equal(result.pixels[y][x], result.pixels[y - y % 2][x - x % 2]);
  }
});

test('protector texture places four diamonds inside the active stone texture', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function drawProtectorTexture(context)');
  const end = source.indexOf('        drawProtectorTexture(actx);', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({tile: 16, protectorTile: 50});
  vm.runInContext(source.slice(start, end), context);
  for (const stone of ['fallback stone', 'texture pack stone']) {
    const pixels = Array.from({length: 16}, () => Array(16).fill(null));
    const canvas = {};
    const drawing = {
      canvas,
      drawImage(...args) {
        assert.deepEqual(args, [canvas, 192, 0, 16, 16, 800, 0, 16, 16]);
        for (const row of pixels) row.fill(stone);
      },
      fillRect(x, y, width, height) {
        for (let dy = 0; dy < height; dy++) {
          for (let dx = 0; dx < width; dx++) pixels[y + dy][x - 800 + dx] = this.fillStyle;
        }
      }
    };
    context.drawProtectorTexture(drawing);
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        if (x < 4 || x >= 12 || y < 4 || y >= 12) assert.equal(pixels[y][x], stone);
      }
    }
    for (const y of [5, 9]) {
      for (const x of [5, 9]) assert.equal(pixels[y][x], '#c1ffff');
    }
  }
});

test('terrain builds are batched and discard superseded pending chunks', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function removeTerrainChunk(');
  const end = source.indexOf('        function updateTerrainChunks()', start);
  assert.ok(start !== -1 && end !== -1);
  const scheduled = [];
  const built = [];
  let time = 0;
  const context = vm.createContext({
    pendingTerrainChunks: [], terrainBuildScheduled: false, terrainChunks: new Map(),
    activeWaterCells: new Set(), activeTreeBlocks: new Set(),
    floorGroup: {add() {}, remove() {}},
    disposeTerrainGeometries() {}, updateBlockShadowCasting() {},
    performance: {now: () => (time += 10)},
    requestAnimationFrame: callback => scheduled.push(callback),
    buildTerrainChunk: (x, z, lod, caveDetail) => {
      built.push(x);
      return {group: {traverse() {}}, waterKeys: [], treeKeys: [], lod, caveDetail};
    }
  });
  vm.runInContext(source.slice(start, end), context);
  const candidate = x => ({key: `${x},0`, chunkX: x, chunkZ: 0, lod: 'surface', caveDetail: false});
  context.pendingTerrainChunks = [candidate(1), candidate(2)];
  context.buildPendingTerrainChunks();
  assert.deepEqual(built, [1]);
  assert.equal(scheduled.length, 1);
  context.pendingTerrainChunks = [candidate(3)];
  scheduled.shift()();
  assert.deepEqual(built, [1, 3]);
  assert.equal(scheduled.length, 0);
});

test('terrain visibility retains nearby shadow casters and culls off-screen chunks', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const terrainFrustum =');
  const end = source.indexOf('        let sunRaytrace = null;', start);
  assert.ok(start !== -1 && end !== -1);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.set(0, 2, 0);
  const chunk = (x, z, lod, min, max) => ({
    chunkX: x, chunkZ: z, lod, group: {}, bounds: new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max))
  });
  const front = chunk(0, -2, 'surface', [-1, 0, -64], [1, 5, -63]);
  const behind = chunk(0, 2, 'surface', [-1, 0, 63], [1, 5, 64]);
  const nearbyShadow = chunk(0, 0, 'high', [-1, 0, 1], [1, 5, 2]);
  const distantShadow = chunk(0, 2, 'high', [-1, 0, 64], [1, 5, 65]);
  const caster = {userData: {blockShadowCaster: true}};
  distantShadow.group.traverse = callback => callback(caster);
  for (const other of [front, behind, nearbyShadow]) other.group.traverse = () => {};
  const context = vm.createContext({
    THREE, camera, chunkSize: 32, blockShadowRadius: 24, gameSettings: {lightingQuality: 'off'},
    terrainChunks: new Map([['front', front], ['behind', behind], ['nearby', nearbyShadow], ['distant', distantShadow]])
  });
  vm.runInContext(source.slice(start, end), context);
  context.updateTerrainVisibility(camera);
  assert.equal(front.group.visible, true);
  assert.equal(behind.group.visible, false);
  assert.equal(nearbyShadow.group.visible, true);
  assert.equal(distantShadow.group.visible, false);
  context.updateBlockShadowCasting();
  assert.equal(caster.castShadow, false);
  context.gameSettings.lightingQuality = 'high';
  context.updateTerrainVisibility(camera);
  context.updateBlockShadowCasting();
  assert.equal(distantShadow.group.visible, true);
  assert.equal(caster.castShadow, true);
});

test('all requested biomes appear with distinct temperatures and appropriate tree species', () => {
  const found = new Map();
  for (let x = -20; x <= 20; x++) {
    for (let z = -20; z <= 20; z++) {
      const region = biomes.sampleRegion(x * 128, z * 128, 1);
      found.set(region.name, region);
      assert.equal(biomes.sampleRegion(x * 128, z * 128, 1), region);
    }
  }
  for (const name of ['snow', 'tundra', 'taiga', 'cherry_grove', 'forest', 'meadow', 'plains', 'savanna', 'rainforest', 'desert',
    'birch_forest', 'dark_forest', 'mixed_forest', 'cold_taiga', 'alpine_meadow', 'dry_scrub', 'frozen_forest']) {
    assert.ok(found.has(name), `Missing ${name}`);
  }
  assert.equal(new Set([...found.values()].map(region => region.temperature)).size, found.size);
  assert.equal(found.get('taiga').tree, 'spruce');
  assert.equal(found.get('rainforest').tree, 'jungle');
  assert.equal(found.get('savanna').tree, 'acacia');
  assert.equal(found.get('cherry_grove').tree, 'cherry');
  assert.equal(found.get('tundra').tree, null);
  assert.ok([...found.values()].some(region => region.secondTree));
});

test('climate transitions smoothly across region edges and preserves region centers', () => {
  for (const [x, z] of [[128, 64], [0, -64], [-128, -128]]) {
    const before = biomes.sampleClimate(x - 0.001, z, 1);
    const after = biomes.sampleClimate(x + 0.001, z, 1);
    assert.ok(Math.abs(before.temperature - after.temperature) < 0.001);
    assert.ok(Math.abs(before.moisture - after.moisture) < 0.001);
  }
  const center = biomes.sampleClimate(64, 64, 1);
  assert.equal(center.temperature, center.region.temperature);
  assert.equal(center.moisture, center.region.moisture);
  const edges = new Set();
  let transitions = 0;
  for (let z = -128; z <= 128; z += 8) {
    for (let x = -128; x <= 128; x++) {
      const climate = biomes.sampleClimate(x, z, 1);
      if (climate.transitions.length) transitions++;
      if (climate.region !== biomes.sampleRegion(x + 1, z, 1)) edges.add(x);
    }
  }
  assert.ok(transitions > 0);
  assert.ok(edges.size > 10, 'biome boundaries should curve instead of following straight grid lines');
});

test('natural caves include frozen, moss and fungal biomes with occasional water', () => {
  for (const seed of [1, 2, 3]) {
    const counts = { ice: 0, moss: 0, fungal: 0, water: 0 };
    for (let x = -384; x <= 384; x += 8) for (let z = -384; z <= 384; z += 8) {
      const climate = biomes.sampleClimate(x, z, seed);
      const cave = caves.sample(x, z, seed, climate);
      if (!cave) continue;
      assert.deepEqual(cave, caves.sample(x, z, seed, climate));
      assert.ok(cave.floor > -32 && cave.ceiling < -4);
      assert.equal(caves.contains(cave, cave.floor), true);
      assert.equal(caves.contains(cave, cave.floor - 1), false);
      if (climate.region.temperature <= 0.25) assert.equal(cave.biome, 'ice');
      counts[cave.biome]++;
      if (cave.water) {
        counts.water++;
        assert.ok(caves.contains(cave, cave.floor));
      }
    }
    assert.ok(counts.ice > 20 && counts.moss > 20 && counts.fungal > 20);
    assert.ok(counts.water < (counts.ice + counts.moss + counts.fungal) / 3);
  }
  const water = new Set();
  for (let x = -192; x < 192; x++) {
    for (let z = -192; z < 192; z++) {
      const climate = biomes.sampleClimate(x, z, 1);
      const cave = caves.sample(x, z, 1, climate);
      if (cave?.water) water.add(`${x},${z}`);
    }
  }
  let pools = 0;
  while (water.size) {
    const queue = [water.values().next().value];
    water.delete(queue[0]);
    for (let i = 0; i < queue.length; i++) {
      const [x, z] = queue[i].split(',').map(Number);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const key = `${x + dx},${z + dz}`;
        if (water.delete(key)) queue.push(key);
      }
    }
    assert.ok(queue.length === 3 || queue.length === 4, `pool has ${queue.length} blocks`);
    pools++;
  }
  assert.ok(pools > 5);
});

test('underground caves vary in elevation and include deep narrow ravines', () => {
  const climate = {temperature: 0.6, region: {temperature: 0.6}};
  const floors = new Set();
  let ravineEdges = 0, rising = 0, falling = 0;
  for (let x = -128; x < 128; x++) for (let z = -128; z < 128; z++) {
    const cave = caves.sample(x, z, 42, climate);
    if (!cave) continue;
    floors.add(cave.floor);
    const neighbor = caves.sample(x + 1, z, 42, climate);
    if (!neighbor) continue;
    if (neighbor.floor > cave.floor) rising++;
    if (neighbor.floor < cave.floor) falling++;
    if (Math.abs(neighbor.floor - cave.floor) >= 3 && Math.max(cave.ceiling - cave.floor, neighbor.ceiling - neighbor.floor) >= 12) ravineEdges++;
  }
  assert.ok(floors.size >= 12);
  assert.ok(rising > 100 && falling > 100);
  assert.ok(ravineEdges > 10);
});

test('water immersion follows the water blocks and ignores placed blocks', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function waterSurfaceAt(');
  const end = source.indexOf('        function undergroundBlockType(', start);
  assert.ok(start !== -1 && end !== -1);
  const placedBlocks = new Map();
  const context = vm.createContext({
    waterLevel: 1, worldBottomY: -32, placedBlocks,
    blockKey: (x, y, z) => `${x},${y},${z}`,
    isWaterAt: x => x >= 0,
    caveProfileAt: () => ({ floor: -21, ceiling: -15, water: true })
  });
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.waterSurfaceAt(1.5, 0.3, 0.5), 1);
  assert.equal(context.waterSurfaceAt(-1.5, -20.5, 0.5), -20);
  assert.equal(context.waterSurfaceAt(-1.5, -19.9, 0.5), null);
  placedBlocks.set('-2,-21,0', 'stone');
  assert.equal(context.waterSurfaceAt(-1.5, -20.5, 0.5), null);
  placedBlocks.set('1,0,0', 'stone');
  assert.equal(context.waterSurfaceAt(1.5, 0.3, 0.5), null);
});

test('water does not replace solid riverbanks or expand from stale active water', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const buildStart = source.indexOf('        function buildTerrainChunk(');
  const start = source.indexOf('            const columns = new Map();', buildStart);
  const end = source.indexOf('            const village = villageGenerator.forChunk', start);
  assert.ok(buildStart !== -1 && start !== -1 && end !== -1);
  const removedBlocks = new Set();
  const placedBlocks = new Map();
  const context = vm.createContext({
    startX: 0, startZ: 0, chunkSize: 4, waterSpreadRadius: 2, waterLevel: 1,
    chunkX: 0, chunkZ: 0, roomSeeds: {test: 1}, roomId: 'test',
    PixameRuins: {blocksForChunk: () => []},
    removedBlocks, placedBlocks, blockKey: (x, y, z) => `${x},${y},${z}`,
    sampleTerrainColumn: (x, z) => ({isWater: x === 0 && z === 0, height: x === 0 && z === 0 ? -1 : 1, snowWeight: 0}),
    sampleTerrainHeight: () => -1
  });
  const run = () => vm.runInContext(`(() => { ${source.slice(start, end)} return filled; })()`, context);
  assert.equal(run().has('1,0'), false);
  removedBlocks.add('1,0,0');
  assert.equal(run().has('1,0'), false);
  removedBlocks.add('1,-1,0');
  assert.equal(run().has('1,0'), true);
  assert.equal(run().has('2,0'), false);
  placedBlocks.set('1,0,0', 'stone');
  assert.equal(run().has('1,0'), false);
});

test('placed short grass does not create solid terrain or raise its height', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const solidStart = source.indexOf('        function isSolidBlockAt(');
  const solidEnd = source.indexOf('        function disposeTerrainGeometries(', solidStart);
  const heightStart = source.indexOf('        function sampleTerrainHeight(');
  const heightEnd = source.indexOf('        function isWaterAt(', heightStart);
  assert.ok(solidStart !== -1 && solidEnd !== -1 && heightStart !== -1 && heightEnd !== -1);
  const placedBlocks = new Map([['1,4,2', 'short_grass']]);
  const context = vm.createContext({
    blockKey: (x, y, z) => `${x},${y},${z}`, terrainColumnKey: (x, z) => `${x},${z}`,
    plantBlockTypes: new Set(['short_grass', 'tall_grass', 'fern', 'wild_tomato', 'wild_cucumber', 'wild_lettuce']),
    placedBlocks, placedColumns: new Map([['1,2', new Map([[4, 'short_grass']])]]),
    removedBlocks: new Set(['1,4,2']), activeWaterCells: new Set(), activeTreeBlocks: new Set(),
    worldBottomY: -32, sampleTerrainColumn: () => ({height: 4}), isWaterAt: () => false,
    PixameCaves: caves, mountainProfileAt: () => null, mountainSupportAt: () => false
  });
  vm.runInContext(source.slice(solidStart, solidEnd) + source.slice(heightStart, heightEnd), context);
  assert.equal(context.isSolidBlockAt(1, 4, 2), false);
  assert.equal(context.sampleTerrainHeight(1, 2), 4);
  placedBlocks.set('1,4,2', 'stone');
  context.placedColumns.get('1,2').set(4, 'stone');
  assert.equal(context.isSolidBlockAt(1, 4, 2), true);
  assert.equal(context.sampleTerrainHeight(1, 2), 5);
  context.mountainProfileAt = () => ({floor: 1, ceiling: 3, support: true});
  context.mountainSupportAt = (profile, y) => profile.support && y === profile.floor;
  assert.equal(context.isSolidBlockAt(1, 2, 2), false);
  assert.equal(context.isSolidBlockAt(1, 1, 2), true);
  assert.equal(context.sampleTerrainHeight(1, 2), 5);
  placedBlocks.delete('1,4,2');
  context.placedColumns.clear();
  assert.equal(context.sampleTerrainHeight(1, 2), 2);
  placedBlocks.set('1,2,2', 'stone');
  assert.equal(context.isSolidBlockAt(1, 2, 2), true);
  placedBlocks.delete('1,2,2');
  context.removedBlocks.add('1,1,2');
  assert.equal(context.isSolidBlockAt(1, 1, 2), false);
});

test('water mesh hides internal faces and preserves exposed sides and occupied cells', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function addWaterInstances(');
  const end = source.indexOf('        function createBlockMesh(', start);
  assert.ok(start !== -1 && end !== -1);
  const placedBlocks = new Map([['1,0,0', 'stone']]);
  const context = vm.createContext({
    THREE, waterMaterial: {}, placedBlocks, blockKey: (x, y, z) => `${x},${y},${z}`
  });
  vm.runInContext(source.slice(start, end), context);
  const group = { add(mesh) { this.mesh = mesh; } };
  context.addWaterInstances(group, [[0, -1, 0, 2], [1, -1, 0, 2], [2, -21, 0]]);
  assert.equal(group.mesh.geometry.index.count, (6 * 4 - 2 * 2) * 6);
  assert.deepEqual(Array.from(group.mesh.userData.blockRecords, row => Array.from(row)),
    [[0, -1, 0, 2], [1, -1, 0, 1], [2, -21, 0, 1]]);
  const connected = {add(mesh) { this.mesh = mesh; }};
  context.addWaterInstances(connected, [[0, 0, 0, 1]], (x, y, z) => x === 1 && y === 0 && z === 0);
  assert.equal(connected.mesh.geometry.index.count, 5 * 6);
});

test('raycasting a raised terrain span returns the actual block height', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function findAimedBlock()');
  const end = source.indexOf('        function minedItemType(', start);
  const mesh = {isInstancedMesh: true, material: {}, matrixWorld: new THREE.Matrix4(),
    userData: {blockType: 'stone', blockRecords: [[2, 7, 3, 5]]}};
  const context = vm.createContext({
    THREE, chunkSize: 32, worldBottomY: -32, waterMaterial: {}, blockReach: 5,
    screenCenter: {}, camera: {}, viewTarget: new THREE.Vector3(),
    getAimCamera() { return context.camera; },
    terrainChunks: new Map([['0,0', {chunkX: 0, chunkZ: 0, group: {}}]]),
    blockRaycaster: {setFromCamera() {}, ray: {intersectsBox: () => true},
      intersectObjects: () => [{object: mesh, instanceId: 0, point: new THREE.Vector3(2.5, 9.5, 3.5),
        face: {normal: new THREE.Vector3(0, 0, 1)}}]}
  });
  vm.runInContext(source.slice(start, end), context);
  assert.equal(context.findAimedBlock().y, 9);
});

test('grass and leaves retain their texture colors regardless of climate', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function grassBiomeColor(');
  const end = source.indexOf('        const waterCanvas', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({});
  vm.runInContext(source.slice(start, end), context);
  const warm = { temperature: 0.8, moisture: 0.8, snowWeight: 0 };
  const snowy = { temperature: 0.1, moisture: 0.8, snowWeight: 1 };
  for (const column of [warm, snowy]) {
    assert.deepEqual(Array.from(context.grassBiomeColor(column)), [1, 1, 1]);
    assert.deepEqual(Array.from(context.foliageBiomeColor(column, 'spruce')), [1, 1, 1]);
    assert.deepEqual(Array.from(context.foliageBiomeColor(column, 'cherry')), [1, 1, 1]);
  }
});

test('natural trees are rendered and tracked in both near and distant chunks', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        function buildTerrainChunk(');
  const end = source.indexOf('        function updateTerrainChunks()', start);
  assert.ok(start !== -1 && end !== -1);
  const column = {
    height: 3, isWater: false, snowWeight: 0, surfaceType: 'grass',
    treeSpecies: 'spruce', treeDensity: 1
  };
  class Group {
    constructor() { this.children = []; }
    add(child) { this.children.push(child); }
  }
  const context = vm.createContext({
    THREE: {...THREE, Group}, camera: { updateProjectionMatrix() {} }, viewCamera: { updateProjectionMatrix() {} },
    roomId: 'test', roomSeeds: {test: 1}, gameSettings: {highRenderRadius: 8, lowRenderRadius: 128},
    chunkSize: 32, worldBottomY: -32, waterSpreadRadius: 0,
    removedBlocks: new Set(), placedBlocks: new Map(), placedColumns: new Map(),
    mechanicalTypes: new Set(),
    PixameCaves: caves, PixameRuins: ruins, PixameVillages: villages, villageGenerator: {forChunk: () => ({blocks: []})},
    caveBlockTypes: ['moss_block', 'packed_ice', 'glow_mushroom', 'mushroom_stem'],
    extraOreTypes: ['coal_ore', 'gold_ore', 'diamond_ore'],
    extraOreGeometries: {coal_ore: {}, gold_ore: {}, diamond_ore: {}},
    treeSpecies: ['spruce'],
    plantBlockTypes: new Set(['short_grass', 'tall_grass', 'fern', 'wild_tomato', 'wild_cucumber', 'wild_lettuce']),
    plantMaterials: {short_grass: {}, tall_grass: {}, fern: {}, wild_tomato: {}, wild_cucumber: {}, wild_lettuce: {}},
    plankTypes: ['planks', 'spruce_planks'], plankGeometries: {spruce_planks: {}},
    treeBlockType: (species, part) => species === 'oak' ? part : `${species}_${part}`,
    blockKey: (x, y, z) => `${x},${y},${z}`,
    terrainColumnKey: (x, z) => `${x},${z}`,
    sampleTerrainColumn: () => column,
    mountainProfileAt: () => null,
    mountainSupportAt: () => false,
    grassBiomeColor: () => [1, 1, 1],
    foliageBiomeColor: () => [1, 1, 1],
    addGroupedBlock: (map, type, block) => {
      if (!map.has(type)) map.set(type, []);
      map.get(type).push(block);
    },
    addBlockInstances: (group, blocks, geometry, material, type) => {
      if (!blocks.length) return undefined;
      const mesh = { userData: { blockType: type, blockRecords: blocks }, count: blocks.length, geometry, material };
      group.add(mesh);
      return mesh;
    },
    addWaterInstances: () => {},
    blockGeo: {}, grassGeo: {}, grassMaterials: {}, grassOverlayGeo: {}, grassOverlayMaterial: {},
    dirtGeo: {}, stoneGeo: {}, ironOreGeo: {}, bedrockGeo: {}, sandGeo: {}, snowGeo: {},
    woodGeo: {}, leavesGeo: {}, leavesMaterial: {}, blockMat: {}, planksGeo: {},
    craftingTableGeo: {}, furnaceGeo: {}, pressGeo: {},
    treeGeometries: { spruce: { log: {}, leaves: {} } },
    caveGeometries: {}, relicGeometries: {relic_stone: {}, prism_tile: {}},
    shortGrassGeometry: {}
  });
  vm.runInContext(source.slice(start, end), context);
  for (const [index, type] of context.extraOreTypes.entries()) {
    const x = index + 10, y = 8, z = 10;
    context.placedBlocks.set(`${x},${y},${z}`, type);
    context.placedColumns.set(`${x},${z}`, new Map([[y, type]]));
  }
  context.placedBlocks.set('14,8,10', 'spruce_planks');
  context.placedColumns.set('14,10', new Map([[8, 'spruce_planks']]));
  for (const lod of ['high', 'surface']) {
    const chunk = context.buildTerrainChunk(0, 0, lod);
    for (const type of context.extraOreTypes) {
      assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === type &&
        mesh.geometry === context.extraOreGeometries[type]), `${lod}: ${type}`);
    }
    assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === 'spruce_planks' &&
      mesh.geometry === context.plankGeometries.spruce_planks), `${lod}: spruce_planks`);
  }
  context.placedBlocks.clear();
  context.placedColumns.clear();
  context.isCaveAir = () => false;
  context.isWaterAt = () => false;
  context.removedBlocks.add('10,-10,10');
  for (const type of context.extraOreTypes) {
    context.undergroundBlockType = () => type;
    const chunk = context.buildTerrainChunk(0, 0, 'high');
    assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === type &&
      mesh.geometry === context.extraOreGeometries[type]), `exposed: ${type}`);
  }
  context.removedBlocks.clear();
  for (const lod of ['high', 'surface']) {
    const chunk = context.buildTerrainChunk(0, 0, lod);
    assert.ok(chunk.treeKeys.length > 0);
    const wood = chunk.group.children.find(mesh => mesh.userData.blockType === 'spruce_wood');
    assert.ok(wood);
    assert.equal(wood.material, context.blockMat);
    assert.ok(chunk.group.children.some(mesh => mesh.userData.foliageSpecies === 'spruce'));
    const records = new Set(wood.userData.blockRecords.map(([x, y, z]) => `${x},${y},${z}`));
    assert.ok(wood.userData.blockRecords.some(([x, y, z]) => y > 3 && !records.has(`${x},${y - 1},${z}`)));
  }
  column.treeSpecies = null;
  const ruinSite = (() => {
    for (let x = 5; x < 20; x++) for (let z = 5; z < 20; z++) {
      const blocks = ruins.blocksForChunk(x, z, 1, () => column);
      if (blocks.length) return {x, z, blocks};
    }
  })();
  assert.ok(ruinSite);
  const [rx, ry, rz] = ruinSite.blocks[0];
  for (const lod of ['high', 'surface']) {
    const ruin = context.buildTerrainChunk(ruinSite.x, ruinSite.z, lod);
    assert.ok(ruin.group.children.some(mesh => mesh.userData.blockType === 'relic_stone'));
    assert.ok(ruin.treeKeys.includes(`${rx},${ry},${rz}`));
  }
  context.removedBlocks.add(`${rx},${ry},${rz}`);
  const minedRuin = context.buildTerrainChunk(ruinSite.x, ruinSite.z, 'high');
  assert.ok(!minedRuin.treeKeys.includes(`${rx},${ry},${rz}`));
  context.removedBlocks.clear();
  context.placedBlocks.set(`${rx},${ry},${rz}`, 'stone');
  context.placedColumns.set(`${rx},${rz}`, new Map([[ry, 'stone']]));
  const builtRuin = context.buildTerrainChunk(ruinSite.x, ruinSite.z, 'high');
  assert.ok(!builtRuin.treeKeys.includes(`${rx},${ry},${rz}`));
  assert.ok(builtRuin.group.children.some(mesh => mesh.userData.blockType === 'stone' &&
    mesh.userData.blockRecords.some(([x, y, z]) => x === rx && y === ry && z === rz)));
  context.placedBlocks.delete(`${rx},${ry},${rz}`);
  context.placedColumns.delete(`${rx},${rz}`);
  const [siteX, siteZ] = [-15, 10];
  const newRuin = ruins.blocksForChunk(siteX, siteZ, 1, () => column);
  assert.ok(newRuin.some(block => block[3] === 'wood'));
  assert.ok(newRuin.some(block => block[3] === 'planks'));
  for (const lod of ['high', 'surface']) {
    const built = context.buildTerrainChunk(siteX, siteZ, lod);
    for (const type of ['wood', 'planks', 'relic_stone', 'prism_tile']) {
      const [x, y, z] = newRuin.find(block => block[3] === type);
      assert.ok(built.treeKeys.includes(`${x},${y},${z}`), `${lod}: collision ${type}`);
      assert.ok(built.group.children.some(mesh => mesh.userData.blockType === type &&
        mesh.userData.blockRecords.some(([bx, by, bz]) => bx === x && by === y && bz === z)), `${lod}: ${type}`);
    }
    const [x, y, z] = newRuin.find(block => block[3] === 'prism_tile');
    context.removedBlocks.add(`${x},${y},${z}`);
    assert.ok(!context.buildTerrainChunk(siteX, siteZ, lod).treeKeys.includes(`${x},${y},${z}`));
    context.removedBlocks.clear();
    context.placedBlocks.set(`${x},${y},${z}`, 'stone');
    context.placedColumns.set(`${x},${z}`, new Map([[y, 'stone']]));
    const edited = context.buildTerrainChunk(siteX, siteZ, lod);
    assert.ok(!edited.treeKeys.includes(`${x},${y},${z}`));
    assert.ok(edited.group.children.some(mesh => mesh.userData.blockType === 'stone' &&
      mesh.userData.blockRecords.some(([bx, by, bz]) => bx === x && by === y && bz === z)));
    context.placedBlocks.clear();
    context.placedColumns.clear();
    for (const [surfaceType, snowWeight, type] of [['sand', 0, 'sand'], ['grass', 1, 'stone']]) {
      column.surfaceType = surfaceType;
      column.snowWeight = snowWeight;
      const adapted = ruins.blocksForChunk(siteX, siteZ, 1, () => column);
      const [x, y, z] = adapted.find(block => block[3] === type);
      const chunk = context.buildTerrainChunk(siteX, siteZ, lod);
      assert.ok(chunk.treeKeys.includes(`${x},${y},${z}`));
      assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === type &&
        mesh.userData.blockRecords.some(([bx, by, bz]) => bx === x && by === y && bz === z)), `${lod}: ${type}`);
    }
    column.surfaceType = 'grass';
    column.snowWeight = 0;
  }
  column.treeSpecies = 'spruce';
  column.treeDensity = 1;
  const withTrees = context.buildTerrainChunk(siteX, siteZ, 'high');
  const minX = Math.min(...newRuin.map(block => block[0]));
  const maxX = Math.max(...newRuin.map(block => block[0]));
  const minZ = Math.min(...newRuin.map(block => block[2]));
  const maxZ = Math.max(...newRuin.map(block => block[2]));
  const trunks = withTrees.group.children.find(mesh => mesh.userData.blockType === 'spruce_wood');
  assert.ok(trunks);
  assert.ok(trunks.userData.blockRecords.filter(([, y]) => y === column.height).every(([x, , z]) =>
    x < minX - 2 || x > maxX + 2 || z < minZ - 2 || z > maxZ + 2));
  const villageBlocks = [[10, 3, 10, 'spruce_planks'], [11, 3, 10, 'dirt'], [12, 3, 10, 'spruce_wood']];
  context.villageGenerator = {forChunk: () => ({village: {centerX: 10, centerZ: 10}, blocks: villageBlocks})};
  for (const lod of ['high', 'surface']) {
    const village = context.buildTerrainChunk(0, 0, lod);
    for (const [x, y, z, type] of villageBlocks) {
      assert.ok(village.treeKeys.includes(`${x},${y},${z}`), `${lod}: collision ${type}`);
      assert.ok(village.group.children.some(mesh => mesh.userData.blockType === type &&
        mesh.userData.blockRecords.some(([bx, by, bz]) => bx === x && by === y && bz === z)), `${lod}: ${type}`);
    }
    context.removedBlocks.add('10,3,10');
    context.placedBlocks.set('11,3,10', 'stone');
    context.placedColumns.set('11,10', new Map([[3, 'stone']]));
    const edited = context.buildTerrainChunk(0, 0, lod);
    assert.ok(!edited.treeKeys.includes('10,3,10'));
    assert.ok(!edited.treeKeys.includes('11,3,10'));
    assert.ok(edited.group.children.some(mesh => mesh.userData.blockType === 'stone' &&
      mesh.userData.blockRecords.some(([x, y, z]) => x === 11 && y === 3 && z === 10)));
    context.removedBlocks.clear();
    context.placedBlocks.clear();
    context.placedColumns.clear();
  }
  context.villageGenerator = {forChunk: () => ({blocks: []})};
  column.treeSpecies = 'spruce';
  column.treeDensity = 0.03;
  for (const species of ['oak', 'spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak']) {
    column.treeSpecies = species;
    const chunk = context.buildTerrainChunk(0, 0, 'high');
    assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === context.treeBlockType(species, 'wood')));
    assert.ok(chunk.group.children.some(mesh => mesh.userData.blockType === context.treeBlockType(species, 'leaves')));
  }
  const treeHeights = new Set(), branchCounts = new Set();
  for (let treeX = 3; treeX < 28; treeX++) {
    context.sampleTerrainColumn = (x, z) => ({...column, treeSpecies: x === treeX && z === 12 ? 'spruce' : null, treeDensity: 1});
    const chunk = context.buildTerrainChunk(0, 0, 'high');
    const wood = chunk.group.children.find(mesh => mesh.userData.blockType === 'spruce_wood').userData.blockRecords;
    treeHeights.add(Math.max(...wood.filter(([x, , z]) => x === treeX && z === 12).map(([, y]) => y)) - column.height + 1);
    branchCounts.add(wood.filter(([x, , z]) => Math.abs(x - treeX) + Math.abs(z - 12) === 1).length);
  }
  assert.ok(treeHeights.size >= 4);
  assert.ok(branchCounts.has(2) && branchCounts.has(3) && branchCounts.has(4) && branchCounts.has(5));
  context.sampleTerrainColumn = () => column;
  column.treeSpecies = null;
  column.height = 12;
  context.sampleTerrainColumn = (x, z) => ({...column, height: x === 6 && z === 5 ? 5 : 12});
  const slope = context.buildTerrainChunk(0, 0, 'surface');
  const slopeRecords = type => slope.group.children.filter(mesh => mesh.userData.blockType === type)
    .flatMap(mesh => mesh.userData.blockRecords)
    .filter(([x, , z]) => x === 5 && z === 5);
  for (const [type, ys] of [['grass', [11]], ['dirt', [9, 10]], ['stone', [5, 6, 7, 8]]]) {
    const records = slopeRecords(type);
    assert.deepEqual([...new Set(records.map(([, y]) => y))].sort((a, b) => a - b), ys);
    assert.ok(records.every(([, , , height = 1]) => height === 1), `${type} must not be stretched`);
  }
  context.sampleTerrainColumn = () => column;
  context.removedBlocks.add('6,6,5');
  const editedSurface = context.buildTerrainChunk(0, 0, 'surface');
  assert.ok(editedSurface.group.children.some(mesh => mesh.userData.blockType === 'stone' &&
    mesh.userData.blockRecords.some(([x, y, z]) => x === 5 && y === 6 && z === 5)));
  assert.ok(!editedSurface.group.children.some(mesh =>
    ['grass', 'dirt', 'stone'].includes(mesh.userData.blockType) &&
    mesh.userData.blockRecords.some(([x, y, z]) => x === 6 && y === 6 && z === 5)));
  context.removedBlocks.clear();
  column.height = 3;
  const naturalGrass = context.buildTerrainChunk(0, 0, 'surface').group.children
    .find(mesh => mesh.userData.blockType === 'short_grass');
  assert.ok(naturalGrass?.count > 0);
  assert.equal(naturalGrass.material, context.plantMaterials.short_grass);
  const variedPlants = context.buildTerrainChunk(0, 0, 'surface').group.children
    .filter(mesh => ['tall_grass', 'fern', 'wild_tomato', 'wild_cucumber', 'wild_lettuce'].includes(mesh.userData.blockType));
  assert.deepEqual(variedPlants.map(mesh => mesh.userData.blockType).sort(),
    ['fern', 'tall_grass', 'wild_cucumber', 'wild_lettuce', 'wild_tomato']);
  const lettuce = variedPlants.find(mesh => mesh.userData.blockType === 'wild_lettuce');
  for (const [x, y, z] of lettuce.userData.blockRecords) {
    assert.ok(![naturalGrass, ...variedPlants.filter(mesh => mesh !== lettuce)]
      .some(mesh => mesh.userData.blockRecords.some(([px, py, pz]) => px === x && py === y && pz === z)));
  }
  const [lettuceX, lettuceY, lettuceZ] = lettuce.userData.blockRecords[0];
  context.removedBlocks.add(`${lettuceX},${lettuceY},${lettuceZ}`);
  const lettuceAfterHarvest = context.buildTerrainChunk(0, 0, 'surface').group.children
    .find(mesh => mesh.userData.blockType === 'wild_lettuce');
  assert.ok(!lettuceAfterHarvest || !lettuceAfterHarvest.userData.blockRecords
    .some(([x, y, z]) => x === lettuceX && y === lettuceY && z === lettuceZ));
  context.removedBlocks.delete(`${lettuceX},${lettuceY},${lettuceZ}`);
  const [grassX, grassY, grassZ] = naturalGrass.userData.blockRecords[0];
  context.removedBlocks.add(`${grassX},${grassY},${grassZ}`);
  const afterRemoval = context.buildTerrainChunk(0, 0, 'surface').group.children
    .find(mesh => mesh.userData.blockType === 'short_grass');
  assert.ok(!afterRemoval.userData.blockRecords.some(([x, y, z]) => x === grassX && y === grassY && z === grassZ));
  context.placedBlocks.set(`${grassX},${grassY},${grassZ}`, 'short_grass');
  context.placedColumns.set(`${grassX},${grassZ}`, new Map([[grassY, 'short_grass']]));
  const replanted = context.buildTerrainChunk(0, 0, 'surface').group.children
    .find(mesh => mesh.userData.blockType === 'short_grass');
  assert.ok(replanted.userData.blockRecords.some(([x, y, z]) => x === grassX && y === grassY && z === grassZ));
  const iceCave = { floor: -21, ceiling: -15, biome: 'ice', water: true };
  context.caveProfileAt = () => iceCave;
  context.caveGeometries = { packed_ice: {}, moss_block: {}, mushroom_stem: {}, glow_mushroom: {} };
  context.glowMushroomMaterial = {};
  context.undergroundBlockType = () => 'stone';
  context.addWaterInstances = (group, cells) => {
    if (cells.some(([, y]) => y < -4)) group.add({ userData: { blockType: 'cave_water', blockRecords: cells }, count: cells.length });
  };
  const iceChunk = context.buildTerrainChunk(0, 0, 'high', true);
  assert.ok(iceChunk.group.children.some(mesh => mesh.userData.blockType === 'packed_ice'));
  assert.ok(iceChunk.group.children.some(mesh => mesh.userData.blockType === 'cave_water'));
  context.undergroundBlockType = () => 'coal_ore';
  const oreInIce = context.buildTerrainChunk(0, 0, 'high', true);
  assert.ok(oreInIce.group.children.some(mesh => mesh.userData.blockType === 'coal_ore'));
  context.undergroundBlockType = () => 'stone';
  context.caveProfileAt = () => ({ floor: -21, ceiling: -15, biome: 'fungal', water: false });
  const fungalChunk = context.buildTerrainChunk(0, 0, 'high', true);
  assert.ok(fungalChunk.group.children.some(mesh => mesh.userData.blockType === 'glow_mushroom'));

  column.height = 12;
  context.mountainProfileAt = (x, z) => z === 0 && x >= 0 && x <= 2
    ? {floor: 4, ceiling: 6, support: x === 0, beam: x === 1} : null;
  context.mountainSupportAt = (profile, y) => !!profile &&
    (profile.support && y >= profile.floor && y <= profile.ceiling || profile.beam && y === profile.ceiling);
  for (const lod of ['high', 'surface']) {
    const chunk = context.buildTerrainChunk(0, 0, lod);
    const records = type => chunk.group.children.filter(mesh => mesh.userData.blockType === type)
      .flatMap(mesh => mesh.userData.blockRecords);
    const wood = records('wood');
    assert.ok(wood.some(([x, y, z]) => x === 0 && y === 4 && z === 0));
    assert.ok(wood.some(([x, y, z]) => x === 1 && y === 6 && z === 0));
    const terrain = [...records('stone'), ...records('dirt'), ...records('grass')];
    assert.ok(!terrain.some(([x, y, z, height = 1]) => x === 1 && z === 0 && y <= 5 && y + height > 5));
    assert.ok(terrain.some(([x, y, z, height = 1]) => x === 1 && z === 0 && y <= 7 && y + height > 7));
  }
  context.removedBlocks.add('0,4,0');
  const editedMine = context.buildTerrainChunk(0, 0, 'high');
  assert.ok(!editedMine.group.children.filter(mesh => mesh.userData.blockType === 'wood')
    .some(mesh => mesh.userData.blockRecords.some(([x, y, z]) => x === 0 && y === 4 && z === 0)));

  context.removedBlocks.clear();
  context.placedBlocks.clear();
  context.placedColumns.clear();
  context.mountainProfileAt = () => null;
  const contains = (chunk, x, y, z) => chunk.group.children
    .filter(mesh => ['stone', 'dirt', 'grass'].includes(mesh.userData.blockType))
    .some(mesh => mesh.userData.blockRecords.some(record => record[0] === x && record[1] === y && record[2] === z));
  const enclosed = context.buildTerrainChunk(0, 0, 'high');
  assert.equal(contains(enclosed, 5, 4, 5), false);
  assert.equal(contains(enclosed, 0, 4, 5), true);
  assert.equal(contains(enclosed, 5, 11, 5), true);
  context.removedBlocks.add('6,4,5');
  assert.equal(contains(context.buildTerrainChunk(0, 0, 'high'), 5, 4, 5), true);
});

test('block atlas coordinates stay inside their texture tile', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        const tileU =');
  const end = source.indexOf('        function applyTextureSet(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({atlasTileCount: 40, atlasW: 640, atlasH: 16});
  vm.runInContext(source.slice(start, end), context);
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  context.setFaceUV(geometry, 0, 7);
  const uv = geometry.attributes.uv.array;
  assert.ok(uv[0] < 8 / 40);
  assert.ok(uv[2] > 7 / 40);
  assert.ok(uv[1] < 1);
  assert.ok(uv[5] > 0);
});

test('mountain tunnels include connected openings, varied natural caves and small supported mines', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let terrainSeed = roomSeeds[roomId];');
  const end = source.indexOf('        function sampleTerrainHeight(', start);
  const context = vm.createContext({roomSeeds: {test: 1}, roomId: 'test', PixameBiomes: biomes, PixameCaves: caves, PixameTerrain: terrain, PixameVillages: villages});
  vm.runInContext(source.slice(start, end), context);
  const sizes = new Set(), entrances = {mine: 0, natural: 0};
  let frames = 0, mineColumns = 0;
  for (let x = -384; x < 384; x += 2) for (let z = -384; z < 384; z += 2) {
    const profile = context.mountainProfileAt(x, z);
    if (!profile) continue;
    const column = context.sampleTerrainColumn(x, z);
    if (column.isWater || column.height <= profile.floor + 1) continue;
    assert.deepEqual(profile, context.mountainProfileAt(x, z));
    if (profile.mine) {
      mineColumns++;
      assert.equal(profile.ceiling - profile.floor + 1, 3);
      if (profile.support || profile.beam) frames++;
    } else {
      sizes.add(profile.ceiling - profile.floor + 1);
    }
    if (profile.support) continue;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const neighbor = context.sampleTerrainColumn(x + dx, z + dz);
      if (!neighbor.isWater && neighbor.height <= profile.floor) {
        entrances[profile.mine ? 'mine' : 'natural']++;
        break;
      }
    }
  }
  assert.ok(sizes.size >= 3);
  assert.ok(frames > 10 && mineColumns > 60);
  assert.ok(entrances.mine > 0 && entrances.natural > 0);
});

test('natural mountain caves have uneven floors and roofs without excessive cliffs', () => {
  const terrainAt = () => ({isWater: false, height: 35, mountainness: 1});
  for (const seed of [1, 2, 3]) {
    let neighbors = 0, unevenFloors = 0, unevenRoofs = 0, steepSteps = 0;
    for (let x = -100; x < 100; x++) for (let z = -100; z < 100; z++) {
      const profile = caves.mountainProfile(x, z, seed, terrainAt);
      if (!profile || profile.mine) continue;
      assert.ok(profile.ceiling - profile.floor >= 2);
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const next = caves.mountainProfile(x + dx, z + dz, seed, terrainAt);
        if (!next || next.mine) continue;
        neighbors++;
        if (profile.floor !== next.floor) unevenFloors++;
        if (profile.ceiling !== next.ceiling) unevenRoofs++;
        if (Math.abs(profile.floor - next.floor) > 1) steepSteps++;
      }
    }
    assert.ok(neighbors > 100, `Seed ${seed}: too few cave neighbors`);
    assert.ok(unevenFloors / neighbors > 0.25, `Seed ${seed}: floors are too flat`);
    assert.ok(unevenRoofs / neighbors > 0.4, `Seed ${seed}: roofs are too uniform`);
    assert.ok(steepSteps / neighbors < 0.03, `Seed ${seed}: too many steep steps`);
  }
});

test('caves, canyons and mountain mines occur more frequently across room seeds', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let terrainSeed = roomSeeds[roomId];');
  const end = source.indexOf('        function sampleTerrainHeight(', start);
  assert.ok(start !== -1 && end !== -1);
  const minimums = [
    {seed: 1, cave: 10500, ice: 4400, moss: 3000, fungal: 3200, canyon: 420, mine: 100, deepMine: 50, natural: 40},
    {seed: 2, cave: 11000, ice: 4600, moss: 3000, fungal: 3300, canyon: 260, mine: 100, deepMine: 50, natural: 80},
    {seed: 3, cave: 9500, ice: 3200, moss: 1800, fungal: 4500, canyon: 370, mine: 100, deepMine: 50, natural: 50}
  ];
  for (const {seed, ...minimum} of minimums) {
    const context = vm.createContext({roomSeeds: {test: seed}, roomId: 'test', PixameBiomes: biomes, PixameCaves: caves, PixameTerrain: terrain, PixameVillages: villages});
    vm.runInContext(source.slice(start, end), context);
    const count = {cave: 0, ice: 0, moss: 0, fungal: 0, canyon: 0, mine: 0, deepMine: 0, natural: 0};
    for (let x = -256; x < 256; x += 4) for (let z = -256; z < 256; z += 4) {
      const column = context.sampleTerrainColumn(x, z);
      const cave = caves.sample(x, z, seed, biomes.sampleClimate(x, z, seed));
      if (cave) {
        count.cave++;
        count[cave.biome]++;
      }
      if (!column.isWater && column.canyonWeight > 0.7) count.canyon++;
      const profile = context.mountainProfileAt(x, z);
      if (profile?.mine && !column.isWater && column.height > profile.floor + 1) {
        count.mine++;
        if (profile.floor <= 10) count.deepMine++;
      }
      if (profile && !profile.mine && !column.isWater && column.height > profile.floor + 1) count.natural++;
    }
    for (const feature of Object.keys(count)) {
      assert.ok(count[feature] >= minimum[feature], `Seed ${seed}: too few ${feature} columns (${count[feature]})`);
    }
  }
});

test('mountain mine entrances connect to descending passages and natural surface openings stay small', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let terrainSeed = roomSeeds[roomId];');
  const end = source.indexOf('        function sampleTerrainHeight(', start);
  assert.ok(start !== -1 && end !== -1);
  let seedsWithOpenings = 0;
  for (const seed of [1, 2, 3]) {
    const context = vm.createContext({roomSeeds: {test: seed}, roomId: 'test', PixameBiomes: biomes, PixameCaves: caves, PixameTerrain: terrain, PixameVillages: villages});
    vm.runInContext(source.slice(start, end), context);
    const passages = new Map(), openings = new Set();
    const neighbors = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let x = -192; x < 192; x++) for (let z = -192; z < 192; z++) {
      const profile = context.mountainProfileAt(x, z);
      if (!profile) continue;
      const column = context.sampleTerrainColumn(x, z);
      if (column.isWater || column.height <= profile.floor + 1) continue;
      const key = `${x},${z}`;
      if (!profile.mine && column.height - 1 <= profile.ceiling) openings.add(key);
      if (!profile.mine || profile.support) continue;
      const entrance = column.height - 1 <= profile.ceiling || neighbors.some(([dx, dz]) => {
        const adjacent = context.sampleTerrainColumn(x + dx, z + dz);
        return !adjacent.isWater && adjacent.height <= profile.floor + 1;
      });
      passages.set(key, {x, z, floor: profile.floor, entrance});
    }
    let connectedDeepPassages = 0;
    while (passages.size) {
      const first = passages.values().next().value;
      passages.delete(`${first.x},${first.z}`);
      const queue = [first];
      let lowest = first.floor, highest = first.floor, hasEntrance = false;
      for (let i = 0; i < queue.length; i++) {
        const current = queue[i];
        lowest = Math.min(lowest, current.floor);
        highest = Math.max(highest, current.floor);
        hasEntrance ||= current.entrance;
        for (const [dx, dz] of neighbors) {
          const key = `${current.x + dx},${current.z + dz}`;
          const next = passages.get(key);
          if (next && Math.abs(current.floor - next.floor) <= 1) {
            passages.delete(key);
            queue.push(next);
          }
        }
      }
      if (hasEntrance && lowest <= 10 && highest - lowest >= 5) connectedDeepPassages++;
    }
    assert.ok(connectedDeepPassages >= 2, `Seed ${seed}: too few accessible descending mines`);
    if (openings.size) seedsWithOpenings++;
    while (openings.size) {
      const first = openings.values().next().value;
      openings.delete(first);
      const queue = [first];
      for (let i = 0; i < queue.length; i++) {
        const [x, z] = queue[i].split(',').map(Number);
        for (const [dx, dz] of neighbors) {
          const key = `${x + dx},${z + dz}`;
          if (openings.delete(key)) queue.push(key);
        }
      }
      assert.ok(queue.length <= 15, `Seed ${seed}: oversized surface opening (${queue.length} blocks)`);
    }
  }
  assert.ok(seedsWithOpenings >= 1, 'Natural surface openings should remain possible');
});

test('seeded terrain includes flat building areas, rolling hills and curved ridges', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let terrainSeed = roomSeeds[roomId];');
  const end = source.indexOf('        function sampleTerrainHeight(', start);
  assert.ok(start !== -1 && end !== -1);
  for (const seed of [1, 2, 3]) {
    const context = vm.createContext({ roomSeeds: { test: seed }, roomId: 'test', PixameBiomes: biomes, PixameCaves: caves, PixameTerrain: terrain, PixameVillages: villages });
    vm.runInContext(source.slice(start, end), context);
    let hills = 0;
    let water = 0;
    let maxHeight = 0;
    let highMountains = 0, deepCanyons = 0, pits = 0;
    let flatArea = false;
    for (let x = -192; x < 192; x += 8) {
      for (let z = -192; z < 192; z += 8) {
        const column = context.sampleTerrainColumn(x, z);
        assert.deepEqual(column, context.sampleTerrainColumn(x, z));
        if (column.isWater) {
          water++;
          continue;
        }
        maxHeight = Math.max(maxHeight, column.height);
        if (column.height >= 30) highMountains++;
        if (column.canyonWeight > 0.7 && [[12, 0], [-12, 0], [0, 12], [0, -12]]
          .some(([dx, dz]) => context.sampleTerrainColumn(x + dx, z + dz).height - column.height >= 8)) deepCanyons++;
        if (column.pitDepth > 2 && column.height > 1) pits++;
        if (column.mountainness < 0.25 && column.height >= 9) hills++;
        if (!flatArea && x % 16 === 0 && z % 16 === 0) {
          let sameHeight = true;
          for (let dx = 0; dx < 16 && sameHeight; dx++) {
            for (let dz = 0; dz < 16; dz++) {
              const next = context.sampleTerrainColumn(x + dx, z + dz);
              if (next.isWater || next.height !== column.height) { sameHeight = false; break; }
            }
          }
          flatArea = sameHeight;
        }
      }
    }
    assert.ok(flatArea, `Seed ${seed} needs a flat 16×16 building area`);
    assert.ok(hills > 100, `Seed ${seed} needs rolling hills outside mountains`);
    assert.ok(maxHeight >= 40 && highMountains > 50, `Seed ${seed} needs frequent high mountains`);
    assert.ok(deepCanyons >= 10 && pits >= 2, `Seed ${seed} needs deep canyons and small pits`);
    assert.ok(water > 0, `Seed ${seed} needs rivers`);
    const ridgePositions = [];
    for (let x = -192; x <= 192; x += 24) {
      let peak = { z: 0, mountainness: 0 };
      for (let z = -120; z <= 120; z += 2) {
        const { mountainness } = context.sampleTerrainColumn(x, z);
        if (mountainness > peak.mountainness) peak = { z, mountainness };
      }
      if (peak.mountainness >= 0.5) ridgePositions.push(peak.z);
    }
    assert.ok(ridgePositions.length >= 3 && Math.max(...ridgePositions) - Math.min(...ridgePositions) >= 10,
      `Seed ${seed} needs a winding mountain ridge`);
  }
});
