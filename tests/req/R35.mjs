// R35 (B1 round 1): seams must not tear. For every dentable part that has not torn, every pair of vertices within 1 mm at rest is within 1 mm after the hit (1.25 mm where the cabin clamp's own 1 mm stand-off meets a pair), at full crumple: the 60 km/h truck hit
// (the whole front) and a 45 km/h offset pole hit (the arch and fender), the paint and the underbody together.
import { openLab, fire, call } from './_lib.mjs';
export default {
  id: 'R35', owner: 'B1',
  plant: { file: 'game/src/car/car.js', find: "if (!m.cavity && this.model.key === 'hero_v2') this._clearTyres(rest, d, i);", replace: '/* PLANT: the tyre crosses the fender */' },   // W1 4b (the seam plant below was the original; seams stay checked in the same run)
  plantSeams: { file: 'game/src/car/car.js', find: 'const v = g.mem[q], i = v * 3;', replace: 'const v = g.mem[q], i = v * 3; if (q > g.start[gi]) continue;' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await page.evaluate(() => window.__LAB.truckHit({ kmh: 60 })); const a = await call(page, 'seams');
    await fire(page, { speedKmh: 45, dir: 'front', obstacle: 'pole', lateral: 0.7 }); const b = await call(page, 'seams');
    // W1 4b: the 45 km/h pole hit pushes a wheel into its arch (hero_v2): no vertex of the skin stays inside the tyre's cylinder
    await fire(page, { speedKmh: 90, dir: 'front', obstacle: 'wall' }); const ty = await call(page, 'tyreIntrusion');
    return { pass: ty.pushedWheels >= 1 && ty.inside === 0 && a.pairs > 1000 && b.pairs > 1000 && a.bad === 0 && b.bad === 0, measured: { tyre: ty, truck: { pairs: a.pairs, torn: a.bad, worstGapMm: +(a.worstGapM * 1000).toFixed(2), tornPartsSkipped: a.tornSkipped }, pole: { pairs: b.pairs, torn: b.bad, worstGapMm: +(b.worstGapM * 1000).toFixed(2) } } };
  },
};
