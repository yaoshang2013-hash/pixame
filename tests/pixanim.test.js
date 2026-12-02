const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const THREE = require('three');
const format = require('../pixanim.js');
const factory = require('../player-avatar.js');
const model = require('../player.json');

function animation() {
  return {format_version: '1.8.0', animations: {
    'animation.player.walk': {loop: true, animation_length: 1, bones: {
      right_arm: {rotation: {'0.0': [0, 0, 0], '0.5': [90, 0, 0], '1.0': [0, 0, 0]}}
    }}
  }};
}

test('default animation loads without a query and can be overridden or disabled', async () => {
  const game = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
  const start = game.indexOf('        async function loadCustomPlayerAnimations()');
  const end = game.indexOf('\n        Promise.all([', start);
  assert.ok(start !== -1 && end !== -1);
  const requests = [];
  const context = vm.createContext({
    URLSearchParams, location: {search: '?room=lobby1'},
    fetch: async url => {
      requests.push(url);
      return {ok: true, text: async () => 'encoded'};
    },
    PixameAnimation: {decode: text => ({decoded: text})}
  });
  vm.runInContext(game.slice(start, end), context);
  assert.deepEqual(await context.loadCustomPlayerAnimations(), {decoded: 'encoded'});
  assert.equal(requests.pop(), '/player_handed_v3.pixanim');
  context.location.search = '?animation=walk.pixanim';
  await context.loadCustomPlayerAnimations();
  assert.equal(requests.pop(), '/walk.pixanim');
  context.location.search = '?animation=none';
  assert.equal(await context.loadCustomPlayerAnimations(), null);
  assert.equal(requests.length, 0);
  context.location.search = '?animation=../bad.pixanim';
  await assert.rejects(context.loadCustomPlayerAnimations(), /filename/);
});

test('default package contains the requested movement clips and skips falling', () => {
  const source = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'default_player.animation.json'), 'utf8'));
  const prepared = format.prepareForGame(source);
  assert.ok(prepared.warnings.skippedAnimations.includes('falling'));
  const clips = format.decode(fs.readFileSync(path.join(__dirname, '..', 'player_handed_v3.pixanim'), 'utf8'));
  for (const name of ['jump', 'jump-landing', 'step_left', 'step_right', 'sidestep_left', 'sidestep_right']) {
    assert.ok(clips[name], `missing ${name}`);
  }
  assert.equal(clips.fall, undefined);
  const original = format.decode(format.encode(prepared.source));
  const opposite = name => name.endsWith('_left') ? `${name.slice(0, -5)}_right`
    : name.endsWith('_right') ? `${name.slice(0, -6)}_left` : name;
  const oppositeBone = name => name.startsWith('left_') ? `right_${name.slice(5)}`
    : name.startsWith('right_') ? `left_${name.slice(6)}` : name;
  for (const name of Object.keys(original)) {
    for (const channel of ['channels', 'positions', 'scales']) {
      for (const [bone, frames] of Object.entries(original[name][channel])) {
        frames.forEach((frame, i) => {
          const value = clips[opposite(name)][channel][oppositeBone(bone)][i].value;
          assert.equal(value[0], channel === 'scales' || frame.value[0] === 0 ? frame.value[0] : -frame.value[0]);
          assert.equal(value[1], frame.value[1]);
          assert.equal(value[2], channel === 'scales' || frame.value[2] === 0 ? frame.value[2] : -frame.value[2]);
        });
      }
    }
  }
});

test('rotated walking moves opposite limb pivots through the rotated original trajectory', () => {
  const source = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'default_player.animation.json'), 'utf8'));
  const original = format.decode(format.encode(format.prepareForGame(source).source));
  const rotated = format.decode(fs.readFileSync(path.join(__dirname, '..', 'player_handed_v3.pixanim'), 'utf8'));
  const texture = {image: {width: 64, height: 64}};
  const first = factory(THREE, model, texture, original);
  const second = factory(THREE, model, texture, rotated);
  const a = first.create(), b = second.create();
  for (let frame = 0; frame < 8; frame++) {
    first.update(a, {grounded: true, moving: true, forwardMove: 1}, 0.05);
    second.update(b, {grounded: true, moving: true, forwardMove: 1}, 0.05);
    if (frame < 3) continue;
    a.root.updateMatrixWorld(true);
    b.root.updateMatrixWorld(true);
    for (const [left, right] of [['left_arm', 'right_arm'], ['left_leg', 'right_leg'],
      ['right_arm', 'left_arm'], ['right_leg', 'left_leg']]) {
      const originalPosition = a.limbs[left].getWorldPosition(new THREE.Vector3());
      const rotatedPosition = b.limbs[right].getWorldPosition(new THREE.Vector3());
      originalPosition.set(-originalPosition.x, originalPosition.y, -originalPosition.z);
      assert.ok(rotatedPosition.distanceTo(originalPosition) < 1e-8, `${left} frame ${frame}`);
    }
  }
});

test('default hand mining plays the selected mine clip for either hand', () => {
  const clips = format.decode(fs.readFileSync(path.join(__dirname, '..', 'player_handed_v3.pixanim'), 'utf8'));
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, clips);
  for (const hand of ['left', 'right']) {
    const avatar = avatars.create();
    for (let i = 0; i < 4; i++) {
      avatars.update(avatar, {grounded: true, mining: true, animationAction: `mine_${hand}`}, 0.1);
    }
    assert.equal(avatar.customAnimationAction, `mine_${hand}`);
    const expected = format.sample(clips[`mine_${hand}`].channels[`${hand}_arm`], 0.3)[0] * Math.PI / 180;
    assert.ok(Math.abs(avatar.limbs[`${hand}_arm`].rotation.x - expected) < 1e-8);
  }
});

test('Blockbench template matches the game player geometry and pivots', () => {
  const template = require('../player-animation-template.geo.json')['minecraft:geometry'][0];
  assert.deepEqual([template.description.texture_width, template.description.texture_height], model.textureSize);
  for (const bone of template.bones) {
    const box = model.models.find(part => part.part === bone.name).boxes[0];
    assert.deepEqual([...bone.cubes[0].origin, ...bone.cubes[0].size], box.coordinates);
    assert.deepEqual(bone.cubes[0].uv, box.textureOffset);
    const [x, y, z, width, height, depth] = box.coordinates;
    const pivotY = bone.name.endsWith('_arm') ? y + height - 2
      : bone.name.endsWith('_leg') ? y + height : bone.name === 'head' ? y + height / 2 - 4 : y + height / 2;
    assert.deepEqual(bone.pivot, [x + width / 2, pivotY, z + depth / 2]);
  }
});

test('Pixame animation converts, decodes and interpolates Bedrock rotations', () => {
  const source = animation();
  const encoded = format.encode(source);
  assert.ok(encoded.startsWith('PIXANIM1:'));
  assert.ok(!encoded.includes('right_arm'));
  const clips = format.decode(encoded);
  assert.deepEqual(format.sample(clips.walk.channels.right_arm, 0.25), [45, 0, 0]);
  assert.equal(clips.walk.loop, true);
  assert.deepEqual(clips, format.decode(format.encode(source)));
});

test('invalid animation data and unsupported Blockbench features report errors', () => {
  assert.throws(() => format.decode('bad'), /header/);
  assert.throws(() => format.decode('PIXANIM1:***'), /data/);
  const source = animation();
  source.animations['animation.player.walk'].bones.right_arm.rotation['0.5'] = ['query.life_time', 0, 0];
  assert.throws(() => format.encode(source), /numeric values/);
  source.animations['animation.player.walk'].bones.right_arm.rotation['0.5'] = {post: [1, 2, 3], lerp_mode: 'unsupported'};
  assert.throws(() => format.encode(source), /interpolation/);
  source.animations['animation.player.walk'].bones.right_arm = {position: ['bad', 1, 0]};
  assert.throws(() => format.encode(source), /numeric values/);
  source.animations['animation.player.walk'].bones = {unknown: {rotation: [0, 0, 0]}};
  assert.throws(() => format.encode(source), /unsupported bone/);
});

test('game preparation maps action aliases and reports discarded Blockbench channels', () => {
  const source = {format_version: '1.8.0', animations: {
    'animation.player.jumping': {animation_length: 1, bones: {
      root: {rotation: [0, 0, 0], position: [0, 1, 0]},
      right_arm: {rotation: {'0.0': [0, 0, 0], '1.0': [45, 0, 0]}, scale: [1, 1, 1]},
      right_item: {rotation: [0, 0, 0]}
    }},
    'animation.player.pickaxe_mining': {loop: true, animation_length: 1, bones: {
      right_arm: {rotation: [30, 0, 0]}
    }},
    'animation.player.unsupported': {animation_length: 1, bones: {
      right_arm: {rotation: [0, 0, 0]}
    }}
  }};
  const prepared = format.prepareForGame(source);
  assert.deepEqual(Object.keys(prepared.source.animations), [
    'animation.player.jump', 'animation.player.pickaxe_mining'
  ]);
  assert.deepEqual(prepared.source.animations['animation.player.jump'].bones.right_arm.scale, [1, 1, 1]);
  assert.equal(prepared.warnings.aliases.length, 1);
  assert.equal(prepared.warnings.skippedAnimations.length, 1);
  assert.equal(prepared.warnings.unsupportedBones.length, 1);
  assert.equal(prepared.warnings.ignoredChannels.length, 0);
  const clips = format.decode(format.encode(prepared.source));
  assert.ok(clips.jump);
  assert.ok(clips.pickaxe_mining);
  assert.deepEqual(format.sample(clips.jump.positions.root, 0), [0, 1, 0]);
});

test('translation and scale tracks use model units and reset after an animation ends', () => {
  const source = animation();
  source.animations['animation.player.walk'].bones.right_arm.position = [0, -2, 4];
  source.animations['animation.player.walk'].bones.right_arm.scale = [1, 1.2, 1];
  source.animations['animation.player.walk'].bones.waist = {position: [0, 1, 0]};
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, format.decode(format.encode(source)));
  const avatar = avatars.create();
  const rest = avatar.animationRest.right_arm.position;
  for (let i = 0; i < 3; i++) avatars.update(avatar, {moving: true, grounded: true}, 0.1);
  assert.ok(Math.abs(avatar.limbs.right_arm.position.y - rest[1] + 2 / 16) < 1e-10);
  assert.ok(Math.abs(avatar.limbs.right_arm.position.z - rest[2] - 4 / 16) < 1e-10);
  assert.equal(avatar.limbs.right_arm.scale.y, 1.2);
  assert.equal(avatar.limbs.right_arm.parent, avatar.limbs.body);
  assert.equal(avatar.limbs.body.parent, avatar.animationWaist);
  assert.equal(avatar.limbs.right_leg.parent, avatar.animationRoot);
  avatars.update(avatar, {grounded: true}, 0.1);
  assert.deepEqual(avatar.limbs.right_arm.position.toArray(), rest);
  assert.equal(avatar.limbs.right_arm.scale.y, 1);
});

test('Catmull-Rom tracks interpolate smoothly between authored keyframes', () => {
  const source = animation();
  source.animations['animation.player.walk'].bones.right_arm.rotation = {
    '0': {post: [0, 0, 0], lerp_mode: 'catmullrom'},
    '0.5': {post: [10, 0, 0], lerp_mode: 'catmullrom'},
    '1': {post: [0, 0, 0], lerp_mode: 'catmullrom'}
  };
  const frames = format.decode(format.encode(source)).walk.channels.right_arm;
  assert.equal(format.sample(frames, 0.5)[0], 10);
  assert.equal(format.sample(frames, 0.25)[0], 5.625);
});

test('converter creates a usable file and refuses to overwrite an existing one', t => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pixame-animation-test-'));
  t.after(() => fs.rmSync(directory, {recursive: true, force: true}));
  const input = path.join(directory, 'input.json');
  const output = path.join(directory, 'walk.pixanim');
  const source = animation();
  source.animations['animation.player.jumping'] = {
    animation_length: 1, bones: {
      right_arm: {rotation: [25, 0, 0], position: [0, 1, 0]}
    }
  };
  fs.writeFileSync(input, JSON.stringify(source));
  const command = path.join(__dirname, '..', 'tools', 'convert-animation.js');
  const run = () => spawnSync(process.execPath, [command, input, output], {encoding: 'utf8'});
  const first = run();
  assert.equal(first.status, 0);
  assert.match(first.stderr, /mapped/);
  const content = fs.readFileSync(output, 'utf8');
  const clips = format.decode(content);
  assert.ok(clips.walk);
  assert.ok(clips.jump);
  const second = run();
  assert.equal(second.status, 1);
  assert.match(second.stderr, /conversion failed/i);
  assert.equal(fs.readFileSync(output, 'utf8'), content);
  const invalid = spawnSync(process.execPath, [command, input, path.join(directory, 'bad name.pixanim')], {encoding: 'utf8'});
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /filename/i);
});

test('custom clips play for their mode while mining retains built-in actions', () => {
  const clips = format.decode(format.encode(animation()));
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, clips);
  const avatar = avatars.create();
  const walking = {moving: true, forwardMove: 1, grounded: true};
  for (let i = 0; i < 6; i++) avatars.update(avatar, walking, 0.1);
  assert.ok(Math.abs(avatar.limbs.right_arm.rotation.x - Math.PI / 2) < 0.001);
  for (let i = 0; i < 6; i++) avatars.update(avatar, {...walking, mining: true}, 0.1);
  assert.equal(avatar.customAnimationMode, null);
  assert.notEqual(avatar.limbs.right_arm.rotation.x, Math.PI / 2);
  for (let i = 0; i < 6; i++) avatars.update(avatar, {...walking, wallContact: 'near', wallLevel: 'upper', wallFront: true}, 0.1);
  assert.equal(avatar.customAnimationMode, 'walk');
  assert.ok(Math.abs(avatar.limbs.right_arm.rotation.x - Math.PI / 2) < 0.001);
  avatars.update(avatar, {grounded: true}, 0.1);
  assert.equal(avatar.mode, 'idle');
  assert.equal(avatar.customAnimationMode, null);
});

test('mining action clips animate the third-person arm and crouching can use sneaking', () => {
  const source = animation();
  source.animations['animation.player.fist_mine'] = {
    loop: true, animation_length: 1, bones: {
      right_arm: {rotation: {'0.0': [0, 0, 0], '0.5': [60, 0, 0], '1.0': [0, 0, 0]}}
    }
  };
  source.animations['animation.player.sneaking'] = {
    animation_length: 1, bones: {right_arm: {rotation: [35, 0, 0]}}
  };
  const clips = format.decode(format.encode(source));
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, clips);
  const mining = avatars.create();
  for (let i = 0; i < 6; i++) {
    avatars.update(mining, {
      moving: true, forwardMove: 1, grounded: true, mining: true, animationAction: 'fist_mine'
    }, 0.1);
  }
  assert.equal(mining.customAnimationMode, null);
  assert.equal(mining.customAnimationAction, 'fist_mine');
  assert.equal(mining.customAnimationRightArm, true);
  assert.ok(Math.abs(mining.limbs.right_arm.rotation.x - Math.PI / 3) < 0.001);

  const crouching = avatars.create();
  avatars.update(crouching, {grounded: true, crouching: true, animationAction: 'sneaking'}, 0.1);
  assert.equal(crouching.customAnimationAction, 'sneaking');
  assert.equal(crouching.customAnimationRightArm, true);
});

test('landing actions play once when the avatar returns to the ground', () => {
  const source = animation();
  source.animations['animation.player.fall_on_ground'] = {
    animation_length: 0.3, bones: {right_arm: {rotation: [70, 0, 0]}}
  };
  const clips = format.decode(format.encode(source));
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, clips);
  const avatar = avatars.create();
  avatars.update(avatar, {grounded: false, verticalSpeed: -1}, 0.1);
  avatars.update(avatar, {grounded: true}, 0.1);
  assert.equal(avatar.customAnimationAction, 'fall_on_ground');
  assert.equal(avatar.customAnimationRightArm, true);
  for (let i = 0; i < 3; i++) avatars.update(avatar, {grounded: true}, 0.1);
  assert.equal(avatar.pendingCustomAction, null);
});

test('jump continues through its apex and descent, then lands even while holding an item', () => {
  const source = animation();
  for (const name of ['jump', 'jump-landing', 'fall', 'hold_torch_right']) {
    source.animations[`animation.player.${name}`] = {
      animation_length: 0.3, bones: {right_arm: {rotation: [30, 0, 0]}}
    };
  }
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, format.decode(format.encode(source)));
  const avatar = avatars.create();
  avatars.update(avatar, {grounded: true}, 0.1);
  for (const speed of [3, 0, -3]) {
    avatars.update(avatar, {grounded: false, verticalSpeed: speed}, 0.1);
    assert.equal(avatar.customAnimationMode, 'jump');
  }
  assert.ok(Math.abs(avatar.customAnimationTime - 0.3) < 1e-8);
  avatars.update(avatar, {grounded: true, animationAction: 'hold_torch_right'}, 0.1);
  assert.equal(avatar.customAnimationAction, 'jump-landing');
  for (let i = 0; i < 3; i++) avatars.update(avatar, {grounded: true, animationAction: 'hold_torch_right'}, 0.1);
  assert.equal(avatar.customAnimationAction, 'hold_torch_right');

  const ledge = avatars.create();
  avatars.update(ledge, {grounded: false, verticalSpeed: -2}, 0.1);
  assert.equal(ledge.customAnimationMode, null);
  avatars.update(ledge, {grounded: true, animationAction: 'missing_action'}, 0.1);
  assert.equal(ledge.customAnimationAction, 'jump-landing');
});

test('turning uses step clips and lateral movement uses sidestep clips', () => {
  const source = animation();
  for (const name of ['step_left', 'step_right', 'sidestep_left', 'sidestep_right']) {
    source.animations[`animation.player.${name}`] = {
      animation_length: 0.3, bones: {right_leg: {rotation: [30, 0, 0]}}
    };
  }
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, format.decode(format.encode(source)));
  const avatar = avatars.create();
  avatars.update(avatar, {grounded: true, facingYaw: 0}, 0.1);
  avatars.update(avatar, {grounded: true, facingYaw: -0.1}, 0.1);
  assert.equal(avatar.customAnimationMode, 'step_right');
  avatars.update(avatar, {grounded: true, facingYaw: -0.1}, 0.1);
  assert.equal(avatar.customAnimationMode, 'step_right');
  avatars.update(avatar, {grounded: true, facingYaw: 0}, 0.1);
  assert.equal(avatar.customAnimationMode, 'step_left');
  for (let i = 0; i < 3; i++) avatars.update(avatar, {grounded: true, facingYaw: 0}, 0.1);
  assert.equal(avatar.customAnimationMode, null);
  for (const [strafe, name] of [[-1, 'sidestep_left'], [1, 'sidestep_right']]) {
    avatars.update(avatar, {grounded: true, moving: true, forwardMove: 0, strafeMove: strafe}, 0.1);
    assert.equal(avatar.customAnimationMode, name);
  }
  avatars.update(avatar, {grounded: true, moving: true, forwardMove: 1, strafeMove: 1}, 0.1);
  assert.equal(avatar.customAnimationMode, 'walk');
  avatars.update(avatar, {grounded: false, moving: true, strafeMove: 1, verticalSpeed: -1}, 0.1);
  assert.equal(avatar.customAnimationMode, null);
});

test('custom model keeps its skin orientation and head aims in world space', () => {
  const avatars = factory(THREE, model, {image: {width: 64, height: 64}}, format.decode(format.encode(animation())));
  const avatar = avatars.create();
  const skin = avatar.limbs.head.children[0].material.map;
  assert.equal(avatar.animationRoot.parent, avatar.pose);
  avatars.setFacingYaw(avatar, 0.4);
  const aim = new THREE.Vector3(-0.2, 0.3, -1).normalize();
  avatars.update(avatar, {grounded: true, aimDirection: aim}, 0.1);
  avatar.root.updateMatrixWorld(true);
  const direction = new THREE.Vector3(0, 0, -1).applyQuaternion(
    avatar.limbs.head.getWorldQuaternion(new THREE.Quaternion())
  );
  assert.ok(direction.dot(aim) > 0.999);
  assert.equal(avatar.limbs.head.children[0].material.map, skin);
});
