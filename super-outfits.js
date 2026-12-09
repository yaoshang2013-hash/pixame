(function (root, factory) {
  const outfits = factory();
  if (typeof module === 'object' && module.exports) module.exports = outfits;
  else root.PixameSuperOutfits = outfits;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const key = 'pixame.super-outfits.v1';
  const models = Object.freeze({none: 'USE PLAYER SKIN', robot: 'STAR ROBOT', fox: 'EMBER FOX',
    guardian: 'GROVE GUARDIAN', frost: 'FROST KNIGHT', comet: 'COMET MAGE'});
  const accessories = Object.freeze({none: 'NO ACCESSORY', wings: 'SKY WINGS', bunny: 'BUNNY EARS'});
  const valid = value => value && typeof value === 'object' && !Array.isArray(value) &&
    typeof value.model === 'string' && Object.hasOwn(models, value.model) &&
    typeof value.accessory === 'string' && Object.hasOwn(accessories, value.accessory);
  return {
    models, accessories, valid,
    defaults: () => ({model: 'none', accessory: 'none'}),
    selected(storage) {
      const raw = storage.getItem(key);
      if (raw === null) return this.defaults();
      const value = JSON.parse(raw);
      if (!valid(value)) throw new Error('Invalid saved super outfit.');
      return {model: value.model, accessory: value.accessory};
    },
    select(storage, value) {
      if (!valid(value)) throw new Error('Unknown super outfit.');
      storage.setItem(key, JSON.stringify({model: value.model, accessory: value.accessory}));
    }
  };
});
