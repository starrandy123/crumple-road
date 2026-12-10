// R5: a part comes off only after a hard hit. 20 and 35 km/h leave bumpers, doors, hood and wheels on; 90 km/h tears the front bumper and hood; only parts past their tear depth go.
import { openLab, fire, DESIGN } from './_lib.mjs';
export default {
  id: 'R5', owner: 'P2',
  plant: { file: 'game/src/car/car.js', find: 'if (p.depth >= cfg.tear) {', replace: 'if (p.depth > 0) {   /* PLANT: tear at any depth over 0 */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const measured = {}; let pass = true;
    for (const kmh of [20, 35]) {
      const r = await fire(page, { speedKmh: kmh, dir: 'front', obstacle: 'wall' });
      const ok = Object.keys(r.torn.torn).length === 0 && r.torn.freeBodies === 0 && r.torn.wheelsOff === 0;
      measured['at' + kmh] = { torn: Object.keys(r.torn.torn), freeBodies: r.torn.freeBodies, wheelsOff: r.torn.wheelsOff, ok }; pass = pass && ok;
    }
    const r = await fire(page, { speedKmh: 90, dir: 'front', obstacle: 'wall' });
    const names = Object.keys(r.torn.torn);
    const hardOk = names.includes('bumper_F') && names.includes('hood');
    const depthOk = names.every((n) => r.torn.torn[n] >= (DESIGN.tear[n] ?? 0) - 1e-6);
    measured.at90 = { torn: r.torn.torn, requiredTear: Object.fromEntries(names.map((n) => [n, DESIGN.tear[n]])), hardOk, depthOk }; pass = pass && hardOk && depthOk;
    return { pass, measured };
  },
};
