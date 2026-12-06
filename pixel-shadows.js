(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createPixelShadows = factory;
})(globalThis, function createPixelShadows(THREE, shadowMatrix) {
  const uniforms = {
    pixamePixelShadowEnabled: {value: false},
    pixameShadowPixelsPerBlock: {value: 8},
    pixameShadowMatrix: {value: shadowMatrix}
  };
  const installed = new WeakSet();
  const signature = 'float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec4 shadowCoord ) {';
  const shadowChunk = THREE.ShaderChunk.shadowmap_pars_fragment;
  const shadowStart = shadowChunk.indexOf(signature);
  const shadowEnd = shadowChunk.indexOf('\n\t\treturn shadow;', shadowStart);
  if (shadowStart < 0 || shadowEnd < 0) throw new Error('Unsupported shadow shader');
  const shadowBody = shadowChunk.slice(shadowStart, shadowEnd);
  const pixelBody = shadowBody.replace('float shadow = 1.0;', `float shadow = 1.0;
    #if NUM_DIR_LIGHT_SHADOWS > 0
    if (pixamePixelShadowEnabled) {
      vec3 snapped = pixameShadowSamplePosition(pixameShadowWorldPosition, pixameShadowWorldNormal);
      shadowCoord += pixameShadowMatrix * vec4(snapped - pixameShadowWorldPosition, 0.0);
      vec4 u = pixameShadowMatrix * vec4(pixameShadowGridOffset(pixameShadowWorldNormal, vec2(1.0, 0.0)), 0.0);
      vec4 v = pixameShadowMatrix * vec4(pixameShadowGridOffset(pixameShadowWorldNormal, vec2(0.0, 1.0)), 0.0);
      shadow = (4.0 * pixameShadowTap(shadowMap, shadowCoord, shadowBias)
        + 2.0 * (pixameShadowTap(shadowMap, shadowCoord + u, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord - u, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord + v, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord - v, shadowBias))
        + pixameShadowTap(shadowMap, shadowCoord + u + v, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord + u - v, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord - u + v, shadowBias)
        + pixameShadowTap(shadowMap, shadowCoord - u - v, shadowBias)) / 16.0;
    } else
    #endif
    {`);
  if (pixelBody === shadowBody) throw new Error('Unsupported shadow shader');
  const pixelChunk = shadowChunk.slice(0, shadowStart) + `
    #if NUM_DIR_LIGHT_SHADOWS > 0
    float pixameShadowTap(sampler2D shadowMap, vec4 coord, float bias) {
      coord.xyz /= coord.w;
      coord.z += bias;
      if (coord.x < 0.0 || coord.x > 1.0 || coord.y < 0.0 || coord.y > 1.0 || coord.z > 1.0) return 1.0;
      return texture2DCompare(shadowMap, coord.xy, coord.z);
    }
    #endif
    ` + pixelBody + '\n    }\n' + shadowChunk.slice(shadowEnd);
  const fragmentCode = `
    #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    uniform bool pixamePixelShadowEnabled;
    uniform float pixameShadowPixelsPerBlock;
    uniform mat4 pixameShadowMatrix;
    varying vec3 pixameShadowWorldPosition;
    varying vec3 pixameShadowWorldNormal;
    vec3 pixameShadowGridOffset(vec3 worldNormal, vec2 offset) {
      vec3 normal = abs(worldNormal);
      offset /= pixameShadowPixelsPerBlock;
      if (normal.x >= normal.y && normal.x >= normal.z) return vec3(0.0, offset.x, offset.y);
      if (normal.y >= normal.z) return vec3(offset.x, 0.0, offset.y);
      return vec3(offset.x, offset.y, 0.0);
    }
    vec3 pixameShadowSamplePosition(vec3 position, vec3 worldNormal) {
      if (!pixamePixelShadowEnabled) return position;
      vec3 normal = abs(worldNormal);
      vec3 snapped = (floor(position * pixameShadowPixelsPerBlock) + 0.5) / pixameShadowPixelsPerBlock;
      if (normal.x >= normal.y && normal.x >= normal.z) snapped.x = position.x;
      else if (normal.y >= normal.z) snapped.y = position.y;
      else snapped.z = position.z;
      return snapped;
    }
    #endif
  `;
  function install(material) {
    if (!material || installed.has(material) || (!material.isMeshStandardMaterial && !material.isMeshLambertMaterial)) return;
    installed.add(material);
    const previous = material.onBeforeCompile;
    const previousCacheKey = material.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        varying vec3 pixameShadowWorldPosition;
        varying vec3 pixameShadowWorldNormal;
        #endif`);
      shader.vertexShader = shader.vertexShader.replace('#include <shadowmap_vertex>', `#include <shadowmap_vertex>
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        pixameShadowWorldPosition = worldPosition.xyz;
        pixameShadowWorldNormal = shadowWorldNormal;
        #endif`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n${fragmentCode}`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <shadowmap_pars_fragment>', pixelChunk);
    };
    material.customProgramCacheKey = () => `${previousCacheKey}|pixame-pixel-shadows`;
    material.needsUpdate = true;
  }
  return {uniforms, install};
});
