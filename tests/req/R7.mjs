// R7: a bent wheel pulls the steering. Front-left wheel bent 15 degrees, zero steering at 100 km/h for 2 s: the heading drifts at least 1 degree toward the bent side; straight, under 0.2 degree.
import { openLab, call } from './_lib.mjs';
export default {
  id: 'R7', owner: 'P2',
  plant: { file: 'game/src/car/drive.js', find: 'p += WHEEL.steerPullRadPerDeg * w.bend * (Math.sign(w.hub.x) || 1);', replace: 'p += 0;   /* PLANT: bend ignored by the steering */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const bent = await call(page, 'heading', 15, -1), straight = await call(page, 'heading', 0, -1);
    const ok = bent.driftTowardSideDeg >= 1 && Math.abs(straight.driftTowardSideDeg) < 0.2;
    return { pass: ok, measured: { bent15DriftTowardLeftDeg: +bent.driftTowardSideDeg.toFixed(2), straightDriftDeg: +straight.driftTowardSideDeg.toFixed(3), speedKmh: +bent.speed.toFixed(1) } };
  },
};
