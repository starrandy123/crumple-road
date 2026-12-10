// R26 (DESIGN_V2 4.1): a dent's shape at a side hit has FOLDS, not one smooth bowl. A pole into the right door at 50 km/h: the door's outer skin along its length at mid height
// dents at least 0.1 m, and the curvature (second difference, 4 cm samples, changes under 1 cm ignored) changes sign at least 8 times inside the dent. A cosine bowl changes twice.
import { openLab, fire, call, signChanges } from './_lib.mjs';
export default {
  id: 'R26', owner: 'B1',
  plant: { file: 'game/src/car/crumple.js', find: 'out[0] = dx + K.noiseAmp * n(0);', replace: 'out[0] = 0 * dx;   /* PLANT: a smooth bowl, no folds, no noise */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await fire(page, { speedKmh: 50, dir: 'right', obstacle: 'pole', lateral: -0.65 });
    const d = await call(page, 'doorProfile');
    const rest = Math.max(...d.line.map((p) => p[1]));
    const inDent = d.line.filter((p) => rest - p[1] > 0.01);
    const changes = signChanges(inDent.length ? d.line.slice(d.line.findIndex((p) => rest - p[1] > 0.01), d.line.length - [...d.line].reverse().findIndex((p) => rest - p[1] > 0.01)) : d.line, 0.01);
    const depth = rest - Math.min(...d.line.map((p) => p[1]));
    return { pass: depth >= 0.1 && changes >= 8, measured: { door: d.door, depthM: +depth.toFixed(3), curvatureSignChanges: changes, dentSamples: inDent.length } };
  },
};
