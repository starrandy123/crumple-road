// R6: one hit never totals the car, and the wreck still drives. A 150 km/h head-on into the barrier, then the barrier is lifted and the gas is held 3 s.
import { openLab, call } from './_lib.mjs';
export default {
  id: 'R6', owner: 'P2',
  plant: { file: 'game/src/feel.js', find: 'maxLossPerHit: 45,', replace: 'maxLossPerHit: 999,   /* PLANT: a hit can remove all health */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const w = await call(page, 'wreck', 150);
    const ok = w.health > 0 && w.loss <= 45.0001 && !w.totaled && (w.v1 - w.v0) >= 10;
    return { pass: ok, measured: { engineHealth: +w.health.toFixed(1), lossThisHit: +w.loss.toFixed(1), totaled: w.totaled, speedBeforeKmh: +w.v0.toFixed(1), speedAfter3sKmh: +w.v1.toFixed(1), gainKmh: +(w.v1 - w.v0).toFixed(1) } };
  },
};
