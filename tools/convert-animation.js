const fs = require('node:fs');
const path = require('node:path');
const {encode, prepareForGame} = require('../pixanim.js');

const [input, output, option] = process.argv.slice(2);
if (!input || !output || (option !== undefined && option !== '--rotate-180') ||
    process.argv.length > 5 || !/^[a-zA-Z0-9_-]+\.pixanim$/.test(path.basename(output))) {
  console.error('Usage: node tools\\convert-animation.js <bedrock-animation.json> <output.pixanim> [--rotate-180]');
  console.error('Output filename may contain only letters, numbers, underscores and hyphens before .pixanim.');
  process.exitCode = 1;
} else {
  try {
    const source = JSON.parse(fs.readFileSync(input, 'utf8'));
    const prepared = prepareForGame(source);
    let encoded = encode(prepared.source);
    if (option === '--rotate-180') {
      const rotate = value => [value[0] === 0 ? 0 : -value[0], value[1], value[2] === 0 ? 0 : -value[2]];
      const opposite = name => name.endsWith('_left') ? `${name.slice(0, -5)}_right`
        : name.endsWith('_right') ? `${name.slice(0, -6)}_left` : name;
      const oppositeBone = name => name.startsWith('left_') ? `right_${name.slice(5)}`
        : name.startsWith('right_') ? `left_${name.slice(6)}` : name;
      const rotatedAnimations = {};
      for (const [name, clip] of Object.entries(prepared.source.animations)) {
        const rotatedBones = {};
        for (const [boneName, bone] of Object.entries(clip.bones)) {
          for (const channel of ['rotation', 'position']) {
            const track = bone[channel];
            if (!track) continue;
            if (Array.isArray(track)) bone[channel] = rotate(track);
            else for (const [time, frame] of Object.entries(track)) {
              if (Array.isArray(frame)) track[time] = rotate(frame);
              else frame.post = rotate(frame.post);
            }
          }
          rotatedBones[oppositeBone(boneName)] = bone;
        }
        clip.bones = rotatedBones;
        rotatedAnimations[opposite(name)] = clip;
      }
      prepared.source.animations = rotatedAnimations;
      encoded = encode(prepared.source);
    }
    fs.writeFileSync(output, encoded, {flag: 'wx'});
    console.log(`Created ${output}`);
    const {warnings} = prepared;
    const notices = [];
    if (warnings.aliases.length) notices.push(`mapped ${warnings.aliases.join(', ')}`);
    if (warnings.skippedAnimations.length) notices.push(`skipped ${warnings.skippedAnimations.length} unsupported animations`);
    if (warnings.unsupportedBones.length) notices.push(`ignored ${warnings.unsupportedBones.length} unsupported bones`);
    if (warnings.ignoredChannels.length) notices.push(`ignored ${warnings.ignoredChannels.length} unsupported channels`);
    if (warnings.ignoredProperties.length) notices.push(`ignored ${warnings.ignoredProperties.length} unsupported clip properties`);
    if (notices.length) console.warn(`Game-compatible conversion: ${notices.join('; ')}.`);
  } catch (error) {
    console.error(`Animation conversion failed: ${error.message}`);
    process.exitCode = 1;
  }
}
