export async function openLab(page, baseUrl) { await page.goto(baseUrl + '/pages/car/lab.html'); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 }); }
export const fire = (page, spec) => page.evaluate((s) => window.__LAB.fire(s), spec);
export const call = (page, name, ...args) => page.evaluate(([n, a]) => window.__LAB[n](...a), [name, args]);
// The design's numbers, written here on purpose: a test reads the DESIGN, never the code under test (DESIGN.md 5.2, 5.3)
export const DESIGN = {
  caps: { front: 0.80, side: 0.22, roof: 0.25, rear: 0.70 },
  tear: { bumper_F: 0.30, bumper_R: 0.30, hood: 0.72, trunk: 0.65, door_FL: 0.22, door_FR: 0.22, door_RL: 0.22, door_RR: 0.22 },
  campbell: (dV) => Math.max(0, (dV - 8) / 79),
};
// B1 (DESIGN_V2 4.1): ridges on a profile. A 3-point median first (a hole in the tessellation is not a ridge), then the interior local maxima whose prominence is at least `prom` metres.
export function countRidges(profile, prom = 0.03) {
  const y = profile.map((p, i) => { const a = [profile[Math.max(0, i - 1)][1], p[1], profile[Math.min(profile.length - 1, i + 1)][1]].sort((u, v) => u - v); return a[1]; });
  let n = 0; const at = [];
  for (let i = 2; i < y.length - 2; i++) {
    if (!(y[i] >= y[i - 1] && y[i] >= y[i + 1] && y[i] > y[i - 2] && y[i] > y[i + 2])) continue;
    let l = y[i], j = i - 1; while (j >= 0 && y[j] <= y[i]) { l = Math.min(l, y[j]); j--; }
    let r = y[i], k = i + 1; while (k < y.length && y[k] <= y[i]) { r = Math.min(r, y[k]); k++; }
    if (y[i] - Math.max(l, r) >= prom && !(at.length && Math.abs(profile[i][0] - at[at.length - 1]) < 0.08)) { n++; at.push(+profile[i][0].toFixed(2)); }
  }
  return { n, at };
}
// B1: sign changes of the second difference of a line (tol: a change smaller than this is not a bend)
export function signChanges(line, tol) {
  const x = line.map((p) => p[1]), d2 = []; for (let i = 1; i < x.length - 1; i++) d2.push(x[i - 1] - 2 * x[i] + x[i + 1]);
  const sg = d2.map((v) => (v > tol ? 1 : v < -tol ? -1 : 0)).filter(Boolean);
  let n = 0; for (let i = 1; i < sg.length; i++) if (sg[i] !== sg[i - 1]) n++; return n;
}
