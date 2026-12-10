// R30 (DESIGN_V2 4.1, the patch): a hit writes a PATCH. After the 60 km/h truck hit, no vertex of the rear bumper or the trunk holds any amount of the crumpled copy, and the hit's own CPU time
// (the dent growth and the patch normals, on a phone profile: CPU throttled 4x) stays under the budget: no geometry step over 8 ms and the whole hit under 600 ms (measured, reported).
import { openLab } from './_lib.mjs';
export default {
  id: 'R30', owner: 'B1',
  plant: { file: 'game/src/car/crumple.js', find: 'return CRUMPLE.radiusBase + CRUMPLE.radiusPerKmh * dV; }', replace: 'return 99; }   /* PLANT: the whole car crumples */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (let i = 0; i < 2; i++) await page.evaluate(() => window.__LAB.truckHit({ kmh: 60 }));   // warm the JIT, as the game's second hit would find it
    const runs = []; for (let i = 0; i < 3; i++) runs.push(await page.evaluate(() => window.__LAB.truckHit({ kmh: 60 })));
    runs.sort((x, y) => x.perf.worstStepMs - y.perf.worstStepMs); const r = runs[1];   // the median of three
    const am = await page.evaluate(() => window.__LAB.amounts());
    const far = am.bumper_R[0] + am.trunk[0];
    const ok = far === 0 && am.hood[0] > 1000 && r.perf.worstStepMs <= 8 && r.perf.hitMs <= 600;
    return { pass: ok, measured: { farVerticesWithAmount: far, hoodVerticesWithAmount: am.hood[0], phone4x: { hitMs: +r.perf.hitMs.toFixed(0), units: Math.round(r.perf.units), steps: r.perf.steps, worstStepMs: +r.perf.worstStepMs.toFixed(0) } } };
  },
};
