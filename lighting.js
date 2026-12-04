(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createLighting = factory;
})(globalThis, function createLighting(THREE, renderer) {
  const sceneTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: true});
  const brightTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  const blurTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  for (const target of [sceneTarget, brightTarget, blurTarget]) target.texture.generateMipmaps = false;
  const screen = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneBufferGeometry(2, 2);
  const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const bright = new THREE.ShaderMaterial({
    uniforms: {image: {value: sceneTarget.texture}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D image;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(image, vUv).rgb;
        float brightness = dot(color, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(color * smoothstep(0.68, 0.95, brightness), 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });
  const blur = new THREE.ShaderMaterial({
    uniforms: {image: {value: brightTarget.texture}, stepSize: {value: new THREE.Vector2()}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D image;
      uniform vec2 stepSize;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(image, vUv).rgb * 0.227027;
        color += texture2D(image, vUv + stepSize * 1.384615).rgb * 0.316216;
        color += texture2D(image, vUv - stepSize * 1.384615).rgb * 0.316216;
        color += texture2D(image, vUv + stepSize * 3.230769).rgb * 0.070270;
        color += texture2D(image, vUv - stepSize * 3.230769).rgb * 0.070270;
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });
  const composite = new THREE.ShaderMaterial({
    uniforms: {image: {value: sceneTarget.texture}, bloom: {value: brightTarget.texture},
      strength: {value: 0}, grade: {value: 0}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D image;
      uniform sampler2D bloom;
      uniform float strength;
      uniform float grade;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(image, vUv).rgb;
        color += texture2D(bloom, vUv).rgb * strength;
        color *= mix(vec3(1.0), vec3(1.035, 1.01, 0.98), grade);
        float vignette = 1.0 - smoothstep(0.2, 0.95, length(vUv - 0.5));
        color *= mix(1.0, 0.92 + 0.08 * vignette, grade);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });
  const quad = new THREE.Mesh(geometry, bright);
  quad.frustumCulled = false;
  screen.add(quad);
  const size = new THREE.Vector2();
  const levels = {
    low: {strength: 0.16, grade: 0.25, radius: 1},
    medium: {strength: 0.3, grade: 0.45, radius: 1.5},
    high: {strength: 0.45, grade: 0.7, radius: 2},
    ultra: {strength: 0.65, grade: 1, radius: 2.5}
  };
  function render(drawWorld, level) {
    const preset = levels[level];
    if (!preset) throw new Error('Invalid lighting quality.');
    renderer.getDrawingBufferSize(size);
    const width = Math.max(1, size.x);
    const height = Math.max(1, size.y);
    const scale = Math.min(1, 960 / width, 540 / height) / 2;
    const blurWidth = Math.max(1, Math.ceil(width * scale));
    const blurHeight = Math.max(1, Math.ceil(height * scale));
    if (sceneTarget.width !== width || sceneTarget.height !== height) sceneTarget.setSize(width, height);
    if (brightTarget.width !== blurWidth || brightTarget.height !== blurHeight) {
      brightTarget.setSize(blurWidth, blurHeight);
      blurTarget.setSize(blurWidth, blurHeight);
    }
    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    try {
      renderer.setRenderTarget(sceneTarget);
      renderer.autoClear = true;
      drawWorld();
      quad.material = bright;
      renderer.setRenderTarget(brightTarget);
      renderer.render(screen, camera);
      quad.material = blur;
      blur.uniforms.image.value = brightTarget.texture;
      blur.uniforms.stepSize.value.set(preset.radius / blurWidth, 0);
      renderer.setRenderTarget(blurTarget);
      renderer.render(screen, camera);
      blur.uniforms.image.value = blurTarget.texture;
      blur.uniforms.stepSize.value.set(0, preset.radius / blurHeight);
      renderer.setRenderTarget(brightTarget);
      renderer.render(screen, camera);
      quad.material = composite;
      composite.uniforms.strength.value = preset.strength;
      composite.uniforms.grade.value = preset.grade;
      renderer.setRenderTarget(previousTarget);
      renderer.render(screen, camera);
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }
  function dispose() {
    for (const target of [sceneTarget, brightTarget, blurTarget]) target.dispose();
    for (const material of [bright, blur, composite]) material.dispose();
    geometry.dispose();
  }
  return {render, dispose};
});
