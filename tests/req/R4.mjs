// R4: a dent never gets into the cabin. 90, 120, 150 km/h into a pole on every side; the passenger cell is built here from the REST
// shell and the design's caps (front 0.80, doors 0.22, roof 0.25, rear 0.70), not from the car code.
import { openLab, fire, call, DESIGN } from './_lib.mjs';
export default {
  id: 'R4', owner: 'P2',
  plant: { file: 'game/src/feel.js', find: 'capFront: 0.80, capRear: 0.70, capSide: 0.22, capRoof: 0.25,', replace: 'capFront: 1.60, capRear: 1.40, capSide: 0.60, capRoof: 0.50,   /* PLANT: the clamp is gone */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const rows = []; let worst = Infinity;
    for (const dir of ['front', 'rear', 'left', 'right']) for (const speedKmh of [90, 120, 150]) {
      await fire(page, { speedKmh, dir, obstacle: 'pole', lateral: (dir === 'left' || dir === 'right') ? -0.33 : 0 });
      const c = await call(page, 'cell', DESIGN.caps);
      rows.push({ dir, speedKmh, minDistM: +c.minDistM.toFixed(4), damaged: c.damagedVertices }); worst = Math.min(worst, c.minDistM);
    }
    return { pass: worst >= -1e-4, measured: { worstMinDistM: +worst.toFixed(4), rows } };
  },
};
