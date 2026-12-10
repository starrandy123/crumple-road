// R49 (T2, 10 Dec): the car is planted and turns crisply, no wobble ("the driving handling needs polishing"). Driven by scripted inputs in the game on an empty road (tools/t2_lib.mjs, one 60 Hz step at a time):
// (a) 100 km/h, full steer: the yaw rate reaches 90 % of its steady value (the mean over 1.3-1.9 s) within 0.35 s of the input, overshoots it by under 25 %, and does not wobble (max-min over 0.6-1.6 s under 30 % of the mean);
// (b) the lane change at 100 km/h (full left 0.4 s, full right 0.4 s, centre): heading within 3 degrees of the start, peak slip angle under 6 degrees, yaw rate under 2 deg/s within 0.8 s of centring, all four wheels on the road throughout.
// Source of the bars: the lead's brief (T2_HANDLING_DRIFT.md); the reading of the reference is in research/HANDLING.md. Jolt's own tyre model is what is tuned (feel.js DRIVE.latFront/latRear/antiRoll).
// Plants: the anti-roll bars at stiffness 0 (the car wobbles on its springs), and the rear lateral grip flattened to 0.5 (the tail steps out).
import { openGame } from './_game.mjs';
import { runScen, LANE, STEER, stats } from '../../tools/t2_lib.mjs';
export default {
  id: 'R49', owner: 'T2',
  skipIf: async () => (/enabled: false/.test((await import('node:fs')).readFileSync(new URL('../../game/src/feel.js', import.meta.url), 'utf8').split('drift:')[1]?.slice(0, 40) || '') ? "handling not shipped (T4, 10 Dec): DRIVE.drift.enabled false, BODY.heroComLower 0, tractionControl false: the car stays as in T1's tested build; the work stays in the tree behind the switches" : null),
  plants: [
    { file: 'game/src/car/drive.js', find: 'ar.mStiffness = DRIVE.antiRoll;', replace: 'ar.mStiffness = 0;   /* PLANT: no anti-roll bars */' },
    { file: 'game/src/feel.js', find: 'latRear: [[0, 0], [3, 1.5], [20, 1.3]],', replace: 'latRear: [[0, 0], [3, 0.5], [20, 0.5]],   /* PLANT: the rear grip flattened */' },
  ],
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl, 'play=1&manual=1&touch=0');
    const s = stats.steer(await runScen(page, STEER(100)));
    const l = stats.lane(await runScen(page, LANE(100)));
    const a = s.riseS90 !== null && s.riseS90 <= 0.35 && s.overshootPct < 25 && s.wobblePct < 30;
    const b = Math.abs(l.endHeadingDeg) <= 3 && l.peakSlipDeg < 6 && l.settleAfterCentreS !== null && l.settleAfterCentreS <= 0.8 && l.minWheelsOn === 4;
    return { pass: a && b, measured: { steer100: s, lane100: l, a, b } };
  },
};
