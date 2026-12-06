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
        if (field <= 0.43) return null;
        const radius = 2 + Math.floor(Math.max(0, Math.min(1, (field - 0.52) / 0.3)) * 4);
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
        for (let pass = 0; pass < 2; pass++) {
            const extraMine = pass === 1;
            const gridSize = extraMine ? 40 : 72;
            const gridX = Math.floor(x / gridSize), gridZ = Math.floor(z / gridSize);
            const salt = seed + (extraMine ? 1100 : 500);
            const margin = extraMine ? 8 : 12;
            const span = gridSize - margin * 2;
            for (let gx = gridX - 1; gx <= gridX + 1; gx++) {
                for (let gz = gridZ - 1; gz <= gridZ + 1; gz++) {
                    const occurrence = hash(gx, gz, salt + 10);
                    if (occurrence >= (extraMine ? 0.9 : 0.85)) continue;
                    const anchorX = gx * gridSize + margin + Math.floor(hash(gx, gz, salt + 11) * span);
                    const anchorZ = gz * gridSize + margin + Math.floor(hash(gx, gz, salt + 12) * span);
                    const alongX = hash(gx, gz, salt + 13) < 0.5;
                    const along = alongX ? x - anchorX : z - anchorZ;
                    const mine = extraMine || hash(gx, gz, salt + 15) < 0.6;
                    const halfLength = mine ? 18 + Math.floor(hash(gx, gz, salt + 16) * 8)
                        : 32 + Math.floor(hash(gx, gz, salt + 16) * 16);
                    if (Math.abs(along) > halfLength) continue;
                    const bend = Math.sin(along * 0.07 + hash(gx, gz, salt + 14) * 6) * (mine ? 2 : 4) +
                        (mine ? 0 : (noise(along / 18, gx + gz, salt + 20) - 0.5) * 6);
                    const across = (alongX ? z - anchorZ : x - anchorX) - Math.round(bend);
                    const baseRadius = 2 + Math.floor(hash(gx, gz, salt + 17) * 4);
                    const radius = mine ? 1 : Math.max(1, Math.round(baseRadius *
                        Math.min(1, (halfLength - Math.abs(along) + 2) / 8) *
                        (0.7 + 0.55 * noise(x / 10, z / 10, seed + 518))));
                    if (Math.abs(across) > radius) continue;
                    const terrain = terrainAt(anchorX, anchorZ);
                    if (terrain.isWater || terrain.height < 16 || terrain.mountainness < 0.18) continue;
                    const slope = mine
                        ? Math.round((noise(anchorX / 24, anchorZ / 24, salt + 19) - 0.5) * 4)
                        : Math.round((noise(x / 24, z / 24, salt + 19) - 0.5) * 12);
                    const direction = hash(gx, gz, salt + 18) < 0.5 ? -1 : 1;
                    const descent = mine ? Math.floor((halfLength + along * direction) / 3) : 0;
                    const baseFloor = Math.max(2, Math.floor(terrain.height * (mine ? 0.65 : 0.5)) + slope - descent);
                    const edge = mine ? 0 : Math.abs(across) / (radius + 0.5);
                    const floor = baseFloor + (mine ? 0 : Math.round(edge * edge * 2));
                    const roofVariation = mine ? 0 : Math.round((noise(x / 12, z / 12, salt + 21) - 0.5) * 3);
                    let ceiling = mine ? floor + 2 : Math.max(floor + 2,
                        baseFloor + 3 + Math.round(Math.sqrt(1 - edge * edge) * radius * 1.4) + roofVariation);
                    const surfaceHeight = !mine ? terrainAt(x, z).height : Infinity;
                    if (!mine && surfaceHeight <= ceiling + 2) {
                        if (Math.abs(across) > 1) continue;
                        // Keep newly added caves from exposing long surface trenches.
                        if (occurrence >= 0.7 && surfaceHeight <= floor + 3) continue;
                        ceiling = Math.min(ceiling, Math.max(floor + 2, surfaceHeight - 2));
                    }
                    const frame = mine && (along + halfLength) % 6 === 0;
                    const support = frame && Math.abs(across) === 1;
                    return {floor, ceiling, mine, support, beam: frame && !support};
                }
            }
        }
        return null;
    }

    return {sample, contains, mountainProfile, surfacePitDepth};
});
