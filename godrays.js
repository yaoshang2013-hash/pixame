(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createGodrays = factory;
})(globalThis, function createGodrays(THREE, renderer) {
  const mask = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: true});
  const rays = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  mask.texture.generateMipmaps = false;
  rays.texture.generateMipmaps = false;
  const screen = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneBufferGeometry(2, 2);
  const radial = new THREE.ShaderMaterial({
    uniforms: {mask: {value: mask.texture}, sun: {value: new THREE.Vector2()}, aspect: {value: 1}},
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D mask;
      uniform vec2 sun;
      uniform float aspect;
      varying vec2 vUv;
      void main() {
        vec2 stepUv = (vUv - sun) * (0.97 / 32.0);
        vec2 point = vUv;
        float light = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 32; i++) {
          point -= stepUv;
          if (point.x >= 0.0 && point.x <= 1.0 && point.y >= 0.0 && point.y <= 1.0) {
            float distanceToSun = length((point - sun) * vec2(aspect, 1.0));
            light += texture2D(mask, point).r * exp(-distanceToSun * 6.0) * decay;
          }
          decay *= 0.96;
        }
        float falloff = max(0.0, 1.0 - length((vUv - sun) * vec2(aspect, 1.0)) * 0.7);
        gl_FragColor = vec4(vec3(clamp(light * 0.022 * falloff, 0.0, 0.45)), 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });
  const composite = new THREE.ShaderMaterial({
    uniforms: {rays: {value: rays.texture}},
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D rays; varying vec2 vUv; void main() { float a = texture2D(rays, vUv).r; gl_FragColor = vec4(1.0, 0.87, 0.62, a); }',
    blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false
  });
  const quad = new THREE.Mesh(geometry, radial);
  quad.frustumCulled = false;
  screen.add(quad);
  const maskMaterials = new Map();
  const sunPosition = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const forward = new THREE.Vector3();
  const size = new THREE.Vector2();

  function maskMaterial(source) {
    let material = maskMaterials.get(source);
    if (!material) {
      material = new THREE.MeshBasicMaterial({color: 0x000000});
      maskMaterials.set(source, material);
    }
    const map = source.map || null;
    const alphaMap = source.alphaMap || null;
    const alphaTest = source.alphaTest || 0;
    if (material.map !== map || material.alphaMap !== alphaMap || material.alphaTest !== alphaTest || material.side !== source.side) {
      material.map = map;
      material.alphaMap = alphaMap;
      material.alphaTest = alphaTest;
      material.side = source.side;
      material.needsUpdate = true;
    }
    material.colorWrite = source.colorWrite;
    material.visible = source.visible;
    return material;
  }

  function render(scene, viewCamera, sun) {
    direction.copy(sun.position).sub(sun.target.position).normalize();
    viewCamera.getWorldDirection(forward);
    if (forward.dot(direction) <= 0) return;
    sunPosition.copy(viewCamera.position).addScaledVector(direction, 100).project(viewCamera);
    if (sunPosition.x < -2 || sunPosition.x > 2 || sunPosition.y < -2 || sunPosition.y > 2) return;
    renderer.getDrawingBufferSize(size);
    const width = Math.max(1, Math.min(960, Math.ceil(size.x / 4)));
    const height = Math.max(1, Math.min(540, Math.ceil(size.y / 4)));
    if (mask.width !== width || mask.height !== height) {
      mask.setSize(width, height);
      rays.setSize(width, height);
    }
    radial.uniforms.sun.value.set((sunPosition.x + 1) / 2, (sunPosition.y + 1) / 2);
    radial.uniforms.aspect.value = viewCamera.aspect;
    const previousTarget = renderer.getRenderTarget();
    const previousBackground = scene.background;
    const previousFog = scene.fog;
    const previousAutoClear = renderer.autoClear;
    const previousShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    const changed = [];
    try {
      scene.traverse(object => {
        if (object.isSprite || object.userData.lightingSky) {
          changed.push({object, visible: object.visible});
          object.visible = false;
        } else if (object.isMesh && object.material) {
          changed.push({object, material: object.material});
          object.material = Array.isArray(object.material)
            ? object.material.map(maskMaterial) : maskMaterial(object.material);
        }
      });
      scene.background = new THREE.Color(0xffffff);
      scene.fog = null;
      renderer.autoClear = true;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(mask);
      renderer.render(scene, viewCamera);
      quad.material = radial;
      renderer.setRenderTarget(rays);
      renderer.render(screen, camera);
      renderer.setRenderTarget(previousTarget);
      renderer.autoClear = false;
      quad.material = composite;
      renderer.render(screen, camera);
    } finally {
      for (const entry of changed) {
        if ('material' in entry) entry.object.material = entry.material;
        else entry.object.visible = entry.visible;
      }
      scene.background = previousBackground;
      scene.fog = previousFog;
      renderer.shadowMap.autoUpdate = previousShadowAutoUpdate;
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }

  function dispose() {
    mask.dispose();
    rays.dispose();
    geometry.dispose();
    radial.dispose();
    composite.dispose();
    for (const material of maskMaterials.values()) material.dispose();
    maskMaterials.clear();
  }

  return {render, dispose};
});
