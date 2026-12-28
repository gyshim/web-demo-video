import { setTimeout as wait } from 'node:timers/promises';

export async function scrollByWheel(page, distance) {
  const { x = 0, y = 0 } = typeof distance === 'number' ? { y: distance } : distance;
  if (![x, y].every(Number.isFinite)) throw new RangeError('Use finite scroll distances in pixels');
  const steps = Math.max(10, Math.min(36, Math.ceil(Math.hypot(x, y) / 45)));
  let lastX = 0, lastY = 0;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const progress = t * t * (3 - 2 * t);
    const nextX = Math.round(x * progress), nextY = Math.round(y * progress);
    if (nextX !== lastX || nextY !== lastY) await page.mouse.wheel(nextX - lastX, nextY - lastY);
    lastX = nextX;
    lastY = nextY;
    await wait(30);
  }
}

// Keep the result centered on its original position and the caption in the top layer.
// A temporary animation avoids changing the application's inline styles.
export async function zoomTo(page, overlay, locator, { scale = 1.6, durationMs = 450, holdMs = 1500 } = {}) {
  if (![scale, durationMs, holdMs].every(Number.isFinite) || scale <= 1 || durationMs <= 0 || holdMs < 0) {
    throw new RangeError('Use a scale above 1, a positive duration and a nonnegative hold');
  }
  const bounds = await locator.boundingBox();
  if (!bounds || !bounds.width || !bounds.height) throw new Error('Show the zoom target before zooming');
  const x = bounds.x + bounds.width / 2, y = bounds.y + bounds.height / 2;
  const size = page.viewportSize() ?? await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  if (Math.min(x, size.width - x) < bounds.width * scale / 2 ||
      Math.min(y, size.height - y) < bounds.height * scale / 2) {
    throw new RangeError('Move the result into view or use a smaller zoom target or scale');
  }
  const halfW = bounds.width * scale / 2, halfH = bounds.height * scale / 2;
  const gap = Math.ceil(size.width / 45);
  const parking = [
    { x, y: y + halfH + gap }, { x: x + halfW + gap, y },
    { x, y: y - halfH - gap }, { x: x - halfW - gap, y },
  ].find(p => p.x >= 0 && p.y >= 0 && p.x < size.width - gap && p.y < size.height - gap);
  if (!parking) throw new RangeError('Leave room beside the zoom target for the pointer');
  await overlay.moveTo(parking);
  await page.evaluate(async ({ x, y, scale, durationMs, holdMs }) => {
    const root = document.documentElement;
    if (getComputedStyle(root).transform !== 'none') throw new Error('Use an untransformed page for zoom');
    const rect = root.getBoundingClientRect();
    const transformOrigin = (x - rect.left) + 'px ' + (y - rect.top) + 'px';
    const duration = durationMs * 2 + holdMs;
    const ramp = durationMs / duration;
    const animation = root.animate([
      { transform: 'scale(1)', transformOrigin, offset: 0, easing: 'ease-in-out' },
      { transform: 'scale(' + scale + ')', transformOrigin, offset: ramp },
      { transform: 'scale(' + scale + ')', transformOrigin, offset: 1 - ramp, easing: 'ease-in-out' },
      { transform: 'scale(1)', transformOrigin, offset: 1 },
    ], { duration });
    try { await animation.finished; } finally { animation.cancel(); }
  }, { x, y, scale, durationMs, holdMs });
}
