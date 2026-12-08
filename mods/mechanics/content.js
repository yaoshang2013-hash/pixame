(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PixameMechanicalContent = factory();
})(globalThis, function () {
    'use strict';

    const componentTypes = ['shaft', 'turn_crank', 'small_gear', 'large_gear'];
    const blockTypes = ['zinc_ore', 'press_table', ...componentTypes];
    const itemTypes = ['zinc_ingot', 'iron_nugget', 'zinc_nugget', 'galvanized_iron_ingot'];
    const smeltResults = {zinc_ore: 'zinc_ingot'};

    return {componentTypes, blockTypes, itemTypes, smeltResults};
});
