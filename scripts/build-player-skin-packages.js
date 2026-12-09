'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {strToU8, zipSync} = require('fflate');

const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'assets', 'skins', 'packages');
fs.mkdirSync(directory, {recursive: true});
for (const [id, name] of [
  ['frost', 'Frost Explorer'], ['mechanic', 'Mechanic'],
  ['ranger', 'Forest Ranger'], ['ember', 'Ember Adventurer'],
  ['bunny', 'Bunny Cloud'], ['wayfarer', 'Sunlit Wayfarer'],
  ['nova', 'Nova Cadet'], ['street', 'Violet Street'], ['grove', 'Grove Keeper']
]) {
  const archive = zipSync({
    'manifest.json': strToU8(JSON.stringify({format: 1, name})),
    'skin.png': fs.readFileSync(path.join(root, 'assets', 'skins', `${id}.png`))
  }, {level: 9, mtime: new Date(2000, 0, 1)});
  fs.writeFileSync(path.join(directory, `${id}.pixskin`), archive);
}
console.log('Built official skin packages.');
