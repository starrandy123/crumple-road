// R32 (B1 round 1, the impact freeze): the 60 km/h truck hit on a phone profile (CPU throttled 4x): the median of three hits' WORST whole step (the physics step and the car's update, geometry included) stays
// under 8 ms, and the dent still lands within 2 s of the impact (the job is sliced, not dropped). The old path wrote the whole hit in one step (148 ms).
import { openLab } from './_lib.mjs';
export default {
  id: 'R32', owner: 'B1',
  plant: { file: 'game/src/feel.js', find: 'worker: true', replace: 'worker: false   /* PLANT: the whole hit on the main thread */' },   // T1: the geometry runs in a Web Worker (R44 holds the timing)
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (let i = 0; i < 2; i++) await page.evaluate(() => window.__LAB.truckHit({ kmh: 60, worker: true }));   // warm the JIT, as the game's second hit would find it
    // three measured hits; the median of their worst steps (one stray garbage-collection pause is the browser's, not the hit's)
    const runs = []; for (let i = 0; i < 3; i++) runs.push(await page.evaluate(() => window.__LAB.truckHit({ kmh: 60, worker: true })));
    runs.sort((x, y) => x.worstStepMs - y.worstStepMs); const r = runs[1];
    const lat = await page.evaluate(async () => { const r = await window.__LAB.truckHit({ kmh: 60, afterS: 2.0, worker: true }); return { settled: window.__LAST.car.settling === false, crushM: window.__LAST.car.measuredCrushM() }; });
    const ok = r.worstStepMs < 8 && r.settled && lat.settled && lat.crushM > 0.5;
    return { pass: ok, measured: { phone4x: { worstWholeStepMs: +r.worstStepMs.toFixed(1), geometryWorstStepMs: +r.perf.worstStepMs.toFixed(1), geometryTotalMs: +r.perf.hitMs.toFixed(0), jobSteps: r.perf.steps }, settledWithin2s: lat.settled, crushAt2s: +lat.crushM.toFixed(2) } };
  },
};
