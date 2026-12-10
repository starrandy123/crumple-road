// R47 (S2, 10 Dec): the skid marks are one continuous ribbon per wheel that follows the TYRE's path, not the car's yaw ("Our skids need to be straight!").
// Driven by REAL keys on the page in the game (manual clock): (a) a locked-brake stop from 80 km/h: each wheel's mark centreline deviates under 3 cm from a straight line;
// (b) a real slide (110 km/h, brake + full steer: the game's tyres turn the path by about 15-19 degrees before the car stops sliding, measured; no key input reaches 90): every quad's long edges lie within 10 degrees of their own segment's direction (no zigzag) and the strip is within 10 % of TYRE.quadW wide everywhere;
// (c) no gap over 5 cm between consecutive quads of a strip, and one strip per wheel while it slips; (d) the marks are still ONE draw call (one mesh, one material).
// Plant: the sections are not joined (separate dashes, as the old method laid them): a, b, c FAIL.
import { openGame } from './_game.mjs';
export default {
  id: 'R47', owner: 'S2',
  plants: [{ file: 'game/src/game/tyrefx.js', find: 'put(st, x, z, nx, nz, y, true); st.px = x;', replace: 'put(st, x, z, nx, nz, y, false); st.px = x;   /* PLANT: every section its own dash, no ribbon */' }],
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl, 'play=1&manual=1&touch=0');
    // reads the ribbons back from the mesh: per wheel ring, the quads in order, each as {a: [leftP, rightP], b: [leftN, rightN]} in x,z
    const READ = () => { const G = window.__GAME, m = G.scene.children.find((o) => o.name === 'skids'), P = m.geometry.getAttribute('position').array, I = m.geometry.index.array, SEC = I.length / 6 / 4;
      const v = (i) => [P[i * 3], P[i * 3 + 2]], rings = [0, 1, 2, 3].map(() => []);
      for (let q = 0; q < I.length / 6; q++) { const t = I.slice(q * 6, q * 6 + 6); if (t[0] === 0 && t[1] === 0 && t[2] === 0 && t[3] === 0) continue; rings[Math.floor(q / SEC)].push({ q, a: [v(t[0]), v(t[1])], b: [v(t[2]), v(t[4])] }); }
      return { rings, draws: G.scene.children.filter((o) => o.name === 'skids').length, mats: Array.isArray(m.material) ? m.material.length : 1 }; };
    const run = async (name, setup) => {
      await page.evaluate(() => { const G = window.__GAME; G.ui.input.scripted = null; G.startPlay(); G.tyre.clear(); const v0 = G.hero.handle.velocity(); G.__v = v0; });
      await setup();
      return page.evaluate(`(${READ.toString()})()`);
    };
    const stepKey = async (keys, sec, n = 1) => { for (const k of keys) await page.keyboard.down(k); for (let i = 0; i < Math.round(sec * 60 / n); i++) await page.evaluate((n) => window.__GAME.advance(n / 60), n); for (const k of keys) await page.keyboard.up(k); };
    const launch = (kmh) => page.evaluate((kmh) => { const G = window.__GAME; G.hero.handle.setVelocity([0, 0, -kmh / 3.6]); G.advance(0.05); }, kmh);
    const A = await run('stop', async () => { await launch(80); await stepKey(['ArrowDown'], 4, 3); });
    const B = await run('slide', async () => { await launch(110); await stepKey(['ArrowDown', 'ArrowRight'], 2.4, 3); });
    const W = await page.evaluate(async () => (await import('/src/game/tyrefx.js')).TYRE.quadW);
    const dev = (pts) => { if (pts.length < 2) return 0; const [x0, z0] = pts[0], [x1, z1] = pts[pts.length - 1], L = Math.hypot(x1 - x0, z1 - z0) || 1; return Math.max(...pts.map(([x, z]) => Math.abs((x - x0) * (z1 - z0) - (z - z0) * (x1 - x0)) / L)); };
    const centre = (ring) => ring.map((q) => [(q.b[0][0] + q.b[1][0]) / 2, (q.b[0][1] + q.b[1][1]) / 2]);
    const a = { quads: A.rings.map((r) => r.length), devCm: A.rings.map((r) => +(dev(centre(r)) * 100).toFixed(2)) };
    let worstAng = 0, wMin = 9, wMax = 0, gap = 0, strips = [], turn = 0;
    B.rings.forEach((r) => { let nStrips = r.length ? 1 : 0;
      r.forEach((q, i) => { const c0 = [(q.a[0][0] + q.a[1][0]) / 2, (q.a[0][1] + q.a[1][1]) / 2], c1 = [(q.b[0][0] + q.b[1][0]) / 2, (q.b[0][1] + q.b[1][1]) / 2], sx = c1[0] - c0[0], sz = c1[1] - c0[1], sl = Math.hypot(sx, sz);
        for (const e of [[q.a[0], q.b[0]], [q.a[1], q.b[1]]]) { const ex = e[1][0] - e[0][0], ez = e[1][1] - e[0][1]; const ang = Math.acos(Math.max(-1, Math.min(1, (ex * sx + ez * sz) / ((Math.hypot(ex, ez) * sl) || 1)))) * 180 / Math.PI; worstAng = Math.max(worstAng, ang); }
        for (const s of [q.a, q.b]) { const w = Math.hypot(s[0][0] - s[1][0], s[0][1] - s[1][1]); wMin = Math.min(wMin, w); wMax = Math.max(wMax, w); }
        if (i > 0) { const p = r[i - 1]; if (q.q === p.q + 1) gap = Math.max(gap, Math.hypot(p.b[0][0] - q.a[0][0], p.b[0][1] - q.a[0][1]), Math.hypot(p.b[1][0] - q.a[1][0], p.b[1][1] - q.a[1][1])); else nStrips++; } });
      strips.push(nStrips); if (r.length > 1) { const hd = (q) => Math.atan2(q.b[0][0] - q.a[0][0], q.b[0][1] - q.a[0][1]) * 180 / Math.PI, h0 = hd(r[0]); for (const q of r) { const t = ((hd(q) - h0 + 540) % 360) - 180; turn = Math.max(turn, Math.abs(t)); } } });
    const b = { quads: B.rings.map((r) => r.length), worstEdgeDeg: +worstAng.toFixed(2), widthMin: +wMin.toFixed(3), widthMax: +wMax.toFixed(3), gapCm: +(gap * 100).toFixed(2), strips, pathTurnDeg: +turn.toFixed(0) };
    const d = { meshes: A.draws, materials: A.mats };
    const ok = a.quads.every((n) => n > 8) && a.devCm.every((v) => v < 3)
      && b.quads.every((n) => n > 8) && b.worstEdgeDeg < 10 && b.widthMin >= W * 0.9 && b.widthMax <= W * 1.1 && b.gapCm <= 5 && b.strips.every((n) => n === 1) && b.pathTurnDeg >= 10
      && d.meshes === 1 && d.materials === 1;
    return { pass: ok, measured: { a, b, d, quadW: W } };
  },
};
