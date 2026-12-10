// The URL views that show the tools working (DESIGN 8): ?crashtest=1 and ?assemble=1 are P2's view modules, mounted here.
import { createCrashTest } from '../car/views/crashtest.js';
import { attachDebug } from '../car/views/debug.js';
import { createAssemble } from '../car/views/assemble.js';

export async function runCrashtest(canvas, q) {
  const wrap = canvas.parentElement; wrap.style.position = 'relative';
  const view = await createCrashTest({ canvas, labels: wrap, width: +q.get('w') || innerWidth, height: +q.get('h') || innerHeight, seed: +q.get('seed') || 1, pixelRatio: +q.get('pr') || undefined });
  const dbg = q.get('debug') === '1' ? attachDebug({ scene: view.scene, cars: view.cars, container: wrap }) : null;
  window.__DEBUG = dbg; window.__READY = true; if (window.__MOSA_BOOT) window.__MOSA_BOOT.ok = true;
  if (!q.has('manual')) {
    let acc = 0, last = performance.now();
    (function loop(now) { const slow = view.inImpact() ? 0.25 : 1; acc += Math.min(0.1, (now - last) / 1000) * slow; last = now;
      while (acc >= 1 / 60) { view.step(); acc -= 1 / 60; }
      view.publish(); if (dbg) dbg.update(); view.render(); requestAnimationFrame(loop); })(last);
  }
}
export async function runAssemble(canvas, q) {
  const wrap = canvas.parentElement; wrap.style.position = 'relative';
  const view = await createAssemble({ canvas, labels: wrap, width: +q.get('w') || innerWidth, height: +q.get('h') || innerHeight, seed: +q.get('seed') || 1 });
  window.__READY = true; if (window.__MOSA_BOOT) window.__MOSA_BOOT.ok = true;
  if (!q.has('manual')) { const t0 = performance.now(); (function loop(now) { view.seek((now - t0) / 1000); view.render(); requestAnimationFrame(loop); })(t0); }
}
