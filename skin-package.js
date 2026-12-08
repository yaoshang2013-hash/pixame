(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.PixameSkinPackage = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const maxArchiveBytes = 32768;
  const maxImageBytes = 24576;
  function unpack(bytes, zip) {
    if (!(bytes instanceof Uint8Array) || bytes.length > maxArchiveBytes) {
      throw new Error('Skin package must be at most 32 KB.');
    }
    const seen = new Set();
    const files = zip.unzipSync(bytes, {filter: file => {
      if (!['manifest.json', 'skin.png'].includes(file.name) || seen.has(file.name) ||
          ![0, 8].includes(file.compression) ||
          file.originalSize > (file.name === 'manifest.json' ? 1024 : maxImageBytes) ||
          (file.compression === 0 && file.size !== file.originalSize)) {
        throw new Error('Skin package contains unexpected or oversized files.');
      }
      seen.add(file.name);
      return true;
    }});
    if (seen.size !== 2 || !files['manifest.json'] || !files['skin.png'] ||
        files['manifest.json'].length > 1024 || files['skin.png'].length > maxImageBytes) {
      throw new Error('Skin package must contain manifest.json and skin.png.');
    }
    const manifest = JSON.parse(zip.strFromU8(files['manifest.json']));
    if (!manifest || manifest.format !== 1 || typeof manifest.name !== 'string' ||
        manifest.name.trim() !== manifest.name || !manifest.name || manifest.name.length > 32 ||
        /[\u0000-\u001f\u007f]/.test(manifest.name)) {
      throw new Error('Invalid skin package manifest.');
    }
    const png = files['skin.png'];
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (png.length < 33 || signature.some((value, index) => png[index] !== value) ||
        png[8] !== 0 || png[9] !== 0 || png[10] !== 0 || png[11] !== 13 ||
        png[12] !== 73 || png[13] !== 72 || png[14] !== 68 || png[15] !== 82) {
      throw new Error('Skin texture must be a PNG image.');
    }
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    if (view.getUint32(16) !== 64 || view.getUint32(20) !== 64) {
      throw new Error('Skin texture must be 64 by 64 pixels.');
    }
    return {name: manifest.name, png};
  }
  async function decode(bytes, zip) {
    const {name, png} = unpack(bytes, zip);
    const url = URL.createObjectURL(new Blob([png], {type: 'image/png'}));
    try {
      const image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Could not decode the skin PNG.'));
        image.src = url;
      });
      if (image.width !== 64 || image.height !== 64) throw new Error('Skin texture must be 64 by 64 pixels.');
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const context = canvas.getContext('2d', {willReadFrequently: true});
      if (!context) throw new Error('Could not create the skin canvas.');
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, 64, 64).data;
      if (!globalThis.crypto?.subtle) throw new Error('Import requires HTTPS or localhost.');
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', pixels));
      const id = 'custom-' + Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
      let binary = '';
      for (const value of pixels) binary += String.fromCharCode(value);
      return {id, name, pixels: btoa(binary)};
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return {unpack, decode, maxArchiveBytes};
});
