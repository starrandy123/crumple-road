// R27 (DESIGN_V2 4.2, the parts let go): the hero at 60 km/h into the tail of the box truck. Both headlights are SMASHED, the front bumper HANGS (then tears), a door is SPRUNG, the windshield is
// CRACKED, the hood's latch is POPPED; every state change is one event { part, from, to, cost, t } in car.events (type 'state'), listed in time order, and the headlights go before any door sprang.
import { openLab } from './_lib.mjs';
export default {
  id: 'R27', owner: 'B1',
  plant: { file: 'game/src/car/car.js', find: 'if (cr.dV >= SMALL.light.shatterKmh && near(p, R))', replace: 'if (cr.dV >= 999 && near(p, R))   /* PLANT: no lamp ever smashes */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const r = await page.evaluate(() => window.__LAB.truckHit({ kmh: 60 }));
    const ev = r.events, to = (part, state) => ev.find((e) => e.part === part && e.to === state);
    const shape = ev.every((e) => typeof e.part === 'string' && typeof e.from === 'string' && typeof e.to === 'string' && typeof e.cost === 'number' && e.cost >= 0 && typeof e.t === 'number');
    const sorted = ev.every((e, i) => i === 0 || ev[i - 1].t <= e.t);
    const lights = to('light_FL', 'smashed') && to('light_FR', 'smashed');
    const bumper = to('bumper_F', 'hanging') && (r.phases.bumper_F === 'hanging' || r.phases.bumper_F === 'torn');
    const door = ev.find((e) => /^door_/.test(e.part) && e.to === 'sprung');
    const windshield = to('glass_front', 'cracked');
    const hood = to('hood', 'popped');
    const order = lights && door && Math.min(lights.t, to('light_FR', 'smashed').t) <= door.t;
    const ok = shape && sorted && lights && bumper && door && windshield && hood && order;
    return { pass: !!ok, measured: { dVkmh: +r.dV.toFixed(1), crushM: +r.crushM.toFixed(2), shape, sorted, order: !!order, events: ev.map((e) => `${e.part}:${e.from}>${e.to}@${(e.t - r.t0).toFixed(2)}s $${e.cost}`) } };
  },
};
