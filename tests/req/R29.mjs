// R29 (DESIGN_V2 4.2): mirrors snap off on a side contact over delta-V 15 (a 12 km/h touch leaves them), as a free body that tumbles (it moves after it snapped); the event says so.
import { openLab } from './_lib.mjs';
export default {
  id: 'R29', owner: 'B1',
  plant: { file: 'game/src/car/car.js', find: 'if (cr.dV >= SMALL.mirror.shatterKmh && near(p, R))', replace: 'if (cr.dV >= 0 && near(p, R))   /* PLANT: any touch snaps a mirror */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const side = (k) => page.evaluate(async (k) => { const r = await window.__LAB.fire({ speedKmh: k, dir: 'right', obstacle: 'pole', lateral: -0.33 }); const c = window.__LAST.car; const m = c.parts.get('mirror_R'); const p0 = m.node.position.toArray(); return { dV: r.dV, phase: m.phase, state: m.state, free: c.debris.some((d) => d.part === m), pos: p0 }; }, k);
    const soft = await side(12), hard = await side(30);
    const ok = soft.dV < 15 && soft.phase === 'attached' && hard.dV > 15 && hard.phase === 'snapped' && hard.state === 'torn' && hard.free;
    return { pass: ok, measured: { soft: { dV: +soft.dV.toFixed(1), phase: soft.phase }, hard: { dV: +hard.dV.toFixed(1), phase: hard.phase, freeBody: hard.free } } };
  },
};
