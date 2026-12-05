const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const equipment = require('../equipment.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

test('all armor recipes match the workbench and equipment validates its slot', () => {
  const start = source.indexOf('        function normalizedGrid(');
  const end = source.indexOf('        function collectManualCraft(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({craftingRecipes: equipment.recipes, craftingGrid: Array(9).fill(null)});
  vm.runInContext(source.slice(start, end), context);
  for (const recipe of equipment.recipes) {
    context.craftingGrid.fill(null);
    recipe.pattern.forEach((value, index) => { context.craftingGrid[index] = value; });
    assert.equal(context.getManualRecipe().output.type, recipe.output.type);
    const slots = [null, null, null, null];
    slots[equipment.definitions[recipe.output.type].slot] = {type: recipe.output.type, count: 1};
    assert.equal(equipment.validEquipment(slots), true);
  }
  assert.equal(equipment.validEquipment([{type: 'diamond_boots', count: 1}, null, null, null]), false);
  assert.equal(equipment.validEquipment([{type: 'iron_helmet', count: 2}, null, null, null]), false);
  const diamond = equipment.slots.map(slot => ({type: `diamond_${slot}`, count: 1}));
  assert.ok(Math.abs(equipment.damage('stone_sword', diamond) - 1) < 1e-8);
});

test('replacing equipment preserves items when inventory is full', () => {
  const start = source.indexOf('        function equipInventoryItem(');
  const end = source.indexOf('        function renderEquipmentSlots(', start);
  assert.ok(start !== -1 && end !== -1);
  const hotbar = Array.from({length: 8}, () => ({type: 'stone', count: 99}));
  const backpack = Array.from({length: 27}, () => ({type: 'stone', count: 99}));
  const equipped = [{type: 'iron_helmet', count: 1}, null, null, null];
  const message = {textContent: ''};
  const context = vm.createContext({
    PixameEquipment: equipment, equippedItems: equipped, furnacePending: false, furnaceSaveUncertain: false,
    document: {getElementById: () => message},
    getInventoryContainer: name => name === 'hotbar' ? hotbar : backpack,
    canStoreItems: type => [...hotbar, ...backpack].some(item => !item || item.type === type && item.count < 99),
    storeItems: type => {
      const empty = [hotbar, backpack].find(items => items.includes(null));
      if (!empty) return false;
      empty[empty.indexOf(null)] = {type, count: 1};
      return true;
    },
    updateEquipmentAppearance() {}, updateHotbar() {}
  });
  vm.runInContext(source.slice(start, end), context);
  hotbar[0] = {type: 'diamond_helmet', count: 2};
  context.equipInventoryItem('hotbar', 0, 0);
  assert.equal(message.textContent, 'Inventory is full.');
  assert.equal(hotbar[0].count, 2);
  assert.equal(equipped[0].type, 'iron_helmet');
  hotbar[0].count = 1;
  context.equipInventoryItem('hotbar', 0, 0);
  assert.equal(equipped[0].type, 'diamond_helmet');
  assert.equal(hotbar[0].type, 'iron_helmet');
  context.unequipItem(0);
  assert.equal(equipped[0].type, 'diamond_helmet');
  assert.equal(message.textContent, 'Inventory is full.');
});

test('personal crafting result is an icon slot with an accessible label and count', () => {
  const start = source.indexOf('        function refreshPlayerInventoryUI()');
  const end = source.indexOf("        playerCraftOutput.addEventListener('click'", start);
  assert.ok(start !== -1 && end !== -1);
  const output = {
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    querySelector() { return {}; }
  };
  let recipe = null;
  const context = vm.createContext({
    renderEquipmentSlots() {}, renderInventoryPreview() {}, renderInventorySlots() {},
    backpackItems: [], backpackSlots: {}, hotbarItems: [], inventoryHotbarSlots: {},
    playerCraftGrid: {replaceChildren() {}, appendChild() {}},
    personalCraftingGrid: [null, null, null, null], playerCraftOutput: output,
    document: {createElement: () => ({addEventListener() {}})},
    getPersonalCraftingRecipe: () => recipe, canStoreItems: () => true,
    itemDefinitions: {planks: {label: 'Planks'}}, drawItemIcon() {}
  });
  vm.runInContext(source.slice(start, end), context);
  context.refreshPlayerInventoryUI();
  assert.equal(output.textContent, '');
  assert.equal(output.disabled, true);
  assert.equal(output.attributes['aria-label'], 'Crafting result: add materials');
  recipe = {output: {type: 'planks', count: 4}};
  context.refreshPlayerInventoryUI();
  assert.equal(output.disabled, false);
  assert.equal(output.attributes['aria-label'], 'Planks ×4');
  assert.match(output.innerHTML, /class="item-icon"/);
  assert.match(output.innerHTML, /class="item-count">4</);
  assert.doesNotMatch(output.innerHTML, /Planks/);
});

test('health bar displays and clamps server health without changing respawn behavior', () => {
  const start = source.indexOf("        const playerHealth = document.getElementById('player-health');");
  const end = source.indexOf("        socket.on('blockEdit'", start);
  assert.ok(start !== -1 && end !== -1);
  const elements = {
    'player-health': {hidden: true, setAttribute(name, value) { this[name] = value; }},
    'player-health-fill': {style: {}},
    'player-health-value': {}
  };
  const events = {};
  let saved = false;
  const context = vm.createContext({
    document: {getElementById: id => elements[id]},
    socket: {on: (name, callback) => { events[name] = callback; }},
    restorePlayerStance() {}, camera: {position: {copy() {}}}, spawnPosition: {},
    velocityY: 0, grounded: false, resetMobileInput() {}, stopMining() {},
    schedulePlayerSave() { saved = true; }, roomMessage: {}
  });
  vm.runInContext(source.slice(start, end), context);
  events.combatHealth({health: 7.28});
  assert.equal(elements['player-health'].hidden, false);
  assert.equal(elements['player-health']['aria-valuenow'], '7.28');
  assert.equal(elements['player-health-fill'].style.width, '36.4%');
  assert.equal(elements['player-health-value'].textContent, '7.28 / 20');
  events.combatHealth({health: 21, dead: true, attacker: 'Player'});
  assert.equal(elements['player-health-fill'].style.width, '100%');
  assert.equal(elements['player-health-value'].textContent, '20 / 20');
  assert.equal(saved, true);
  events.combatHealth({health: -1});
  assert.equal(elements['player-health-fill'].style.width, '0%');
  events.disconnect();
  assert.equal(elements['player-health'].hidden, true);
});
