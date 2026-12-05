(function (root, factory) {
  const equipment = factory();
  if (typeof module === 'object' && module.exports) module.exports = equipment;
  else root.PixameEquipment = equipment;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const slots = ['helmet', 'chestplate', 'leggings', 'boots'];
  const materials = {
    iron: { ingredient: 'iron_ingot', color: '#c9d1d1', defense: [2, 6, 5, 2] },
    gold: { ingredient: 'gold_ingot', color: '#e5b72d', defense: [2, 5, 3, 1] },
    diamond: { ingredient: 'diamond', color: '#51d6d2', defense: [3, 8, 6, 3] }
  };
  const patterns = [
    [1, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 0, 1, 1, 0, 1],
    [1, 0, 1, 1, 0, 1]
  ];
  const definitions = {};
  const recipes = [];
  for (const [material, details] of Object.entries(materials)) {
    slots.forEach((slot, index) => {
      const type = `${material}_${slot}`;
      const label = `${material[0].toUpperCase()}${material.slice(1)} ${slot[0].toUpperCase()}${slot.slice(1)}`;
      definitions[type] = { label, color: details.color, slot: index, defense: details.defense[index] };
      const pattern = patterns[index].map(value => value ? details.ingredient : null);
      recipes.push({
        id: type, label, pattern,
        ingredients: { [details.ingredient]: pattern.filter(Boolean).length },
        output: { type, count: 1 }
      });
    });
  }
  function validEquipment(value) {
    return Array.isArray(value) && value.length === slots.length &&
      value.every((item, index) => item === null ||
        item && item.count === 1 && Object.hasOwn(definitions, item.type) && definitions[item.type].slot === index);
  }
  function defense(value) {
    return validEquipment(value) ? value.reduce((total, item) => total + (item ? definitions[item.type].defense : 0), 0) : 0;
  }
  function damage(weapon, equipped) {
    const base = weapon === 'stone_sword' ? 5 : weapon === 'wooden_sword' ? 4 : 1;
    return Math.round(base * (1 - Math.min(20, defense(equipped)) * 0.04) * 100) / 100;
  }
  return { slots, definitions, recipes, validEquipment, defense, damage };
});
