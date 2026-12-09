(function () {
  const dialog = document.getElementById('wardrobe');
  const canvas = document.getElementById('wardrobe-canvas');
  const items = document.getElementById('wardrobe-items');
  const message = document.getElementById('wardrobe-message');
  const use = document.getElementById('wardrobe-use');
  const name = document.getElementById('wardrobe-name');
  const description = document.getElementById('wardrobe-description');
  const hint = document.getElementById('wardrobe-hint');
  const tabs = [...dialog.querySelectorAll('[data-wardrobe-tab]')];
  const textures = new Map();
  let renderer, scene, camera, factory, avatar, draftSkin, draftOutfit, characters, tab, setupPromise, turn = 0;
  let generation = 0, dragX = null, saving = false, animationFrame = 0, lastFrame = 0;

  function pixelsTexture(pack) {
    const binary = atob(pack.pixels);
    if (binary.length !== 64 * 64 * 4) throw new Error('Invalid saved skin pixels.');
    const image = document.createElement('canvas');
    image.width = image.height = 64;
    const context = image.getContext('2d');
    if (!context) throw new Error('Could not create skin preview.');
    context.putImageData(new ImageData(Uint8ClampedArray.from(binary, char => char.charCodeAt(0)), 64, 64), 0, 0);
    return new THREE.CanvasTexture(image);
  }
  function textureFor(skin) {
    if (!textures.has(skin.key)) {
      const promise = skin.pack ? Promise.resolve().then(() => pixelsTexture(skin.pack)) :
        new Promise((resolve, reject) => new THREE.TextureLoader().load(skin.path, resolve, undefined, reject));
      textures.set(skin.key, promise.catch(error => {
        textures.delete(skin.key);
        throw error;
      }));
    }
    return textures.get(skin.key);
  }
  async function setup() {
    if (renderer) return;
    if (setupPromise) return setupPromise;
    setupPromise = createPreview();
    try { await setupPromise; } finally { setupPromise = null; }
  }
  async function createPreview() {
    const response = await fetch('/player.json');
    if (!response.ok) throw new Error(`Player model request failed: HTTP ${response.status}`);
    const model = await response.json();
    const classic = await textureFor({key: 'classic', path: PixameSkins.catalog.classic.path});
    const nextRenderer = new THREE.WebGLRenderer({canvas, alpha: true, antialias: true, preserveDrawingBuffer: true});
    try {
      const nextFactory = createPlayerAvatarFactory(THREE, model, classic);
      const nextScene = new THREE.Scene();
      nextScene.add(new THREE.AmbientLight(0xffffff, 0.8));
      const light = new THREE.DirectionalLight(0xffffff, 0.85);
      light.position.set(-2, 4, -5);
      nextScene.add(light);
      const nextAvatar = nextFactory.create();
      nextScene.add(nextAvatar.root);
      const nextCamera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
      nextCamera.position.set(2.7, 1.7, -5.4);
      nextCamera.lookAt(0, 1.05, 0);
      renderer = nextRenderer;
      factory = nextFactory;
      scene = nextScene;
      avatar = nextAvatar;
      camera = nextCamera;
    } catch (error) {
      nextRenderer.dispose();
      throw error;
    }
  }
  function draw(width, height) {
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    avatar.root.rotation.y = turn;
    renderer.render(scene, camera);
  }
  function drawPreview() {
    if (!renderer || !dialog.open) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (width && height) draw(width, height);
  }
  function animatePreview(time) {
    if (!dialog.open) { animationFrame = 0; lastFrame = 0; return; }
    if (lastFrame) factory.update(avatar, {grounded: true}, (time - lastFrame) / 1000);
    lastFrame = time;
    drawPreview();
    animationFrame = requestAnimationFrame(animatePreview);
  }
  async function showLook(skin, outfit, current) {
    const texture = await textureFor(skin);
    if (current !== generation || !dialog.open) return false;
    factory.setSkin(avatar, texture);
    factory.setOutfit(avatar, outfit);
    if (outfit.model === 'comet') {
      camera.position.set(3.4, 2.1, -6.8);
      camera.lookAt(0, outfit.accessory === 'bunny' ? 1.45 : 1.35, 0);
    } else {
      camera.position.set(2.7, 1.7, -5.4);
      camera.lookAt(0, 1.05, 0);
    }
    return true;
  }
  function skinEntries() {
    const selected = PixameSkins.selected(localStorage);
    const packages = PixameSkins.packages(localStorage);
    const result = [{key: 'classic', id: 'classic', name: 'CLASSIC', theme: 'ORIGINAL',
      path: PixameSkins.catalog.classic.path}];
    if (selected !== 'classic' && !PixameSkins.custom(selected)) {
      result.push({key: selected, id: selected, name: PixameSkins.catalog[selected].name,
        theme: 'LEGACY', path: PixameSkins.catalog[selected].path});
    }
    for (const pack of packages) result.push({key: pack.id, id: pack.id, name: pack.name,
      theme: 'LOADED PACKAGE', pack});
    return {selected, result};
  }
  function selectionText() {
    const selectedName = draftOutfit.model === 'none' ? draftSkin.name : PixameSuperOutfits.models[draftOutfit.model];
    name.textContent = selectedName;
    description.textContent = draftOutfit.accessory === 'none' ? 'Character preview' :
      `${PixameSuperOutfits.accessories[draftOutfit.accessory]} · cosmetic only`;
  }
  async function refreshPreview() {
    const current = ++generation;
    use.disabled = true;
    try {
      if (!await showLook(draftSkin, draftOutfit, current)) return;
      if (current !== generation || !dialog.open) return;
      selectionText();
      drawPreview();
      use.disabled = saving;
    } catch (error) {
      if (current !== generation) return;
      console.error('Could not preview appearance:', error);
      message.textContent = 'Could not load this appearance. Please try again.';
    }
  }
  async function renderItems() {
    const current = ++generation;
    use.disabled = true;
    items.replaceChildren();
    hint.textContent = tab === 'characters' ? 'Choose a character to preview it.' :
      'Choose an accessory. It works with any character.';
    const choices = tab === 'characters'
      ? [...characters, {key: 'model-robot', model: 'robot', name: 'STAR ROBOT', theme: '3D · FUTURE'},
        {key: 'model-fox', model: 'fox', name: 'EMBER FOX', theme: '3D · ANIMAL'},
        {key: 'model-guardian', model: 'guardian', name: 'GROVE GUARDIAN', theme: '3D · FOREST'},
        {key: 'model-frost', model: 'frost', name: 'FROST KNIGHT', theme: '3D · ICE'},
        {key: 'model-comet', model: 'comet', name: 'COMET MAGE', theme: '3D · MAGIC'}]
      : [{key: 'accessory-none', accessory: 'none', name: 'NO ACCESSORY', theme: 'CLEAR'},
        {key: 'accessory-wings', accessory: 'wings', name: 'SKY WINGS', theme: '3D · BACK'},
        {key: 'accessory-bunny', accessory: 'bunny', name: 'BUNNY EARS', theme: '3D · HEAD'}];
    const ready = [];
    for (const choice of choices) {
      if (current !== generation || !dialog.open) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wardrobe-item';
      button.disabled = true;
      const active = tab === 'characters'
        ? choice.model ? draftOutfit.model === choice.model : draftOutfit.model === 'none' && draftSkin.key === choice.key
        : draftOutfit.accessory === choice.accessory;
      button.setAttribute('aria-pressed', String(active));
      const image = document.createElement('img');
      image.alt = '';
      const title = document.createElement('strong');
      title.textContent = choice.name;
      const subtitle = document.createElement('small');
      subtitle.textContent = choice.theme;
      button.append(image, title, subtitle);
      items.appendChild(button);
      try {
        const skin = choice.model || choice.accessory !== undefined ? draftSkin : choice;
        const outfit = choice.model ? {model: choice.model, accessory: 'none'} :
          choice.accessory !== undefined ? {...draftOutfit, accessory: choice.accessory} :
            {model: 'none', accessory: 'none'};
        if (!await showLook(skin, outfit, current)) return;
        if (current !== generation || !dialog.open) return;
        turn = 0;
        draw(150, 150);
        image.src = canvas.toDataURL('image/png');
        button.addEventListener('click', () => {
          if (saving) return;
          if (choice.model) draftOutfit.model = choice.model;
          else if (choice.accessory !== undefined) draftOutfit.accessory = choice.accessory;
          else { draftSkin = choice; draftOutfit.model = 'none'; }
          message.textContent = '';
          items.querySelectorAll('.wardrobe-item').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
          refreshPreview();
        });
        ready.push(button);
      } catch (error) {
        console.error(`Could not load wardrobe item ${choice.name}:`, error);
        button.disabled = true;
        message.textContent = 'Some appearances could not be loaded.';
      }
    }
    if (current !== generation || !dialog.open) return;
    ready.forEach(button => { button.disabled = false; });
    await refreshPreview();
  }
  async function open() {
    dialog.showModal();
    const current = ++generation;
    message.textContent = 'Loading wardrobe…';
    use.disabled = true;
    try {
      const {selected, result} = skinEntries();
      characters = result;
      draftSkin = result.find(entry => entry.id === selected);
      if (!draftSkin) throw new Error('Selected skin is unavailable.');
      draftOutfit = PixameSuperOutfits.selected(localStorage);
      tab = 'characters';
      tabs.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.wardrobeTab === tab)));
      await setup();
      if (current !== generation || !dialog.open) return;
      message.textContent = '';
      await renderItems();
      if (dialog.open && !animationFrame) animationFrame = requestAnimationFrame(animatePreview);
    } catch (error) {
      if (current !== generation || !dialog.open) return;
      console.error('Could not open wardrobe:', error);
      message.textContent = 'Could not open the wardrobe. Check browser storage and try again.';
    }
  }
  document.querySelector('[data-wardrobe-open]').addEventListener('click', open);
  document.getElementById('wardrobe-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    generation++;
    cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    lastFrame = 0;
  });
  tabs.forEach(button => button.addEventListener('click', () => {
    if (!factory || saving) return;
    tab = button.dataset.wardrobeTab;
    tabs.forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    message.textContent = '';
    renderItems();
  }));
  use.addEventListener('click', async () => {
    saving = true;
    use.disabled = true;
    const skin = draftSkin;
    const outfit = {...draftOutfit};
    try {
      PixameSkins.select(localStorage, skin.id);
      PixameSuperOutfits.select(localStorage, outfit);
      message.textContent = 'Saved for this browser. Your look applies when you enter a room.';
    } catch (error) {
      console.error('Could not save wardrobe selection:', error);
      message.textContent = `Could not save the complete look: ${error.message}`;
    } finally {
      saving = false;
      use.disabled = !dialog.open;
    }
  });
  canvas.addEventListener('pointerdown', event => {
    dragX = event.clientX;
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', event => {
    if (dragX === null) return;
    turn += (event.clientX - dragX) * 0.012;
    dragX = event.clientX;
    drawPreview();
  });
  canvas.addEventListener('pointerup', () => { dragX = null; });
  canvas.addEventListener('pointercancel', () => { dragX = null; });
  document.getElementById('wardrobe-left').addEventListener('click', () => { turn -= Math.PI / 4; drawPreview(); });
  document.getElementById('wardrobe-right').addEventListener('click', () => { turn += Math.PI / 4; drawPreview(); });
  window.addEventListener('resize', drawPreview);
})();
