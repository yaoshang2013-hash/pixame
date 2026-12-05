const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {spawnSync} = require('node:child_process');
const format = require('../pixanim.js');
const model = require('../player.json');

function animation() {
  return {format_version: '1.8.0', animations: {
    'animation.player.walk': {loop: true, animation_length: 1, bones: {
      right_arm: {rotation: {'0.0': [0, 0, 0], '0.5': [90, 0, 0], '1.0': [0, 0, 0]}}
    }}
  }};
}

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
