(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createLighting = factory;
})(globalThis, function createLighting(THREE, renderer, antialias = false) {
  if (!renderer.capabilities.isWebGL2 && !renderer.extensions.has('WEBGL_depth_texture')) {
    throw new Error('Lighting effects require depth textures.');
  }
  const Target = antialias && renderer.capabilities.isWebGL2 ? THREE.WebGLMultisampleRenderTarget : THREE.WebGLRenderTarget;
  const sceneTarget = new Target(1, 1, {depthBuffer: true});
  sceneTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  const occlusionTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  const brightTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  const blurTarget = new THREE.WebGLRenderTarget(1, 1, {depthBuffer: false});
  for (const target of [sceneTarget, occlusionTarget, brightTarget, blurTarget]) target.texture.generateMipmaps = false;
  const screen = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.PlaneBufferGeometry(2, 2);
  const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const occlusion = new THREE.ShaderMaterial({
    uniforms: {
      depth: {value: sceneTarget.depthTexture},
      inverseProjection: {value: new THREE.Matrix4()},
      pixelSize: {value: new THREE.Vector2()},
      depthPixelSize: {value: new THREE.Vector2()},
      aspect: {value: 1},
      sampleRadius: {value: 0.012}
    },
    vertexShader,
    fragmentShader: `
      uniform sampler2D depth;
      uniform mat4 inverseProjection;
      uniform vec2 pixelSize;
      uniform vec2 depthPixelSize;
      uniform float aspect;
      uniform float sampleRadius;
      varying vec2 vUv;
      vec3 positionAt(vec2 uv, float d) {
        vec4 p = inverseProjection * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
        return p.xyz / p.w;
      }
      vec2 depthUv(vec2 uv) {
        return (floor(uv / depthPixelSize) + 0.5) * depthPixelSize;
      }
      float sampleOcclusion(vec2 uv, vec3 center, vec3 normal) {
        if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return 0.0;
        uv = depthUv(uv);
        float d = texture2D(depth, uv).x;
        if (d >= 0.999999) return 0.0;
        vec3 delta = positionAt(uv, d) - center;
        float distanceToSample = length(delta);
        if (distanceToSample < 0.001) return 0.0;
        float facing = max(dot(normal, delta / distanceToSample) - 0.08, 0.0);
        return facing * (1.0 - smoothstep(0.2, 1.5, distanceToSample));
      }
      void main() {
        vec2 centerUv = depthUv(vUv);
        float d = texture2D(depth, centerUv).x;
        if (d >= 0.999999) { gl_FragColor = vec4(1.0); return; }
        vec3 p = positionAt(centerUv, d);
        vec2 leftUv = depthUv(vUv - vec2(pixelSize.x, 0.0));
        vec2 rightUv = depthUv(vUv + vec2(pixelSize.x, 0.0));
        vec2 downUv = depthUv(vUv - vec2(0.0, pixelSize.y));
        vec2 upUv = depthUv(vUv + vec2(0.0, pixelSize.y));
        vec3 left = positionAt(leftUv, texture2D(depth, leftUv).x);
        vec3 right = positionAt(rightUv, texture2D(depth, rightUv).x);
        vec3 down = positionAt(downUv, texture2D(depth, downUv).x);
        vec3 up = positionAt(upUv, texture2D(depth, upUv).x);
        vec3 dx = abs(right.z - p.z) < abs(left.z - p.z) ? right - p : p - left;
        vec3 dy = abs(up.z - p.z) < abs(down.z - p.z) ? up - p : p - down;
        vec3 n = normalize(cross(dx, dy));
        if (dot(n, -p) < 0.0) n = -n;
        vec2 r = vec2(sampleRadius / aspect, sampleRadius);
        float a = 0.0;
        a += sampleOcclusion(vUv + r * vec2(1.0, 0.0), p, n);
        a += sampleOcclusion(vUv + r * vec2(-1.0, 0.0), p, n);
        a += sampleOcclusion(vUv + r * vec2(0.0, 1.0), p, n);
        a += sampleOcclusion(vUv + r * vec2(0.0, -1.0), p, n);
        a += sampleOcclusion(vUv + r * vec2(0.7, 0.7), p, n);
        a += sampleOcclusion(vUv + r * vec2(-0.7, 0.7), p, n);
        a += sampleOcclusion(vUv + r * vec2(0.7, -0.7), p, n);
        a += sampleOcclusion(vUv + r * vec2(-0.7, -0.7), p, n);
        gl_FragColor = vec4(vec3(clamp(1.0 - a * 0.25, 0.68, 1.0)), 1.0);
      }
    `,
    depthTest: false, depthWrite: false
  });
  const bright = new THREE.ShaderMaterial({
    uniforms: {image: {value: sceneTarget.texture}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D image;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(image, vUv).rgb;
        float brightness = dot(color, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor = vec4(color * smoothstep(0.78, 1.0, brightness), 1.0);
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
    uniforms: {image: {value: sceneTarget.texture}, depth: {value: sceneTarget.depthTexture},
      inverseProjection: {value: new THREE.Matrix4()}, bloom: {value: brightTarget.texture},
      occlusion: {value: occlusionTarget.texture}, occlusionStrength: {value: 0},
      strength: {value: 0}, grade: {value: 0}, haze: {value: 0}, saturation: {value: 1}},
    vertexShader,
    fragmentShader: `
      uniform sampler2D image;
      uniform sampler2D depth;
      uniform mat4 inverseProjection;
      uniform sampler2D bloom;
      uniform sampler2D occlusion;
      uniform float occlusionStrength;
      uniform float strength;
      uniform float grade;
      uniform float haze;
      uniform float saturation;
      varying vec2 vUv;
      void main() {
        vec3 color = texture2D(image, vUv).rgb;
        float shade = (1.0 - texture2D(occlusion, vUv).r) * occlusionStrength;
        color *= 1.0 - shade;
        float d = texture2D(depth, vUv).x;
        if (d < 0.999999) {
          vec4 position = inverseProjection * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          float distanceFog = smoothstep(32.0, 200.0, -position.z / position.w) * haze;
          color = mix(color, vec3(0.66, 0.77, 0.79), distanceFog);
        }
        color += texture2D(bloom, vUv).rgb * strength * (1.0 - color);
        color = clamp((color - 0.5) * (1.0 + grade) + 0.5, 0.0, 1.0);
        float luminance = dot(color, vec3(0.2126, 0.7152, 0.0722));
        color = clamp(mix(vec3(luminance), color, saturation), 0.0, 1.0);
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
    low: {strength: 0.01, grade: 0.01, radius: 1, occlusion: 0.55, sampleRadius: 0.008, aoWidth: 640, aoHeight: 360, haze: 0.02, saturation: 1},
    medium: {strength: 0.03, grade: 0.025, radius: 1.5, occlusion: 0.8, sampleRadius: 0.012, aoWidth: 960, aoHeight: 540, haze: 0.12, saturation: 1.02},
    high: {strength: 0.06, grade: 0.045, radius: 2, occlusion: 1.05, sampleRadius: 0.017, aoWidth: 1280, aoHeight: 720, haze: 0.28, saturation: 1.04},
    ultra: {strength: 0.1, grade: 0.065, radius: 2.5, occlusion: 1.3, sampleRadius: 0.022, aoWidth: 1600, aoHeight: 900, haze: 0.42, saturation: 1.06}
  };
  function render(drawWorld, level, viewCamera, shadowsEnabled = true) {
    const preset = levels[level];
    if (!preset) throw new Error('Invalid lighting quality.');
    renderer.getDrawingBufferSize(size);
    const width = Math.max(1, size.x);
    const height = Math.max(1, size.y);
    const scale = Math.min(1, 960 / width, 540 / height) / 2;
    const blurWidth = Math.max(1, Math.ceil(width * scale));
    const blurHeight = Math.max(1, Math.ceil(height * scale));
    if (sceneTarget.width !== width || sceneTarget.height !== height) sceneTarget.setSize(width, height);
    const aoScale = Math.min(1, preset.aoWidth / width, preset.aoHeight / height);
    const aoWidth = Math.max(1, Math.ceil(width * aoScale));
    const aoHeight = Math.max(1, Math.ceil(height * aoScale));
    if (occlusionTarget.width !== aoWidth || occlusionTarget.height !== aoHeight) {
      occlusionTarget.setSize(aoWidth, aoHeight);
    }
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
      quad.material = occlusion;
      occlusion.uniforms.inverseProjection.value.copy(viewCamera.projectionMatrixInverse);
      occlusion.uniforms.pixelSize.value.set(1 / aoWidth, 1 / aoHeight);
      occlusion.uniforms.depthPixelSize.value.set(1 / width, 1 / height);
      occlusion.uniforms.aspect.value = width / height;
      occlusion.uniforms.sampleRadius.value = preset.sampleRadius;
      if (shadowsEnabled) {
        renderer.setRenderTarget(occlusionTarget);
        renderer.render(screen, camera);
      }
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
      composite.uniforms.occlusionStrength.value = shadowsEnabled ? preset.occlusion : 0;
      composite.uniforms.haze.value = preset.haze;
      composite.uniforms.saturation.value = preset.saturation;
      composite.uniforms.inverseProjection.value.copy(viewCamera.projectionMatrixInverse);
      renderer.setRenderTarget(previousTarget);
      renderer.render(screen, camera);
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setRenderTarget(previousTarget);
    }
  }
  function dispose() {
    for (const target of [sceneTarget, occlusionTarget, brightTarget, blurTarget]) target.dispose();
    for (const material of [occlusion, bright, blur, composite]) material.dispose();
    geometry.dispose();
  }
  return {render, dispose};
});
