(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./biomes.js'), require('./caves.js'));
    else root.PixameTerrain = factory(root.PixameBiomes, root.PixameCaves);
})(globalThis, function (PixameBiomes, PixameCaves) {
    function create(seed) {
        let terrainSeed = seed;
        function seededTerrainRandom() {
            terrainSeed = (Math.imul(terrainSeed, 1664525) + 1013904223) >>> 0;
            return terrainSeed / 4294967296;
        }
        
        function shuffledPermutation(size) {
            const arr = Array.from({length: size}, (_, i) => i);
            for (let i = arr.length - 1; i > 0; i--) {
                const j = Math.floor(seededTerrainRandom() * (i + 1));
                [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
        }
        
        const perm = shuffledPermutation(256).concat(shuffledPermutation(256));
        function fade(t) {
            return t * t * t * (t * (t * 6 - 15) + 10);
        }
        function lerp(a, b, t) {
            return a + t * (b - a);
        }
        function grad(hash, x, y) {
            const h = hash & 7;
            const u = h < 4 ? x : y;
            const v = h < 4 ? y : x;
            return ((h & 1) ? -u : u) + ((h & 2) ? -2 * v : 2 * v);
        }
        function perlinNoise2D(x, y) {
            const X = Math.floor(x) & 255;
            const Y = Math.floor(y) & 255;
            const xf = x - Math.floor(x);
            const yf = y - Math.floor(y);
            const u = fade(xf);
            const v = fade(yf);
            const aa = perm[perm[X] + Y];
            const ab = perm[perm[X] + Y + 1];
            const ba = perm[perm[X + 1] + Y];
            const bb = perm[perm[X + 1] + Y + 1];
            const x1 = lerp(grad(aa, xf, yf), grad(ba, xf - 1, yf), u);
            const x2 = lerp(grad(ab, xf, yf - 1), grad(bb, xf - 1, yf - 1), u);
            return lerp(x1, x2, v);
        }
        function fbmNoise(x, z) {
            let total = 0;
            let amplitude = 0.5;
            let frequency = 1;
            for (let i = 0; i < 4; i++) {
                total += amplitude * perlinNoise2D(x * frequency, z * frequency);
                frequency *= 2;
                amplitude *= 0.5;
            }
            return total;
        }
        function clamp01(value) {
            return Math.max(0, Math.min(1, value));
        }
        
        function smoothstep(edge0, edge1, value) {
            const t = clamp01((value - edge0) / (edge1 - edge0));
            return t * t * (3 - 2 * t);
        }
        
        function sampleRiverField(worldX, worldZ) {
            return fbmNoise(worldX * 0.009 + 318.5, worldZ * 0.009 - 207.4);
        }
        
        function sampleTerrainColumn(worldX, worldZ) {
            const climate = PixameBiomes.sampleClimate(worldX, worldZ, seed);
            const region = climate.region;
            const baseTemperature = climate.temperature;
            const moisture = climate.moisture;
            const warmWeight = smoothstep(0.58, 0.84, baseTemperature);
            const dryWeight = 1 - smoothstep(0.3, 0.7, moisture);
            const broadDesertWeight = warmWeight * dryWeight;
            const rangeWarp = fbmNoise(worldX * 0.003 + 71.4, worldZ * 0.003 - 168.2) * 48;
            const rangeCenter = Math.sin(worldX * 0.006) * 46 + Math.sin(worldX * 0.013 + 1.1) * 16;
            const rangeOffset = worldZ + rangeWarp - rangeCenter;
            const rangeDistance = Math.abs(rangeOffset - Math.round(rangeOffset / 155) * 155);
            const rangeRegion = smoothstep(-0.22, 0.22, fbmNoise(worldX * 0.004 + 101.8, worldZ * 0.004 + 28.6));
            const mountainness = (1 - smoothstep(13, 43, rangeDistance)) * rangeRegion;
            const ridgeNoise = 1 - Math.abs(fbmNoise(worldX * 0.026 - 42.7, worldZ * 0.026 + 93.1));
            const mountainRelief = mountainness * (5 + ridgeNoise * 26) * (1 - broadDesertWeight * 0.5);
            const temperature = clamp01(baseTemperature - Math.max(0, mountainRelief - 2) * 0.045);
            const snowWeight = 1 - smoothstep(0.16, 0.48, temperature);
            const desertWeight = smoothstep(0.58, 0.84, temperature) * (1 - smoothstep(0.3, 0.7, moisture)) * (1 - snowWeight);
            const grassWeight = Math.max(0, 1 - snowWeight - desertWeight);
            const terrainNoise = fbmNoise(worldX * 0.045, worldZ * 0.045);
            const rollingHills = fbmNoise(worldX * 0.014 - 48.3, worldZ * 0.014 + 72.6);
            const hillRegion = smoothstep(-0.15, 0.12, fbmNoise(worldX * 0.004 + 211, worldZ * 0.004 - 337));
            const hillShape = smoothstep(-0.3, 0.45, rollingHills);
            const baseHeight = 4 + hillRegion * Math.max(0, 1 + hillShape * 12 + terrainNoise * 2);
            const climateHeight = baseHeight * (1 - desertWeight * 0.15) + snowWeight;
            const humidRelief = (moisture - 0.5) * 1.2 * grassWeight;
            const riverField = sampleRiverField(worldX, worldZ);
            const riverNoise = Math.abs(riverField);
            const riverClimate = smoothstep(0.3, 0.58, moisture) * (1 - snowWeight) * (1 - mountainness * 0.7);
            const riverWeight = (1 - smoothstep(0.024, 0.09, riverNoise)) * riverClimate;
            const riverBankWeight = (1 - smoothstep(0.04, 0.4, riverNoise)) *
                smoothstep(0.15, 0.35, moisture) * smoothstep(0.1, 0.25, baseTemperature);
            const canyonField = Math.abs(fbmNoise(worldX * 0.009 + 524.1, worldZ * 0.009 - 361.8));
            const extraCanyonField = Math.abs(fbmNoise(worldX * 0.009 - 217.3, worldZ * 0.009 + 836.2));
            const canyonRegion = smoothstep(-0.14, 0.2, fbmNoise(worldX * 0.003 + 17.9, worldZ * 0.003 + 392.6));
            const canyonWeight = Math.max(1 - smoothstep(0.018, 0.085, canyonField),
                1 - smoothstep(0.018, 0.085, extraCanyonField)) * canyonRegion *
                smoothstep(6, 14, climateHeight + mountainRelief);
            const undisturbedHeight = lerp(climateHeight + mountainRelief + humidRelief, 1,
                riverBankWeight * (1 - mountainness * 0.7));
            const pitDepth = PixameCaves.surfacePitDepth(worldX, worldZ, seed);
            const terrainHeight = Math.max(1, Math.round(lerp(undisturbedHeight, 2, canyonWeight) - pitDepth));
            const isWater = riverWeight > 0.54 && mountainness < 0.45 && snowWeight < 0.6;
            const height = isWater ? -1 : terrainHeight;
            const choiceValue = Math.sin(worldX * 127.1 + worldZ * 311.7 + seed) * 43758.5453;
            let choice = choiceValue - Math.floor(choiceValue);
            let vegetationRegion = region;
            for (const transition of climate.transitions) {
                choice -= transition.weight;
                if (choice < 0) { vegetationRegion = transition.region; break; }
            }
            const biome = isWater ? 'river'
                : mountainness > 0.52 ? 'mountain'
                : climate.transitions.length ? 'transition' : region.name;
            const surfaceType = vegetationRegion.name === 'desert' && biome !== 'mountain' ? 'sand' : 'grass';
            const secondaryRoll = Math.sin(worldX * 51.3 + worldZ * 97.7) * 15731.743;
            const regionTree = vegetationRegion.secondTree && secondaryRoll - Math.floor(secondaryRoll) < 0.5
                ? vegetationRegion.secondTree : vegetationRegion.tree;
            const treeSpecies = biome === 'river' ? null : biome === 'mountain' ? 'spruce' : regionTree;
            const treeDensity = biome === 'river' ? 0 : biome === 'mountain' ? 0.008 : vegetationRegion.density;
            const grassRed = 0.36 - moisture * 0.05;
            const grassGreen = 0.52 + moisture * 0.16;
            const grassBlue = 0.18 + moisture * 0.04;
            const color = [
                grassRed * grassWeight + 0.82 * desertWeight + 0.76 * snowWeight,
                grassGreen * grassWeight + 0.68 * desertWeight + 0.88 * snowWeight,
                grassBlue * grassWeight + 0.42 * desertWeight + 0.98 * snowWeight
            ];
            return {height, temperature, moisture, mountainness, mountainRelief, canyonWeight, pitDepth, riverField, riverWeight, isWater, snowWeight, desertWeight, grassWeight, biome, surfaceType, treeSpecies, treeDensity, color};
        }
        

        return {sampleTerrainColumn};
    }
    return {create};
});
