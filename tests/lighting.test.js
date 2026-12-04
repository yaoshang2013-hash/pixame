const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const createLighting = require('../lighting.js');

function fixture() {
  const original = new THREE.WebGLRenderTarget(20, 20);
  const calls = [];
  const renderer = {
    autoClear: false,
    target: original,
    getDrawingBufferSize(size) { return size.set(3840, 2160); },
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    render(scene) {
      const material = scene.children[0].material;
      calls.push({target: this.target, material, strength: material.uniforms.strength?.value});
    }
  };
  return {renderer, calls, original};
}

test('lighting preserves the 4K scene, bounds bloom resolution and applies selected intensity', () => {
  const f = fixture();
  const lighting = createLighting(THREE, f.renderer);
  let worldTarget;
  lighting.render(() => { worldTarget = f.renderer.target; }, 'low');
  assert.deepEqual([worldTarget.width, worldTarget.height], [3840, 2160]);
  assert.deepEqual([f.calls[0].target.width, f.calls[0].target.height], [480, 270]);
  assert.equal(f.calls.length, 4);
  assert.equal(f.renderer.target, f.original);
  assert.equal(f.renderer.autoClear, false);
  const low = f.calls[3].strength;
  lighting.render(() => {}, 'ultra');
  assert.ok(f.calls[7].strength > low);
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
