const test = require('node:test');
const assert = require('node:assert/strict');
const THREE = require('three');
const createFactory = require('../player-avatar.js');
const model = require('../player.json');

function factory() {
  return createFactory(THREE, model, { image: { width: 64, height: 64 } });
}

test('player skin is applied to separate animated body parts', () => {
  const avatars = factory();
  const first = avatars.create();
  const second = avatars.create();
  first.root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(first.root);
  assert.ok(bounds.max.y > 2 && bounds.max.y < 2.1);
  assert.ok(bounds.min.y > -0.1 && bounds.min.y <= 0);
  assert.equal(first.limbs.right_arm.children.length, 2);
  assert.equal(first.limbs.right_arm.children[0].material.map.image.width, 64);
  const headUv = first.limbs.head.children[0].geometry.attributes.uv;
  assert.equal(headUv.getX(20), 8 / 64);
  assert.equal(headUv.getY(20), 1 - 8 / 64);
  assert.equal(headUv.getX(23), 16 / 64);
  assert.equal(headUv.getY(23), 1 - 16 / 64);
  avatars.update(first, { moving: true, sprinting: true }, 0.1);
  assert.notEqual(first.limbs.right_arm.rotation.x, 0);
  assert.equal(second.limbs.right_arm.rotation.x, 0);
});

test('first-person arm reuses the player skin and sleeve overlay', () => {
  const avatars = factory();
  const arm = avatars.createFirstPersonArm();
  assert.equal(arm.children.length, 2);
  assert.ok(Math.abs(arm.position.length()) < 1e-8);
  for (const mesh of arm.children) {
    assert.equal(mesh.material.map.image.width, 64);
  }
  avatars.setFirstPersonEquipment(arm, [null, {type: 'gold_chestplate', count: 1}, null, null]);
  assert.equal(arm.children.length, 3);
  assert.equal(arm.children[2].material.color.getHex(), 0xe5b72d);
  avatars.setFirstPersonEquipment(arm, [null, null, null, null]);
  assert.equal(arm.children.length, 2);
});

test('skin changes are per avatar and preserve armor and first-person shadows', () => {
  const avatars = factory();
  const first = avatars.create();
  const second = avatars.create();
  const arm = avatars.createFirstPersonArm();
  const texture = {image: {width: 64, height: 64}};
  avatars.setEquipment(first, [null, {type: 'iron_chestplate', count: 1}, null, null]);
  avatars.setFirstPersonEquipment(arm, [null, {type: 'iron_chestplate', count: 1}, null, null]);
  const armor = first.armor[1][0].material;
  const armArmor = arm.userData.armorMesh.material;
  avatars.setShadowOnly(first, true);
  avatars.setSkin(first, texture);
  avatars.setFirstPersonSkin(arm, texture);
  assert.equal(first.limbs.head.children[0].material.map, texture);
  assert.equal(first.limbs.head.children[0].material.colorWrite, false);
  assert.notEqual(second.limbs.head.children[0].material.map, texture);
  assert.equal(arm.children[0].material.map, texture);
  assert.equal(arm.userData.armorMesh.material, armArmor);
  avatars.setShadowOnly(first, false);
  assert.equal(first.limbs.head.children[0].material.map, texture);
  assert.equal(first.armor[1][0].material, armor);
  assert.throws(() => avatars.setSkin(first, {image: {width: 32, height: 32}}), /dimensions/);
});

test('first-person avatar writes neither color nor depth but still casts shadows', () => {
  const avatars = factory();
  const avatar = avatars.create();
  const mesh = avatar.limbs.head.children[0];
  const original = mesh.material;
  avatars.setShadowOnly(avatar, true);
  assert.equal(mesh.visible, true);
  assert.equal(mesh.castShadow, true);
  assert.equal(mesh.material.colorWrite, false);
  assert.equal(mesh.material.depthWrite, false);
  assert.equal(mesh.material.map, original.map);
  avatars.setShadowOnly(avatar, false);
  assert.equal(mesh.material, original);
});

test('equipped armor follows limbs, changes material and preserves first-person shadows', () => {
  const avatars = factory();
  const avatar = avatars.create();
  const equipment = [{type: 'diamond_helmet', count: 1}, {type: 'iron_chestplate', count: 1}, null, null];
  avatars.setEquipment(avatar, equipment);
  assert.ok(avatar.armor[0].every(mesh => mesh.visible && mesh.parent === avatar.limbs.head));
  assert.ok(avatar.armor[1].every(mesh => mesh.visible && mesh.parent));
  assert.ok(avatar.armor[2].every(mesh => !mesh.parent));
  const helmet = avatar.armor[0][0];
  const original = helmet.material;
  avatars.setShadowOnly(avatar, true);
  assert.equal(helmet.material.colorWrite, false);
  avatars.setShadowOnly(avatar, false);
  assert.equal(helmet.material, original);
  avatars.setEquipment(avatar, [null, null, null, null]);
  assert.ok(avatar.armor[0].every(mesh => !mesh.parent));
});

test('player model faces the same direction as the camera yaw', () => {
  const avatars = factory();
  const avatar = avatars.create();
  const yaw = 0.25;
  avatars.setFacingYaw(avatar, yaw);
  const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(avatar.root.quaternion);
  const expected = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
  assert.ok(facing.distanceTo(expected) < 1e-8);
  avatars.update(avatar, { moving: true, forwardMove: 1 }, 0.05);
  assert.ok(Math.abs(avatar.pose.rotation.y) < 0.1);
  assert.ok(Math.abs(avatar.root.rotation.y - yaw) < 1e-8);
});

test('player head rotates toward the crosshair target in world space', () => {
  const avatars = factory();
  const avatar = avatars.create();
  const targetDirection = new THREE.Vector3(-0.2, 0.3, -1).normalize();
  avatars.setFacingYaw(avatar, 0.4);
  for (let frame = 0; frame < 40; frame++) {
    avatars.update(avatar, {aimDirection: targetDirection}, 0.1);
  }
  const headDirection = new THREE.Vector3(0, 0, -1)
    .applyQuaternion(avatar.limbs.head.quaternion)
    .applyQuaternion(avatar.pose.quaternion)
    .applyQuaternion(avatar.root.quaternion);
  assert.ok(headDirection.dot(targetDirection) > 0.9999);
});

test('model water expressions distinguish floating at the surface from underwater swimming', () => {
  const avatars = factory();
  assert.equal(avatars.waterPose(1, 0.2, 1.8, false), 'floating');
  assert.equal(avatars.waterPose(1, 0.2, 1.8, true), 'none');
  assert.equal(avatars.waterPose(1, 0.2, 0.9), 'swimming');
  assert.equal(avatars.waterPose(null, 0.2, 0.9), 'none');
  assert.equal(avatars.waterPose(1, 1, 1.8), 'none');
});

test('basic movement alternates limbs and returns to a still pose', () => {
  const avatars = factory();
  const avatar = avatars.create();
  let positive = false, negative = false;
  for (let i = 0; i < 120; i++) {
    avatars.update(avatar, {moving: true, grounded: true, strafeMove: 1, forwardMove: 0}, 1 / 60);
    const right = avatar.limbs.right_leg.rotation.x;
    positive ||= right > 0.3;
    negative ||= right < -0.3;
    assert.ok(Math.abs(right + avatar.limbs.left_leg.rotation.x) < 1e-10);
    assert.ok(Math.abs(right + avatar.limbs.right_arm.rotation.x) < 1e-10);
    assert.equal(avatar.pose.rotation.z, 0);
    assert.equal(avatar.pose.scale.y, 1);
  }
  assert.ok(positive && negative);
  for (let i = 0; i < 60; i++) avatars.update(avatar, {grounded: true}, 1 / 60);
  assert.ok(Math.abs(avatar.limbs.right_leg.rotation.x) < 0.001);
});

test('mining swings the selected arm without a custom animation', () => {
  const avatars = factory();
  for (const hand of ['left', 'right']) {
    const avatar = avatars.create();
    const values = [];
    for (let i = 0; i < 60; i++) {
      avatars.update(avatar, {grounded: true, mining: true, hand}, 1 / 60);
      values.push(avatar.limbs[`${hand}_arm`].rotation.x);
    }
    assert.ok(Math.max(...values) - Math.min(...values) > 0.4);
    assert.equal(avatar.limbs[`${hand === 'left' ? 'right' : 'left'}_arm`].rotation.x, 0);
    for (let i = 0; i < 60; i++) avatars.update(avatar, {grounded: true}, 1 / 60);
    assert.ok(Math.abs(avatar.limbs[`${hand}_arm`].rotation.x) < 0.001);
  }
});

test('crouching and swimming use simple poses and return to standing', () => {
  const avatars = factory();
  const avatar = avatars.create();
  for (let i = 0; i < 30; i++) avatars.update(avatar, {grounded: true, crouching: true}, 0.05);
  assert.ok(avatar.pose.position.y < 0.85);
  assert.ok(avatar.pose.rotation.x < -0.24);
  for (let i = 0; i < 30; i++) avatars.update(avatar, {grounded: false, swimming: true}, 0.05);
  assert.ok(avatar.pose.rotation.x < -1.5);
  for (let i = 0; i < 30; i++) avatars.update(avatar, {grounded: true}, 0.05);
  assert.ok(Math.abs(avatar.pose.rotation.x) < 0.001);
  assert.ok(Math.abs(avatar.pose.position.y - 1) < 0.001);
});

test('arm poses stay outside solid walls and recover when clear', () => {
  const avatars = factory();
  for (const facing of ['side', 'front', 'passage']) {
    const avatar = avatars.create();
    avatar.root.position.set(facing === 'front' ? 0.5 : 0.52, 0, facing === 'front' ? 0.48 : 0.5);
    const solid = (x, y, z) => y >= 0 && y <= 1 &&
      (facing === 'front' ? z === -1 : x === 1 || (facing === 'passage' && x === -1));
    const state = facing === 'front'
      ? {grounded: true, wallContact: 'hit'}
      : {grounded: true, moving: true, wallContact: 'near', wallSide: 1};
    for (let i = 0; i < 30; i++) {
      avatars.update(avatar, state, 0.05);
      avatars.constrainArms(avatar, solid, 0.05);
      assert.equal(avatar.pose.scale.x, 1);
      assert.ok(Math.abs(avatar.limbs.right_arm.position.x - avatar.armRestX[0]) <= 0.06000001);
      assert.ok(Math.abs(avatar.limbs.left_arm.position.x - avatar.armRestX[1]) <= 0.06000001);
      for (const name of ['right_arm', 'left_arm']) {
        const bounds = new THREE.Box3().setFromObject(avatar.limbs[name]);
        if (facing === 'front') assert.ok(bounds.min.z >= -1e-8, `${facing}: ${name} intersects front wall`);
        else {
          assert.ok(bounds.max.x <= 1 + 1e-8, `${facing}: ${name} intersects right wall`);
          if (facing === 'passage') assert.ok(bounds.min.x >= -1e-8, `${name} intersects left wall`);
        }
      }
    }
    for (let i = 0; i < 30; i++) {
      avatars.update(avatar, {grounded: true}, 0.05);
      avatars.constrainArms(avatar, () => false, 0.05);
    }
    assert.ok(avatar.pose.scale.x > 0.99);
  }
});

test('crouching at an angled wall corner does not push an arm into either wall', () => {
  const avatars = factory();
  const avatar = avatars.create();
  avatar.root.position.set(0.52, 0, 0.48);
  avatars.setFacingYaw(avatar, 50 * Math.PI / 180);
  const solid = (x, y, z) => y >= 0 && y <= 2 && (x === 1 || z === -1);
  for (let i = 0; i < 30; i++) {
    avatars.update(avatar, {grounded: true, crouching: true, wallContact: 'hit'}, 0.05);
    avatars.constrainArms(avatar, solid, 0.05);
    assert.equal(avatar.pose.scale.x, 1);
    for (const name of ['right_arm', 'left_arm']) {
      const bounds = new THREE.Box3().setFromObject(avatar.limbs[name]);
      assert.ok(bounds.max.x <= 1 + 1e-8 && bounds.min.z >= -1e-8);
    }
  }
});

test('invalid model and mismatched skin fail explicitly', () => {
  assert.throws(() => createFactory(THREE, model, { image: { width: 32, height: 32 } }), /dimensions/);
  const incomplete = { ...model, models: model.models.filter(part => part.part !== 'head') };
  assert.throws(() => createFactory(THREE, incomplete, { image: { width: 64, height: 64 } }), /head/);
});
