(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSunRaytrace = factory;
})(globalThis, function createSunRaytrace(THREE, atlas, tileCount, species, pixelShadows = null) {
  const width = 48, height = 64, depth = 48;
  const data = new Uint8Array(width * height * depth * 4);
  const texture = new THREE.DataTexture(data, width * depth, height, THREE.RGBAFormat);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  const uniforms = {
    pixameRayEnabled: {value: false},
    pixameRayVoxels: {value: texture},
    pixameRayAtlas: {value: atlas},
    pixameRayOrigin: {value: new THREE.Vector3()},
    pixameRayDirection: {value: new THREE.Vector3(5, 10, 5).normalize()},
    pixameRayTileCount: {value: tileCount}
  };
  const installed = new WeakSet();
  const shadowLine = 'directLight.color *= all( bvec2( directLight.visible, receiveShadow ) ) ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.0;';
  const directionalChunk = THREE.ShaderChunk.lights_fragment_begin;
  if (!directionalChunk.includes(shadowLine)) throw new Error('Unsupported directional-light shader');
  const modifiedLights = directionalChunk.replace(shadowLine, `${shadowLine}
    if (pixameRayEnabled && directLight.visible && receiveShadow) {
      directLight.color *= ${pixelShadows ? 'pixameFilteredSunVisibility(pixameWorldPosition, pixameShadowWorldNormal)' : 'pixameSunVisibility(pixameWorldPosition)'};
    }`);
  const fragmentCode = `
    uniform bool pixameRayEnabled;
    uniform sampler2D pixameRayVoxels;
    uniform sampler2D pixameRayAtlas;
    uniform vec3 pixameRayOrigin;
    uniform vec3 pixameRayDirection;
    uniform float pixameRayTileCount;
    varying vec3 pixameWorldPosition;

    float pixameLeafAlpha(float tile, vec3 point, vec3 cell, int axis, bool positiveFace) {
      vec3 p = clamp(point - cell, vec3(0.0001), vec3(0.9999));
      vec2 uv;
      if (axis == 0) uv = vec2(positiveFace ? p.z : 1.0 - p.z, p.y);
      else if (axis == 1) uv = vec2(1.0 - p.x, positiveFace ? 1.0 - p.z : p.z);
      else uv = vec2(positiveFace ? 1.0 - p.x : p.x, p.y);
      return texture2D(pixameRayAtlas, vec2((tile + uv.x) / pixameRayTileCount, uv.y)).a;
    }

    float pixameSunVisibility(vec3 position) {
      vec3 start = position + pixameRayDirection * 0.002;
      vec3 cell = floor(start);
      vec3 stepDirection = sign(pixameRayDirection);
      vec3 safeDirection = max(abs(pixameRayDirection), vec3(0.00001));
      vec3 tDelta = 1.0 / safeDirection;
      vec3 boundary = cell + step(vec3(0.0), pixameRayDirection);
      vec3 tMax = abs((boundary - start) / max(safeDirection, vec3(0.00001)));
      for (int iteration = 0; iteration < 96; iteration++) {
        int axis;
        float entry;
        if (tMax.x <= tMax.y && tMax.x <= tMax.z) {
          axis = 0; entry = tMax.x; tMax.x += tDelta.x; cell.x += stepDirection.x;
        } else if (tMax.y <= tMax.z) {
          axis = 1; entry = tMax.y; tMax.y += tDelta.y; cell.y += stepDirection.y;
        } else {
          axis = 2; entry = tMax.z; tMax.z += tDelta.z; cell.z += stepDirection.z;
        }
        if (entry > 32.0) break;
        vec3 local = cell - pixameRayOrigin;
        if (local.x < 0.0 || local.x >= 48.0 || local.y < 0.0 || local.y >= 64.0 ||
            local.z < 0.0 || local.z >= 48.0) break;
        float voxel = floor(texture2D(pixameRayVoxels,
          vec2((local.x + local.z * 48.0 + 0.5) / 2304.0, (local.y + 0.5) / 64.0)).r * 255.0 + 0.5);
        if (voxel == 1.0) return 0.0;
        if (voxel >= 2.0) {
          float exitTime = min(tMax.x, min(tMax.y, tMax.z));
          int exitAxis = tMax.x <= tMax.y && tMax.x <= tMax.z ? 0 : (tMax.y <= tMax.z ? 1 : 2);
          bool entryPositive = axis == 0 ? stepDirection.x < 0.0 : (axis == 1 ? stepDirection.y < 0.0 : stepDirection.z < 0.0);
          bool exitPositive = exitAxis == 0 ? stepDirection.x > 0.0 : (exitAxis == 1 ? stepDirection.y > 0.0 : stepDirection.z > 0.0);
          float tile = voxel - 2.0;
          if (pixameLeafAlpha(tile, start + pixameRayDirection * entry, cell, axis, entryPositive) >= 0.35 ||
              pixameLeafAlpha(tile, start + pixameRayDirection * exitTime, cell, exitAxis, exitPositive) >= 0.35) return 0.0;
        }
      }
      return 1.0;
    }
  `;
  const pixelRayCode = pixelShadows ? `
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    float pixameFilteredSunVisibility(vec3 position, vec3 normal) {
      if (!pixamePixelShadowEnabled) return pixameSunVisibility(position);
      vec3 center = pixameShadowSamplePosition(position, normal);
      vec3 u = pixameShadowGridOffset(normal, vec2(1.0, 0.0));
      vec3 v = pixameShadowGridOffset(normal, vec2(0.0, 1.0));
      return (4.0 * pixameSunVisibility(center)
        + pixameSunVisibility(center + u) + pixameSunVisibility(center - u)
        + pixameSunVisibility(center + v) + pixameSunVisibility(center - v)) / 8.0;
    }
    #endif
  ` : '';

  function install(material) {
    if (!material || installed.has(material) || (!material.isMeshStandardMaterial && !material.isMeshLambertMaterial)) return;
    installed.add(material);
    const previous = material.onBeforeCompile;
    const previousCacheKey = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 pixameWorldPosition;');
      shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `
        #include <project_vertex>
        vec4 pixameWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          pixameWorld = instanceMatrix * pixameWorld;
        #endif
        pixameWorldPosition = (modelMatrix * pixameWorld).xyz;
      `);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${fragmentCode}`);
      if (pixelShadows) {
        shader.fragmentShader = shader.fragmentShader.replace('#include <lights_pars_begin>', `${pixelRayCode}\n#include <lights_pars_begin>`);
      }
      shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', modifiedLights);
    };
    material.customProgramCacheKey = () => `${previousCacheKey}|pixame-sun-raytrace`;
    material.needsUpdate = true;
  }

  function rebuild(chunks, position) {
    const origin = uniforms.pixameRayOrigin.value;
    origin.set(Math.floor(position.x / 8) * 8 - 24, Math.floor(position.y / 8) * 8 - 16,
      Math.floor(position.z / 8) * 8 - 24);
    data.fill(0);
    for (const chunk of chunks) {
      if (chunk.lod !== 'high' || chunk.chunkX * 32 >= origin.x + width ||
          (chunk.chunkX + 1) * 32 <= origin.x || chunk.chunkZ * 32 >= origin.z + depth ||
          (chunk.chunkZ + 1) * 32 <= origin.z) continue;
      for (const mesh of chunk.group.children) {
        if (!mesh.userData.blockShadowCaster || !mesh.userData.blockRecords) continue;
        const leaf = mesh.userData.foliageSpecies;
        const speciesIndex = species.indexOf(leaf);
        const tile = leaf ? (speciesIndex < 0 ? 10 : 24 + speciesIndex * 3) : null;
        const value = tile === null ? 1 : tile + 2;
        for (const [x, y, z, blockHeight = 1] of mesh.userData.blockRecords) {
          const lx = x - origin.x, lz = z - origin.z;
          if (lx < 0 || lx >= width || lz < 0 || lz >= depth) continue;
          const startY = Math.max(0, y - origin.y);
          const endY = Math.min(height, Math.ceil(y + blockHeight - origin.y));
          for (let ly = startY; ly < endY; ly++) {
            const index = (ly * width * depth + lz * width + lx) * 4;
            if (value === 1 || data[index] === 0) data[index] = value;
          }
        }
      }
    }
    texture.needsUpdate = true;
  }

  return {uniforms, install, rebuild, texture};
});
