/*!
 * Adapted from MightZero's WP Image Viewer 1.0.2, assets/js/wp-image-viewer.js
 * https://github.com/MightZero/WP-Image-Viewer/tree/31037533383f9dccddfca9b2dca136949fed9d1f
 * SPDX-License-Identifier: GPL-2.0-or-later (license: /licenses/wp-image-viewer.txt).
 * Adaptation: native per-instance controls, bounded pan, anchored pinch and lazy full image.
 */
type Point = { x: number; y: number };

export function mountViewer(link: HTMLAnchorElement, image: HTMLImageElement) {
  const match = /^image-viewer (\d+)-(\d+)$/.exec(link.title);
  const lower = Number(match?.[1]);
  const upper = Number(match?.[2]);
  const valid = lower >= 1 && lower <= 100 && upper >= 100 && Number.isSafeInteger(upper);
  const minScale = valid ? lower / 100 : 1;
  const maxScale = valid ? upper / 100 : 5;
  const dialog = document.createElement('dialog');
  dialog.className = 'prose-viewer-dialog';
  dialog.setAttribute('aria-label', image.alt || '查看大图');
  const caption = document.createElement('span');
  caption.textContent = image.alt;
  const open = document.createElement('button');
  open.type = 'button';
  open.textContent = '查看大图 ↗';
  const footer = document.createElement('span');
  footer.className = 'prose-viewer-caption';
  footer.append(caption, open);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '关闭 ×';
  close.autofocus = true;
  const header = document.createElement('span');
  header.className = 'prose-viewer-header';
  header.append(caption.cloneNode(true), close);
  const thumbnail = image;
  image = document.createElement('img');
  image.alt = thumbnail.alt;
  const original = link.href;
  const viewer = document.createElement('span');
  viewer.className = 'prose-viewer';
  const stage = document.createElement('span');
  stage.className = 'prose-viewer__stage';
  stage.setAttribute('role', 'group');
  stage.setAttribute('aria-label', '放大后可用方向键平移图片');
  const toolbar = document.createElement('span');
  toolbar.className = 'prose-viewer__controls';
  const percent = document.createElement('output');
  percent.setAttribute('aria-label', '缩放比例');
  percent.setAttribute('aria-live', 'off');
  image.draggable = false;
  stage.append(image);
  viewer.append(stage, toolbar);
  dialog.append(header, viewer);
  link.removeAttribute('title');
  link.setAttribute('aria-haspopup', 'dialog');
  open.setAttribute('aria-haspopup', 'dialog');
  link.after(footer, dialog);
  function show() {
    if (!image.hasAttribute('src')) image.src = thumbnail.currentSrc || thumbnail.src;
    dialog.showModal();
    updateTransform();
  }
  link.addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    show();
  });
  open.addEventListener('click', show);
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    pointers.clear();
    zoom(1);
  });

  const transform = { x: 0, y: 0, scale: 1 };
  const pointers = new Map<number, Point>();
  let fullRequested = false;

  function loadOriginal() {
    if (fullRequested || image.currentSrc === original) return;
    fullRequested = true;
    const full = new Image();
    full.onload = () => {
      if (!viewer.isConnected) return;
      image.src = original;
    };
    full.onerror = () => { fullRequested = false; };
    full.src = original;
  }

  function updateTransform() {
    const maxX = Math.max(0, (image.offsetWidth * transform.scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (image.offsetHeight * transform.scale - stage.clientHeight) / 2);
    transform.x = Math.max(-maxX, Math.min(maxX, transform.x));
    transform.y = Math.max(-maxY, Math.min(maxY, transform.y));
    image.style.transform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`;
    percent.value = `${Math.round(transform.scale * 100)}%`;
    stage.classList.toggle('is-zoomed', transform.scale > 1);
    stage.tabIndex = transform.scale > 1 ? 0 : -1;
    reset.disabled = transform.scale === 1;
    minus.disabled = transform.scale <= minScale;
    plus.disabled = transform.scale >= maxScale;
  }

  function zoom(scale: number, anchor: Point = { x: 0, y: 0 }, dx = 0, dy = 0) {
    const next = Math.max(minScale, Math.min(maxScale, scale));
    const ratio = next / transform.scale;
    transform.x = anchor.x - (anchor.x - transform.x) * ratio + dx;
    transform.y = anchor.y - (anchor.y - transform.y) * ratio + dy;
    transform.scale = next;
    if (next > 1) loadOriginal();
    updateTransform();
  }

  function point(event: MouseEvent): Point {
    const rect = stage.getBoundingClientRect();
    return { x: event.clientX - rect.left - rect.width / 2, y: event.clientY - rect.top - rect.height / 2 };
  }

  function button(label: string, text: string, click: () => void) {
    const el = document.createElement('button');
    el.type = 'button';
    el.title = label;
    el.setAttribute('aria-label', label);
    el.textContent = text;
    el.addEventListener('click', click);
    toolbar.append(el);
    return el;
  }

  const minus = button('缩小', '−', () => zoom(transform.scale / 1.25));
  toolbar.append(percent);
  const plus = button('放大', '+', () => zoom(transform.scale * 1.25));
  const reset = button('复位', '复位', () => zoom(1));
  if (document.fullscreenEnabled) {
    const toggle = button('全屏', '全屏', async () => {
      try {
        if (document.fullscreenElement === viewer) await document.exitFullscreen();
        else await viewer.requestFullscreen();
      } catch { /* The embedding page may disallow fullscreen. */ }
    });
    viewer.addEventListener('fullscreenchange', () => {
      const active = document.fullscreenElement === viewer;
      const label = active ? '退出全屏' : '全屏';
      toggle.title = toggle.textContent = label;
      toggle.setAttribute('aria-label', label);
      if (active) loadOriginal();
      else toggle.focus({ preventScroll: true });
      zoom(1);
    });
  }

  stage.addEventListener('wheel', (event) => {
    if (event.ctrlKey) return;
    event.preventDefault();
    zoom(transform.scale * Math.exp(-event.deltaY * 0.002), point(event));
  }, { passive: false });
  stage.addEventListener('keydown', (event) => {
    if (transform.scale === 1) return;
    switch (event.key) {
      case 'ArrowLeft': transform.x += 40; break;
      case 'ArrowRight': transform.x -= 40; break;
      case 'ArrowUp': transform.y += 40; break;
      case 'ArrowDown': transform.y -= 40; break;
      default: return;
    }
    event.preventDefault();
    updateTransform();
  });
  stage.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || pointers.size >= 2) return;
    stage.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point(event));
  });
  stage.addEventListener('pointermove', (event) => {
    const before = pointers.get(event.pointerId);
    if (!before) return;
    const after = point(event);
    pointers.set(event.pointerId, after);
    const dx = after.x - before.x;
    const dy = after.y - before.y;
    const other = Array.from(pointers).find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      const oldDistance = Math.hypot(before.x - other.x, before.y - other.y);
      if (oldDistance < 1) return;
      const distance = Math.hypot(after.x - other.x, after.y - other.y);
      zoom(transform.scale * distance / oldDistance,
        { x: (other.x + before.x) / 2, y: (other.y + before.y) / 2 }, dx / 2, dy / 2);
    } else if (transform.scale > 1) {
      transform.x += dx;
      transform.y += dy;
      updateTransform();
    }
  });
  stage.addEventListener('lostpointercapture', (event) => pointers.delete(event.pointerId));
  updateTransform();
}

export function mountImageViewers(root: HTMLElement) {
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[title~="image-viewer"][href]')) {
    if (link.title !== 'image-viewer' && !link.title.startsWith('image-viewer ')) continue;
    const image = link.querySelector('img');
    if (!image || !/^https?:$/.test(link.protocol)) continue;
    const ready = () => {
      image.removeEventListener('load', ready);
      image.removeEventListener('error', ready);
      if (!link.hasAttribute('title')) return;
      if (image.naturalWidth) mountViewer(link, image);
      else link.replaceWith(document.createTextNode(image.alt));
    }
    if (image.complete) {
      ready();
    } else {
      image.addEventListener('load', ready);
      image.addEventListener('error', ready);
    }
  }
}
