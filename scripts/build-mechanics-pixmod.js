'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {strToU8, zipSync} = require('fflate');

const root = path.resolve(__dirname, '..');
const files = [
  'content.js', 'recipes.js', 'runtime.js', 'visuals.js'
];
const textures = [
  'block/zinc_ore.png', 'block/press_bottom.png', 'block/press_front.png',
  'block/press_side.png', 'block/press_top.png', 'item/galvanized_iron_ingot.png',
  'item/iron_nugget.png', 'item/zinc_ingot.png', 'item/zinc_nugget.png'
];
const manifest = {
  format: 1,
  id: 'pixame.mechanics',
  version: '1.0.0',
  name: 'Mechanics',
  files: [...files, ...textures.map(file => `textures/${file}`)]
};
const entries = {'manifest.json': strToU8(JSON.stringify(manifest, null, 2))};
for (const file of files) entries[file] = fs.readFileSync(path.join(root, 'mods', 'mechanics', file));
for (const file of textures) entries[`textures/${file}`] = fs.readFileSync(path.join(root, 'assets', 'textures', file));

const archive = zipSync(entries, {level: 9, mtime: new Date(2000, 0, 1)});
const destination = path.join(root, 'mods', 'mechanics.pixmod');
fs.writeFileSync(destination, archive);
console.log(`Built ${destination}`);
console.log(`SHA-256: ${crypto.createHash('sha256').update(archive).digest('hex')}`);
