const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const createSunRaytrace = require('../sun-raytrace.js');
const createPixelShadows = require('../pixel-shadows.js');

test('nearby solid blocks and species-specific leaves populate the ray volume', () => {
  const ray = createSunRaytrace(THREE, new THREE.Texture(), 44, ['spruce', 'birch']);
  const group = new THREE.Group();
  function add(records, species) {
    const mesh = new THREE.Object3D();
    mesh.userData = {blockRecords: records, blockShadowCaster: true, foliageSpecies: species};
    group.add(mesh);
  }
  add([[0, 0, 0, 2]], null);
  add([[1, 0, 0]], 'spruce');
  add([[2, 0, 0]], 'birch');
  add([[3, 0, 0]], 'oak');
  add([[0, 0, 0]], 'oak');
  ray.rebuild([{lod: 'high', chunkX: 0, chunkZ: 0, group}], new THREE.Vector3(0, 0, 0));
  const origin = ray.uniforms.pixameRayOrigin.value;
  const get = (x, y, z) => ray.texture.image.data[
    ((y - origin.y) * 48 * 48 + (z - origin.z) * 48 + x - origin.x) * 4
  ];
  assert.equal(get(0, 0, 0), 1);
  assert.equal(get(0, 1, 0), 1);
  assert.equal(get(1, 0, 0), 26);
  assert.equal(get(2, 0, 0), 29);
  assert.equal(get(3, 0, 0), 12);
  assert.equal(get(4, 0, 0), 0);
});

test('ray tracing preserves existing material shader customization', () => {
  const ray = createSunRaytrace(THREE, new THREE.Texture(), 44, []);
  const material = new THREE.MeshStandardMaterial();
  const normalMaterial = new THREE.MeshStandardMaterial();
  let calls = 0;
  material.onBeforeCompile = shader => { calls++; shader.vertexShader += '\n// existing'; };
  ray.install(material);
  ray.install(material);
  ray.install(normalMaterial);
  assert.notEqual(material.customProgramCacheKey(), normalMaterial.customProgramCacheKey());
  const shader = {
    uniforms: {}, vertexShader: '#include <common>\n#include <project_vertex>',
    fragmentShader: '#include <common>\n#include <lights_fragment_begin>'
  };
  material.onBeforeCompile(shader, {});
  assert.equal(calls, 1);
  assert.match(shader.vertexShader, /pixameWorldPosition/);
  assert.match(shader.vertexShader, /existing/);
  assert.match(shader.fragmentShader, /pixameSunVisibility/);
  assert.equal(shader.uniforms.pixameRayEnabled, ray.uniforms.pixameRayEnabled);
});

test('pixel shadows preserve instancing and compose with ray tracing', () => {
  const pixel = createPixelShadows(THREE, new THREE.Matrix4());
  const ray = createSunRaytrace(THREE, new THREE.Texture(), 44, [], pixel);
  const material = new THREE.MeshStandardMaterial();
  let calls = 0;
  material.onBeforeCompile = () => { calls++; };
  pixel.install(material);
  pixel.install(material);
  ray.install(material);
  const shader = {
    uniforms: {},
    vertexShader: '#include <common>\n#include <project_vertex>\n#include <shadowmap_vertex>',
    fragmentShader: '#include <common>\n#include <shadowmap_pars_fragment>\n#include <lights_pars_begin>\nvoid main() {\n#include <lights_fragment_begin>\n}'
  };
  material.onBeforeCompile(shader, {});
  assert.equal(calls, 1);
  assert.match(shader.vertexShader, /pixameShadowWorldPosition = worldPosition\.xyz/);
  assert.match(shader.fragmentShader, /floor\(position \* pixameShadowPixelsPerBlock\)/);
  assert.match(shader.fragmentShader, /pixameShadowMatrix \* vec4\(snapped - pixameShadowWorldPosition, 0\.0\)/);
  assert.match(shader.fragmentShader, /pixameFilteredSunVisibility\(pixameWorldPosition, pixameShadowWorldNormal\)/);
  assert.match(shader.fragmentShader, /if \(!pixamePixelShadowEnabled\) return pixameSunVisibility\(position\)/);
  assert.ok(shader.fragmentShader.indexOf('float pixameFilteredSunVisibility') < shader.fragmentShader.indexOf('void main()'));
  assert.match(shader.fragmentShader, /shadow = \(4\.0 \* pixameShadowTap/);
  assert.equal(shader.uniforms.pixameShadowPixelsPerBlock, pixel.uniforms.pixameShadowPixelsPerBlock);
});

test('4K mode switches both buffers and rejects insufficient graphics limits', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let sunRaytrace = null;');
  const end = source.indexOf('        function updateSunRaytrace()', start);
  assert.ok(start !== -1 && end !== -1);
  const gl = {
    MAX_VIEWPORT_DIMS: 1, MAX_RENDERBUFFER_SIZE: 2,
    getParameter(key) { return key === 1 ? [8192, 8192] : 8192; },
    drawingBufferWidth: 1024, drawingBufferHeight: 768
  };
  let disposed = 0;
  const context = vm.createContext({
    THREE, gl, pixelShadows: {}, blockShadowRadius: 24, gameSettings: {sunRaytrace: true, lightingQuality: 'off'}, blockTexture: {}, atlasTileCount: 44, treeSpecies: [],
    renderer: {capabilities: {maxTextureSize: 8192}, getContext: () => gl},
    sun: {shadow: {mapSize: new THREE.Vector2(1024, 1024), map: {dispose() { disposed++; }},
      camera: {updateProjectionMatrix() {}}}},
    createSunRaytrace: () => ({uniforms: {pixameRayEnabled: {value: false}}}),
    resize() {
      gl.drawingBufferWidth = context.gameSettings.sunRaytrace ? 3840 : 1024;
      gl.drawingBufferHeight = context.gameSettings.sunRaytrace ? 2160 : 768;
    },
    updateBlockShadowCasting() {}, updateSunForPlayer() {}, console
  });
  const profileStart = source.indexOf('        const shadowProfiles =');
  const profileEnd = source.indexOf('        function updateTerrainVisibility(', profileStart);
  assert.ok(profileStart !== -1 && profileEnd !== -1);
  vm.runInContext(source.slice(profileStart, profileEnd) + source.slice(start, end), context);
  assert.equal(context.applySunRaytraceSettings(), '');
  assert.deepEqual([gl.drawingBufferWidth, gl.drawingBufferHeight], [3840, 2160]);
  assert.equal(context.sun.shadow.mapSize.x, 4096);
  assert.equal(disposed, 1);
  context.gameSettings.sunRaytrace = false;
  assert.equal(context.applySunRaytraceSettings(), '');
  assert.equal(context.sun.shadow.mapSize.x, 1024);
  context.gameSettings.sunRaytrace = true;
  context.renderer.capabilities.maxTextureSize = 2048;
  assert.match(context.applySunRaytraceSettings(), /not supported/);
  assert.equal(context.gameSettings.sunRaytrace, false);
  assert.deepEqual([gl.drawingBufferWidth, gl.drawingBufferHeight], [1024, 768]);
});
