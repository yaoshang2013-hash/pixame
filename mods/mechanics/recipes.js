(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PixameMechanicalRecipes = factory();
})(globalThis, function () {
    'use strict';

    const press = {id: 'galvanized_iron_ingot', label: 'Galvanized Iron Ingot',
        ingredients: {iron_nugget: 2, zinc_nugget: 2}, output: {type: 'galvanized_iron_ingot', count: 2},
        pattern: ['iron_nugget', 'zinc_nugget', 'zinc_nugget', 'iron_nugget']};

    const crafting = [
        {id: 'press_table', label: 'Press Workbench', ingredients: {planks: 4, iron_ingot: 1, zinc_ingot: 1, stone: 3}, output: {type: 'press_table', count: 1}, pattern: ['planks', 'iron_ingot', 'planks', 'planks', 'zinc_ingot', 'planks', 'stone', 'stone', 'stone']},
        ...['iron', 'zinc'].flatMap(material => [
            {id: `${material}_nugget`, label: `${material === 'iron' ? 'Iron' : 'Zinc'} Nuggets`, ingredients: {[`${material}_ingot`]: 1}, output: {type: `${material}_nugget`, count: 9}, pattern: [`${material}_ingot`]},
            {id: `${material}_ingot`, label: `${material === 'iron' ? 'Iron' : 'Zinc'} Ingot`, ingredients: {[`${material}_nugget`]: 9}, output: {type: `${material}_ingot`, count: 1}, pattern: Array(9).fill(`${material}_nugget`)}
        ]),
        {id: 'shaft', label: 'Shaft', ingredients: {galvanized_iron_ingot: 2}, output: {type: 'shaft', count: 4}, pattern: ['galvanized_iron_ingot', 'galvanized_iron_ingot'], patternWidth: 1},
        {id: 'turn_crank', label: 'Turn Crank', ingredients: {shaft: 1, planks: 2}, output: {type: 'turn_crank', count: 1}, pattern: ['shaft', 'planks', null, 'planks']},
        {id: 'small_gear', label: 'Small Gear', ingredients: {shaft: 1, planks: 4}, output: {type: 'small_gear', count: 1}, pattern: [null, 'planks', null, 'planks', 'shaft', 'planks', null, 'planks', null]},
        {id: 'large_gear', label: 'Large Gear', ingredients: {small_gear: 1, planks: 4}, output: {type: 'large_gear', count: 1}, pattern: [null, 'planks', null, 'planks', 'small_gear', 'planks', null, 'planks', null]}
    ];

    return {press, crafting};
});
