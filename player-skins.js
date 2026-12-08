(function (root, factory) {
  const skins = factory();
  if (typeof module === 'object' && module.exports) module.exports = skins;
  else root.PixameSkins = skins;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const catalog = Object.freeze({
    classic: {name: 'CLASSIC', path: '/player_texture.png'},
    frost: {name: 'FROST EXPLORER', path: '/assets/skins/frost.png'},
    mechanic: {name: 'MECHANIC', path: '/assets/skins/mechanic.png'},
    ranger: {name: 'FOREST RANGER', path: '/assets/skins/ranger.png'},
    ember: {name: 'EMBER ADVENTURER', path: '/assets/skins/ember.png'}
  });
  const settingsKey = 'pixame.settings.v1';
  const packagesKey = 'pixame.skin-packages.v1';
  const custom = id => typeof id === 'string' && /^custom-[a-f0-9]{64}$/.test(id);
  const valid = id => typeof id === 'string' && (Object.hasOwn(catalog, id) || custom(id));
  const validPixels = pixels => typeof pixels === 'string' &&
    /^[A-Za-z0-9+/]{21846}==$/.test(pixels);
  function readSettings(storage) {
    const raw = storage.getItem(settingsKey);
    if (raw === null) return {};
    const settings = JSON.parse(raw);
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      throw new Error('Invalid saved game settings.');
    }
    return settings;
  }
  function readPackages(storage) {
    const raw = storage.getItem(packagesKey);
    if (raw === null) {
      const {skin} = readSettings(storage);
      if (skin !== undefined && !Object.hasOwn(catalog, skin)) throw new Error('Unknown saved player skin.');
      return {selected: skin || 'classic', packages: []};
    }
    const state = JSON.parse(raw);
    if (!state || typeof state !== 'object' || Array.isArray(state) || !valid(state.selected) ||
        !Array.isArray(state.packages) || state.packages.length > 10 ||
        !state.packages.every(pack => pack && custom(pack.id) && typeof pack.name === 'string' &&
          pack.name.length >= 1 && pack.name.length <= 32 && !/[\u0000-\u001f\u007f]/.test(pack.name) &&
          validPixels(pack.pixels)) ||
        new Set(state.packages.map(pack => pack.id)).size !== state.packages.length ||
        (custom(state.selected) && !state.packages.some(pack => pack.id === state.selected))) {
      throw new Error('Invalid saved skin packages.');
    }
    return state;
  }
  function writePackages(storage, state) {
    storage.setItem(packagesKey, JSON.stringify(state));
  }
  return {
    catalog,
    custom, valid, validPixels,
    selected(storage) {
      return readPackages(storage).selected;
    },
    select(storage, id) {
      if (!valid(id)) throw new Error('Unknown player skin.');
      const state = readPackages(storage);
      if (custom(id) && !state.packages.some(pack => pack.id === id)) throw new Error('Skin package is not loaded.');
      state.selected = id;
      writePackages(storage, state);
    },
    packages(storage) {
      return readPackages(storage).packages;
    },
    install(storage, pack) {
      const state = readPackages(storage);
      if (!pack || !custom(pack.id) || typeof pack.name !== 'string' || pack.name.length < 1 ||
          pack.name.length > 32 || /[\u0000-\u001f\u007f]/.test(pack.name) || !validPixels(pack.pixels)) {
        throw new Error('Invalid skin package.');
      }
      if (state.packages.some(item => item.id === pack.id)) throw new Error('This skin is already loaded.');
      if (state.packages.length >= 10) throw new Error('At most 10 skin packages can be loaded.');
      state.packages.push({id: pack.id, name: pack.name, pixels: pack.pixels});
      writePackages(storage, state);
    },
    uninstall(storage, id) {
      const state = readPackages(storage);
      const index = state.packages.findIndex(pack => pack.id === id);
      if (index < 0) throw new Error('Skin package is not loaded.');
      state.packages.splice(index, 1);
      if (state.selected === id) state.selected = 'classic';
      writePackages(storage, state);
    }
  };
});
