(function (root, factory) {
  function waterPose(surfaceY, feetY, eyeY, grounded) {
    if (!Number.isFinite(surfaceY) || !Number.isFinite(feetY) || feetY >= surfaceY) return 'none';
    if (eyeY < surfaceY) return 'swimming';
    return grounded ? 'none' : 'floating';
  }
  factory.waterPose = waterPose;
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else {
    root.createPlayerAvatarFactory = factory;
    root.playerWaterPose = waterPose;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function createPlayerAvatarFactory(THREE, model, texture) {
  const required = ['head', 'headwear', 'body', 'jacket', 'right_arm', 'right_sleeve',
    'left_arm', 'left_sleeve', 'right_leg', 'right_pants', 'left_leg', 'left_pants'];
  if (!model || !Array.isArray(model.models) || !Array.isArray(model.textureSize) ||
      model.textureSize.length !== 2 || !texture.image ||
      texture.image.width !== model.textureSize[0] || texture.image.height !== model.textureSize[1]) {
    throw new Error('Player model and skin dimensions do not match.');
  }
  const parts = new Map(model.models.map(part => [part.part, part]));
  const [textureWidth, textureHeight] = model.textureSize;
  const skinMaterials = new WeakMap();
  function materialsFor(skin) {
    if (!skin?.image || skin.image.width !== textureWidth || skin.image.height !== textureHeight) {
      throw new Error('Player model and skin dimensions do not match.');
    }
    if (!skinMaterials.has(skin)) {
      skin.encoding = THREE.sRGBEncoding;
      skin.magFilter = THREE.NearestFilter;
      skin.minFilter = THREE.NearestFilter;
      skin.generateMipmaps = false;
      skin.needsUpdate = true;
      const normal = new THREE.MeshLambertMaterial({map: skin, transparent: true, alphaTest: 0.5});
      const shadow = normal.clone();
      shadow.colorWrite = false;
      shadow.depthWrite = false;
      skinMaterials.set(skin, {normal, shadow});
    }
    return skinMaterials.get(skin);
  }
  const defaultSkinMaterials = materialsFor(texture);
  const armorMaterials = {};
  for (const [name, color] of Object.entries({iron: 0xc9d1d1, gold: 0xe5b72d, diamond: 0x51d6d2})) {
    const normal = new THREE.MeshLambertMaterial({color});
    const shadow = normal.clone();
    shadow.colorWrite = false;
    shadow.depthWrite = false;
    armorMaterials[name] = {normal, shadow};
  }
  const armorGeometries = new Map();
  function armorBox(width, height, depth) {
    const key = `${width},${height},${depth}`;
    if (!armorGeometries.has(key)) armorGeometries.set(key, new THREE.BoxGeometry(width, height, depth));
    return armorGeometries.get(key);
  }
  const outfitMaterials = {};
  for (const [name, color] of Object.entries({
    shell: 0x607a99, shellLight: 0x9db7c7, dark: 0x26394e, light: 0xc3e6ee, glow: 0x49e7e1,
    wing: 0x67b9d1, wingDark: 0x3c788d, feather: 0xd4f4f4, trim: 0xf3c76b,
    fox: 0xc97445, foxShade: 0xa65538, foxLight: 0xf4deba, foxDark: 0x633f3d, foxPink: 0xe7a49b,
    bark: 0x514839, leaf: 0x568b50, leafLight: 0x9aca70,
    ice: 0x8dbbcf, iceDark: 0x37536e, snow: 0xe0f6ff,
    magic: 0x58447c, magicDark: 0x2d294b, magicLight: 0xa88bd7
  })) {
    const normal = new THREE.MeshLambertMaterial({color});
    const shadow = normal.clone();
    shadow.colorWrite = false;
    shadow.depthWrite = false;
    outfitMaterials[name] = {normal, shadow};
  }
  for (const [name, color] of Object.entries({
    emberParticle: 0xff9a42, robotParticle: 0x65ffff, leafParticle: 0xb9ed78,
    frostParticle: 0xd5faff, cometParticle: 0xe1baff, wingParticle: 0xb0f9ff
  })) {
    const normal = new THREE.MeshBasicMaterial({color});
    const shadow = normal.clone();
    shadow.colorWrite = false;
    shadow.depthWrite = false;
    outfitMaterials[name] = {normal, shadow};
  }
  function outfitBox(parent, material, size, position, rotation = 0) {
    const mesh = new THREE.Mesh(armorBox(...size), outfitMaterials[material].normal);
    mesh.position.set(...position);
    mesh.rotation.z = rotation;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.outfitMaterials = outfitMaterials[material];
    parent.add(mesh);
    return mesh;
  }
  function makeRobotPart(limb, name) {
    const group = new THREE.Group();
    const base = limb.children[0];
    const p = base.position;
    const d = base.geometry.parameters;
    const w = d.width / 16, h = d.height / 16, depth = d.depth / 16;
    outfitBox(group, 'shell', [w * 1.08, h * 1.02, depth * 1.08], [p.x, p.y, p.z]);
    if (name === 'head') {
      outfitBox(group, 'shellLight', [0.48, 0.08, 0.47], [p.x, p.y + 0.26, p.z + 0.015]);
      outfitBox(group, 'shell', [0.15, 0.16, 0.50], [p.x, p.y + 0.30, p.z]);
      outfitBox(group, 'light', [0.08, 0.05, 0.36], [p.x, p.y + 0.39, p.z]);
      outfitBox(group, 'dark', [0.46, 0.22, 0.11], [p.x, p.y + 0.02, p.z - 0.29]);
      outfitBox(group, 'shellLight', [0.34, 0.055, 0.09], [p.x, p.y - 0.17, p.z - 0.29]);
      for (const x of [-0.12, 0.12]) {
        outfitBox(group, 'glow', [0.10, 0.07, 0.035], [p.x + x, p.y + 0.02, p.z - 0.36]);
        outfitBox(group, 'trim', [0.045, 0.12, 0.045], [p.x + x * 1.5, p.y + 0.32, p.z]);
        outfitBox(group, 'glow', [0.07, 0.04, 0.07], [p.x + x * 1.5, p.y + 0.39, p.z]);
        outfitBox(group, 'dark', [0.10, 0.21, 0.23], [p.x + Math.sign(x) * 0.29, p.y - 0.02, p.z + 0.02]);
        outfitBox(group, 'shellLight', [0.035, 0.10, 0.11], [p.x + Math.sign(x) * 0.35, p.y, p.z + 0.02]);
      }
      outfitBox(group, 'light', [0.24, 0.025, 0.03], [p.x, p.y - 0.17, p.z - 0.35]);
    } else if (name === 'body') {
      outfitBox(group, 'dark', [0.38, 0.43, 0.12], [p.x, p.y, p.z - 0.16]);
      outfitBox(group, 'shellLight', [0.32, 0.31, 0.07], [p.x, p.y + 0.03, p.z - 0.24]);
      outfitBox(group, 'dark', [0.20, 0.20, 0.07], [p.x, p.y + 0.05, p.z - 0.29]);
      group.userData.core = outfitBox(group, 'robotParticle', [0.12, 0.12, 0.04], [p.x, p.y + 0.05, p.z - 0.34]);
      outfitBox(group, 'trim', [0.38, 0.05, 0.09], [p.x, p.y - 0.23, p.z - 0.18]);
      outfitBox(group, 'dark', [0.33, 0.39, 0.18], [p.x, p.y + 0.02, p.z + 0.20]);
      for (const side of [-1, 1]) {
        outfitBox(group, 'shellLight', [0.10, 0.32, 0.18], [p.x + side * 0.16, p.y, p.z + 0.27]);
        outfitBox(group, 'glow', [0.07, 0.06, 0.07], [p.x + side * 0.16, p.y - 0.19, p.z + 0.29]);
      }
    } else {
      const arm = name.endsWith('arm');
      outfitBox(group, 'dark', [w * 1.1, 0.10, depth * 1.12], [p.x, p.y - h * 0.29, p.z]);
      outfitBox(group, 'shellLight', [w * 1.18, 0.18, depth * 1.18], [p.x, p.y + h * 0.30, p.z]);
      outfitBox(group, 'light', [w * 0.65, 0.07, 0.06], [p.x, p.y + h * 0.15, p.z - depth * 0.60]);
      outfitBox(group, arm ? 'trim' : 'dark', [w * 0.82, 0.10, depth * 1.30],
        [p.x, p.y - h * 0.44, p.z - (arm ? 0 : 0.025)]);
    }
    limb.add(group);
    return group;
  }
  function makeFoxPart(limb, name) {
    const group = new THREE.Group();
    const base = limb.children[0];
    const p = base.position;
    const d = base.geometry.parameters;
    const w = d.width / 16, h = d.height / 16, depth = d.depth / 16;
    outfitBox(group, 'fox', [w * 1.06, h * 1.02, depth * 1.06], [p.x, p.y, p.z]);
    if (name === 'head') {
      for (const side of [-1, 1]) {
        outfitBox(group, 'foxDark', [0.16, 0.25, 0.19], [side * 0.19, p.y + 0.32, 0.015], -side * 0.12);
        outfitBox(group, 'fox', [0.12, 0.21, 0.17], [side * 0.19, p.y + 0.32, -0.015], -side * 0.12);
        outfitBox(group, 'foxPink', [0.06, 0.13, 0.045], [side * 0.19, p.y + 0.32, -0.115], -side * 0.12);
        outfitBox(group, 'foxLight', [0.13, 0.15, 0.18], [side * 0.25, p.y - 0.11, -0.19]);
        outfitBox(group, 'foxDark', [0.075, 0.09, 0.035], [side * 0.13, p.y + 0.02, -0.285]);
        outfitBox(group, 'light', [0.025, 0.025, 0.02], [side * 0.13 - 0.01, p.y + 0.045, -0.31]);
      }
      outfitBox(group, 'foxLight', [0.34, 0.18, 0.22], [0, p.y - 0.12, -0.31]);
      outfitBox(group, 'foxLight', [0.24, 0.11, 0.17], [0, p.y - 0.12, -0.46]);
      outfitBox(group, 'foxDark', [0.08, 0.05, 0.05], [0, p.y - 0.07, -0.56]);
      outfitBox(group, 'foxShade', [0.16, 0.045, 0.06], [0, p.y + 0.24, -0.25]);
    } else if (name === 'body') {
      outfitBox(group, 'foxLight', [0.32, 0.39, 0.075], [0, p.y - 0.025, p.z - 0.16]);
      outfitBox(group, 'foxDark', [0.48, 0.10, 0.33], [0, p.y + 0.22, p.z]);
      outfitBox(group, 'trim', [0.10, 0.10, 0.08], [0, p.y + 0.22, p.z - 0.20]);
      outfitBox(group, 'foxShade', [0.16, 0.20, 0.10], [0.19, p.y - 0.16, p.z - 0.16]);
      const tail = new THREE.Group();
      tail.position.set(0, p.y - 0.14, p.z + 0.19);
      tail.rotation.z = -0.45;
      outfitBox(tail, 'foxShade', [0.18, 0.20, 0.20], [0, 0.04, 0.03]);
      outfitBox(tail, 'fox', [0.28, 0.32, 0.30], [0, 0.21, 0.16]);
      outfitBox(tail, 'fox', [0.38, 0.29, 0.34], [0, 0.43, 0.21]);
      outfitBox(tail, 'foxLight', [0.35, 0.17, 0.35], [0, 0.65, 0.21]);
      group.add(tail);
      group.userData.tail = tail;
    } else {
      outfitBox(group, 'foxShade', [w * 1.13, 0.16, depth * 1.14], [p.x, p.y + h * 0.30, p.z]);
      outfitBox(group, 'foxDark', [w * 1.12, 0.18, depth * 1.20], [p.x, p.y - h * 0.38, p.z - 0.01]);
      outfitBox(group, 'foxLight', [w * 0.55, 0.05, 0.07], [p.x, p.y + h * 0.15, p.z - depth * 0.59]);
    }
    limb.add(group);
    return group;
  }
  const themedModels = {
    guardian: {base: 'bark', accent: 'leaf', light: 'leafLight'},
    frost: {base: 'iceDark', accent: 'ice', light: 'snow'},
    comet: {base: 'magicDark', accent: 'magic', light: 'magicLight'}
  };
  function makeThemedPart(limb, name, model) {
    const group = new THREE.Group();
    const {base: baseColor, accent, light} = themedModels[model];
    const part = limb.children[0];
    const p = part.position;
    const d = part.geometry.parameters;
    const w = d.width / 16, h = d.height / 16, depth = d.depth / 16;
    outfitBox(group, baseColor, [w * 1.06, h * 1.02, depth * 1.06], [p.x, p.y, p.z]);
    if (name === 'head') {
      outfitBox(group, accent, [0.52, 0.16, 0.52], [p.x, p.y + 0.18, p.z]);
      if (model !== 'frost') outfitBox(group, light, [0.36, 0.07, 0.05], [p.x, p.y + 0.02, p.z - 0.28]);
      for (const side of [-1, 1]) {
        if (model !== 'frost') outfitBox(group, light, [0.07, 0.08, 0.04], [p.x + side * 0.12, p.y - 0.03, p.z - 0.28]);
        if (model === 'guardian') {
          outfitBox(group, accent, [0.12, 0.25, 0.12], [side * 0.22, p.y + 0.31, p.z], -side * 0.35);
          outfitBox(group, light, [0.15, 0.10, 0.13], [side * 0.29, p.y + 0.40, p.z], -side * 0.3);
          outfitBox(group, accent, [0.18, 0.11, 0.16], [side * 0.32, p.y + 0.28, p.z + 0.10], -side * 0.4);
        } else if (model === 'frost') {
          outfitBox(group, light, [0.09, 0.22, 0.13], [side * 0.19, p.y + 0.31, p.z], side * 0.18);
          outfitBox(group, accent, [0.09, 0.30, 0.10], [side * 0.27, p.y - 0.03, p.z], side * 0.08);
        }
      }
      if (model === 'comet') {
        const hat = new THREE.Group();
        group.add(hat);
        group.userData.hat = hat;
        outfitBox(hat, accent, [0.94, 0.09, 0.84], [p.x, p.y + 0.29, p.z]);
        outfitBox(hat, baseColor, [0.58, 0.10, 0.54], [p.x, p.y + 0.37, p.z]);
        outfitBox(hat, accent, [0.53, 0.23, 0.49], [p.x + 0.02, p.y + 0.50, p.z], -0.10);
        outfitBox(hat, accent, [0.39, 0.25, 0.39], [p.x + 0.11, p.y + 0.72, p.z], -0.22);
        outfitBox(hat, accent, [0.30, 0.22, 0.30], [p.x + 0.23, p.y + 0.91, p.z], -0.42);
        outfitBox(hat, accent, [0.22, 0.18, 0.23], [p.x + 0.37, p.y + 1.03, p.z], -0.75);
        outfitBox(hat, light, [0.12, 0.10, 0.06], [p.x, p.y + 0.39, p.z - 0.29]);
        outfitBox(hat, 'trim', [0.09, 0.09, 0.09], [p.x + 0.48, p.y + 1.06, p.z]);
      } else if (model === 'frost') {
        outfitBox(group, accent, [0.58, 0.32, 0.58], [p.x, p.y + 0.09, p.z]);
        outfitBox(group, accent, [0.52, 0.29, 0.14], [p.x, p.y - 0.12, p.z + 0.28]);
        for (const side of [-1, 1]) {
          outfitBox(group, accent, [0.14, 0.40, 0.25], [p.x + side * 0.23, p.y - 0.03, p.z + 0.08]);
          outfitBox(group, baseColor, [0.12, 0.30, 0.10], [p.x + side * 0.28, p.y - 0.15, p.z - 0.08]);
        }
        outfitBox(group, accent, [0.58, 0.12, 0.59], [p.x, p.y + 0.27, p.z]);
        outfitBox(group, accent, [0.52, 0.15, 0.12], [p.x, p.y + 0.14, p.z - 0.29]);
        outfitBox(group, baseColor, [0.43, 0.10, 0.08], [p.x, p.y + 0.015, p.z - 0.32]);
        outfitBox(group, light, [0.30, 0.025, 0.03], [p.x, p.y + 0.015, p.z - 0.37]);
        outfitBox(group, accent, [0.46, 0.16, 0.12], [p.x, p.y - 0.12, p.z - 0.29]);
        outfitBox(group, light, [0.06, 0.33, 0.06], [p.x, p.y - 0.01, p.z - 0.37]);
        outfitBox(group, light, [0.10, 0.29, 0.10], [p.x, p.y + 0.39, p.z]);
      } else {
        outfitBox(group, accent, [0.12, 0.16, 0.10], [p.x, p.y - 0.14, p.z - 0.27]);
      }
    } else if (name === 'body') {
      outfitBox(group, accent, [0.43, 0.42, 0.11], [p.x, p.y, p.z - 0.16]);
      outfitBox(group, light, [0.11, 0.15, 0.05], [p.x, p.y + 0.06, p.z - 0.24]);
      outfitBox(group, accent, [0.50, 0.10, 0.32], [p.x, p.y - 0.22, p.z]);
      if (model === 'guardian') {
        outfitBox(group, accent, [0.48, 0.20, 0.27], [p.x, p.y + 0.23, p.z], 0.08);
        outfitBox(group, light, [0.15, 0.11, 0.12], [p.x + 0.24, p.y + 0.28, p.z]);
        outfitBox(group, accent, [0.27, 0.31, 0.18], [p.x, p.y + 0.03, p.z + 0.22]);
        for (const side of [-1, 1]) {
          outfitBox(group, light, [0.16, 0.09, 0.12], [p.x + side * 0.18, p.y + 0.16, p.z + 0.27], side * 0.5);
        }
      } else {
        outfitBox(group, accent, [0.42, 0.48, 0.07], [p.x, p.y - 0.02, p.z + 0.19]);
        outfitBox(group, light, [0.30, 0.06, 0.08], [p.x, p.y - 0.22, p.z + 0.23]);
        for (const side of [-1, 1]) {
          outfitBox(group, light, [0.15, 0.16, 0.23], [p.x + side * 0.25, p.y + 0.23, p.z], -side * 0.25);
        }
      }
    } else {
      outfitBox(group, accent, [w * 1.18, 0.18, depth * 1.18], [p.x, p.y + h * 0.30, p.z]);
      outfitBox(group, light, [w * 1.08, 0.10, depth * 1.14], [p.x, p.y - h * 0.38, p.z]);
      outfitBox(group, light, [w * 0.55, 0.06, 0.05], [p.x, p.y + h * 0.06, p.z - depth * 0.58]);
    }
    limb.add(group);
    return group;
  }
  const modelBuilders = {
    robot: makeRobotPart, fox: makeFoxPart,
    guardian: (limb, name) => makeThemedPart(limb, name, 'guardian'),
    frost: (limb, name) => makeThemedPart(limb, name, 'frost'),
    comet: (limb, name) => makeThemedPart(limb, name, 'comet')
  };
  const effectMaterials = {robot: 'robotParticle', fox: 'emberParticle', guardian: 'leafParticle',
    frost: 'frostParticle', comet: 'cometParticle'};
  function makeEffects(avatar, material) {
    const group = new THREE.Group();
    for (let i = 0; i < 8; i++) {
      const size = i % 3 === 0 ? 0.075 : 0.045;
      const particle = new THREE.Mesh(armorBox(size, size, size), outfitMaterials[material].normal);
      particle.userData.outfitMaterials = outfitMaterials[material];
      group.add(particle);
    }
    avatar.pose.add(group);
    return group;
  }
  function makeWings(body) {
    const group = new THREE.Group();
    group.userData.sides = [];
    const p = body.children[0].position;
    outfitBox(group, 'dark', [0.22, 0.34, 0.20], [p.x, p.y + 0.03, p.z + 0.22]);
    for (const side of [-1, 1]) {
      const wing = new THREE.Group();
      group.add(wing);
      group.userData.sides.push(wing);
      outfitBox(wing, 'wingDark', [0.70, 0.17, 0.16], [side * 0.43, p.y + 0.21, p.z + 0.24], side * 0.24);
      outfitBox(wing, 'wing', [0.64, 0.13, 0.17], [side * 0.43, p.y + 0.24, p.z + 0.26], side * 0.24);
      for (let feather = 0; feather < 4; feather++) {
        const x = 0.29 + feather * 0.14;
        const height = 0.48 - feather * 0.06;
        outfitBox(wing, 'wing', [0.18, height + 0.05, 0.13],
          [side * x, p.y + 0.03, p.z + 0.25], -side * (0.12 + feather * 0.05));
        outfitBox(wing, 'feather', [0.13, height - 0.06, 0.08],
          [side * x, p.y - 0.01, p.z + 0.32], -side * (0.12 + feather * 0.05));
      }
      outfitBox(wing, 'trim', [0.13, 0.13, 0.19], [side * 0.16, p.y + 0.15, p.z + 0.25]);
    }
    body.add(group);
    return group;
  }
  function makeBunnyEars(head) {
    const group = new THREE.Group();
    const p = head.children[0].position;
    for (const side of [-1, 1]) {
      outfitBox(group, 'foxLight', [0.14, 0.38, 0.10], [side * 0.15, p.y + 0.42, p.z], side * -0.10);
      outfitBox(group, 'foxPink', [0.075, 0.25, 0.025], [side * 0.15, p.y + 0.42, p.z - 0.06], side * -0.10);
    }
    head.add(group);
    return group;
  }
  function setOutfit(avatar, outfit) {
    const model = outfit.model;
    for (const [name, limb] of Object.entries(avatar.limbs)) {
      if (modelBuilders[model] && !limb.userData[model]) limb.userData[model] = modelBuilders[model](limb, name);
      for (const key of Object.keys(modelBuilders)) {
        if (limb.userData[key]) limb.userData[key].visible = model === key;
      }
      limb.children[0].visible = model === 'none';
      limb.children[1].visible = model === 'none';
    }
    const body = avatar.limbs.body;
    if (outfit.accessory === 'wings' && !body.userData.wings) body.userData.wings = makeWings(body);
    if (body.userData.wings) body.userData.wings.visible = outfit.accessory === 'wings';
    const head = avatar.limbs.head;
    if (outfit.accessory === 'bunny' && !head.userData.bunny) head.userData.bunny = makeBunnyEars(head);
    if (head.userData.bunny) {
      head.userData.bunny.visible = outfit.accessory === 'bunny';
      head.userData.bunny.position.set(model === 'comet' ? 0.23 : 0,
        model === 'comet' ? 0.68 : model === 'frost' ? 0.22 : 0, 0);
    }
    const effect = effectMaterials[model];
    if (effect && !avatar.effects[model]) avatar.effects[model] = makeEffects(avatar, effect);
    if (outfit.accessory === 'wings' && !avatar.effects.wings) avatar.effects.wings = makeEffects(avatar, 'wingParticle');
    for (const [key, group] of Object.entries(avatar.effects)) {
      group.visible = !avatar.shadowOnly && (key === model || (key === 'wings' && outfit.accessory === 'wings'));
    }
    avatar.outfit = {model, accessory: outfit.accessory};
    avatar.root.traverse(object => {
      const materials = object.userData.outfitMaterials;
      if (materials) object.material = avatar.shadowOnly ? materials.shadow : materials.normal;
    });
  }
  function setFirstPersonOutfit(arm, outfit) {
    const model = outfit.model;
    if (modelBuilders[model] && !arm.userData[model]) arm.userData[model] = modelBuilders[model](arm, 'arm');
    for (const key of Object.keys(modelBuilders)) {
      if (arm.userData[key]) arm.userData[key].visible = model === key;
    }
    arm.children[0].visible = model === 'none';
    arm.children[1].visible = model === 'none';
  }
  const geometries = new Map();
  for (const name of required) {
    const part = parts.get(name);
    const box = part && Array.isArray(part.boxes) && part.boxes[0];
    if (!box || !Array.isArray(box.coordinates) || box.coordinates.length !== 6 ||
        !Array.isArray(box.textureOffset) || box.textureOffset.length !== 2 ||
        !box.coordinates.every(Number.isFinite) || !box.textureOffset.every(Number.isFinite)) {
      throw new Error(`Invalid player model part: ${name}`);
    }
    const [x, y, z, width, height, depth] = box.coordinates;
    if (width <= 0 || height <= 0 || depth <= 0 || (box.sizeAdd !== undefined && !Number.isFinite(box.sizeAdd))) {
      throw new Error(`Invalid player model dimensions: ${name}`);
    }
    const inflate = box.sizeAdd || 0;
    const geometry = new THREE.BoxGeometry(width + 2 * inflate, height + 2 * inflate, depth + 2 * inflate);
    const [u, v] = box.textureOffset;
    const faces = [
      [u + depth + width, v + depth, depth, height],
      [u, v + depth, depth, height],
      [u + depth, v, width, depth],
      [u + depth + width, v, width, depth],
      [u + depth + width + depth, v + depth, width, height],
      [u + depth, v + depth, width, height]
    ];
    const uv = geometry.attributes.uv;
    faces.forEach(([left, top, faceWidth, faceHeight], face) => {
      const u0 = left / textureWidth;
      const u1 = (left + faceWidth) / textureWidth;
      const v0 = 1 - top / textureHeight;
      const v1 = 1 - (top + faceHeight) / textureHeight;
      uv.setXY(face * 4, u0, v0);
      uv.setXY(face * 4 + 1, u1, v0);
      uv.setXY(face * 4 + 2, u0, v1);
      uv.setXY(face * 4 + 3, u1, v1);
    });
    geometries.set(name, { geometry, center: [x + width / 2, y + height / 2, z + depth / 2], top: y + height });
  }

  function createLimb(base, overlay, parent) {
    const data = geometries.get(base);
    const pivot = new THREE.Group();
    const pivotY = base.endsWith('_arm') ? data.top - 2
      : base.endsWith('_leg') ? data.top : base === 'head' ? data.center[1] - 4 : data.center[1];
    pivot.position.set(data.center[0] / 16, (pivotY - 16) / 16, data.center[2] / 16);
    if (parent) parent.add(pivot);
    for (const name of [base, overlay]) {
      const part = geometries.get(name);
      const mesh = new THREE.Mesh(part.geometry, defaultSkinMaterials.normal);
      mesh.position.set(
        (part.center[0] - data.center[0]) / 16,
        (part.center[1] - pivotY) / 16,
        (part.center[2] - data.center[2]) / 16
      );
      mesh.scale.setScalar(1 / 16);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      pivot.add(mesh);
    }
    return pivot;
  }

  function createFirstPersonArm(hand = 'right') {
    const arm = createLimb(hand === 'left' ? 'left_arm' : 'right_arm',
      hand === 'left' ? 'left_sleeve' : 'right_sleeve');
    arm.position.set(0, 0, 0);
    return arm;
  }

  function setFirstPersonEquipment(arm, items) {
    const type = items?.[1]?.type;
    const match = typeof type === 'string' ? /^(iron|gold|diamond)_chestplate$/.exec(type) : null;
    let mesh = arm.userData.armorMesh;
    if (!match) {
      if (mesh?.parent) mesh.parent.remove(mesh);
      return;
    }
    if (!mesh) {
      const base = arm.children[0];
      const dimensions = base.geometry.parameters;
      mesh = new THREE.Mesh(armorBox(dimensions.width / 16 + 0.06, dimensions.height / 16 + 0.06,
        dimensions.depth / 16 + 0.06), armorMaterials[match[1]].normal);
      mesh.position.copy(base.position);
      arm.userData.armorMesh = mesh;
    }
    mesh.material = armorMaterials[match[1]].normal;
    if (!mesh.parent) arm.add(mesh);
  }

  function create() {
    const root = new THREE.Group();
    const pose = new THREE.Group();
    pose.position.y = 1;
    root.add(pose);
    const limbs = {};
    for (const [base, overlay] of [
      ['head', 'headwear'], ['body', 'jacket'], ['right_arm', 'right_sleeve'],
      ['left_arm', 'left_sleeve'], ['right_leg', 'right_pants'], ['left_leg', 'left_pants']
    ]) {
      limbs[base] = createLimb(base, overlay, pose);
    }
    const armor = [[], [], [], []];
    function addArmor(slot, limb, width, height, depth, x, y, z) {
      const mesh = new THREE.Mesh(armorBox(width, height, depth), armorMaterials.iron.normal);
      mesh.position.set(x, y, z);
      mesh.visible = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.armor = true;
      mesh.userData.armorParent = limbs[limb];
      armor[slot].push(mesh);
    }
    const headY = limbs.head.children[0].position.y;
    addArmor(0, 'head', 0.55, 0.12, 0.55, 0, headY + 0.22, 0);
    addArmor(0, 'head', 0.06, 0.48, 0.55, -0.245, headY, 0);
    addArmor(0, 'head', 0.06, 0.48, 0.55, 0.245, headY, 0);
    addArmor(0, 'head', 0.44, 0.48, 0.06, 0, headY, 0.245);
    for (const limb of ['body', 'right_arm', 'left_arm']) {
      const base = limbs[limb].children[0];
      const dimensions = base.geometry.parameters;
      addArmor(1, limb, dimensions.width / 16 + 0.06, dimensions.height / 16 + 0.06,
        dimensions.depth / 16 + 0.06, base.position.x, base.position.y, base.position.z);
    }
    for (const limb of ['right_leg', 'left_leg']) {
      addArmor(2, limb, 0.31, 0.50, 0.31, 0, -0.25, 0);
      addArmor(3, limb, 0.32, 0.27, 0.34, 0, -0.62, 0);
    }
    const armRestX = [limbs.right_arm.position.x, limbs.left_arm.position.x];
    return {
      root, pose, limbs, armor, skinMaterials: defaultSkinMaterials, armRestX, armTargetX: armRestX.slice(),
      phase: 0, miningPhase: 0, tailPhase: 0, effectPhase: 0, effects: {}, moveStrength: 0
    };
  }

  function setEquipment(avatar, items) {
    const names = ['helmet', 'chestplate', 'leggings', 'boots'];
    avatar.armor.forEach((meshes, index) => {
      const match = typeof items?.[index]?.type === 'string'
        ? /^(iron|gold|diamond)_(helmet|chestplate|leggings|boots)$/.exec(items[index].type) : null;
      const materialSet = match && match[2] === names[index] ? armorMaterials[match[1]] : null;
      meshes.forEach(mesh => {
        mesh.visible = !!materialSet;
        if (materialSet) {
          if (!mesh.parent) mesh.userData.armorParent.add(mesh);
          mesh.userData.armorMaterials = materialSet;
          mesh.material = avatar.shadowOnly ? materialSet.shadow : materialSet.normal;
        } else if (mesh.parent) mesh.parent.remove(mesh);
      });
    });
  }

  function update(avatar, state, dt) {
    const delta = Number.isFinite(dt) ? Math.max(0, Math.min(dt, 0.1)) : 0;
    const blend = 1 - Math.exp(-14 * delta);
    const swimming = !!state.swimming;
    const crouching = !!state.crouching && !swimming && !state.floating && !state.flying && state.grounded !== false;
    const walking = !!state.moving && (state.grounded !== false || swimming || state.floating);
    avatar.moveStrength += ((walking ? 1 : 0) - avatar.moveStrength) * blend;
    const speed = Number.isFinite(state.horizontalSpeed) ? Math.max(0, Math.min(12, state.horizontalSpeed)) : null;
    const rate = speed === null ? (state.sprinting && !crouching ? 12 : 8) : speed * Math.PI * 2 / 2.6;
    if (walking) avatar.phase += delta * rate;
    const fox = avatar.limbs.body.userData.fox;
    if (fox?.visible) {
      avatar.tailPhase += delta * 2;
      fox.userData.tail.rotation.z = -0.45 + Math.sin(avatar.tailPhase) * 0.12;
    }
    avatar.effectPhase += delta;
    for (const [key, group] of Object.entries(avatar.effects)) {
      if (!group.visible) continue;
      group.children.forEach((particle, i) => {
        const phase = avatar.effectPhase * (key === 'robot' ? 1.4 : 0.8) + i * Math.PI * 2 / group.children.length;
        const radius = key === 'wings' ? 0.75 : 0.45;
        particle.position.set(Math.cos(phase) * radius, -0.5 + ((avatar.effectPhase * 0.3 + i / group.children.length) % 1) * 1.6,
          Math.sin(phase) * (key === 'wings' ? 0.28 : 0.35));
        particle.rotation.z = phase;
      });
    }
    const robot = avatar.limbs.body.userData.robot;
    if (robot?.visible) robot.userData.core.scale.setScalar(0.85 + 0.15 * Math.sin(avatar.effectPhase * 3));
    const wings = avatar.limbs.body.userData.wings;
    if (wings?.visible) wings.userData.sides.forEach((wing, i) => {
      wing.rotation.y = (i === 0 ? -1 : 1) * (0.12 + 0.12 * Math.sin(avatar.effectPhase * 2));
    });
    const direction = Number.isFinite(state.forwardMove) && state.forwardMove < -0.01 ? -1 : 1;
    const swing = Math.sin(avatar.phase) * avatar.moveStrength * direction * (crouching ? 0.35 : 0.65);
    const mining = !!state.mining;
    if (mining) avatar.miningPhase += delta * Math.PI * 2 / 0.32;
    else avatar.miningPhase = 0;
    const miningSwing = mining ? -0.75 - 0.55 * Math.sin(avatar.miningPhase) : 0;
    const leftHand = state.hand === 'left';

    const pitch = swimming ? -Math.PI / 2 : crouching ? -0.25 : 0;
    avatar.pose.rotation.x += (pitch - avatar.pose.rotation.x) * blend;
    avatar.pose.position.y += ((crouching ? 0.84 : 1) - avatar.pose.position.y) * blend;
    const arms = [avatar.limbs.right_arm, avatar.limbs.left_arm];
    const legs = [avatar.limbs.right_leg, avatar.limbs.left_leg];
    const armTargets = [mining && !leftHand ? miningSwing : -swing, mining && leftHand ? miningSwing : swing];
    const legTargets = [swing, -swing];
    for (let i = 0; i < 2; i++) {
      arms[i].rotation.x += (armTargets[i] - arms[i].rotation.x) * blend;
      legs[i].rotation.x += (legTargets[i] - legs[i].rotation.x) * blend;
    }

    let aimYaw = Number.isFinite(state.aimYaw) ? state.aimYaw : 0;
    let aimPitch = Number.isFinite(state.aimPitch) ? state.aimPitch : 0;
    const aim = state.aimDirection;
    if (aim && Number.isFinite(aim.x) && Number.isFinite(aim.y) && Number.isFinite(aim.z) &&
        Math.hypot(aim.x, aim.y, aim.z) > 0.0001) {
      const parentRotation = avatar.root.quaternion.clone().multiply(avatar.pose.quaternion).invert();
      const direction = new THREE.Vector3(aim.x, aim.y, aim.z).normalize().applyQuaternion(parentRotation);
      aimYaw = Math.atan2(-direction.x, -direction.z);
      aimPitch = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
    }
    const head = avatar.limbs.head;
    head.rotation.order = 'YXZ';
    head.rotation.x += (aimPitch - head.rotation.x) * blend;
    head.rotation.y += (aimYaw - head.rotation.y) * blend;
  }

  function setFacingYaw(avatar, yaw) {
    avatar.root.rotation.set(0, Number.isFinite(yaw) ? yaw : 0, 0);
  }

  function constrainArms(avatar, isSolidBlockAt, dt) {
    const arms = [avatar.limbs.right_arm, avatar.limbs.left_arm];
    const bounds = new THREE.Box3();
    const meshBounds = new THREE.Box3();
    const solids = new Map();
    const intersectsSolid = arm => {
      avatar.root.updateWorldMatrix(true, true);
      bounds.makeEmpty();
      arm.traverseVisible(object => {
        if (!object.isMesh) return;
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox();
        meshBounds.copy(object.geometry.boundingBox).applyMatrix4(object.matrixWorld);
        bounds.union(meshBounds);
      });
      for (let x = Math.floor(bounds.min.x); x < Math.ceil(bounds.max.x); x++) {
        for (let y = Math.floor(bounds.min.y); y < Math.ceil(bounds.max.y); y++) {
          for (let z = Math.floor(bounds.min.z); z < Math.ceil(bounds.max.z); z++) {
            const key = `${x},${y},${z}`;
            if (!solids.has(key)) solids.set(key, isSolidBlockAt(x, y, z));
            if (solids.get(key)) return true;
          }
        }
      }
      return false;
    };
    const blend = 1 - Math.exp(-14 * Math.max(0, Math.min(Number.isFinite(dt) ? dt : 0, 0.1)));
    arms.forEach((arm, index) => {
      arm.position.x += (avatar.armTargetX[index] - arm.position.x) * blend;
    });
    if (arms.some(intersectsSolid)) {
      // Find a clear relaxed pose first, then restore as much animation as fits.
      const rotations = arms.map(arm => arm.rotation.clone());
      for (const arm of arms) arm.rotation.set(0, 0, 0);
      if (arms.some(intersectsSolid)) {
        const positions = arms.map(arm => arm.position.x);
        const innerPositions = arms.map((arm, index) => {
          const rest = avatar.armTargetX[index];
          return rest - Math.sign(rest) * Math.min(0.06, Math.abs(rest));
        });
        arms.forEach((arm, index) => {
          if (intersectsSolid(arm)) arm.position.x = innerPositions[index];
        });
        if (arms.some(intersectsSolid)) {
          const pitch = avatar.pose.rotation.x, roll = avatar.pose.rotation.z;
          avatar.pose.rotation.x = 0;
          avatar.pose.rotation.z = 0;
          if (!arms.some(intersectsSolid)) {
            let low = 0, high = 1;
            for (let i = 0; i < 8; i++) {
              const middle = (low + high) / 2;
              avatar.pose.rotation.x = pitch * middle;
              avatar.pose.rotation.z = roll * middle;
              if (arms.some(intersectsSolid)) high = middle;
              else low = middle;
            }
            avatar.pose.rotation.x = pitch * low;
            avatar.pose.rotation.z = roll * low;
          }
        }
        arms.forEach((arm, index) => {
          if (arm.position.x !== innerPositions[index] || intersectsSolid(arm)) return;
          let low = 0, high = 1;
          for (let i = 0; i < 8; i++) {
            const middle = (low + high) / 2;
            arm.position.x = innerPositions[index] + (positions[index] - innerPositions[index]) * middle;
            if (intersectsSolid(arm)) high = middle;
            else low = middle;
          }
          arm.position.x = innerPositions[index] + (positions[index] - innerPositions[index]) * low;
        });
      }

      arms.forEach((arm, index) => {
        if (intersectsSolid(arm)) return;
        let low = 0, high = 1;
        const target = rotations[index];
        for (let i = 0; i < 8; i++) {
          const middle = (low + high) / 2;
          arm.rotation.set(target.x * middle, target.y * middle, target.z * middle);
          if (intersectsSolid(arm)) high = middle;
          else low = middle;
        }
        arm.rotation.set(target.x * low, target.y * low, target.z * low);
      });
    }

  }

  function setShadowOnly(avatar, shadowOnly) {
    if (avatar.shadowOnly === shadowOnly) return;
    avatar.root.traverse(object => {
      if (object.isMesh) {
        const armorMaterial = object.userData.armorMaterials;
        object.material = object.userData.outfitMaterials
          ? (shadowOnly ? object.userData.outfitMaterials.shadow : object.userData.outfitMaterials.normal)
          : object.userData.armor
          ? armorMaterial ? (shadowOnly ? armorMaterial.shadow : armorMaterial.normal) : object.material
          : shadowOnly ? avatar.skinMaterials.shadow : avatar.skinMaterials.normal;
      }
    });
    avatar.shadowOnly = shadowOnly;
    for (const [key, group] of Object.entries(avatar.effects)) {
      group.visible = !shadowOnly && (key === avatar.outfit?.model ||
        (key === 'wings' && avatar.outfit?.accessory === 'wings'));
    }
  }

  function setSkin(avatar, skin) {
    avatar.skinMaterials = materialsFor(skin);
    for (const limb of Object.values(avatar.limbs)) {
      for (const mesh of limb.children) {
        if (mesh.isMesh && !mesh.userData.armor) mesh.material = avatar.shadowOnly ? avatar.skinMaterials.shadow : avatar.skinMaterials.normal;
      }
    }
  }

  function setFirstPersonSkin(arm, skin) {
    const material = materialsFor(skin).normal;
    for (const mesh of arm.children) {
      if (mesh.isMesh && mesh !== arm.userData.armorMesh) mesh.material = material;
    }
  }

  return { create, createFirstPersonArm, setEquipment, setFirstPersonEquipment, setSkin, setFirstPersonSkin, setOutfit, setFirstPersonOutfit, setFacingYaw, setShadowOnly, constrainArms, update, waterPose: createPlayerAvatarFactory.waterPose };
});
