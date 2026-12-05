const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const createGodrays = require('../godrays.js');
const createAtmosphere = require('../atmosphere.js');

function fixture() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x123456);
  scene.fog = new THREE.Fog(0x123456, 1, 100);
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 100);
  camera.lookAt(0, 0, -1);
  camera.updateMatrixWorld();
  const sun = new THREE.DirectionalLight();
  sun.position.set(0, 0, -10);
  const texture = new THREE.Texture();
  const material = new THREE.MeshStandardMaterial({map: texture, alphaTest: 0.35});
  const leaf = new THREE.Mesh(new THREE.BoxGeometry(), material);
  leaf.position.z = -4;
  scene.add(leaf);
  const sky = createAtmosphere(THREE);
  sky.visible = true;
  scene.add(sky);
  const clouds = sky.children[0];
  const calls = [];
  const renderer = {
    autoClear: true, shadowMap: {autoUpdate: true}, target: null,
    getDrawingBufferSize(size) { return size.set(3840, 2160); },
    getRenderTarget() { return this.target; },
    setRenderTarget(target) { this.target = target; },
    render(renderScene) {
      calls.push({scene: renderScene, target: this.target, material: leaf.material, skyVisible: sky.visible,
        cloudsVisible: clouds.visible});
      if (this.fail) throw new Error('mask pass failed');
    }
  };
  return {scene, camera, sun, texture, material, leaf, sky, clouds, renderer, calls};
}

test('godrays preserve leaf transparency and render at quarter-resolution with 4K', () => {
  const f = fixture();
  const background = f.scene.background;
  const fog = f.scene.fog;
  const effect = createGodrays(THREE, f.renderer);
  effect.render(f.scene, f.camera, f.sun);
  assert.equal(f.calls.length, 3);
  assert.equal(f.calls[0].target.width, 960);
  assert.equal(f.calls[0].target.height, 540);
  assert.equal(f.calls[0].material.map, f.texture);
  assert.equal(f.calls[0].material.alphaTest, 0.35);
  assert.equal(f.calls[0].skyVisible, false);
  assert.equal(f.calls[0].cloudsVisible, false);
  assert.equal(f.sky.visible, true);
  assert.equal(f.clouds.visible, true);
  assert.equal(f.leaf.material, f.material);
  assert.equal(f.clouds.visible, true);
  assert.equal(f.sky.visible, true);
  assert.equal(f.scene.background, background);
  assert.equal(f.scene.fog, fog);
  assert.equal(f.renderer.autoClear, true);
  assert.equal(f.renderer.shadowMap.autoUpdate, true);
  assert.equal(f.renderer.target, null);
  effect.dispose();
});

test('godrays restore renderer and scene state after a failed mask pass', () => {
  const f = fixture();
  const background = f.scene.background;
  const fog = f.scene.fog;
  f.renderer.fail = true;
  const effect = createGodrays(THREE, f.renderer);
  assert.throws(() => effect.render(f.scene, f.camera, f.sun), /mask pass failed/);
  assert.equal(f.leaf.material, f.material);
  assert.equal(f.scene.background, background);
  assert.equal(f.scene.fog, fog);
  assert.equal(f.renderer.target, null);
  assert.equal(f.renderer.autoClear, true);
  assert.equal(f.renderer.shadowMap.autoUpdate, true);
  effect.dispose();
});

test('block clouds have thickness and stay anchored while the camera crosses a tile', () => {
  const sky = createAtmosphere(THREE);
  const clouds = sky.children[0];
  assert.ok(clouds.isInstancedMesh);
  assert.ok(clouds.count > 0);
  clouds.geometry.computeBoundingBox();
  assert.ok(clouds.geometry.boundingBox.max.y > clouds.geometry.boundingBox.min.y);
  function instancePosition(cameraPosition, index) {
    sky.position.copy(cameraPosition);
    sky.userData.updateClouds(cameraPosition);
    sky.updateMatrixWorld(true);
    const matrix = new THREE.Matrix4();
    clouds.getMatrixAt(index, matrix);
    return new THREE.Vector3().setFromMatrixPosition(matrix).applyMatrix4(clouds.matrixWorld);
  }
  const before = instancePosition(new THREE.Vector3(255, 20, 1), clouds.count / 3);
  const after = instancePosition(new THREE.Vector3(256, 45, 1), 0);
  assert.deepEqual(after.toArray(), before.toArray());
  assert.equal(after.y, 112);
});

test('invisible materials do not become occluders', () => {
  const f = fixture();
  f.material.visible = false;
  const effect = createGodrays(THREE, f.renderer);
  effect.render(f.scene, f.camera, f.sun);
  assert.equal(f.calls[0].material.visible, false);
  effect.dispose();
});
