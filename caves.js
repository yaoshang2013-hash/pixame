(function (root, factory) {
    const caves = factory();
    if (typeof module === 'object' && module.exports) module.exports = caves;
    else root.PixameCaves = caves;
})(globalThis, function () {
    function hash(x, z, seed) {
        let value = Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ seed;
        value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
        value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
        return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
    }

    function noise(x, z, seed) {
        const ix = Math.floor(x), iz = Math.floor(z);
        const fx = x - ix, fz = z - iz;
        const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
        const a = hash(ix, iz, seed) * (1 - u) + hash(ix + 1, iz, seed) * u;
        const b = hash(ix, iz + 1, seed) * (1 - u) + hash(ix + 1, iz + 1, seed) * u;
        return a * (1 - v) + b * v;
    }

    function caveShape(x, z, seed) {
        const field = noise(x / 38, z / 38, seed + 400) * 0.7 +
            noise(x / 14, z / 14, seed + 401) * 0.3;
        if (field <= 0.52) return null;
        const radius = 2 + Math.floor(Math.min(1, (field - 0.52) / 0.3) * 4);
        const center = -17 + Math.round((noise(x / 33, z / 33, seed + 402) - 0.5) * 15);
        const crevice = Math.abs(noise(x / 24, z / 24, seed + 408) - 0.5);
        const ravineDepth = crevice < 0.045 ? Math.round((1 - crevice / 0.045) * 9) : 0;
        const floor = Math.max(-30, center - radius - ravineDepth);
        const ceiling = Math.min(-5, center + radius + Math.round(noise(x / 12, z / 12, seed + 409) * 3));
        return { floor, ceiling };
    }

    function sample(x, z, seed, climate) {
        const shape = caveShape(x, z, seed);
        if (!shape) return null;
        const gridX = Math.floor(x / 24), gridZ = Math.floor(z / 24);
        const anchorX = gridX * 24 + 3 + Math.floor(hash(gridX, gridZ, seed + 404) * 17);
        const anchorZ = gridZ * 24 + 3 + Math.floor(hash(gridX, gridZ, seed + 405) * 17);
        const offsets = hash(gridX, gridZ, seed + 406) < 0.5
            ? [[0, 0], [1, 0], [0, 1]]
            : [[0, 0], [1, 0], [0, 1], [1, 1]];
        let water = false;
        if (hash(gridX, gridZ, seed + 407) < 0.6 && offsets.some(([dx, dz]) => x === anchorX + dx && z === anchorZ + dz)) {
            water = offsets.every(([dx, dz]) => {
                const neighbor = caveShape(anchorX + dx, anchorZ + dz, seed);
                return neighbor && neighbor.floor === shape.floor && neighbor.floor > -30;
            });
        }
        const biome = climate.temperature <= 0.25 || climate.region.temperature <= 0.25 ? 'ice'
            : noise(x / 100, z / 100, seed + 403) > 0.5 ? 'fungal' : 'moss';
        return { floor: shape.floor - (water ? 1 : 0), ceiling: shape.ceiling, biome, water };
    }

    function contains(profile, y) {
        return !!profile && y >= profile.floor && y <= profile.ceiling;
    }

    function surfacePitDepth(x, z, seed) {
        const size = 40;
        const gx = Math.floor(x / size), gz = Math.floor(z / size);
        if (hash(gx, gz, seed + 500) >= 0.26) return 0;
        const centerX = gx * size + 8 + Math.floor(hash(gx, gz, seed + 501) * 24);
        const centerZ = gz * size + 8 + Math.floor(hash(gx, gz, seed + 502) * 24);
        const radius = 3 + Math.floor(hash(gx, gz, seed + 503) * 3);
        const distance = Math.hypot(x - centerX, z - centerZ);
        if (distance >= radius) return 0;
        const depth = 3 + Math.floor(hash(gx, gz, seed + 504) * 5);
        return depth * (1 - distance / radius);
    }

    function mountainProfile(x, z, seed, terrainAt) {
        const gridSize = 72;
        const gridX = Math.floor(x / gridSize), gridZ = Math.floor(z / gridSize);
        for (let gx = gridX - 1; gx <= gridX + 1; gx++) {
            for (let gz = gridZ - 1; gz <= gridZ + 1; gz++) {
                if (hash(gx, gz, seed + 510) >= 0.7) continue;
                const anchorX = gx * gridSize + 12 + Math.floor(hash(gx, gz, seed + 511) * 48);
                const anchorZ = gz * gridSize + 12 + Math.floor(hash(gx, gz, seed + 512) * 48);
                const alongX = hash(gx, gz, seed + 513) < 0.5;
                const along = alongX ? x - anchorX : z - anchorZ;
                const mine = hash(gx, gz, seed + 515) < 0.6;
                const across = (alongX ? z - anchorZ : x - anchorX) -
                    Math.round(Math.sin(along * 0.07 + hash(gx, gz, seed + 514) * 6) * (mine ? 2 : 4));
                const halfLength = mine ? 10 + Math.floor(hash(gx, gz, seed + 516) * 9)
                    : 32 + Math.floor(hash(gx, gz, seed + 516) * 16);
                const baseRadius = 2 + Math.floor(hash(gx, gz, seed + 517) * 4);
                const radius = mine ? 1 : Math.max(1, Math.round(baseRadius *
                    Math.min(1, (halfLength - Math.abs(along) + 2) / 8) *
                    (0.7 + 0.55 * noise(x / 10, z / 10, seed + 518))));
                if (Math.abs(along) > halfLength || Math.abs(across) > radius) continue;
                const terrain = terrainAt(anchorX, anchorZ);
                if (terrain.isWater || terrain.height < 16 || terrain.mountainness < 0.18) continue;
                const slope = Math.round((noise(x / 24, z / 24, seed + 519) - 0.5) * (mine ? 4 : 12));
                const floor = Math.max(2, Math.floor(terrain.height * (mine ? 0.65 : 0.5)) + slope);
                const extra = mine ? 0 : Math.floor(Math.sqrt(Math.max(0, 1 - (across / (radius + 0.5)) ** 2)) * (radius - 1));
                const ceiling = floor + (mine ? 2 : 2 + extra * 2);
                const frame = mine && (along + halfLength) % 6 === 0;
                const support = frame && Math.abs(across) === 1;
                return {floor, ceiling, mine, support, beam: frame && !support};
            }
        }
        return null;
    }

    return {sample, contains, mountainProfile, surfacePitDepth};
});
