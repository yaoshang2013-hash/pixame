(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PixameCookingContent = factory();
})(globalThis, function () {
    'use strict';

    const placeablePlantBlockTypes = Object.freeze(['short_grass', 'tall_grass', 'fern']);
    const wildCropBlockTypes = Object.freeze(['wild_tomato', 'wild_cucumber', 'wild_lettuce']);
    const plantBlockTypes = Object.freeze([...placeablePlantBlockTypes, ...wildCropBlockTypes]);
    const harvestItemTypes = Object.freeze(['wheat', 'tomato', 'cucumber', 'lettuce']);
    const cookingStationType = 'cooking_station';
    const blockTypes = Object.freeze([cookingStationType]);
    const foodDefinitions = Object.freeze({
        garden_salad: Object.freeze({label: 'Garden Salad', color: '#67a64c'}),
        leafy_salad: Object.freeze({label: 'Leafy Salad', color: '#8fbd50'}),
        tomato_soup: Object.freeze({label: 'Tomato Soup', color: '#d94d3b'}),
        flatbread: Object.freeze({label: 'Flatbread', color: '#d7ad62'})
    });
    const recipes = Object.freeze([
        Object.freeze({
            id: 'garden_salad', label: foodDefinitions.garden_salad.label,
            ingredients: Object.freeze({tomato: 1, cucumber: 1}),
            output: Object.freeze({type: 'garden_salad', count: 1}),
            pattern: Object.freeze(['tomato', 'cucumber'])
        }),
        Object.freeze({
            id: 'leafy_salad', label: foodDefinitions.leafy_salad.label,
            ingredients: Object.freeze({lettuce: 1, tomato: 1, cucumber: 1}),
            output: Object.freeze({type: 'leafy_salad', count: 1}),
            pattern: Object.freeze(['lettuce', 'tomato', 'cucumber'])
        }),
        Object.freeze({
            id: 'tomato_soup', label: foodDefinitions.tomato_soup.label,
            ingredients: Object.freeze({tomato: 2, wheat: 1}),
            output: Object.freeze({type: 'tomato_soup', count: 1}),
            pattern: Object.freeze(['tomato', 'wheat', 'tomato'])
        }),
        Object.freeze({
            id: 'flatbread', label: foodDefinitions.flatbread.label,
            ingredients: Object.freeze({wheat: 2}),
            output: Object.freeze({type: 'flatbread', count: 1}),
            pattern: Object.freeze(['wheat', 'wheat'])
        })
    ]);
    const itemTypes = Object.freeze([
        ...harvestItemTypes, cookingStationType, ...Object.keys(foodDefinitions)
    ]);
    const plantBlockTypeSet = new Set(plantBlockTypes);

    function guaranteedDrop(type) {
        if (type === 'wild_tomato') return 'tomato';
        if (type === 'wild_cucumber') return 'cucumber';
        if (type === 'wild_lettuce') return 'lettuce';
        return null;
    }

    function harvestDrop(type, roll) {
        const crop = guaranteedDrop(type);
        if (crop) return crop;
        if (placeablePlantBlockTypes.includes(type) && roll < 0.1) return 'wheat';
        return null;
    }

    return {
        plantBlockTypes, placeablePlantBlockTypes, harvestItemTypes,
        cookingStationType, blockTypes, foodDefinitions, recipes, itemTypes,
        isPlantBlock: type => plantBlockTypeSet.has(type), guaranteedDrop, harvestDrop
    };
});
