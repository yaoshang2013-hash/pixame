(function (root, factory) {
    const ruins = factory();
    if (typeof module === 'object' && module.exports) module.exports = ruins;
    else root.PixameRuins = ruins;
})(globalThis, function () {
    const chunkSize = 32;

    function blocksForChunk(chunkX, chunkZ, seed, columnAt) {
        let hash = Math.imul(chunkX, 0x1f123bb5) ^ Math.imul(chunkZ, 0x5f356495) ^ seed;
        hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d);
        hash = (hash ^ (hash >>> 15)) >>> 0;
        const site = hash % 7;
        if (site > 2) return [];
        const centerX = chunkX * chunkSize + 8 + (hash >>> 8) % 16;
        const centerZ = chunkZ * chunkSize + 8 + (hash >>> 16) % 16;
        if (centerX * centerX + centerZ * centerZ < 128 * 128) return [];
        if (site === 0) {
            const pillars = [[-2, -2, 3], [2, -2, 2], [-2, 2, 2], [2, 2, 3], [0, 0, 1]];
            const columns = pillars.map(([dx, dz]) => columnAt(centerX + dx, centerZ + dz));
            if (columns.some(column => column.isWater || column.height < 2)) return [];
            const heights = columns.map(column => column.height);
            if (Math.max(...heights) - Math.min(...heights) > 2) return [];
            const blocks = [];
            pillars.forEach(([dx, dz, height], index) => {
                for (let y = 0; y < height; y++) blocks.push([centerX + dx, heights[index] + y, centerZ + dz]);
            });
            return blocks;
        }

        const columns = new Map();
        let minHeight = Infinity, maxHeight = -Infinity;
        for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) {
            const column = columnAt(centerX + x, centerZ + z);
            if (column.isWater || column.height < 2) return [];
            columns.set(`${x},${z}`, column);
            minHeight = Math.min(minHeight, column.height);
            maxHeight = Math.max(maxHeight, column.height);
        }
        if (maxHeight - minHeight > 3) return [];

        const center = columns.get('0,0');
        const wall = center.surfaceType === 'sand' ? 'sand'
            : center.snowWeight >= 0.6 ? 'stone' : 'relic_stone';
        const rotation = (hash >>> 12) % 4;
        const blocks = new Map();
        function add(x, y, z, type = 'relic_stone') {
            for (let turn = 0; turn < rotation; turn++) [x, z] = [-z, x];
            const worldX = centerX + x, worldZ = centerZ + z;
            const key = `${worldX},${maxHeight + y},${worldZ}`;
            blocks.set(key, [worldX, maxHeight + y, worldZ, type]);
        }
        const variant = (hash >>> 5) % 4;
        if (variant === 0) {
            for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
                add(x, 0, z, Math.abs(x) === 3 || Math.abs(z) === 3 ? wall : 'planks');
                if (Math.abs(x) !== 3 && Math.abs(z) !== 3) continue;
                if (z === -3 && Math.abs(x) <= 1) continue;
                const height = 2 + ((x * x + z * z + (hash >>> 20)) % 4);
                for (let y = 1; y <= height; y++) add(x, y, z, wall);
            }
            for (let y = 1; y <= 7; y++) add(3, y, 3, 'relic_stone');
            add(3, 8, 3, 'prism_tile');
        } else if (variant === 1) {
            for (let x = -3; x <= 3; x++) for (let z = -2; z <= 2; z++) {
                add(x, 0, z, Math.abs(x) === 3 || Math.abs(z) === 2 ? wall : 'relic_stone');
            }
            for (const x of [-2, 2]) for (let y = 1; y <= 5; y++) add(x, y, 0, wall);
            for (let x = -2; x <= 2; x++) add(x, 5, 0, x === 0 ? 'prism_tile' : 'relic_stone');
            for (let y = 1; y <= 3; y++) add(0, y, 1, y === 3 ? 'prism_tile' : 'relic_stone');
        } else if (variant === 2) {
            for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) add(x, 0, z, 'planks');
            for (const [x, z, height] of [[-3,-3,4], [3,-3,3], [-3,3,5], [3,3,3]]) {
                for (let y = 1; y <= height; y++) add(x, y, z, 'wood');
            }
            for (let x = -2; x <= 2; x++) for (let y = 1; y <= 2; y++) {
                if (x !== 0 || y === 2) add(x, y, 3, wall);
            }
            for (let z = -2; z <= 2; z++) add(-3, 1, z, wall);
            for (let x = -2; x <= 1; x++) add(x, 4, 3, 'planks');
            add(1, 1, -1, 'relic_stone');
            add(1, 2, -1, 'prism_tile');
        } else {
            for (let x = -3; x <= 3; x++) for (let z = -3; z <= 3; z++) {
                if (Math.abs(x) === 3 || Math.abs(z) === 3) add(x, 0, z, wall);
            }
            for (let x = -2; x <= 2; x++) for (let z = -2; z <= 2; z++) {
                if (Math.abs(x) === 2 || Math.abs(z) === 2) {
                    add(x, 0, z, 'relic_stone');
                    if (!(x === 2 && z === 0)) add(x, 1, z, wall);
                }
            }
            for (const x of [-2, 2]) for (let y = 2; y <= 5; y++) add(x, y, 0, 'wood');
            for (let x = -2; x <= 2; x++) add(x, 5, 0, x === 0 ? 'prism_tile' : 'wood');
            add(0, 0, 0, 'prism_tile');
        }
        if (variant === 0 || variant === 2) {
            for (let distance = 1; distance <= 3; distance++) {
                let x = 0, z = -3 - distance;
                for (let turn = 0; turn < rotation; turn++) [x, z] = [-z, x];
                const column = columnAt(centerX + x, centerZ + z);
                if (column.isWater || column.height < maxHeight - 3 || column.height > maxHeight + 1) return [];
                columns.set(`${x},${z}`, column);
                if (maxHeight - distance >= column.height) add(0, -distance, -3 - distance, wall);
            }
        }
        for (const [, [worldX, blockY, worldZ]] of Array.from(blocks)) {
            const x = worldX - centerX, z = worldZ - centerZ;
            const height = columns.get(`${x},${z}`).height;
            for (let y = height; y < Math.min(maxHeight, blockY); y++) {
                const key = `${worldX},${y},${worldZ}`;
                if (!blocks.has(key)) blocks.set(key, [worldX, y, worldZ, wall]);
            }
        }
        return Array.from(blocks.values());
    }

    return {blocksForChunk};
});
