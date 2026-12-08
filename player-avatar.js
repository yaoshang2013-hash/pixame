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
      phase: 0, miningPhase: 0, moveStrength: 0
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
    const solids = new Map();
    const intersectsSolid = arm => {
      avatar.root.updateWorldMatrix(true, true);
      bounds.setFromObject(arm);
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
        object.material = object.userData.armor
          ? armorMaterial ? (shadowOnly ? armorMaterial.shadow : armorMaterial.normal) : object.material
          : shadowOnly ? avatar.skinMaterials.shadow : avatar.skinMaterials.normal;
      }
    });
    avatar.shadowOnly = shadowOnly;
  }

  function setSkin(avatar, skin) {
    avatar.skinMaterials = materialsFor(skin);
    for (const limb of Object.values(avatar.limbs)) {
      for (const mesh of limb.children) {
        if (!mesh.userData.armor) mesh.material = avatar.shadowOnly ? avatar.skinMaterials.shadow : avatar.skinMaterials.normal;
      }
    }
  }

  function setFirstPersonSkin(arm, skin) {
    const material = materialsFor(skin).normal;
    for (const mesh of arm.children) {
      if (mesh !== arm.userData.armorMesh) mesh.material = material;
    }
  }

  return { create, createFirstPersonArm, setEquipment, setFirstPersonEquipment, setSkin, setFirstPersonSkin, setFacingYaw, setShadowOnly, constrainArms, update, waterPose: createPlayerAvatarFactory.waterPose };
});
