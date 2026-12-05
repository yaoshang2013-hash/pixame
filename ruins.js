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
        if (hash % 7 !== 0) return [];
        const centerX = chunkX * chunkSize + 8 + (hash >>> 8) % 16;
        const centerZ = chunkZ * chunkSize + 8 + (hash >>> 16) % 16;
        if (centerX * centerX + centerZ * centerZ < 128 * 128) return [];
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

    return {blocksForChunk};
});
