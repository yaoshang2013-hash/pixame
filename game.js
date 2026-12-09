        console.log('pixame script start');
        const roomSeeds = Object.fromEntries(window.pixameRooms.map(room => [room.id, room.seed]));
        const requestedRoom = new URLSearchParams(location.search).get('room');
        const roomId = Object.hasOwn(roomSeeds, requestedRoom) ? requestedRoom : Object.keys(roomSeeds)[0];
        const leaveRoom = document.getElementById('leave-room');
        const roomMessage = document.getElementById('room-message');
        let texturePack = 'classic';
        try {
            texturePack = PixameTexturePacks.selected(localStorage);
        } catch (error) {
            console.error('Could not read the texture pack selection:', error);
            roomMessage.textContent = 'Could not read the texture pack selection; using Pixame Classic.';
        }
        const roomSwitchScreen = document.getElementById('room-switching');
        const roomInfo = window.pixameRooms.find(room => room.id === roomId);
        const roomSettings = document.getElementById('room-settings');
        const roomSettingsUnavailable = document.getElementById('room-settings-unavailable');
        roomSettings.hidden = !['owner', 'co-owner'].includes(roomInfo?.role);
        roomSettingsUnavailable.hidden = !roomSettings.hidden;
        document.getElementById('room-visibility').value = roomInfo?.private ? 'private' : 'public';
        if (requestedRoom && !Object.hasOwn(roomSeeds, requestedRoom)) roomMessage.textContent = `Room unavailable; using ${roomId}.`;
        let roomSwitching = false;
        let accountInitializing = true;
        window.addEventListener('error', (e) => {
            console.error('Unhandled error:', e.message || e, e.error || e);
        });
        const scene = new THREE.Scene();
        scene.background = new THREE.Color(0x87CEEB);

        const camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1000);
        scene.add(camera);
        camera.position.set(0, 2.5, 0);
        camera.rotation.order = 'YXZ';
        const viewCamera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 1000);
        const heldItemScene = new THREE.Scene();
        const heldItemCamera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 10);
        heldItemScene.add(heldItemCamera);
        heldItemScene.add(new THREE.AmbientLight(0xffffff, 0.7));
        const heldItemLight = new THREE.DirectionalLight(0xffffff, 0.7);
        heldItemLight.position.set(-2, 4, 5);
        heldItemScene.add(heldItemLight);
        const perspectiveModes = ['first', 'thirdBack', 'thirdFront'];
        const lightingLevels = ['off', 'low', 'medium', 'high', 'ultra'];
        const settingsStorageKey = 'pixame.settings.v1';
        const defaultSettings = {
            cameraSensitivity: 1, mobileControlScale: 1, cameraView: 'first', mobileMode: null,
            shoulderSide: 'right', thirdPersonFacing: 'camera', thirdPersonDistance: 4.5,
            dominantHand: 'right', highRenderRadius: 15, lowRenderRadius: 128, renderScale: 1,
            skin: 'classic',
            sunRaytrace: false, godrays: false, lightingQuality: 'off', showCoordinates: false,
            shadowsEnabled: true, pixelatedShadows: false, shadowPixelsPerBlock: 8, antialias: true
        };
        const minHighRenderRadius = 3, maxHighRenderRadius = 16;
        const minLowRenderRadius = 4, maxLowRenderRadius = 256;
        const defaultKeybindings = {
            moveForward: ['KeyW', 'ArrowUp'],
            moveBackward: ['KeyS', 'ArrowDown'],
            moveLeft: ['KeyA', 'ArrowLeft'],
            moveRight: ['KeyD', 'ArrowRight'],
            jump: ['Space'],
            sprint: ['ShiftLeft'],
            crouch: ['KeyC'],
            togglePerspective: ['KeyP'],
            toggleShoulder: ['KeyX'],
            toggleFlight: ['KeyF'],
            inventory: ['Tab', 'KeyE'],
            blockPalette: ['KeyB'],
            hotbar1: ['Digit1'],
            hotbar2: ['Digit2'],
            hotbar3: ['Digit3'],
            hotbar4: ['Digit4'],
            hotbar5: ['Digit5'],
            hotbar6: ['Digit6'],
            hotbar7: ['Digit7'],
            hotbar8: ['Digit8'],
            hotbar9: ['Digit9']
        };
        const keybindingActions = [
            ['moveForward', 'MOVE FORWARD'], ['moveBackward', 'MOVE BACKWARD'],
            ['moveLeft', 'MOVE LEFT'], ['moveRight', 'MOVE RIGHT'],
            ['jump', 'JUMP'], ['sprint', 'SPRINT'], ['crouch', 'CROUCH / DIVE'],
            ['togglePerspective', 'CHANGE CAMERA'], ['toggleShoulder', 'SWITCH SHOULDER'],
            ['toggleFlight', 'ADMIN FLIGHT'], ['inventory', 'INVENTORY'],
            ['blockPalette', 'BLOCK PALETTE'],
            ...Array.from({length: 9}, (_, index) => [`hotbar${index + 1}`, `HOTBAR ${index + 1}`])
        ];
        function createDefaultKeybindings() {
            return Object.fromEntries(Object.entries(defaultKeybindings).map(([action, codes]) => [action, [...codes]]));
        }
        function createDefaultSettings() {
            return {...defaultSettings, keybindings: createDefaultKeybindings()};
        }
        let settingsLoadError = '';
        function loadGameSettings() {
            try {
                const saved = JSON.parse(localStorage.getItem(settingsStorageKey) || 'null');
                if (!saved || typeof saved !== 'object') return createDefaultSettings();
                const keybindings = createDefaultKeybindings();
                let invalidKeybindings = false;
                if (saved.keybindings && typeof saved.keybindings === 'object' && !Array.isArray(saved.keybindings)) {
                    if (saved.keybindings.togglePerspective === undefined) keybindings.togglePerspective = ['KeyV'];
                    if (saved.keybindings.inventory === undefined) keybindings.inventory = ['KeyE'];
                    for (const action of Object.keys(defaultKeybindings)) {
                        const codes = saved.keybindings[action];
                        if (codes === undefined) continue;
                        if (!Array.isArray(codes) || codes.length === 0 || codes.length > 2 ||
                            !codes.every(code => typeof code === 'string' && code.length > 0 && code.length <= 32)) {
                            invalidKeybindings = true;
                            continue;
                        }
                        keybindings[action] = [...new Set(codes)];
                    }
                    if (saved.keybindings.hotbar9 === undefined) {
                        const used = new Set(Object.entries(keybindings)
                            .filter(([action]) => action !== 'hotbar9')
                            .flatMap(([, codes]) => codes));
                        if (used.has('Digit9')) {
                            const candidates = ['Numpad9', 'Digit0', 'Numpad0',
                                ...Array.from({length: 26}, (_, index) => `Key${String.fromCharCode(65 + index)}`),
                                ...Array.from({length: 10}, (_, index) => `Digit${index}`),
                                ...Array.from({length: 10}, (_, index) => `Numpad${index}`)];
                            const replacement = candidates.find(code => !used.has(code));
                            if (replacement) {
                                keybindings.hotbar9 = [replacement];
                                settingsLoadError = `9 is already assigned; HOTBAR 9 uses ${replacement}.`;
                            } else {
                                invalidKeybindings = true;
                            }
                        }
                    }
                    if (saved.keybindings.crouch === undefined) {
                        const otherCodes = new Set(Object.entries(keybindings)
                            .filter(([action]) => action !== 'crouch' && action !== 'toggleShoulder')
                            .flatMap(([, codes]) => codes));
                        const available = ['KeyX', 'KeyZ', 'KeyQ', 'KeyR', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL'];
                        if (keybindings.toggleShoulder.length === 1 && keybindings.toggleShoulder[0] === 'KeyC') {
                            const replacement = available.find(code => !otherCodes.has(code));
                            if (replacement) {
                                keybindings.toggleShoulder = [replacement];
                                if (replacement !== 'KeyX') {
                                    settingsLoadError = `X is already assigned; SWITCH SHOULDER uses ${replacement.slice(3)}.`;
                                }
                            }
                        }
                        for (const code of keybindings.toggleShoulder) otherCodes.add(code);
                        if (otherCodes.has('KeyC')) {
                            const replacement = available.find(code => !otherCodes.has(code));
                            if (replacement) {
                                keybindings.crouch = [replacement];
                                settingsLoadError = `C is already assigned; CROUCH / DIVE uses ${replacement.slice(3)}.`;
                            }
                        }
                    }
                    const usedCodes = new Set();
                    for (const codes of Object.values(keybindings)) {
                        for (const code of codes) {
                            if (usedCodes.has(code)) invalidKeybindings = true;
                            usedCodes.add(code);
                        }
                    }
                    if (invalidKeybindings) {
                        console.warn('Invalid saved key bindings; using defaults.');
                        settingsLoadError = 'Invalid key bindings were reset to defaults.';
                    }
                }
                let lowRenderRadius = saved.lowRenderRadius === undefined ? defaultSettings.lowRenderRadius : saved.lowRenderRadius;
                let highRenderRadius = saved.highRenderRadius === undefined && Number.isInteger(lowRenderRadius) && lowRenderRadius >= minLowRenderRadius && lowRenderRadius <= maxLowRenderRadius
                    ? Math.min(defaultSettings.highRenderRadius, lowRenderRadius - 1)
                    : saved.highRenderRadius === undefined ? defaultSettings.highRenderRadius : saved.highRenderRadius;
                if (!Number.isInteger(highRenderRadius) || highRenderRadius < minHighRenderRadius || highRenderRadius > maxHighRenderRadius ||
                    !Number.isInteger(lowRenderRadius) || lowRenderRadius < minLowRenderRadius || lowRenderRadius > maxLowRenderRadius ||
                    lowRenderRadius <= highRenderRadius) {
                    console.warn('Invalid saved render distances; using defaults.');
                    settingsLoadError = 'Invalid render distances were reset to defaults.';
                    highRenderRadius = defaultSettings.highRenderRadius;
                    lowRenderRadius = defaultSettings.lowRenderRadius;
                }
                let lightingQuality = saved.lightingQuality === undefined ? defaultSettings.lightingQuality : saved.lightingQuality;
                if (saved.skin !== undefined && !PixameSkins.valid(saved.skin)) {
                    console.warn('Invalid saved player skin; using default.');
                    settingsLoadError = 'Invalid player skin was reset to default.';
                }
                if (!lightingLevels.includes(lightingQuality)) {
                    console.warn('Invalid saved lighting quality; using default.');
                    settingsLoadError = 'Invalid lighting quality was reset to default.';
                    lightingQuality = defaultSettings.lightingQuality;
                }
                let shadowPixelsPerBlock = saved.shadowPixelsPerBlock === undefined
                    ? defaultSettings.shadowPixelsPerBlock : saved.shadowPixelsPerBlock;
                if (!Number.isInteger(shadowPixelsPerBlock) || shadowPixelsPerBlock < 1 || shadowPixelsPerBlock > 16) {
                    console.warn('Invalid saved shadow pixel density; using default.');
                    settingsLoadError = 'Invalid shadow pixel density was reset to default.';
                    shadowPixelsPerBlock = defaultSettings.shadowPixelsPerBlock;
                }
                return {
                    cameraSensitivity: Number.isFinite(saved.cameraSensitivity)
                        ? Math.max(0.25, Math.min(3, saved.cameraSensitivity)) : defaultSettings.cameraSensitivity,
                    mobileControlScale: Number.isFinite(saved.mobileControlScale)
                        ? Math.max(0.75, Math.min(1.4, saved.mobileControlScale)) : defaultSettings.mobileControlScale,
                    cameraView: perspectiveModes.includes(saved.cameraView) ? saved.cameraView : defaultSettings.cameraView,
                    mobileMode: typeof saved.mobileMode === 'boolean' ? saved.mobileMode : defaultSettings.mobileMode,
                    shoulderSide: saved.shoulderSide === 'left' ? 'left' : defaultSettings.shoulderSide,
                    thirdPersonFacing: saved.thirdPersonFacing === 'movement' ? 'movement' : defaultSettings.thirdPersonFacing,
                    thirdPersonDistance: Number.isFinite(saved.thirdPersonDistance)
                        ? Math.max(2, Math.min(8, saved.thirdPersonDistance)) : defaultSettings.thirdPersonDistance,
                    renderScale: [1, 0.75, 0.5].includes(saved.renderScale) ? saved.renderScale : defaultSettings.renderScale,
                    dominantHand: saved.dominantHand === 'left' ? 'left' : defaultSettings.dominantHand,
                    skin: PixameSkins.valid(saved.skin) ? saved.skin : defaultSettings.skin,
                    sunRaytrace: saved.sunRaytrace === true,
                    godrays: saved.godrays === true,
                    showCoordinates: saved.showCoordinates === true,
                    shadowsEnabled: typeof saved.shadowsEnabled === 'boolean' ? saved.shadowsEnabled : defaultSettings.shadowsEnabled,
                    pixelatedShadows: saved.pixelatedShadows === true,
                    shadowPixelsPerBlock,
                    antialias: typeof saved.antialias === 'boolean' ? saved.antialias : defaultSettings.antialias,
                    lightingQuality,
                    highRenderRadius,
                    lowRenderRadius,
                    keybindings: invalidKeybindings ? createDefaultKeybindings() : keybindings
                };
            } catch (error) {
                console.error('Failed to load game settings:', error);
                settingsLoadError = 'Settings could not be loaded.';
                return createDefaultSettings();
            }
        }
        const gameSettings = loadGameSettings();
        let activeSuperOutfit = PixameSuperOutfits.defaults();
        try {
            activeSuperOutfit = PixameSuperOutfits.selected(localStorage);
        } catch (error) {
            console.error('Could not read super outfit:', error);
            settingsLoadError = 'Could not load your super outfit.';
        }
        try {
            gameSettings.skin = PixameSkins.selected(localStorage);
        } catch (error) {
            console.error('Could not read saved skin packages:', error);
            settingsLoadError = 'Could not load saved skin packages.';
            gameSettings.skin = 'classic';
        }
        let perspectiveModeIndex = Math.max(0, perspectiveModes.indexOf(gameSettings.cameraView));
        function isKeyBound(action, event) {
            return gameSettings.keybindings[action].includes(event.code);
        }

        const isiPad = /iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
        const canPointerLock = 'pointerLockElement' in document || 'mozPointerLockElement' in document || 'webkitPointerLockElement' in document;
        const usePointerLock = canPointerLock && !isiPad;
        const wantsFullscreen = isiPad;
        let mobileMode = gameSettings.mobileMode === null
            ? window.matchMedia('(pointer: coarse)').matches
            : gameSettings.mobileMode;

        function updateMobileControlScale() {
            const shortSide = Math.min(window.innerWidth, window.innerHeight);
            const scale = gameSettings.mobileControlScale;
            const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
            const setPixelSize = (name, value) => document.documentElement.style.setProperty(name, `${Math.round(value)}px`);
            setPixelSize('--mobile-joystick-size', clamp(shortSide * 0.28, 82, 128) * scale);
            setPixelSize('--mobile-knob-size', clamp(shortSide * 0.1, 30, 48) * scale);
            setPixelSize('--mobile-button-size', clamp(shortSide * 0.16, 50, 76) * scale);
            setPixelSize('--mobile-button-height', clamp(shortSide * 0.13, 42, 62) * scale);
            setPixelSize('--mobile-control-gap', clamp(shortSide * 0.018, 5, 10) * scale);
            setPixelSize('--mobile-control-edge', clamp(shortSide * 0.035, 10, 25));
            setPixelSize('--mobile-control-bottom', clamp(window.innerHeight * 0.14, 64, 112));
            setPixelSize('--mobile-control-font', clamp(shortSide * 0.026, 8, 12) * scale);
        }

        function enterFullscreen() {
            const el = document.documentElement;
            if (el.requestFullscreen) el.requestFullscreen();
            else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
            else if (el.mozRequestFullScreen) el.mozRequestFullScreen();
            else if (el.msRequestFullscreen) el.msRequestFullscreen();
        }

        const activeAntialias = gameSettings.antialias;
        const renderer = new THREE.WebGLRenderer({antialias: activeAntialias});
        renderer.shadowMap.enabled = gameSettings.shadowsEnabled;
        renderer.shadowMap.type = gameSettings.pixelatedShadows ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * gameSettings.renderScale);
        renderer.setSize(innerWidth, innerHeight);
        renderer.domElement.style.position = 'fixed';
        renderer.domElement.style.inset = '0';
        renderer.domElement.style.width = '100%';
        renderer.domElement.style.height = '100%';
        renderer.domElement.style.zIndex = '0';
        renderer.domElement.style.touchAction = 'none';
        document.body.appendChild(renderer.domElement);

        function resize() {
            if (gameSettings.sunRaytrace) {
                renderer.setPixelRatio(1);
                renderer.setSize(3840, 2160, false);
            } else {
                renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * gameSettings.renderScale);
                renderer.setSize(innerWidth, innerHeight, false);
            }
            camera.aspect = innerWidth / innerHeight;
            camera.updateProjectionMatrix();
            viewCamera.aspect = innerWidth / innerHeight;
            viewCamera.updateProjectionMatrix();
            heldItemCamera.aspect = camera.aspect;
            heldItemCamera.updateProjectionMatrix();
            updateMobileControlScale();
        }

        window.addEventListener('resize', resize);
        updateMobileControlScale();

        if (wantsFullscreen) {
            enterFullscreen();
        }

        const ambientLight = new THREE.AmbientLight(0xffffff, 0.45);
        scene.add(ambientLight);
        const sun = new THREE.DirectionalLight(0xffffff, 1.1);
        sun.position.set(5, 10, 5);
        sun.castShadow = gameSettings.shadowsEnabled;
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.autoUpdate = true;
        sun.shadow.camera.near = 0.5;
        sun.shadow.camera.far = 50;
        sun.shadow.camera.left = -15;
        sun.shadow.camera.right = 15;
        sun.shadow.camera.top = 15;
        sun.shadow.camera.bottom = -15;
        sun.shadow.camera.updateProjectionMatrix();
        scene.add(sun);
        scene.add(sun.target);
        const pixelShadows = createPixelShadows(THREE, sun.shadow.matrix);
        pixelShadows.uniforms.pixamePixelShadowEnabled.value = gameSettings.pixelatedShadows;
        pixelShadows.uniforms.pixameShadowPixelsPerBlock.value = gameSettings.shadowPixelsPerBlock;
        const atmosphere = createAtmosphere(THREE);
        scene.add(atmosphere);

        function updateSunForPlayer() {
            sun.target.position.copy(camera.position);
            const distance = gameSettings.lightingQuality === 'off' ? 1 : 12;
            sun.position.set(camera.position.x + 5 * distance, camera.position.y + 10 * distance, camera.position.z + 5 * distance);
        }

        const tile = 16;
        const treeSpecies = ['spruce', 'jungle', 'acacia', 'cherry', 'birch', 'dark_oak'];
        const treeBlockType = (species, part) => species === 'oak' ? part : `${species}_${part}`;
        const caveBlockTypes = ['moss_block', 'packed_ice', 'glow_mushroom', 'mushroom_stem'];
        const caveTileStart = 22 + treeSpecies.length * 3;
        const relicTileStart = caveTileStart + caveBlockTypes.length;
        const oreTileStart = relicTileStart + 2;
        const extraOreTypes = ['coal_ore', 'gold_ore', 'diamond_ore', 'zinc_ore'];
        const protectorTile = oreTileStart + extraOreTypes.length;
        const plankTileStart = protectorTile + 1;
        const pressTileStart = plankTileStart + treeSpecies.length;
        const atlasTileCount = pressTileStart + 4;
        const plankTypes = ['planks', ...treeSpecies.map(species => `${species}_planks`)];
        const atlasW = tile * atlasTileCount, atlasH = tile;
        const atlas = document.createElement('canvas');
        atlas.width = atlasW;
        atlas.height = atlasH;
        const actx = atlas.getContext('2d');
        actx.imageSmoothingEnabled = false;
        actx.fillStyle = '#6b4326';
        actx.fillRect(0, 0, tile, tile);
        actx.fillStyle = '#3b2b14';
        actx.fillRect(0, Math.floor(tile * 0.3125), Math.floor(tile * 0.5), Math.floor(tile * 0.1875));
        actx.fillStyle = '#2b7a2b';
        actx.fillRect(0, 0, tile, Math.floor(tile * 0.0625));
        actx.fillStyle = '#2a8b2a';
        actx.fillRect(tile, 0, tile, tile);
        actx.fillStyle = '#3bb63b';
        actx.fillRect(tile + Math.floor(tile * 0.03125), Math.floor(tile * 0.03125), Math.floor(tile * 0.1875), Math.floor(tile * 0.1875));
        actx.fillStyle = '#1e5d1e';
        actx.fillRect(tile + Math.floor(tile * 0.3125), Math.floor(tile * 0.3125), Math.floor(tile * 0.125), Math.floor(tile * 0.125));
        actx.fillStyle = '#5a341f';
        actx.fillRect(tile * 2, 0, tile, tile);
        actx.fillStyle = '#4a2a17';
        actx.fillRect(tile * 2 + Math.floor(tile * 0.25), Math.floor(tile * 0.25), Math.floor(tile * 0.1875), Math.floor(tile * 0.1875));
        actx.fillStyle = '#7a4b24';
        actx.fillRect(tile * 3, 0, tile, tile);
        actx.fillStyle = '#5c3216';
        actx.fillRect(tile * 4, 0, tile, tile);
        actx.fillStyle = '#6d3d1c';
        actx.fillRect(tile * 5, 0, tile, tile);
        actx.fillStyle = '#d5bd78';
        actx.fillRect(tile * 6, 0, tile, tile);
        actx.fillStyle = '#dcebf4';
        actx.fillRect(tile * 7, 0, tile, tile);
        actx.fillStyle = '#604027';
        actx.fillRect(tile * 8, 0, tile, tile);
        actx.fillStyle = '#604027';
        actx.fillRect(tile * 9, 0, tile, tile);
        actx.fillStyle = '#347a32';
        actx.fillRect(tile * 10, 0, tile, tile);
        actx.fillStyle = '#e4f0f7';
        actx.fillRect(tile * 11, 0, tile, tile);
        actx.fillStyle = '#777a79';
        actx.fillRect(tile * 12, 0, tile, tile);
        actx.fillStyle = '#b7834d';
        actx.fillRect(tile * 13, 0, tile, tile);
        actx.fillStyle = '#9c633b';
        actx.fillRect(tile * 14, 0, tile, tile);
        actx.fillStyle = '#704225';
        actx.fillRect(tile * 15, 0, tile, tile);
        actx.fillStyle = '#b67942';
        actx.fillRect(tile * 16, 0, tile, tile);
        actx.fillStyle = '#a87d66';
        actx.fillRect(tile * 17, 0, tile, tile);
        actx.fillStyle = '#333333';
        actx.fillRect(tile * 18, 0, tile, tile);
        actx.fillStyle = '#777a79';
        actx.fillRect(tile * 19, 0, tile * 3, tile);
        function drawTerrainTexture(index, base, accents, count = 48) {
            const offsetX = tile * index;
            actx.fillStyle = base;
            actx.fillRect(offsetX, 0, tile, tile);
            let seed = (index + 1) * 2654435761;
            function random() {
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                return seed / 4294967296;
            }
            for (let i = 0; i < count; i++) {
                actx.fillStyle = accents[Math.floor(random() * accents.length)];
                const x = Math.floor(random() * tile);
                const y = Math.floor(random() * tile);
                const size = random() < 0.16 ? 2 : 1;
                actx.fillRect(offsetX + x, y, size, size);
            }
        }
        drawTerrainTexture(0, '#745334', ['#60432c', '#805d3b', '#926c43', '#5a3e2a'], 46);
        for (let x = 0; x < tile; x++) {
            const edge = 2 + ((x * 7 + 3) % 3);
            actx.fillStyle = x % 4 === 0 ? '#3d7429' : '#4c8b32';
            actx.fillRect(x, 0, 1, edge);
        }
        drawTerrainTexture(1, '#4d872f', ['#3b7428', '#639b3a', '#76a944', '#407b2b'], 58);
        drawTerrainTexture(2, '#68472c', ['#55391f', '#795538', '#8a623e', '#5b3e27'], 48);
        drawTerrainTexture(3, '#725034', ['#5d4029', '#805b3b', '#8b6340', '#60422a'], 48);
        drawTerrainTexture(4, '#79563a', ['#62432b', '#8b6746', '#936b43', '#68492e'], 48);
        drawTerrainTexture(5, '#68472c', ['#55391f', '#795538', '#8a623e', '#5b3e27'], 48);
        drawTerrainTexture(6, '#d4bd7e', ['#c5ad6c', '#e3ce91', '#ead9a2', '#bca463'], 42);
        drawTerrainTexture(7, '#e8f2f6', ['#d4e4ec', '#f7fbfc', '#c4d9e3'], 28);
        drawTerrainTexture(8, '#76502f', ['#56391f', '#8a6038', '#9b7144'], 24);
        for (let x = 2; x < tile; x += 4) {
            actx.fillStyle = x % 2 ? '#51351f' : '#95693c';
            actx.fillRect(tile * 8 + x, 0, 1, tile);
        }
        drawTerrainTexture(9, '#855b34', ['#6b472b', '#a97943', '#bc8c50'], 20);
        for (const radius of [2, 4, 6]) {
            actx.strokeStyle = radius % 4 ? '#68452b' : '#b1834a';
            actx.strokeRect(tile * 9 + 8 - radius, 8 - radius, radius * 2, radius * 2);
        }
        drawTerrainTexture(10, '#3c762f', ['#2e6228', '#518a38', '#659641', '#2c5728'], 72);
        drawTerrainTexture(11, '#755234', ['#60432a', '#8b6541', '#9a7046'], 40);
        for (let x = 0; x < tile; x++) {
            const edge = 3 + ((x * 5 + 1) % 3);
            actx.fillStyle = x % 3 === 0 ? '#d9e9ef' : '#edf5f7';
            actx.fillRect(tile * 11 + x, 0, 1, edge);
        }
        drawTerrainTexture(12, '#777a79', ['#626665', '#888c89', '#969a96', '#696d6c'], 58);
        drawTerrainTexture(13, '#ae7945', ['#94643b', '#c18b50', '#d09a5a'], 32);
        for (let y = 3; y < tile; y += 5) {
            actx.fillStyle = '#805631';
            actx.fillRect(tile * 13, y, tile, 1);
        }
        drawTerrainTexture(14, '#9c633b', ['#754727', '#b17948', '#bd8952'], 30);
        drawTerrainTexture(15, '#704225', ['#573019', '#935a31', '#a36a38'], 30);
        drawTerrainTexture(16, '#b67942', ['#9b6036', '#ca8e50', '#d69a58'], 28);
        for (let p = 0; p < tile; p += 4) {
            actx.fillStyle = '#704225';
            actx.fillRect(tile * 16 + p, 0, 1, tile);
            actx.fillRect(tile * 16, p, tile, 1);
        }
        drawTerrainTexture(17, '#656966', ['#8c684e', '#a77d5d', '#493d35', '#5c5148'], 52);
        drawTerrainTexture(oreTileStart, '#777a79', ['#333638', '#484b4a', '#626665'], 48);
        drawTerrainTexture(oreTileStart + 1, '#777a79', ['#c89732', '#e6bc51', '#9c742b'], 48);
        drawTerrainTexture(oreTileStart + 2, '#777a79', ['#37b9b4', '#78e1d8', '#248a8b'], 48);
        drawTerrainTexture(oreTileStart + 3, '#707572', ['#637e80', '#789798', '#a4b9af'], 48);
        for (let i = 0; i < 4; i++) drawTerrainTexture(pressTileStart + i, '#79563a', ['#555d59', '#a87548', '#9ba7a0'], 32);
        drawTerrainTexture(18, '#333638', ['#25292b', '#414546', '#525654'], 52);
        drawTerrainTexture(19, '#777a79', ['#5e6261', '#8a8e8b', '#9b9e99'], 44);
        drawTerrainTexture(20, '#696d6c', ['#555958', '#858987', '#929591'], 36);
        actx.fillStyle = '#383c3c';
        actx.fillRect(tile * 20 + 4, 4, 8, 8);
        actx.fillStyle = '#202424';
        actx.fillRect(tile * 20 + 5, 5, 6, 6);
        actx.fillStyle = '#a4a7a2';
        actx.fillRect(tile * 20 + 4, 3, 8, 1);
        drawTerrainTexture(21, '#858986', ['#6d716e', '#a0a39d', '#b0b2ac'], 36);
        actx.fillStyle = '#646866';
        actx.fillRect(tile * 21 + 7, 0, 2, tile);
        actx.fillRect(tile * 21, 7, tile, 2);
        treeSpecies.forEach((species, index) => {
            for (let part = 0; part < 3; part++) {
                actx.drawImage(atlas, (8 + part) * tile, 0, tile, tile, (22 + index * 3 + part) * tile, 0, tile, tile);
            }
            actx.drawImage(atlas, 13 * tile, 0, tile, tile, (plankTileStart + index) * tile, 0, tile, tile);
        });
        caveBlockTypes.forEach((type, index) => {
            actx.drawImage(atlas, 12 * tile, 0, tile, tile, (caveTileStart + index) * tile, 0, tile, tile);
        });
        function drawRelicTextures(context) {
            const raw = relicTileStart * tile;
            const prism = (relicTileStart + 1) * tile;
            for (const offset of [raw, prism]) {
                context.drawImage(context.canvas, tile * 12, 0, tile, tile, offset, 0, tile, tile);
            }
            context.fillStyle = 'rgba(58, 65, 50, 0.32)';
            for (const [x, y, w, h] of [[1, 2, 3, 2], [12, 1, 2, 2], [2, 11, 3, 2], [11, 13, 3, 2]]) {
                context.fillRect(raw + x, y, w, h);
            }
            context.fillStyle = 'rgba(40, 43, 40, 0.35)';
            for (const [x, y, w, h] of [[5, 1, 1, 3], [6, 3, 2, 1], [7, 4, 1, 2], [9, 10, 1, 3], [8, 12, 1, 1]]) {
                context.fillRect(raw + x, y, w, h);
            }
            context.fillStyle = 'rgba(42, 48, 43, 0.45)';
            for (const [x, y, w, h] of [[1, 1, 14, 1], [1, 14, 14, 1], [1, 2, 1, 12], [14, 2, 1, 12]]) {
                context.fillRect(prism + x, y, w, h);
            }
            context.fillStyle = 'rgba(167, 174, 143, 0.65)';
            for (const [x, y, w, h] of [[7, 4, 2, 8], [4, 7, 8, 2]]) {
                context.fillRect(prism + x, y, w, h);
            }
            context.fillStyle = 'rgba(205, 215, 187, 0.7)';
            context.fillRect(prism + 7, 7, 2, 2);
        }
        drawRelicTextures(actx);
        function drawProtectorTexture(context) {
            const x = protectorTile * tile;
            context.drawImage(context.canvas, tile * 12, 0, tile, tile, x, 0, tile, tile);
            for (const y of [4, 8]) {
                for (const offset of [4, 8]) {
                    context.fillStyle = '#167c9e';
                    context.fillRect(x + offset + 1, y, 2, 4);
                    context.fillRect(x + offset, y + 1, 4, 2);
                    context.fillStyle = '#55dcec';
                    context.fillRect(x + offset + 1, y + 1, 2, 2);
                    context.fillStyle = '#c1ffff';
                    context.fillRect(x + offset + 1, y + 1, 1, 1);
                }
            }
        }
        drawProtectorTexture(actx);

        function pixelateAtlas(source) {
            const pixels = document.createElement('canvas');
            pixels.width = atlasTileCount * 8;
            pixels.height = 8;
            const pixelContext = pixels.getContext('2d');
            pixelContext.imageSmoothingEnabled = false;
            pixelContext.drawImage(source, 0, 0, pixels.width, pixels.height);
            const result = document.createElement('canvas');
            result.width = atlasW;
            result.height = atlasH;
            const resultContext = result.getContext('2d');
            resultContext.imageSmoothingEnabled = false;
            resultContext.drawImage(pixels, 0, 0, atlasW, atlasH);
            return result;
        }

        let blockTexture = new THREE.CanvasTexture(pixelateAtlas(atlas));
        blockTexture.magFilter = THREE.NearestFilter;
        blockTexture.minFilter = THREE.NearestFilter;
        blockTexture.generateMipmaps = false;
        blockTexture.needsUpdate = true;
        let grassIconOverlay = null;
        const blockIconTiles = {
            grass: {side: 0, top: 1},
            dirt: {side: 3, top: 4},
            sand: {side: 6, top: 6},
            snow: {side: 11, top: 7},
            wood: {side: 8, top: 9},
            leaves: {side: 10, top: 10},
            stone: {side: 12, top: 12},
            planks: {side: 13, top: 13},
            crafting_table: {side: 14, right: 15, top: 16},
            iron_ore: {side: 17, top: 17},
            furnace: {side: 19, right: 20, top: 21}
        };
        treeSpecies.forEach((species, index) => {
            const start = 22 + index * 3;
            blockIconTiles[treeBlockType(species, 'wood')] = {side: start, top: start + 1};
            blockIconTiles[treeBlockType(species, 'leaves')] = {side: start + 2, top: start + 2};
            blockIconTiles[`${species}_planks`] = {side: plankTileStart + index, top: plankTileStart + index};
        });
        caveBlockTypes.forEach((type, index) => {
            blockIconTiles[type] = {side: caveTileStart + index, top: caveTileStart + index};
        });
        blockIconTiles.relic_stone = {side: relicTileStart, top: relicTileStart};
        blockIconTiles.prism_tile = {side: relicTileStart + 1, top: relicTileStart + 1};
        blockIconTiles.protector = {side: protectorTile, top: protectorTile};
        blockIconTiles.press_table = {side: pressTileStart, right: pressTileStart + 1,
            top: pressTileStart + 2, bottom: pressTileStart + 3};
        extraOreTypes.forEach((type, index) => {
            blockIconTiles[type] = {side: oreTileStart + index, top: oreTileStart + index};
        });

        function drawBlockIcon(canvas, type) {
            const tiles = blockIconTiles[type];
            if (!tiles || !blockTexture.image) return;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingEnabled = false;
            const width = canvas.width;
            const height = canvas.height;
            const drawFace = (points, tileIndex, shade) => {
                ctx.save();
                ctx.beginPath();
                ctx.moveTo(points[0][0], points[0][1]);
                for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
                ctx.closePath();
                ctx.clip();
                ctx.drawImage(blockTexture.image, tileIndex * tile, 0, tile, tile, 0, 0, width, height);
                if (type === 'grass' && tileIndex === 0 && grassIconOverlay) {
                    ctx.drawImage(grassIconOverlay, 0, 0, width, height);
                }
                if (shade) {
                    ctx.fillStyle = shade;
                    ctx.fillRect(0, 0, width, height);
                }
                ctx.restore();
                ctx.beginPath();
                ctx.moveTo(points[0][0], points[0][1]);
                for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
                ctx.closePath();
                ctx.strokeStyle = 'rgba(8, 13, 14, 0.7)';
                ctx.lineWidth = Math.max(1, Math.round(width / 24));
                ctx.stroke();
            };
            ctx.clearRect(0, 0, width, height);
            drawFace([[width / 2, 1], [width - 2, height * 0.26], [width / 2, height * 0.5], [2, height * 0.26]], tiles.top, 'rgba(255,255,255,0.08)');
            drawFace([[2, height * 0.26], [width / 2, height * 0.5], [width / 2, height - 3], [2, height * 0.74]], tiles.side, 'rgba(0,0,0,0.18)');
            drawFace([[width / 2, height * 0.5], [width - 2, height * 0.26], [width - 2, height * 0.74], [width / 2, height - 3]], tiles.right || tiles.side, 'rgba(0,0,0,0.38)');
        }

        function drawFlatItemArtwork(canvas, type) {
            canvas.dataset.itemIcon = type;
            if (blockIconTiles[type]) {
                drawBlockIcon(canvas, type);
                return;
            }
            const ctx = canvas.getContext('2d');
            const width = canvas.width;
            const height = canvas.height;
            const definition = itemDefinitions[type];
            ctx.clearRect(0, 0, width, height);
            if (!definition) return;
            const image = getItemIconImage(type);
            if (image) {
                const padding = Math.min(width, height) <= 8 ? 0 : Math.max(2, Math.round(Math.min(width, height) * 0.08));
                const scale = Math.min((width - padding * 2) / image.naturalWidth, (height - padding * 2) / image.naturalHeight);
                const drawWidth = image.naturalWidth * scale;
                const drawHeight = image.naturalHeight * scale;
                ctx.imageSmoothingEnabled = false;
                ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
                return;
            }
            const mechanicalArtwork = {
                shaft: ['        ', '      mm', '     mmm', '   mmm  ', '  mmm   ', ' mmm    ', 'mm      ', '        '],
                turn_crank: ['   mm   ', '   ww   ', '   ww   ', '   wwmm ', '   wwmm ', '   ww   ', '  mmmm  ', '        '],
                small_gear: ['   ww   ', ' wwww w ', ' wwwwww ', 'wwddmmww', 'wwddmmww', ' wwwwww ', ' wwww w ', '   ww   '],
                large_gear: [' w ww w ', 'wwwwwwww', ' wddddw ', 'wwdwmmww', 'wwdwmmww', ' wddddw ', 'wwwwwwww', ' w ww w ']
            }[type];
            if (['garden_salad', 'leafy_salad', 'tomato_soup', 'flatbread'].includes(type)) {
                if (type === 'flatbread') {
                    ctx.fillStyle = '#9b6039';
                    ctx.beginPath();
                    ctx.ellipse(width * 0.5, height * 0.57, width * 0.34, height * 0.23, -0.12, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#e0bd79';
                    ctx.beginPath();
                    ctx.ellipse(width * 0.5, height * 0.53, width * 0.31, height * 0.2, -0.12, 0, Math.PI * 2);
                    ctx.fill();
                } else {
                    ctx.fillStyle = '#463b32';
                    ctx.beginPath();
                    ctx.ellipse(width * 0.5, height * 0.57, width * 0.36, height * 0.24, 0, 0, Math.PI);
                    ctx.fill();
                    ctx.fillStyle = type === 'tomato_soup' ? '#d94d3b' : '#69a64e';
                    ctx.beginPath();
                    ctx.ellipse(width * 0.5, height * 0.48, width * 0.31, height * 0.17, 0, 0, Math.PI * 2);
                    ctx.fill();
                    if (type === 'garden_salad' || type === 'leafy_salad') {
                        ctx.fillStyle = '#d94d3b';
                        ctx.fillRect(width * 0.38, height * 0.42, width * 0.14, height * 0.13);
                        ctx.fillStyle = '#79ad55';
                        ctx.fillRect(width * 0.54, height * 0.46, width * 0.13, height * 0.1);
                    }
                }
                return;
            }
            if (mechanicalArtwork) {
                const colors = {w: '#805c36', d: '#604322', m: '#89908e'};
                mechanicalArtwork.forEach((row, y) => [...row].forEach((pixel, x) => {
                    if (!colors[pixel]) return;
                    ctx.fillStyle = colors[pixel];
                    ctx.fillRect(x * width / 8, y * height / 8, width / 8, height / 8);
                }));
                return;
            }
            if (type === 'wheat' || type === 'tomato' || type === 'cucumber' || type === 'lettuce') {
                const pixels = {
                    wheat: ['....w...', '...ww...', '..ww....', '.ww.....', '..w.....', '.w......', 'w.......', '........'],
                    tomato: ['........', '...g....', '..grg...', '.rrrr...', '.rrrrr..', '.rrrrr..', '..rrr...', '........'],
                    cucumber: ['........', '....g...', '...gg...', '..cc....', '..cc....', '..cc....', '...c....', '........'],
                    lettuce: ['..gggg..', '.gllclg.', 'gglLLlgg', 'gllLLlcg', 'gclLLlgg', '.gllllg.', '..gggg..', '........']
                }[type];
                const colors = {
                    w: '#d8b84c', g: '#527b38', r: '#d9473c', c: '#5d963f', l: '#91c653', L: '#c4ef79'
                };
                pixels.forEach((row, y) => [...row].forEach((pixel, x) => {
                    if (!colors[pixel]) return;
                    ctx.fillStyle = colors[pixel];
                    ctx.fillRect(x * width / 8, y * height / 8, width / 8, height / 8);
                }));
                return;
            }
            const color = definition.color;
            const dark = new THREE.Color(color).multiplyScalar(0.58).getStyle();
            const light = new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.25).getStyle();
            if (type === 'coal') {
                const pixels = [
                    '       111      ', '     112221     ', '    12333321    ', '   1234433211   ',
                    '  123443233221  ', '  123332233321  ', ' 12332222223321 ', ' 12332223322221 ',
                    '122222233322221 ', '122223222222221 ', ' 12223322232221 ', '  122222233221  ',
                    '   1122222221   ', '     1122211    ', '       111      ', '                '
                ];
                const shades = {'1': '#191c1e', '2': '#303436', '3': '#4b5051', '4': '#747a79'};
                pixels.forEach((row, y) => [...row].forEach((pixel, x) => {
                    if (!shades[pixel]) return;
                    ctx.fillStyle = shades[pixel];
                    ctx.fillRect(x * width / 16, y * height / 16, width / 16, height / 16);
                }));
                return;
            }
            if (Object.hasOwn(PixameEquipment.definitions, type)) {
                const pixels = [
                    ['  ####  ', ' ###### ', '##    ##', '##    ##', '##    ##', '        ', '        ', '        '],
                    ['##    ##', '########', '########', ' ###### ', ' ###### ', ' ###### ', ' ###### ', '        '],
                    [' ###### ', ' ###### ', ' ### ## ', ' ##  ## ', ' ##  ## ', ' ##  ## ', ' ##  ## ', '        '],
                    [' ##  ## ', ' ##  ## ', ' ##  ## ', ' ##  ## ', '###  ###', '###  ###', '        ', '        ']
                ][definition.slot];
                ctx.fillStyle = dark;
                pixels.forEach((row, y) => [...row].forEach((pixel, x) => {
                    if (pixel === '#') ctx.fillRect(width * x / 8, height * y / 8, width / 8, height / 8);
                }));
                ctx.fillStyle = color;
                pixels.forEach((row, y) => [...row].forEach((pixel, x) => {
                    if (pixel === '#') ctx.fillRect(width * x / 8, height * y / 8, width / 8 * 0.8, height / 8 * 0.8);
                }));
                return;
            }
            if (type === 'iron_ingot' || type === 'gold_ingot') {
                ctx.fillStyle = dark;
                ctx.beginPath();
                ctx.moveTo(width * 0.25, height * 0.35);
                ctx.lineTo(width * 0.75, height * 0.35);
                ctx.lineTo(width * 0.88, height * 0.7);
                ctx.lineTo(width * 0.12, height * 0.7);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = color;
                ctx.beginPath();
                ctx.moveTo(width * 0.27, height * 0.35);
                ctx.lineTo(width * 0.73, height * 0.35);
                ctx.lineTo(width * 0.82, height * 0.58);
                ctx.lineTo(width * 0.18, height * 0.58);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = light;
                ctx.fillRect(width * 0.28, height * 0.38, width * 0.4, height * 0.06);
                return;
            }
            if (type === 'coal' || type === 'diamond') {
                ctx.fillStyle = dark;
                ctx.beginPath();
                ctx.moveTo(width * 0.5, height * 0.1);
                ctx.lineTo(width * 0.85, height * 0.38);
                ctx.lineTo(width * 0.7, height * 0.85);
                ctx.lineTo(width * 0.3, height * 0.85);
                ctx.lineTo(width * 0.15, height * 0.38);
                ctx.closePath();
                ctx.fill();
                ctx.fillStyle = color;
                ctx.fillRect(width * 0.32, height * 0.3, width * 0.36, height * 0.32);
                ctx.fillStyle = light;
                ctx.fillRect(width * 0.32, height * 0.3, width * 0.28, height * 0.08);
                return;
            }
            ctx.save();
            ctx.translate(width * 0.5, height * 0.5);
            ctx.rotate(-Math.PI / 4);
            if (type === 'torch') {
                ctx.fillStyle = dark;
                ctx.fillRect(-3, -height * 0.34, 7, height * 0.68);
                ctx.fillStyle = light;
                ctx.fillRect(-3, -height * 0.34, 3, height * 0.68);
                ctx.fillStyle = '#ffd86b';
                ctx.fillRect(-7, -height * 0.43, 15, 12);
                ctx.fillStyle = '#ee6f36';
                ctx.fillRect(-4, -height * 0.38, 9, 6);
            } else if (type === 'planks' || type === 'crafting_table' || type === 'cooking_station') {
                ctx.fillStyle = dark;
                ctx.fillRect(-width * 0.27, -height * 0.23, width * 0.58, height * 0.5);
                ctx.fillStyle = light;
                ctx.fillRect(-width * 0.31, -height * 0.3, width * 0.58, height * 0.14);
                ctx.strokeStyle = dark;
                ctx.lineWidth = Math.max(1, width / 16);
                ctx.strokeRect(-width * 0.31, -height * 0.3, width * 0.58, height * 0.5);
                if (type === 'crafting_table' || type === 'cooking_station') {
                    ctx.fillStyle = '#d6a05b';
                    ctx.fillRect(-width * 0.22, -height * 0.25, width * 0.4, height * 0.08);
                }
                if (type === 'cooking_station') {
                    ctx.fillStyle = '#363d3c';
                    ctx.beginPath();
                    ctx.ellipse(0, height * 0.02, width * 0.17, height * 0.13, 0, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.fillStyle = '#d94d3b';
                    ctx.beginPath();
                    ctx.ellipse(0, height * 0.01, width * 0.11, height * 0.07, 0, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else {
                const isAxe = type.endsWith('_axe');
                ctx.fillStyle = '#8f5b34';
                ctx.fillRect(-3, -height * 0.35, 7, height * 0.7);
                ctx.fillStyle = dark;
                if (isAxe) {
                    ctx.beginPath();
                    ctx.moveTo(-width * 0.25, -height * 0.3);
                    ctx.lineTo(width * 0.25, -height * 0.25);
                    ctx.lineTo(width * 0.18, 2);
                    ctx.lineTo(-width * 0.2, -2);
                    ctx.closePath();
                } else {
                    ctx.beginPath();
                    ctx.moveTo(-width * 0.34, -height * 0.24);
                    ctx.lineTo(width * 0.34, -height * 0.24);
                    ctx.lineTo(width * 0.27, -height * 0.05);
                    ctx.lineTo(-width * 0.27, -height * 0.05);
                    ctx.closePath();
                }
                ctx.fill();
                ctx.fillStyle = light;
                ctx.fillRect(-width * 0.2, -height * 0.24, width * 0.4, height * 0.07);
            }
            ctx.restore();
        }

        const flatItemIconCache = new Map();
        function drawFlatItemIcon(canvas, type) {
            if (getItemIconImage(type)) {
                drawFlatItemArtwork(canvas, type);
                return;
            }
            let pixels = flatItemIconCache.get(type);
            if (!pixels) {
                const artwork = document.createElement('canvas');
                artwork.width = artwork.height = 32;
                drawFlatItemArtwork(artwork, type);
                pixels = document.createElement('canvas');
                pixels.width = pixels.height = 8;
                const pixelContext = pixels.getContext('2d');
                pixelContext.imageSmoothingEnabled = false;
                pixelContext.drawImage(artwork, 0, 0, 8, 8);
                flatItemIconCache.set(type, pixels);
            }
            canvas.dataset.itemIcon = type;
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(pixels, 0, 0, canvas.width, canvas.height);
        }

        const itemModelIconCache = new Map();
        let itemIconRenderer = null;
        function drawItemIcon(canvas, type) {
            canvas.dataset.itemIcon = type;
            if (!itemDefinitions[type]) return;
            if (type === 'coal' || type === 'diamond' || type.endsWith('_pickaxe') ||
                ['shaft', 'turn_crank', 'small_gear', 'large_gear'].includes(type)) {
                drawFlatItemIcon(canvas, type);
                return;
            }
            let image = itemModelIconCache.get(type);
            if (!image) {
                if (!itemIconRenderer) {
                    itemIconRenderer = new THREE.WebGLRenderer({alpha: true, antialias: false, preserveDrawingBuffer: true});
                    itemIconRenderer.setSize(64, 64, false);
                    itemIconRenderer.setClearColor(0x000000, 0);
                }
                const iconScene = new THREE.Scene();
                const iconCamera = new THREE.OrthographicCamera(-0.9, 0.9, 0.9, -0.9, 0.1, 10);
                const tiles = blockIconTiles[type];
                iconCamera.position.set(2.5, tiles ? 3.2 : 4, 4);
                iconCamera.lookAt(0, 0, 0);
                iconScene.add(new THREE.AmbientLight(0xffffff, 0.75));
                const light = new THREE.DirectionalLight(0xffffff, 0.65);
                light.position.set(-2, 5, 3);
                iconScene.add(light);
                const model = new THREE.Group();
                iconScene.add(model);
                let texture = null;
                if (tiles) {
                    const geometry = blockGeo.clone();
                    for (let face = 0; face < 6; face++) {
                        const index = face === 2 ? tiles.top : face === 3 ? (tiles.bottom ?? tiles.side)
                            : face === 5 ? (tiles.right ?? tiles.side) : tiles.side;
                        setFaceUV(geometry, face, index);
                    }
                    geometry.attributes.uv.needsUpdate = true;
                    model.add(new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({map: blockTexture, transparent: true, alphaTest: 0.1})));
                } else {
                    const flat = document.createElement('canvas');
                    flat.width = flat.height = 8;
                    drawFlatItemIcon(flat, type);
                    texture = new THREE.CanvasTexture(flat);
                    texture.magFilter = THREE.NearestFilter;
                    texture.minFilter = THREE.NearestFilter;
                    texture.generateMipmaps = false;
                    const material = new THREE.MeshLambertMaterial({map: texture, alphaTest: 0.1, side: THREE.DoubleSide});
                    const top = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), material);
                    top.position.z = 0.06;
                    const bottom = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), material);
                    bottom.position.z = -0.06;
                    model.add(top, bottom, new THREE.Mesh(createItemEdgeGeometry(flat, 1.15, 0.12), material));
                    model.rotation.x = -Math.PI / 2;
                    model.rotation.z = -Math.PI / 8;
                }
                itemIconRenderer.render(iconScene, iconCamera);
                image = document.createElement('canvas');
                image.width = image.height = 64;
                image.getContext('2d').drawImage(itemIconRenderer.domElement, 0, 0);
                itemModelIconCache.set(type, image);
                model.traverse(child => {
                    if (child.geometry) child.geometry.dispose();
                    if (child.material) child.material.dispose();
                });
                if (texture) texture.dispose();
            }
            const ctx = canvas.getContext('2d');
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        }

        function drawAllBlockIcons() {
            itemModelIconCache.clear();
            document.querySelectorAll('.item-icon[data-block-icon]').forEach(canvas => drawItemIcon(canvas, canvas.dataset.blockIcon));
            document.querySelectorAll('.item-icon[data-item-icon]').forEach(canvas => {
                    if (blockIconTiles[canvas.dataset.itemIcon] || plantBlockTypes.has(canvas.dataset.itemIcon)) drawItemIcon(canvas, canvas.dataset.itemIcon);
            });
        }

        function tryLoadMinecraftTextures() {
            const names = [
                {key:'grassSide', src:'grass_block_side.png'},
                {key:'grassTop', src:'grass_block_top.png'},
                {key:'grassBottom', src:'dirt.png'},
                {key:'dirtSide', src:'dirt.png'},
                {key:'dirtTop', src:'dirt.png'},
                {key:'dirtBottom', src:'dirt.png'},
                {key:'sand', src:'sand.png'},
                {key:'snowTop', src:'snow.png'},
                {key:'snowSide', src:'grass_block_snow.png'},
                {key:'logSide', src:'oak_log.png'},
                {key:'logTop', src:'oak_log_top.png'},
                {key:'leaves', src:'oak_leaves.png'},
                {key:'stone', src:'stone.png'},
                {key:'ironOre', src:'iron_ore.png'},
                ...extraOreTypes.map(type => ({key: type, src: `${type}.png`})),
                {key:'bedrock', src:'bedrock.png'},
                {key:'planks', src:'oak_planks.png'},
                {key:'craftingTableSide', src:'pixame_workbench_side.png'},
                {key:'craftingTableFront', src:'pixame_workbench_front.png'},
                {key:'craftingTableTop', src:'pixame_workbench_top.png'},
                {key:'furnaceSide', src:'furnace_side.png'},
                {key:'furnaceFront', src:'furnace_front.png'},
                {key:'furnaceTop', src:'furnace_top.png'},
                {key:'pressSide', src:'press_side.png'},
                {key:'pressFront', src:'press_front.png'},
                {key:'pressTop', src:'press_top.png'},
                {key:'pressBottom', src:'press_bottom.png'},
                ...treeSpecies.flatMap(species => [
                    {key:`${species}Log`, src:`${species}_log.png`},
                    {key:`${species}LogTop`, src:`${species}_log_top.png`},
                    {key:`${species}Leaves`, src:`${species}_leaves.png`},
                    {key:`${species}Planks`, src:`${species}_planks.png`}
                ]),
                {key:'moss_block', src:'moss_block.png'},
                {key:'packed_ice', src:'packed_ice.png'},
                {key:'glow_mushroom', src:'red_mushroom_block.png'},
                {key:'mushroom_stem', src:'mushroom_stem.png'}
            ];
            const images = {};
            let loaded = 0;
            let failed = false;
            let done = false;
            const canUseCrossOrigin = location.protocol !== 'file:';
            function finish() {
                if (done) return;
                done = true;
                if (failed) {
                    console.warn('Texture pack not found or failed to load — using generated atlas fallback');
                    roomMessage.textContent = 'Could not load a block texture. Using the generated fallback.';
                } else {
                    console.log('Texture pack loaded and applied');
                }
            }
            function checkDone() {
                if (failed) {
                    finish();
                    return;
                }
                if (loaded !== names.length) return;
                const canvas2 = document.createElement('canvas');
                canvas2.width = atlasW;
                canvas2.height = atlasH;
                const ctx = canvas2.getContext('2d');
                ctx.imageSmoothingEnabled = false;
                function drawTile(name, dx) {
                    const img = images[name];
                    if (!img) return;
                    const size = Math.min(img.width, img.height);
                    const sx = (img.width - size) / 2;
                    const sy = (img.height - size) / 2;
                    const temp = document.createElement('canvas');
                    temp.width = tile;
                    temp.height = tile;
                    const tctx = temp.getContext('2d');
                    tctx.imageSmoothingEnabled = false;
                    tctx.clearRect(0, 0, tile, tile);
                    tctx.drawImage(img, sx, sy, size, size, 0, 0, tile, tile);
                    ctx.drawImage(temp, dx, 0);
                }
                drawTile(texturePack === 'detailed-pixel' ? 'grassSide' : 'grassBottom', 0);
                drawTile('grassTop', tile);
                drawTile('grassBottom', tile * 2);
                drawTile('dirtSide', tile * 3);
                drawTile('dirtTop', tile * 4);
                drawTile('dirtBottom', tile * 5);
                drawTile('sand', tile * 6);
                drawTile('snowTop', tile * 7);
                drawTile('logSide', tile * 8);
                drawTile('logTop', tile * 9);
                drawTile('leaves', tile * 10);
                drawTile('snowSide', tile * 11);
                drawTile('stone', tile * 12);
                drawTile('planks', tile * 13);
                drawTile('craftingTableSide', tile * 14);
                drawTile('craftingTableFront', tile * 15);
                drawTile('craftingTableTop', tile * 16);
                drawTile('ironOre', tile * 17);
                extraOreTypes.forEach((type, index) => drawTile(type, tile * (oreTileStart + index)));
                drawTile('bedrock', tile * 18);
                drawTile('furnaceSide', tile * 19);
                drawTile('furnaceFront', tile * 20);
                drawTile('furnaceTop', tile * 21);
                drawTile('pressSide', tile * pressTileStart);
                drawTile('pressFront', tile * (pressTileStart + 1));
                drawTile('pressTop', tile * (pressTileStart + 2));
                drawTile('pressBottom', tile * (pressTileStart + 3));
                treeSpecies.forEach((species, index) => {
                    const start = 22 + index * 3;
                    drawTile(`${species}Log`, tile * start);
                    drawTile(`${species}LogTop`, tile * (start + 1));
                    drawTile(`${species}Leaves`, tile * (start + 2));
                    drawTile(`${species}Planks`, tile * (plankTileStart + index));
                });
                caveBlockTypes.forEach((type, index) => drawTile(type, tile * (caveTileStart + index)));
                drawRelicTextures(ctx);
                drawProtectorTexture(ctx);
                blockTexture.image = pixelateAtlas(canvas2);
                blockTexture.needsUpdate = true;
                drawAllBlockIcons();
                finish();
            }
            names.forEach(entry => {
                const img = new Image();
                img.crossOrigin = canUseCrossOrigin ? 'anonymous' : '';
                const src = PixameTexturePacks.url(texturePack, 'block', entry.src.slice(0, -4));
                img.onload = () => {
                    if (done) return;
                    images[entry.key] = img;
                    loaded += 1;
                    checkDone();
                };
                img.onerror = () => {
                    console.error('Failed to load texture:', src);
                    failed = true;
                    finish();
                };
                img.src = src;
            });
        }
        tryLoadMinecraftTextures();

        const blockGeo = new THREE.BoxGeometry(1, 1, 1);
        const tileU = 1 / atlasTileCount;
        const textureZoom = 1.0;
        function setFaceUV(geometry, faceIndex, tx) {
            const uv = geometry.attributes.uv.array;
            const offset = faceIndex * 8;
            const centerU = (tx + 0.5) * tileU;
            const centerV = 0.5;
            const halfU = tileU / (2.0 * textureZoom) - 0.5 / atlasW;
            const halfV = 1.0 / (2.0 * textureZoom) - 0.5 / atlasH;
            const u0 = centerU - halfU;
            const u1 = centerU + halfU;
            const v0 = centerV - halfV;
            const v1 = centerV + halfV;
            uv[offset + 0] = u1; uv[offset + 1] = v1;
            uv[offset + 2] = u0; uv[offset + 3] = v1;
            uv[offset + 4] = u1; uv[offset + 5] = v0;
            uv[offset + 6] = u0; uv[offset + 7] = v0;
        }
        function applyTextureSet(geometry, textureSet) {
            if (textureSet === 'furnace') {
                for (let face = 0; face < 6; face++) setFaceUV(geometry, face, face === 5 ? 20 : face === 2 || face === 3 ? 21 : 19);
                geometry.attributes.uv.needsUpdate = true;
                return;
            }
            if (textureSet === 'iron_ore' || textureSet === 'bedrock') {
                for (let face = 0; face < 6; face++) setFaceUV(geometry, face, textureSet === 'iron_ore' ? 17 : 18);
                geometry.attributes.uv.needsUpdate = true;
                return;
            }
            const sideTile = textureSet === 'log' ? 8 : textureSet === 'leaves' ? 10 : textureSet === 'stone' ? 12 : textureSet === 'planks' ? 13 : textureSet === 'crafting_table' ? 14 : textureSet === 'sand' ? 6 : textureSet === 'snow' ? 11 : textureSet === 'dirt' ? 3 : 0;
            const topTile = textureSet === 'log' ? 9 : textureSet === 'leaves' ? 10 : textureSet === 'stone' ? 12 : textureSet === 'planks' ? 13 : textureSet === 'crafting_table' ? 16 : textureSet === 'sand' ? 6 : textureSet === 'snow' ? 7 : textureSet === 'dirt' ? 4 : 1;
            const bottomTile = textureSet === 'log' ? 9 : textureSet === 'leaves' ? 10 : textureSet === 'stone' ? 12 : textureSet === 'planks' ? 13 : textureSet === 'crafting_table' ? 14 : textureSet === 'sand' ? 6 : textureSet === 'snow' ? 5 : textureSet === 'dirt' ? 5 : 2;
            setFaceUV(geometry, 0, sideTile);
            setFaceUV(geometry, 1, sideTile);
            setFaceUV(geometry, 4, sideTile);
            setFaceUV(geometry, 5, textureSet === 'crafting_table' ? 15 : sideTile);
            setFaceUV(geometry, 2, topTile);
            setFaceUV(geometry, 3, bottomTile);
            geometry.attributes.uv.needsUpdate = true;
        }

        const blockMat = new THREE.MeshStandardMaterial({map: blockTexture, roughness: 0.9, metalness: 0});
        const biomeBlockMat = new THREE.MeshStandardMaterial({map: blockTexture, roughness: 0.9, metalness: 0});
        const floorGroup = new THREE.Group();
        const chunkSize = PixameBiomes.chunkSize;
        const worldBottomY = -32;
        const waterLevel = 1;
        const terrainChunks = new Map();
        const itemDefinitions = {
            grass: {label: 'Grass', color: '#45b83d'},
            short_grass: {label: 'Short Grass', color: '#56a93b'},
            tall_grass: {label: 'Tall Grass', color: '#4b9e3b'},
            fern: {label: 'Fern', color: '#328b43'},
            dirt: {label: 'Dirt', color: '#765036'},
            sand: {label: 'Sand', color: '#d4bd7e'},
            snow: {label: 'Snow', color: '#e4f0f7'},
            wood: {label: 'Oak Wood', color: '#79522f'},
            leaves: {label: 'Oak Leaves', color: '#43863b'},
            stone: {label: 'Stone', color: '#777a79'},
            iron_ore: {label: 'Iron Ore', color: '#a87d66'},
            coal_ore: {label: 'Coal Ore', color: '#444746'},
            gold_ore: {label: 'Gold Ore', color: '#d9ac42'},
            diamond_ore: {label: 'Diamond Ore', color: '#55d4ce'},
            zinc_ore: {label: 'Zinc Ore', color: '#91a59a'},
            relic_stone: {label: 'Relic Stone', color: '#73766f'},
            prism_tile: {label: 'Prism Tile', color: '#858a7d'},
            protector: {label: 'Tribe Protector', color: '#51d1ed'},
            planks: {label: 'Oak Planks', color: '#b7834d'},
            crafting_table: {label: 'Crafting Table', color: '#9c633b'},
            cooking_station: {label: 'Cooking Station', color: '#9b6b42'},
            furnace: {label: 'Furnace', color: '#777a79'},
            press_table: {label: 'Press Workbench', color: '#9b7a59'},
            shaft: {label: 'Shaft', color: '#59605e'},
            turn_crank: {label: 'Turn Crank', color: '#98693e'},
            small_gear: {label: 'Small Gear', color: '#805c36'},
            large_gear: {label: 'Large Gear', color: '#805c36'},
            iron_ingot: {label: 'Iron Ingot', color: '#d8d8d8'},
            gold_ingot: {label: 'Gold Ingot', color: '#e7b943'},
            zinc_ingot: {label: 'Zinc Ingot', color: '#9cae98'},
            iron_nugget: {label: 'Iron Nugget', color: '#bdc3bb'},
            zinc_nugget: {label: 'Zinc Nugget', color: '#9cae98'},
            galvanized_iron_ingot: {label: 'Galvanized Iron Ingot', color: '#b9b9aa'},
            coal: {label: 'Coal', color: '#424443'},
            diamond: {label: 'Diamond', color: '#63e3df'},
            wheat: {label: 'Wheat', color: '#d8b84c'},
            tomato: {label: 'Tomato', color: '#d9473c'},
            cucumber: {label: 'Cucumber', color: '#5d963f'},
            lettuce: {label: 'Lettuce', color: '#8fbd50'},
            wooden_pickaxe: {label: 'Wooden Pickaxe', color: '#b77a43'},
            stone_pickaxe: {label: 'Stone Pickaxe', color: '#83898a'},
            wooden_axe: {label: 'Wooden Axe', color: '#b77a43'},
            stone_axe: {label: 'Stone Axe', color: '#83898a'},
            wooden_sword: {label: 'Wooden Sword', color: '#b77a43'},
            stone_sword: {label: 'Stone Sword', color: '#83898a'},
            torch: {label: 'Torch', color: '#f3b44e'}
        };
        Object.assign(itemDefinitions, PixameCookingContent.foodDefinitions);
        Object.assign(itemDefinitions, PixameEquipment.definitions);
        const mechanicalTypes = new Set(PixameMechanicalContent.componentTypes);
        const plantBlockTypes = new Set(PixameCookingContent.plantBlockTypes);
        const cookingStationType = PixameCookingContent.cookingStationType;
        const cookingRecipes = PixameCookingContent.recipes;
        const placeableBlockTypes = new Set(['grass', ...PixameCookingContent.placeablePlantBlockTypes, 'dirt', 'sand', 'snow', 'wood', 'leaves', 'stone', 'iron_ore', ...extraOreTypes, 'planks', 'crafting_table', 'furnace', cookingStationType, 'relic_stone', 'prism_tile', 'protector', 'press_table', ...mechanicalTypes]);
        for (const type of caveBlockTypes) {
            itemDefinitions[type] = {label: type.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase()), color: '#888888'};
            placeableBlockTypes.add(type);
        }
        for (const species of treeSpecies) {
            const label = species.replace(/_/g, ' ').replace(/\b\w/g, char => char.toUpperCase());
            for (const part of ['wood', 'leaves']) {
                const type = treeBlockType(species, part);
                itemDefinitions[type] = {label: `${label} ${part === 'wood' ? 'Wood' : 'Leaves'}`, color: part === 'wood' ? '#79522f' : '#43863b'};
                placeableBlockTypes.add(type);
            }
            const plank = `${species}_planks`;
            itemDefinitions[plank] = {label: `${label} Planks`, color: '#b7834d'};
            placeableBlockTypes.add(plank);
        }
        const itemImageFileNames = {
            short_grass: 'short_grass',
            tall_grass: 'tall_grass_top',
            fern: 'fern',
            torch: 'torch',
            diamond: 'diamond',
            wooden_pickaxe: 'wooden_pickaxe',
            stone_pickaxe: 'stone_pickaxe',
            wooden_axe: 'wooden_axe',
            stone_axe: 'stone_axe',
            wooden_sword: 'wooden_sword',
            stone_sword: 'stone_sword'
        };
        if (texturePack === 'detailed-pixel') {
            for (const type of ['coal', 'iron_ingot', 'gold_ingot']) itemImageFileNames[type] = type;
        }
        for (const type of ['zinc_ingot', 'iron_nugget', 'zinc_nugget', 'galvanized_iron_ingot']) itemImageFileNames[type] = type;
        for (const material of ['iron', 'gold', 'diamond']) {
            itemImageFileNames[`${material}_chestplate`] = `${material === 'gold' ? 'golden' : material}_chestplate`;
        }
        const itemIconImageCache = new Map();
        const heldItemTextureCache = new Map();
        const firstPersonArmScale = 0.82;
        const firstPersonHandOffset = new THREE.Vector3();
        const heldItemModel = new THREE.Group();
        heldItemModel.position.set(0.36, -0.3, -0.72);
        heldItemModel.rotation.set(-0.2, -0.7, 1.35);
        heldItemModel.visible = false;
        heldItemCamera.add(heldItemModel);
        let heldItemArm = null;
        const heldItemArms = {};
        let heldItemModelType = null;

        function getItemIconImage(type) {
            const fileName = itemImageFileNames[type];
            if (!fileName) return null;
            let image = itemIconImageCache.get(type);
            if (!image) {
                image = new Image();
                itemIconImageCache.set(type, image);
                image.onload = () => {
                    itemModelIconCache.delete(type);
                    flatItemIconCache.delete(type);
                    document.querySelectorAll('.item-icon').forEach(canvas => {
                        if (canvas.dataset.itemIcon === type) drawItemIcon(canvas, type);
                    });
                    updateHeldItemModel();
                };
                image.onerror = error => {
                    console.warn(`Failed to load item texture ${type}:`, error);
                };
                image.src = PixameTexturePacks.url(texturePack, plantBlockTypes.has(type) || type === 'torch' ? 'block' : 'item', fileName);
            }
            return image.complete && image.naturalWidth > 0 ? image : null;
        }

        function clearHeldItemModel() {
            const geometries = new Set();
            const materials = new Set();
            heldItemModel.children.forEach(mesh => {
                geometries.add(mesh.geometry);
                if (Array.isArray(mesh.material)) mesh.material.forEach(material => materials.add(material));
                else materials.add(mesh.material);
            });
            heldItemModel.clear();
            geometries.forEach(geometry => geometry.dispose());
            materials.forEach(material => material.dispose());
            heldItemModelType = null;
        }

        function createItemEdgeGeometry(image, size, depth) {
            const width = image.naturalWidth || image.width;
            const height = image.naturalHeight || image.height;
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext('2d', {willReadFrequently: true});
            context.drawImage(image, 0, 0);
            const pixels = context.getImageData(0, 0, width, height).data;
            const opaque = (x, y) => x >= 0 && x < width && y >= 0 && y < height &&
                pixels[(y * width + x) * 4 + 3] >= 26;
            const positions = [];
            const uvs = [];
            const indices = [];
            const modelWidth = size * width / Math.max(width, height);
            const modelHeight = size * height / Math.max(width, height);
            const addEdge = (x1, y1, x2, y2, u, v) => {
                const index = positions.length / 3;
                positions.push(x1, y1, -depth / 2, x2, y2, -depth / 2,
                    x2, y2, depth / 2, x1, y1, depth / 2);
                uvs.push(u, v, u, v, u, v, u, v);
                indices.push(index, index + 1, index + 2, index, index + 2, index + 3);
            };
            for (let y = 0; y < height; y++) {
                for (let x = 0; x < width; x++) {
                    if (!opaque(x, y)) continue;
                    const left = (x / width - 0.5) * modelWidth;
                    const right = ((x + 1) / width - 0.5) * modelWidth;
                    const top = (0.5 - y / height) * modelHeight;
                    const bottom = (0.5 - (y + 1) / height) * modelHeight;
                    const u = (x + 0.5) / width;
                    const v = 1 - (y + 0.5) / height;
                    if (!opaque(x - 1, y)) addEdge(left, bottom, left, top, u, v);
                    if (!opaque(x + 1, y)) addEdge(right, top, right, bottom, u, v);
                    if (!opaque(x, y - 1)) addEdge(left, top, right, top, u, v);
                    if (!opaque(x, y + 1)) addEdge(right, bottom, left, bottom, u, v);
                }
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
            geometry.setIndex(indices);
            geometry.computeVertexNormals();
            return geometry;
        }

        function updateHeldItemModel() {
            const selectedType = hotbarItems[selectedHotbarIndex]?.type;
            if (!selectedType) {
                clearHeldItemModel();
                return;
            }
            if (heldItemModelType === selectedType && heldItemModel.children.length) return;
            clearHeldItemModel();
            if ((placeableBlockTypes.has(selectedType) && !plantBlockTypes.has(selectedType) && !mechanicalTypes.has(selectedType)) || blockIconTiles[selectedType]) {
                const geometry = blockGeo.clone();
                const textureSets = {
                    grass: 'grass', dirt: 'dirt', sand: 'sand', snow: 'snow', wood: 'log',
                    leaves: 'leaves', stone: 'stone', iron_ore: 'iron_ore', planks: 'planks',
                    crafting_table: 'crafting_table', cooking_station: 'crafting_table', furnace: 'furnace'
                };
                const textureSet = textureSets[selectedType];
                if (textureSet) {
                    applyTextureSet(geometry, textureSet);
                } else {
                    const tiles = blockIconTiles[selectedType];
                    if (!tiles) {
                        geometry.dispose();
                        return;
                    }
                    const sideTile = tiles.side;
                    setFaceUV(geometry, 0, sideTile);
                    setFaceUV(geometry, 1, sideTile);
                    setFaceUV(geometry, 4, sideTile);
                    setFaceUV(geometry, 5, tiles.right === undefined ? sideTile : tiles.right);
                    setFaceUV(geometry, 2, tiles.top === undefined ? sideTile : tiles.top);
                    setFaceUV(geometry, 3, tiles.bottom === undefined ? sideTile : tiles.bottom);
                    geometry.attributes.uv.needsUpdate = true;
                }
                const block = new THREE.Mesh(geometry, blockMat.clone());
                block.scale.setScalar(0.26);
                heldItemModel.add(block);
                heldItemModelType = selectedType;
                return;
            }
            let image = getItemIconImage(selectedType);
            if (!image && itemImageFileNames[selectedType]) return;
            if (!image) {
                image = document.createElement('canvas');
                image.width = 8;
                image.height = 8;
                drawFlatItemIcon(image, selectedType);
            }

            let texture = heldItemTextureCache.get(selectedType);
            if (!texture) {
                texture = new THREE.Texture(image);
                texture.magFilter = THREE.NearestFilter;
                texture.minFilter = THREE.NearestFilter;
                texture.generateMipmaps = false;
                texture.encoding = THREE.sRGBEncoding;
                texture.needsUpdate = true;
                heldItemTextureCache.set(selectedType, texture);
            }
            const size = 0.28;
            const depth = size / 8;
            const geometry = new THREE.PlaneGeometry(
                size * (image.naturalWidth || image.width) / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height),
                size * (image.naturalHeight || image.height) / Math.max(image.naturalWidth || image.width, image.naturalHeight || image.height)
            );
            const material = new THREE.MeshLambertMaterial({
                map: texture,
                alphaTest: 0.1,
                side: THREE.FrontSide
            });
            const edgeMaterial = material.clone();
            edgeMaterial.side = THREE.DoubleSide;
            const edges = new THREE.Mesh(createItemEdgeGeometry(image, size, depth), edgeMaterial);
            heldItemModel.add(edges);
            for (const z of [-depth / 2, depth / 2]) {
                const face = new THREE.Mesh(geometry, material);
                face.position.z = z;
                if (z < 0) face.rotation.y = Math.PI;
                heldItemModel.add(face);
            }
            heldItemModelType = selectedType;
        }

        const hotbarItems = Array(9).fill(null);
        const backpackItems = Array(27).fill(null);
        const equippedItems = Array(4).fill(null);
        let selectedHotbarIndex = 0;
        let selectedInventoryItem = {container: 'hotbar', index: 0};
        let craftingReady = false;
        let playerInventoryOpen = false;
        let workbenchOpen = false;
        let furnaceOpen = false;
        const playerSaveKey = `pixame.player-save.v2.${roomId}`;
        let savedPlayerPosition = null;
        let savedPlayerCrouching = false;
        let playerSaveReady = false;
        let worldEditsReceived = false;
        let needsPlayerCollisionRecovery = false;
        let playerSaveTimer = null;
        const activeWaterCells = new Set();
        const activeTreeBlocks = new Set();
        const removedBlocks = new Set();
        const placedBlocks = new Map();
        const placedColumns = new Map();
        const mechanicalOrientations = new Map();
        const mechanicalStates = new Map();
        const mechanicalRotors = new Set();
        const waterSpreadRadius = 2;
        let currentTerrainChunkX = null;
        let currentTerrainChunkZ = null;
        let lastTerrainLodX = null;
        let lastTerrainLodZ = null;
        let lastCaveView = false;

        function readSavedSlots(savedSlots, slotCount) {
            if (!Array.isArray(savedSlots) || (savedSlots.length !== slotCount &&
                !(slotCount === 9 && savedSlots.length === 8))) return Array(slotCount).fill(null);
            return Array.from({length: slotCount}, (_, index) => {
                const slot = savedSlots[index];
                const type = slot?.type === 'sticks' ? 'planks' : slot?.type;
                if (!slot || !itemDefinitions[type] ||
                    !Number.isInteger(slot.count) || slot.count < 1 || slot.count > 99) return null;
                return {type, count: slot.count};
            });
        }

        try {
            const savedPlayer = JSON.parse(localStorage.getItem(playerSaveKey) || 'null');
            if (savedPlayer) {
                hotbarItems.splice(0, hotbarItems.length, ...readSavedSlots(savedPlayer.hotbarItems, hotbarItems.length));
                backpackItems.splice(0, backpackItems.length, ...readSavedSlots(savedPlayer.backpackItems, backpackItems.length));
                if (PixameEquipment.validEquipment(savedPlayer.equipment)) {
                    equippedItems.splice(0, equippedItems.length, ...savedPlayer.equipment);
                }
                if (Number.isInteger(savedPlayer.selectedHotbarIndex) && savedPlayer.selectedHotbarIndex >= 0 && savedPlayer.selectedHotbarIndex < hotbarItems.length) {
                    selectedHotbarIndex = savedPlayer.selectedHotbarIndex;
                    selectedInventoryItem = {container: 'hotbar', index: selectedHotbarIndex};
                }
                if (savedPlayer.position && Number.isFinite(savedPlayer.position.x) && Number.isFinite(savedPlayer.position.y) && Number.isFinite(savedPlayer.position.z)) {
                    savedPlayerPosition = savedPlayer.position;
                    savedPlayerCrouching = savedPlayer.crouching === true;
                }
            }
        } catch (error) {
            console.error('Failed to read local player save:', error);
        }

        function savePlayerState() {
            if (!playerSaveReady) return;
            try {
                localStorage.setItem(playerSaveKey, JSON.stringify({
                    hotbarItems,
                    backpackItems,
                    equipment: equippedItems,
                    selectedHotbarIndex,
                    position: {x: camera.position.x, y: camera.position.y, z: camera.position.z},
                    crouching
                }));
                scheduleAccountProfileSave();
            } catch (error) {
                console.error('Failed to save local player state:', error);
                roomMessage.textContent = 'Could not save your player data locally.';
                if (playerInventoryOpen) document.getElementById('equipment-message').textContent = 'Could not save your player data locally.';
            }
        }

        function schedulePlayerSave() {
            if (!playerSaveReady || playerSaveTimer !== null) return;
            playerSaveTimer = window.setTimeout(() => {
                playerSaveTimer = null;
                savePlayerState();
            }, 250);
        }

        window.addEventListener('beforeunload', savePlayerState);

        const accountStorageKey = 'pixame.account-session.v1';
        const authScreen = document.getElementById('auth-screen');
        const authTitle = document.getElementById('auth-title');
        const authDescription = document.getElementById('auth-description');
        const authForm = document.getElementById('auth-form');
        const authUsername = document.getElementById('auth-username');
        const authPassword = document.getElementById('auth-password');
        const authSubmit = document.getElementById('auth-submit');
        const authSwitch = document.getElementById('auth-switch');
        const authMessage = document.getElementById('auth-message');
        const googleSignIn = document.getElementById('google-sign-in');
        let accountSession = null;
        let accountReady = false;
        let isPlayerAdmin = false;
        let isRoomCreative = false;
        let creativeActive = false;
        let flying = false;
        let profileRevision = 0;
        let signingUp = false;
        let googleSignInInitialized = false;
        let accountProfileTimer = null;
        let profileSaveChain = Promise.resolve();
        let furnacePending = false;
        let furnaceSaveUncertain = false;
        let blockEditPending = false;
        let blockEditUncertain = false;

        try {
            accountSession = JSON.parse(localStorage.getItem(accountStorageKey) || 'null');
        } catch (error) {
            console.error('Failed to read account session:', error);
        }

        function playerProfile() {
            return {
                hotbarItems,
                backpackItems,
                equipment: equippedItems,
                selectedHotbarIndex,
                position: {x: camera.position.x, y: camera.position.y, z: camera.position.z},
                crouching
            };
        }

        function applyPlayerProfile(profile) {
            if (!profile) return;
            hotbarItems.splice(0, hotbarItems.length, ...readSavedSlots(profile.hotbarItems, hotbarItems.length));
            backpackItems.splice(0, backpackItems.length, ...readSavedSlots(profile.backpackItems, backpackItems.length));
            equippedItems.splice(0, equippedItems.length, ...(PixameEquipment.validEquipment(profile.equipment)
                ? profile.equipment : Array(4).fill(null)));
            updateEquipmentAppearance();
            if (Number.isInteger(profile.selectedHotbarIndex) && profile.selectedHotbarIndex >= 0 && profile.selectedHotbarIndex < hotbarItems.length) {
                selectedHotbarIndex = profile.selectedHotbarIndex;
                selectedInventoryItem = {container: 'hotbar', index: selectedHotbarIndex};
            }
            if (profile.position && Number.isFinite(profile.position.x) && Number.isFinite(profile.position.y) && Number.isFinite(profile.position.z)) {
                restorePlayerStance(profile.crouching === true);
                camera.position.set(profile.position.x, profile.position.y, profile.position.z);
                needsPlayerCollisionRecovery = worldEditsReceived;
            }
            updateHotbar();
        }

        function resetRoomPlayerProfile() {
            hotbarItems.fill(null);
            backpackItems.fill(null);
            equippedItems.fill(null);
            updateEquipmentAppearance();
            selectedHotbarIndex = 0;
            selectedInventoryItem = {container: 'hotbar', index: 0};
            restorePlayerStance(false);
            camera.position.copy(spawnPosition);
            updateHotbar();
        }

        function setAuthMode(isSignUp) {
            signingUp = isSignUp;
            authTitle.textContent = isSignUp ? 'CREATE ACCOUNT' : 'SIGN IN';
            authDescription.textContent = isSignUp ? 'Create a local server account to keep this player across restarts.' : 'Sign in to start and restore this player’s saved inventory and position.';
            authSubmit.textContent = isSignUp ? 'CREATE ACCOUNT' : 'START';
            authSwitch.textContent = isSignUp ? 'Already have an account? Sign in' : 'Need an account? Sign up';
            authPassword.autocomplete = isSignUp ? 'new-password' : 'current-password';
            authMessage.textContent = '';
        }

        function showAuth(message = '') {
            if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            if (socket.connected) socket.disconnect();
            isRoomCreative = false;
            setAdminStatus(false);
            authMessage.textContent = message;
            authScreen.hidden = false;
            social.reset();
            initializeGoogleSignIn();
        }

        function hideAuth() {
            authScreen.hidden = true;
            authPassword.value = '';
            socket.auth = {token: accountSession.token};
            if (!socket.connected) socket.connect();
        }

        function setAdminStatus(enabled) {
            isPlayerAdmin = enabled === true;
            creativeActive = socket.connected && (isPlayerAdmin || isRoomCreative);
            document.getElementById('admin-creative-items').hidden = !creativeActive;
            document.querySelector('[data-open-blocks]').hidden = !creativeActive;
            const button = document.getElementById('admin-flight');
            button.hidden = !creativeActive;
            document.getElementById('admin-open').hidden = !isPlayerAdmin;
            if (!isPlayerAdmin) document.getElementById('admin-screen').hidden = true;
            if (!creativeActive) flying = false;
            button.textContent = `FLIGHT [F]: ${flying ? 'ON' : 'OFF'}`;
            updateHotbar();
        }

        async function sendAccountProfile() {
            if (!accountSession || !accountReady || !playerSaveReady) return;
            const response = await fetch('/api/player-profile', {
                method: 'POST',
                headers: {'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}`, 'X-Profile-Revision': String(profileRevision), 'X-Pixame-Room': roomId},
                body: JSON.stringify(playerProfile())
            });
            if (response.status === 401) {
                accountReady = false;
                accountSession = null;
                localStorage.removeItem(accountStorageKey);
                showAuth('Your session expired. Please sign in again.');
                throw new Error('Your session expired. Please sign in again.');
            }
            if (response.status === 409) {
                accountReady = false;
                furnaceSaveUncertain = true;
                showAuth('Player data changed in another session. Sign in again.');
                throw new Error('Player profile conflict.');
            }
            if (!response.ok) throw new Error((await response.json()).error || 'Could not save player profile.');
            profileRevision = (await response.json()).revision;
        }

        function saveAccountProfile() {
            if (furnacePending || furnaceSaveUncertain) return Promise.resolve();
            const save = profileSaveChain.then(() => sendAccountProfile());
            profileSaveChain = save.catch(error => console.error('Failed to save account profile:', error));
            return save;
        }

        function scheduleAccountProfileSave() {
            if (!accountSession || !accountReady || accountProfileTimer !== null || furnacePending || furnaceSaveUncertain) return;
            accountProfileTimer = window.setTimeout(() => {
                accountProfileTimer = null;
                saveAccountProfile().catch(error => {
                    console.error('Failed to save account profile:', error);
                    roomMessage.textContent = 'Could not save your player data to the server.';
                    if (playerInventoryOpen) document.getElementById('equipment-message').textContent = 'Could not save your player data to the server.';
                });
            }, 1000);
        }

        authSwitch.addEventListener('click', () => setAuthMode(!signingUp));
        async function initializeGoogleSignIn() {
            if (googleSignInInitialized) return;
            googleSignInInitialized = true;
            try {
                const response = await fetch('/api/auth/google-config');
                if (!response.ok) throw new Error('Google sign-in configuration is unavailable.');
                const config = await response.json();
                const script = document.createElement('script');
                script.src = 'https://accounts.google.com/gsi/client';
                script.onload = () => {
                    google.accounts.id.initialize({
                        client_id: config.clientId,
                        callback: async ({credential}) => {
                            if (authSubmit.disabled) return;
                            authSubmit.disabled = true;
                            authMessage.textContent = '';
                            try {
                                const result = await fetch('/api/auth/google', {
                                    method: 'POST',
                                    headers: {'Content-Type': 'application/json', 'X-Pixame-Room': roomId},
                                    body: JSON.stringify({credential})
                                });
                                const payload = await result.json();
                                if (!result.ok) throw new Error(payload.error || 'Google sign-in failed.');
                                if (!payload.profile) resetRoomPlayerProfile();
                                accountSession = {token: payload.token, username: payload.username};
                                profileRevision = payload.revision;
                                accountReady = true;
                                setAdminStatus(payload.isAdmin);
                                furnaceSaveUncertain = false;
                                localStorage.setItem(accountStorageKey, JSON.stringify(accountSession));
                                if (payload.profile) applyPlayerProfile(payload.profile);
                                await saveAccountProfile();
                                if (!accountReady) return;
                                hideAuth();
                            } catch (error) {
                                console.error('Google sign-in failed:', error);
                                authMessage.textContent = error.message;
                            } finally {
                                authSubmit.disabled = false;
                            }
                        }
                    });
                    google.accounts.id.renderButton(googleSignIn, {theme: 'outline', size: 'large'});
                };
                script.onerror = () => {
                    console.error('Failed to load Google sign-in.');
                    authMessage.textContent = 'Google sign-in could not be loaded.';
                };
                document.head.appendChild(script);
            } catch (error) {
                console.error('Failed to initialize Google sign-in:', error);
                authMessage.textContent = error.message;
            }
        }
        authForm.addEventListener('submit', async event => {
            event.preventDefault();
            authMessage.textContent = '';
            authSubmit.disabled = true;
            try {
                const response = await fetch(signingUp ? '/api/auth/signup' : '/api/auth/login', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json', 'X-Pixame-Room': roomId},
                    body: JSON.stringify({username: authUsername.value, password: authPassword.value})
                });
                const contentType = response.headers.get('content-type') || '';
                if (!contentType.includes('application/json')) {
                    throw new Error('The game server needs to be restarted before account login is available.');
                }
                const payload = await response.json();
                if (!response.ok) throw new Error(payload.error || 'Account request failed.');
                if (!payload.profile) resetRoomPlayerProfile();
                accountSession = {token: payload.token, username: payload.username};
                profileRevision = payload.revision;
                accountReady = true;
                setAdminStatus(payload.isAdmin);
                furnaceSaveUncertain = false;
                localStorage.setItem(accountStorageKey, JSON.stringify(accountSession));
                if (payload.profile) applyPlayerProfile(payload.profile);
                await saveAccountProfile();
                hideAuth();
            } catch (error) {
                authMessage.textContent = error.message;
            } finally {
                authSubmit.disabled = false;
            }
        });

        async function initializeAccountSession() {
            if (!accountSession?.token) {
                showAuth();
                return;
            }
            try {
                const response = await fetch('/api/auth/session', {headers: {Authorization: `Bearer ${accountSession.token}`, 'X-Pixame-Room': roomId}});
                if (!response.ok) throw new Error('Session expired.');
                const payload = await response.json();
                if (!payload.profile) resetRoomPlayerProfile();
                accountSession.username = payload.username;
                profileRevision = payload.revision;
                accountReady = true;
                setAdminStatus(payload.isAdmin);
                localStorage.setItem(accountStorageKey, JSON.stringify(accountSession));
                applyPlayerProfile(payload.profile);
                hideAuth();
            } catch (error) {
                accountSession = null;
                localStorage.removeItem(accountStorageKey);
                showAuth('Please sign in to continue.');
            }
        }

        function blockKey(x, y, z) {
            return `${x},${y},${z}`;
        }

        function terrainColumnKey(x, z) {
            return `${x},${z}`;
        }

        function updateHotbar() {
            const hotbar = document.getElementById('hotbar');
            hotbarItems.forEach((slotItem, index) => {
                let slot = hotbar.children[index];
                if (!slot) {
                    slot = document.createElement('button');
                    slot.type = 'button';
                    slot.addEventListener('click', event => {
                        event.stopPropagation();
                        selectedHotbarIndex = index;
                        updateHotbar();
                        showItemNotification();
                    });
                    hotbar.appendChild(slot);
                }
                const item = slotItem ? itemDefinitions[slotItem.type] : null;
                slot.className = `hotbar-slot${index === selectedHotbarIndex ? ' selected' : ''}${item ? '' : ' empty'}`;
                slot.title = item ? `${index + 1}: ${item.label}` : `${index + 1}: Empty`;
                slot.setAttribute('aria-pressed', String(index === selectedHotbarIndex));
                slot.innerHTML = item
                    ? `<span class="slot-number">${index + 1}</span><canvas class="item-icon" data-item-icon="${slotItem.type}" width="36" height="36"></canvas><span class="item-count">${creativeActive && placeableBlockTypes.has(slotItem.type) ? '∞' : slotItem.count}</span>`
                    : `<span class="slot-number">${index + 1}</span>`;
                if (item) drawItemIcon(slot.querySelector('.item-icon'), slotItem.type);
            });
            if (craftingReady) refreshCraftingUI();
            if (playerInventoryOpen) refreshPlayerInventoryUI();
            if (workbenchOpen) refreshWorkbenchUI();
            if (furnaceOpen) refreshFurnaceUI();
            updateHeldItemModel();
            schedulePlayerSave();
        }

        function canStoreItem(type) {
            return [...hotbarItems, ...backpackItems].some(slot => slot?.type === type && slot.count < 99) ||
                [...hotbarItems, ...backpackItems].some(slot => slot === null);
        }

        function storeItem(type) {
            const allSlots = [hotbarItems, backpackItems];
            const existingSlot = allSlots.flat().find(slot => slot?.type === type && slot.count < 99);
            if (existingSlot) {
                existingSlot.count++;
                return true;
            }
            const container = allSlots.find(items => items.some(slot => slot === null));
            if (!container) return false;
            container[container.findIndex(slot => slot === null)] = {type, count: 1};
            return true;
        }

        function itemCount(type) {
            return [...hotbarItems, ...backpackItems].reduce((count, slot) => count + (slot?.type === type ? slot.count : 0), 0);
        }

        function canStoreItems(type, count) {
            const availableCapacity = [...hotbarItems, ...backpackItems].reduce((capacity, slot) => {
                if (slot === null) return capacity + 99;
                return capacity + (slot.type === type ? 99 - slot.count : 0);
            }, 0);
            return availableCapacity >= count;
        }

        function storeItems(type, count) {
            if (!canStoreItems(type, count)) return false;
            for (let remaining = count; remaining > 0;) {
                const existingSlot = [...hotbarItems, ...backpackItems].find(slot => slot?.type === type && slot.count < 99);
                if (existingSlot) {
                    const added = Math.min(99 - existingSlot.count, remaining);
                    existingSlot.count += added;
                    remaining -= added;
                    continue;
                }
                const container = [hotbarItems, backpackItems].find(items => items.some(slot => slot === null));
                const emptyIndex = container.findIndex(slot => slot === null);
                const added = Math.min(99, remaining);
                container[emptyIndex] = {type, count: added};
                remaining -= added;
            }
            return true;
        }

        function removeItems(type, count) {
            if (creativeActive && itemCount(type) > 0) return true;
            if (itemCount(type) < count) return false;
            for (const container of [hotbarItems, backpackItems]) {
                for (let index = 0; index < container.length && count > 0; index++) {
                    const slot = container[index];
                    if (!slot || slot.type !== type) continue;
                    const removed = Math.min(slot.count, count);
                    slot.count -= removed;
                    count -= removed;
                    if (slot.count === 0) container[index] = null;
                }
            }
            return true;
        }

        updateHotbar();

        const grassGeo = blockGeo.clone();
        applyTextureSet(grassGeo, 'grass');
        const dirtGeo = blockGeo.clone();
        applyTextureSet(dirtGeo, 'dirt');
        const sandGeo = blockGeo.clone();
        applyTextureSet(sandGeo, 'sand');
        const snowGeo = blockGeo.clone();
        applyTextureSet(snowGeo, 'snow');
        const woodGeo = blockGeo.clone();
        applyTextureSet(woodGeo, 'log');
        const stoneGeo = blockGeo.clone();
        applyTextureSet(stoneGeo, 'stone');
        const ironOreGeo = blockGeo.clone();
        applyTextureSet(ironOreGeo, 'iron_ore');
        const extraOreGeometries = Object.fromEntries(extraOreTypes.map(type => {
            const geometry = blockGeo.clone();
            for (let face = 0; face < 6; face++) setFaceUV(geometry, face, blockIconTiles[type].side);
            geometry.attributes.uv.needsUpdate = true;
            return [type, geometry];
        }));
        const bedrockGeo = blockGeo.clone();
        applyTextureSet(bedrockGeo, 'bedrock');
        const planksGeo = blockGeo.clone();
        applyTextureSet(planksGeo, 'planks');
        const plankGeometries = Object.fromEntries(treeSpecies.map(species => {
            const type = `${species}_planks`;
            const geometry = blockGeo.clone();
            for (let face = 0; face < 6; face++) setFaceUV(geometry, face, blockIconTiles[type].side);
            geometry.attributes.uv.needsUpdate = true;
            return [type, geometry];
        }));
        const craftingTableGeo = blockGeo.clone();
        applyTextureSet(craftingTableGeo, 'crafting_table');
        const cookingStationGeo = blockGeo.clone();
        applyTextureSet(cookingStationGeo, 'crafting_table');
        const cookingPotBodyGeo = new THREE.CylinderGeometry(0.23, 0.19, 0.17, 8, 1, true);
        const cookingPotRimGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.035, 8);
        const cookingSoupGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.012, 8);
        const cookingPotMaterial = new THREE.MeshStandardMaterial({color: '#414644', roughness: 0.68, metalness: 0.35});
        const cookingSoupMaterial = new THREE.MeshStandardMaterial({color: '#c84334', roughness: 0.9});
        const furnaceGeo = blockGeo.clone();
        applyTextureSet(furnaceGeo, 'furnace');
        const pressGeo = blockGeo.clone();
        for (let face = 0; face < 6; face++) {
            setFaceUV(pressGeo, face, face === 5 ? pressTileStart + 1 :
                face === 2 ? pressTileStart + 2 : face === 3 ? pressTileStart + 3 : pressTileStart);
        }
        pressGeo.attributes.uv.needsUpdate = true;
        function createCookingStationModel(x, y, z) {
            const group = new THREE.Group();
            const base = new THREE.Mesh(cookingStationGeo, blockMat);
            base.position.set(x + 0.5, y + 0.5, z + 0.5);
            base.userData.worldPos = {x, y, z};
            base.userData.blockType = 'cooking_station';
            base.castShadow = true;
            base.receiveShadow = true;
            group.add(base);
            const pot = new THREE.Mesh(cookingPotBodyGeo, cookingPotMaterial);
            pot.position.set(x + 0.5, y + 0.98, z + 0.5);
            pot.castShadow = true;
            pot.receiveShadow = true;
            group.add(pot);
            const rim = new THREE.Mesh(cookingPotRimGeo, cookingPotMaterial);
            rim.position.set(x + 0.5, y + 1.075, z + 0.5);
            group.add(rim);
            const soup = new THREE.Mesh(cookingSoupGeo, cookingSoupMaterial);
            soup.position.set(x + 0.5, y + 1.1, z + 0.5);
            group.add(soup);
            return group;
        }
        const relicGeometries = Object.fromEntries(['relic_stone', 'prism_tile', 'protector'].map(type => {
            const geometry = blockGeo.clone();
            for (let face = 0; face < 6; face++) setFaceUV(geometry, face, blockIconTiles[type].side);
            geometry.attributes.uv.needsUpdate = true;
            return [type, geometry];
        }));
        const leavesGeo = blockGeo.clone();
        applyTextureSet(leavesGeo, 'leaves');
        const leavesMaterial = new THREE.MeshStandardMaterial({map: blockTexture, alphaTest: 0.35, roughness: 1, metalness: 0});
        const leavesDepthMaterial = new THREE.MeshDepthMaterial({
            map: blockTexture, alphaTest: 0.35, depthPacking: THREE.RGBADepthPacking
        });
        const shortGrassGeometry = new THREE.BufferGeometry();
        shortGrassGeometry.setAttribute('position', new THREE.Float32BufferAttribute([
            -0.5,-0.5,-0.5, 0.5,-0.5,0.5, 0.5,0.5,0.5, -0.5,0.5,-0.5,
            0.5,-0.5,-0.5, -0.5,-0.5,0.5, -0.5,0.5,0.5, 0.5,0.5,-0.5
        ], 3));
        shortGrassGeometry.setAttribute('uv', new THREE.Float32BufferAttribute([
            0,0, 1,0, 1,1, 0,1, 0,0, 1,0, 1,1, 0,1
        ], 2));
        shortGrassGeometry.setIndex([0,1,2, 0,2,3, 4,5,6, 4,6,7]);
        shortGrassGeometry.computeVertexNormals();
        const plantTextureNames = {short_grass: 'short_grass', tall_grass: 'tall_grass_top', fern: 'fern'};
        const plantMaterials = Object.fromEntries(Object.entries(plantTextureNames).map(([type, textureName]) => {
            const texture = new THREE.Texture();
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.generateMipmaps = false;
            const material = new THREE.MeshStandardMaterial({
                map: texture, side: THREE.DoubleSide, alphaTest: 0.35, roughness: 1
            });
            const image = new Image();
            image.onload = () => {
                texture.image = image;
                texture.needsUpdate = true;
            };
            image.onerror = error => console.error(`Failed to load ${type} texture:`, error);
            image.src = PixameTexturePacks.url(texturePack, 'block', textureName);
            return [type, material];
        }));
        const cropTextures = {
            wild_tomato: {
                rows: ['.......gg.......', '......gggg......', '.....gggggg.....', '......gggg......',
                    '.......gg.......', '..gg...gg...gg..', '.gggg..gg..gggg.', '.gggg..rr..gggg.',
                    '..ggg.rrrr.ggg..', '.....rrrrrr.....', '.....rrrrrr.....', '......rrrr......',
                    '.......rr.......', '.......gg.......', '......gggg......', '.......gg.......'],
                colors: {g: '#32783b', r: '#d9473c'}
            },
            wild_cucumber: {
                rows: ['.......gg.......', '......gggg......', '.....gggggg.....', '......gggg......',
                    '.......gg.......', '..gg...gg...gg..', '.gggg..gg..gggg.', '.gggg..cc..gggg.',
                    '..ggg..cc..ggg..', '.......cc.......', '.......cc.......', '.......cc.......',
                    '........c.......', '.......gg.......', '......gggg......', '.......gg.......'],
                colors: {g: '#32783b', c: '#5d963f'}
            },
            wild_lettuce: {
                rows: ['................', '................', '................', '................',
                    '....gg....gg....', '...gglgggglgg...', '..gglllllllg....', '.ggllLLLLllgg...',
                    '.gllLLLLLLllg...', '.ggllLLLLllgg...', '..glllllllcg....', '..ggllclllgg....',
                    '...gggggggg.....', '.....gggg.......', '......gg........', '................'],
                colors: {g: '#397b3d', c: '#609f40', l: '#91c653', L: '#c4ef79'}
            }
        };
        for (const [type, {rows, colors}] of Object.entries(cropTextures)) {
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 16;
            const context = canvas.getContext('2d');
            rows.forEach((row, y) => [...row].forEach((pixel, x) => {
                if (!colors[pixel]) return;
                context.fillStyle = colors[pixel];
                context.fillRect(x, y, 1, 1);
            }));
            const texture = new THREE.CanvasTexture(canvas);
            texture.magFilter = THREE.NearestFilter;
            texture.minFilter = THREE.NearestFilter;
            texture.generateMipmaps = false;
            plantMaterials[type] = new THREE.MeshStandardMaterial({
                map: texture, side: THREE.DoubleSide, alphaTest: 0.35, roughness: 1
            });
        }
        const treeGeometries = Object.fromEntries(treeSpecies.map((species, index) => {
            const log = blockGeo.clone();
            const leaves = blockGeo.clone();
            const start = 22 + index * 3;
            for (let face = 0; face < 6; face++) {
                setFaceUV(log, face, face === 2 || face === 3 ? start + 1 : start);
                setFaceUV(leaves, face, start + 2);
            }
            log.attributes.uv.needsUpdate = true;
            leaves.attributes.uv.needsUpdate = true;
            return [species, {log, leaves}];
        }));
        const caveGeometries = Object.fromEntries(caveBlockTypes.map((type, index) => {
            const geometry = blockGeo.clone();
            for (let face = 0; face < 6; face++) setFaceUV(geometry, face, caveTileStart + index);
            geometry.attributes.uv.needsUpdate = true;
            return [type, geometry];
        }));
        const glowMushroomMaterial = blockMat.clone();
        glowMushroomMaterial.emissive.setHex(0x782219);
        glowMushroomMaterial.emissiveIntensity = 0.7;
        const grassSideMaterial = blockMat.clone();
        grassSideMaterial.onBeforeCompile = shader => {
            shader.vertexShader = shader.vertexShader.replace(
                '#include <color_vertex>',
                '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.xyz = vec3(1.0);\n#endif'
            );
        };
        const grassMaterials = [grassSideMaterial, grassSideMaterial, biomeBlockMat, grassSideMaterial, grassSideMaterial, grassSideMaterial];
        const grassOverlayTexture = new THREE.Texture();
        grassOverlayTexture.magFilter = THREE.NearestFilter;
        grassOverlayTexture.minFilter = THREE.NearestFilter;
        grassOverlayTexture.generateMipmaps = false;
        const grassOverlayMaterial = new THREE.MeshStandardMaterial({
            map: grassOverlayTexture, transparent: true, alphaTest: 0.1, roughness: 0.9, metalness: 0
        });
        grassOverlayMaterial.visible = false;
        const grassOverlayGeo = blockGeo.clone();
        grassOverlayGeo.scale(1.002, 1, 1.002);
        grassOverlayGeo.clearGroups();
        for (const face of [0, 1, 4, 5]) grassOverlayGeo.addGroup(face * 6, 6, 0);
        function grassBiomeColor() {
            return [1, 1, 1];
        }
        function foliageBiomeColor() {
            return [1, 1, 1];
        }
        const waterCanvas = document.createElement('canvas');
        waterCanvas.width = 32;
        waterCanvas.height = 32;
        const waterContext = waterCanvas.getContext('2d');
        waterContext.fillStyle = '#3c9bc4';
        waterContext.fillRect(0, 0, 32, 32);
        const waterTexture = new THREE.CanvasTexture(waterCanvas);
        waterTexture.magFilter = THREE.NearestFilter;
        waterTexture.minFilter = THREE.NearestFilter;
        waterTexture.wrapS = THREE.RepeatWrapping;
        waterTexture.wrapT = THREE.RepeatWrapping;
        waterTexture.repeat.set(2, 2);
        const waterMaterial = new THREE.MeshStandardMaterial({
            map: waterTexture,
            color: 0xffffff,
            roughness: 0.45,
            metalness: 0,
            transparent: true,
            opacity: 0.88,
            depthWrite: false
        });

        function addBlockInstances(targetGroup, blocks, geometry, material, blockType = null, castsShadow = true) {
            if (blocks.length === 0) return;
            const mesh = new THREE.InstancedMesh(geometry, material, blocks.length);
            mesh.userData.blockRecords = blocks;
            mesh.userData.blockType = blockType;
            mesh.userData.blockShadowCaster = castsShadow;
            const matrix = new THREE.Matrix4();
            const rotation = new THREE.Quaternion();
            const position = new THREE.Vector3();
            const scale = new THREE.Vector3(1, 1, 1);
            const instanceColor = new THREE.Color();
            for (let i = 0; i < blocks.length; i++) {
                const [x, y, z, height = 1, colorR, colorG, colorB] = blocks[i];
                position.set(x + 0.5, y + height / 2, z + 0.5);
                scale.set(1, height, 1);
                matrix.compose(position, rotation, scale);
                mesh.setMatrixAt(i, matrix);
                if (colorR !== undefined) {
                    instanceColor.setRGB(colorR, colorG, colorB);
                    mesh.setColorAt(i, instanceColor);
                }
            }
            mesh.instanceMatrix.needsUpdate = true;
            if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
            mesh.castShadow = castsShadow;
            mesh.receiveShadow = true;
            mesh.frustumCulled = false;
            targetGroup.add(mesh);
            return mesh;
        }

        function addWaterInstances(targetGroup, cells, waterAt = () => false) {
            const visibleCells = [];
            for (const [x, y, z, height = 1] of cells) {
                if (height === 1) {
                    if (!placedBlocks.has(blockKey(x, y, z))) visibleCells.push([x, y, z, 1]);
                } else if (!placedBlocks.has(blockKey(x, y, z)) && !placedBlocks.has(blockKey(x, y + 1, z))) {
                    visibleCells.push([x, y, z, height]);
                } else {
                    for (let dy = 0; dy < height; dy++) {
                        if (!placedBlocks.has(blockKey(x, y + dy, z))) visibleCells.push([x, y + dy, z, 1]);
                    }
                }
            }
            if (visibleCells.length === 0) return;
            const waterBlocks = new Set();
            for (const [x, y, z, height] of visibleCells) {
                for (let dy = 0; dy < height; dy++) waterBlocks.add(blockKey(x, y + dy, z));
            }
            const positions = [], normals = [], uvs = [], indices = [];
            const faces = [
                [1, 0, 0, [[1,0,0],[1,1,0],[1,1,1],[1,0,1]]],
                [-1, 0, 0, [[0,0,1],[0,1,1],[0,1,0],[0,0,0]]],
                [0, 1, 0, [[0,1,1],[1,1,1],[1,1,0],[0,1,0]]],
                [0, -1, 0, [[0,0,0],[1,0,0],[1,0,1],[0,0,1]]],
                [0, 0, 1, [[1,0,1],[1,1,1],[0,1,1],[0,0,1]]],
                [0, 0, -1, [[0,0,0],[0,1,0],[1,1,0],[1,0,0]]]
            ];
            for (const key of waterBlocks) {
                const [x, y, z] = key.split(',').map(Number);
                for (const [dx, dy, dz, corners] of faces) {
                    const nx = x + dx, ny = y + dy, nz = z + dz;
                    if (waterBlocks.has(blockKey(nx, ny, nz)) || waterAt(nx, ny, nz)) continue;
                    const first = positions.length / 3;
                    for (const [vx, vy, vz] of corners) {
                        positions.push(x + vx, y + vy, z + vz);
                        normals.push(dx, dy, dz);
                    }
                    uvs.push(0, 0, 0, 1, 1, 1, 1, 0);
                    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
                }
            }
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
            geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
            geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
            geometry.setIndex(indices);
            const mesh = new THREE.Mesh(geometry, waterMaterial);
            mesh.userData.blockRecords = visibleCells;
            mesh.userData.ownedTerrainGeometry = true;
            mesh.castShadow = false;
            mesh.receiveShadow = false;
            mesh.frustumCulled = false;
            mesh.renderOrder = 1;
            targetGroup.add(mesh);
        }

        function createBlockMesh(worldX, worldY, worldZ, textureSet) {
            const geo = blockGeo.clone();
            applyTextureSet(geo, textureSet);
            const cube = new THREE.Mesh(geo, blockMat);
            cube.position.set(worldX + 0.5, worldY + 0.5, worldZ + 0.5);
            cube.castShadow = true;
            cube.receiveShadow = true;
            cube.userData.worldPos = {x: worldX, y: worldY, z: worldZ};
            return cube;
        }

        let terrainSeed = roomSeeds[roomId];
        const terrainSampler = PixameTerrain.create(terrainSeed);
        function sampleTerrainColumn(x, z) {
            return terrainSampler.sampleTerrainColumn(x, z);
        }
        const villageGenerator = PixameVillages.create(terrainSeed, sampleTerrainColumn);
        function clamp01(value) {
            return Math.max(0, Math.min(1, value));
        }

        const mountainAnchorCache = new Map();
        function mountainProfileAt(x, z) {
            const seed = roomSeeds[roomId];
            return PixameCaves.mountainProfile(x, z, seed, (anchorX, anchorZ) => {
                const key = `${seed},${anchorX},${anchorZ}`;
                if (!mountainAnchorCache.has(key)) {
                    if (mountainAnchorCache.size >= 256) mountainAnchorCache.delete(mountainAnchorCache.keys().next().value);
                    mountainAnchorCache.set(key, sampleTerrainColumn(anchorX, anchorZ));
                }
                return mountainAnchorCache.get(key);
            });
        }

        function mountainSupportAt(profile, y) {
            return !!profile && (profile.support && y >= profile.floor && y <= profile.ceiling ||
                profile.beam && y === profile.ceiling);
        }

        function sampleTerrainHeight(worldX, worldZ) {
            const cellX = Math.floor(worldX);
            const cellZ = Math.floor(worldZ);
            let height = activeWaterCells.has(terrainColumnKey(cellX, cellZ)) ? -1 : sampleTerrainColumn(cellX, cellZ).height;
            const profile = mountainProfileAt(cellX, cellZ);
            while (height > 0 && (removedBlocks.has(blockKey(cellX, height - 1, cellZ)) ||
                PixameCaves.contains(profile, height - 1) && !mountainSupportAt(profile, height - 1))) height--;
            const placed = placedColumns.get(terrainColumnKey(cellX, cellZ));
            if (placed) {
                for (const [y, type] of placed) if (!plantBlockTypes.has(type)) height = Math.max(height, y + 1);
            }
            return height;
        }

        function isWaterAt(worldX, worldZ) {
            const cellX = Math.floor(worldX);
            const cellZ = Math.floor(worldZ);
            return activeWaterCells.has(terrainColumnKey(cellX, cellZ)) || sampleTerrainColumn(cellX, cellZ).isWater;
        }

        function caveProfileAt(x, z) {
            return PixameCaves.sample(x, z, roomSeeds[roomId], PixameBiomes.sampleClimate(x, z, roomSeeds[roomId]));
        }

        function isCaveAir(x, y, z) {
            return y > worldBottomY && y < -4 && PixameCaves.contains(caveProfileAt(x, z), y);
        }

        function waterSurfaceAt(worldX, feetY, worldZ) {
            const x = Math.floor(worldX), z = Math.floor(worldZ);
            if (feetY >= -1 && feetY < waterLevel && isWaterAt(worldX, worldZ) &&
                !placedBlocks.has(blockKey(x, Math.floor(feetY), z))) return waterLevel;
            if (feetY <= worldBottomY) return null;
            const cave = caveProfileAt(x, z);
            return cave?.water && feetY >= cave.floor && feetY < cave.floor + 1 &&
                !placedBlocks.has(blockKey(x, cave.floor, z)) ? cave.floor + 1 : null;
        }

        const oreVeinCache = new Map();
        function undergroundBlockType(x, y, z) {
            if (y === worldBottomY) return 'bedrock';
            const vx = Math.floor(x / 4), vy = Math.floor(y / 4), vz = Math.floor(z / 4);
            const seed = roomSeeds[roomId];
            const cacheKey = `${seed},${vx},${vy},${vz}`;
            let vein = oreVeinCache.get(cacheKey);
            if (!vein) {
                const random = salt => {
                    const value = Math.sin(vx * 127.1 + vy * 311.7 + vz * 74.7 + seed * 0.017 + salt * 91.3) * 43758.5453;
                    return value - Math.floor(value);
                };
                const centerX = vx * 4 + 2, centerY = vy * 4 + 2, centerZ = vz * 4 + 2;
                const cave = caveProfileAt(centerX, centerZ);
                const mountain = mountainProfileAt(centerX, centerZ);
                const nearCave = [cave, mountain].some(profile => profile &&
                    centerY >= profile.floor - 5 && centerY <= profile.ceiling + 5);
                const cells = new Set();
                if (random(0) < (nearCave ? 0.8 : 0.35)) {
                    const coords = [[Math.floor(random(1) * 4), Math.floor(random(2) * 4), Math.floor(random(3) * 4)]];
                    cells.add(coords[0].join(','));
                    const size = nearCave ? 3 : 8;
                    while (coords.length < size) {
                        const options = [];
                        for (const [cx, cy, cz] of coords) {
                            for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                                const next = [cx + dx, cy + dy, cz + dz];
                                if (next.every(value => value >= 0 && value < 4) && !cells.has(next.join(','))) options.push(next);
                            }
                        }
                        const next = options[Math.floor(random(10 + coords.length) * options.length)];
                        coords.push(next);
                        cells.add(next.join(','));
                    }
                }
                const kind = random(8);
                const type = kind < 0.38 ? 'coal_ore' : kind < 0.75 ? (random(18) < 0.3 ? 'zinc_ore' : 'iron_ore')
                    : kind < 0.91 && vy * 4 + 3 <= -8 ? 'gold_ore'
                    : kind >= 0.91 && vy * 4 + 3 <= -15 ? 'diamond_ore' : 'iron_ore';
                vein = {cells, type};
                if (oreVeinCache.size >= 32768) oreVeinCache.delete(oreVeinCache.keys().next().value);
                oreVeinCache.set(cacheKey, vein);
            }
            return vein.cells.has(`${x - vx * 4},${y - vy * 4},${z - vz * 4}`) ? vein.type : 'stone';
        }

        function addGroupedBlock(blocksByType, type, block) {
            if (!blocksByType.has(type)) blocksByType.set(type, []);
            blocksByType.get(type).push(block);
        }

        const createMechanicalModel = createMechanicalVisuals(THREE, mechanicalRotors, blockKey, document);

        function buildTerrainChunk(chunkX, chunkZ, lod, caveDetail = false) {
            const chunkGroup = new THREE.Group();
            const highGrass = [];
            const highDirt = [];
            const highStone = [];
            const highIronOre = [];
            const highExtraOres = new Map();
            const addUnderground = (type, block) => {
                if (type === 'bedrock') highBedrock.push(block);
                else if (type === 'iron_ore') highIronOre.push(block);
                else if (extraOreTypes.includes(type)) addGroupedBlock(highExtraOres, type, block);
                else highStone.push(block);
            };
            const highBedrock = [];
            const highSand = [];
            const highSnow = [];
            const highWood = [];
            const highPlanks = [];
            const highSpeciesPlanks = new Map();
            const highCraftingTables = [];
            const highPressTables = [];
            const highFurnaces = [];
            const highLeaves = [];
            const highCaveBlocks = new Map();
            const highRelicBlocks = new Map();
            const treeBlocks = new Map();
            const plantBlocks = Object.fromEntries([...plantBlockTypes].map(type => [type, []]));
            const naturalGrassCandidates = [];
            const lowTerrainBlocks = new Map();
            const lowPlacedBlocks = new Map();
            const waterCells = [];
            const waterBed = [];
            const caveWaterCells = [];
            const treeKeys = [];
            const startX = chunkX * chunkSize;
            const startZ = chunkZ * chunkSize;
            const editedNeighbors = new Set();
            const editedNeighborColumns = new Set();
            if (lod === 'high' || lod === 'surface') {
                for (const edits of [removedBlocks, placedBlocks.keys()]) {
                    for (const key of edits) {
                        const [x, y, z] = key.split(',').map(Number);
                        if (y < -1 || x < startX - 1 || x > startX + chunkSize ||
                            z < startZ - 1 || z > startZ + chunkSize) continue;
                        for (const [dx, dy, dz] of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                            editedNeighbors.add(blockKey(x + dx, y + dy, z + dz));
                            if (y + dy >= 0) editedNeighborColumns.add(terrainColumnKey(x + dx, z + dz));
                        }
                    }
                }
            }
            if (lod === 'high') {
                const exposed = new Set();
                for (const key of removedBlocks) {
                    const [x, y, z] = key.split(',').map(Number);
                    if (y < worldBottomY || y > 0) continue;
                    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                        const bx = x + dx, by = y + dy, bz = z + dz;
                        if (bx < startX || bx >= startX + chunkSize || bz < startZ || bz >= startZ + chunkSize ||
                            by < worldBottomY || by >= 0) continue;
                        const neighborKey = blockKey(bx, by, bz);
                        if (exposed.has(neighborKey) || placedBlocks.has(neighborKey) ||
                            (by > worldBottomY && removedBlocks.has(neighborKey)) || isCaveAir(bx, by, bz)) continue;
                        if (isWaterAt(bx + 0.5, bz + 0.5) && by >= -3) continue;
                        exposed.add(neighborKey);
                        const type = undergroundBlockType(bx, by, bz);
                        addUnderground(type, [bx, by, bz]);
                    }
                }
                if (caveDetail) {
                    const profiles = new Map();
                    const profileAt = (x, z) => {
                        const key = `${x},${z}`;
                        if (!profiles.has(key)) profiles.set(key, caveProfileAt(x, z));
                        return profiles.get(key);
                    };
                    const inside = (x, y, z) => y > worldBottomY && y < -4 && PixameCaves.contains(profileAt(x, z), y);
                    for (let x = startX - 1; x <= startX + chunkSize; x++) {
                        for (let z = startZ - 1; z <= startZ + chunkSize; z++) {
                            const cave = profileAt(x, z);
                            if (!cave) continue;
                            const ownColumn = x >= startX && x < startX + chunkSize && z >= startZ && z < startZ + chunkSize;
                            if (ownColumn && cave.water) caveWaterCells.push([x, cave.floor, z]);
                            if (ownColumn && cave.biome === 'fungal' && !cave.water &&
                                Math.abs(Math.sin(x * 91.7 + z * 173.3)) > 0.995 && cave.floor + 1 <= cave.ceiling) {
                                for (const [y, type] of [[cave.floor, 'mushroom_stem'], [cave.floor + 1, 'glow_mushroom']]) {
                                    const key = blockKey(x, y, z);
                                    if (removedBlocks.has(key) || placedBlocks.has(key)) continue;
                                    treeKeys.push(key);
                                    addGroupedBlock(highCaveBlocks, type, [x, y, z]);
                                }
                            }
                            for (let y = cave.floor; y <= cave.ceiling; y++) {
                                for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
                                    const bx = x + dx, by = y + dy, bz = z + dz;
                                    if (bx < startX || bx >= startX + chunkSize || bz < startZ || bz >= startZ + chunkSize ||
                                        by < worldBottomY || by >= 0 || inside(bx, by, bz)) continue;
                                    const key = blockKey(bx, by, bz);
                                    if (exposed.has(key) || placedBlocks.has(key) || (by > worldBottomY && removedBlocks.has(key))) continue;
                                    exposed.add(key);
                                    if (by === worldBottomY) highBedrock.push([bx, by, bz]);
                                    else {
                                        const type = undergroundBlockType(bx, by, bz);
                                        if (type !== 'stone' || cave.biome === 'fungal') addUnderground(type, [bx, by, bz]);
                                        else addGroupedBlock(highCaveBlocks, cave.biome === 'ice' ? 'packed_ice' : 'moss_block', [bx, by, bz]);
                                    }
                                }
                            }
                        }
                    }
                }
            }
            const columns = new Map();
            const waterKeys = [];
            const queue = [];
            const cellKey = (x, z) => `${x},${z}`;
            const columnAt = (x, z) => {
                const key = cellKey(x, z);
                if (!columns.has(key)) columns.set(key, sampleTerrainColumn(x, z));
                return columns.get(key);
            };
            const mountainProfiles = new Map();
            const mountainAt = (x, z) => {
                const key = cellKey(x, z);
                if (!mountainProfiles.has(key)) mountainProfiles.set(key, mountainProfileAt(x, z));
                return mountainProfiles.get(key);
            };
            const minX = startX - waterSpreadRadius;
            const maxX = startX + chunkSize + waterSpreadRadius;
            const minZ = startZ - waterSpreadRadius;
            const maxZ = startZ + chunkSize + waterSpreadRadius;
            const filled = new Map();

            for (let x = minX; x < maxX; x++) {
                for (let z = minZ; z < maxZ; z++) {
                    if (columnAt(x, z).isWater) {
                        const key = cellKey(x, z);
                        filled.set(key, 0);
                        queue.push([x, z, 0]);
                    }
                }
            }

            for (let i = 0; i < queue.length; i++) {
                const [x, z, distance] = queue[i];
                if (distance >= waterSpreadRadius) continue;
                for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                    const nextX = x + dx;
                    const nextZ = z + dz;
                    if (nextX < minX || nextX >= maxX || nextZ < minZ || nextZ >= maxZ) continue;
                    const key = cellKey(nextX, nextZ);
                    if (filled.has(key)) continue;
                    const column = columnAt(nextX, nextZ);
                    if (column.height > 1 || column.snowWeight >= 0.6 ||
                        placedBlocks.has(blockKey(nextX, -1, nextZ)) || placedBlocks.has(blockKey(nextX, 0, nextZ))) continue;
                    let open = true;
                    for (let y = -1; y < Math.min(column.height, waterLevel); y++) {
                        if (!removedBlocks.has(blockKey(nextX, y, nextZ))) {
                            open = false;
                            break;
                        }
                    }
                    if (!open) continue;
                    filled.set(key, distance + 1);
                    queue.push([nextX, nextZ, distance + 1]);
                }
            }

            const village = villageGenerator.forChunk(chunkX, chunkZ);
            const villageKeys = new Set(village.blocks.map(([x, y, z]) => blockKey(x, y, z)));
            for (const [x, y, z, type] of village.blocks) {
                const key = blockKey(x, y, z);
                if (removedBlocks.has(key) || placedBlocks.has(key)) continue;
                treeKeys.push(key);
                const species = treeSpecies.find(entry => type === treeBlockType(entry, 'wood'));
                if (species) {
                    if (!treeBlocks.has(species)) treeBlocks.set(species, {wood: [], leaves: []});
                    treeBlocks.get(species).wood.push([x, y, z]);
                } else if (lod !== 'high') {
                    addGroupedBlock(lowPlacedBlocks, type, [x, y, z]);
                } else if (type !== 'planks' && plankTypes.includes(type)) {
                    addGroupedBlock(highSpeciesPlanks, type, [x, y, z]);
                } else {
                    const target = type === 'wood' ? highWood : type === 'planks' ? highPlanks :
                        type === 'stone' ? highStone : type === 'sand' ? highSand : highDirt;
                    target.push([x, y, z]);
                }
            }
            const ruinBlocks = PixameRuins.blocksForChunk(chunkX, chunkZ, roomSeeds[roomId], columnAt);
            const ruinKeys = new Set(ruinBlocks.map(([x, y, z]) => blockKey(x, y, z)));
            const ruinArea = ruinBlocks.length ? {
                minX: Math.min(...ruinBlocks.map(block => block[0])) - 2,
                maxX: Math.max(...ruinBlocks.map(block => block[0])) + 2,
                minZ: Math.min(...ruinBlocks.map(block => block[2])) - 2,
                maxZ: Math.max(...ruinBlocks.map(block => block[2])) + 2
            } : null;
            for (const [x, y, z, type = 'relic_stone'] of ruinBlocks) {
                const key = blockKey(x, y, z);
                if (removedBlocks.has(key) || placedBlocks.has(key) || villageKeys.has(key) ||
                    PixameCaves.contains(mountainAt(x, z), y - 1)) continue;
                treeKeys.push(key);
                if (lod !== 'high') addGroupedBlock(lowPlacedBlocks, type, [x, y, z]);
                else if (type === 'wood') highWood.push([x, y, z]);
                else if (type === 'planks') highPlanks.push([x, y, z]);
                else if (type === 'stone') highStone.push([x, y, z]);
                else if (type === 'sand') highSand.push([x, y, z]);
                else addGroupedBlock(highRelicBlocks, type, [x, y, z]);
            }
            for (let x = startX; x < startX + chunkSize; x++) {
                for (let z = startZ; z < startZ + chunkSize; z++) {
                    const column = columnAt(x, z);
                    const height = column.height;
                    const isWater = filled.has(cellKey(x, z));
                    if (isWater) {
                        waterCells.push([x, -1, z, 2]);
                        waterKeys.push(cellKey(x, z));
                        if (!removedBlocks.has(blockKey(x, -3, z))) waterBed.push([x, -3, z]);
                        if (!removedBlocks.has(blockKey(x, -2, z))) waterBed.push([x, -2, z]);
                    }
                    if (isWater) continue;
                    const mountainCave = height > 2 ? mountainAt(x, z) : null;
                    const openSurface = PixameCaves.contains(mountainCave, height - 1);
                    if (column.surfaceType === 'grass' && column.snowWeight < 0.5 &&
                        !openSurface &&
                        !removedBlocks.has(blockKey(x, height - 1, z)) &&
                        !removedBlocks.has(blockKey(x, height, z)) &&
                        !placedBlocks.has(blockKey(x, height, z))) {
                        const cropValue = Math.sin(x * 73.31 + z * 29.17 + roomSeeds[roomId]) * 38291.517;
                        const hasExistingCrop = cropValue - Math.floor(cropValue) < 0.004;
                        const lettuceValue = Math.sin(x * 57.31 + z * 83.19 + roomSeeds[roomId]) * 27891.173;
                        const hasLettuce = !hasExistingCrop && lettuceValue - Math.floor(lettuceValue) < 0.002;
                        const grassValue = Math.sin(x * 91.21 + z * 173.17 + roomSeeds[roomId]) * 43758.5453;
                        if (!hasLettuce && grassValue - Math.floor(grassValue) < 0.18) {
                            const variantValue = Math.sin(x * 37.17 + z * 91.73 + roomSeeds[roomId]) * 24634.6345;
                            const variant = variantValue - Math.floor(variantValue);
                            const type = variant < 0.42 ? 'short_grass' : variant < 0.76 ? 'tall_grass' : 'fern';
                            naturalGrassCandidates.push([type, x, height, z, 1, ...grassBiomeColor(column)]);
                        }
                        if (hasExistingCrop) {
                            const cropVariant = Math.sin(x * 19.73 + z * 61.29 + roomSeeds[roomId]) * 12719.431;
                            const type = cropVariant - Math.floor(cropVariant) < 0.5 ? 'wild_tomato' : 'wild_cucumber';
                            naturalGrassCandidates.push([type, x, height, z, 1, 1, 1, 1]);
                        } else if (hasLettuce) {
                            naturalGrassCandidates.push(['wild_lettuce', x, height, z, 1, 1, 1, 1]);
                        }
                    }
                    if (lod !== 'high') {
                        const neighbors = [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]];
                        const nearbyCaves = [mountainCave, ...neighbors.map(([nx, nz]) => mountainAt(nx, nz))].filter(Boolean);
                        const visibleBottom = Math.max(0, Math.min(height - 1,
                            ...neighbors.map(([nx, nz]) => {
                                const neighbor = columnAt(nx, nz);
                                return filled.has(cellKey(nx, nz)) || neighbor.isWater ? 0 : neighbor.height;
                            }), ...nearbyCaves.map(cave => cave.floor - 1)));
                        const bottom = editedNeighborColumns.has(terrainColumnKey(x, z)) ? 0 : visibleBottom;
                        for (let y = bottom; y < height; y++) {
                            const key = blockKey(x, y, z);
                            if (y < visibleBottom && !editedNeighbors.has(key)) continue;
                            if (removedBlocks.has(key) || placedBlocks.has(key)) continue;
                            if (PixameCaves.contains(mountainCave, y)) {
                                if (mountainSupportAt(mountainCave, y)) addGroupedBlock(lowPlacedBlocks, 'wood', [x, y, z]);
                                continue;
                            }
                            const type = column.surfaceType === 'sand' ? 'sand'
                                : y === height - 1 ? (column.surfaceType === 'snow' ? 'snow' : 'grass')
                                : y < height - 3 ? (mountainCave && y >= mountainCave.floor - 2 &&
                                    y <= mountainCave.ceiling + 2 ? undergroundBlockType(x, y, z) : 'stone')
                                : 'dirt';
                            addGroupedBlock(lowTerrainBlocks, type, type === 'grass'
                                ? [x, y, z, 1, ...grassBiomeColor(column)] : [x, y, z]);
                        }
                    } else {
                        const neighbors = [[x - 1, z], [x + 1, z], [x, z - 1], [x, z + 1]];
                        let enclosedHeight = 0;
                        if (height > 2 && x > startX && x < startX + chunkSize - 1 &&
                            z > startZ && z < startZ + chunkSize - 1 && !mountainCave) {
                            const minimum = Math.min(height - 1, ...neighbors.map(([nx, nz]) => columnAt(nx, nz).height));
                            if (minimum > 1 && neighbors.every(([nx, nz]) => !filled.has(cellKey(nx, nz)) && !mountainAt(nx, nz))) {
                                enclosedHeight = minimum;
                            }
                        }
                        for (let y = 0; y < height; y++) {
                            const key = blockKey(x, y, z);
                            if (removedBlocks.has(key)) continue;
                            if (PixameCaves.contains(mountainCave, y)) {
                                if (mountainSupportAt(mountainCave, y) && !placedBlocks.has(key)) highWood.push([x, y, z]);
                                continue;
                            }
                            if (y > 0 && y < enclosedHeight && !editedNeighbors.has(key)) continue;
                            if (column.surfaceType === 'sand') {
                                highSand.push([x, y, z]);
                            } else if (y === height - 1 && column.surfaceType === 'snow') {
                                highSnow.push([x, y, z]);
                            } else if (y === height - 1) {
                                const tint = grassBiomeColor(column);
                                highGrass.push([x, y, z, 1, ...tint]);
                            } else if (y < height - 3) {
                                const type = mountainCave && y >= mountainCave.floor - 2 &&
                                    y <= mountainCave.ceiling + 2 ? undergroundBlockType(x, y, z) : 'stone';
                                addUnderground(type, [x, y, z]);
                            } else {
                                highDirt.push([x, y, z]);
                            }
                        }
                    }

                    const treeValue = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
                    const treeRoll = treeValue - Math.floor(treeValue);
                    if (openSurface || !column.treeSpecies || treeRoll >= column.treeDensity ||
                        ruinArea && x >= ruinArea.minX && x <= ruinArea.maxX && z >= ruinArea.minZ && z <= ruinArea.maxZ ||
                        village.village && Math.abs(x - village.village.centerX) <= PixameVillages.villageRadius + 2 &&
                            Math.abs(z - village.village.centerZ) <= PixameVillages.villageRadius + 2 ||
                        x < startX + 2 || x >= startX + chunkSize - 2 || z < startZ + 2 || z >= startZ + chunkSize - 2) continue;

                    const heightValue = Math.sin(x * 269.5 + z * 183.3) * 15731.743;
                    const variation = Math.floor((heightValue - Math.floor(heightValue)) * 6);
                    const species = column.treeSpecies;
                    const trunkHeight = (species === 'jungle' ? 7 : species === 'spruce' || species === 'birch' ? 5 : 4) + variation;
                    const treeBaseY = height;
                    if (!treeBlocks.has(species)) treeBlocks.set(species, {wood: [], leaves: []});
                    const thisTree = new Set();
                    const addTreeBlock = (treeX, treeY, treeZ, type) => {
                        const key = blockKey(treeX, treeY, treeZ);
                        if (thisTree.has(key) || ruinKeys.has(key) || villageKeys.has(key) || removedBlocks.has(key) || placedBlocks.has(key)) return;
                        thisTree.add(key);
                        treeKeys.push(key);
                        treeBlocks.get(species)[type].push(type === 'leaves'
                            ? [treeX, treeY, treeZ, 1, ...foliageBiomeColor(column, species)]
                            : [treeX, treeY, treeZ]);
                    };
                    for (let y = treeBaseY; y < treeBaseY + trunkHeight; y++) {
                        addTreeBlock(x, y, z, 'wood');
                    }
                    const branchValue = Math.sin(x * 47.91 + z * 181.43 + roomSeeds[roomId]) * 32719.73;
                    const branchCount = 2 + Math.floor((branchValue - Math.floor(branchValue)) * 4);
                    const directions = [[1, 0], [0, 1], [-1, 0], [0, -1]];
                    const directionOffset = Math.floor((heightValue - Math.floor(heightValue)) * 4);
                    for (let i = 0; i < branchCount; i++) {
                        const [dx, dz] = directions[(i + directionOffset) % directions.length];
                        const branchY = treeBaseY + trunkHeight - 2 - (i % 3);
                        addTreeBlock(x + dx, branchY, z + dz, 'wood');
                        addTreeBlock(x + dx * 2, branchY + (i % 2), z + dz * 2, 'wood');
                        addTreeBlock(x + dx * 2, branchY + 1 + (i % 2), z + dz * 2, 'leaves');
                    }
                    const canopyLayers = species === 'spruce' ? [
                        {offset: -3, radius: 2}, {offset: -2, radius: 1}, {offset: -1, radius: 2},
                        {offset: 0, radius: 1}, {offset: 1, radius: 0}
                    ] : species === 'acacia' ? [
                        {offset: -1, radius: 2}, {offset: 0, radius: 2}, {offset: 1, radius: 1}
                    ] : [
                        {offset: -2, radius: 2},
                        {offset: -1, radius: 2},
                        {offset: 0, radius: 1},
                        {offset: 1, radius: 0}
                    ];
                    for (const layer of canopyLayers) {
                        const leafY = treeBaseY + trunkHeight + layer.offset;
                        for (let dx = -layer.radius; dx <= layer.radius; dx++) {
                            for (let dz = -layer.radius; dz <= layer.radius; dz++) {
                                if (Math.abs(dx) === layer.radius && Math.abs(dz) === layer.radius && layer.radius > 1) continue;
                                if (dx === 0 && dz === 0 && leafY < treeBaseY + trunkHeight) continue;
                                addTreeBlock(x + dx, leafY, z + dz, 'leaves');
                            }
                        }
                    }
                }
            }

            for (let x = startX; x < startX + chunkSize; x++) {
                for (let z = startZ; z < startZ + chunkSize; z++) {
                    const placed = placedColumns.get(terrainColumnKey(x, z));
                    if (!placed) continue;
                    for (const [y, type] of placed) {
                        const treeKind = treeSpecies.find(species => type === treeBlockType(species, 'wood') || type === treeBlockType(species, 'leaves'));
                        if (type === 'cooking_station') {
                            chunkGroup.add(createCookingStationModel(x, y, z));
                        } else if (mechanicalTypes.has(type)) {
                            chunkGroup.add(createMechanicalModel(type, x, y, z, mechanicalOrientations.get(blockKey(x, y, z))));
                        } else if (plantBlockTypes.has(type)) {
                            plantBlocks[type].push([x, y, z, 1, ...grassBiomeColor(columnAt(x, z))]);
                        } else if (type === 'relic_stone' || type === 'prism_tile' || type === 'protector') {
                            addGroupedBlock(lod === 'high' ? highRelicBlocks : lowPlacedBlocks, type, [x, y, z]);
                        } else if (caveBlockTypes.includes(type)) {
                            const grouped = lod === 'high' ? highCaveBlocks : lowPlacedBlocks;
                            addGroupedBlock(grouped, type, [x, y, z]);
                        } else if (extraOreTypes.includes(type)) {
                            addGroupedBlock(lod === 'high' ? highExtraOres : lowPlacedBlocks, type, [x, y, z]);
                        } else if (plankTypes.includes(type) && type !== 'planks') {
                            addGroupedBlock(lod === 'high' ? highSpeciesPlanks : lowPlacedBlocks, type, [x, y, z]);
                        } else if (treeKind) {
                            const part = type === treeBlockType(treeKind, 'wood') ? 'wood' : 'leaves';
                            if (!treeBlocks.has(treeKind)) treeBlocks.set(treeKind, {wood: [], leaves: []});
                            treeBlocks.get(treeKind)[part].push(part === 'leaves'
                                ? [x, y, z, 1, ...foliageBiomeColor(columnAt(x, z), treeKind)] : [x, y, z]);
                        } else if (lod !== 'high') {
                            addGroupedBlock(lowPlacedBlocks, type, type === 'grass'
                                ? [x, y, z, 1, ...grassBiomeColor(columnAt(x, z))]
                                : type === 'leaves' ? [x, y, z, 1, ...foliageBiomeColor(columnAt(x, z), 'oak')]
                                : [x, y, z]);
                        } else {
                            const blocks = type === 'grass' ? highGrass : type === 'sand' ? highSand : type === 'snow' ? highSnow : type === 'wood' ? highWood : type === 'planks' ? highPlanks : type === 'crafting_table' ? highCraftingTables : type === 'press_table' ? highPressTables : type === 'furnace' ? highFurnaces : type === 'leaves' ? highLeaves : type === 'iron_ore' ? highIronOre : type === 'stone' ? highStone : highDirt;
                            blocks.push(type === 'grass' ? [x, y, z, 1, ...grassBiomeColor(columnAt(x, z))]
                                : type === 'leaves' ? [x, y, z, 1, ...foliageBiomeColor(columnAt(x, z), 'oak')]
                                : [x, y, z]);
                        }
                    }
                }
            }

            const treeKeySet = new Set(treeKeys);
            for (const [type, x, y, z, ...record] of naturalGrassCandidates) {
                if (!treeKeySet.has(blockKey(x, y, z))) plantBlocks[type].push([x, y, z, ...record]);
            }
            for (const type of plantBlockTypes) {
                addBlockInstances(chunkGroup, plantBlocks[type], shortGrassGeometry, plantMaterials[type], type, false);
            }
            if (lod === 'high') {
                addBlockInstances(chunkGroup, highGrass, grassGeo, grassMaterials, 'grass');
                addBlockInstances(chunkGroup, highGrass, grassOverlayGeo, [grassOverlayMaterial], 'grass', false);
                addBlockInstances(chunkGroup, highDirt, dirtGeo, blockMat, 'dirt');
                addBlockInstances(chunkGroup, highStone, stoneGeo, blockMat, 'stone');
                addBlockInstances(chunkGroup, highIronOre, ironOreGeo, blockMat, 'iron_ore');
                for (const [type, blocks] of highExtraOres) addBlockInstances(chunkGroup, blocks, extraOreGeometries[type], blockMat, type);
                addBlockInstances(chunkGroup, highBedrock, bedrockGeo, blockMat, 'bedrock');
                addBlockInstances(chunkGroup, highSand, sandGeo, blockMat, 'sand');
                addBlockInstances(chunkGroup, highSnow, snowGeo, blockMat, 'snow');
                addBlockInstances(chunkGroup, highWood, woodGeo, blockMat, 'wood');
                addBlockInstances(chunkGroup, highPlanks, planksGeo, blockMat, 'planks');
                for (const [type, blocks] of highSpeciesPlanks) addBlockInstances(chunkGroup, blocks, plankGeometries[type], blockMat, type);
                addBlockInstances(chunkGroup, highCraftingTables, craftingTableGeo, blockMat, 'crafting_table');
                addBlockInstances(chunkGroup, highPressTables, pressGeo, blockMat, 'press_table');
                addBlockInstances(chunkGroup, highFurnaces, furnaceGeo, blockMat, 'furnace');
                const placedLeaves = addBlockInstances(chunkGroup, highLeaves, leavesGeo, leavesMaterial, 'leaves');
                if (placedLeaves) placedLeaves.userData.foliageSpecies = 'oak';
                for (const [type, blocks] of highCaveBlocks) {
                    addBlockInstances(chunkGroup, blocks, caveGeometries[type], type === 'glow_mushroom' ? glowMushroomMaterial : blockMat, type);
                }
                for (const [type, blocks] of highRelicBlocks) {
                    addBlockInstances(chunkGroup, blocks, relicGeometries[type], blockMat, type);
                }
            } else {
                const geometries = {
                    grass: grassGeo, dirt: dirtGeo, sand: sandGeo, snow: snowGeo, wood: woodGeo,
                    leaves: leavesGeo, stone: stoneGeo, iron_ore: ironOreGeo, bedrock: bedrockGeo,
                    planks: planksGeo, crafting_table: craftingTableGeo, press_table: pressGeo, furnace: furnaceGeo, ...plankGeometries, ...caveGeometries, ...relicGeometries, ...extraOreGeometries
                };
                for (const blocksByType of [lowTerrainBlocks, lowPlacedBlocks]) {
                    for (const [type, blocks] of blocksByType) {
                        const mesh = addBlockInstances(chunkGroup, blocks, geometries[type],
                            type === 'grass' ? grassMaterials : type === 'leaves' ? leavesMaterial : blockMat, type, false);
                        if (type === 'grass') addBlockInstances(chunkGroup, blocks, grassOverlayGeo, [grassOverlayMaterial], type, false);
                        if (mesh && type === 'leaves') mesh.userData.foliageSpecies = 'oak';
                    }
                }
            }
            for (const [species, blocks] of treeBlocks) {
                const geometry = treeGeometries[species];
                const logGeometry = geometry ? geometry.log : woodGeo;
                const leafGeometry = geometry ? geometry.leaves : leavesGeo;
                addBlockInstances(chunkGroup, blocks.wood, logGeometry, blockMat, treeBlockType(species, 'wood'), lod === 'high');
                const leaves = addBlockInstances(chunkGroup, blocks.leaves, leafGeometry, leavesMaterial, treeBlockType(species, 'leaves'), lod === 'high');
                if (leaves) leaves.userData.foliageSpecies = species;
            }
            addBlockInstances(chunkGroup, waterBed, sandGeo, blockMat, 'sand', lod === 'high');
            addWaterInstances(chunkGroup, waterCells, (x, y, z) =>
                y >= -1 && y < waterLevel && filled.has(cellKey(x, z)) && !placedBlocks.has(blockKey(x, y, z)));
            addWaterInstances(chunkGroup, caveWaterCells, (x, y, z) => {
                const cave = caveProfileAt(x, z);
                return !!cave?.water && y === cave.floor && !placedBlocks.has(blockKey(x, y, z));
            });
            const bounds = new THREE.Box3();
            const point = new THREE.Vector3();
            for (const object of chunkGroup.children) {
                if (object.userData.blockRecords) {
                    for (const [x, y, z, height = 1] of object.userData.blockRecords) {
                        bounds.expandByPoint(point.set(x, y, z));
                        bounds.expandByPoint(point.set(x + 1, y + height, z + 1));
                    }
                } else {
                    bounds.union(new THREE.Box3().setFromObject(object));
                }
            }
            return {group: chunkGroup, lod, chunkX, chunkZ, waterKeys, treeKeys, caveDetail, bounds};
        }

        const blockShadowRadius = 24;
        const terrainFrustum = new THREE.Frustum();
        const terrainProjection = new THREE.Matrix4();
        const shadowProfiles = {
            off: {radius: blockShadowRadius, extent: 15, mapSize: 1024},
            low: {radius: 32, extent: 32, mapSize: 1024},
            medium: {radius: 48, extent: 48, mapSize: 2048},
            high: {radius: 64, extent: 64, mapSize: 2048},
            ultra: {radius: 80, extent: 80, mapSize: 4096}
        };
        function updateTerrainVisibility(renderCamera) {
            renderCamera.updateMatrixWorld();
            terrainProjection.multiplyMatrices(renderCamera.projectionMatrix, renderCamera.matrixWorldInverse);
            terrainFrustum.setFromProjectionMatrix(terrainProjection);
            for (const chunk of terrainChunks.values()) {
                const minX = chunk.chunkX * chunkSize;
                const minZ = chunk.chunkZ * chunkSize;
                const dx = Math.max(minX - camera.position.x, 0, camera.position.x - minX - chunkSize);
                const dz = Math.max(minZ - camera.position.z, 0, camera.position.z - minZ - chunkSize);
                const shadowRadius = shadowProfiles[gameSettings.lightingQuality].radius;
                const castsNearbyShadow = chunk.lod === 'high' && dx * dx + dz * dz <= shadowRadius * shadowRadius;
                chunk.group.visible = castsNearbyShadow || terrainFrustum.intersectsBox(chunk.bounds);
            }
        }

        function updateBlockShadowCasting(chunks = terrainChunks.values()) {
            const shadowRadius = shadowProfiles[gameSettings.lightingQuality].radius;
            const radiusSquared = shadowRadius * shadowRadius;
            for (const chunk of chunks) {
                const minX = chunk.chunkX * chunkSize;
                const minZ = chunk.chunkZ * chunkSize;
                const closestX = Math.max(minX, Math.min(camera.position.x, minX + chunkSize));
                const closestZ = Math.max(minZ, Math.min(camera.position.z, minZ + chunkSize));
                const dx = closestX - camera.position.x;
                const dz = closestZ - camera.position.z;
                const shouldCast = chunk.lod === 'high' && dx * dx + dz * dz <= radiusSquared;
                chunk.group.traverse(object => {
                    if (object.userData.blockShadowCaster) object.castShadow = shouldCast;
                    if (object.userData.foliageSpecies && object.isInstancedMesh) {
                        object.customDepthMaterial = gameSettings.sunRaytrace ? leavesDepthMaterial : undefined;
                    }
                });
            }
        }

        let sunRaytrace = null;
        let godrays = null;
        let lighting = null;
        function updateShadowSettings() {
            const extended = gameSettings.lightingQuality !== 'off';
            const profile = shadowProfiles[gameSettings.lightingQuality];
            const extent = profile.extent;
            sun.shadow.camera.left = sun.shadow.camera.bottom = -extent;
            sun.shadow.camera.right = sun.shadow.camera.top = extent;
            sun.shadow.camera.far = extended ? 300 : 50;
            sun.shadow.camera.updateProjectionMatrix();
            const desiredSize = gameSettings.sunRaytrace ? 4096 : profile.mapSize;
            const shadowSize = Math.min(desiredSize, renderer.capabilities.maxTextureSize);
            // Offset receivers by one shadow texel to limit self-shadowing.
            sun.shadow.normalBias = extended ? 2 * extent / shadowSize : 0;
            if (shadowSize < desiredSize) console.warn(`Shadow map limited to ${shadowSize} by this device.`);
            if (sun.shadow.mapSize.x !== shadowSize) {
                if (sun.shadow.map) sun.shadow.map.dispose();
                sun.shadow.map = null;
                sun.shadow.mapSize.set(shadowSize, shadowSize);
                sun.shadow.needsUpdate = true;
            }
            updateSunForPlayer();
            updateBlockShadowCasting();
        }
        function applyLightingSettings() {
            if (gameSettings.lightingQuality === 'off') {
                if (lighting) lighting.dispose();
                lighting = null;
                ambientLight.intensity = 0.45;
                sun.intensity = 1.1;
                atmosphere.visible = false;
                updateShadowSettings();
                return '';
            }
            try {
                if (!lighting) lighting = createLighting(THREE, renderer, activeAntialias);
                ambientLight.intensity = 0.36;
                sun.intensity = 0.9;
                updateShadowSettings();
                return '';
            } catch (error) {
                console.error('Could not initialize lighting effects:', error);
                gameSettings.lightingQuality = 'off';
                ambientLight.intensity = 0.45;
                sun.intensity = 1.1;
                atmosphere.visible = false;
                updateShadowSettings();
                return 'Could not initialize lighting effects; see the console.';
            }
        }
        function applyGodraysSettings() {
            if (!gameSettings.godrays) {
                if (godrays) godrays.dispose();
                godrays = null;
                return '';
            }
            try {
                if (!godrays) godrays = createGodrays(THREE, renderer);
                return '';
            } catch (error) {
                console.error('Could not initialize godrays:', error);
                gameSettings.godrays = false;
                return 'Could not initialize godrays; see the console.';
            }
        }
        let lastSunRaytraceUpdate = -Infinity;
        let lastPixelShadowUpdate = -Infinity;
        function updatePixelShadowMaterials() {
            if (!gameSettings.pixelatedShadows || performance.now() - lastPixelShadowUpdate < 350) return;
            lastPixelShadowUpdate = performance.now();
            scene.traverse(object => {
                if (!object.material) return;
                for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                    pixelShadows.install(material);
                }
            });
        }
        function applyShadowOptions() {
            const type = gameSettings.pixelatedShadows ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
            const changed = renderer.shadowMap.enabled !== gameSettings.shadowsEnabled || renderer.shadowMap.type !== type;
            renderer.shadowMap.enabled = gameSettings.shadowsEnabled;
            renderer.shadowMap.type = type;
            sun.castShadow = gameSettings.shadowsEnabled;
            pixelShadows.uniforms.pixamePixelShadowEnabled.value = gameSettings.pixelatedShadows;
            pixelShadows.uniforms.pixameShadowPixelsPerBlock.value = gameSettings.shadowPixelsPerBlock;
            lastPixelShadowUpdate = -Infinity;
            if (sunRaytrace) sunRaytrace.uniforms.pixameRayEnabled.value = false;
            lastSunRaytraceUpdate = -Infinity;
            updateShadowSettings();
            if (changed) {
                for (const root of [scene, heldItemScene]) {
                    root.traverse(object => {
                        if (!object.material) return;
                        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                            material.needsUpdate = true;
                        }
                    });
                }
            }
        }
        function applySunRaytraceSettings() {
            let error = '';
            if (gameSettings.sunRaytrace) {
                const gl = renderer.getContext();
                const viewport = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
                if (renderer.capabilities.maxTextureSize < 4096 ||
                    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) < 4096 ||
                    viewport[0] < 3840 || viewport[1] < 2160) {
                    error = '4K sun ray tracing is not supported by this graphics device.';
                } else {
                    try {
                        if (!sunRaytrace) sunRaytrace = createSunRaytrace(THREE, blockTexture, atlasTileCount, treeSpecies, pixelShadows);
                    } catch (cause) {
                        console.error('Could not initialize sun ray tracing:', cause);
                        error = 'Could not initialize sun ray tracing; see the console.';
                    }
                }
                if (error) gameSettings.sunRaytrace = false;
            }
            if (sunRaytrace) sunRaytrace.uniforms.pixameRayEnabled.value = false;
            resize();
            if (gameSettings.sunRaytrace) {
                const gl = renderer.getContext();
                if (gl.drawingBufferWidth !== 3840 || gl.drawingBufferHeight !== 2160) {
                    error = 'The graphics device could not allocate a 4K drawing buffer.';
                    gameSettings.sunRaytrace = false;
                    resize();
                }
            }
            updateShadowSettings();
            lastSunRaytraceUpdate = -Infinity;
            return error;
        }

        function updateSunRaytrace() {
            if (!gameSettings.shadowsEnabled || !gameSettings.sunRaytrace || !sunRaytrace ||
                performance.now() - lastSunRaytraceUpdate < 350) return;
            lastSunRaytraceUpdate = performance.now();
            sunRaytrace.rebuild(terrainChunks.values(), camera.position);
            sunRaytrace.uniforms.pixameRayDirection.value.copy(sun.position).sub(sun.target.position).normalize();
            scene.traverse(object => {
                if (!object.material) return;
                for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
                    pixelShadows.install(material);
                    sunRaytrace.install(material);
                }
            });
            sunRaytrace.uniforms.pixameRayEnabled.value = true;
        }

        const fullDetailRadius = 80;
        let highQualityRadius = gameSettings.highRenderRadius * chunkSize;
        let distantTerrainRadius = gameSettings.lowRenderRadius * chunkSize;
        let chunkSearchRadius = Math.ceil(highQualityRadius / chunkSize) + 1;
        let pendingTerrainChunks = [];
        let terrainBuildScheduled = false;
        let distantTerrainMesh = null;
        let distantTerrainGeneration = 0;
        let distantTerrainAnchorX = null;
        let distantTerrainAnchorZ = null;
        let distantTerrainRoomId = null;
        camera.far = distantTerrainRadius + chunkSize * 8;
        camera.updateProjectionMatrix();
        viewCamera.far = camera.far;
        viewCamera.updateProjectionMatrix();

        function terrainLodAtDistance(distance) {
            if (distance <= fullDetailRadius) return 'high';
            if (distance <= highQualityRadius) return 'surface';
            if (distance <= distantTerrainRadius) return 'far';
            return null;
        }

        function selectTerrainChunkLods(candidates) {
            return candidates
                .sort((a, b) => a.distance - b.distance || a.chunkX - b.chunkX || a.chunkZ - b.chunkZ)
                .map(candidate => ({
                    ...candidate,
                    lod: terrainLodAtDistance(candidate.distance)
                }))
                .filter(candidate => candidate.lod === 'high' || candidate.lod === 'surface');
        }

        function removeTerrainChunk(chunk) {
            floorGroup.remove(chunk.group);
            disposeTerrainGeometries(chunk.group);
            chunk.group.traverse(object => {
                if (object.userData.mechanicalKey) mechanicalRotors.delete(object);
                if (object.isInstancedMesh) object.dispose();
            });
            for (const waterKey of chunk.waterKeys) activeWaterCells.delete(waterKey);
            for (const treeKey of chunk.treeKeys) activeTreeBlocks.delete(treeKey);
        }

        function buildPendingTerrainChunks() {
            terrainBuildScheduled = false;
            const deadline = performance.now() + 8;
            const built = [];
            do {
                const candidate = pendingTerrainChunks.shift();
                if (!candidate) break;
                const {key, chunkX, chunkZ, lod, caveDetail} = candidate;
                const existing = terrainChunks.get(key);
                if (existing && existing.lod === lod && existing.caveDetail === caveDetail) continue;
                const chunk = buildTerrainChunk(chunkX, chunkZ, lod, caveDetail);
                if (existing) removeTerrainChunk(existing);
                floorGroup.add(chunk.group);
                for (const waterKey of chunk.waterKeys) activeWaterCells.add(waterKey);
                for (const treeKey of chunk.treeKeys) activeTreeBlocks.add(treeKey);
                terrainChunks.set(key, chunk);
                built.push(chunk);
            } while (pendingTerrainChunks.length && performance.now() < deadline);
            updateBlockShadowCasting(built);
            if (pendingTerrainChunks.length) {
                terrainBuildScheduled = true;
                requestAnimationFrame(buildPendingTerrainChunks);
            }
        }

        function updateTerrainChunks() {
            const playerChunkX = Math.floor(camera.position.x / chunkSize);
            const playerChunkZ = Math.floor(camera.position.z / chunkSize);
            const movedX = lastTerrainLodX === null ? Infinity : camera.position.x - lastTerrainLodX;
            const movedZ = lastTerrainLodZ === null ? Infinity : camera.position.z - lastTerrainLodZ;
            const crossedChunk = playerChunkX !== currentTerrainChunkX || playerChunkZ !== currentTerrainChunkZ;
            const caveView = camera.position.y < 0;
            if (!crossedChunk && caveView === lastCaveView && roomId === distantTerrainRoomId &&
                movedX * movedX + movedZ * movedZ < 16) return;
            if (caveView !== lastCaveView || !scene.fog) {
                scene.fog = caveView ? new THREE.Fog(0x1b2533, 24, 55)
                    : new THREE.Fog(0x87ceeb, distantTerrainRadius * 0.75, distantTerrainRadius);
                scene.background.setHex(caveView ? 0x1b2533 : 0x87ceeb);
            }
            lastCaveView = caveView;
            currentTerrainChunkX = playerChunkX;
            currentTerrainChunkZ = playerChunkZ;
            lastTerrainLodX = camera.position.x;
            lastTerrainLodZ = camera.position.z;

            const chunkCandidates = [];
            for (let chunkX = playerChunkX - chunkSearchRadius; chunkX <= playerChunkX + chunkSearchRadius; chunkX++) {
                for (let chunkZ = playerChunkZ - chunkSearchRadius; chunkZ <= playerChunkZ + chunkSearchRadius; chunkZ++) {
                    const key = `${chunkX},${chunkZ}`;
                    const minX = chunkX * chunkSize;
                    const minZ = chunkZ * chunkSize;
                    const closestX = Math.max(minX, Math.min(camera.position.x, minX + chunkSize));
                    const closestZ = Math.max(minZ, Math.min(camera.position.z, minZ + chunkSize));
                    const distance = Math.hypot(closestX - camera.position.x, closestZ - camera.position.z);
                    chunkCandidates.push({key, chunkX, chunkZ, distance});
                }
            }

            const desiredChunks = new Set();
            const pending = [];
            for (const candidate of selectTerrainChunkLods(chunkCandidates)) {
                const {key, chunkX, chunkZ, lod} = candidate;
                desiredChunks.add(key);
                const caveDetail = lod === 'high' && caveView &&
                    Math.abs(chunkX - playerChunkX) <= 2 && Math.abs(chunkZ - playerChunkZ) <= 2;
                const existing = terrainChunks.get(key);
                if (existing && existing.lod === lod && existing.caveDetail === caveDetail) continue;
                pending.push({...candidate, caveDetail});
            }
            pendingTerrainChunks = pending;

            for (const [key, chunk] of terrainChunks) {
                if (!desiredChunks.has(key)) {
                    removeTerrainChunk(chunk);
                    terrainChunks.delete(key);
                }
            }
            updateBlockShadowCasting();
            updateDistantTerrain(playerChunkX, playerChunkZ);
            if (pendingTerrainChunks.length && !terrainBuildScheduled) {
                terrainBuildScheduled = true;
                requestAnimationFrame(buildPendingTerrainChunks);
            }
        }

        function updateDistantTerrainIndices(mesh) {
            const grid = mesh.userData.terrainGrid;
            const {startX, startZ, gridIntervals, offsets} = grid;
            const indices = mesh.geometry.index.array;
            if (!grid.allIndices) {
                const faces = [0,1,2, 0,2,3, 0,1,5, 0,5,4, 3,2,7, 3,7,6,
                    0,3,9, 0,9,8, 1,2,11, 1,11,10];
                grid.allIndices = new Uint32Array(indices.length);
                for (let cell = 0; cell < offsets[offsets.length - 1]; cell++) {
                    for (let i = 0; i < faces.length; i++) grid.allIndices[cell * 30 + i] = cell * 12 + faces[i];
                }
            }
            let indexCount = 0;
            for (let row = 0; row < gridIntervals; row++) {
                const minZ = startZ + row * chunkSize;
                const dz = Math.max(minZ - camera.position.z, 0, camera.position.z - (minZ + chunkSize));
                let runStart = -1;
                for (let column = 0; column <= gridIntervals; column++) {
                    const minX = startX + column * chunkSize;
                    const dx = Math.max(minX - camera.position.x, 0, camera.position.x - (minX + chunkSize));
                    const distanceSquared = dx * dx + dz * dz;
                    const included = column < gridIntervals && distanceSquared > highQualityRadius * highQualityRadius &&
                        distanceSquared <= distantTerrainRadius * distantTerrainRadius;
                    if (included && runStart < 0) runStart = column;
                    if (!included && runStart >= 0) {
                        const start = offsets[row * gridIntervals + runStart] * 30;
                        const end = offsets[row * gridIntervals + column] * 30;
                        indices.set(grid.allIndices.subarray(start, end), indexCount);
                        indexCount += end - start;
                        runStart = -1;
                    }
                }
            }
            mesh.geometry.index.needsUpdate = true;
            mesh.geometry.setDrawRange(0, indexCount);
            if (mesh.userData.terrainTrees) {
                const matrix = new THREE.Matrix4();
                for (const {trunks, leaves, records} of mesh.userData.terrainTrees) {
                    let count = 0;
                    for (const tree of records) {
                        const dx = Math.max(tree.chunkX - camera.position.x, 0,
                            camera.position.x - (tree.chunkX + chunkSize));
                        const dz = Math.max(tree.chunkZ - camera.position.z, 0,
                            camera.position.z - (tree.chunkZ + chunkSize));
                        const distance = dx * dx + dz * dz;
                        if (distance <= highQualityRadius * highQualityRadius ||
                            distance > distantTerrainRadius * distantTerrainRadius) continue;
                        matrix.makeScale(1, tree.height, 1);
                        matrix.setPosition(tree.x + 0.5, tree.y + tree.height / 2, tree.z + 0.5);
                        trunks.setMatrixAt(count, matrix);
                        matrix.makeScale(4, 3, 4);
                        matrix.setPosition(tree.x + 0.5, tree.y + tree.height, tree.z + 0.5);
                        leaves.setMatrixAt(count, matrix);
                        count++;
                    }
                    trunks.count = leaves.count = count;
                    trunks.instanceMatrix.needsUpdate = true;
                    leaves.instanceMatrix.needsUpdate = true;
                }
            }
        }

        function disposeDistantTerrain(mesh) {
            floorGroup.remove(mesh);
            mesh.traverse(object => {
                if (object.isInstancedMesh) object.dispose();
            });
            mesh.geometry.dispose();
            mesh.material.dispose();
        }

        function updateDistantTerrain(playerChunkX, playerChunkZ) {
            if (distantTerrainMesh && roomId === distantTerrainRoomId) updateDistantTerrainIndices(distantTerrainMesh);
            const anchorChunkX = Math.round(playerChunkX / 16) * 16;
            const anchorChunkZ = Math.round(playerChunkZ / 16) * 16;
            if (anchorChunkX === distantTerrainAnchorX && anchorChunkZ === distantTerrainAnchorZ &&
                roomId === distantTerrainRoomId) return;
            distantTerrainAnchorX = anchorChunkX;
            distantTerrainAnchorZ = anchorChunkZ;
            distantTerrainRoomId = roomId;

            const generation = ++distantTerrainGeneration;
            const gridRadiusChunks = gameSettings.lowRenderRadius + 10;
            const gridIntervals = gridRadiusChunks * 2;
            const startX = (anchorChunkX - gridRadiusChunks) * chunkSize;
            const startZ = (anchorChunkZ - gridRadiusChunks) * chunkSize;
            const chunkCount = gridIntervals * gridIntervals;
            const offsets = new Uint32Array(chunkCount + 1);
            const divisions = new Uint8Array(chunkCount);
            const fineRadius = gameSettings.highRenderRadius + 12;
            const intermediateRadius = fineRadius + 10;
            const coarseRadius = Math.max(intermediateRadius + 2, 48);
            for (let row = 0; row < gridIntervals; row++) {
                for (let column = 0; column < gridIntervals; column++) {
                    const index = row * gridIntervals + column;
                    const distance = Math.hypot(column - gridRadiusChunks + 0.5, row - gridRadiusChunks + 0.5);
                    const segments = distance <= fineRadius ? 8 : distance <= intermediateRadius ? 4
                        : distance <= coarseRadius ? 2 : 1;
                    divisions[index] = segments;
                    offsets[index + 1] = offsets[index] + segments * segments;
                }
            }
            const cellCount = offsets[chunkCount];
            const vertexCount = cellCount * 12;
            const heights = new Float32Array(cellCount);
            const types = new Uint8Array(cellCount);
            const trees = new Map();
            const positions = new Float32Array(vertexCount * 3);
            const colors = new Uint8Array(vertexCount * 3);
            const terrainTypes = new Uint8Array(vertexCount);
            const indices = new Uint32Array(cellCount * 30);
            let chunkIndex = 0;

            function buildRows() {
                if (generation !== distantTerrainGeneration) return;
                const deadline = performance.now() + 6;
                let processed = 0;
                do {
                    const chunk = chunkIndex++;
                    const row = Math.floor(chunk / gridIntervals), columnIndex = chunk % gridIntervals;
                    const segments = divisions[chunk], size = chunkSize / segments;
                    for (let z = 0; z < segments; z++) for (let x = 0; x < segments; x++) {
                        const worldX = startX + columnIndex * chunkSize + (x + 0.5) * size;
                        const worldZ = startZ + row * chunkSize + (z + 0.5) * size;
                        const column = sampleTerrainColumn(worldX, worldZ);
                        const cell = offsets[chunk] + z * segments + x;
                        heights[cell] = column.isWater ? waterLevel : column.height;
                        types[cell] = column.isWater ? 3 : column.surfaceType === 'sand' ? 1
                            : column.surfaceType === 'snow' ? 2 : 0;
                        if (segments >= 4 && !column.isWater && column.treeSpecies && column.treeDensity > 0) {
                            const attempts = segments === 8 ? 4 : 12;
                            for (let attempt = 0; attempt < attempts; attempt++) {
                                const value = Math.sin(worldX * 91.7 + worldZ * 173.3 + attempt * 71.9) * 43758.5453;
                                const value2 = Math.sin(worldX * 51.3 + worldZ * 97.7 + attempt * 39.1) * 15731.743;
                                const treeX = Math.floor(worldX - size / 2 + (value - Math.floor(value)) * size);
                                const treeZ = Math.floor(worldZ - size / 2 + (value2 - Math.floor(value2)) * size);
                                const chunkX = startX + columnIndex * chunkSize;
                                const chunkZ = startZ + row * chunkSize;
                                if (treeX < chunkX + 2 || treeX >= chunkX + chunkSize - 2 ||
                                    treeZ < chunkZ + 2 || treeZ >= chunkZ + chunkSize - 2) continue;
                                const roll = Math.sin(treeX * 127.1 + treeZ * 311.7) * 43758.5453;
                                if (roll - Math.floor(roll) >= column.treeDensity) continue;
                                const treeColumn = sampleTerrainColumn(treeX, treeZ);
                                if (treeColumn.isWater || !treeColumn.treeSpecies) continue;
                                const species = treeColumn.treeSpecies;
                                const variationValue = Math.sin(treeX * 269.5 + treeZ * 183.3) * 15731.743;
                                const height = (species === 'jungle' ? 7 : species === 'spruce' || species === 'birch' ? 5 : 4) +
                                    Math.floor((variationValue - Math.floor(variationValue)) * 6);
                                if (!trees.has(species)) trees.set(species, []);
                                trees.get(species).push({x: treeX, y: heights[cell], z: treeZ, height, chunkX, chunkZ});
                                break;
                            }
                        }
                    }
                    processed++;
                } while (chunkIndex < chunkCount && processed < 128 && performance.now() < deadline);

                if (chunkIndex < chunkCount) {
                    requestAnimationFrame(buildRows);
                    return;
                }
                chunkIndex = 0;
                requestAnimationFrame(buildCells);
            }

            function heightAt(worldX, worldZ, fallback) {
                const column = Math.floor((worldX - startX) / chunkSize);
                const row = Math.floor((worldZ - startZ) / chunkSize);
                if (column < 0 || column >= gridIntervals || row < 0 || row >= gridIntervals) return fallback;
                const chunk = row * gridIntervals + column;
                const segments = divisions[chunk], size = chunkSize / segments;
                const x = Math.min(segments - 1, Math.floor((worldX - startX - column * chunkSize) / size));
                const z = Math.min(segments - 1, Math.floor((worldZ - startZ - row * chunkSize) / size));
                return heights[offsets[chunk] + z * segments + x];
            }

            function buildCells() {
                if (generation !== distantTerrainGeneration) return;
                const deadline = performance.now() + 6;
                let processed = 0;
                do {
                    const chunk = chunkIndex++;
                    const row = Math.floor(chunk / gridIntervals), column = chunk % gridIntervals;
                    const segments = divisions[chunk], size = chunkSize / segments;
                    for (let localZ = 0; localZ < segments; localZ++) for (let localX = 0; localX < segments; localX++) {
                        const cell = offsets[chunk] + localZ * segments + localX;
                        const x = startX + column * chunkSize + localX * size;
                        const z = startZ + row * chunkSize + localZ * size;
                        const y = heights[cell], x1 = x + size, z1 = z + size;
                        const north = Math.min(y, heightAt(x + size * 0.25, z - 0.01, y), heightAt(x + size * 0.75, z - 0.01, y));
                        const south = Math.min(y, heightAt(x + size * 0.25, z1 + 0.01, y), heightAt(x + size * 0.75, z1 + 0.01, y));
                        const west = Math.min(y, heightAt(x - 0.01, z + size * 0.25, y), heightAt(x - 0.01, z + size * 0.75, y));
                        const east = Math.min(y, heightAt(x1 + 0.01, z + size * 0.25, y), heightAt(x1 + 0.01, z + size * 0.75, y));
                        const vertices = [
                            x,y,z, x1,y,z, x1,y,z1, x,y,z1,
                            x,north,z, x1,north,z, x,south,z1, x1,south,z1,
                            x,west,z, x,west,z1, x1,east,z, x1,east,z1
                        ];
                        const offset = cell * 36;
                        positions.set(vertices, offset);
                        for (let vertex = 0; vertex < 12; vertex++) {
                            const shade = vertex < 4 ? 255 : 204;
                            colors.fill(shade, offset + vertex * 3, offset + vertex * 3 + 3);
                            terrainTypes[cell * 12 + vertex] = types[cell];
                        }
                    }
                    processed++;
                } while (chunkIndex < chunkCount && processed < 128 && performance.now() < deadline);
                if (chunkIndex < chunkCount) {
                    requestAnimationFrame(buildCells);
                    return;
                }
                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
                geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
                geometry.setAttribute('terrainType', new THREE.BufferAttribute(terrainTypes, 1));
                geometry.setIndex(new THREE.BufferAttribute(indices, 1));
                geometry.computeBoundingSphere();
                const material = new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide});
                material.extensions = {derivatives: true};
                material.onBeforeCompile = shader => {
                    shader.uniforms.terrainAtlas = {value: blockTexture};
                    shader.vertexShader = shader.vertexShader
                        .replace('#include <common>', '#include <common>\nattribute float terrainType;\nvarying float vTerrainType;\nvarying vec3 vTerrainPosition;')
                        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrainType = terrainType;\nvTerrainPosition = position;');
                    shader.fragmentShader = shader.fragmentShader
                        .replace('#include <common>', '#include <common>\nuniform sampler2D terrainAtlas;\nvarying float vTerrainType;\nvarying vec3 vTerrainPosition;')
                        .replace('#include <color_fragment>', `#include <color_fragment>
                            vec3 terrainNormal = abs(normalize(cross(dFdx(vTerrainPosition), dFdy(vTerrainPosition))));
                            bool terrainTop = terrainNormal.y > terrainNormal.x && terrainNormal.y > terrainNormal.z;
                            vec2 terrainUV = terrainTop ? vTerrainPosition.xz :
                                (terrainNormal.x > terrainNormal.z ? vTerrainPosition.zy : vTerrainPosition.xy);
                            float terrainTile = vTerrainType < 0.5 ? (terrainTop ? 1.0 : 0.0) :
                                vTerrainType < 1.5 ? 6.0 : (terrainTop ? 7.0 : 11.0);
                            vec2 pixelUV = clamp(fract(terrainUV), vec2(0.03125), vec2(0.96875));
                            vec4 terrainColor = vTerrainType > 2.5 ? vec4(0.18, 0.38, 0.58, 1.0) :
                                texture2D(terrainAtlas, vec2((terrainTile + pixelUV.x) / ${atlasTileCount.toFixed(1)}, pixelUV.y));
                            if (vTerrainType < 0.5 && !terrainTop) {
                                vec4 grassTop = texture2D(terrainAtlas, vec2((1.0 + pixelUV.x) / ${atlasTileCount.toFixed(1)}, pixelUV.y));
                                terrainColor = mix(terrainColor, grassTop, 0.65);
                            }
                            diffuseColor *= terrainColor;`);
                };
                const mesh = new THREE.Mesh(geometry, material);
                mesh.userData.terrainGrid = {startX, startZ, gridIntervals, offsets};
                mesh.userData.terrainTrees = [];
                for (const [species, records] of trees) {
                    const treeGeometry = treeGeometries[species];
                    const trunks = new THREE.InstancedMesh(treeGeometry ? treeGeometry.log : woodGeo, blockMat, records.length);
                    const leaves = new THREE.InstancedMesh(treeGeometry ? treeGeometry.leaves : leavesGeo, leavesMaterial, records.length);
                    leaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(records.length * 3).fill(1), 3);
                    trunks.frustumCulled = leaves.frustumCulled = false;
                    trunks.castShadow = leaves.castShadow = false;
                    trunks.receiveShadow = leaves.receiveShadow = false;
                    mesh.add(trunks, leaves);
                    mesh.userData.terrainTrees.push({trunks, leaves, records});
                }
                updateDistantTerrainIndices(mesh);
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                floorGroup.add(mesh);

                if (distantTerrainMesh) {
                    disposeDistantTerrain(distantTerrainMesh);
                }
                distantTerrainMesh = mesh;
            }

            buildRows();
        }

        function applyTerrainRenderSettings() {
            highQualityRadius = gameSettings.highRenderRadius * chunkSize;
            distantTerrainRadius = gameSettings.lowRenderRadius * chunkSize;
            chunkSearchRadius = Math.ceil(highQualityRadius / chunkSize) + 1;
            camera.far = distantTerrainRadius + chunkSize * 8;
            camera.updateProjectionMatrix();
            viewCamera.far = camera.far;
            viewCamera.updateProjectionMatrix();
            if (camera.position.y >= 0) scene.fog = new THREE.Fog(0x87ceeb, distantTerrainRadius * 0.75, distantTerrainRadius);
            lastTerrainLodX = null;
            lastTerrainLodZ = null;
            distantTerrainAnchorX = null;
            distantTerrainAnchorZ = null;
            distantTerrainGeneration++;
            if (distantTerrainMesh) {
                disposeDistantTerrain(distantTerrainMesh);
                distantTerrainMesh = null;
            }
            updateTerrainChunks();
        }

        scene.add(floorGroup);

        let playerAvatar = null;
        let avatarFactory = null;
        let inventoryPreview = null;
        let activePlayerSkin = 'classic';
        let activeSkinTexture = null;
        let localSkinRequest = 0;
        let publishingSkin = null;
        let publishedSkin = null;
        let nextRemoteSkinRequest = 0;
        const skinTextures = new Map();

        function textureFromSkinPixels(pixels) {
            if (!PixameSkins.validPixels(pixels)) throw new Error('Invalid player skin pixels.');
            const binary = atob(pixels);
            if (binary.length !== 64 * 64 * 4) throw new Error('Invalid player skin pixel count.');
            const rgba = Uint8ClampedArray.from(binary, char => char.charCodeAt(0));
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 64;
            const context = canvas.getContext('2d');
            if (!context) throw new Error('Could not create the player skin canvas.');
            context.putImageData(new ImageData(rgba, 64, 64), 0, 0);
            return new THREE.CanvasTexture(canvas);
        }

        function loadPlayerSkin(id, remotePlayerId = null) {
            if (!PixameSkins.valid(id)) return Promise.reject(new Error('Unknown player skin.'));
            if (!skinTextures.has(id)) {
                const promise = new Promise((resolve, reject) => {
                    if (PixameSkins.custom(id)) {
                        if (remotePlayerId) {
                            const now = Date.now();
                            const wait = Math.max(0, nextRemoteSkinRequest - now);
                            nextRemoteSkinRequest = Math.max(now, nextRemoteSkinRequest) + 125;
                            setTimeout(() => {
                                if (!socket.connected) return reject(new Error('Disconnected before loading player skin.'));
                                socket.timeout(5000).emit('getPlayerSkin', {player: remotePlayerId, id}, (error, result) => {
                                    if (error || !result?.ok) return reject(new Error(result?.error || 'Player skin request failed.'));
                                    try { resolve(textureFromSkinPixels(result.pixels)); } catch (cause) { reject(cause); }
                                });
                            }, wait);
                        } else {
                            try {
                                const pack = PixameSkins.packages(localStorage).find(item => item.id === id);
                                if (!pack) throw new Error('Selected skin package is not loaded.');
                                resolve(textureFromSkinPixels(pack.pixels));
                            } catch (error) { reject(error); }
                        }
                        return;
                    }
                    new THREE.TextureLoader().load(PixameSkins.catalog[id].path, texture => {
                        if (!texture.image || texture.image.width !== 64 || texture.image.height !== 64) {
                            texture.dispose();
                            reject(new Error('Player skin must be 64 by 64 pixels.'));
                        } else resolve(texture);
                    }, undefined, reject);
                }).catch(error => {
                    skinTextures.delete(id);
                    throw error;
                });
                skinTextures.set(id, promise);
            }
            return skinTextures.get(id);
        }

        function publishActiveSkin() {
            if (!socket.connected || !PixameSkins.custom(activePlayerSkin)) return;
            const key = `${socket.id}:${activePlayerSkin}`;
            if (publishingSkin === key || publishedSkin === key) return;
            let pack;
            try {
                pack = PixameSkins.packages(localStorage).find(item => item.id === activePlayerSkin);
                if (!pack) throw new Error('Selected skin package is not loaded.');
            } catch (error) {
                console.error('Could not share player skin:', error);
                roomMessage.textContent = 'Could not share your skin with this room.';
                return;
            }
            publishingSkin = key;
            socket.timeout(5000).emit('setPlayerSkin', {id: pack.id, pixels: pack.pixels}, (error, result) => {
                if (publishingSkin === key) publishingSkin = null;
                if (`${socket.id}:${activePlayerSkin}` !== key) return;
                if (error || !result?.ok) {
                    console.error('Could not share player skin:', error || result?.error);
                    roomMessage.textContent = 'Could not share your skin with this room. Rejoin to retry.';
                } else publishedSkin = key;
            });
        }

        async function selectPlayerSkin(id, save = true) {
            const request = ++localSkinRequest;
            try {
                const texture = await loadPlayerSkin(id);
                if (request !== localSkinRequest) return;
                avatarFactory.setSkin(playerAvatar, texture);
                if (inventoryPreview) avatarFactory.setSkin(inventoryPreview.avatar, texture);
                for (const arm of Object.values(heldItemArms)) avatarFactory.setFirstPersonSkin(arm, texture);
                activeSkinTexture = texture;
                activePlayerSkin = id;
                gameSettings.skin = id;
                publishActiveSkin();
                renderInventoryPreview();
                if (settingsLoadError === 'Could not load that skin. Please try again.') settingsLoadError = '';
                if (save) saveGameSettings();
            } catch (error) {
                if (request !== localSkinRequest) return;
                console.error('Could not load player skin:', error);
                gameSettings.skin = activePlayerSkin;
                settingsMessage.textContent = 'Could not load that skin. Please try again.';
                if (!save) {
                    settingsLoadError = settingsMessage.textContent;
                    roomMessage.textContent = settingsLoadError;
                }
            }
        }

        function updateEquipmentAppearance() {
            if (!avatarFactory) return;
            if (playerAvatar) avatarFactory.setEquipment(playerAvatar, equippedItems);
            if (inventoryPreview) avatarFactory.setEquipment(inventoryPreview.avatar, equippedItems);
            for (const arm of Object.values(heldItemArms)) avatarFactory.setFirstPersonEquipment(arm, equippedItems);
        }

        function renderInventoryPreview() {
            if (!avatarFactory || !playerInventoryOpen) return;
            const canvas = document.getElementById('inventory-avatar');
            if (!inventoryPreview) {
                try {
                    const previewRenderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true});
                    const previewScene = new THREE.Scene();
                    previewScene.add(new THREE.AmbientLight(0xffffff, 0.8));
                    const light = new THREE.DirectionalLight(0xffffff, 0.8);
                    light.position.set(-2, 4, -4);
                    previewScene.add(light);
                    const avatar = avatarFactory.create();
                    avatarFactory.setSkin(avatar, activeSkinTexture);
                    avatarFactory.setOutfit(avatar, activeSuperOutfit);
                    previewScene.add(avatar.root);
                    const previewCamera = new THREE.PerspectiveCamera(35, 1, 0.1, 20);
                    if (activeSuperOutfit.model === 'comet') previewCamera.position.set(3.4, 2.2, -8.7);
                    else if (activeSuperOutfit.accessory === 'wings') previewCamera.position.set(3.4, 1.8, -8.7);
                    else if (activeSuperOutfit.model !== 'none' || activeSuperOutfit.accessory === 'bunny') previewCamera.position.set(2.6, 1.5, -7);
                    else previewCamera.position.set(1.7, 1.35, -4.5);
                    previewCamera.lookAt(0, activeSuperOutfit.model === 'comet' ? 1.4 : 1.05, 0);
                    inventoryPreview = {renderer: previewRenderer, scene: previewScene, avatar, camera: previewCamera};
                    updateEquipmentAppearance();
                } catch (error) {
                    console.error('Failed to create inventory preview:', error);
                    document.getElementById('equipment-message').textContent = 'Could not display the player preview.';
                    return;
                }
            }
            const width = canvas.clientWidth, height = canvas.clientHeight;
            if (!width || !height) return;
            const preview = inventoryPreview;
            if (canvas.width !== width || canvas.height !== height) {
                preview.renderer.setSize(width, height, false);
                preview.camera.aspect = width / height;
                preview.camera.updateProjectionMatrix();
            }
            preview.renderer.render(preview.scene, preview.camera);
        }

        updateTerrainChunks();
        updateSunForPlayer();

        const grassOverlayImage = new Image();
        grassOverlayImage.onload = () => {
            grassOverlayTexture.image = grassOverlayImage;
            grassOverlayTexture.needsUpdate = true;
            grassOverlayMaterial.visible = true;
            grassIconOverlay = grassOverlayImage;
            drawAllBlockIcons();
        };
        grassOverlayImage.onerror = error => console.error('Failed to load grass side overlay:', error);
        grassOverlayImage.src = PixameTexturePacks.url(texturePack, 'block', 'grass_block_side_overlay');

        Promise.all([
            fetch('/player.json').then(response => {
                if (!response.ok) throw new Error(`Player model request failed: ${response.status}`);
                return response.json();
            }),
            new Promise((resolve, reject) => new THREE.TextureLoader().load('/player_texture.png', resolve, undefined, reject))
        ]).then(([model, texture]) => {
            avatarFactory = createPlayerAvatarFactory(THREE, model, texture);
            activeSkinTexture = texture;
            skinTextures.set('classic', Promise.resolve(texture));
            playerAvatar = avatarFactory.create();
            avatarFactory.setOutfit(playerAvatar, activeSuperOutfit);
            scene.add(playerAvatar.root);
            updateEquipmentAppearance();
            renderInventoryPreview();
            for (const hand of ['right', 'left']) {
                const arm = avatarFactory.createFirstPersonArm(hand);
                avatarFactory.setFirstPersonOutfit(arm, activeSuperOutfit);
                arm.scale.setScalar(firstPersonArmScale);
                arm.visible = false;
                heldItemArms[hand] = arm;
                heldItemCamera.add(arm);
            }
            heldItemArm = heldItemArms[gameSettings.dominantHand];
            updateEquipmentAppearance();
            selectPlayerSkin(gameSettings.skin, false);
        }).catch(error => {
            console.error('Failed to load player model or skin:', error);
            roomMessage.textContent = 'Failed to load player model or skin.';
        });

        const floorTop = 1.0;
        const standingPlayerEyeHeight = 1.8;
        const crouchedPlayerEyeHeight = 1.5;
        const standingPlayerBodyHeight = 1.8;
        const crouchedPlayerBodyHeight = 1.6;
        let crouching = savedPlayerCrouching;
        let playerEyeHeight = crouching ? crouchedPlayerEyeHeight : standingPlayerEyeHeight;
        const playerStandOffset = 0.0;
        let playerBodyHeight = crouching ? crouchedPlayerBodyHeight : standingPlayerBodyHeight;
        const playerRadius = 0.4;
        const spawnColumn = sampleTerrainColumn(0, 0);
        const spawnGroundY = isWaterAt(0, 0) ? waterLevel : spawnColumn.height;
        const spawnPosition = new THREE.Vector3(0.5, spawnGroundY + standingPlayerEyeHeight + playerStandOffset, 0.5);
        camera.position.copy(spawnPosition);
        if (savedPlayerPosition) camera.position.set(savedPlayerPosition.x, savedPlayerPosition.y, savedPlayerPosition.z);
        playerSaveReady = true;
        savePlayerState();

        function restorePlayerStance(value) {
            crouching = value;
            playerEyeHeight = crouching ? crouchedPlayerEyeHeight : standingPlayerEyeHeight;
            playerBodyHeight = crouching ? crouchedPlayerBodyHeight : standingPlayerBodyHeight;
        }

        function updatePlayerStance(wantsCrouch) {
            if (wantsCrouch === crouching) return;
            const nextEyeHeight = wantsCrouch ? crouchedPlayerEyeHeight : standingPlayerEyeHeight;
            const nextPosition = camera.position.clone();
            nextPosition.y += nextEyeHeight - playerEyeHeight;
            if (!wantsCrouch && findHeadCollision(camera.position, nextPosition, nextEyeHeight, standingPlayerBodyHeight)) return;
            camera.position.copy(nextPosition);
            restorePlayerStance(wantsCrouch);
        }

        function worldGroundEyeY(worldX, worldZ, maxFeetY) {
            const highestBlockY = Math.floor(maxFeetY - 1 + 0.001);
            const minX = Math.floor(worldX - playerRadius);
            const maxX = Math.ceil(worldX + playerRadius) - 1;
            const minZ = Math.floor(worldZ - playerRadius);
            const maxZ = Math.ceil(worldZ + playerRadius) - 1;
            for (let y = highestBlockY; y >= worldBottomY; y--) {
                for (let x = minX; x <= maxX; x++) {
                    for (let z = minZ; z <= maxZ; z++) {
                        if (isSolidBlockAt(x, y, z)) {
                            return Math.round((y + 1 + playerEyeHeight + playerStandOffset) * 1000) / 1000;
                        }
                    }
                }
            }
            return -Infinity;
        }

        function createPlayerBox(position, eyeHeight = playerEyeHeight, bodyHeight = playerBodyHeight) {
            const feetY = Math.round((position.y - eyeHeight) * 1000) / 1000;
            return new THREE.Box3(
                new THREE.Vector3(position.x - playerRadius, feetY, position.z - playerRadius),
                new THREE.Vector3(position.x + playerRadius, feetY + bodyHeight, position.z + playerRadius)
            );
        }

        function createFootProbe(position) {
            const feetY = Math.round((position.y - playerEyeHeight) * 1000) / 1000;
            return new THREE.Box3(
                new THREE.Vector3(position.x - playerRadius, feetY - 0.08, position.z - playerRadius),
                new THREE.Vector3(position.x + playerRadius, feetY + 0.06, position.z + playerRadius)
            );
        }

        function createBodyProbe(position) {
            const feetY = Math.round((position.y - playerEyeHeight) * 1000) / 1000;
            const bodyRadius = playerRadius;
            return new THREE.Box3(
                new THREE.Vector3(position.x - bodyRadius, feetY + 0.08, position.z - bodyRadius),
                new THREE.Vector3(position.x + bodyRadius, feetY + playerBodyHeight, position.z + bodyRadius)
            );
        }

        function findHeadCollision(previousPosition, position, nextEyeHeight = playerEyeHeight, nextBodyHeight = playerBodyHeight) {
            const previousBox = createPlayerBox(previousPosition);
            const playerBox = createPlayerBox(position, nextEyeHeight, nextBodyHeight);
            const minBlockX = Math.floor(playerBox.min.x);
            const maxBlockX = Math.ceil(playerBox.max.x) - 1;
            const minBlockY = Math.floor(previousBox.max.y);
            const maxBlockY = Math.ceil(playerBox.max.y) - 1;
            const minBlockZ = Math.floor(playerBox.min.z);
            const maxBlockZ = Math.ceil(playerBox.max.z) - 1;
            let collision = null;
            for (let x = minBlockX; x <= maxBlockX; x++) {
                for (let y = minBlockY; y <= maxBlockY; y++) {
                    for (let z = minBlockZ; z <= maxBlockZ; z++) {
                        if (!isSolidBlockAt(x, y, z)) continue;
                        if (previousBox.max.y > y || playerBox.max.y <= y) continue;
                        const blockBox = new THREE.Box3(
                            new THREE.Vector3(x, y, z),
                            new THREE.Vector3(x + 1, y + 1, z + 1)
                        );
                        const overlapsHorizontally = playerBox.min.x < blockBox.max.x && playerBox.max.x > blockBox.min.x &&
                            playerBox.min.z < blockBox.max.z && playerBox.max.z > blockBox.min.z;
                        if (overlapsHorizontally && (!collision || y < collision.y)) collision = {x, y, z};
                    }
                }
            }
            return collision;
        }

        function canMoveTo(position, previousPosition) {
            const probe = createBodyProbe(position);
            const previousProbe = createBodyProbe(previousPosition);
            const minCellX = Math.floor(probe.min.x);
            const maxCellX = Math.floor(probe.max.x);
            const minCellZ = Math.floor(probe.min.z);
            const maxCellZ = Math.floor(probe.max.z);
            const minBlockY = Math.floor(probe.min.y);
            const maxBlockY = Math.ceil(probe.max.y) - 1;

            for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
                for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
                    const nextOverlapX = Math.max(0, Math.min(probe.max.x, cellX + 1) - Math.max(probe.min.x, cellX));
                    const nextOverlapZ = Math.max(0, Math.min(probe.max.z, cellZ + 1) - Math.max(probe.min.z, cellZ));
                    const previousOverlapX = Math.max(0, Math.min(previousProbe.max.x, cellX + 1) - Math.max(previousProbe.min.x, cellX));
                    const previousOverlapZ = Math.max(0, Math.min(previousProbe.max.z, cellZ + 1) - Math.max(previousProbe.min.z, cellZ));
                    for (let blockY = minBlockY; blockY <= maxBlockY; blockY++) {
                        if (!isSolidBlockAt(cellX, blockY, cellZ)) continue;
                        const nextOverlapY = Math.max(0, Math.min(probe.max.y, blockY + 1) - Math.max(probe.min.y, blockY));
                        const previousOverlapY = Math.max(0, Math.min(previousProbe.max.y, blockY + 1) - Math.max(previousProbe.min.y, blockY));
                        const nextOverlap = nextOverlapX * nextOverlapY * nextOverlapZ;
                        const previousOverlap = previousOverlapX * previousOverlapY * previousOverlapZ;
                        if (previousOverlap > 0 && nextOverlap <= previousOverlap + 0.0001) continue;
                        if (nextOverlap > 0) return false;
                    }
                }
            }
            return true;
        }

        function playerOverlappingBlocks(position) {
            const box = createPlayerBox(position);
            const blocks = [];
            for (let x = Math.floor(box.min.x); x < Math.ceil(box.max.x); x++) {
                for (let y = Math.floor(box.min.y); y < Math.ceil(box.max.y); y++) {
                    for (let z = Math.floor(box.min.z); z < Math.ceil(box.max.z); z++) {
                        if (isSolidBlockAt(x, y, z)) blocks.push({x, y, z});
                    }
                }
            }
            return blocks;
        }

        function recoverEmbeddedPlayer(position) {
            const blocks = playerOverlappingBlocks(position);
            if (!blocks.length) return true;
            const candidates = [];
            for (const {x, z} of blocks) {
                for (const [axis, value] of [
                    ['x', x - playerRadius - 0.000001], ['x', x + 1 + playerRadius + 0.000001],
                    ['z', z - playerRadius - 0.000001], ['z', z + 1 + playerRadius + 0.000001]
                ]) {
                    const distance = Math.abs(value - position[axis]);
                    if (distance > 0 && distance <= 1) candidates.push({axis, value, distance});
                }
            }
            candidates.sort((a, b) => a.distance - b.distance);
            for (const {axis, value} of candidates) {
                const next = position.clone();
                next[axis] = value;
                if (canMoveTo(next, position) && !playerOverlappingBlocks(next).length) {
                    position.copy(next);
                    return true;
                }
            }
            const feetY = position.y - playerEyeHeight;
            const top = Math.max(...blocks.map(block => block.y + 1));
            if (top > feetY && top <= feetY + 1.001) {
                const next = position.clone();
                next.y = top + playerEyeHeight;
                if (!findHeadCollision(position, next) && !playerOverlappingBlocks(next).length) {
                    position.copy(next);
                    return true;
                }
            }
            return false;
        }

        function teleportToPosition(position, nearPlayer = false) {
            if (!accountReady || !socket.connected || !worldEditsReceived || roomSwitching ||
                furnacePending || furnaceSaveUncertain || blockEditPending || blockEditUncertain) {
                return {error: 'Wait for the room and pending operations before teleporting.'};
            }
            if (!position || !['x', 'y', 'z'].every(axis =>
                Number.isFinite(position[axis]) && Math.abs(position[axis]) < 100000)) {
                return {error: 'Invalid teleport destination.'};
            }
            const built = [];
            let moved = false;
            try {
                for (let cx = Math.floor((position.x - 3) / chunkSize); cx <= Math.floor((position.x + 3) / chunkSize); cx++) {
                    for (let cz = Math.floor((position.z - 3) / chunkSize); cz <= Math.floor((position.z + 3) / chunkSize); cz++) {
                        const key = `${cx},${cz}`;
                        if (terrainChunks.has(key)) continue;
                        const chunk = buildTerrainChunk(cx, cz, 'high', position.y < 0);
                        floorGroup.add(chunk.group);
                        for (const waterKey of chunk.waterKeys) activeWaterCells.add(waterKey);
                        for (const treeKey of chunk.treeKeys) activeTreeBlocks.add(treeKey);
                        terrainChunks.set(key, chunk);
                        built.push(chunk);
                    }
                }
                updateBlockShadowCasting(built);
                const offsets = [];
                for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) offsets.push([dx, dz]);
                offsets.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
                if (nearPlayer) offsets.push(offsets.shift());
                const baseFeet = Math.floor(position.y - standingPlayerEyeHeight + 0.001);
                for (const [dx, dz] of offsets) {
                    const x = dx === 0 && dz === 0 ? position.x : Math.floor(position.x) + 0.5 + dx;
                    const z = dx === 0 && dz === 0 ? position.z : Math.floor(position.z) + 0.5 + dz;
                    for (const dy of [0, 1, -1, 2, -2, 3, -3]) {
                        const feet = baseFeet + dy;
                        const next = new THREE.Vector3(x, feet + playerEyeHeight, z);
                        if ([next.x, next.y, next.z].some(value => Math.abs(value) >= 100000) ||
                            (feet < waterLevel && isWaterAt(x, z)) ||
                            playerOverlappingBlocks(next).length ||
                            Math.abs(worldGroundEyeY(x, z, feet) - next.y) > 0.001) continue;
                        camera.position.copy(next);
                        moved = true;
                        velocityY = 0;
                        grounded = true;
                        resetMobileInput();
                        stopMining();
                        schedulePlayerSave();
                        return {ok: true};
                    }
                }
                return {error: 'No safe landing was found near the destination.'};
            } catch (error) {
                console.error('Could not prepare teleport destination:', error);
                return {error: 'Could not load the teleport destination.'};
            } finally {
                if (!moved) {
                    for (const chunk of built) {
                        if (terrainChunks.get(`${chunk.chunkX},${chunk.chunkZ}`) !== chunk) continue;
                        removeTerrainChunk(chunk);
                        terrainChunks.delete(`${chunk.chunkX},${chunk.chunkZ}`);
                    }
                }
            }
        }

        function isSolidBlockAt(x, y, z) {
            const key = blockKey(x, y, z);
            if (y === worldBottomY) return true;
            if (placedBlocks.has(key)) return !plantBlockTypes.has(placedBlocks.get(key));
            if (removedBlocks.has(key)) return false;
            if (activeTreeBlocks.has(key)) return true;
            if (y < -3 && y > worldBottomY) return !isCaveAir(x, y, z);
            if (isWaterAt(x + 0.5, z + 0.5)) return y === -3 || y === -2;
            const height = sampleTerrainColumn(x, z).height;
            if (y >= 0 && y < height) {
                const profile = mountainProfileAt(x, z);
                if (PixameCaves.contains(profile, y)) return mountainSupportAt(profile, y);
            }
            return y > worldBottomY && y < height;
        }

        function disposeTerrainGeometries(group) {
            group.traverse(object => {
                if (object.isMesh && object.userData.ownedTerrainGeometry) object.geometry.dispose();
            });
        }

        function rebuildTerrainChunkAt(worldX, worldZ) {
            const chunkX = Math.floor(worldX / chunkSize);
            const chunkZ = Math.floor(worldZ / chunkSize);
            const key = `${chunkX},${chunkZ}`;
            const existing = terrainChunks.get(key);
            if (!existing) return;
            const chunk = buildTerrainChunk(chunkX, chunkZ, existing.lod, existing.caveDetail);
            removeTerrainChunk(existing);
            floorGroup.add(chunk.group);
            for (const waterKey of chunk.waterKeys) activeWaterCells.add(waterKey);
            for (const treeKey of chunk.treeKeys) activeTreeBlocks.add(treeKey);
            terrainChunks.set(key, chunk);
        }

        function rebuildTerrainAroundEdit(x, y, z) {
            rebuildTerrainChunkAt(x, z);
            if (y > 0) return;
            if (Math.floor((x - 1) / chunkSize) !== Math.floor(x / chunkSize)) rebuildTerrainChunkAt(x - 1, z);
            if (Math.floor((x + 1) / chunkSize) !== Math.floor(x / chunkSize)) rebuildTerrainChunkAt(x + 1, z);
            if (Math.floor((z - 1) / chunkSize) !== Math.floor(z / chunkSize)) rebuildTerrainChunkAt(x, z - 1);
            if (Math.floor((z + 1) / chunkSize) !== Math.floor(z / chunkSize)) rebuildTerrainChunkAt(x, z + 1);
        }

        function applyWorldEdit(edit, rebuild = true) {
            if (!edit || !Number.isInteger(edit.x) || !Number.isInteger(edit.y) || !Number.isInteger(edit.z)) return false;
            const key = blockKey(edit.x, edit.y, edit.z);
            if (edit.removed) removedBlocks.add(key);
            else removedBlocks.delete(key);

            const oldPlacedType = placedBlocks.get(key);
            mechanicalOrientations.delete(key);
            if (oldPlacedType && mechanicalTypes.has(oldPlacedType)) mechanicalStates.delete(key);
            if (oldPlacedType) {
                placedBlocks.delete(key);
                const columnKey = terrainColumnKey(edit.x, edit.z);
                const column = placedColumns.get(columnKey);
                if (column) {
                    column.delete(edit.y);
                    if (column.size === 0) placedColumns.delete(columnKey);
                }
            }

            if (itemDefinitions[edit.placedType]) {
                placedBlocks.set(key, edit.placedType);
                if (mechanicalTypes.has(edit.placedType)) {
                    mechanicalOrientations.set(key, {axis: edit.axis, facing: edit.facing});
                }
                const columnKey = terrainColumnKey(edit.x, edit.z);
                if (!placedColumns.has(columnKey)) placedColumns.set(columnKey, new Map());
                placedColumns.get(columnKey).set(edit.y, edit.placedType);
            }
            if (rebuild) rebuildTerrainAroundEdit(edit.x, edit.y, edit.z);
            return true;
        }

        function currentWorldEdit(x, y, z) {
            const key = blockKey(x, y, z);
            const orientation = mechanicalOrientations.get(key);
            return {
                x, y, z,
                removed: removedBlocks.has(key),
                placedType: placedBlocks.get(key) || null,
                ...(orientation || {})
            };
        }

        const blockRaycaster = new THREE.Raycaster();
        const blockReach = 5;
        blockRaycaster.far = blockReach;
        const screenCenter = new THREE.Vector2(0, 0);
        const miningDurations = {grass: 0.45, short_grass: 0.1, tall_grass: 0.1, fern: 0.1, wild_tomato: 0.1, wild_cucumber: 0.1, wild_lettuce: 0.1, dirt: 0.4, sand: 0.35, snow: 0.35, stone: 1.5, iron_ore: 1.5, coal_ore: 1.5, gold_ore: 1.5, diamond_ore: 1.5, zinc_ore: 1.5, relic_stone: 1.5, prism_tile: 1.5, wood: 0.8, leaves: 0.2};
        let aimedBlock = null;
        let miningActive = false;
        let miningTargetKey = null;
        let miningElapsed = 0;
        let targetScanElapsed = 0;
        const crackCanvas = document.createElement('canvas');
        crackCanvas.width = 64;
        crackCanvas.height = 64;
        const crackContext = crackCanvas.getContext('2d');
        const crackTexture = new THREE.CanvasTexture(crackCanvas);
        crackTexture.magFilter = THREE.NearestFilter;
        crackTexture.minFilter = THREE.NearestFilter;
        const crackMaterial = new THREE.MeshBasicMaterial({
            map: crackTexture,
            color: 0x3a302b,
            transparent: true,
            depthTest: true,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            side: THREE.DoubleSide,
            toneMapped: false
        });
        const crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.012, 1.012, 1.012), crackMaterial);
        crackMesh.visible = false;
        crackMesh.renderOrder = 4;
        scene.add(crackMesh);
        let crackTargetKey = null;
        let crackStage = 0;
        const selectedItemLabel = document.getElementById('selected-item-label');
        const inventoryToggle = document.getElementById('inventory-toggle');
        const blockPalette = document.getElementById('block-palette');
        const playerInventory = document.getElementById('player-inventory');
        const backpackSlots = document.getElementById('backpack-slots');
        const inventoryHotbarSlots = document.getElementById('inventory-hotbar-slots');
        const playerCraftGrid = document.getElementById('player-craft-grid');
        const playerCraftOutput = document.getElementById('player-craft-output');
        const workbenchScreen = document.getElementById('workbench-screen');
        const workbenchTitle = document.getElementById('workbench-title');
        const workbenchClose = workbenchScreen.querySelector('[data-close-workbench]');
        const workbenchMain = document.getElementById('workbench-main');
        const workbenchCookingPanel = document.getElementById('workbench-cooking-panel');
        const workbenchCookingRecipes = document.getElementById('workbench-cooking-recipes');
        const workbenchCraftGrid = document.getElementById('workbench-craft-grid');
        const workbenchOutput = document.getElementById('workbench-output');
        const workbenchBackpackSlots = document.getElementById('workbench-backpack-slots');
        const workbenchHotbarSlots = document.getElementById('workbench-hotbar-slots');
        const furnaceScreen = document.getElementById('furnace-screen');
        const furnaceBackpackSlots = document.getElementById('furnace-backpack-slots');
        const furnaceHotbarSlots = document.getElementById('furnace-hotbar-slots');
        const furnaceStatus = document.getElementById('furnace-status');
        const furnaceSlotElements = Object.fromEntries(['input', 'fuel', 'output'].map(slot => [slot, document.getElementById(`furnace-${slot}`)]));
        let furnacePosition = null;
        let furnaceState = null;
        let furnaceTimeOffset = 0;
        let furnacePollTimer = null;
        const personalCraftingGrid = Array(4).fill(null);
        let itemNoticeTimer = null;

        function miningDurationFor(targetType) {
            if (creativeActive) return 0.01;
            const selectedType = hotbarItems[selectedHotbarIndex]?.type;
            const isAxe = selectedType === 'wooden_axe' || selectedType === 'stone_axe';
            const isPickaxe = selectedType === 'wooden_pickaxe' || selectedType === 'stone_pickaxe';
            const treePart = targetType === 'wood' || targetType === 'leaves' ||
                treeSpecies.some(species => targetType === treeBlockType(species, 'wood') || targetType === treeBlockType(species, 'leaves'));
            const baseDuration = miningDurations[targetType] || (treePart ? targetType.endsWith('leaves') ? 0.2 : 0.8 : 0.5);
            const correctTool = treePart && isAxe
                || ['stone', 'iron_ore', ...extraOreTypes, 'furnace', 'relic_stone', 'prism_tile'].includes(targetType) && isPickaxe;
            if (!correctTool) return baseDuration;
            const multiplier = selectedType.startsWith('stone_') ? 0.3 : 0.5;
            return baseDuration * multiplier;
        }

        function showItemNotification() {
            const selected = hotbarItems[selectedHotbarIndex];
            if (!selected) {
                selectedItemLabel.hidden = true;
                return;
            }
            selectedItemLabel.textContent = `${itemDefinitions[selected.type].label.toUpperCase()} x${selected.count}`;
            selectedItemLabel.hidden = false;
            selectedItemLabel.classList.remove('is-showing');
            void selectedItemLabel.offsetWidth;
            selectedItemLabel.classList.add('is-showing');
            if (itemNoticeTimer !== null) window.clearTimeout(itemNoticeTimer);
            itemNoticeTimer = window.setTimeout(() => {
                selectedItemLabel.hidden = true;
                selectedItemLabel.classList.remove('is-showing');
                itemNoticeTimer = null;
            }, 1800);
        }

        function showMechanicalError(message) {
            roomMessage.textContent = message;
            selectedItemLabel.textContent = message;
            selectedItemLabel.hidden = false;
            selectedItemLabel.classList.remove('is-showing');
            void selectedItemLabel.offsetWidth;
            selectedItemLabel.classList.add('is-showing');
            if (itemNoticeTimer !== null) window.clearTimeout(itemNoticeTimer);
            itemNoticeTimer = window.setTimeout(() => {
                selectedItemLabel.hidden = true;
                selectedItemLabel.classList.remove('is-showing');
                itemNoticeTimer = null;
            }, 3000);
        }

        function setBlockPaletteOpen(isOpen) {
            if (isOpen && (blockEditPending || blockEditUncertain)) return;
            if (isOpen && !creativeActive) return;
            if (isOpen) resetMobileInput();
            if (isOpen && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            blockPalette.hidden = !isOpen;
            document.body.classList.toggle('palette-open', isOpen);
            inventoryToggle.setAttribute('aria-expanded', String(isOpen));
            if (!isOpen) {
                blockPalette.classList.remove('is-opening');
                return;
            }
            blockPalette.classList.remove('is-opening');
            void blockPalette.offsetWidth;
            blockPalette.classList.add('is-opening');
        }

        const craftingGrid = Array(9).fill(null);
        const pressRecipe = PixameMechanicalRecipes.press;
        const craftingRecipes = [
            ...PixameEquipment.recipes,
            {id: 'planks', label: 'Oak Planks', ingredients: {wood: 1}, output: {type: 'planks', count: 4}, pattern: ['wood']},
            ...treeSpecies.map(species => {
                const wood = treeBlockType(species, 'wood');
                const type = `${species}_planks`;
                return {id: type, label: itemDefinitions[type].label, ingredients: {[wood]: 1}, output: {type, count: 4}, pattern: [wood]};
            }),
            {id: 'crafting_table', label: 'Crafting Table', ingredients: {planks: 4}, output: {type: 'crafting_table', count: 1}, pattern: ['planks', 'planks', 'planks', 'planks']},
            {id: 'prism_tile', label: 'Prism Tile', ingredients: {relic_stone: 4}, output: {type: 'prism_tile', count: 4}, pattern: ['relic_stone', 'relic_stone', 'relic_stone', 'relic_stone']},
            {id: 'furnace', label: 'Furnace', ingredients: {stone: 8}, output: {type: 'furnace', count: 1}, pattern: ['stone', 'stone', 'stone', 'stone', null, 'stone', 'stone', 'stone', 'stone']},
            {id: 'cooking_station', label: 'Cooking Station', ingredients: {stone: 4, planks: 4}, output: {type: 'cooking_station', count: 1}, pattern: ['stone', 'planks', 'stone', 'planks', null, 'planks', 'stone', 'planks', 'stone']},
            ...PixameMechanicalRecipes.crafting,
            {id: 'protector', label: 'Tribe Protector', ingredients: {stone: 8, diamond: 1}, output: {type: 'protector', count: 1}, pattern: ['stone', 'stone', 'stone', 'stone', 'diamond', 'stone', 'stone', 'stone', 'stone']},
            {id: 'wooden_pickaxe', label: 'Wooden Pickaxe', ingredients: {planks: 5}, output: {type: 'wooden_pickaxe', count: 1}, pattern: ['planks', 'planks', 'planks', null, 'planks', null, null, 'planks', null]},
            {id: 'stone_pickaxe', label: 'Stone Pickaxe', ingredients: {stone: 3, planks: 2}, output: {type: 'stone_pickaxe', count: 1}, pattern: ['stone', 'stone', 'stone', null, 'planks', null, null, 'planks', null]},
            {id: 'wooden_axe', label: 'Wooden Axe', ingredients: {planks: 5}, output: {type: 'wooden_axe', count: 1}, pattern: ['planks', 'planks', 'planks', 'planks', null, 'planks']},
            {id: 'stone_axe', label: 'Stone Axe', ingredients: {stone: 3, planks: 2}, output: {type: 'stone_axe', count: 1}, pattern: ['stone', 'stone', 'stone', 'planks', null, 'planks']},
            {id: 'wooden_sword', label: 'Wooden Sword', ingredients: {planks: 3}, output: {type: 'wooden_sword', count: 1}, pattern: ['planks', 'planks', 'planks']},
            {id: 'stone_sword', label: 'Stone Sword', ingredients: {stone: 2, planks: 1}, output: {type: 'stone_sword', count: 1}, pattern: ['stone', 'stone', 'planks']},
            {id: 'torch', label: 'Torches', ingredients: {wood: 1, planks: 1}, output: {type: 'torch', count: 4}, pattern: ['wood', 'planks']},
            {id: 'coal_torch', label: 'Torches', ingredients: {coal: 1, planks: 1}, output: {type: 'torch', count: 4}, pattern: ['coal', 'planks']},
            ...treeSpecies.map(species => {
                const wood = treeBlockType(species, 'wood');
                return {id: `${species}_torch`, label: 'Torches', ingredients: {[wood]: 1, planks: 1}, output: {type: 'torch', count: 4}, pattern: [wood, 'planks']};
            })
        ];
        let activePalettePage = 'blocks';

        function hasRecipeIngredients(recipe) {
            return Object.entries(recipe.ingredients).every(([type, count]) =>
                (type === 'planks' ? plankTypes.reduce((total, plank) => total + itemCount(plank), 0) : itemCount(type)) >= (creativeActive ? 1 : count));
        }

        function craftRecipe(recipe) {
            if (!hasRecipeIngredients(recipe) || !canStoreItems(recipe.output.type, recipe.output.count)) return;
            for (const [type, count] of Object.entries(recipe.ingredients)) {
                if (type !== 'planks') {
                    removeItems(type, count);
                    continue;
                }
                let remaining = count;
                for (const plank of plankTypes) {
                    const used = Math.min(remaining, itemCount(plank));
                    if (used) removeItems(plank, used);
                    remaining -= used;
                    if (!remaining) break;
                }
            }
            storeItems(recipe.output.type, recipe.output.count);
            updateHotbar();
            showItemNotification();
        }

        function normalizedGrid(grid) {
            const populated = grid.map((type, index) => type ? {type, x: index % 3, y: Math.floor(index / 3)} : null).filter(Boolean);
            if (populated.length === 0) return [];
            const minX = Math.min(...populated.map(item => item.x));
            const minY = Math.min(...populated.map(item => item.y));
            const maxX = Math.max(...populated.map(item => item.x));
            const maxY = Math.max(...populated.map(item => item.y));
            const output = [];
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) output.push(grid[y * 3 + x] || null);
            }
            return output;
        }

        function getManualRecipe(press = false, cooking = false) {
            const pattern = normalizedGrid(craftingGrid).map(type => plankTypes.includes(type) ? 'planks' : type);
            const recipes = cooking ? cookingRecipes : press ? [...craftingRecipes, pressRecipe] : craftingRecipes;
            const columns = craftingGrid.flatMap((type, index) => type ? [index % 3] : []);
            const width = columns.length ? Math.max(...columns) - Math.min(...columns) + 1 : 0;
            return recipes.find(recipe => (!recipe.patternWidth || recipe.patternWidth === width) &&
                JSON.stringify(recipe.pattern) === JSON.stringify(pattern)) || null;
        }

        function collectManualCraft(recipe) {
            if (!recipe || !canStoreItems(recipe.output.type, recipe.output.count)) return;
            storeItems(recipe.output.type, recipe.output.count);
            craftingGrid.fill(null);
            updateHotbar();
            showItemNotification();
        }

        function craftSlotLabel(type, index) {
            return `Crafting slot ${index + 1}: ${type ? itemDefinitions[type].label : 'empty'}`;
        }

        function refreshCraftingUI() {
            if (!craftingReady) return;
            const recipeList = document.getElementById('recipe-list');
            recipeList.replaceChildren();
            for (const recipe of craftingRecipes) {
                const button = document.createElement('button');
                const canCraft = hasRecipeIngredients(recipe) && canStoreItems(recipe.output.type, recipe.output.count);
                button.type = 'button';
                button.className = 'recipe-card';
                button.disabled = !canCraft;
                button.innerHTML = `<canvas class="item-icon" width="36" height="36"></canvas><span>${recipe.label}<br><small>${Object.entries(recipe.ingredients).map(([type, count]) => `${itemDefinitions[type].label} ×${count}`).join(' · ')}</small></span><strong class="recipe-output">×${recipe.output.count}</strong>`;
                drawItemIcon(button.querySelector('.item-icon'), recipe.output.type);
                button.addEventListener('click', () => craftRecipe(recipe));
                recipeList.appendChild(button);
            }

            const craftGrid = document.getElementById('craft-grid');
            craftGrid.replaceChildren();
            craftingGrid.forEach((type, index) => {
                const button = document.createElement('button');
                button.type = 'button';
                button.className = 'craft-cell';
                button.title = craftSlotLabel(type, index);
                button.setAttribute('aria-label', button.title);
                if (type) {
                    button.innerHTML = '<canvas class="item-icon" width="32" height="32"></canvas><span class="cell-count">1</span>';
                    drawItemIcon(button.querySelector('.item-icon'), type);
                }
                button.addEventListener('click', () => {
                    if (craftingGrid[index]) return;
                    const selected = getSelectedInventoryStack();
                    if (!selected || selected.count < 1) return;
                    craftingGrid[index] = selected.type;
                    removeItems(selected.type, 1);
                    updateHotbar();
                });
                button.addEventListener('contextmenu', event => {
                    event.preventDefault();
                    if (!craftingGrid[index] || !canStoreItems(craftingGrid[index], 1)) return;
                    storeItems(craftingGrid[index], 1);
                    craftingGrid[index] = null;
                    updateHotbar();
                });
                craftGrid.appendChild(button);
            });

            const craftOutput = document.getElementById('craft-output');
            const recipe = getManualRecipe();
            if (!recipe) {
                craftOutput.textContent = craftingGrid.some(Boolean) ? 'No matching recipe' : 'Add materials';
                craftOutput.onclick = null;
                craftOutput.oncontextmenu = null;
                return;
            }
            craftOutput.innerHTML = `<canvas class="item-icon" width="40" height="40"></canvas><strong>${recipe.label} ×${recipe.output.count}</strong>`;
            drawItemIcon(craftOutput.querySelector('.item-icon'), recipe.output.type);
            craftOutput.onclick = () => collectManualCraft(recipe);
            craftOutput.oncontextmenu = event => {
                event.preventDefault();
                collectManualCraft(recipe);
            };
        }

        function setPalettePage(page) {
            activePalettePage = page;
            blockPalette.querySelectorAll('[data-palette-page-content]').forEach(element => {
                element.hidden = element.dataset.palettePageContent !== page;
            });
            blockPalette.querySelectorAll('[data-palette-page]').forEach(button => {
                button.setAttribute('aria-selected', String(button.dataset.palettePage === page));
            });
            if (page === 'craft') refreshCraftingUI();
        }

        function isTextInputTarget(target) {
            return target instanceof HTMLElement && (
                target.isContentEditable ||
                target.matches('input, textarea, select')
            );
        }

        const personalCraftingRecipes = [
            ...['iron', 'zinc'].map(material => ({pattern: [`${material}_ingot`], output: {type: `${material}_nugget`, count: 9}})),
            {pattern: ['wood'], output: {type: 'planks', count: 4}},
            {pattern: ['relic_stone', 'relic_stone', 'relic_stone', 'relic_stone'], output: {type: 'prism_tile', count: 4}},
            ...treeSpecies.map(species => ({pattern: [treeBlockType(species, 'wood')], output: {type: `${species}_planks`, count: 4}})),
            {pattern: ['planks', 'planks', 'planks', 'planks'], output: {type: 'crafting_table', count: 1}},
            {pattern: ['wood', 'planks'], output: {type: 'torch', count: 4}},
            {pattern: ['coal', 'planks'], output: {type: 'torch', count: 4}},
            ...treeSpecies.map(species => ({pattern: [treeBlockType(species, 'wood'), 'planks'], output: {type: 'torch', count: 4}}))
        ];

        function getInventoryContainer(name) {
            return name === 'backpack' ? backpackItems : hotbarItems;
        }

        function getSelectedInventoryStack() {
            return getInventoryContainer(selectedInventoryItem.container)[selectedInventoryItem.index];
        }

        let inventoryDrag = null;
        let mobileInventorySource = null;

        function clearInventoryDrag() {
            inventoryDrag = null;
            document.querySelectorAll('.inventory-slot.dragging, .inventory-slot.drag-over').forEach(slot => {
                slot.classList.remove('dragging', 'drag-over');
            });
        }

        function moveInventoryStack(drag, containerName, index) {
            if (drag.containerName === 'equipment') {
                if (equippedItems[drag.index] !== drag.stack) return;
                const destinationContainer = getInventoryContainer(containerName);
                const destination = destinationContainer[index];
                if (!destination) {
                    destinationContainer[index] = drag.stack;
                    equippedItems[drag.index] = null;
                } else if (destination.type === drag.stack.type && destination.count < 99) {
                    destination.count++;
                    equippedItems[drag.index] = null;
                } else if (destination.count === 1 && PixameEquipment.definitions[destination.type]?.slot === drag.index) {
                    destinationContainer[index] = drag.stack;
                    equippedItems[drag.index] = destination;
                } else return;
                selectedInventoryItem = {container: containerName, index};
                if (containerName === 'hotbar') selectedHotbarIndex = index;
                updateEquipmentAppearance();
                updateHotbar();
                return;
            }
            const source = getInventoryContainer(drag.containerName);
            const destinationContainer = getInventoryContainer(containerName);
            if (source[drag.index] !== drag.stack || source === destinationContainer && drag.index === index) return;
            const destination = destinationContainer[index];
            if (destination && destination.type === drag.stack.type) {
                const moved = Math.min(drag.stack.count, 99 - destination.count);
                if (!moved) return;
                destination.count += moved;
                drag.stack.count -= moved;
                if (drag.stack.count === 0) source[drag.index] = null;
            } else {
                source[drag.index] = destination;
                destinationContainer[index] = drag.stack;
            }
            selectedInventoryItem = {container: containerName, index};
            if (containerName === 'hotbar') selectedHotbarIndex = index;
            updateHotbar();
        }

        function equipInventoryItem(containerName, index, slotIndex) {
            if (furnacePending || furnaceSaveUncertain) return;
            const container = getInventoryContainer(containerName);
            const stack = container[index];
            if (!stack || PixameEquipment.definitions[stack.type]?.slot !== slotIndex) {
                document.getElementById('equipment-message').textContent = 'Select matching equipment first.';
                return;
            }
            const previous = equippedItems[slotIndex];
            if (previous && stack.count > 1 && !canStoreItems(previous.type, 1)) {
                document.getElementById('equipment-message').textContent = 'Inventory is full.';
                return;
            }
            stack.count--;
            if (!stack.count) container[index] = null;
            if (previous) storeItems(previous.type, 1);
            equippedItems[slotIndex] = {type: stack.type, count: 1};
            document.getElementById('equipment-message').textContent = '';
            updateEquipmentAppearance();
            updateHotbar();
        }

        function unequipItem(index) {
            if (furnacePending || furnaceSaveUncertain || !equippedItems[index]) return;
            if (!storeItems(equippedItems[index].type, 1)) {
                document.getElementById('equipment-message').textContent = 'Inventory is full.';
                return;
            }
            equippedItems[index] = null;
            document.getElementById('equipment-message').textContent = '';
            updateEquipmentAppearance();
            updateHotbar();
        }

        function renderEquipmentSlots() {
            const target = document.getElementById('equipment-slots');
            target.replaceChildren();
            PixameEquipment.slots.forEach((name, index) => {
                const item = equippedItems[index];
                const slot = document.createElement('button');
                slot.type = 'button';
                slot.className = 'inventory-slot';
                slot.draggable = !!item;
                slot.title = item ? `${itemDefinitions[item.type].label} - click to remove or drop replacement` : `Equip ${name}`;
                slot.setAttribute('aria-label', slot.title);
                if (item) {
                    slot.innerHTML = '<canvas class="item-icon" width="36" height="36"></canvas>';
                    drawItemIcon(slot.querySelector('.item-icon'), item.type);
                } else {
                    slot.textContent = ['H', 'C', 'L', 'B'][index];
                }
                slot.addEventListener('click', () => {
                    const selected = getSelectedInventoryStack();
                    mobileInventorySource = null;
                    if (selected && PixameEquipment.definitions[selected.type]?.slot === index &&
                        (!item || item.type !== selected.type)) {
                        equipInventoryItem(selectedInventoryItem.container, selectedInventoryItem.index, index);
                    } else if (item) unequipItem(index);
                    else document.getElementById('equipment-message').textContent = 'Select matching equipment first.';
                });
                slot.addEventListener('contextmenu', event => { event.preventDefault(); unequipItem(index); });
                slot.addEventListener('dragstart', event => {
                    if (!item || furnacePending || furnaceSaveUncertain) return event.preventDefault();
                    inventoryDrag = {containerName: 'equipment', index, stack: item};
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', 'pixame-inventory');
                    slot.classList.add('dragging');
                });
                slot.addEventListener('dragover', event => {
                    if (!inventoryDrag || inventoryDrag.containerName === 'equipment') return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                });
                slot.addEventListener('drop', event => {
                    event.preventDefault();
                    const drag = inventoryDrag;
                    clearInventoryDrag();
                    if (!drag || drag.containerName === 'equipment' ||
                        getInventoryContainer(drag.containerName)[drag.index] !== drag.stack) return;
                    equipInventoryItem(drag.containerName, drag.index, index);
                });
                slot.addEventListener('dragend', clearInventoryDrag);
                target.appendChild(slot);
            });
        }

        function normalizedPersonalCraftingGrid() {
            const populated = personalCraftingGrid.map((type, index) => type ? {type, x: index % 2, y: Math.floor(index / 2)} : null).filter(Boolean);
            if (populated.length === 0) return [];
            const minX = Math.min(...populated.map(item => item.x));
            const minY = Math.min(...populated.map(item => item.y));
            const maxX = Math.max(...populated.map(item => item.x));
            const maxY = Math.max(...populated.map(item => item.y));
            const pattern = [];
            for (let y = minY; y <= maxY; y++) {
                for (let x = minX; x <= maxX; x++) pattern.push(personalCraftingGrid[y * 2 + x] || null);
            }
            return pattern;
        }

        function getPersonalCraftingRecipe() {
            const pattern = JSON.stringify(normalizedPersonalCraftingGrid().map(type => plankTypes.includes(type) ? 'planks' : type));
            return personalCraftingRecipes.find(recipe => JSON.stringify(recipe.pattern) === pattern) || null;
        }

        function renderInventorySlots(containerName, container, target) {
            target.replaceChildren();
            container.forEach((stack, index) => {
                const slot = document.createElement('button');
                slot.type = 'button';
                const selected = selectedInventoryItem.container === containerName && selectedInventoryItem.index === index;
                slot.className = `inventory-slot${selected ? ' selected' : ''}`;
                slot.draggable = !!stack;
                slot.title = stack ? `${itemDefinitions[stack.type].label} ×${stack.count}` : 'Empty slot';
                slot.setAttribute('aria-label', slot.title);
                if (stack) {
                    slot.innerHTML = '<canvas class="item-icon" width="36" height="36"></canvas><span class="item-count"></span>';
                    drawItemIcon(slot.querySelector('.item-icon'), stack.type);
                    slot.querySelector('.item-count').textContent = creativeActive && placeableBlockTypes.has(stack.type) ? '∞' : stack.count;
                }
                slot.addEventListener('click', () => {
                    if (furnacePending || furnaceSaveUncertain) return;
                    if (mobileMode && mobileInventorySource) {
                        const source = mobileInventorySource;
                        mobileInventorySource = null;
                        if (source.containerName !== containerName || source.index !== index) {
                            moveInventoryStack(source, containerName, index);
                            return;
                        }
                    } else if (mobileMode && stack) {
                        mobileInventorySource = {containerName, index, stack};
                    }
                    selectedInventoryItem = {container: containerName, index};
                    if (containerName === 'hotbar') selectedHotbarIndex = index;
                    refreshPlayerInventoryUI();
                    refreshWorkbenchUI();
                    updateHotbar();
                });
                slot.addEventListener('dragstart', event => {
                    if (!stack || furnacePending || furnaceSaveUncertain) {
                        event.preventDefault();
                        return;
                    }
                    inventoryDrag = {containerName, index, stack};
                    event.dataTransfer.effectAllowed = 'move';
                    event.dataTransfer.setData('text/plain', 'pixame-inventory');
                    slot.classList.add('dragging');
                });
                slot.addEventListener('dragover', event => {
                    if (!inventoryDrag || furnacePending || furnaceSaveUncertain) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    slot.classList.add('drag-over');
                });
                slot.addEventListener('dragleave', event => {
                    if (!slot.contains(event.relatedTarget)) slot.classList.remove('drag-over');
                });
                slot.addEventListener('drop', event => {
                    event.preventDefault();
                    const drag = inventoryDrag;
                    clearInventoryDrag();
                    if (!drag || furnacePending || furnaceSaveUncertain) return;
                    moveInventoryStack(drag, containerName, index);
                });
                slot.addEventListener('dragend', clearInventoryDrag);
                target.appendChild(slot);
            });
        }

        function refreshPlayerInventoryUI() {
            renderEquipmentSlots();
            renderInventoryPreview();
            renderInventorySlots('backpack', backpackItems, backpackSlots);
            renderInventorySlots('hotbar', hotbarItems, inventoryHotbarSlots);
            playerCraftGrid.replaceChildren();
            personalCraftingGrid.forEach((type, index) => {
                const cell = document.createElement('button');
                cell.type = 'button';
                cell.className = 'craft-cell';
                cell.title = craftSlotLabel(type, index);
                cell.setAttribute('aria-label', cell.title);
                if (type) {
                    cell.innerHTML = '<canvas class="item-icon" width="44" height="44"></canvas><span class="cell-count">1</span>';
                    drawItemIcon(cell.querySelector('.item-icon'), type);
                }
                cell.addEventListener('click', () => {
                    mobileInventorySource = null;
                    if (personalCraftingGrid[index]) {
                        if (mobileMode && canStoreItems(personalCraftingGrid[index], 1)) {
                            storeItems(personalCraftingGrid[index], 1);
                            personalCraftingGrid[index] = null;
                            updateHotbar();
                        }
                        return;
                    }
                    const stack = getSelectedInventoryStack();
                    if (!stack || stack.count < 1) return;
                    personalCraftingGrid[index] = stack.type;
                    if (!creativeActive) {
                        stack.count--;
                        if (stack.count === 0) getInventoryContainer(selectedInventoryItem.container)[selectedInventoryItem.index] = null;
                    }
                    updateHotbar();
                });
                cell.addEventListener('contextmenu', event => {
                    event.preventDefault();
                    if (!personalCraftingGrid[index] || !canStoreItems(personalCraftingGrid[index], 1)) return;
                    storeItems(personalCraftingGrid[index], 1);
                    personalCraftingGrid[index] = null;
                    updateHotbar();
                });
                playerCraftGrid.appendChild(cell);
            });

            const recipe = getPersonalCraftingRecipe();
            if (!recipe) {
                playerCraftOutput.textContent = '';
                playerCraftOutput.setAttribute('aria-label', personalCraftingGrid.some(Boolean) ? 'No matching recipe' : 'Crafting result: add materials');
                playerCraftOutput.removeAttribute('title');
                playerCraftOutput.disabled = true;
                return;
            }
            playerCraftOutput.disabled = !canStoreItems(recipe.output.type, recipe.output.count);
            const resultLabel = `${itemDefinitions[recipe.output.type].label} ×${recipe.output.count}`;
            playerCraftOutput.setAttribute('aria-label', resultLabel);
            playerCraftOutput.title = resultLabel;
            playerCraftOutput.innerHTML = `<canvas class="item-icon" width="40" height="40"></canvas>${recipe.output.count > 1 ? `<span class="item-count">${recipe.output.count}</span>` : ''}`;
            drawItemIcon(playerCraftOutput.querySelector('.item-icon'), recipe.output.type);
        }

        playerCraftOutput.addEventListener('click', () => {
            const recipe = getPersonalCraftingRecipe();
            if (!recipe || !canStoreItems(recipe.output.type, recipe.output.count)) return;
            storeItems(recipe.output.type, recipe.output.count);
            personalCraftingGrid.fill(null);
            updateHotbar();
            showItemNotification();
        });

        function setPlayerInventoryOpen(isOpen) {
            if (isOpen && (blockEditPending || blockEditUncertain)) return;
            mobileInventorySource = null;
            if (isOpen) resetMobileInput();
            if (isOpen) setBlockPaletteOpen(false);
            if (isOpen && furnaceOpen) setFurnaceOpen(false);
            if (isOpen && workbenchOpen) setWorkbenchOpen(false);
            if (isOpen && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            playerInventory.hidden = !isOpen;
            playerInventoryOpen = isOpen;
            document.body.classList.toggle('inventory-open', isOpen);
            inventoryToggle.setAttribute('aria-expanded', String(isOpen));
            if (isOpen) refreshPlayerInventoryUI();
        }

        let pressWorkbenchOpen = false;
        let cookingWorkbenchOpen = false;
        function refreshWorkbenchUI() {
            if (!workbenchOpen) return;
            renderInventorySlots('backpack', backpackItems, workbenchBackpackSlots);
            renderInventorySlots('hotbar', hotbarItems, workbenchHotbarSlots);
            workbenchMain.hidden = cookingWorkbenchOpen;
            workbenchCookingPanel.hidden = !cookingWorkbenchOpen;
            if (cookingWorkbenchOpen) {
                workbenchCookingRecipes.replaceChildren();
                for (const recipe of cookingRecipes) {
                    const button = document.createElement('button');
                    const canCraft = hasRecipeIngredients(recipe) && canStoreItems(recipe.output.type, recipe.output.count);
                    button.type = 'button';
                    button.className = 'recipe-card';
                    button.disabled = !canCraft;
                    button.innerHTML = `<canvas class="item-icon" width="36" height="36"></canvas><span>${recipe.label}<br><small>${Object.entries(recipe.ingredients).map(([type, count]) => `${itemDefinitions[type].label} ×${count}`).join(' · ')}</small></span><strong class="recipe-output">×${recipe.output.count}</strong>`;
                    drawItemIcon(button.querySelector('.item-icon'), recipe.output.type);
                    button.addEventListener('click', () => {
                        craftRecipe(recipe);
                        refreshWorkbenchUI();
                    });
                    workbenchCookingRecipes.appendChild(button);
                }
                return;
            }
            workbenchCraftGrid.replaceChildren();
            craftingGrid.forEach((type, index) => {
                const cell = document.createElement('button');
                cell.type = 'button';
                cell.className = 'craft-cell';
                cell.title = craftSlotLabel(type, index);
                cell.setAttribute('aria-label', cell.title);
                if (type) {
                    cell.innerHTML = '<canvas class="item-icon" width="44" height="44"></canvas><span class="cell-count">1</span>';
                    drawItemIcon(cell.querySelector('.item-icon'), type);
                }
                cell.addEventListener('click', () => {
                    mobileInventorySource = null;
                    if (craftingGrid[index]) {
                        if (mobileMode && canStoreItems(craftingGrid[index], 1)) {
                            storeItems(craftingGrid[index], 1);
                            craftingGrid[index] = null;
                            updateHotbar();
                        }
                        return;
                    }
                    const selected = getSelectedInventoryStack();
                    if (!selected || selected.count < 1) return;
                    craftingGrid[index] = selected.type;
                    removeItems(selected.type, 1);
                    updateHotbar();
                });
                cell.addEventListener('contextmenu', event => {
                    event.preventDefault();
                    if (!craftingGrid[index] || !canStoreItems(craftingGrid[index], 1)) return;
                    storeItems(craftingGrid[index], 1);
                    craftingGrid[index] = null;
                    updateHotbar();
                });
                workbenchCraftGrid.appendChild(cell);
            });

            const recipe = getManualRecipe(pressWorkbenchOpen);
            if (!recipe) {
                workbenchOutput.textContent = '';
                workbenchOutput.setAttribute('aria-label', craftingGrid.some(Boolean) ? 'No matching recipe' : 'Crafting result: add materials');
                workbenchOutput.removeAttribute('title');
                workbenchOutput.disabled = true;
                workbenchOutput.oncontextmenu = null;
                return;
            }
            workbenchOutput.disabled = !canStoreItems(recipe.output.type, recipe.output.count);
            const resultLabel = `${itemDefinitions[recipe.output.type].label} ×${recipe.output.count}`;
            workbenchOutput.setAttribute('aria-label', resultLabel);
            workbenchOutput.title = resultLabel;
            workbenchOutput.innerHTML = `<canvas class="item-icon" width="40" height="40"></canvas>${recipe.output.count > 1 ? `<span class="item-count">${recipe.output.count}</span>` : ''}`;
            drawItemIcon(workbenchOutput.querySelector('.item-icon'), recipe.output.type);
            workbenchOutput.oncontextmenu = event => {
                event.preventDefault();
                collectManualCraft(recipe);
            };
        }

        workbenchOutput.addEventListener('click', () => collectManualCraft(getManualRecipe(pressWorkbenchOpen)));

        function setWorkbenchOpen(isOpen, press = false, cooking = false) {
            if (isOpen && (blockEditPending || blockEditUncertain)) return;
            mobileInventorySource = null;
            if (isOpen) resetMobileInput();
            if (isOpen && furnaceOpen) setFurnaceOpen(false);
            if (isOpen && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            workbenchScreen.hidden = !isOpen;
            workbenchOpen = isOpen;
            pressWorkbenchOpen = isOpen && press;
            cookingWorkbenchOpen = isOpen && cooking;
            workbenchTitle.textContent = cookingWorkbenchOpen ? 'Cooking Station' : pressWorkbenchOpen ? 'Press Workbench' : 'Crafting Table';
            workbenchClose.setAttribute('aria-label', `Close ${workbenchTitle.textContent}`);
            workbenchScreen.setAttribute('aria-label', workbenchTitle.textContent);
            document.body.classList.toggle('workbench-open', isOpen);
            if (isOpen) {
                setPlayerInventoryOpen(false);
                setBlockPaletteOpen(false);
                refreshWorkbenchUI();
            }
        }

        let furnaceMessage = '';
        let furnaceRequestId = 0;
        let furnaceViewPending = false;
        let furnaceInventorySignature = '';

        function refreshFurnaceUI() {
            if (!furnaceOpen) return;
            const signature = JSON.stringify([hotbarItems, backpackItems, selectedInventoryItem, furnacePending, furnaceSaveUncertain]);
            if (signature !== furnaceInventorySignature) {
                furnaceInventorySignature = signature;
                renderInventorySlots('backpack', backpackItems, furnaceBackpackSlots);
                renderInventorySlots('hotbar', hotbarItems, furnaceHotbarSlots);
            }
            for (const [name, element] of Object.entries(furnaceSlotElements)) {
                const stack = furnaceState && furnaceState[name];
                element.disabled = furnacePending || furnaceSaveUncertain || !furnaceState;
                element.title = stack ? `${itemDefinitions[stack.type].label} ×${stack.count}` : `Empty ${name} slot`;
                element.replaceChildren();
                if (stack) {
                    element.innerHTML = '<canvas class="item-icon" width="44" height="44"></canvas><span class="cell-count"></span>';
                    drawItemIcon(element.querySelector('.item-icon'), stack.type);
                    element.querySelector('.cell-count').textContent = stack.count;
                }
            }
            if (furnaceMessage) furnaceStatus.textContent = furnaceMessage;
            else if (!furnaceState) furnaceStatus.textContent = 'Loading...';
            else if (furnaceState.endAt) {
                const seconds = Math.max(0, Math.ceil((furnaceState.endAt - (Date.now() + furnaceTimeOffset)) / 1000));
                furnaceStatus.textContent = `Smelting: ${seconds}s`;
            } else furnaceStatus.textContent = 'Waiting for ore and fuel';
        }

        async function requestFurnace(action, slot = null) {
            if (!furnaceOpen || !accountReady || furnaceSaveUncertain || (action === 'view' ? furnaceViewPending || furnacePending : furnacePending)) return;
            const requestId = ++furnaceRequestId;
            const position = {...furnacePosition};
            if (action === 'view') furnaceViewPending = true;
            else {
                furnaceMessage = '';
                furnacePending = true;
                if (accountProfileTimer !== null) {
                    clearTimeout(accountProfileTimer);
                    accountProfileTimer = null;
                }
                refreshFurnaceUI();
            }
            let timeout;
            try {
                if (action !== 'view') await profileSaveChain;
                const controller = new AbortController();
                timeout = setTimeout(() => controller.abort(), 10000);
                const body = {...position, action, slot};
                if (action !== 'view') {
                    body.profile = playerProfile();
                    body.revision = profileRevision;
                    body.container = selectedInventoryItem.container === 'backpack' ? 'backpackItems' : 'hotbarItems';
                    body.index = selectedInventoryItem.index;
                }
                const response = await fetch('/api/furnace', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}`, 'X-Pixame-Room': roomId},
                    body: JSON.stringify(body),
                    signal: controller.signal
                });
                const data = await response.json();
                if (response.status === 401) {
                    accountReady = false;
                    accountSession = null;
                    localStorage.removeItem(accountStorageKey);
                    showAuth('Your session expired. Please sign in again.');
                }
                if (response.status === 409) {
                    accountReady = false;
                    furnaceSaveUncertain = true;
                    showAuth('Player data changed in another session. Sign in again.');
                }
                if (!response.ok) throw new Error(data.error || 'Furnace request failed.');
                if (action !== 'view') {
                    profileRevision = data.revision;
                    hotbarItems.splice(0, hotbarItems.length, ...readSavedSlots(data.profile.hotbarItems, hotbarItems.length));
                    backpackItems.splice(0, backpackItems.length, ...readSavedSlots(data.profile.backpackItems, backpackItems.length));
                    savePlayerState();
                }
                if (requestId === furnaceRequestId && furnaceOpen) {
                    furnaceState = data.furnace;
                    furnaceTimeOffset = data.serverTime - Date.now();
                    if (action !== 'view') furnaceMessage = '';
                }
                if (action !== 'view') updateHotbar();
            } catch (error) {
                console.error('Furnace request failed:', error);
                if (action !== 'view' && (error instanceof TypeError || error.name === 'AbortError' || error instanceof SyntaxError)) {
                    furnaceSaveUncertain = true;
                    furnaceMessage = 'Connection lost. Reload and sign in before continuing.';
                } else furnaceMessage = error.message;
            } finally {
                clearTimeout(timeout);
                if (action === 'view') furnaceViewPending = false;
                else {
                    furnacePending = false;
                    if (!furnaceSaveUncertain) scheduleAccountProfileSave();
                }
                refreshFurnaceUI();
            }
        }

        function setFurnaceOpen(isOpen, position = null) {
            if (isOpen && (blockEditPending || blockEditUncertain)) return;
            if (furnacePending || furnaceSaveUncertain) return;
            mobileInventorySource = null;
            if (isOpen) resetMobileInput();
            if (isOpen && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            furnaceScreen.hidden = !isOpen;
            furnaceOpen = isOpen;
            document.body.classList.toggle('workbench-open', isOpen);
            clearInterval(furnacePollTimer);
            furnaceRequestId++;
            if (isOpen) {
                setWorkbenchOpen(false);
                setPlayerInventoryOpen(false);
                setBlockPaletteOpen(false);
                document.body.classList.add('workbench-open');
                furnacePosition = position;
                furnaceState = null;
                furnaceMessage = '';
                furnaceInventorySignature = '';
                requestFurnace('view');
                furnacePollTimer = setInterval(() => {
                    refreshFurnaceUI();
                    requestFurnace('view');
                }, 1000);
                refreshFurnaceUI();
            }
        }

        for (const [name, element] of Object.entries(furnaceSlotElements)) {
            element.addEventListener('click', () => {
                mobileInventorySource = null;
                requestFurnace(name === 'output' || mobileMode && furnaceState?.[name] ? 'take' : 'insert', name);
            });
            element.addEventListener('contextmenu', event => {
                event.preventDefault();
                requestFurnace('take', name);
            });
        }
        document.querySelector('[data-close-furnace]').addEventListener('click', () => setFurnaceOpen(false));

        function addPaletteBlock(type) {
            if (!creativeActive || !placeableBlockTypes.has(type)) return;
            const existingIndex = hotbarItems.findIndex(slot => slot?.type === type && slot.count < 99);
            const emptyIndex = hotbarItems.findIndex(slot => slot === null);
            const slotIndex = existingIndex >= 0 ? existingIndex : emptyIndex;
            if (slotIndex < 0) return;
            if (existingIndex >= 0) {
                hotbarItems[slotIndex].count = Math.min(99, hotbarItems[slotIndex].count + 64);
            } else {
                hotbarItems[slotIndex] = {type, count: 64};
            }

            selectedHotbarIndex = slotIndex;
            updateHotbar();
            showItemNotification();
            setBlockPaletteOpen(false);
        }

        const adminItemSelect = document.getElementById('admin-item-select');
        const adminItemMessage = document.getElementById('admin-item-message');
        adminItemSelect.addEventListener('focus', () => {
            const previous = adminItemSelect.value;
            adminItemSelect.replaceChildren();
            for (const [type, definition] of Object.entries(itemDefinitions)) {
                adminItemSelect.add(new Option(definition.label, type));
            }
            if (itemDefinitions[previous]) adminItemSelect.value = previous;
        });
        document.getElementById('admin-item-add').addEventListener('click', () => {
            if (!creativeActive) return;
            const type = adminItemSelect.value;
            if (!itemDefinitions[type]) {
                adminItemMessage.textContent = 'Select an item.';
                return;
            }
            if (!canStoreItems(type, 64)) {
                adminItemMessage.textContent = 'Not enough inventory space.';
                return;
            }
            storeItems(type, 64);
            updateHotbar();
            adminItemMessage.textContent = '';
        });

        inventoryToggle.addEventListener('click', () => {
            setPlayerInventoryOpen(playerInventory.hidden);
        });
        document.querySelector('[data-close-player-inventory]').addEventListener('click', () => setPlayerInventoryOpen(false));
        document.querySelector('[data-open-blocks]').addEventListener('click', () => {
            setPlayerInventoryOpen(false);
            setBlockPaletteOpen(true);
        });
        document.querySelector('[data-close-workbench]').addEventListener('click', () => setWorkbenchOpen(false));
        blockPalette.querySelector('.palette-close').addEventListener('click', () => setBlockPaletteOpen(false));
        blockPalette.querySelectorAll('[data-block-type]').forEach(button => {
            button.addEventListener('click', () => addPaletteBlock(button.dataset.blockType));
        });
        blockPalette.querySelectorAll('[data-palette-page]').forEach(button => {
            button.addEventListener('click', () => setPalettePage(button.dataset.palettePage));
        });
        window.addEventListener('keydown', event => {
            if (roomSwitching) return;
            if (!authScreen.hidden || !settingsScreen.hidden || social.isOpen()) return;
            if (!document.getElementById('admin-screen').hidden) return;
            if (isTextInputTarget(event.target)) return;
            if (furnacePending || furnaceSaveUncertain) return;
            if (isKeyBound('blockPalette', event)) {
                event.preventDefault();
                setPlayerInventoryOpen(false);
                setBlockPaletteOpen(blockPalette.hidden);
                return;
            }
            if (isKeyBound('inventory', event)) {
                if (event.code === 'Tab' && !playerInventory.hidden) return;
                event.preventDefault();
                if (furnaceOpen) { setFurnaceOpen(false); return; }
                if (workbenchOpen) { setWorkbenchOpen(false); return; }
                setPlayerInventoryOpen(playerInventory.hidden);
                return;
            }
            if (event.key === 'Escape' && !playerInventory.hidden) setPlayerInventoryOpen(false);
            if (event.key === 'Escape' && !workbenchScreen.hidden) setWorkbenchOpen(false);
            if (event.key === 'Escape' && !blockPalette.hidden) setBlockPaletteOpen(false);
            if (event.key === 'Escape' && furnaceOpen) setFurnaceOpen(false);
        });
        drawAllBlockIcons();
        craftingReady = true;
        setPalettePage(activePalettePage);

        function updateMiningCracks(target, progress) {
            if (!target || progress <= 0) {
                crackMesh.visible = false;
                crackTargetKey = null;
                crackStage = 0;
                return;
            }
            const targetKey = blockKey(target.x, target.y, target.z);
            const nextStage = Math.max(1, Math.min(8, Math.ceil(progress * 8)));
            crackMesh.position.set(target.x + 0.5, target.y + 0.5, target.z + 0.5);
            crackMesh.visible = true;
            if (targetKey === crackTargetKey && nextStage === crackStage) return;
            crackTargetKey = targetKey;
            crackStage = nextStage;
            crackContext.clearRect(0, 0, 64, 64);
            const size = 12 + Math.round(48 * nextStage / 8);
            const inset = Math.floor((64 - size) / 2);
            const border = 2 + Math.floor(nextStage / 4);
            const far = inset + size - border;
            crackContext.fillStyle = 'rgba(31, 28, 25, 0.92)';
            crackContext.fillRect(inset, inset, size, border);
            crackContext.fillRect(inset, far, size, border);
            crackContext.fillRect(inset, inset, border, size);
            crackContext.fillRect(far, inset, border, size);
            crackContext.fillStyle = 'rgba(220, 215, 196, 0.72)';
            crackContext.fillRect(inset + border, inset + border, Math.max(1, size - border * 2), 1);
            crackContext.fillRect(inset + border, inset + border, 1, Math.max(1, size - border * 2));
            crackTexture.needsUpdate = true;
        }

        function findAimedBlock() {
            const aimCamera = getAimCamera();
            blockRaycaster.setFromCamera(screenCenter, aimCamera);
            blockRaycaster.far = aimCamera === camera
                ? blockReach
                : aimCamera.position.distanceTo(viewTarget) + blockReach;
            const candidates = [];
            for (const chunk of terrainChunks.values()) {
                const minX = chunk.chunkX * chunkSize;
                const minZ = chunk.chunkZ * chunkSize;
                const bounds = new THREE.Box3(
                    new THREE.Vector3(minX, worldBottomY, minZ),
                    new THREE.Vector3(minX + chunkSize, 256, minZ + chunkSize)
                );
                if (blockRaycaster.ray.intersectsBox(bounds)) candidates.push(chunk.group);
            }
            const hits = blockRaycaster.intersectObjects(candidates, true);
            for (const hit of hits) {
                const mesh = hit.object;
                if (mesh.material === waterMaterial) continue;
                let x, y, z, type;
                if (mesh.isInstancedMesh && hit.instanceId !== undefined) {
                    const record = mesh.userData.blockRecords?.[hit.instanceId];
                    if (!record) continue;
                    [x, y, z] = record;
                    const recordHeight = record[3] || 1;
                    if (recordHeight > 1) {
                        y = Math.max(y, Math.min(y + recordHeight - 1, Math.floor(hit.point.y)));
                    }
                    type = mesh.userData.blockType === 'tree' ? record[7] : mesh.userData.blockType || record[7];
                    if (!type) {
                        const column = sampleTerrainColumn(x, z);
                        type = y < column.height - 1 ? 'dirt' : column.surfaceType;
                    }
                } else if (mesh.userData.worldPos) {
                    ({x, y, z} = mesh.userData.worldPos);
                    type = mesh.userData.blockType || 'grass';
                } else {
                    continue;
                }
                const normal = hit.face?.normal?.clone().transformDirection(mesh.matrixWorld);
                if (!normal) continue;
                const max = Math.max(Math.abs(normal.x), Math.abs(normal.y), Math.abs(normal.z));
                normal.set(Math.abs(normal.x) === max ? Math.sign(normal.x) : 0,
                    Math.abs(normal.y) === max && Math.abs(normal.x) !== max ? Math.sign(normal.y) : 0,
                    Math.abs(normal.z) === max && Math.abs(normal.x) !== max && Math.abs(normal.y) !== max ? Math.sign(normal.z) : 0);
                return {x, y, z, type, normal, aimPoint: hit.point.clone()};
            }
            return null;
        }

        function minedItemType(type, tool) {
            if (PixameCookingContent.guaranteedDrop(type)) return null;
            if (type === 'coal_ore') return tool === 'wooden_pickaxe' || tool === 'stone_pickaxe' ? 'coal' : null;
            if (type === 'diamond_ore') return tool === 'stone_pickaxe' ? 'diamond' : null;
            if (type === 'gold_ore') return tool === 'stone_pickaxe' ? 'gold_ore' : null;
            return type;
        }

        function submitBlockEdit(edit, onSuccess) {
            if (!socket.connected || blockEditPending || blockEditUncertain || furnacePending || furnaceSaveUncertain) {
                roomMessage.textContent = 'Wait for the connection and pending operations before editing.';
                return;
            }
            blockEditPending = true;
            socket.timeout(5000).emit('blockEdit', {...edit, expected: currentWorldEdit(edit.x, edit.y, edit.z)}, (error, result) => {
                blockEditPending = false;
                if (error) {
                    blockEditUncertain = true;
                    roomMessage.textContent = 'World edit confirmation was lost. Reload to synchronize before continuing.';
                    window.alert(roomMessage.textContent);
                    return;
                }
                if (!result?.ok || !result.edit) {
                    roomMessage.textContent = result?.error || 'World edit failed.';
                    return;
                }
                applyWorldEdit(result.edit);
                onSuccess(result.edit, result.drop);
            });
        }

        function performBlockAction(button, targetOverride = null) {
            if (blockEditPending || blockEditUncertain) return;
            const target = targetOverride || findAimedBlock();
            if (!target) return;
            if (button === 0) {
                if (target.type === 'bedrock' || target.y === worldBottomY) return;
                const key = blockKey(target.x, target.y, target.z);
                const placedType = placedBlocks.get(key);
                if (removedBlocks.has(key) && !placedType) return;
                const minedType = placedType || target.type;
                const tool = hotbarItems[selectedHotbarIndex]?.type;
                const inventoryType = minedItemType(minedType, tool);
                const guaranteedDrop = PixameCookingContent.guaranteedDrop(minedType);
                if (inventoryType && !canStoreItem(inventoryType)) return;
                if (guaranteedDrop && !canStoreItem(guaranteedDrop)) return;
                submitBlockEdit({x: target.x, y: target.y, z: target.z,
                    removed: placedType ? removedBlocks.has(key) : true, placedType: null,
                    ...(plantBlockTypes.has(minedType) ? {harvestedType: minedType} : {})}, (_edit, drop) => {
                    if (inventoryType) storeItem(inventoryType);
                    if (drop && canStoreItem(drop)) storeItem(drop);
                    updateHotbar();
                    showItemNotification();
                });
                return;
            }

            if (button !== 2) return;
            if (target.type === 'turn_crank') {
                if (!socket.connected) {
                    showMechanicalError('Connect before turning the crank.');
                    return;
                }
                socket.timeout(5000).emit('turnCrank', {x: target.x, y: target.y, z: target.z}, (error, result) => {
                    if (error || !result?.ok) showMechanicalError(error ? 'Crank request timed out; check the crank before retrying.' : result?.error || 'Could not turn the crank.');
                });
                return;
            }
            if (target.type === 'crafting_table') {
                setWorkbenchOpen(true);
                return;
            }
            if (target.type === 'press_table') {
                setWorkbenchOpen(true, true);
                return;
            }
            if (target.type === 'cooking_station') {
                setWorkbenchOpen(true, false, true);
                return;
            }
            if (target.type === 'furnace') {
                setFurnaceOpen(true, {x: target.x, y: target.y, z: target.z});
                return;
            }
            const selected = hotbarItems[selectedHotbarIndex];
            if (!selected || selected.count <= 0) return;
            if (!placeableBlockTypes.has(selected.type)) return;
            if (plantBlockTypes.has(target.type) && selected.type === target.type) return;
            const replaceGrass = plantBlockTypes.has(target.type);
            const x = target.x + (replaceGrass ? 0 : target.normal.x);
            const y = target.y + (replaceGrass ? 0 : target.normal.y);
            const z = target.z + (replaceGrass ? 0 : target.normal.z);
            const key = blockKey(x, y, z);
            if (isSolidBlockAt(x, y, z)) return;
            if (plantBlockTypes.has(selected.type) && (!isSolidBlockAt(x, y - 1, z) ||
                (y < waterLevel && isWaterAt(x + 0.5, z + 0.5)))) return;

            const playerBox = createPlayerBox(camera.position);
            const newBlockBox = new THREE.Box3(
                new THREE.Vector3(x, y, z),
                new THREE.Vector3(x + 1, y + 1, z + 1)
            );
            if (!plantBlockTypes.has(selected.type) && boxesOverlapStrict(playerBox, newBlockBox)) return;

            const selectedIndex = selectedHotbarIndex;
            const consume = !creativeActive;
            const axis = target.normal.x ? 'x' : target.normal.y ? 'y' : 'z';
            const orientation = mechanicalTypes.has(selected.type)
                ? {axis, ...(selected.type === 'turn_crank' ? {facing: target.normal[axis]} : {})} : {};
            submitBlockEdit({x, y, z, removed: removedBlocks.has(key) || replaceGrass || plantBlockTypes.has(selected.type),
                placedType: selected.type, ...orientation}, () => {
                startHeldItemSwing('place');
                if (consume) {
                    selected.count--;
                    if (selected.count === 0) hotbarItems[selectedIndex] = null;
                }
                updateHotbar();
            });
        }

        renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());

        // ==========================================
        // 🌐 【联机核心第二步】连接服务器 & 渲染其他玩家
        // ==========================================
        let tribeMemberIds = new Set();
        const tribeLocations = document.getElementById('tribe-locations');
        const socket = io({autoConnect: false, query: {room: roomId}});
        socket.on('connect', publishActiveSkin);
        const social = createSocialUI({
            socket, currentRoom: roomId, joinRoom: leaveRoomAndGo,
            canOpen: () => accountReady && authScreen.hidden && !roomSwitching,
            prepareInput: () => {
                resetMobileInput();
                look.dragging = false;
                if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            },
            onDisconnect: () => {
                isRoomCreative = false;
                setAdminStatus(isPlayerAdmin);
                setBlockPaletteOpen(false);
                tribeMemberIds.clear();
                tribeLocations.replaceChildren();
                for (const id of Object.keys(otherPlayers)) removeRemotePlayer(id);
                clearVillageEntities();
            },
            onTribeUpdate: tribe => {
                tribeMemberIds = new Set((tribe?.members || []).map(member => member.id));
            },
            onTeleportPosition: teleportToPosition,
            onRenamed: username => {
                if (!accountSession) return;
                accountSession.username = username;
                try { localStorage.setItem(accountStorageKey, JSON.stringify(accountSession)); }
                catch (error) {
                    console.error('Could not save updated name:', error);
                    document.getElementById('friends-message').textContent = 'Could not save updated name locally.';
                }
            }
        });
        socket.on('roomPermissions', permissions => {
            if (!permissions || !['member', 'admin', 'co-owner', 'owner'].includes(permissions.role) ||
                typeof permissions.creative !== 'boolean') return;
            isRoomCreative = permissions.creative;
            const couldManageRoom = !roomSettings.hidden;
            roomSettings.hidden = !['owner', 'co-owner'].includes(permissions.role);
            roomSettingsUnavailable.hidden = !roomSettings.hidden;
            if (!couldManageRoom && !roomSettings.hidden && !document.getElementById('settings-room').hidden) {
                if (roomSettings.open) roomManagement(null);
                else roomSettings.open = true;
            }
            setAdminStatus(isPlayerAdmin);
            if (!creativeActive) setBlockPaletteOpen(false);
        });
        socket.on('moderationAction', ({message}) => {
            accountReady = false;
            accountSession = null;
            localStorage.removeItem(accountStorageKey);
            showAuth(message);
        });
        socket.on('roomAccessRevoked', ({message}) => {
            accountReady = false;
            roomMessage.textContent = `${message} Exit to the main menu.`;
        });
        socket.on('connect_error', error => {
            if (error.message === 'Sign in is required or your account is banned.') {
                accountReady = false;
                accountSession = null;
                localStorage.removeItem(accountStorageKey);
                showAuth(error.message);
            } else {
                roomMessage.textContent = `Connection failed: ${error.message}`;
            }
        });
        const otherPlayers = {};
        const villageEntityMeshes = new Map();
        const villageEntityMaterials = {
            skin: new THREE.MeshLambertMaterial({color: 0xb98564}),
            clothes: new THREE.MeshLambertMaterial({color: 0x81624c}),
            legs: new THREE.MeshLambertMaterial({color: 0x493a31}),
            fur: new THREE.MeshLambertMaterial({color: 0xd4cab4}),
            dark: new THREE.MeshLambertMaterial({color: 0x433d37}),
            collar: new THREE.MeshLambertMaterial({color: 0xc84435})
        };
        const villageEntityGeometry = new THREE.BoxGeometry(1, 1, 1);
        function createVillageEntity(kind) {
            const root = new THREE.Group();
            const limbs = [];
            function part(material, x, y, z, width, height, depth) {
                const mesh = new THREE.Mesh(villageEntityGeometry, villageEntityMaterials[material]);
                mesh.position.set(x, y, z);
                mesh.scale.set(width, height, depth);
                mesh.castShadow = true;
                root.add(mesh);
                return mesh;
            }
            function leg(material, x, z, width, height, depth, phase) {
                const pivot = new THREE.Group();
                pivot.position.set(x, height, z);
                const mesh = new THREE.Mesh(villageEntityGeometry, villageEntityMaterials[material]);
                mesh.position.y = -height / 2;
                mesh.scale.set(width, height, depth);
                mesh.castShadow = true;
                pivot.add(mesh);
                root.add(pivot);
                limbs.push({pivot, phase});
            }
            let collar = null, tail = null;
            if (kind === 'villager') {
                leg('legs', -0.15, 0, 0.27, 0.68, 0.28, 1);
                leg('legs', 0.15, 0, 0.27, 0.68, 0.28, -1);
                part('clothes', 0, 0.92, 0, 0.62, 0.65, 0.34);
                part('clothes', 0, 0.95, -0.2, 0.68, 0.22, 0.25);
                part('skin', 0, 1.53, 0, 0.52, 0.55, 0.48);
                part('skin', 0, 1.46, -0.29, 0.16, 0.22, 0.12);
                part('dark', -0.13, 1.6, -0.246, 0.07, 0.07, 0.02);
                part('dark', 0.13, 1.6, -0.246, 0.07, 0.07, 0.02);
            } else {
                part('fur', 0, 0.48, 0, 0.48, 0.48, 0.8);
                for (const x of [-0.16, 0.16]) for (const z of [-0.28, 0.28]) {
                    leg('fur', x, z, 0.16, 0.3, 0.16, x * z > 0 ? 1 : -1);
                }
                part('fur', 0, 0.68, -0.43, 0.44, 0.42, 0.4);
                part('fur', 0, 0.59, -0.69, 0.25, 0.2, 0.16);
                part('dark', 0, 0.64, -0.78, 0.12, 0.09, 0.04);
                for (const x of [-0.12, 0.12]) part('dark', x, 0.74, -0.635, 0.06, 0.07, 0.02);
                for (const x of [-0.22, 0.22]) part('dark', x, 0.79, -0.43, 0.12, 0.24, 0.2);
                tail = part('fur', 0, 0.62, 0.48, 0.14, 0.14, 0.35);
                collar = part('collar', 0, 0.5, -0.28, 0.54, 0.15, 0.18);
                collar.visible = false;
            }
            scene.add(root);
            return {root, collar, tail, limbs, phase: 0, swing: 0, idleTime: 0, target: new THREE.Vector3()};
        }
        function clearVillageEntities() {
            for (const entity of villageEntityMeshes.values()) scene.remove(entity.root);
            villageEntityMeshes.clear();
        }
        socket.on('villageEntities', entries => {
            if (!Array.isArray(entries)) return;
            const seen = new Set();
            for (const data of entries) {
                if (!data || typeof data.id !== 'string' || !['villager', 'dog'].includes(data.kind) ||
                    !['x', 'y', 'z'].every(axis => Number.isFinite(data[axis]))) continue;
                seen.add(data.id);
                let entity = villageEntityMeshes.get(data.id);
                if (!entity) {
                    entity = createVillageEntity(data.kind);
                    entity.root.position.set(data.x, data.y, data.z);
                    villageEntityMeshes.set(data.id, entity);
                }
                entity.data = data;
                entity.target.set(data.x, data.y, data.z);
                if (entity.collar) entity.collar.visible = !!data.owner;
            }
            for (const [id, entity] of villageEntityMeshes) {
                if (seen.has(id)) continue;
                scene.remove(entity.root);
                villageEntityMeshes.delete(id);
            }
        });
        function updateVillageEntities(dt) {
            for (const entity of villageEntityMeshes.values()) {
                const dx = entity.target.x - entity.root.position.x;
                const dz = entity.target.z - entity.root.position.z;
                if (dx * dx + dz * dz > 0.001) entity.root.rotation.y = Math.atan2(-dx, -dz);
                const moving = dx * dx + dz * dz > 0.0004;
                entity.swing += ((moving ? 1 : 0) - entity.swing) * Math.min(1, dt * 10);
                if (moving) entity.phase += dt * 9;
                entity.idleTime += dt;
                for (const limb of entity.limbs) {
                    limb.pivot.rotation.x = Math.sin(entity.phase) * entity.swing * 0.55 * limb.phase;
                }
                if (entity.tail) entity.tail.rotation.y = Math.sin(entity.idleTime * 5) * 0.3;
                entity.root.position.lerp(entity.target, Math.min(1, dt * 5));
            }
        }
        function interactVillageEntity() {
            if (!socket.connected || !accountReady || !authScreen.hidden || playerInventoryOpen ||
                workbenchOpen || furnaceOpen || !blockPalette.hidden) return false;
            const aimCamera = getAimCamera();
            blockRaycaster.setFromCamera(screenCenter, aimCamera);
            blockRaycaster.far = aimCamera === camera ? blockReach : aimCamera.position.distanceTo(viewTarget) + blockReach;
            const hits = blockRaycaster.intersectObjects(Array.from(villageEntityMeshes.values(), entity => entity.root), true);
            if (!hits.length) return false;
            const block = findAimedBlock();
            if (block && block.aimPoint.distanceTo(blockRaycaster.ray.origin) < hits[0].distance) return false;
            let root = hits[0].object;
            while (root.parent && root.parent !== scene) root = root.parent;
            const entity = Array.from(villageEntityMeshes.values()).find(item => item.root === root);
            if (!entity) return false;
            if (entity.data.kind === 'villager') {
                roomMessage.textContent = 'Villager trading is not available yet.';
                return true;
            }
            socket.timeout(5000).emit('tameDog', entity.data.id, (error, result) => {
                roomMessage.textContent = error ? 'Dog interaction timed out. Check the dog before trying again.' :
                    result?.ok ? 'The dog is now following you!' : result?.error || 'Could not tame the dog.';
            });
            return true;
        }

        function loadRemotePlayer(id) {
            if (!avatarFactory) return;
            const avatar = avatarFactory.create();
            const nameCanvas = document.createElement('canvas');
            nameCanvas.width = 512;
            nameCanvas.height = 96;
            const nameTexture = new THREE.CanvasTexture(nameCanvas);
            const tag = new THREE.Sprite(new THREE.SpriteMaterial({map: nameTexture, depthTest: true, depthWrite: false}));
            tag.position.set(0, 2.08, 0);
            tag.scale.set(1.25, 0.235, 1);
            avatar.root.add(tag);
            const location = document.createElement('span');
            location.className = 'tribe-location';
            location.hidden = true;
            tribeLocations.appendChild(location);
            otherPlayers[id] = { id, avatar, skin: 'classic', outfit: null, lastPosition: null, animation: {}, tag, nameCanvas, nameTexture, username: null, location, accountId: null };
            scene.add(avatar.root);
        }

        function updateRemotePlayer(remotePlayer, playerData) {
            const username = typeof playerData.username === 'string' ? playerData.username : 'Player';
            remotePlayer.accountId = playerData.accountId;
            if (remotePlayer.username !== username) {
                remotePlayer.username = username;
                const ctx = remotePlayer.nameCanvas.getContext('2d');
                ctx.clearRect(0, 0, 512, 96);
                ctx.fillStyle = 'rgba(0,0,0,0.65)';
                ctx.fillRect(0, 6, 512, 80);
                ctx.font = 'bold 44px sans-serif';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillStyle = 'white';
                ctx.fillText(username, 256, 48, 492);
                remotePlayer.nameTexture.needsUpdate = true;
            }

            const remoteEyeHeight = playerData.crouching ? crouchedPlayerEyeHeight : standingPlayerEyeHeight;
            avatarFactory.setEquipment(remotePlayer.avatar, playerData.equipment);
            const outfit = PixameSuperOutfits.valid(playerData.outfit) ? playerData.outfit : PixameSuperOutfits.defaults();
            if (!remotePlayer.outfit || remotePlayer.outfit.model !== outfit.model || remotePlayer.outfit.accessory !== outfit.accessory) {
                avatarFactory.setOutfit(remotePlayer.avatar, outfit);
                remotePlayer.outfit = {model: outfit.model, accessory: outfit.accessory};
                remotePlayer.tag.position.y = outfit.model === 'comet' ? (outfit.accessory === 'bunny' ? 3.25 : 3.05) :
                    outfit.model === 'frost' ? (outfit.accessory === 'bunny' ? 2.75 : 2.45) :
                    outfit.accessory === 'bunny' ? 2.52 : outfit.model === 'none' ? 2.08 : 2.34;
            }
            const skin = PixameSkins.valid(playerData.skin) ? playerData.skin : 'classic';
            if (remotePlayer.skin !== skin) {
                remotePlayer.skin = skin;
                loadPlayerSkin(skin, remotePlayer.id).then(texture => {
                    if (remotePlayer.skin === skin) avatarFactory.setSkin(remotePlayer.avatar, texture);
                }).catch(error => {
                    if (remotePlayer.skin !== skin) return;
                    console.error(`Could not load remote player skin ${skin}:`, error);
                    roomMessage.textContent = 'Could not load another player’s skin.';
                });
            }
            const position = new THREE.Vector3(playerData.x, playerData.y - remoteEyeHeight, playerData.z);
            const isMoving = typeof playerData.moving === 'boolean' ? playerData.moving : !!(remotePlayer.lastPosition &&
                Math.hypot(remotePlayer.lastPosition.x - position.x, remotePlayer.lastPosition.z - position.z) > 0.01);
            remotePlayer.avatar.root.position.copy(position);
            avatarFactory.setFacingYaw(remotePlayer.avatar, playerData.yaw || 0);
            remotePlayer.lastPosition = position;
            remotePlayer.animation = {
                moving: !!isMoving,
                forwardMove: Number.isFinite(playerData.forwardMove) ? playerData.forwardMove : (isMoving ? 1 : 0),
                strafeMove: Number.isFinite(playerData.strafeMove) ? playerData.strafeMove : 0,
                horizontalSpeed: Number.isFinite(playerData.horizontalSpeed) ? playerData.horizontalSpeed : null,
                sprinting: !!playerData.sprinting,
                mining: !!playerData.mining,
                hand: playerData.hand === 'left' ? 'left' : 'right',
                crouching: !!playerData.crouching,
                swimming: !!playerData.swimming,
                floating: !!playerData.floating,
                flying: !!playerData.flying,
                grounded: playerData.grounded !== false,
                verticalSpeed: Number.isFinite(playerData.verticalSpeed) ? playerData.verticalSpeed : 0,
                facingYaw: Number.isFinite(playerData.yaw) ? playerData.yaw : null,
                headHit: !!playerData.headHit,
                braking: !!playerData.braking
            };
        }

        function updateTribeLocations(renderCamera) {
            renderCamera.updateMatrixWorld();
            for (const player of Object.values(otherPlayers)) {
                if (!player.lastPosition || !tribeMemberIds.has(player.accountId)) {
                    player.location.hidden = true;
                    continue;
                }
                const target = player.lastPosition.clone().add(new THREE.Vector3(0, 2.2, 0));
                const distance = Math.round(camera.position.distanceTo(target));
                const cameraPoint = target.clone().applyMatrix4(renderCamera.matrixWorldInverse);
                const projected = target.project(renderCamera);
                let x = projected.x, y = projected.y;
                if (!Number.isFinite(x) || !Number.isFinite(y)) { x = 0; y = -1; }
                if (cameraPoint.z > 0) {
                    x = -x; y = -y;
                    const direction = Math.max(Math.abs(x), Math.abs(y));
                    if (direction < 0.001) y = -1;
                    else { x /= direction; y /= direction; }
                }
                const limit = Math.max(1, Math.abs(x) / 0.8, Math.abs(y) / 0.8);
                x /= limit; y /= limit;
                player.location.style.left = `${(x + 1) * 50}%`;
                player.location.style.top = `${(1 - y) * 50}%`;
                player.location.textContent = `${player.username} ${distance}m`;
                player.location.hidden = false;
            }
        }

        socket.on('state', (serverPlayers) => {
            for (let id in serverPlayers) {
                if (id === socket.id) continue;
                const pData = serverPlayers[id];
                if (!otherPlayers[id]) {
                    loadRemotePlayer(id);
                }
                if (otherPlayers[id]) updateRemotePlayer(otherPlayers[id], pData);
            }
        });

        const playerHealth = document.getElementById('player-health');
        const playerHealthFill = document.getElementById('player-health-fill');
        const playerHealthValue = document.getElementById('player-health-value');
        socket.on('combatHealth', data => {
            if (!data || !Number.isFinite(data.health)) return;
            const health = Math.min(20, Math.max(0, data.health));
            playerHealth.hidden = false;
            playerHealth.setAttribute('aria-valuenow', String(health));
            playerHealthFill.style.width = `${health / 20 * 100}%`;
            playerHealthValue.textContent = `${Number(health.toFixed(2))} / 20`;
            if (!data.dead) return;
            restorePlayerStance(false);
            camera.position.copy(spawnPosition);
            velocityY = 0;
            grounded = true;
            resetMobileInput();
            stopMining();
            schedulePlayerSave();
            roomMessage.textContent = `Defeated by ${data.attacker || 'another player'}. Your items were kept.`;
        });
        socket.on('disconnect', () => { playerHealth.hidden = true; });

        socket.on('blockEdit', edit => {
            applyWorldEdit(edit);
        });

        function applyMechanicalTurn(turn, serverNow) {
            const startedAt = performance.now() - Math.max(0, serverNow - turn.startAt);
            for (const part of turn.parts) {
                mechanicalStates.set(part.key, {angle: part.angle, multiplier: part.multiplier,
                    startedAt, duration: turn.duration});
            }
        }
        socket.on('mechanicalSnapshot', snapshot => {
            mechanicalStates.clear();
            for (const [key, angle] of snapshot.angles) mechanicalStates.set(key, {angle});
            for (const turn of snapshot.active) applyMechanicalTurn(turn, snapshot.serverNow);
        });
        socket.on('mechanicalTurn', data => applyMechanicalTurn(data.turn, data.serverNow));

        socket.on('worldEdits', edits => {
            const dirtyColumns = new Map();
            for (const edit of edits) {
                if (!applyWorldEdit(edit, false)) continue;
                const key = terrainColumnKey(edit.x, edit.z);
                const previous = dirtyColumns.get(key);
                dirtyColumns.set(key, [edit.x, edit.z, previous ? Math.min(previous[2], edit.y) : edit.y]);
            }
            for (const [x, z, y] of dirtyColumns.values()) rebuildTerrainAroundEdit(x, y, z);
            worldEditsReceived = true;
            needsPlayerCollisionRecovery = true;
        });

        function removeRemotePlayer(id) {
            if (otherPlayers[id]) {
                if (otherPlayers[id].avatar) scene.remove(otherPlayers[id].avatar.root);
                otherPlayers[id].nameTexture.dispose();
                otherPlayers[id].location.remove();
                otherPlayers[id].tag.material.dispose();
                delete otherPlayers[id];
            }
        }
        socket.on('playerDisconnected', removeRemotePlayer);
        // ==========================================

        function boxesOverlapStrict(a, b) {
            return a.min.x < b.max.x && a.max.x > b.min.x &&
                   a.min.y < b.max.y && a.max.y > b.min.y &&
                   a.min.z < b.max.z && a.max.z > b.min.z;
        }

        function isSupported(position) {
            const supportEyeY = worldGroundEyeY(position.x, position.z, position.y - playerEyeHeight);
            return Math.abs(position.y - supportEyeY) < 0.25;
        }

        const clock = new THREE.Clock();
        let playerSaveElapsed = 0;
        const speed = 4;
        const sprintStopDistance = 0.5;
        const sprintStopDuration = 3 * sprintStopDistance / (speed * 1.55);
        const sprintBrakeDuration = 0.36;
        let sprintBrake = null;
        let lastSprintDirection = null;
        let wasSprintingOnGround = false;

        function advanceSprintBrake(brake, dt) {
            const distanceAt = time => {
                const progress = Math.min(1, time / sprintStopDuration);
                return sprintStopDistance * (1 - (1 - progress) ** 3);
            };
            const previous = distanceAt(brake.elapsed);
            brake.elapsed = Math.min(sprintBrakeDuration, brake.elapsed + dt);
            return distanceAt(brake.elapsed) - previous;
        }

        const jumpSpeed = 8;
        const gravity = 20;
        let velocityY = 0;
        let grounded = true;
        let headHitTimer = 0;
        const move = { forward: false, back: false, left: false, right: false, sprint: false, crouch: false, jump: false, flyUp: false, flyDown: false };
        const mobileControls = document.getElementById('mobile-controls');
        const mobileModeToggle = document.getElementById('mobile-mode-toggle');
        const settingsButton = document.getElementById('settings-button');
        const settingsScreen = document.getElementById('settings-screen');
        const settingsMessage = document.getElementById('settings-message');
        const coordinatesDisplay = document.getElementById('player-coordinates');
        const coordinatesSelect = document.getElementById('show-coordinates');
        let lastCoordinatesText = '';
        const cameraSensitivityInput = document.getElementById('camera-sensitivity');
        const cameraSensitivityValue = document.getElementById('camera-sensitivity-value');
        const mobileControlSizeInput = document.getElementById('mobile-control-size');
        const mobileControlSizeValue = document.getElementById('mobile-control-size-value');
        const highRenderRadiusInput = document.getElementById('high-render-radius');
        const highRenderRadiusValue = document.getElementById('high-render-radius-value');
        const lowRenderRadiusInput = document.getElementById('low-render-radius');
        const lowRenderRadiusValue = document.getElementById('low-render-radius-value');
        const renderScaleSelect = document.getElementById('render-scale');
        const shadowsSelect = document.getElementById('shadows-enabled');
        const pixelatedShadowsSelect = document.getElementById('pixelated-shadows');
        const shadowPixelsInput = document.getElementById('shadow-pixels-per-block');
        const shadowPixelsValue = document.getElementById('shadow-pixels-per-block-value');
        const antialiasSelect = document.getElementById('antialias');
        const antialiasNote = document.getElementById('antialias-note');
        const lowPowerPresetButton = document.getElementById('low-power-preset');
        const cameraPerspectiveSelect = document.getElementById('camera-perspective');
        const thirdPersonFacingSelect = document.getElementById('third-person-facing');
        const thirdPersonDistanceInput = document.getElementById('third-person-distance');
        const thirdPersonDistanceValue = document.getElementById('third-person-distance-value');
        const shoulderSideRow = document.getElementById('shoulder-side-row');
        const shoulderSideSelect = document.getElementById('shoulder-side');
        const dominantHandSelect = document.getElementById('dominant-hand');
        const sunRaytraceSelect = document.getElementById('sun-raytrace');
        const godraysSelect = document.getElementById('godrays');
        const lightingSelect = document.getElementById('lighting-quality');
        const keybindingsList = document.getElementById('keybindings-list');
        const mobileJoystick = document.getElementById('mobile-joystick');
        const mobileKnob = document.getElementById('mobile-joystick-knob');
        const mobileShoulderToggle = document.getElementById('mobile-shoulder-toggle');
        let joystickPointer = null;
        const joystick = {x: 0, y: 0, centerX: 0, centerY: 0, radius: 1};
        let lookPointer = null;
        let pendingKeybinding = null;

        function keyLabel(code) {
            const labels = {
                ArrowUp: 'UP ARROW', ArrowDown: 'DOWN ARROW',
                ArrowLeft: 'LEFT ARROW', ArrowRight: 'RIGHT ARROW',
                Space: 'SPACE', ShiftLeft: 'LEFT SHIFT', ShiftRight: 'RIGHT SHIFT',
                ControlLeft: 'LEFT CTRL', ControlRight: 'RIGHT CTRL',
                AltLeft: 'LEFT ALT', AltRight: 'RIGHT ALT'
            };
            if (labels[code]) return labels[code];
            if (/^Key[A-Z]$/.test(code)) return code.slice(3);
            if (/^Digit[0-9]$/.test(code)) return code.slice(5);
            return code;
        }

        function renderKeybindings() {
            keybindingsList.replaceChildren();
            for (const [action, label] of keybindingActions) {
                const row = document.createElement('div');
                row.className = 'keybinding-row';
                const actionLabel = document.createElement('span');
                actionLabel.textContent = label;
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.keybinding = action;
                button.setAttribute('aria-pressed', String(pendingKeybinding === action));
                button.textContent = pendingKeybinding === action
                    ? 'PRESS KEY…'
                    : gameSettings.keybindings[action].map(keyLabel).join(' / ');
                row.append(actionLabel, button);
                keybindingsList.append(row);
            }
        }

        function updateShoulderToggleButton() {
            const shoulder = gameSettings.shoulderSide.toUpperCase();
            mobileShoulderToggle.textContent = `SHOULDER: ${shoulder}`;
            mobileShoulderToggle.hidden = !mobileMode || perspectiveModes[perspectiveModeIndex] !== 'thirdBack';
        }

        function setShoulderSide(side) {
            gameSettings.shoulderSide = side === 'left' ? 'left' : 'right';
            shoulderSideSelect.value = gameSettings.shoulderSide;
            updateShoulderToggleButton();
            saveGameSettings();
        }

        function resetMobileInput() {
            joystickPointer = null;
            joystick.x = joystick.y = 0;
            mobileJoystick.hidden = true;
            lookPointer = null;
            move.forward = move.back = move.left = move.right = false;
            move.sprint = move.crouch = move.jump = move.flyUp = move.flyDown = false;
            sprintBrake = null;
            lastSprintDirection = null;
            wasSprintingOnGround = false;
            mobileKnob.style.transform = '';
            miningActive = false;
            miningElapsed = 0;
            miningTargetKey = null;
            updateMiningCracks(null, 0);
        }

        function updateMobileMode() {
            resetMobileInput();
            mobileControls.hidden = !mobileMode;
            document.body.classList.toggle('mobile-mode', mobileMode);
            mobileModeToggle.setAttribute('aria-pressed', String(mobileMode));
            mobileModeToggle.textContent = `MOBILE: ${mobileMode ? 'ON' : 'OFF'}`;
            updateShoulderToggleButton();
            if (mobileMode && document.pointerLockElement === renderer.domElement) document.exitPointerLock();
        }
        function saveGameSettings() {
            try {
                localStorage.setItem(settingsStorageKey, JSON.stringify(gameSettings));
                settingsMessage.textContent = '';
                return true;
            } catch (error) {
                console.error('Failed to save game settings:', error);
                settingsMessage.textContent = 'Could not save settings.';
                return false;
            }
        }
        function setSettingsOpen(open) {
            if (open) {
                resetMobileInput();
                look.dragging = false;
                if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
                settingsScreen.hidden = false;
                settingsMessage.textContent = settingsLoadError;
            } else {
                pendingKeybinding = null;
                renderKeybindings();
                settingsScreen.hidden = true;
            }
            settingsButton.setAttribute('aria-expanded', String(open));
        }
        function renderTerrainRadiusPreview() {
            const high = Number(highRenderRadiusInput.value);
            const low = Number(lowRenderRadiusInput.value);
            highRenderRadiusInput.max = String(Math.min(maxHighRenderRadius, low - 1));
            lowRenderRadiusInput.min = String(Math.max(minLowRenderRadius, high + 1));
            highRenderRadiusValue.textContent = `${high} CHUNKS`;
            lowRenderRadiusValue.textContent = `${low} CHUNKS`;
        }
        function renderSettings() {
            coordinatesSelect.value = gameSettings.showCoordinates ? 'on' : 'off';
            coordinatesDisplay.hidden = !gameSettings.showCoordinates;
            cameraSensitivityInput.value = String(Math.round(gameSettings.cameraSensitivity * 100));
            cameraSensitivityValue.textContent = `${cameraSensitivityInput.value}%`;
            mobileControlSizeInput.value = String(Math.round(gameSettings.mobileControlScale * 100));
            mobileControlSizeValue.textContent = `${mobileControlSizeInput.value}%`;
            highRenderRadiusInput.max = String(maxHighRenderRadius);
            lowRenderRadiusInput.min = String(minLowRenderRadius);
            highRenderRadiusInput.value = String(gameSettings.highRenderRadius);
            lowRenderRadiusInput.value = String(gameSettings.lowRenderRadius);
            renderScaleSelect.value = String(gameSettings.renderScale);
            shadowsSelect.value = gameSettings.shadowsEnabled ? 'on' : 'off';
            pixelatedShadowsSelect.value = gameSettings.pixelatedShadows ? 'on' : 'off';
            shadowPixelsInput.value = String(gameSettings.shadowPixelsPerBlock);
            shadowPixelsValue.textContent = shadowPixelsInput.value;
            antialiasSelect.value = gameSettings.antialias ? 'on' : 'off';
            antialiasNote.textContent = gameSettings.antialias !== activeAntialias
                ? 'Reload the game to apply antialiasing.'
                : 'Changes require a reload. Lighting effects need WebGL 2 for antialiasing.';
            renderTerrainRadiusPreview();
            cameraPerspectiveSelect.value = perspectiveModes[perspectiveModeIndex];
            thirdPersonFacingSelect.value = gameSettings.thirdPersonFacing;
            thirdPersonDistanceInput.value = String(gameSettings.thirdPersonDistance);
            thirdPersonDistanceValue.textContent = `${gameSettings.thirdPersonDistance} BLOCKS`;
            shoulderSideSelect.value = gameSettings.shoulderSide;
            dominantHandSelect.value = gameSettings.dominantHand;
            sunRaytraceSelect.value = gameSettings.sunRaytrace ? 'on' : 'off';
            godraysSelect.value = gameSettings.godrays ? 'on' : 'off';
            lightingSelect.value = gameSettings.lightingQuality;
            shoulderSideRow.hidden = perspectiveModes[perspectiveModeIndex] !== 'thirdBack';
            updateShoulderToggleButton();
            renderKeybindings();
        }
        const sunRaytraceLoadError = applySunRaytraceSettings();
        if (sunRaytraceLoadError) {
            settingsLoadError = sunRaytraceLoadError;
            saveGameSettings();
        }
        const godraysLoadError = applyGodraysSettings();
        if (godraysLoadError) {
            settingsLoadError = godraysLoadError;
            saveGameSettings();
        }
        const lightingLoadError = applyLightingSettings();
        if (lightingLoadError) {
            settingsLoadError = lightingLoadError;
            saveGameSettings();
        }
        renderer.domElement.addEventListener('webglcontextlost', event => {
            event.preventDefault();
            if (!gameSettings.sunRaytrace && !gameSettings.godrays && gameSettings.lightingQuality === 'off') return;
            gameSettings.sunRaytrace = false;
            gameSettings.godrays = false;
            gameSettings.lightingQuality = 'off';
            applyGodraysSettings();
            applyLightingSettings();
            settingsLoadError = 'Graphics context lost; experimental lighting was disabled.';
            settingsMessage.textContent = settingsLoadError;
            renderSettings();
            saveGameSettings();
            settingsMessage.textContent = settingsLoadError;
        });
        renderer.domElement.addEventListener('webglcontextrestored', () => {
            applySunRaytraceSettings();
        });
        renderSettings();
        settingsButton.addEventListener('click', () => setSettingsOpen(settingsScreen.hidden));
        document.getElementById('settings-close').addEventListener('click', () => setSettingsOpen(false));
        const settingsTabs = settingsScreen.querySelectorAll('[data-settings-tab]');
        const settingsPages = settingsScreen.querySelectorAll('[data-settings-page]');
        for (const tab of settingsTabs) {
            tab.addEventListener('click', () => {
                if (pendingKeybinding) {
                    pendingKeybinding = null;
                    settingsMessage.textContent = '';
                    renderKeybindings();
                }
                for (const button of settingsTabs) {
                    button.setAttribute('aria-pressed', String(button === tab));
                }
                for (const page of settingsPages) {
                    page.hidden = page.dataset.settingsPage !== tab.dataset.settingsTab;
                }
                if (tab.dataset.settingsTab === 'room' && !roomSettings.hidden) {
                    if (roomSettings.open) roomManagement(null);
                    else roomSettings.open = true;
                }
                if (tab.dataset.settingsTab === 'mods') refreshSettingsMods();
            });
        }
        const browseModsButton = document.getElementById('settings-browse-mods');
        const modCatalog = document.getElementById('settings-mod-catalog');
        browseModsButton.addEventListener('click', () => {
            modCatalog.hidden = !modCatalog.hidden;
            browseModsButton.setAttribute('aria-expanded', String(!modCatalog.hidden));
        });
        let settingsModsRequest = 0;
        async function refreshSettingsMods() {
            const request = ++settingsModsRequest;
            const loaded = document.getElementById('settings-loaded-mods');
            const available = document.getElementById('settings-available-mods');
            const status = document.getElementById('settings-mods-message');
            loaded.replaceChildren();
            available.replaceChildren();
            status.textContent = 'Loading mod information...';
            try {
                const response = await fetch('/api/mods');
                if (!response.ok) throw new Error(`Mod information returned HTTP ${response.status}`);
                const result = await response.json();
                if (request !== settingsModsRequest) return;
                if (!Array.isArray(result.loaded) || !result.loaded.every(mod =>
                    mod && typeof mod.id === 'string' && typeof mod.name === 'string' &&
                    typeof mod.version === 'string' && mod.source === 'official')) {
                    throw new Error('Invalid mod information from the server.');
                }
                for (const mod of result.loaded) {
                    for (const list of [loaded, available]) {
                        const item = document.createElement('div');
                        item.className = 'settings-mod-item';
                        item.textContent = `${mod.name} ${mod.version} · OFFICIAL · ACTIVE IN ALL ROOMS`;
                        list.appendChild(item);
                    }
                }
                status.textContent = result.loaded.length ? 'Room-specific mod selection is not available yet.' : 'No mods are loaded.';
            } catch (error) {
                if (request !== settingsModsRequest) return;
                console.error('Could not load mod information:', error);
                status.textContent = 'Could not load mod information. Reopen this tab to retry.';
            }
        }
        coordinatesSelect.addEventListener('change', () => {
            gameSettings.showCoordinates = coordinatesSelect.value === 'on';
            coordinatesDisplay.hidden = !gameSettings.showCoordinates;
            saveGameSettings();
        });
        cameraSensitivityInput.addEventListener('input', () => {
            gameSettings.cameraSensitivity = Number(cameraSensitivityInput.value) / 100;
            cameraSensitivityValue.textContent = `${cameraSensitivityInput.value}%`;
            saveGameSettings();
        });
        mobileControlSizeInput.addEventListener('input', () => {
            gameSettings.mobileControlScale = Number(mobileControlSizeInput.value) / 100;
            mobileControlSizeValue.textContent = `${mobileControlSizeInput.value}%`;
            updateMobileControlScale();
            saveGameSettings();
        });
        for (const input of [highRenderRadiusInput, lowRenderRadiusInput]) {
            input.addEventListener('input', renderTerrainRadiusPreview);
            input.addEventListener('change', () => {
                gameSettings.highRenderRadius = Number(highRenderRadiusInput.value);
                gameSettings.lowRenderRadius = Number(lowRenderRadiusInput.value);
                applyTerrainRenderSettings();
                saveGameSettings();
            });
        }
        renderScaleSelect.addEventListener('change', () => {
            gameSettings.renderScale = Number(renderScaleSelect.value);
            resize();
            saveGameSettings();
        });
        shadowsSelect.addEventListener('change', () => {
            gameSettings.shadowsEnabled = shadowsSelect.value === 'on';
            applyShadowOptions();
            saveGameSettings();
        });
        pixelatedShadowsSelect.addEventListener('change', () => {
            gameSettings.pixelatedShadows = pixelatedShadowsSelect.value === 'on';
            applyShadowOptions();
            saveGameSettings();
        });
        shadowPixelsInput.addEventListener('input', () => {
            gameSettings.shadowPixelsPerBlock = Number(shadowPixelsInput.value);
            shadowPixelsValue.textContent = shadowPixelsInput.value;
            pixelShadows.uniforms.pixameShadowPixelsPerBlock.value = gameSettings.shadowPixelsPerBlock;
            saveGameSettings();
        });
        antialiasSelect.addEventListener('change', () => {
            gameSettings.antialias = antialiasSelect.value === 'on';
            renderSettings();
            saveGameSettings();
        });
        lowPowerPresetButton.addEventListener('click', () => {
            gameSettings.highRenderRadius = 4;
            gameSettings.lowRenderRadius = 32;
            gameSettings.renderScale = 0.75;
            gameSettings.sunRaytrace = false;
            gameSettings.godrays = false;
            gameSettings.lightingQuality = 'off';
            applySunRaytraceSettings();
            applyGodraysSettings();
            applyLightingSettings();
            applyTerrainRenderSettings();
            renderSettings();
            if (saveGameSettings()) settingsMessage.textContent = 'Low-power settings applied.';
        });
        cameraPerspectiveSelect.addEventListener('change', () => {
            perspectiveModeIndex = perspectiveModes.indexOf(cameraPerspectiveSelect.value);
            gameSettings.cameraView = cameraPerspectiveSelect.value;
            renderSettings();
            saveGameSettings();
        });
        thirdPersonFacingSelect.addEventListener('change', () => {
            gameSettings.thirdPersonFacing = thirdPersonFacingSelect.value === 'movement' ? 'movement' : 'camera';
            saveGameSettings();
        });
        thirdPersonDistanceInput.addEventListener('input', () => {
            gameSettings.thirdPersonDistance = Number(thirdPersonDistanceInput.value);
            thirdPersonDistanceValue.textContent = `${gameSettings.thirdPersonDistance} BLOCKS`;
            saveGameSettings();
        });
        shoulderSideSelect.addEventListener('change', () => setShoulderSide(shoulderSideSelect.value));
        dominantHandSelect.addEventListener('change', () => {
            gameSettings.dominantHand = dominantHandSelect.value === 'left' ? 'left' : 'right';
            if (heldItemArm) heldItemArm.visible = false;
            heldItemArm = heldItemArms[gameSettings.dominantHand] || null;
            saveGameSettings();
        });
        sunRaytraceSelect.addEventListener('change', () => {
            gameSettings.sunRaytrace = sunRaytraceSelect.value === 'on';
            const error = applySunRaytraceSettings();
            renderSettings();
            saveGameSettings();
            if (error) settingsMessage.textContent = error;
        });
        godraysSelect.addEventListener('change', () => {
            gameSettings.godrays = godraysSelect.value === 'on';
            const error = applyGodraysSettings();
            renderSettings();
            saveGameSettings();
            if (error) settingsMessage.textContent = error;
        });
        lightingSelect.addEventListener('change', () => {
            gameSettings.lightingQuality = lightingSelect.value;
            const error = applyLightingSettings();
            renderSettings();
            saveGameSettings();
            if (error) settingsMessage.textContent = error;
        });
        keybindingsList.addEventListener('click', event => {
            const button = event.target.closest('button[data-keybinding]');
            if (!button) return;
            pendingKeybinding = button.dataset.keybinding;
            const actionLabel = keybindingActions.find(([action]) => action === pendingKeybinding)?.[1];
            settingsMessage.textContent = `Press a key for ${actionLabel}. Escape cancels.`;
            renderKeybindings();
        });
        window.addEventListener('keydown', event => {
            if (!pendingKeybinding) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (event.code === 'Escape') {
                pendingKeybinding = null;
                settingsMessage.textContent = '';
                renderKeybindings();
                return;
            }
            if (/^(Shift|Control|Alt|Meta)(Left|Right)$/.test(event.code)) {
                settingsMessage.textContent = 'Choose a non-modifier key.';
                return;
            }
            const conflict = keybindingActions.find(([action]) =>
                action !== pendingKeybinding && gameSettings.keybindings[action].includes(event.code)
            );
            if (conflict) {
                settingsMessage.textContent = `${keyLabel(event.code)} is already assigned to ${conflict[1]}.`;
                return;
            }
            gameSettings.keybindings[pendingKeybinding] = [event.code];
            pendingKeybinding = null;
            renderKeybindings();
            saveGameSettings();
        }, true);
        mobileModeToggle.addEventListener('click', () => {
            mobileMode = !mobileMode;
            gameSettings.mobileMode = mobileMode;
            updateMobileMode();
            saveGameSettings();
        });
        mobileShoulderToggle.addEventListener('click', () => {
            if (!canUseMobileControls()) return;
            setShoulderSide(gameSettings.shoulderSide === 'right' ? 'left' : 'right');
        });
        document.getElementById('settings-reset').addEventListener('click', () => {
            const skin = gameSettings.skin;
            Object.assign(gameSettings, createDefaultSettings());
            gameSettings.skin = skin;
            if (heldItemArm) heldItemArm.visible = false;
            heldItemArm = heldItemArms[gameSettings.dominantHand] || null;
            mobileMode = gameSettings.mobileMode === null
                ? window.matchMedia('(pointer: coarse)').matches
                : gameSettings.mobileMode;
            perspectiveModeIndex = 0;
            pendingKeybinding = null;
            renderSettings();
            updateMobileControlScale();
            updateMobileMode();
            applyTerrainRenderSettings();
            applySunRaytraceSettings();
            applyGodraysSettings();
            applyLightingSettings();
            applyShadowOptions();
            saveGameSettings();
        });
        updateMobileMode();

        function canUseMobileControls() {
            return mobileMode && accountReady && authScreen.hidden && !roomSwitching &&
                !social.isOpen() &&
                !playerInventoryOpen && !workbenchOpen && !furnaceOpen && blockPalette.hidden &&
                settingsScreen.hidden && document.getElementById('admin-screen').hidden;
        }

        function suppressGameplayZoom(event) {
            if (canUseMobileControls() && (event.target === renderer.domElement ||
                mobileControls.contains(event.target) || document.getElementById('hotbar-container').contains(event.target))) {
                event.preventDefault();
            }
        }
        document.addEventListener('gesturestart', suppressGameplayZoom, {passive: false});
        document.addEventListener('gesturechange', suppressGameplayZoom, {passive: false});

        function updateMobileJoystick(event) {
            const dx = event.clientX - joystick.centerX;
            const dy = event.clientY - joystick.centerY;
            const radius = joystick.radius;
            const distance = Math.hypot(dx, dy);
            const scale = distance > radius ? radius / distance : 1;
            mobileKnob.style.transform = `translate(${dx * scale}px, ${dy * scale}px)`;
            joystick.x = dx * scale / radius;
            joystick.y = dy * scale / radius;
            if (distance < radius * 0.05) joystick.x = joystick.y = 0;
            move.sprint = Math.hypot(joystick.x, joystick.y) >= 0.8;
        }
        function startMobileJoystick(event) {
            joystickPointer = event.pointerId;
            joystick.centerX = event.clientX;
            joystick.centerY = event.clientY;
            mobileJoystick.style.left = `${event.clientX}px`;
            mobileJoystick.style.top = `${event.clientY}px`;
            mobileJoystick.hidden = false;
            joystick.radius = mobileJoystick.getBoundingClientRect().width * 0.32;
            updateMobileJoystick(event);
        }
        function releaseJoystick(event) {
            if (event.pointerId !== joystickPointer) return;
            joystickPointer = null;
            joystick.x = joystick.y = 0;
            mobileJoystick.hidden = true;
            mobileKnob.style.transform = '';
            move.sprint = false;
            sprintBrake = null;
            wasSprintingOnGround = false;
        }

        function jump() {
            move.jump = true;
            if (flying) {
                move.flyUp = true;
                return;
            }
            const feetY = camera.position.y - playerEyeHeight;
            if (waterSurfaceAt(camera.position.x, feetY, camera.position.z) !== null) {
                velocityY = Math.max(velocityY, speed * 0.6);
                grounded = false;
            } else if (grounded) {
                velocityY = jumpSpeed;
                grounded = false;
            }
        }

        function startMining() {
            startHeldItemSwing();
            aimedBlock = findAimedBlock();
            let target = null;
            let nearest = aimedBlock ? blockRaycaster.ray.origin.distanceTo(aimedBlock.aimPoint) : Infinity;
            for (const [id, player] of Object.entries(otherPlayers)) {
                player.avatar.root.updateWorldMatrix(true, true);
                const hit = blockRaycaster.intersectObject(player.avatar.pose, true)[0];
                if (hit && hit.distance < nearest && hit.point.distanceTo(camera.position) <= blockReach) {
                    nearest = hit.distance;
                    target = id;
                }
            }
            if (target) {
                stopMining();
                if (!socket.connected) {
                    roomMessage.textContent = 'Cannot attack while disconnected.';
                    return;
                }
                saveAccountProfile().then(() => {
                    socket.timeout(4000).emit('attackPlayer', target, (error, result) => {
                        if (error || !result) {
                            roomMessage.textContent = 'Attack failed. Check your connection.';
                        } else if (result.error && result.error !== 'Attack is cooling down.' &&
                            result.error !== 'Target is protected after respawning.') {
                            roomMessage.textContent = result.error;
                        }
                    });
                }).catch(error => {
                    console.error('Could not save player data before attacking:', error);
                    roomMessage.textContent = 'Could not save your equipment before attacking.';
                });
                return;
            }
            miningActive = !!aimedBlock && aimedBlock.type !== 'bedrock';
            miningTargetKey = aimedBlock ? blockKey(aimedBlock.x, aimedBlock.y, aimedBlock.z) : null;
            miningElapsed = 0;
            updateMiningCracks(null, 0);
        }
        function stopMining() {
            miningActive = false;
            miningElapsed = 0;
            miningTargetKey = null;
            updateMiningCracks(null, 0);
        }
        function bindMobileHold(id, start, stop) {
            const button = document.getElementById(id);
            button.addEventListener('pointerdown', event => {
                if (!canUseMobileControls()) return;
                event.preventDefault();
                button.setPointerCapture(event.pointerId);
                start();
            });
            button.addEventListener('pointerup', stop);
            button.addEventListener('pointercancel', stop);
        }
        bindMobileHold('mobile-jump', jump, () => { move.jump = move.flyUp = false; });
        bindMobileHold('mobile-down', () => { move.crouch = true; if (flying) move.flyDown = true; },
            () => { move.crouch = move.flyDown = false; });
        bindMobileHold('mobile-mine', startMining, stopMining);
        document.getElementById('mobile-place').addEventListener('click', () => {
            if (canUseMobileControls() && !interactVillageEntity()) performBlockAction(2);
        });
        function toggleAdminFlight() {
            if (!creativeActive || !accountReady || !authScreen.hidden || roomSwitching) return;
            flying = !flying;
            velocityY = 0;
            grounded = false;
            move.flyUp = false;
            move.flyDown = false;
            document.getElementById('admin-flight').textContent = `FLIGHT [F]: ${flying ? 'ON' : 'OFF'}`;
        }
        document.getElementById('admin-flight').addEventListener('click', toggleAdminFlight);
        const look = { dragging: false, lastX: 0, lastY: 0, yaw: 0, pitch: 0 };
        let thirdPersonYaw = look.yaw;
        let previousPerspectiveMode = perspectiveModes[perspectiveModeIndex];
        let avatarFacingYaw = look.yaw;
        let wasMovementFacing = false;
        const shoulderOffset = 0.85;
        const shoulderHeightOffset = 0.35;
        let localAimDirection = null;
        const heldItemSwingDuration = 0.32;
        const heldItemPlaceDuration = 0.24;
        let heldItemSwingElapsed = heldItemSwingDuration;
        let heldItemAction = 'mine';
        let heldItemWalkPhase = 0;
        let heldItemWalkAmount = 0;

        function startHeldItemSwing(action = 'mine') {
            const duration = heldItemAction === 'place' ? heldItemPlaceDuration : heldItemSwingDuration;
            if (action === 'place' || heldItemSwingElapsed >= duration) {
                heldItemAction = action;
                heldItemSwingElapsed = 0;
            }
        }

        function updateHeldItemAnimation(dt, horizontalDistance, canAnimate, hand = 'right') {
            const side = hand === 'left' ? -1 : 1;
            const walking = canAnimate && grounded && horizontalDistance > 0.00001;
            if (walking) {
                heldItemWalkPhase += dt * (crouching ? 5 : move.sprint ? 12.5 : 8.5);
            }
            heldItemWalkAmount += ((walking ? 1 : 0) - heldItemWalkAmount) * (1 - Math.exp(-12 * dt));
            let duration = heldItemAction === 'place' ? heldItemPlaceDuration : heldItemSwingDuration;
            if (!canAnimate) heldItemSwingElapsed = duration;
            else if (miningActive && heldItemSwingElapsed >= duration) {
                startHeldItemSwing();
                duration = heldItemSwingDuration;
            }
            const action = heldItemSwingElapsed < duration
                ? Math.sin(Math.PI * heldItemSwingElapsed / duration)
                : 0;
            const swing = heldItemAction === 'mine' ? action : 0;
            const place = heldItemAction === 'place' ? action : 0;
            heldItemSwingElapsed = Math.min(duration, heldItemSwingElapsed + dt);
            const bob = Math.sin(heldItemWalkPhase) * heldItemWalkAmount * 0.7;
            const fovScale = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
            const itemDepth = 0.82 + swing * 0.12 + place * 0.06;
            const itemHalfWidth = itemDepth * fovScale * camera.aspect;
            const baseX = Math.max(0, Math.min(0.36, itemHalfWidth - 0.155));
            heldItemModel.position.set(
                side * (baseX + bob * 0.012 - swing * 0.075 - place * 0.025),
                -0.3 + Math.abs(bob) * 0.012 - swing * 0.045 - place * 0.025,
                -itemDepth
            );
            heldItemModel.rotation.set(
                -0.2 - swing * 0.55 + place * 0.18,
                side * (-0.7 + bob * 0.035 + swing * 0.16 + place * 0.06),
                side * (1.35 + bob * 0.04 - swing * 0.35 + place * 0.12)
            );
            if (heldItemArm) {
                heldItemArm.rotation.set(
                    0.12 - swing * 0.15 + place * 0.08,
                    side * (-0.08 + bob * 0.02 + swing * 0.12),
                    side * (-1.85 - Math.PI / 6 - swing * 0.25 + place * 0.08)
                );
                firstPersonHandOffset.set(0, -10 / 16, 0)
                    .applyEuler(heldItemArm.rotation)
                    .multiplyScalar(firstPersonArmScale);
                heldItemArm.position.set(
                    heldItemModel.position.x + side * 0.02 - firstPersonHandOffset.x,
                    heldItemModel.position.y + 0.02 - firstPersonHandOffset.y,
                    heldItemModel.position.z - 0.02 - firstPersonHandOffset.z
                );
            }
        }

        function updateCameraRotation() {
            look.pitch = Math.max(-Math.PI / 2 + 0.1, Math.min(Math.PI / 2 - 0.1, look.pitch));
            camera.rotation.set(look.pitch, look.yaw, 0, 'YXZ');
        }

        function updateLocalAvatarAim(target) {
            const perspectiveMode = perspectiveModes[perspectiveModeIndex];
            if (perspectiveMode === 'thirdFront') {
                const cosPitch = Math.cos(look.pitch);
                localAimDirection = {
                    x: -Math.sin(thirdPersonYaw) * cosPitch,
                    y: Math.sin(look.pitch),
                    z: -Math.cos(thirdPersonYaw) * cosPitch
                };
                return;
            }
            if (perspectiveMode !== 'thirdBack') {
                localAimDirection = null;
                return;
            }
            const cosPitch = Math.cos(look.pitch);
            const dx = target && target.aimPoint
                ? target.aimPoint.x - camera.position.x
                : -Math.sin(look.yaw) * cosPitch;
            const dy = target && target.aimPoint
                ? target.aimPoint.y - camera.position.y
                : Math.sin(look.pitch);
            const dz = target && target.aimPoint
                ? target.aimPoint.z - camera.position.z
                : -Math.cos(look.yaw) * cosPitch;
            const length = Math.hypot(dx, dy, dz);
            localAimDirection = length > 0.0001
                ? {x: dx / length, y: dy / length, z: dz / length}
                : null;
        }

        const viewDirection = new THREE.Vector3();
        const viewRight = new THREE.Vector3();
        const viewTarget = new THREE.Vector3();
        const viewRayDirection = new THREE.Vector3();
        const viewCollisionOrigin = new THREE.Vector3();
        const viewCollisionDirection = new THREE.Vector3();
        const viewDesiredPosition = new THREE.Vector3();
        const viewRaycaster = new THREE.Raycaster();
        const thirdPersonAimHeight = 1.5;
        const thirdPersonFaceHeight = 1.75;
        function updateThirdPersonFollow(dt) {
            const perspectiveMode = perspectiveModes[perspectiveModeIndex];
            if (perspectiveMode === 'first' || previousPerspectiveMode === 'first') {
                thirdPersonYaw = look.yaw;
            } else {
                const difference = Math.atan2(
                    Math.sin(look.yaw - thirdPersonYaw),
                    Math.cos(look.yaw - thirdPersonYaw)
                );
                thirdPersonYaw += difference * (1 - Math.exp(-8 * dt));
            }
            previousPerspectiveMode = perspectiveMode;
        }

        function usesMovementFacing() {
            return perspectiveModes[perspectiveModeIndex] !== 'first' && gameSettings.thirdPersonFacing === 'movement';
        }

        function updateAvatarFacing(dt, moveDirection) {
            const perspectiveMode = perspectiveModes[perspectiveModeIndex];
            const movementFacing = usesMovementFacing();
            if (!movementFacing || !wasMovementFacing) {
                avatarFacingYaw = perspectiveMode === 'thirdFront' ? thirdPersonYaw : look.yaw;
            }
            if (movementFacing && moveDirection.lengthSq() > 0) {
                const targetYaw = Math.atan2(-moveDirection.x, -moveDirection.z);
                const difference = Math.atan2(Math.sin(targetYaw - avatarFacingYaw), Math.cos(targetYaw - avatarFacingYaw));
                avatarFacingYaw += difference * (1 - Math.exp(-12 * dt));
            }
            wasMovementFacing = movementFacing;
            return avatarFacingYaw;
        }

        function cameraMotionBlurForYawDelta(yawDelta, dt) {
            const turnRate = Math.abs(yawDelta) / Math.max(dt, 0.001);
            return Math.max(0, Math.min(1.6, (turnRate - 1.5) * 0.16));
        }

        function updatePerspectiveCamera() {
            const perspectiveMode = perspectiveModes[perspectiveModeIndex];
            const isOverShoulder = perspectiveMode === 'thirdBack';
            const authScreen = document.getElementById('auth-screen');
            const showFirstPersonViewModel = perspectiveMode === 'first' &&
                !playerInventoryOpen && !workbenchOpen && !furnaceOpen && blockPalette.hidden && authScreen.hidden;
            heldItemModel.visible = showFirstPersonViewModel && heldItemModel.children.length > 0;
            if (heldItemArm) heldItemArm.visible = showFirstPersonViewModel;
            if (playerAvatar) {
                playerAvatar.root.position.set(camera.position.x, camera.position.y - playerEyeHeight, camera.position.z);
                avatarFactory.setFacingYaw(
                    playerAvatar,
                    usesMovementFacing() ? avatarFacingYaw : perspectiveMode === 'thirdFront' ? thirdPersonYaw : look.yaw
                );
            }
            if (perspectiveMode === 'first') {
                if (playerAvatar) avatarFactory.setShadowOnly(playerAvatar, true);
                return camera;
            }

            const directionMultiplier = perspectiveMode === 'thirdBack' ? -1 : 1;
            const cosPitch = Math.cos(look.pitch);
            viewDirection.set(
                -Math.sin(thirdPersonYaw) * cosPitch,
                Math.sin(look.pitch),
                -Math.cos(thirdPersonYaw) * cosPitch
            ).normalize();
            viewRight.crossVectors(viewDirection, camera.up).normalize().multiplyScalar(-directionMultiplier);
            viewTarget.set(
                camera.position.x,
                camera.position.y - playerEyeHeight +
                    (isOverShoulder ? thirdPersonAimHeight : thirdPersonFaceHeight),
                camera.position.z
            );
            viewCollisionOrigin.copy(viewTarget);
            if (isOverShoulder) {
                viewTarget.addScaledVector(viewRight, shoulderOffset * (gameSettings.shoulderSide === 'left' ? -1 : 1));
            }
            const viewDistance = gameSettings.thirdPersonDistance;
            viewRayDirection.copy(viewDirection).multiplyScalar(directionMultiplier);
            viewDesiredPosition.copy(viewTarget).addScaledVector(viewRayDirection, viewDistance);
            if (isOverShoulder) viewDesiredPosition.y += shoulderHeightOffset;
            viewCollisionDirection.subVectors(viewDesiredPosition, viewCollisionOrigin);
            const collisionDistance = viewCollisionDirection.length();
            viewCollisionDirection.normalize();
            viewRaycaster.set(viewCollisionOrigin, viewCollisionDirection);
            viewRaycaster.far = collisionDistance;

            const playerChunkX = Math.floor(viewCollisionOrigin.x / chunkSize);
            const playerChunkZ = Math.floor(viewCollisionOrigin.z / chunkSize);
            const terrainCandidates = [];
            for (let chunkX = playerChunkX - 1; chunkX <= playerChunkX + 1; chunkX++) {
                for (let chunkZ = playerChunkZ - 1; chunkZ <= playerChunkZ + 1; chunkZ++) {
                    const chunk = terrainChunks.get(`${chunkX},${chunkZ}`);
                    if (chunk) terrainCandidates.push(chunk.group);
                }
            }
            const obstruction = terrainCandidates.length > 0
                ? viewRaycaster.intersectObjects(terrainCandidates, true)[0]
                : null;
            let safeDistance = collisionDistance;
            if (obstruction) {
                safeDistance = Math.max(0, obstruction.distance - 0.2);
            }
            if (playerAvatar) avatarFactory.setShadowOnly(playerAvatar, safeDistance < 0.8);
            viewCamera.position.copy(viewCollisionOrigin).addScaledVector(viewCollisionDirection, safeDistance);
            viewCamera.lookAt(viewTarget);
            viewCamera.updateMatrixWorld(true);
            return viewCamera;
        }

        let previousBlurYaw = null;
        let cameraBlurAmount = 0;
        function updateCameraMotionBlur(dt) {
            const perspectiveMode = perspectiveModes[perspectiveModeIndex];
            const yaw = perspectiveMode === 'first' ? look.yaw : thirdPersonYaw;
            if (previousBlurYaw === null) previousBlurYaw = yaw;
            const yawDelta = Math.atan2(
                Math.sin(yaw - previousBlurYaw),
                Math.cos(yaw - previousBlurYaw)
            );
            previousBlurYaw = yaw;
            const targetBlur = cameraMotionBlurForYawDelta(yawDelta, dt);
            const response = 1 - Math.exp(-(targetBlur > cameraBlurAmount ? 26 : 12) * dt);
            cameraBlurAmount += (targetBlur - cameraBlurAmount) * response;
            renderer.domElement.style.filter = cameraBlurAmount > 0.01
                ? `blur(${cameraBlurAmount.toFixed(2)}px)`
                : '';
        }

        function getAimCamera() {
            const aimCamera = perspectiveModes[perspectiveModeIndex] === 'first'
                ? camera
                : updatePerspectiveCamera();
            aimCamera.updateMatrixWorld(true);
            return aimCamera;
        }

        window.addEventListener('keydown', e => {
            if (roomSwitching) return;
            if (e.key === 'Escape' && !e.isComposing && social.isOpen()) {
                social.closeChat();
                if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
                e.preventDefault();
                return;
            }
            if (social.isOpen()) {
                return;
            }
            if ((e.code === 'KeyT' || (e.code === 'Enter' && (e.target === document.body || e.target === renderer.domElement))) &&
                !e.repeat && !e.isComposing && !isTextInputTarget(e.target) &&
                settingsScreen.hidden && document.getElementById('admin-screen').hidden &&
                !playerInventoryOpen && !workbenchOpen && !furnaceOpen && blockPalette.hidden) {
                e.preventDefault();
                social.openChat();
                return;
            }
            if (!settingsScreen.hidden) {
                if (e.key === 'Escape') setSettingsOpen(false);
                return;
            }
            if (!document.getElementById('admin-screen').hidden) return;
            if (isTextInputTarget(e.target)) return;
            if (furnaceOpen || furnaceSaveUncertain) return;
            if (isKeyBound('toggleFlight', e) && !e.repeat && !playerInventoryOpen && !workbenchOpen && blockPalette.hidden) {
                toggleAdminFlight();
                return;
            }
            if (isKeyBound('togglePerspective', e) && !e.repeat) {
                e.preventDefault();
                perspectiveModeIndex = (perspectiveModeIndex + 1) % perspectiveModes.length;
                gameSettings.cameraView = perspectiveModes[perspectiveModeIndex];
                renderSettings();
                saveGameSettings();
                return;
            }
            if (isKeyBound('toggleShoulder', e) && !e.repeat &&
                perspectiveModes[perspectiveModeIndex] === 'thirdBack') {
                setShoulderSide(gameSettings.shoulderSide === 'right' ? 'left' : 'right');
                return;
            }
            for (let index = 0; index < hotbarItems.length; index++) {
                if (!isKeyBound(`hotbar${index + 1}`, e)) continue;
                selectedHotbarIndex = index;
                updateHotbar();
                showItemNotification();
                return;
            }
            if (isKeyBound('moveForward', e)) move.forward = true;
            if (isKeyBound('moveBackward', e)) move.back = true;
            if (isKeyBound('moveLeft', e)) move.left = true;
            if (isKeyBound('moveRight', e)) move.right = true;
            if (isKeyBound('sprint', e)) {
                if (flying) move.flyDown = true;
                else move.sprint = true;
            }
            if (isKeyBound('crouch', e)) move.crouch = true;
            if (isKeyBound('jump', e)) {
                if (flying) e.preventDefault();
                jump();
            }
        });

        window.addEventListener('keyup', e => {
            if (isKeyBound('moveForward', e)) move.forward = false;
            if (isKeyBound('moveBackward', e)) move.back = false;
            if (isKeyBound('moveLeft', e)) move.left = false;
            if (isKeyBound('moveRight', e)) move.right = false;
            if (isKeyBound('sprint', e)) { move.sprint = false; move.flyDown = false; }
            if (isKeyBound('crouch', e)) move.crouch = false;
            if (isKeyBound('jump', e)) move.jump = move.flyUp = false;
        });

        renderer.domElement.addEventListener('mousedown', e => {
            if (mobileMode || social.isOpen()) return;
            if (e.button === 0) {
                if (!authScreen.hidden || playerInventoryOpen || workbenchOpen || furnaceOpen || !blockPalette.hidden) return;
                startMining();
            }
            if (e.button === 2) {
                e.preventDefault();
                if (!interactVillageEntity()) performBlockAction(2);
            }
            if (usePointerLock) {
                if (e.button === 0) renderer.domElement.requestPointerLock?.();
                return;
            }
            if (e.button !== 0) return;
            look.dragging = true;
            look.lastX = e.clientX;
            look.lastY = e.clientY;
        });

        renderer.domElement.addEventListener('pointerdown', event => {
            if (event.pointerType !== 'touch' || !canUseMobileControls()) return;
            const rect = renderer.domElement.getBoundingClientRect();
            if (event.clientX < rect.left + rect.width / 2) {
                if (joystickPointer !== null) return;
                event.preventDefault();
                startMobileJoystick(event);
                renderer.domElement.setPointerCapture(event.pointerId);
                return;
            }
            if (lookPointer !== null) return;
            event.preventDefault();
            lookPointer = event.pointerId;
            look.lastX = event.clientX;
            look.lastY = event.clientY;
            renderer.domElement.setPointerCapture(event.pointerId);
        });
        renderer.domElement.addEventListener('pointermove', event => {
            if (event.pointerId === joystickPointer) {
                updateMobileJoystick(event);
                return;
            }
            if (event.pointerId !== lookPointer) return;
            look.yaw -= (event.clientX - look.lastX) * 0.006 * gameSettings.cameraSensitivity;
            look.pitch -= (event.clientY - look.lastY) * 0.006 * gameSettings.cameraSensitivity;
            look.lastX = event.clientX;
            look.lastY = event.clientY;
            updateCameraRotation();
        });
        renderer.domElement.addEventListener('pointerup', event => {
            if (event.pointerId === lookPointer) lookPointer = null;
            releaseJoystick(event);
        });
        renderer.domElement.addEventListener('pointercancel', event => {
            if (event.pointerId === lookPointer) lookPointer = null;
            releaseJoystick(event);
        });
        renderer.domElement.addEventListener('lostpointercapture', event => {
            if (event.pointerId === lookPointer) lookPointer = null;
            releaseJoystick(event);
        });

        document.addEventListener('pointerlockchange', () => {
            const locked = document.pointerLockElement === renderer.domElement;
            if (locked) {
                document.addEventListener('mousemove', onPointerLockMove);
            } else {
                document.removeEventListener('mousemove', onPointerLockMove);
            }
        });

        function onPointerLockMove(e) {
            look.yaw -= e.movementX * 0.002 * gameSettings.cameraSensitivity;
            look.pitch -= e.movementY * 0.002 * gameSettings.cameraSensitivity;
            updateCameraRotation();
        }

        function movePlayerHorizontally(position, displacement) {
            const nextX = position.clone();
            nextX.x += displacement.x;
            const blockedX = displacement.x !== 0 && !canMoveTo(nextX, position);
            if (!blockedX) position.x = nextX.x;
            const nextZ = position.clone();
            nextZ.z += displacement.z;
            const blockedZ = displacement.z !== 0 && !canMoveTo(nextZ, position);
            if (!blockedZ) position.z = nextZ.z;
            return {blockedX, blockedZ};
        }

        function waterVerticalVelocity(velocity, immersion, ascending, descending, dt) {
            if (ascending !== descending) return ascending ? speed * 0.6 : -speed * 0.6;
            return (velocity + (-gravity + gravity * 2.4 * immersion) * dt) * Math.exp(-7 * immersion * dt);
        }

        window.addEventListener('mouseup', e => {
            look.dragging = false;
            if (e.button === 0) {
                stopMining();
            }
        });
        window.addEventListener('blur', () => {
            resetMobileInput();
        });
        window.addEventListener('mousemove', e => {
            if (!look.dragging) return;
            const dx = e.clientX - look.lastX;
            const dy = e.clientY - look.lastY;
            look.lastX = e.clientX;
            look.lastY = e.clientY;
            look.yaw -= dx * 0.002 * gameSettings.cameraSensitivity;
            look.pitch -= dy * 0.002 * gameSettings.cameraSensitivity;
            updateCameraRotation();
        });

        function animate() {
            requestAnimationFrame(animate);
            if (roomSwitching) return;
            const dt = Math.min(clock.getDelta(), 0.05);
            const mechanicalNow = performance.now();
            for (const rotor of mechanicalRotors) {
                const state = mechanicalStates.get(rotor.userData.mechanicalKey);
                const progress = state?.duration ? Math.min(1, Math.max(0, (mechanicalNow - state.startedAt) / state.duration)) : 0;
                rotor.rotation.x = rotor.userData.mechanicalSign * (state ? state.angle + (state.multiplier || 0) * Math.PI * 2 * progress : 0);
            }
            if (needsPlayerCollisionRecovery) {
                needsPlayerCollisionRecovery = false;
                if (!recoverEmbeddedPlayer(camera.position)) {
                    console.warn('Player position overlaps solid blocks and could not be safely recovered.');
                }
            }
            updateThirdPersonFollow(dt);
            updateCameraMotionBlur(dt);
            playerSaveElapsed += dt;
            if (playerSaveElapsed >= 1) {
                playerSaveElapsed = 0;
                savePlayerState();
            }
            for (const remotePlayer of Object.values(otherPlayers)) {
                if (avatarFactory) {
                    avatarFactory.update(remotePlayer.avatar, remotePlayer.animation, dt);
                    avatarFactory.constrainArms(remotePlayer.avatar, isSolidBlockAt, dt);
                }
                updateVillageEntities(dt);
            }
            targetScanElapsed += dt;
            if (targetScanElapsed >= 0.08) {
                const nextTarget = findAimedBlock();
                const nextKey = nextTarget ? blockKey(nextTarget.x, nextTarget.y, nextTarget.z) : null;
                if (miningActive && nextKey !== miningTargetKey) {
                    miningTargetKey = nextKey;
                    miningElapsed = 0;
                    miningActive = !!nextTarget && nextTarget.type !== 'bedrock';
                }
                aimedBlock = nextTarget;
                updateLocalAvatarAim(nextTarget);
                if (!miningActive) updateMiningCracks(null, 0);
                targetScanElapsed = 0;
            }
            if (miningActive && aimedBlock) {
                miningElapsed += dt;
                const duration = miningDurationFor(aimedBlock.type);
                const progress = Math.min(1, miningElapsed / duration);
                updateMiningCracks(aimedBlock, progress);
                if (progress >= 1) {
                    performBlockAction(0, aimedBlock);
                    miningActive = false;
                    miningElapsed = 0;
                    miningTargetKey = null;
                    aimedBlock = findAimedBlock();
                    updateMiningCracks(null, 0);
                }
            }
            const forward = new THREE.Vector3();
            if (usesMovementFacing()) {
                const direction = perspectiveModes[perspectiveModeIndex] === 'thirdFront' ? -1 : 1;
                forward.set(-Math.sin(thirdPersonYaw) * direction, 0, -Math.cos(thirdPersonYaw) * direction);
            } else {
                camera.getWorldDirection(forward);
            }
            forward.y = 0;
            forward.normalize();
            const right = new THREE.Vector3().crossVectors(forward, camera.up).normalize();
            const moveDir = new THREE.Vector3();
            const previousX = camera.position.x;
            const previousZ = camera.position.z;
            let forwardMove = Number(move.forward) - Number(move.back) - joystick.y;
            let strafeMove = Number(move.right) - Number(move.left) + joystick.x;
            const inputMagnitude = Math.min(1, Math.hypot(forwardMove, strafeMove));
            moveDir.addScaledVector(forward, forwardMove);
            moveDir.addScaledVector(right, strafeMove);
            const isMoving = moveDir.lengthSq() > 0;
            const avatarYaw = updateAvatarFacing(dt, moveDir);
            if (usesMovementFacing() && isMoving) {
                const direction = moveDir.clone().normalize();
                forwardMove = direction.x * -Math.sin(avatarYaw) + direction.z * -Math.cos(avatarYaw);
                strafeMove = direction.x * Math.cos(avatarYaw) - direction.z * Math.sin(avatarYaw);
            }

            const initialWaterSurface = waterSurfaceAt(camera.position.x, camera.position.y - playerEyeHeight, camera.position.z);
            updatePlayerStance(move.crouch && initialWaterSurface === null && grounded && !flying);
            const feetY = camera.position.y - playerEyeHeight;
            const waterSurface = waterSurfaceAt(camera.position.x, feetY, camera.position.z);
            const inWater = waterSurface !== null;
            const waterImmersion = inWater ? clamp01((waterSurface - feetY) / playerBodyHeight) : 0;
            if (grounded) {
                if (!isSupported(camera.position)) {
                    grounded = false;
                } else {
                    velocityY = 0;
                }
            }
            const waterAnimation = !flying && inWater
                ? playerWaterPose(waterSurface, feetY, camera.position.y, grounded)
                : 'none';
            const swimming = waterAnimation === 'swimming';
            const floating = waterAnimation === 'floating';
            headHitTimer = Math.max(0, headHitTimer - dt);
            let blockedX = false, blockedZ = false;
            if (isMoving || !grounded || inWater || flying || crouching) {
                sprintBrake = null;
            } else if (wasSprintingOnGround && lastSprintDirection) {
                sprintBrake = {x: lastSprintDirection.x, z: lastSprintDirection.z, elapsed: 0};
            }
            if (isMoving) {
                const movementSpeed = speed * (crouching && !inWater ? 0.45 : joystickPointer !== null ? 1.55 : move.sprint ? 1.55 : 1);
                moveDir.normalize().multiplyScalar(movementSpeed * inputMagnitude * (1 - waterImmersion * 0.5) * dt);
            } else if (sprintBrake) {
                const slideDistance = advanceSprintBrake(sprintBrake, dt);
                moveDir.set(sprintBrake.x * slideDistance, 0, sprintBrake.z * slideDistance);
            }
            if (moveDir.lengthSq() > 0) {
                ({blockedX, blockedZ} = movePlayerHorizontally(camera.position, moveDir));
            }
            if (sprintBrake) {
                if (blockedX) sprintBrake.x = 0;
                if (blockedZ) sprintBrake.z = 0;
                if ((!sprintBrake.x && !sprintBrake.z) || sprintBrake.elapsed >= sprintBrakeDuration) sprintBrake = null;
            }

            if (flying && creativeActive) {
                grounded = false;
                velocityY = speed * ((move.flyUp ? 1 : 0) - (move.flyDown ? 1 : 0));
            }
            if (!grounded) {
                const currentFeetY = camera.position.y - playerEyeHeight;
                const currentWaterSurface = waterSurfaceAt(camera.position.x, currentFeetY, camera.position.z);
                const immersion = currentWaterSurface !== null ? clamp01((currentWaterSurface - currentFeetY) / playerBodyHeight) : 0;
                if (!flying) velocityY = currentWaterSurface !== null
                    ? waterVerticalVelocity(velocityY, immersion, move.jump, move.crouch, dt)
                    : velocityY - gravity * dt;
                const nextY = camera.position.y + velocityY * dt;
                const nextPos = camera.position.clone();
                nextPos.y = nextY;
                const nextFeetY = nextY - playerEyeHeight;
                const landingEyeY = worldGroundEyeY(camera.position.x, camera.position.z, currentFeetY);
                const collision = velocityY > 0 ? findHeadCollision(camera.position, nextPos) : null;
                if (collision) {
                    camera.position.y = collision.y - playerBodyHeight + playerEyeHeight;
                    velocityY = 0;
                    headHitTimer = 0.25;
                } else if (velocityY <= 0 && nextFeetY <= landingEyeY - playerEyeHeight) {
                    camera.position.y = landingEyeY;
                    velocityY = 0;
                    grounded = true;
                } else {
                    camera.position.y = nextY;
                }
            }

            updateTerrainChunks();

            if (camera.position.y < worldBottomY - 5) {
                restorePlayerStance(false);
                camera.position.copy(spawnPosition);
                velocityY = 0;
                grounded = true;
            }
            if (gameSettings.showCoordinates) {
                const text = `XYZ: ${Math.floor(camera.position.x)} / ${Math.floor(camera.position.y - playerEyeHeight)} / ${Math.floor(camera.position.z)}`;
                if (lastCoordinatesText !== text) {
                    lastCoordinatesText = text;
                    coordinatesDisplay.textContent = text;
                }
            }

            const horizontalDistance = Math.hypot(camera.position.x - previousX, camera.position.z - previousZ);
            const horizontalSpeed = dt > 0 ? horizontalDistance / dt : 0;
            const animationMoving = isMoving && horizontalDistance > 0.0001;
            if (!grounded) sprintBrake = null;
            const braking = !!sprintBrake;
            wasSprintingOnGround = isMoving && move.sprint && !crouching && grounded && !inWater && !flying && horizontalDistance > 0.0001;
            lastSprintDirection = wasSprintingOnGround
                ? {x: (camera.position.x - previousX) / horizontalDistance, z: (camera.position.z - previousZ) / horizontalDistance}
                : null;
            if (playerAvatar) avatarFactory.update(playerAvatar, {
                moving: animationMoving, horizontalSpeed, forwardMove, strafeMove, mining: miningActive,
                hand: gameSettings.dominantHand, sprinting: move.sprint && !crouching,
                crouching,
                swimming, floating, flying: flying && creativeActive, grounded, verticalSpeed: velocityY,
                facingYaw: avatarYaw,
                headHit: headHitTimer > 0, braking, aimDirection: localAimDirection
            }, dt);
            const canAnimateHeldItem = perspectiveModes[perspectiveModeIndex] === 'first' &&
                authScreen.hidden && !playerInventoryOpen && !workbenchOpen && !furnaceOpen && blockPalette.hidden;
            updateHeldItemAnimation(dt, horizontalDistance, canAnimateHeldItem, gameSettings.dominantHand);

            if (socket.connected) socket.emit('move', {
                x: camera.position.x,
                y: camera.position.y,
                z: camera.position.z,
                yaw: avatarYaw,
                skin: activePlayerSkin,
                outfit: activeSuperOutfit,
                moving: animationMoving,
                forwardMove,
                strafeMove,
                horizontalSpeed,
                sprinting: move.sprint && !crouching,
                crouching,
                mining: miningActive,
                hand: gameSettings.dominantHand,
                swimming,
                floating,
                flying: flying && creativeActive,
                grounded,
                verticalSpeed: velocityY,
                headHit: headHitTimer > 0,
                braking
            });

            updateSunForPlayer();
            const renderCamera = updatePerspectiveCamera();
            updateTribeLocations(renderCamera);
            atmosphere.visible = !!lighting && camera.position.y >= 0;
            atmosphere.position.copy(renderCamera.position);
            atmosphere.userData.updateClouds(renderCamera.position);
            if (playerAvatar) avatarFactory.constrainArms(playerAvatar, isSolidBlockAt, dt);
            updateTerrainVisibility(renderCamera);
            updatePixelShadowMaterials();
            updateSunRaytrace();
            function drawWorld() {
                renderer.render(scene, renderCamera);
                if (gameSettings.godrays && godrays) {
                    try {
                        godrays.render(scene, renderCamera, sun);
                    } catch (error) {
                        console.error('Godrays rendering failed:', error);
                        gameSettings.godrays = false;
                        applyGodraysSettings();
                        renderSettings();
                        saveGameSettings();
                        settingsLoadError = 'Godrays rendering failed; see the console.';
                        settingsMessage.textContent = settingsLoadError;
                    }
                }
            }
            if (lighting) {
                try {
                    lighting.render(drawWorld, gameSettings.lightingQuality, renderCamera, gameSettings.shadowsEnabled);
                } catch (error) {
                    console.error('Lighting effects rendering failed:', error);
                    gameSettings.lightingQuality = 'off';
                    applyLightingSettings();
                    renderSettings();
                    saveGameSettings();
                    settingsLoadError = 'Lighting effects rendering failed; see the console.';
                    settingsMessage.textContent = settingsLoadError;
                    drawWorld();
                }
            } else {
                drawWorld();
            }
            if ((heldItemArm && heldItemArm.visible) || (heldItemModel.visible && heldItemModel.children.length)) {
                renderer.autoClear = false;
                renderer.clearDepth();
                renderer.render(heldItemScene, heldItemCamera);
                renderer.autoClear = true;
            }
        }

        updateCameraRotation();
        animate();
        const adminScreen = document.getElementById('admin-screen');
        const adminMessage = document.getElementById('admin-message');
        async function adminRequest(url, body) {
            const response = await fetch(url, {
                method: body ? 'POST' : 'GET',
                headers: {'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}`, 'X-Pixame-Room': roomId},
                ...(body ? {body: JSON.stringify(body)} : {})
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || 'Administrator request failed.');
            return data;
        }
        async function refreshAdminPanel() {
            if (!isPlayerAdmin) return;
            const status = await adminRequest('/api/admin/status');
            const roomList = document.getElementById('admin-room-list');
            const playerList = document.getElementById('admin-player-list');
            const banList = document.getElementById('admin-ban-list');
            roomList.replaceChildren();
            playerList.replaceChildren();
            banList.replaceChildren();
            const appendAction = (list, label, actionText, handler) => {
                const row = document.createElement('div');
                const text = document.createElement('span');
                text.textContent = label;
                const button = document.createElement('button');
                button.type = 'button';
                button.textContent = actionText;
                button.addEventListener('click', () => runAdminAction(handler));
                row.append(text, button);
                list.appendChild(row);
            };
            for (const [id, info] of Object.entries(status.rooms)) {
                if (!info.active) continue;
                appendAction(roomList, id, 'ARCHIVE', () => {
                    if (!window.confirm(`Archive ${id}? Its saves will be kept.`)) return Promise.resolve();
                    return adminRequest('/api/admin/rooms/archive', {id});
                });
            }
            for (const player of status.online) {
                appendAction(playerList, `${player.username} (${player.accountId.slice(0, 8)}) - ${player.room}`, 'KICK',
                    () => adminRequest('/api/admin/moderation', {action: 'kick', accountId: player.accountId}));
                appendAction(playerList, '', 'BAN', () => {
                    const input = document.getElementById('admin-ban-hours').value;
                    const hours = Number(input);
                    if (!input || !Number.isFinite(hours) || hours < 0 || hours > 87600) throw new Error('Enter ban hours, or 0 for permanent.');
                    return adminRequest('/api/admin/moderation', {action: 'ban', accountId: player.accountId, hours: hours === 0 ? null : hours});
                });
            }
            for (const ban of status.bans) {
                const expiry = ban.until === null ? 'permanent' : new Date(ban.until).toLocaleString();
                appendAction(banList, `${ban.accountId.slice(0, 8)} - ${expiry}`, 'UNBAN',
                    () => adminRequest('/api/admin/moderation', {action: 'unban', accountId: ban.accountId}));
            }
        }
        async function runAdminAction(action) {
            try {
                adminMessage.textContent = '';
                await action();
                await refreshAdminPanel();
            } catch (error) {
                console.error('Administrator action failed:', error);
                adminMessage.textContent = error.message;
            }
        }
        document.getElementById('admin-open').addEventListener('click', () => {
            if (!isPlayerAdmin) return;
            if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
            for (const key of Object.keys(move)) move[key] = false;
            miningActive = false;
            adminScreen.hidden = false;
            runAdminAction(() => Promise.resolve());
        });
        document.getElementById('admin-close').addEventListener('click', () => { adminScreen.hidden = true; });
        document.getElementById('admin-refresh').addEventListener('click', () => runAdminAction(() => Promise.resolve()));
        document.getElementById('admin-room-create').addEventListener('click', () => runAdminAction(() =>
            adminRequest('/api/admin/rooms', {id: document.getElementById('admin-room-name').value})));
        document.getElementById('room-settings-form').addEventListener('submit', async event => {
            event.preventDefault();
            const settingsStatus = document.getElementById('room-settings-message');
            if (!accountReady || !socket.connected) {
                settingsStatus.textContent = 'Connect to the room before changing its settings.';
                return;
            }
            const visibility = document.getElementById('room-visibility').value;
            const passwordInput = document.getElementById('room-new-password');
            try {
                const response = await fetch('/api/rooms/settings', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}`, 'X-Pixame-Room': roomId},
                    body: JSON.stringify({id: roomId, private: visibility === 'private', password: passwordInput.value || null})
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'Could not change room settings.');
                passwordInput.value = '';
                settingsStatus.textContent = result.private ? 'Room is private. Invite friends from the friends tab.' :
                    result.requiresPassword ? 'Room is public with a password.' : 'Room is public without a password.';
            } catch (error) {
                console.error('Could not change room settings:', error);
                settingsStatus.textContent = error.message;
            }
        });
        async function roomManagement(action, successMessage = '') {
            const message = document.getElementById('room-management-message');
            if (!accountReady || !socket.connected) {
                message.textContent = 'Connect to the room before managing players.';
                return;
            }
            try {
                const response = await fetch('/api/rooms/management', {
                    method: action ? 'POST' : 'GET',
                    headers: {'Content-Type': 'application/json', Authorization: `Bearer ${accountSession.token}`, 'X-Pixame-Room': roomId},
                    ...(action ? {body: JSON.stringify(action)} : {})
                });
                const result = await response.json();
                if (!response.ok) throw new Error(result.error || 'Could not manage room players.');
                if (action) return roomManagement(null, 'Room permissions updated.');
                const list = document.getElementById('room-management-list');
                list.replaceChildren();
                for (const player of result.players) {
                    const row = document.createElement('div');
                    row.textContent = `${player.username}: ${player.role}${player.creative ? ' / CREATIVE' : ''}`;
                    list.appendChild(row);
                }
                message.textContent = successMessage;
            } catch (error) {
                console.error('Room management failed:', error);
                message.textContent = error.message;
            }
        }
        document.getElementById('room-management-form').addEventListener('submit', event => {
            event.preventDefault();
            roomManagement({action: 'role', username: document.getElementById('room-management-player').value,
                role: document.getElementById('room-management-role').value});
        });
        for (const [id, creative] of [['room-creative-on', true], ['room-creative-off', false]]) {
            document.getElementById(id).addEventListener('click', () => roomManagement({
                action: 'mode', username: document.getElementById('room-management-player').value, creative
            }));
        }
        for (const [id, creative] of [['room-self-creative-on', true], ['room-self-creative-off', false]]) {
            document.getElementById(id).addEventListener('click', () => roomManagement({
                action: 'mode', self: true, creative
            }));
        }
        document.getElementById('room-management-refresh').addEventListener('click', () => roomManagement(null));
        roomSettings.addEventListener('toggle', () => { if (roomSettings.open) roomManagement(null); });
        async function leaveRoomAndGo(nextRoom = null) {
            if (accountInitializing || authSubmit.disabled || furnacePending || furnaceSaveUncertain || blockEditPending || blockEditUncertain) {
                roomMessage.textContent = 'Wait for the current operation to finish before switching rooms.';
                return;
            }
            if (personalCraftingGrid.some(Boolean) || craftingGrid.some(Boolean)) {
                roomMessage.textContent = 'Return or craft the items in your crafting grids before switching.';
                return;
            }
            roomSwitching = true;
            roomSwitchScreen.hidden = false;
            roomMessage.textContent = '';
            try {
                if (accountReady) {
                    if (!socket.connected) throw new Error('Connect to the server before switching rooms.');
                    await new Promise((resolve, reject) => {
                        socket.timeout(5000).emit('roomSwitchBarrier', (error, result) => {
                            if (error || !result?.ok) reject(new Error(result?.error || 'Could not confirm room changes. Try again.'));
                            else resolve();
                        });
                    });
                    if (playerSaveTimer !== null) {
                        clearTimeout(playerSaveTimer);
                        playerSaveTimer = null;
                    }
                    savePlayerState();
                    if (accountProfileTimer !== null) {
                        clearTimeout(accountProfileTimer);
                        accountProfileTimer = null;
                    }
                    await saveAccountProfile();
                    if (!accountReady) throw new Error('Sign in before switching rooms.');
                }
                const url = new URL(location.href);
                if (nextRoom) url.searchParams.set('room', nextRoom);
                else url.searchParams.delete('play');
                location.assign(url.href);
            } catch (error) {
                console.error('Failed to switch rooms:', error);
                roomMessage.textContent = error.message;
                roomSwitching = false;
                roomSwitchScreen.hidden = true;
            }
        }
        leaveRoom.addEventListener('click', () => leaveRoomAndGo());
        document.getElementById('menu-back').addEventListener('click', () => {
            const url = new URL(location.href);
            url.searchParams.delete('play');
            location.assign(url.href);
        });
        initializeAccountSession().finally(() => { accountInitializing = false; });
