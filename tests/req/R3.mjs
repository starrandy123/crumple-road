// B1 (DESIGN_V2 4.1): the hood folds in RIDGES now (two or more, never one crease) and its sheet stays sane: no vertex past the windshield's plane or into the cabin, the area and the worst edge inside bounds.
// (Superseded P2b: ONE rounded up-crease at every speed; peak rise 0.15 to 0.35 m at 60 km/h; the length the crease cannot take goes down into the engine bay (never a second tooth).
// Round 2 (superseded): three soft folds at 60 km/h, every rise capped at 0.25 m (area bound 20 % because rounding five creases shortens the sheet); the hood folds up and never balloons. Head-on at 60 km/h: the centre line keeps its length, the crease rises, nothing moves outward.
import { openLab, fire, call, DESIGN, countRidges } from './_lib.mjs';
export default {
  id: 'R3', owner: 'P2',
  plant: { file: 'game/src/car/crumple.js', find: 'if (f && crash.axial && Math.sign(crash.dir[2]) === f.hitSign) {', replace: 'if (false && f && crash.axial && Math.sign(crash.dir[2]) === f.hitSign) {   /* PLANT: a radial push instead of a fold */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await fire(page, { speedKmh: 60, dir: 'front', obstacle: 'wall' });
    const h = await call(page, 'hood');
    const ridges = countRidges(await call(page, 'hoodProfile'), 0.03);
    const ok = ridges.n >= 2 && h.maxRiseM >= 0.05 && h.maxRiseM <= 0.45 && h.outwardM <= 0.05;
    const sh = await call(page, 'hoodSheet', DESIGN.caps);
    const sheetOk = sh.areaChangePct < 35 && sh.pastWindshieldPlane === 0 && sh.cellMinDistM >= -1e-4 && sh.worstEdgeRatio <= 1.6;
    return { pass: ok && sheetOk, measured: { ridges: ridges.n, areaChangePct: +sh.areaChangePct.toFixed(2), worstHoodEdgeRatio: +sh.worstEdgeRatio.toFixed(3), pastWindshieldPlane: sh.pastWindshieldPlane, cellMinDistM: +sh.cellMinDistM.toFixed(4), lengthChangePct: +h.lengthChangePct.toFixed(2), maxRiseM: +h.maxRiseM.toFixed(3), outwardM: +h.outwardM.toFixed(3) } };
  },
};
