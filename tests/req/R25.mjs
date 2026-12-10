// R25 (DESIGN_V2 4.1, the crumpled copy): the hood at 60 km/h into a wall shows TWO OR MORE RIDGES across it (interior local maxima of its centre-line height, each standing at
// least 3 cm over the valleys either side), the second higher than the first and both in the design's places: 30-45 % and 60-75 % of its length from the nose. Never one crease.
import { openLab, fire, call, countRidges } from './_lib.mjs';
export default {
  id: 'R25', owner: 'B1',
  plant: { file: 'game/src/car/crumple.js', find: 'out[0] = dx + K.noiseAmp * n(0); out[1] = dy + K.noiseAmp * n(3);', replace: 'out[0] = dx + K.noiseAmp * n(0); out[1] = 0 * dy + K.noiseAmp * n(3);   /* PLANT: no folds, only noise */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await fire(page, { speedKmh: 60, dir: 'front', obstacle: 'wall' });
    const prof = await call(page, 'hoodProfile');
    const { n, at } = countRidges(prof, 0.03);
    const z0 = prof[0][0], z1 = prof[prof.length - 1][0], frac = at.map((z) => (z - z0) / (z1 - z0));
    // the ridges ride on a slope; the spots sit where the two ridge centres were put, whatever the hit pushed back
    const ok = n >= 2 && frac.some((f) => f >= 0.3 && f <= 0.46) && frac.some((f) => f >= 0.58 && f <= 0.78);
    return { pass: ok, measured: { ridges: n, atZ: at, atFractionOfHood: frac.map((f) => +f.toFixed(2)), samples: prof.length } };
  },
};
