// R23 (a car that leaves the road is set back, P5's walk): (a) gas + steer right held at top speed into the rail for 10 s: x stays inside +-10.5;
// (b) the car placed past the rail and on its side through the physics API: back in a lane, upright, play going on, within 2 s (off the road) and 4.5 s (on its side, inside the rails).
import { openGame } from './_game.mjs';
export const run = (ctx) => def.run(ctx);
const def = {
  id: 'R23', owner: 'P4',
  plant: { file: 'game/src/game/game.js', find: "const ids = [phys.addStaticBox(c)];\n    if (c.kind === 'rail') {", replace: "const ids = []; if (c.kind !== 'rail') ids.push(phys.addStaticBox(c));\n    if (false) {   /* PLANT: the rail's collider removed */" },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl, 'play=1&manual=1&touch=0&seed=2');
    const a = await page.evaluate(() => { const G = window.__GAME; G.ui.input.scripted = { steer: 1, gas: true, brake: false }; let maxX = 0, minY = 9;
      for (let i = 0; i < 600; i++) { G.frame(1 / 60, false); const p = G.hero.handle.pose().p; maxX = Math.max(maxX, Math.abs(p[0])); minY = Math.min(minY, p[1]); if (G.S.mode !== 'play') G.advanceUntil(() => G.S.mode === 'play' || G.S.mode === 'totaled', 8); if (G.S.mode === 'totaled') break; }
      return { maxX: +maxX.toFixed(2), minY: +minY.toFixed(2), mode: G.S.mode, recoveries: G.S.recoveries }; });
    const place = (x, y, onSide) => page.evaluate(([x, y, onSide]) => { const G = window.__GAME; G.freshCar(); G.ui.input.scripted = { steer: 0, gas: false, brake: false }; G.advance(0.3); const h = G.hero.handle, p = h.pose().p; const s = Math.SQRT1_2;
      h.setPose([x, y, p[2]], onSide ? [0, 0, s, s] : [0, 0, 0, 1]); h.setVelocity([0, 0, -20]); G.hero.handle.body && 0;
      const t0 = G.S.wall; const up = () => { const q = h.pose().q; return 1 - 2 * (q[0] * q[0] + q[2] * q[2]); };
      const ok = G.advanceUntil(() => { const q = h.pose(), px = q.p[0]; return G.S.recoveries > 0 && Math.abs(px) < 7 && up() > 0.8 && G.S.mode === 'play'; }, 8);
      const dt = G.S.wall - t0; return { ok, seconds: +dt.toFixed(2), recoveries: G.S.recoveries, x: +h.pose().p[0].toFixed(2), up: +up().toFixed(2), mode: G.S.mode }; }, [x, y, onSide]);
    const off = await place(40, 3, true), side = await place(3, 0.5, true);
    const pass = a.maxX <= 10.5 && a.minY > -1 && off.ok && off.seconds <= 2.0 && side.ok && side.seconds <= 4.5 && off.mode === 'play' && side.mode === 'play';
    return { pass, measured: { rail: a, offRoad: off, onSide: side } };
  },
};
export default def;
