(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createAtmosphere = factory;
})(globalThis, function createAtmosphere(THREE) {
  const material = new THREE.ShaderMaterial({
    uniforms: {sunDirection: {value: new THREE.Vector3(5, 10, 5).normalize()}},
    vertexShader: `
      varying vec3 skyDirection;
      void main() {
        skyDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 sunDirection;
      varying vec3 skyDirection;
      void main() {
        vec3 direction = normalize(skyDirection);
        float elevation = max(direction.y, 0.0);
        float height = pow(elevation, 0.55);
        vec3 horizon = vec3(0.53, 0.81, 0.92);
        vec3 zenith = vec3(0.22, 0.42, 0.68);
        vec3 color = mix(horizon, zenith, height);
        float towardSun = max(dot(direction, normalize(sunDirection)), 0.0);
        color += vec3(0.18, 0.13, 0.07) * pow(towardSun, 16.0);
        float sun = smoothstep(0.9994, 0.9998, towardSun);
        color = mix(color, vec3(1.0, 0.96, 0.83), sun);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    side: THREE.BackSide, depthTest: false, depthWrite: false
  });
  const sky = new THREE.Mesh(new THREE.SphereBufferGeometry(500, 32, 16), material);
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  sky.visible = false;
  sky.userData.lightingSky = true;

  const tileSize = 256;
  const cellSize = 16;
  function cloudNoise(x, z, period) {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const smoothX = fx * fx * (3 - 2 * fx);
    const smoothZ = fz * fz * (3 - 2 * fz);
    function hash(a, b) {
      a = ((a % period) + period) % period;
      b = ((b % period) + period) % period;
      const value = Math.sin(a * 127.1 + b * 311.7 + 37.2) * 43758.5453;
      return value - Math.floor(value);
    }
    const top = THREE.MathUtils.lerp(hash(ix, iz), hash(ix + 1, iz), smoothX);
    const bottom = THREE.MathUtils.lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), smoothX);
    return THREE.MathUtils.lerp(top, bottom, smoothZ);
  }
  const cells = [];
  for (let x = 0; x < tileSize / cellSize; x++) {
    for (let z = 0; z < tileSize / cellSize; z++) {
      const value = cloudNoise(x / 4, z / 4, 4) * 0.7 + cloudNoise(x / 2 + 11, z / 2 + 7, 8) * 0.3;
      if (value > 0.55) cells.push([x, z]);
    }
  }
  const cloudGeometry = new THREE.BoxBufferGeometry(cellSize, 12, cellSize);
  const normals = cloudGeometry.getAttribute('normal');
  const colors = [];
  for (let i = 0; i < normals.count; i++) {
    const y = normals.getY(i);
    const color = y > 0 ? [1, 0.99, 0.96] : y < 0 ? [0.7, 0.76, 0.8] : [0.85, 0.89, 0.91];
    colors.push(...color);
  }
  cloudGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const clouds = new THREE.InstancedMesh(cloudGeometry,
    new THREE.MeshBasicMaterial({vertexColors: true, fog: false}), cells.length * 9);
  const matrix = new THREE.Matrix4();
  let index = 0;
  for (let tileX = -1; tileX <= 1; tileX++) {
    for (let tileZ = -1; tileZ <= 1; tileZ++) {
      for (const [x, z] of cells) {
        matrix.makeTranslation(tileX * tileSize + (x + 0.5) * cellSize, 0,
          tileZ * tileSize + (z + 0.5) * cellSize);
        clouds.setMatrixAt(index++, matrix);
      }
    }
  }
  clouds.instanceMatrix.needsUpdate = true;
  clouds.frustumCulled = false;
  clouds.userData.lightingSky = true;
  sky.add(clouds);
  sky.userData.updateClouds = position => {
    clouds.position.set(Math.floor(position.x / tileSize) * tileSize - position.x,
      112 - position.y, Math.floor(position.z / tileSize) * tileSize - position.z);
  };
  return sky;
});
