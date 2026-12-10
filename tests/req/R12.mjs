// R12 (the phone budget): a phone profile (390x844, device pixel ratio 3 capped by the game to 1.5, CPU throttled 4x by CDP), a wrecked car with traffic.
// 10 s of frame times (median <= 16.7 ms, p95 <= 25 ms), GPU memory counted from the renderer's own objects (every texture with its mips, every buffer, the shadow map,
// the composer's targets, the drawing buffer) under 192 MB, draw calls < 120, triangles < 350K, no texture over 4096; then turned and back three times with no growth (within 2%).
// The measurement runs on its own GPU browser (the Metal path), because a software renderer says nothing about a phone's GPU.
import { chromium } from 'playwright';
export default {
  id: 'R12', owner: 'P4',
  plant: { file: 'game/src/game/game.js', find: 'renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); if (composer) composer.setSize(W, H, false);',
    replace: 'renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); if (composer) composer.setSize(W, H, false); scene.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.DataTexture(new Uint8Array(1024 * 1024 * 4), 1024, 1024) })));   /* PLANT: a new 1024 texture at every resize */' },
  async run({ baseUrl }) {
    const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
    try {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true });
      const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('   pageerror', e.message));
      await page.goto(baseUrl + '/index.html?play=1&seed=3');
      await page.waitForFunction(() => window.__READY && window.__GAME && window.__GAME.S.mode === 'play', null, { timeout: 150000 });
      const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
      await page.evaluate(() => { window.__all = []; window.__at = []; window.__marks = []; let last = performance.now(); (function f(now) { window.__all.push(now - last); window.__at.push(now); last = now; requestAnimationFrame(f); })(last); });   // W1 4c: every frame from here on, the hits included
      // the wrecked car: hard hits at the nose, both rear corners and the doors (the replays that follow play out in real time)
      await page.evaluate(() => { const G = window.__GAME, h = G.hero; window.__hit = (loc, n, dV) => { window.__marks.push(performance.now()); const { p, q } = h.handle.pose(); const Q = new G.camera.quaternion.constructor(q[0], q[1], q[2], q[3]); const V = G.camera.position.constructor; const w = new V(...loc).applyQuaternion(Q).add(new V(...p)).toArray(); const nn = new V(...n).applyQuaternion(Q).toArray(); h._hit({ bodyA: h.handle, bodyB: { kind: 'saloon' }, point: w, points: [w], normal: nn, dVkmh: dV, dVkmhB: 0, impulse: dV * 400 }); }; });
      for (const [loc, n, dV] of [[[0.2, 0.3, -2.2], [0, 0, -1], 70], [[0.8, 0.3, 2.1], [0.2, 0, 1], 60], [[-0.87, 0.2, -0.3], [-1, 0, 0], 45], [[0.87, 0.2, 0.3], [1, 0, 0], 45]]) {
        await page.evaluate(([l, n, d]) => window.__hit(l, n, d), [loc, n, dV]);
        await page.waitForFunction(() => window.__GAME.S.mode === 'play' && !window.__GAME.S.replayRequest, null, { timeout: 30000 }); await page.waitForTimeout(700);
      }
      await page.waitForFunction(() => window.__GAME.S.mode === 'play' && !window.__GAME.hero.settling, null, { timeout: 60000 });   // the wreck is written (B1 round 1: a hit lands over about 2 s; R32 holds the hit's own frames)
      const wreck = await page.evaluate(() => { const h = window.__GAME.hero; return { torn: Object.entries(h.damage.parts).filter(([n, p]) => p.state === 'torn').map(([n]) => n), dents: Object.values(h.damage.parts).filter((p) => p.depth > 0.03).length, crashes: h.damage.crashes, mode: window.__GAME.S.mode }; });
      // 10 s of frame times
      const ft = await page.evaluate(() => new Promise((res) => { const a = []; let last = performance.now(), t0 = last; (function f(now) { a.push(now - last); last = now; if (now - t0 < 10000) requestAnimationFrame(f); else res(a.slice(5)); })(last); }));
      const sorted = [...ft].sort((x, y) => x - y), median = sorted[Math.floor(sorted.length / 2)], p95 = sorted[Math.floor(sorted.length * 0.95)];
      const snap = async () => { await page.waitForFunction(() => window.__GAME.S.mode === 'play', null, { timeout: 30000 }); return page.evaluate(() => { const G = window.__GAME; G.render(); const m = G.gpuBytes(); const i = G.renderer.info; let maxTex = 0; G.scene.traverse((o) => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const mt of ms) for (const k of ['map', 'envMap', 'normalMap']) { const t = mt[k]; if (t && t.image && t.image.width) maxTex = Math.max(maxTex, t.image.width, t.image.height); } }); return { mb: m.mb, parts: { tex: +(m.textures / 1048576).toFixed(1), buf: +(m.buffers / 1048576).toFixed(1), rt: +(m.targets / 1048576).toFixed(1), canvas: +(m.canvas / 1048576).toFixed(1) }, calls: m.info.calls, triangles: m.info.triangles, maxTex, pr: G.renderer.getPixelRatio(), size: [innerWidth, innerHeight], mode: G.S.mode }; }); };
      const upright = [await snap()], turned = [];
      for (let i = 0; i < 3; i++) {
        await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(1500); turned.push(await snap());
        await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(1500); upright.push(await snap());
      }
      const all = [...upright, ...turned];
      const growth = (a) => Math.max(...a.map((s) => s.mb)) / a[0].mb - 1;
      const where = await page.evaluate(() => { const a = window.__all, i = a.indexOf(Math.max(...a.slice(5))), t = window.__at[i]; return { frame: i, ms: Math.round(a[i]), sinceHit: window.__marks.map((m) => Math.round(t - m)).filter((d) => d >= 0).slice(-1)[0], marks: window.__marks.length, mode: window.__GAME.S.mode }; }); const allFrames = await page.evaluate(() => window.__all.slice(5)); const worstAll = Math.max(...allFrames, sorted[sorted.length - 1]); const worstOk = worstAll < 50;   // W1 4c: no hitch (was 116.8 ms: a first-use shader compile)
      const ok = worstOk && wreck.torn.length >= 3 && wreck.dents >= 3 && median <= 16.8 && p95 <= 25 && all.every((s) => s.mb < 150 && s.calls < 120 && s.triangles < 350000 && s.maxTex <= 4096) && growth(upright) <= 0.02 && growth(turned) <= 0.02 && upright[0].pr === 1.5;
      return { pass: ok, measured: { wreck, frames: { n: ft.length, medianMs: +median.toFixed(1), p95Ms: +p95.toFixed(1), worstMs: +sorted[sorted.length - 1].toFixed(1), worstIncludingHitsMs: +worstAll.toFixed(1), worstAt: where }, upright, turned, growthUpright: +growth(upright).toFixed(4), growthTurned: +growth(turned).toFixed(4) } };
    } finally { await browser.close(); }
  },
};
