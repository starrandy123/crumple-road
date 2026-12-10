// R36 (B1 round 1, the windshield crack): the crack starts at the point of the glass NEAREST the hit, not at the pane's middle: a 30 km/h offset hit at the front-right corner (a pole at 0.7 m) cracks the
// windshield with ONE origin that is nearer the hit than the pane's centre is, on the hit's side and at least 15 cm off the pane's middle (in the pane's plane); a second, left-corner hit adds a SECOND origin on the other side.
import { openLab, fire, call } from './_lib.mjs';
export default {
  id: 'R36', owner: 'B1',
  plant: { file: 'game/src/car/car.js', find: 'cr.cracked = true; this._crackOrigin(p, cr);', replace: 'cr.cracked = true; if (p.crack.uCrackN.value === 0) { p.crack.uCrackCenter.value.copy(p.bounds.getCenter(new THREE.Vector3()).sub(p.pivot)); p.crack.uCrackO.value[0].set(0, 0, 1); p.crack.uCrackN.value = 1; }   /* PLANT: always at the middle */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await fire(page, { speedKmh: 30, dir: 'front', obstacle: 'pole', lateral: 0.7 });
    const a = await call(page, 'crackInfo');
    const one = a.n === 1 && a.distOriginToHit[0] < a.distCentreToHit && Math.sign(a.origins[0][0]) === Math.sign(a.hitInPlane[0]) && Math.abs(a.origins[0][0]) >= 0.15;
    // a second hit (the other corner) on the same car: the lab fires a fresh car, so drive two crashes through one: fire the left pole 0.6 s later on the same car
    const b = await page.evaluate(async () => { const c = window.__LAST.car; const { p, q } = c.handle.pose(); const V = c.object3d.position.constructor, Q = c.object3d.quaternion.constructor.prototype.constructor; const qq = new Q(q[0], q[1], q[2], q[3]); const w = new V(-0.7, 0.3, -2.1).applyQuaternion(qq).add(new V(p[0], p[1], p[2])).toArray(); const nn = new V(0, 0, -1).applyQuaternion(qq).toArray(); c.time += 1.0; c._hit({ bodyA: c.handle, bodyB: { kind: 'barrier' }, point: w, points: [w], normal: nn, dVkmh: 35, dVkmhB: 0, impulse: 14000 }); return window.__LAB.crackInfo(); });
    const two = b.n === 2 && Math.hypot(b.origins[0][0] - b.origins[1][0], b.origins[0][1] - b.origins[1][1]) > 0.3;
    return { pass: one && two, measured: { firstHit: { origins: a.n, distOriginToHit: +a.distOriginToHit[0].toFixed(2), distCentreToHit: +a.distCentreToHit.toFixed(2) }, secondHit: { origins: b.n, apart: b.n === 2 ? +Math.hypot(b.origins[0][0] - b.origins[1][0], b.origins[0][1] - b.origins[1][1]).toFixed(2) : null } } };
  },
};
