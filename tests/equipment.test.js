const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const equipment = require('../equipment.js');
const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

test('hotbar keeps slot elements when selection changes so both slots can animate', () => {
  const start = source.indexOf('        function updateHotbar()');
  const end = source.indexOf('        function canStoreItem(', start);
  assert.ok(start !== -1 && end !== -1);
  const hotbar = {children: [], appendChild(slot) { this.children.push(slot); }};
  let notifications = 0;
  const context = vm.createContext({
    document: {
      getElementById: () => hotbar,
      createElement: () => ({
        attributes: {}, handlers: {},
        setAttribute(name, value) { this.attributes[name] = value; },
        addEventListener(name, callback) { this.handlers[name] = callback; },
        querySelector: () => ({})
      })
    },
    hotbarItems: [{type: 'stone', count: 2}, {type: 'wood', count: 1}],
    itemDefinitions: {stone: {label: 'Stone'}, wood: {label: 'Wood'}},
    selectedHotbarIndex: 0, creativeActive: false, placeableBlockTypes: new Set(),
    craftingReady: false, playerInventoryOpen: false, workbenchOpen: false, furnaceOpen: false,
    drawItemIcon() {}, updateHeldItemModel() {}, schedulePlayerSave() {},
    showItemNotification() { notifications++; }
  });
  vm.runInContext(source.slice(start, end), context);
  context.updateHotbar();
  const slots = [...hotbar.children];
  assert.match(slots[0].className, /selected/);
  slots[1].handlers.click({stopPropagation() {}});
  assert.deepEqual(hotbar.children, slots);
  assert.doesNotMatch(slots[0].className, /selected/);
  assert.match(slots[1].className, /selected/);
  assert.equal(slots[1].attributes['aria-pressed'], 'true');
  assert.equal(notifications, 1);
  context.hotbarItems[1].count = 3;
  context.updateHotbar();
  assert.match(slots[1].innerHTML, /item-count">3</);
});

test('generated item artwork is reduced to an 8x8 grid and supplied images remain direct', () => {
  const start = source.indexOf('        const flatItemIconCache =');
  const end = source.indexOf('        const itemModelIconCache =', start);
  assert.ok(start !== -1 && end !== -1);
  const created = [], painted = [], drawn = [];
  let hasImage = false;
  const context = vm.createContext({
    getItemIconImage: () => hasImage,
    drawFlatItemArtwork: (canvas, type) => painted.push({canvas, type}),
    document: {createElement: () => {
      const canvas = {width: 0, height: 0, getContext: () => ({
        drawImage(image, x, y, width, height) { drawn.push({image, width, height}); }
      })};
      created.push(canvas);
      return canvas;
    }}
  });
  vm.runInContext(source.slice(start, end), context);
  const target = {dataset: {}, width: 36, height: 36, getContext: () => ({
    clearRect() {}, drawImage(image) { drawn.push({image}); }
  })};
  context.drawFlatItemIcon(target, 'coal');
  assert.equal(created[1].width, 8);
  assert.equal(created[1].height, 8);
  assert.equal(drawn[0].image, created[0]);
  assert.equal(drawn[1].image, created[1]);
  context.drawFlatItemIcon(target, 'coal');
  assert.equal(created.length, 2);
  hasImage = true;
  context.drawFlatItemIcon(target, 'diamond');
  assert.equal(painted.at(-1).canvas, target);
});

test('coal, diamond and pickaxes use flat inventory icons while other items retain 3D icons', () => {
  const start = source.indexOf('        function drawItemIcon(');
  const end = source.indexOf('        function drawAllBlockIcons(', start);
  assert.ok(start !== -1 && end !== -1);
  const types = ['coal', 'diamond', 'wooden_pickaxe', 'stone_pickaxe', 'diamond_pickaxe', 'stone'];
  const flat = [], rendered = [];
  const cachedBlock = {};
  const context = vm.createContext({
    itemDefinitions: Object.fromEntries(types.map(type => [type, {}])),
    itemModelIconCache: new Map([['stone', cachedBlock]]),
    drawFlatItemIcon: (canvas, type) => flat.push(type)
  });
  vm.runInContext(source.slice(start, end), context);
  const canvas = {dataset: {}, width: 36, height: 36, getContext: () => ({
    clearRect() {}, drawImage(image) { rendered.push(image); }
  })};
  for (const type of types) context.drawItemIcon(canvas, type);
  assert.deepEqual(flat, types.slice(0, -1));
  assert.deepEqual(rendered, [cachedBlock]);
});

test('all armor recipes match the workbench and equipment validates its slot', () => {
  const start = source.indexOf('        function normalizedGrid(');
  const end = source.indexOf('        function collectManualCraft(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({craftingRecipes: equipment.recipes, craftingGrid: Array(9).fill(null), plankTypes: ['planks', 'spruce_planks']});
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

test('metal recipes require the correct workbench and mixed wood is accepted', () => {
  const species = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak'];
  const plankTypes = ['planks', ...species.map(name => `${name}_planks`)];
  const itemDefinitions = Object.fromEntries(plankTypes.map(type => [type, {label: type}]));
  const context = vm.createContext({
    treeSpecies: species, plankTypes, itemDefinitions, PixameEquipment: equipment,
    PixameMechanicalRecipes: require('../mods/mechanics/recipes.js'),
    treeBlockType: (name, part) => `${name}_${part}`
  });
  const recipesStart = source.indexOf('        const craftingGrid =');
  const recipesEnd = source.indexOf('        let activePalettePage', recipesStart);
  const manualStart = source.indexOf('        function normalizedGrid(');
  const manualEnd = source.indexOf('        function collectManualCraft(', manualStart);
  vm.runInContext(source.slice(recipesStart, recipesEnd) + source.slice(manualStart, manualEnd) +
    '\nthis.grid = craftingGrid; this.recipes = craftingRecipes;', context);
  const grid = context.grid;
  const setGrid = values => { grid.fill(null); values.forEach((value, i) => { grid[i] = value; }); };
  setGrid(['spruce_planks', 'iron_ingot', 'planks', 'birch_planks', 'zinc_ingot',
    'jungle_planks', 'stone', 'stone', 'stone']);
  assert.equal(context.getManualRecipe().output.type, 'press_table');
  setGrid(['iron_nugget', 'zinc_nugget', null, 'zinc_nugget', 'iron_nugget']);
  assert.equal(context.getManualRecipe(), null);
  assert.equal(context.getManualRecipe(true).output.type, 'galvanized_iron_ingot');
  assert.equal(context.getManualRecipe(true).output.count, 2);
  setGrid(['zinc_nugget', 'iron_nugget', null, 'iron_nugget', 'zinc_nugget']);
  assert.equal(context.getManualRecipe(true), null);
  for (const metal of ['iron', 'zinc']) {
    setGrid([`${metal}_ingot`]);
    assert.equal(context.getManualRecipe().output.count, 9);
    setGrid(Array(9).fill(`${metal}_nugget`));
    assert.equal(context.getManualRecipe().output.type, `${metal}_ingot`);
  }
  setGrid(['galvanized_iron_ingot', null, null, 'galvanized_iron_ingot']);
  assert.equal(context.getManualRecipe().output.type, 'shaft');
  assert.equal(context.getManualRecipe().output.count, 4);
  setGrid(['galvanized_iron_ingot', 'galvanized_iron_ingot']);
  assert.equal(context.getManualRecipe(), null);
  setGrid(['shaft', 'planks', null, null, 'spruce_planks']);
  assert.equal(context.getManualRecipe().output.type, 'turn_crank');
  setGrid([null, 'planks', null, 'spruce_planks', 'shaft', 'planks', null, 'birch_planks']);
  assert.equal(context.getManualRecipe().output.type, 'small_gear');
  grid[4] = 'small_gear';
  assert.equal(context.getManualRecipe().output.type, 'large_gear');
  assert.ok(!context.recipes.some(recipe => recipe.output.type === 'galvanized_iron_ingot'));
});

test('different tree species craft their own planks and mixed planks work in recipes', () => {
  const species = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak'];
  const plankTypes = ['planks', ...species.map(name => `${name}_planks`)];
  const itemDefinitions = Object.fromEntries(plankTypes.map(type => [type, {label: type}]));
  const context = vm.createContext({
    treeSpecies: species, plankTypes, itemDefinitions, PixameEquipment: equipment,
    PixameMechanicalRecipes: require('../mods/mechanics/recipes.js'),
    treeBlockType: (name, part) => `${name}_${part}`, craftingGrid: Array(9).fill(null),
    personalCraftingGrid: Array(4).fill(null)
  });
  const recipesStart = source.indexOf('        const craftingRecipes =');
  const recipesEnd = source.indexOf('        let activePalettePage', recipesStart);
  const personalStart = source.indexOf('        const personalCraftingRecipes =');
  const personalEnd = source.indexOf('        function getInventoryContainer(', personalStart);
  const manualStart = source.indexOf('        function normalizedGrid(');
  const manualEnd = source.indexOf('        function collectManualCraft(', manualStart);
  const gridStart = source.indexOf('        function normalizedPersonalCraftingGrid(');
  const gridEnd = source.indexOf('        function renderInventorySlots(', gridStart);
  assert.ok([recipesStart, recipesEnd, personalStart, personalEnd, manualStart, manualEnd, gridStart, gridEnd].every(index => index !== -1));
  vm.runInContext(source.slice(recipesStart, recipesEnd) + source.slice(personalStart, personalEnd) +
    source.slice(manualStart, manualEnd) + source.slice(gridStart, gridEnd), context);
  for (const name of species) {
    context.craftingGrid.fill(null);
    context.personalCraftingGrid.fill(null);
    context.craftingGrid[0] = context.personalCraftingGrid[0] = `${name}_wood`;
    assert.equal(context.getManualRecipe().output.type, `${name}_planks`);
    assert.equal(context.getPersonalCraftingRecipe().output.type, `${name}_planks`);
  }
  context.personalCraftingGrid.splice(0, 4, 'planks', 'spruce_planks', 'birch_planks', 'cherry_planks');
  assert.equal(context.getPersonalCraftingRecipe().output.type, 'crafting_table');
  context.craftingGrid.splice(0, 9, 'spruce_planks', 'birch_planks', 'planks', null, 'planks', null, null, 'spruce_planks', null);
  assert.equal(context.getManualRecipe().output.type, 'wooden_pickaxe');
  for (const [grid, output] of [
    [['planks', 'planks', null, 'planks', 'spruce_planks', null, null, 'planks', null], 'wooden_axe'],
    [['stone', 'stone', 'stone', null, 'planks', null, null, 'birch_planks', null], 'stone_pickaxe'],
    [['stone', 'stone', null, 'stone', 'planks', null, null, 'planks', null], 'stone_axe'],
    [['planks', null, null, 'birch_planks', null, null, 'spruce_planks', null, null], 'wooden_sword'],
    [['stone', null, null, 'stone', null, null, 'planks', null, null], 'stone_sword'],
    [['coal', null, null, 'spruce_planks', null, null, null, null, null], 'torch']
  ]) {
    context.craftingGrid.splice(0, 9, ...grid);
    assert.equal(context.getManualRecipe()?.output.type, output);
  }
  context.personalCraftingGrid.splice(0, 4, 'coal', null, 'birch_planks', null);
  assert.equal(context.getPersonalCraftingRecipe()?.output.type, 'torch');
  context.personalCraftingGrid.splice(0, 4, 'planks', null, 'planks', null);
  assert.equal(context.getPersonalCraftingRecipe(), null);
  const recipes = vm.runInContext('craftingRecipes', context);
  const cookingStationRecipe = recipes.find(entry => entry.id === 'cooking_station');
  context.craftingGrid.splice(0, 9, ...cookingStationRecipe.pattern);
  assert.equal(context.getManualRecipe().output.type, 'cooking_station');
  for (const id of ['cooking_station', 'wooden_pickaxe', 'stone_pickaxe', 'wooden_axe', 'stone_axe', 'wooden_sword', 'stone_sword', 'torch', 'coal_torch']) {
    const recipe = recipes.find(entry => entry.id === id);
    const counts = {};
    for (const type of recipe.pattern.filter(Boolean)) counts[type] = (counts[type] || 0) + 1;
    assert.deepEqual(JSON.parse(JSON.stringify(recipe.ingredients)), counts, `${id} must consume its displayed materials`);
  }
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
  const cells = [];
  const context = vm.createContext({
    renderEquipmentSlots() {}, renderInventoryPreview() {}, renderInventorySlots() {},
    backpackItems: [], backpackSlots: {}, hotbarItems: [], inventoryHotbarSlots: {},
    playerCraftGrid: {replaceChildren() { cells.length = 0; }, appendChild(cell) { cells.push(cell); }},
    personalCraftingGrid: [null, null, null, null], playerCraftOutput: output,
    document: {createElement: () => ({addEventListener() {}, setAttribute(name, value) { this[name] = value; }, querySelector() { return {}; }})},
    getPersonalCraftingRecipe: () => recipe, canStoreItems: () => true,
    itemDefinitions: {planks: {label: 'Planks'}}, drawItemIcon() {}
  });

  vm.runInContext(source.slice(source.indexOf('        function craftSlotLabel('), source.indexOf('        function refreshCraftingUI()')), context);
  vm.runInContext(source.slice(start, end), context);
  context.refreshPlayerInventoryUI();
  assert.equal(cells[0]['aria-label'], 'Crafting slot 1: empty');
  context.personalCraftingGrid[1] = 'planks';
  context.refreshPlayerInventoryUI();
  assert.equal(cells[1]['aria-label'], 'Crafting slot 2: Planks');
  context.personalCraftingGrid[1] = null;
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

test('workbench result is an empty slot or an icon with an accessible label', () => {
  const start = source.indexOf('        function refreshWorkbenchUI()');
  const end = source.indexOf("        workbenchOutput.addEventListener('click'", start);
  assert.ok(start !== -1 && end !== -1);
  const output = {
    attributes: {},
    setAttribute(name, value) { this.attributes[name] = value; },
    removeAttribute(name) { delete this.attributes[name]; },
    querySelector() { return {}; }
  };
  let recipe = null;
  const cells = [];
  const context = vm.createContext({
    workbenchOpen: true, pressWorkbenchOpen: false, renderInventorySlots() {}, backpackItems: [], workbenchBackpackSlots: {},
    cookingWorkbenchOpen: false, cookingRecipes: [],
    workbenchMain: {hidden: false}, workbenchCookingPanel: {hidden: true},
    workbenchCookingRecipes: {replaceChildren() {}, appendChild() {}},
    hotbarItems: [], workbenchHotbarSlots: {}, craftingGrid: Array(9).fill(null),
    workbenchCraftGrid: {replaceChildren() { cells.length = 0; }, appendChild(cell) { cells.push(cell); }}, workbenchOutput: output,
    document: {createElement: () => ({addEventListener() {}, setAttribute(name, value) { this[name] = value; }, querySelector() { return {}; }})},
    getManualRecipe: () => recipe, canStoreItems: () => true,
    itemDefinitions: {spruce_planks: {label: 'Spruce Planks'}}, drawItemIcon() {}
  });
  vm.runInContext(source.slice(source.indexOf('        function craftSlotLabel('), source.indexOf('        function refreshCraftingUI()')), context);
  vm.runInContext(source.slice(start, end), context);
  context.refreshWorkbenchUI();
  assert.equal(cells[0]['aria-label'], 'Crafting slot 1: empty');
  context.craftingGrid[8] = 'spruce_planks';
  context.refreshWorkbenchUI();
  assert.equal(cells[8]['aria-label'], 'Crafting slot 9: Spruce Planks');
  context.craftingGrid[8] = null;
  context.refreshWorkbenchUI();
  assert.equal(output.textContent, '');
  assert.equal(output.disabled, true);
  recipe = {output: {type: 'spruce_planks', count: 4}};
  context.refreshWorkbenchUI();
  assert.equal(output.attributes['aria-label'], 'Spruce Planks ×4');
  assert.match(output.innerHTML, /class="item-count">4</);
  assert.doesNotMatch(output.innerHTML, /Spruce Planks/);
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
