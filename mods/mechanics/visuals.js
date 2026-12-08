(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory;
    else root.createMechanicalVisuals = factory;
})(globalThis, function (THREE, mechanicalRotors, blockKey, document) {
    'use strict';

    const mechanicalBox = new THREE.BoxGeometry(1, 1, 1);
    const mechanicalDiscs = {
        small_gear: new THREE.CylinderGeometry(1, 1, 1, 8),
        large_gear: new THREE.CylinderGeometry(1, 1, 1, 12)
    };
    function mechanicalMaterial(rows, colors) {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 8;
        const ctx = canvas.getContext('2d');
        rows.forEach((row, y) => [...row].forEach((pixel, x) => {
            ctx.fillStyle = colors[pixel];
            ctx.fillRect(x, y, 1, 1);
        }));
        const texture = new THREE.CanvasTexture(canvas);
        texture.magFilter = texture.minFilter = THREE.NearestFilter;
        texture.generateMipmaps = false;
        return new THREE.MeshStandardMaterial({map: texture, roughness: 1});
    }
    const mechanicalWood = mechanicalMaterial([
        'bbbbbbbb', 'bbbbbbbb', 'aabbbbbb', 'bbbbbbbb',
        'bbbbccbb', 'bbbbbbbb', 'bbbbbbbb', 'aabbbbbb'
    ], {a: '#70502e', b: '#805c36', c: '#8b6842'});
    const mechanicalBorder = mechanicalMaterial(Array(8).fill('aaaaaaaa'), {a: '#604322'});
    const mechanicalMetal = mechanicalMaterial([
        'aabbbbcc', 'abbbcccc', 'abcccbcc', 'abcccbcc',
        'abcccbcc', 'abcccbcc', 'abbbcccc', 'aabbbbcc'
    ], {a: '#515658', b: '#686e70', c: '#7b8080'});
    const mechanicalDark = mechanicalMaterial(Array(8).fill('aaaaaaaa'), {a: '#303632'});
    function createMechanicalModel(type, x, y, z, orientation) {
        const root = new THREE.Group();
        root.position.set(x + 0.5, y + 0.5, z + 0.5);
        const sign = type === 'turn_crank' ? orientation.facing : 1;
        const direction = new THREE.Vector3(
            orientation.axis === 'x' ? sign : 0,
            orientation.axis === 'y' ? sign : 0,
            orientation.axis === 'z' ? sign : 0
        );
        root.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), direction);
        const rotor = new THREE.Group();
        rotor.userData.mechanicalKey = blockKey(x, y, z);
        rotor.userData.mechanicalSign = sign;
        mechanicalRotors.add(rotor);
        root.add(rotor);
        function part(width, height, depth, px, py, pz, material, angle = 0, geometry = mechanicalBox) {
            const mesh = new THREE.Mesh(geometry, material);
            mesh.scale.set(width, height, depth);
            mesh.position.set(px, py, pz);
            mesh.rotation.x = angle;
            mesh.userData.worldPos = {x, y, z};
            mesh.userData.blockType = type;
            mesh.userData.blockShadowCaster = true;
            mesh.castShadow = mesh.receiveShadow = true;
            rotor.add(mesh);
            return mesh;
        }
        if (type === 'shaft') {
            part(1, 0.23, 0.23, 0, 0, 0, mechanicalMetal);
        } else if (type === 'turn_crank') {
            part(0.38, 0.16, 0.16, -0.31, 0, 0, mechanicalMetal);
            part(0.17, 0.24, 0.24, -0.04, 0, 0, mechanicalDark);
            part(0.16, 0.52, 0.21, 0.055, 0.20, 0, mechanicalWood);
            part(0.18, 0.08, 0.23, 0.055, -0.02, 0, mechanicalMetal);
            part(0.18, 0.08, 0.23, 0.055, 0.42, 0, mechanicalMetal);
            for (const side of [-1, 1]) {
                part(0.014, 0.25, 0.04, side * 0.083 + 0.055, 0.20, 0, mechanicalBorder);
                for (const py of [-0.02, 0.42]) part(0.014, 0.035, 0.035, side * 0.097 + 0.055, py, 0, mechanicalDark);
            }
            part(0.10, 0.14, 0.14, 0.18, 0.42, 0, mechanicalDark);
            part(0.30, 0.17, 0.17, 0.37, 0.42, 0, mechanicalMetal);
            part(0.035, 0.19, 0.19, 0.23, 0.42, 0, mechanicalMetal);
            part(0.04, 0.19, 0.19, 0.52, 0.42, 0, mechanicalDark);
        } else {
            const radius = type === 'large_gear' ? 0.64 : 0.40;
            const teeth = type === 'large_gear' ? 12 : 8;
            const rim = radius - 0.085;
            const body = part(rim + 0.03, 0.22, rim + 0.03, 0, 0, 0, mechanicalWood, 0, mechanicalDiscs[type]);
            body.rotation.z = Math.PI / 2;
            for (const side of [-1, 1]) {
                part(0.035, rim * 1.38, rim * 1.38, side * 0.115, 0, 0, mechanicalBorder);
                part(0.022, rim * 1.18, rim * 1.18, side * 0.138, 0, 0, mechanicalWood);
            }
            for (let i = 0; i < teeth; i++) {
                const angle = i * Math.PI * 2 / teeth;
                part(0.23, 0.23, radius * 0.35, 0,
                    (radius - 0.01) * Math.cos(angle), (radius - 0.01) * Math.sin(angle), mechanicalWood, angle);
            }
            part(1, 0.23, 0.23, 0, 0, 0, mechanicalMetal);
        }
        return root;
    }
    return createMechanicalModel;
});
