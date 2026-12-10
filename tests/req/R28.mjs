// R28 (DESIGN_V2 4.2): a door SPRINGS a hand's width on its hinge (0.10 to 0.30 rad: 9 to 27 cm at the free edge of a 0.9 m door) when the frame crush passes 0.30 m, not before 0.15 s after contact,
// and then swings with the motion (its angle moves by at least 0.02 rad in the next second before it settles). A 20 km/h tap (crush under 0.30 m) leaves it shut.
import { openLab } from './_lib.mjs';
export default {
  id: 'R28', owner: 'B1',
  plant: { file: 'game/src/car/car.js', find: 'p.spring = SPRING.angle; p.springT = this.time; p.swingF = 1;', replace: 'p.spring = 0; p.springT = this.time; p.swingF = 1;   /* PLANT: the door does not spring */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const r = await page.evaluate(() => window.__LAB.truckHit({ kmh: 60 }));
    const sp = r.events.find((e) => e.part === 'door_FL' && e.to === 'sprung');
    const log = r.doorLog, tS = sp ? sp.t : Infinity;
    const settled = log[log.length - 1][1];
    const window1 = log.filter(([t]) => t >= tS && t <= tS + 1);
    const swing = window1.length ? Math.max(...window1.map((p) => p[1])) - Math.min(...window1.map((p) => p[1])) : 0;
    const early = log.filter(([t]) => t < r.t0 + 0.15).every(([, a]) => a < 0.01);
    const soft = await page.evaluate(() => window.__LAB.truckHit({ kmh: 20 }));
    const shut = soft.doorLog[soft.doorLog.length - 1][1] < 0.02;
    const ok = !!sp && sp.t - r.t0 >= 0.15 - 1e-6 && settled >= 0.10 && settled <= 0.30 && swing >= 0.02 && early && shut;
    return { pass: ok, measured: { sprungAfterS: sp ? +(sp.t - r.t0).toFixed(3) : null, settledRad: +settled.toFixed(3), swingRad: +swing.toFixed(3), shutBefore015s: early, softTapDoorRad: +soft.doorLog[soft.doorLog.length - 1][1].toFixed(3) } };
  },
};
