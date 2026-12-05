(function () {
  const glyphWidths = new Map();
  function renderTextNode(textNode) {
    const text = textNode.nodeValue;
    if (!text || !text.trim() || !textNode.parentElement || textNode.parentElement.closest('.bitmap-text, script, style, textarea, input, select, option, datalist, [contenteditable="true"]')) return;
    const wrapper = document.createElement('span');
    wrapper.className = 'bitmap-text';
    const accessibleText = document.createElement('span');
    accessibleText.className = 'bitmap-text-source';
    accessibleText.textContent = text;
    wrapper.appendChild(accessibleText);
    const visualText = document.createElement('span');
    visualText.setAttribute('aria-hidden', 'true');
    for (const part of text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        visualText.appendChild(document.createTextNode(part));
        continue;
      }
      const word = document.createElement('span');
      word.className = 'bitmap-word';
      for (const character of part) {
        const code = character.codePointAt(0);
        if (code >= 33 && code <= 126) {
          const glyph = document.createElement('span');
          glyph.className = 'bitmap-glyph';
          glyph.style.width = `${(glyphWidths.get(code) + 2) / 16}em`;
          glyph.style.maskPosition = `${-(code % 16)}em ${-Math.floor(code / 16)}em`;
          glyph.style.webkitMaskPosition = `${-(code % 16)}em ${-Math.floor(code / 16)}em`;
          word.appendChild(glyph);
        } else {
          word.appendChild(document.createTextNode(character));
        }
      }
      visualText.appendChild(word);
    }
    wrapper.appendChild(visualText);
    textNode.replaceWith(wrapper);
  }

  function renderText(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) {
      const textNode = walker.currentNode;
      const parent = textNode.parentElement;
      if (!parent || parent.closest('.bitmap-text, script, style, textarea, input, select, option, datalist, [contenteditable="true"]')) continue;
      textNodes.push(textNode);
    }
    textNodes.forEach(renderTextNode);
  }

  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    if (canvas.width !== 256 || canvas.height !== 256) {
      console.error('Unexpected bitmap font atlas size:', canvas.width, canvas.height);
      return;
    }
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, 256, 256).data;
    for (let code = 33; code <= 126; code++) {
      const startX = (code % 16) * 16;
      const startY = Math.floor(code / 16) * 16;
      let width = 0;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          if (pixels[((startY + y) * 256 + startX + x) * 4 + 3] > 0) width = Math.max(width, x + 1);
        }
      }
      glyphWidths.set(code, width);
    }
    renderText(document.body);
    const observer = new MutationObserver(records => {
      for (const record of records) {
        record.addedNodes.forEach(node => {
          if (node.nodeType === Node.TEXT_NODE) renderTextNode(node);
          else if (node.nodeType === Node.ELEMENT_NODE && !node.classList.contains('bitmap-text')) renderText(node);
        });
      }
    });
    observer.observe(document.body, {childList: true, subtree: true});
  };
  image.onerror = error => console.error('Failed to load bitmap font font/ascii.png:', error);
  image.src = '/font/ascii.png';
})();
