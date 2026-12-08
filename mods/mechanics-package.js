'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {unzipSync, strFromU8} = require('fflate');

const officialDigest = '5c687706cbde4d96c9e21b2dc8146fd5518d2228d8669f985237f089a746a656';
const files = [
  'content.js', 'recipes.js', 'runtime.js', 'visuals.js',
  'textures/block/zinc_ore.png', 'textures/block/press_bottom.png',
  'textures/block/press_front.png', 'textures/block/press_side.png',
  'textures/block/press_top.png', 'textures/item/galvanized_iron_ingot.png',
  'textures/item/iron_nugget.png', 'textures/item/zinc_ingot.png',
  'textures/item/zinc_nugget.png'
];

function unpackOfficialMechanics(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 1024 * 1024 ||
      crypto.createHash('sha256').update(bytes).digest('hex') !== officialDigest) {
    throw new Error('The official mechanics package has an invalid integrity hash.');
  }
  const entries = unzipSync(bytes);
  const names = Object.keys(entries).sort();
  const expected = ['manifest.json', ...files].sort();
  if (names.length !== expected.length || names.some((name, index) => name !== expected[index])) {
    throw new Error('The official mechanics package contains unexpected files.');
  }
  const manifest = JSON.parse(strFromU8(entries['manifest.json']));
  if (manifest.format !== 1 || manifest.id !== 'pixame.mechanics' || manifest.version !== '1.0.0' ||
      !Array.isArray(manifest.files) || manifest.files.length !== files.length ||
      manifest.files.some((name, index) => name !== files[index])) {
    throw new Error('The official mechanics package has an invalid manifest.');
  }
  return entries;
}

function loadOfficialMechanics() {
  const archivePath = path.join(__dirname, 'mechanics.pixmod');
  if (fs.statSync(archivePath).size > 1024 * 1024) throw new Error('The official mechanics package is too large.');
  const entries = unpackOfficialMechanics(fs.readFileSync(archivePath));
  function loadModule(name, dependency) {
    const module = {exports: {}};
    const requireDependency = request => {
      if (request === './content.js' && dependency) return dependency;
      throw new Error(`Unsupported official mechanics dependency: ${request}`);
    };
    const execute = new Function('module', 'exports', 'require', strFromU8(entries[name]));
    execute(module, module.exports, requireDependency);
    return module.exports;
  }
  const content = loadModule('content.js');
  const runtime = loadModule('runtime.js', content);
  return {content, runtime, entries, manifest: JSON.parse(strFromU8(entries['manifest.json']))};
}

module.exports = {loadOfficialMechanics, unpackOfficialMechanics};
