import { readFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

const layerId = 'web-demo-video-overlay';
const asset = name => new URL('../assets/' + name, import.meta.url);

// Load shared assets locally so the captured site needs no font or stylesheet request.
async function loadAssets() {
  const [css, font] = await Promise.all([
    readFile(asset('capture-overlay.css'), 'utf8'),
    readFile(asset('fonts/PretendardVariable.woff2')),
  ]);
  return { css, fontUrl: 'data:font/woff2;base64,' + font.toString('base64') };
}

export async function createCaptureOverlay(page, { start, clickRing = true } = {}) {
  const { css, fontUrl } = await loadAssets();
  await page.evaluate(async ({ id, css, fontUrl, clickRing }) => {
    if (document.getElementById(id)) throw new Error('Capture overlay is already installed');
    const font = new FontFace('Demo Caption Pretendard', 'url(' + fontUrl + ')', { weight: '100 900' });
    await font.load();
    document.fonts.add(font);

    const layer = document.createElement('div');
    layer.id = id;
    layer.popover = 'manual';
    layer.setAttribute('aria-hidden', 'true');
    const shadow = layer.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      '<p class="demo-caption" hidden></p><i class="demo-click-ring"></i><i class="demo-arrow" hidden></i>';
    const style = document.createElement('style');
    style.textContent = css;
    shadow.prepend(style);
    document.documentElement.append(layer);
    layer.showPopover();

    const arrow = shadow.querySelector('.demo-arrow');
    const ring = shadow.querySelector('.demo-click-ring');
    function place(marker, event) {
      marker.style.left = event.clientX + 'px';
      marker.style.top = event.clientY + 'px';
    }
    function follow(event) {
      arrow.hidden = false;
      place(arrow, event);
    }
    document.addEventListener('pointermove', follow, { capture: true, passive: true });
    document.addEventListener('pointerdown', event => {
      follow(event);
      if (!clickRing) return;
      place(ring, event);
      for (const animation of ring.getAnimations()) animation.cancel();
      ring.animate([
        { opacity: 0.98, transform: 'translate(-50%, -50%) scale(0.72)' },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(2.55)' },
      ], { duration: 630, easing: 'ease-out' });
    }, { capture: true, passive: true });
  }, { id: layerId, css, fontUrl, clickRing });

  let point;
  async function moveTo(destination) {
    const { x, y } = destination;
    const viewport = page.viewportSize() ?? await page.evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
    }));
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x >= viewport.width || y < 0 || y >= viewport.height) {
      throw new RangeError('Capture pointer target is outside the viewport');
    }
    const from = point;
    if (from && (from.x !== x || from.y !== y)) {
      const distance = Math.hypot(x - from.x, y - from.y);
      const steps = Math.max(5, Math.min(19, Math.ceil(distance / 75) + 4));
      const durationMs = Math.max(120, Math.min(430, 100 + distance * 0.25));
      const startedAt = performance.now();
      for (let step = 1; step <= steps; step++) {
        const t = step / steps;
        const delay = startedAt + t * durationMs - performance.now();
        if (delay > 0) await wait(delay);
        const ease = t * t * (3 - 2 * t);
        await page.mouse.move(from.x + (x - from.x) * ease, from.y + (y - from.y) * ease);
      }
    }
    if (!from) await page.mouse.move(x, y);
    point = { x, y };
  }
  if (start) await moveTo(start);

  return {
    get position() { return point && { ...point }; },
    moveTo,
    async click(locator, { offsetX = 0.5, offsetY = 0.5, leadMs = 180 } = {}) {
      const box = await locator.boundingBox();
      if (!box || !(await locator.isEnabled())) {
        throw new Error('Show the enabled capture target before clicking it');
      }
      const target = { x: box.x + box.width * offsetX, y: box.y + box.height * offsetY };
      await moveTo(target);
      await wait(leadMs);
      const hit = await locator.evaluate((node, { x, y }) => {
        const root = node.getRootNode();
        const target = (root.elementFromPoint ? root : document).elementFromPoint(x, y);
        return node.contains(target);
      }, target);
      if (!hit) throw new Error('Capture pointer no longer hits the intended control');
      await page.mouse.down();
      await page.mouse.up();
    },
    async setCaption(text, { bottom } = {}) {
      await page.evaluate(({ id, text, bottom }) => {
        const caption = document.getElementById(id).shadowRoot.querySelector('.demo-caption');
        caption.textContent = text;
        caption.hidden = !text.trim();
        if (bottom === undefined) caption.style.removeProperty('--demo-caption-bottom');
        else caption.style.setProperty('--demo-caption-bottom', bottom);
      }, { id: layerId, text, bottom });
    },
    async raise() {
      await page.evaluate(id => {
        const layer = document.getElementById(id);
        if (layer.matches(':popover-open')) layer.hidePopover();
        layer.showPopover();
      }, layerId);
    },
  };
}
