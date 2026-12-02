(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PixameAnimation = api;
})(globalThis, function () {
  const modes = new Set([
    'idle', 'walk', 'sprint', 'jump', 'fall', 'air', 'brake', 'swim', 'float', 'flight',
    'axe_attack', 'axe_chopping', 'eat', 'fall_on_ground', 'fist_attack', 'fist_mine',
    'hold_torch_left', 'hold_torch_right', 'hurt', 'jump-landing', 'pickaxe_attack',
    'pickaxe_mining', 'shield_blocking', 'shield_impact', 'sneaking', 'step_left',
    'step_right', 'sword_attack_1', 'sword_attack_2',
    'axe_mining_right', 'axe_mining_left', 'axe_attack_right', 'axe_attack_left',
    'mine_right', 'mine_left', 'punch_right', 'punch_left',
    'bow_charge_right', 'bow_charge_left', 'bow_shoot_right', 'bow_shoot_left',
    'sidestep_right', 'sidestep_left', 'run_start_right', 'run_start_left'
  ]);
  const bones = new Set(['root', 'waist', 'head', 'body', 'right_arm', 'left_arm', 'right_leg', 'left_leg']);
  const modeAliases = new Map([['jumping', 'jump'], ['free_fall', 'fall']]);
  const header = 'PIXANIM1:';
  const mask = [0x50, 0x69, 0x78, 0x61, 0x6d, 0x65, 0x31, 0x7d];

  function vector(value, context) {
    if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) {
      throw new Error(`${context}: expected three numeric values`);
    }
    return value;
  }

  function normalize(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        !source.animations || typeof source.animations !== 'object' || Array.isArray(source.animations)) {
      throw new Error('Expected a Bedrock animation JSON with an animations object');
    }
    const clips = {};
    for (const [name, clip] of Object.entries(source.animations)) {
      const mode = name.split('.').pop();
      if (!modes.has(mode) || clips[mode]) throw new Error(`Unsupported or duplicate animation: ${name}`);
      if (!clip || typeof clip !== 'object' || Array.isArray(clip) ||
          !Number.isFinite(clip.animation_length) || clip.animation_length <= 0 ||
          clip.animation_length > 600 || !clip.bones || typeof clip.bones !== 'object' || Array.isArray(clip.bones)) {
        throw new Error(`${name}: animation_length and bones are required`);
      }
      if (clip.loop !== undefined && clip.loop !== true && clip.loop !== false && clip.loop !== 'hold_on_last_frame') {
        throw new Error(`${name}: unsupported loop setting`);
      }
      for (const key of Object.keys(clip)) {
        if (!['animation_length', 'bones', 'loop'].includes(key)) throw new Error(`${name}: unsupported property ${key}`);
      }
      const channels = {}, positions = {}, scales = {};
      for (const [bone, data] of Object.entries(clip.bones)) {
        if (!bones.has(bone)) throw new Error(`${name}: unsupported bone ${bone}`);
        if (!data || typeof data !== 'object' || Array.isArray(data) ||
            Object.keys(data).some(key => !['rotation', 'position', 'scale'].includes(key)) ||
            !Object.keys(data).length) {
          throw new Error(`${name}.${bone}: expected rotation, position or scale`);
        }
        for (const [channel, value] of Object.entries(data)) {
        let frames;
        if (Array.isArray(value)) {
          frames = [{time: 0, value: vector(value, `${name}.${bone}.${channel}`)}];
        } else if (value && typeof value === 'object') {
          frames = Object.entries(value).map(([time, value]) => {
            const seconds = Number(time);
            if (!time.trim() || !Number.isFinite(seconds) || seconds < 0 || seconds > clip.animation_length) {
              throw new Error(`${name}.${bone}: invalid keyframe time ${time}`);
            }
            let interpolation = 'linear';
            if (!Array.isArray(value) && value && typeof value === 'object') {
              if (Object.keys(value).some(key => key !== 'post' && key !== 'lerp_mode') ||
                  (value.lerp_mode !== undefined && !['linear', 'catmullrom'].includes(value.lerp_mode))) {
                throw new Error(`${name}.${bone}: unsupported keyframe interpolation`);
              }
              interpolation = value.lerp_mode || 'linear';
              value = value.post;
            }
            return {time: seconds, value: vector(value, `${name}.${bone}.${time}`), interpolation};
          }).sort((a, b) => a.time - b.time);
          if (!frames.length || frames.some((frame, i) => i && frame.time === frames[i - 1].time)) {
            throw new Error(`${name}.${bone}: keyframes must have unique times`);
          }
        } else {
          throw new Error(`${name}.${bone}: invalid ${channel} channel`);
        }
        (channel === 'rotation' ? channels : channel === 'position' ? positions : scales)[bone] = frames;
        }
      }
      if (!Object.keys(channels).length && !Object.keys(positions).length && !Object.keys(scales).length) {
        throw new Error(`${name}: no animated bones`);
      }
      clips[mode] = {length: clip.animation_length, loop: clip.loop === true, channels, positions, scales};
    }
    if (!Object.keys(clips).length) throw new Error('No animations found');
    return clips;
  }

  function prepareForGame(source) {
    if (!source || typeof source !== 'object' || Array.isArray(source) ||
        !source.animations || typeof source.animations !== 'object' || Array.isArray(source.animations)) {
      throw new Error('Expected a Bedrock animation JSON with an animations object');
    }

    const animations = {};
    const warnings = {
      aliases: [],
      skippedAnimations: [],
      unsupportedBones: [],
      ignoredChannels: [],
      ignoredProperties: []
    };
    for (const [name, clip] of Object.entries(source.animations)) {
      const parts = name.split('.');
      const sourceMode = parts[parts.length - 1];
      const mode = modeAliases.get(sourceMode) || sourceMode;
      if (!modes.has(mode)) {
        warnings.skippedAnimations.push(name);
        continue;
      }
      if (!clip || typeof clip !== 'object' || Array.isArray(clip) ||
          !clip.bones || typeof clip.bones !== 'object' || Array.isArray(clip.bones)) {
        throw new Error(`${name}: animation_length and bones are required`);
      }

      parts[parts.length - 1] = mode;
      const outputName = parts.join('.');
      if (Object.hasOwn(animations, outputName)) throw new Error(`Duplicate animation after mapping: ${outputName}`);
      if (mode !== sourceMode) warnings.aliases.push(`${name} -> ${outputName}`);

      const outputBones = {};
      for (const [bone, data] of Object.entries(clip.bones)) {
        if (!bones.has(bone)) {
          warnings.unsupportedBones.push(`${name}.${bone}`);
          continue;
        }
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
          throw new Error(`${name}.${bone}: invalid bone channels`);
        }
        const supported = {};
        for (const [channel, value] of Object.entries(data)) {
          if (['rotation', 'position', 'scale'].includes(channel)) supported[channel] = value;
          else warnings.ignoredChannels.push(`${name}.${bone}.${channel}`);
        }
        if (Object.keys(supported).length) outputBones[bone] = supported;
      }
      for (const property of Object.keys(clip)) {
        if (!['animation_length', 'bones', 'loop'].includes(property)) {
          warnings.ignoredProperties.push(`${name}.${property}`);
        }
      }
      if (!Object.keys(outputBones).length) {
        warnings.skippedAnimations.push(`${name} (no supported channels)`);
        continue;
      }

      const outputClip = {animation_length: clip.animation_length, bones: outputBones};
      if (clip.loop !== undefined) outputClip.loop = clip.loop;
      animations[outputName] = outputClip;
    }

    const prepared = {animations};
    if (source.format_version !== undefined) prepared.format_version = source.format_version;
    return {source: prepared, warnings};
  }

  function encode(source) {
    normalize(source);
    const bytes = new TextEncoder().encode(JSON.stringify(source));
    if (bytes.length > 1024 * 1024) throw new Error('Animation exceeds the 1 MiB limit');
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i] ^ mask[i % mask.length]);
    return header + (typeof Buffer !== 'undefined' ? Buffer.from(binary, 'binary').toString('base64') : btoa(binary));
  }

  function decode(file) {
    if (typeof file !== 'string' || !file.startsWith(header)) throw new Error('Invalid Pixame animation header');
    const encoded = file.slice(header.length);
    if (!encoded || encoded.length > 1400000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded)) {
      throw new Error('Invalid Pixame animation data');
    }
    const binary = typeof Buffer !== 'undefined' ? Buffer.from(encoded, 'base64').toString('binary') : atob(encoded);
    const bytes = Uint8Array.from(binary, (char, i) => char.charCodeAt(0) ^ mask[i % mask.length]);
    if (bytes.length > 1024 * 1024) throw new Error('Animation exceeds the 1 MiB limit');
    const text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    return normalize(JSON.parse(text));
  }

  function sample(frames, time) {
    if (time <= frames[0].time) return frames[0].value;
    for (let i = 1; i < frames.length; i++) {
      const next = frames[i], previous = frames[i - 1];
      if (time <= next.time) {
        const t = (time - previous.time) / (next.time - previous.time);
      if (previous.interpolation === 'catmullrom' || next.interpolation === 'catmullrom') {
        const before = frames[Math.max(0, i - 2)].value;
        const after = frames[Math.min(frames.length - 1, i + 1)].value;
        return previous.value.map((p1, axis) => {
          const p0 = before[axis], p2 = next.value[axis], p3 = after[axis];
          return 0.5 * (2 * p1 + (p2 - p0) * t +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t +
            (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
        });
      }
        return previous.value.map((value, axis) => value + (next.value[axis] - value) * t);
      }
    }
    return frames[frames.length - 1].value;
  }

  return {encode, decode, sample, prepareForGame};
});
