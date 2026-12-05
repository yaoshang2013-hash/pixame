const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const createLighting = require('../lighting.js');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function fixture() {
  const original = new THREE.WebGLRenderTarget(20, 20);
  const calls = [];
  const renderer = {
    capabilities: {isWebGL2: true},
    autoClear: false,
    target: original,
    getDrawingBufferSize(size) { return size.set(3840, 2160); },
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    render(scene) {
      const material = scene.children[0].material;
      calls.push({target: this.target, material, width: this.target?.width, height: this.target?.height,
        strength: material.uniforms.strength?.value, haze: material.uniforms.haze?.value,
        occlusion: material.uniforms.occlusionStrength?.value,
        pixelSize: material.uniforms.pixelSize?.value.clone(), depthPixelSize: material.uniforms.depthPixelSize?.value.clone()});
    }
  };
  return {renderer, calls, original};
}

test('lighting preserves the 4K scene, bounds bloom resolution and applies selected intensity', () => {
  const f = fixture();
  const lighting = createLighting(THREE, f.renderer);
  let worldTarget;
  const camera = new THREE.PerspectiveCamera();
  lighting.render(() => { worldTarget = f.renderer.target; }, 'low', camera);
  assert.deepEqual([worldTarget.width, worldTarget.height], [3840, 2160]);
  assert.ok(worldTarget.depthTexture);
  assert.deepEqual([f.calls[0].width, f.calls[0].height], [640, 360]);
  assert.deepEqual(f.calls[0].pixelSize.toArray(), [1 / 640, 1 / 360]);
  assert.deepEqual(f.calls[0].depthPixelSize.toArray(), [1 / 3840, 1 / 2160]);
  assert.deepEqual([f.calls[1].target.width, f.calls[1].target.height], [480, 270]);
  assert.equal(f.calls.length, 5);
  assert.equal(f.renderer.target, f.original);
  assert.equal(f.renderer.autoClear, false);
  for (const level of ['medium', 'high', 'ultra']) lighting.render(() => {}, level, camera);
  const composites = [4, 9, 14, 19].map(index => f.calls[index]);
  for (let i = 1; i < composites.length; i++) {
    assert.ok(composites[i].strength > composites[i - 1].strength);
    assert.ok(composites[i].occlusion > composites[i - 1].occlusion);
    assert.ok(composites[i].haze > composites[i - 1].haze);
  }
  assert.ok(composites[3].strength <= 0.1, 'highlights should not wash out the scene');
  assert.deepEqual([f.calls[15].width, f.calls[15].height], [1600, 900]);
  lighting.dispose();
});

test('lighting restores the render target and auto-clear after errors', () => {
  const f = fixture();
  const lighting = createLighting(THREE, f.renderer);
  assert.throws(() => lighting.render(() => { throw new Error('render failed'); }, 'medium'), /render failed/);
  assert.equal(f.renderer.target, f.original);
  assert.equal(f.renderer.autoClear, false);
  assert.throws(() => lighting.render(() => {}, 'unknown'), /quality/i);
  lighting.dispose();
});

test('lighting reports unsupported depth textures', () => {
  const f = fixture();
  f.renderer.capabilities.isWebGL2 = false;
  f.renderer.extensions = {has: () => false};
  assert.throws(() => createLighting(THREE, f.renderer), /depth textures/);
});

test('lighting adjusts scene lights only while enabled and restores them on failure', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = source.indexOf('        let lighting = null;');
  const end = source.indexOf('        function applyGodraysSettings()', start);
  assert.ok(start !== -1 && end !== -1);
  let disposed = false;
  const context = vm.createContext({
    gameSettings: {lightingQuality: 'high', sunRaytrace: false}, ambientLight: {intensity: 0.45},
    sun: new THREE.DirectionalLight(0xffffff, 1.1), atmosphere: {visible: false},
    THREE, blockShadowRadius: 24, renderer: {capabilities: {maxTextureSize: 4096}}, console: {error() {}, warn() {}},
    updateBlockShadowCasting() {}, updateSunForPlayer() {},
    createLighting: () => ({dispose() { disposed = true; }})
  });
  const profileStart = source.indexOf('        const shadowProfiles =');
  const profileEnd = source.indexOf('        function updateTerrainVisibility(', profileStart);
  assert.ok(profileStart !== -1 && profileEnd !== -1);
  vm.runInContext(source.slice(profileStart, profileEnd) + source.slice(start, end), context);
  assert.equal(context.applyLightingSettings(), '');
  assert.equal(context.ambientLight.intensity, 0.36);
  assert.equal(context.sun.intensity, 0.9);
  assert.equal(context.sun.shadow.camera.far, 300);
  assert.equal(context.sun.shadow.mapSize.x, 2048);
  assert.equal(context.sun.shadow.normalBias, 128 / 2048);
  context.gameSettings.lightingQuality = 'low';
  context.applyLightingSettings();
  assert.equal(context.sun.shadow.camera.right, 32);
  assert.equal(context.sun.shadow.mapSize.x, 1024);
  assert.equal(context.sun.shadow.normalBias, 64 / 1024);
  context.gameSettings.lightingQuality = 'ultra';
  context.applyLightingSettings();
  assert.equal(context.sun.shadow.camera.right, 80);
  assert.equal(context.sun.shadow.mapSize.x, 4096);
  assert.equal(context.sun.shadow.normalBias, 160 / 4096);
  context.renderer.capabilities.maxTextureSize = 1024;
  context.applyLightingSettings();
  assert.equal(context.sun.shadow.mapSize.x, 1024);
  assert.equal(context.sun.shadow.normalBias, 160 / 1024);
  context.renderer.capabilities.maxTextureSize = 4096;
  context.gameSettings.lightingQuality = 'off';
  context.applyLightingSettings();
  assert.ok(disposed);
  assert.equal(context.ambientLight.intensity, 0.45);
  assert.equal(context.sun.intensity, 1.1);
  assert.equal(context.sun.shadow.camera.far, 50);
  assert.equal(context.sun.shadow.mapSize.x, 1024);
  assert.equal(context.sun.shadow.normalBias, 0);
  context.gameSettings.lightingQuality = 'high';
  context.createLighting = () => { throw new Error('failed'); };
  assert.match(context.applyLightingSettings(), /Could not initialize/);
  assert.equal(context.gameSettings.lightingQuality, 'off');
  assert.equal(context.ambientLight.intensity, 0.45);
  assert.equal(context.sun.intensity, 1.1);
});
