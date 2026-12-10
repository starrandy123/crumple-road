// R1: the dent is where the hit was. A pole at the front-left, the front-right and the right door at 50 km/h.
import { openLab, fire, call } from './_lib.mjs';
export default {
  id: 'R1', owner: 'P2',
  plant: { file: 'game/src/car/car.js', find: 'const src = pts.map((p) => [p.x, p.y, p.z]);', replace: 'const src = pts.map((p) => [-p.x, p.y, p.z]);   // PLANT: mirror x' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const cases = [
      { name: 'front-left', spec: { speedKmh: 50, dir: 'front', obstacle: 'pole', lateral: -0.55 }, at: (sh) => [-0.55, 0.1, sh.min[2]] },
      { name: 'front-right', spec: { speedKmh: 50, dir: 'front', obstacle: 'pole', lateral: 0.55 }, at: (sh) => [0.55, 0.1, sh.min[2]] },
      { name: 'right-door', spec: { speedKmh: 50, dir: 'right', obstacle: 'pole', lateral: -0.33 }, at: (sh) => [0.873, 0.1, -0.33] },
    ];
    const measured = {}; let pass = true;
    for (const c of cases) {
      await fire(page, c.spec);
      const sh = await call(page, 'shell');
      const m = await call(page, 'locality', c.at(sh));
      const ok = m.distFromContactM <= 0.25 && m.meanFarM < 0.001 && m.maxDispM > 0.05;
      measured[c.name] = { maxDispM: +m.maxDispM.toFixed(3), distFromContactM: +m.distFromContactM.toFixed(3), meanBeyond2R_mm: +(m.meanFarM * 1000).toFixed(3), R: +m.R.toFixed(3), panel: m.panel, ok };
      pass = pass && ok;
    }
    // round 1: a wide wall shortens the front without stretching it: no triangle edge past 1.6x its rest length on any dented panel
    await fire(page, { speedKmh: 60, dir: 'front', obstacle: 'wall' });
    const st = await call(page, 'stretch');
    measured.wallStretch = { worstEdgeRatio: +st.worstEdgeRatio.toFixed(3), panel: String(st.panel).split('@')[0], ok: st.worstEdgeRatio <= 1.6 };
    pass = pass && measured.wallStretch.ok;
    return { pass, measured };
  },
};
