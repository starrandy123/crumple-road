// R40 (G1): torn pieces do not fall through cars like ghosts. (a) a bumper torn by the corner hit (front, 0.8 m off centre, 60 km/h) and doors torn by a side hit (50 km/h; no mirror tears in any side hit the lab fires) come to rest after 2 s
// with no debris centre inside the car's collider; (b) a part dropped from 1 m above the hood rests on the car, not under it; (c) a traffic car driven into a lying bumper pushes it.
// The planted FAIL is the old pair filter (a moving body and debris never collide).
import { openLab } from './_lib.mjs';
export default {
  id: 'R40', owner: 'G1',
  plant: { file: 'game/src/car/physics.js', find: 'pairFilter.EnableCollision(L_MOVING, L_DEBRIS);', replace: '/* PLANT: the old pair filter, debris never meets a car */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const out = {};
    for (const [name, spec] of [['corner', { speedKmh: 60, dir: 'front', obstacle: 'wall', lateral: 0.8, steps: 150, drive: true }], ['side', { speedKmh: 50, dir: 'right', obstacle: 'wall', lateral: -0.6, steps: 150, drive: true }]]) {
      out[name] = await page.evaluate(async (sp) => {
        await window.__LAB.fire(sp); const { car, phys } = window.__LAST;
        const torn = Object.entries(car.damage.parts).filter(([n, p]) => p.state === 'torn' || p.state === 'snapped').map(([n]) => n);
        const free = car.debris.filter((d) => !d.handle.attached);   // H2: a part still held by its joints is part of the car, not debris
        const parts = free.map((d) => d.part.name);
        const inside = free.filter((d) => { const c = d.handle.body.GetPosition(); return phys.pointInside(car.handle, [c.GetX(), c.GetY(), c.GetZ()], 0.02); }).length;
        return { torn, parts, debris: free.length, inside, released: free.filter((d) => !d.handle.owner).length };
      }, spec);
    }
    // (b) + (c): a still world
    out.drop = await page.evaluate(async () => {
      await window.__LAB.fire({ speedKmh: 0, dir: 'front', obstacle: 'none', steps: 60 }); const { car, phys } = window.__LAST;
      const hp = car.handle.pose().p; const top = car.shell.max.y;
      const h = phys.addDebris({ center: [0, 0, 0], half: [0.25, 0.04, 0.2], mass: 8, position: [hp[0], 1.0 + top, hp[2] - 0.8], quat: [0, 0, 0, 1], velocity: [0, 0, 0], angular: [0, 0, 0] });
      for (let i = 0; i < 150; i++) { phys.step(); car.update(); }
      const c = h.body.GetPosition(); const y = c.GetY();
      return { y: +y.toFixed(3), carTopM: +(hp[1] + top).toFixed(3), inside: phys.pointInside(car.handle, [c.GetX(), y, c.GetZ()], 0.02), carY: +hp[1].toFixed(3) };
    });
    out.push = await page.evaluate(async () => {
      await window.__LAB.fire({ speedKmh: 0, dir: 'front', obstacle: 'none', steps: 5 }); const { car, phys } = window.__LAST;
      phys.addStaticBox({ center: [30, -1, 0], half: [100, 1, 100], kind: 'road', friction: 0.8 });
      const h = phys.addDebris({ center: [0, 0, 0], half: [0.4, 0.07, 0.15], mass: 8, position: [30, 0.1, -12], quat: [0, 0, 0, 1], velocity: [0, 0, 0], angular: [0, 0, 0] });
      const t = phys.addKinematicVehicle({ object3d: { position: { x: 30, y: 0.8, z: -2 }, userData: {} }, half: [0.9, 0.7, 2.2], mass: 1500, kind: 'saloon' });
      for (let i = 0; i < 240; i++) { t.setPose({ x: 30, y: 0.8, z: -2 - i * 0.05 }, { x: 0, y: 0, z: 0, w: 1 }); phys.step(); }
      const c = h.body.GetPosition(); return { z: +c.GetZ().toFixed(2), x: +c.GetX().toFixed(2), vehicleZ: +(-2 - 239 * 0.05).toFixed(2) };
    });
    const a = out.corner, b = out.side, d = out.drop, p = out.push;
    const ok = a.torn.some((n) => /bumper/.test(n)) && a.debris > 0 && a.inside === 0 && b.torn.some((n) => /door/.test(n)) && b.debris > 0 && b.inside === 0
      && !d.inside && d.y > d.carTopM - 0.12 && p.z < -12.3;
    return { pass: ok, measured: out };
  },
};
