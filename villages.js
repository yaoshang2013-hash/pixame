(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PixameVillages = factory();
})(globalThis, function () {
    const regionSize = 128;
    const chunkSize = 32;
    const villageRadius = 30;

    function hash(x, z, seed) {
        let value = Math.imul(x, 0x1f123bb5) ^ Math.imul(z, 0x5f356495) ^ seed;
        value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
        value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
        return (value ^ (value >>> 16)) >>> 0;
    }

    function create(seed, columnAt) {
        const cache = new Map();
        function villageAt(regionX, regionZ) {
            const key = `${regionX},${regionZ}`;
            if (cache.has(key)) return cache.get(key);
            const value = generate(regionX, regionZ);
            if (cache.size >= 64) cache.delete(cache.keys().next().value);
            cache.set(key, value);
            return value;
        }

        function generate(regionX, regionZ) {
            const random = salt => hash(regionX, regionZ, seed + salt);
            if (random(6000) % 4 !== 1) return null;
            const centerX = regionX * regionSize + 48 + random(6001) % 33;
            const centerZ = regionZ * regionSize + 48 + random(6002) % 33;
            if (centerX * centerX + centerZ * centerZ < 128 * 128) return null;
            const columns = new Map();
            function column(x, z) {
                const key = `${x},${z}`;
                if (!columns.has(key)) columns.set(key, columnAt(centerX + x, centerZ + z));
                return columns.get(key);
            }
            const center = column(0, 0);
            if (center.isWater || center.height < 2) return null;
            const biome = center.biome === 'transition' ? center.treeSpecies || 'plains' : center.biome;
            const wood = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak'].includes(center.treeSpecies)
                ? `${center.treeSpecies}_wood` : 'wood';
            const planks = wood === 'wood' ? 'planks' : wood.replace('_wood', '_planks');
            const wall = center.surfaceType === 'sand' ? 'sand' : planks;
            const foundation = center.surfaceType === 'sand' ? 'sand' : 'stone';
            const blocks = new Map();
            function add(x, y, z, type) {
                blocks.set(`${x},${y},${z}`, [centerX + x, y, centerZ + z, type]);
            }
            function pave(x, z, top, height) {
                const ground = column(x, z).height;
                for (let y = ground; y <= height; y++) add(x, y, z, y === height ? top : foundation);
            }
            const cell = (x, z) => `${x},${z}`;
            const withinVillage = (x, z) => Math.abs(x) <= villageRadius && Math.abs(z) <= villageRadius;
            const dry = (x, z) => withinVillage(x, z) && !column(x, z).isWater && column(x, z).height >= 2;
            const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
            const occupied = new Set();
            const houses = [];
            const requestedHouses = 3 + random(6003) % 13;
            let draw = 6200;

            function reachableCells(blocked) {
                const clear = (x, z) => {
                    let lowest = Infinity, highest = -Infinity;
                    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                        if (!dry(x + dx, z + dz) || blocked.has(cell(x + dx, z + dz))) return false;
                        const height = column(x + dx, z + dz).height;
                        lowest = Math.min(lowest, height);
                        highest = Math.max(highest, height);
                    }
                    return highest - lowest <= 1;
                };
                const seen = new Map();
                if (!clear(0, 0)) return seen;
                seen.set(cell(0, 0), null);
                const queue = [[0, 0]];
                for (let index = 0; index < queue.length; index++) {
                    const [x, z] = queue[index];
                    for (const [dx, dz] of directions) {
                        const nx = x + dx, nz = z + dz, key = cell(nx, nz);
                        if (seen.has(key) || !clear(nx, nz) ||
                            Math.abs(column(nx, nz).height - column(x, z).height) > 1) continue;
                        seen.set(key, cell(x, z));
                        queue.push([nx, nz]);
                    }
                }
                return seen;
            }

            for (let attempt = 0; attempt < 2000 && houses.length < requestedHouses; attempt++) {
                const style = random(draw++) % 3;
                const halfX = style === 1 ? 3 : 2;
                const halfZ = style === 2 ? 3 : 2;
                const x = random(draw++) % (55 - halfX * 2) - (27 - halfX);
                const z = random(draw++) % (55 - halfZ * 2) - (27 - halfZ);
                const facing = random(draw++) % directions.length;
                const [dx, dz] = directions[facing];
                const doorX = x + dx * halfX, doorZ = z + dz * halfZ;
                const entranceX = doorX + dx, entranceZ = doorZ + dz;
                const landingX = entranceX + dx, landingZ = entranceZ + dz;
                if (!dry(landingX, landingZ)) continue;
                if (houses.some(house => Math.abs(x - house.x) <= halfX + house.halfX + 4 &&
                    Math.abs(z - house.z) <= halfZ + house.halfZ + 4)) continue;
                const footprint = [];
                let minHeight = Infinity, height = -Infinity;
                for (let bx = x - halfX; bx <= x + halfX; bx++) {
                    for (let bz = z - halfZ; bz <= z + halfZ; bz++) {
                        if (!dry(bx, bz)) { minHeight = -Infinity; break; }
                        minHeight = Math.min(minHeight, column(bx, bz).height);
                        height = Math.max(height, column(bx, bz).height);
                        footprint.push(cell(bx, bz));
                    }
                }
                if (!Number.isFinite(minHeight) || height - minHeight > 3 ||
                    Math.abs(height - column(landingX, landingZ).height) > 1) continue;
                let entranceClear = true;
                for (let offset = -1; offset <= 1; offset++) {
                    const ex = entranceX + dz * offset, ez = entranceZ + dx * offset;
                    if (!dry(ex, ez) || column(ex, ez).height > height ||
                        height - column(ex, ez).height > 1 ||
                        !dry(landingX + dz * offset, landingZ + dx * offset) ||
                        Math.abs(height - column(landingX + dz * offset, landingZ + dx * offset).height) > 1) entranceClear = false;
                }
                if (!entranceClear || footprint.some(key => {
                    const [bx, bz] = key.split(',').map(Number);
                    return Math.abs(bx) <= 1 && Math.abs(bz) <= 1;
                })) continue;
                for (const key of footprint) occupied.add(key);
                houses.push({x, z, halfX, halfZ, style, facing, doorX, doorZ,
                    entranceX, entranceZ, landingX, landingZ, height, footprint});
            }
            let paths = reachableCells(occupied);
            for (let i = houses.length - 1; i >= 0; i--) {
                if (paths.has(cell(houses[i].landingX, houses[i].landingZ))) continue;
                for (const key of houses[i].footprint) occupied.delete(key);
                houses.splice(i, 1);
            }
            if (houses.length < 3) return null;
            paths = reachableCells(occupied);
            const roads = new Map();
            const roadCenters = new Set();
            for (const house of houses) {
                let key = cell(house.landingX, house.landingZ);
                while (key !== null) {
                    if (roadCenters.has(key)) break;
                    roadCenters.add(key);
                    const [x, z] = key.split(',').map(Number);
                    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
                        const rx = x + dx, rz = z + dz;
                        roads.set(cell(rx, rz), column(rx, rz).height);
                    }
                    key = paths.get(key);
                }
            }
            for (const house of houses) {
                const [dx, dz] = directions[house.facing];
                for (let offset = -1; offset <= 1; offset++) {
                    roads.set(cell(house.entranceX + dz * offset, house.entranceZ + dx * offset), house.height);
                }
            }
            for (const [key, height] of roads) {
                const [x, z] = key.split(',').map(Number);
                pave(x, z, 'dirt', height);
            }
            const villagers = [], chests = [];
            for (const [i, house] of houses.entries()) {
                const {x, z, halfX, halfZ, style, doorX, doorZ, entranceX, entranceZ, height} = house;
                for (let dx = -halfX; dx <= halfX; dx++) for (let dz = -halfZ; dz <= halfZ; dz++) {
                    pave(x + dx, z + dz, planks, height);
                    for (let dy = 1; dy <= 3; dy++) {
                        if (Math.abs(dx) !== halfX && Math.abs(dz) !== halfZ) continue;
                        if (x + dx === doorX && z + dz === doorZ && dy <= 2) continue;
                        const corner = Math.abs(dx) === halfX && Math.abs(dz) === halfZ;
                        const window = dy === 2 && ((Math.abs(dx) === halfX && dz === 0) ||
                            (dx === 0 && Math.abs(dz) === halfZ));
                        if (!window) add(x + dx, height + dy, z + dz, corner ? wood : wall);
                    }
                    add(x + dx, height + 4, z + dz, planks);
                    const ridgeDistance = style === 2 ? Math.abs(dz) : Math.abs(dx);
                    const ridgeHalf = style === 2 ? halfZ : halfX;
                    if (style !== 0 && ridgeDistance < ridgeHalf) {
                        add(x + dx, height + 5, z + dz, planks);
                        if (ridgeDistance === 0) add(x + dx, height + 6, z + dz, wood);
                    }
                }
                villagers.push({id: `${keyFor(regionX, regionZ)}:${i}`, x: centerX + entranceX + 0.5,
                    y: height + 1, z: centerZ + entranceZ + 0.5});
                if (i < 3) chests.push({id: `${keyFor(regionX, regionZ)}:${i}`, x: centerX + x + 1,
                    y: height + 1, z: centerZ + z + 1});
            }
            return {id: keyFor(regionX, regionZ), centerX, centerZ, height: center.height, biome,
                houseCount: houses.length, houses: houses.map(({footprint, ...house}) => house),
                roadCenters: Array.from(roadCenters, key => {
                    const [x, z] = key.split(',').map(Number);
                    return {x: centerX + x, y: roads.get(key) + 1, z: centerZ + z};
                }),
                blocks: Array.from(blocks.values()), villagers, chests};
        }

        function keyFor(x, z) { return `${x},${z}`; }

        function forChunk(chunkX, chunkZ) {
            const minX = chunkX * chunkSize, minZ = chunkZ * chunkSize;
            const village = villageAt(Math.floor((minX + chunkSize / 2) / regionSize),
                Math.floor((minZ + chunkSize / 2) / regionSize));
            if (!village) return {blocks: [], villagers: [], chests: []};
            const inChunk = (x, z) => x >= minX && x < minX + chunkSize && z >= minZ && z < minZ + chunkSize;
            return {
                village,
                blocks: village.blocks.filter(([x, , z]) => inChunk(x, z)),
                villagers: village.villagers.filter(item => inChunk(item.x, item.z)),
                chests: village.chests.filter(item => inChunk(item.x, item.z))
            };
        }
        return {villageAt, forChunk};
    }
    return {create, villageRadius, regionSize};
});
