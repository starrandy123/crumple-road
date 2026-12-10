// R42 (RV): a reverse gear, by REAL input (keys pressed on the page, never a game function). After the 35 km/h corner hit into a parked box truck: (a) holding the brake (S) from rest backs the car at least 3 m within 3 s;
// (b) then gas (W) takes it forward again; (c) on open road at 30 km/h the brake (S) slows it and it never goes backward before it has stopped. Plant: the old drive with no reverse.
import { openGame } from './_game.mjs';
export default {
  id: 'R42', owner: 'RV',
  plant: { file: 'game/src/car/drive.js', find: 'if (sp > flip) br = 1; else if (sp > -DRIVE.reverseMaxKmh * pw) fwd = -DRIVE.reverseThrottle; else br = 1;', replace: 'br = 1;   /* PLANT: no reverse */' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    const out = {};
    // the corner hit: the hero at 35 km/h into the tail of a parked box truck, 0.55 m of its width overlapping (as the I1 film)
    await page.evaluate(() => {
      const G = window.__GAME; G.startPlay(); G.ui.input.scripted = { steer: 0, gas: false, brake: false };
      const hp = G.hero.handle.pose().p, fam = G.family, t = fam.makeTraffic('boxtruck', '#E6E6E2'); G.scene.add(t.object3d);
      const V = G.camera.position.constructor, Q = G.hero.object3d.quaternion.constructor, hh = G.hero.shell, hw = (hh.max.x - hh.min.x) / 2;
      const x = hp[0] + (hw + t.half[0] - 0.55), y = t.half[1] + 0.05, z = hp[2] - 38;
      const h = G.phys.addKinematicVehicle({ object3d: t.object3d, half: t.half, mass: t.mass, kind: 'boxtruck' }); h.setPose(new V(x, y, z), new Q(0, 0, 0, 1)); t.object3d.position.set(x, y, z);
      G.traffic.vehicles.forEach((v) => { v.object3d.visible = false; }); window.__R42 = { h, t, z };
      G.S.lastReplayEnd = 1e12;
      for (let i = 0; i < 400 && !G.hero.hits.length; i++) { const v = G.hero.handle.velocity(); G.hero.handle.setVelocity([v[0], v[1], -35 / 3.6]); G.advance(1 / 60); }
      for (let i = 0; i < 300 && G.state.speedKmh > 3; i++) { G.ui.input.scripted = { steer: 0, gas: false, brake: true }; G.advance(1 / 60); }   // come to rest against it (the scripted brake is the SETUP; the test input below is keys)
      G.hero.handle.setVelocity([0, 0, 0]); G.ui.input.scripted = null;
    });
    const read = () => page.evaluate(() => { const G = window.__GAME; const p = G.hero.handle.pose().p; return { z: p[2], kmh: G.hero.drive ? 0 : 0, v: G.state.speedKmh, rev: document.getElementById('gear').style.display }; });
    out.atRest = await read();
    await page.keyboard.down('s');
    const back = await page.evaluate(() => { const G = window.__GAME; const z0 = G.hero.handle.pose().p[2]; let minV = 9, shown = false; for (let i = 0; i < 180; i++) { G.advance(1 / 60); minV = Math.min(minV, G.state.speedKmh); if (document.getElementById('gear').style.display === 'block') shown = true; } return { backedM: +(G.hero.handle.pose().p[2] - z0).toFixed(2), minKmh: +minV.toFixed(1), gearShown: shown }; });
    await page.keyboard.up('s'); out.back = back;
    await page.keyboard.down('w');
    out.forward = await page.evaluate(() => { const G = window.__GAME; const z0 = G.hero.handle.pose().p[2]; let maxV = -99; for (let i = 0; i < 240; i++) { G.advance(1 / 60); maxV = Math.max(maxV, G.state.speedKmh); } return { movedForwardM: +(z0 - G.hero.handle.pose().p[2]).toFixed(2), maxKmh: +maxV.toFixed(1) }; });
    await page.keyboard.up('w');
    // (c) open road, 30 km/h, brake held
    await page.evaluate(() => { const G = window.__GAME; G.startPlay(); G.ui.input.scripted = null; for (let i = 0; i < 60; i++) { G.hero.handle.setVelocity([0, 0, -30 / 3.6]); G.advance(1 / 60); } });
    await page.keyboard.down('s');
    out.brake = await page.evaluate(() => { const G = window.__GAME; let stoppedAt = -1, minBefore = 99, speeds = []; for (let i = 0; i < 300; i++) { G.advance(1 / 60); const v = G.state.speedKmh; if (stoppedAt < 0 && v <= 2) stoppedAt = i; if (stoppedAt < 0) minBefore = Math.min(minBefore, v); if (i % 30 === 0) speeds.push(+v.toFixed(1)); } return { stoppedAtStep: stoppedAt, minKmhBeforeStop: +minBefore.toFixed(1), speeds }; });
    await page.keyboard.up('s');
    const ok = out.back.backedM >= 3 && out.back.gearShown && out.forward.maxKmh > 5 && out.brake.stoppedAtStep > 0 && out.brake.minKmhBeforeStop > -1;
    return { pass: ok, measured: out };
  },
};
