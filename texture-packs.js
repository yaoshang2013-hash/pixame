(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PixameTexturePacks = factory();
})(globalThis, function () {
    'use strict';

    const storageKey = 'pixame.texture-pack.v1';
    const files = {
        block: new Set('andesite birch_leaves birch_log birch_log_top birch_planks bricks clay coal_ore coarse_dirt cobblestone crafting_table_front crafting_table_side crafting_table_top diamond_ore diorite dirt dirt_path_side dirt_path_top glass glass_pane_top gold_ore granite grass_block_side grass_block_side_overlay grass_block_snow grass_block_top gravel iron_ore leaf_litter mossy_cobblestone oak_leaves oak_log oak_log_top oak_planks podzol_side podzol_top sand short_grass spruce_leaves spruce_log spruce_log_top spruce_planks stone'.split(' ')),
        item: new Set('coal copper_ingot copper_nugget copper_pickaxe copper_shovel copper_sword diamond diamond_pickaxe diamond_shovel diamond_sword golden_pickaxe golden_shovel golden_sword gold_ingot gold_nugget gunpowder iron_ingot iron_nugget iron_pickaxe iron_shovel iron_sword leaf_litter netherite_ingot netherite_pickaxe netherite_shovel netherite_sword raw_copper raw_gold raw_iron redstone stick stone_pickaxe stone_shovel stone_sword sugar wooden_pickaxe wooden_shovel wooden_sword'.split(' '))
    };

    function selected(storage) {
        const value = storage.getItem(storageKey);
        if (value === null || value === 'classic') return 'classic';
        if (value === 'detailed-pixel') return value;
        throw new Error(`Unknown texture pack: ${value}`);
    }

    function select(storage, pack) {
        if (pack !== 'classic' && pack !== 'detailed-pixel') throw new Error(`Unknown texture pack: ${pack}`);
        storage.setItem(storageKey, pack);
    }

    function url(pack, kind, name) {
        if (pack !== 'classic' && pack !== 'detailed-pixel') throw new Error(`Unknown texture pack: ${pack}`);
        if (!Object.hasOwn(files, kind) || !/^[a-z0-9_]+$/.test(name)) throw new Error('Invalid texture path');
        const detailedName = kind === 'block' && name.startsWith('pixame_workbench_')
            ? name.replace('pixame_workbench_', 'crafting_table_') : name;
        if (pack === 'detailed-pixel' && files[kind].has(detailedName)) {
            return `/assets(new%20tpack)/${kind}/${detailedName}.png`;
        }
        return `/assets/textures/${kind}/${name}.png`;
    }

    return {selected, select, url};
});
