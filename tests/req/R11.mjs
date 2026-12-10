// R11 (P3): the traffic and the road behave like a highway. SEAMS shape: { id, owner, plant, run }.
import { fileURLToPath } from 'node:url';
const stub = fileURLToPath(new URL('../world/stub_car.js', import.meta.url));
export default {
  id: 'R11', owner: 'P3',
  // "Freeze traffic": vehicles stop advancing along their lane.
  plant: { file: 'game/src/traffic/index.js', find: 'v.pos.z += L.dir * (v.speedKmh / 3.6) * dt;', replace: 'v.pos.z += 0;' },
  async run({ baseUrl, page }) {
    await page.goto(`${baseUrl}/pages/world/index.html?test=r11&seed=1&stub=${encodeURIComponent(stub)}`);
    await page.waitForFunction(() => window.__READY, null, { timeout: 180000 });
    const R = await page.evaluate(() => window.__R11);
    const within = (m, c, t) => Math.abs(m - c) <= t;
    const [oncA, oncB, rc, right] = R.spd;
    const checks = {
      rightLane80: within(right.mean, 80, 5) && right.min > 75 && right.max < 85,
      rightCentre95: within(rc.mean, 95, 5) && rc.min > 90 && rc.max < 100,
      oncoming85to95: oncA.mean >= 85 && oncA.mean <= 95 && oncB.mean >= 85 && oncB.mean <= 95,
      about14Ahead: R.countMin >= 10 && R.countMax <= 18,
      noSpawnWithin300: R.minSpawnDistM === null || R.minSpawnDistM >= 300,
      spawnedSome: R.spawns > 5,
      hitBecomesDynamicAndSlows: !!(R.hitInfo && R.hitInfo.becameDynamic && R.hitInfo.slowedBelowLane),
    };
    return { pass: Object.values(checks).every(Boolean), measured: { checks, ...R } };
  },
};
