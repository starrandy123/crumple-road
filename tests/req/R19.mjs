// R19 (P2b): a bent wheel SHOWS. A front wheel bent 15 degrees must lean (camber) by at least 12 degrees as seen from the chase camera behind the car,
// and toe in or out by at least 9 degrees seen from above; an unbent wheel stays upright and straight. Measured on the wheel's own axes in the page.
export default {
  id: 'R19', owner: 'P2',
  plant: { file: 'game/src/car/car.js', find: 'w.pivot.rotation.set(0, w.bend * r * 0.8 * (w.bendSide || side), -w.bend * r * 1.0 * side);', replace: 'w.pivot.rotation.set(0, w.bend * r * 0.5 * (w.bendSide || side), -w.bend * r * 0.7 * side);   /* PLANT: the old, hardly visible bend */' },
  async run({ baseUrl, page }) {
    await page.goto(baseUrl + '/pages/car/drive.html?manual=1&w=720&h=405');
    await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const m = await page.evaluate(() => {
      const D = window.__DRIVE, V = D.cam.position.constructor;
      for (let i = 0; i < 20; i++) D.step();
      D.chase(); D.cam.updateMatrixWorld(true);
      const read = (bend) => {
        const w = D.hero.wheels[1]; w.bend = bend; w.bendSide = Math.sign(w.hub.x) || 1; w.steerVisual = 0; D.hero._wheelVisuals(); D.hero.object3d.updateMatrixWorld(true);
        const at = (x, y, z) => w.pivot.localToWorld(new V(x, y, z));
        const proj = (p) => p.clone().project(D.cam);
        // camber on screen from behind: the wheel's up axis (bottom to top of the tyre) in the camera's view
        const top = proj(at(0, 0.3, 0)), bot = proj(at(0, -0.3, 0));
        const camber = Math.abs(Math.atan2((top.x - bot.x) * D.cam.aspect, top.y - bot.y)) * 180 / Math.PI;
        // toe seen from above: the wheel's forward axis against the car's own Z, in the x-z plane
        const f = at(0, 0, -0.3), b = at(0, 0, 0.3);
        const toe = Math.abs(Math.atan2(f.x - b.x, f.z - b.z)) * 180 / Math.PI;
        const toe0 = toe > 90 ? 180 - toe : toe;
        return { camberDeg: +camber.toFixed(2), toeDeg: +toe0.toFixed(2) };
      };
      return { straight: read(0), bent15: read(15) };
    });
    const pass = m.straight.camberDeg < 2 && m.straight.toeDeg < 2 && m.bent15.camberDeg >= 12 && m.bent15.toeDeg >= 9;
    return { pass, measured: m };
  },
};
