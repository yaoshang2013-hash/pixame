const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const cookingContent = require('../cooking-content.js');
const gameSource = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');

test('wild vegetables drop food while grass has a ten-percent wheat chance', () => {
  assert.deepEqual(cookingContent.plantBlockTypes,
    ['short_grass', 'tall_grass', 'fern', 'wild_tomato', 'wild_cucumber', 'wild_lettuce']);
  assert.equal(cookingContent.harvestDrop('fern', 0.09), 'wheat');
  assert.equal(cookingContent.harvestDrop('tall_grass', 0.1), null);
  assert.equal(cookingContent.guaranteedDrop('wild_tomato'), 'tomato');
  assert.equal(cookingContent.harvestDrop('wild_tomato', 0.8), 'tomato');
  assert.equal(cookingContent.guaranteedDrop('wild_cucumber'), 'cucumber');
  assert.equal(cookingContent.harvestDrop('wild_lettuce', 0.9), 'lettuce');
  assert.equal(cookingContent.harvestDrop('stone', 0), null);
});

test('cooking recipes have matching ingredients, stay at the cooking station, and use saveable items', () => {
  assert.deepEqual(cookingContent.blockTypes, ['cooking_station']);
  assert.deepEqual(cookingContent.itemTypes, [
    'wheat', 'tomato', 'cucumber', 'lettuce', 'cooking_station', 'garden_salad', 'leafy_salad', 'tomato_soup', 'flatbread'
  ]);
  assert.deepEqual(cookingContent.recipes.find(recipe => recipe.id === 'leafy_salad').ingredients,
    {lettuce: 1, tomato: 1, cucumber: 1});
  for (const recipe of cookingContent.recipes) {
    const patternCounts = {};
    for (const type of recipe.pattern) patternCounts[type] = (patternCounts[type] || 0) + 1;
    assert.deepEqual(patternCounts, recipe.ingredients, recipe.id);
    assert.ok(!('effects' in recipe));
  }

  const start = gameSource.indexOf('        function normalizedGrid(');
  const end = gameSource.indexOf('        function collectManualCraft(', start);
  assert.ok(start !== -1 && end !== -1);
  const context = vm.createContext({
    craftingGrid: Array(9).fill(null), plankTypes: ['planks'],
    craftingRecipes: [], cookingRecipes: cookingContent.recipes,
    pressRecipe: {pattern: []}
  });
  vm.runInContext(gameSource.slice(start, end), context);
  for (const recipe of cookingContent.recipes) {
    context.craftingGrid.fill(null);
    recipe.pattern.forEach((type, index) => { context.craftingGrid[index] = type; });
    assert.equal(context.getManualRecipe(), null);
    assert.equal(context.getManualRecipe(false, true).output.type, recipe.output.type);
  }
});
