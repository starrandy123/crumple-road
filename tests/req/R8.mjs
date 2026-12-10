// R8: the same crash replays the same. Same seed and the same inputs twice, 600 steps at 60 Hz through a head-on crash: the car pose and every dent vertex match; a different seed differs.
import { openLab, call } from './_lib.mjs';
export default {
  id: 'R8', owner: 'P2',
  plant: { file: 'game/src/car/physics.js', find: 'ji.Step(STEP, 1);', replace: 'ji.Step(STEP * (1 + 0.002 * Math.random()), 1);   /* PLANT: a variable timestep */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const a = await call(page, 'replay', 5), b = await call(page, 'replay', 5), c = await call(page, 'replay', 6);
    const poseMax = Math.max(...a.pose.map((v, i) => Math.abs(v - b.pose[i])));
    const ok = a.hash === b.hash && poseMax <= 1e-4 && c.hash !== a.hash;
    return { pass: ok, measured: { sameSeedHashEqual: a.hash === b.hash, poseMaxDiffM: poseMax, differentSeedDiffers: c.hash !== a.hash, crushM: +a.dents.toFixed(3) } };
  },
};
