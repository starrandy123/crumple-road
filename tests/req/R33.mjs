// R33 (B1 round 1, the platform pass's phone memory failure): the page cannot get round a PIXEL budget. 390x844 and 844x390 at devicePixelRatio 3, once as a coarse touch phone and once as the
// platform's pass (NOT coarse, no touch): after a hit and its replay (the post-process buffers exist now) the drawing buffer is at most one 1080p frame of pixels and the GPU memory counted
// from the renderer's own objects is under 150 MB, upright and turned.
import { chromium } from 'playwright';
export default {
  id: 'R33', owner: 'B1',
  plant: { file: 'game/src/game/game.js', find: "if (smallScreen(w, h)) pr = Math.min(pr, Math.sqrt(PIXEL_BUDGET / (w * h))); return pr; };", replace: "return Math.min(devicePixelRatio || 1, 3); };   /* PLANT: the old code, no pixel budget */" },
  async run({ baseUrl }) {
    const browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] });
    const rows = []; let pass = true;
    try {
      for (const mob of [{ isMobile: true, hasTouch: true }, { isMobile: false, hasTouch: false }]) {
        const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, ...mob });
        const page = await ctx.newPage(); page.on('pageerror', (e) => console.log('   pageerror', e.message));
        await page.goto(baseUrl + '/index.html?play=1&seed=3');
        await page.waitForFunction(() => window.__READY && window.__GAME && window.__GAME.S.mode === 'play', null, { timeout: 150000 });
        await page.evaluate(() => { const G = window.__GAME, h = G.hero; window.__hit = (loc, n, dV) => { const { p, q } = h.handle.pose(); const Q = new G.camera.quaternion.constructor(q[0], q[1], q[2], q[3]); const V = G.camera.position.constructor; const w = new V(...loc).applyQuaternion(Q).add(new V(...p)).toArray(); const nn = new V(...n).applyQuaternion(Q).toArray(); h._hit({ bodyA: h.handle, bodyB: { kind: 'saloon' }, point: w, points: [w], normal: nn, dVkmh: dV, dVkmhB: 0, impulse: dV * 400 }); }; });
        await page.evaluate(() => window.__hit([0.2, 0.3, -2.2], [0, 0, -1], 60));
        await page.waitForFunction(() => window.__GAME.S.mode === 'replay' || window.__GAME.S.mode === 'attract', null, { timeout: 30000 }).catch(() => {});
        const snap = (tag) => page.evaluate((tag) => { const G = window.__GAME; G.render(); const c = G.renderer.domElement; return { tag, mb: G.gpuBytes().mb, canvas: [c.width, c.height], px: c.width * c.height, mode: G.S.mode }; }, tag);
        const got = [await snap('upright')];
        await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(1500); got.push(await snap('turned'));
        await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(1500); got.push(await snap('upright again'));
        for (const g of got) { const ok = g.mb < 150 && g.px <= 1920 * 1080; pass = pass && ok; rows.push({ ...mob, ...g, ok }); }
        await ctx.close();
      }
    } finally { await browser.close(); }
    return { pass, measured: { rows: rows.map((r) => `${r.isMobile ? 'touch' : 'not coarse'} ${r.tag}: ${r.canvas.join('x')} ${r.mb} MB ${r.mode}`) } };
  },
};
