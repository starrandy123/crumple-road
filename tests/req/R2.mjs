// R2: a faster hit dents deeper. The ?crashtest=1 rig at 30, 60, 90 km/h into the barrier; crush read from the geometry; run twice.
import { DESIGN } from './_lib.mjs';
async function once(page, baseUrl) {
  await page.goto(baseUrl + '/pages/car/crashtest.html?manual=1&w=640&h=360&seed=7');
  await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
  return page.evaluate(() => { const v = window.__CRUMPLE_VIEW; v.stepN(260); return v.cars.map((c) => ({ crushM: c.measuredCrushM(), dV: c.crashes[0] ? c.crashes[0].dV : 0 })); });
}
export default {
  id: 'R2', owner: 'P2',
  plant: { file: 'game/src/car/crumple.js', find: 'Math.max(0, Math.min(capM, (dVkmh - C_.b0Kmh) / C_.b1KmhPerM))', replace: '0.4   /* PLANT: constant depth */' },
  async run({ baseUrl, page }) {
    const a = await once(page, baseUrl), b = await once(page, baseUrl);
    const [c30, c60, c90] = a.map((x) => x.crushM);
    const want = [[0.28, 0.06], [0.66, 0.08], [0.80, 0.02]];
    const within = a.map((x, i) => Math.abs(x.crushM - want[i][0]) <= want[i][1]);
    const strict = c30 < c60 && c60 < c90;
    const same = JSON.stringify(a) === JSON.stringify(b);
    return { pass: strict && within.every(Boolean) && same, measured: { crushCm: a.map((x) => +(x.crushM * 100).toFixed(1)), impactDVkmh: a.map((x) => +x.dV.toFixed(1)), within, strictlyIncreasing: strict, identicalOnSecondRun: same, want: want.map((w) => w[0] * 100) } };
  },
};
