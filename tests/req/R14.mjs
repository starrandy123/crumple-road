// R14 (P2b): the dent knows the speed IN PLAY. The DRIVEN hero (vehicle controller attached) into the barrier at 30, 60 and 90 km/h: hits[0].dVkmh is within
// 15 % of the speed the car really lost (its speed on the step before first contact minus its speed 0.3 s later), and the measured crush stays in R2's bands.
// A traffic hit (the driven hero at 100 into a saloon at 50, from behind): the same, with the dV about half the closing speed (equal masses, restitution 0), not the ~10 of the first-step estimate. The drive holds 100 km/h and its throttle gives back some of the loss, so 130 is not reachable and the traffic row allows 25 %.
// The old reading was Jolt's first-step estimate: 16.6 km/h for a 62 km/h wall.
export default {
  id: 'R14', owner: 'P2',
  plant: { file: 'game/src/car/car.js', find: '    this._measureDeltaV();\n', replace: '    /* PLANT: only the first step\'s estimate */\n' },
  async run({ baseUrl, page }) {
    await page.goto(baseUrl + '/pages/car/lab.html'); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const lost = (speeds, t0) => { const i = speeds.findIndex((s) => s[0] > t0 + 1e-6); const before = speeds[Math.max(0, i - 1)][1], after = speeds[Math.min(speeds.length - 1, i + 18)][1]; return { before, after, lost: before - after }; };
    const rows = []; let pass = true;
    // the driven car's contact speed is its own (the controller accelerates it), so the crush band is R2's line (dV - 8) / 79 at the speed it really lost
    const band = (lostKmh) => Math.min(0.8, Math.max(0, (lostKmh - 8) / 79));
    for (const kmh of [30, 60, 90]) {
      const r = await page.evaluate((k) => window.__LAB.fire({ speedKmh: k, dir: 'front', obstacle: 'wall', drive: true }), kmh);
      const l = lost(r.speeds, r.t0), err = Math.abs(r.dV - l.lost) / l.lost, crush = r.report.measuredCrushM;
      const ok = err <= 0.15 && Math.abs(crush - band(l.lost)) <= 0.07;
      rows.push({ kmh, contactKmh: +l.before.toFixed(1), lostKmh: +l.lost.toFixed(1), dVKmh: +r.dV.toFixed(1), errPct: +(err * 100).toFixed(1), crushM: +crush.toFixed(3), ok }); pass = pass && ok;
    }
    const t = await page.evaluate(() => window.__LAB.trafficHit({ heroKmh: 100, carKmh: 50 }));
    const l = lost(t.speeds, t.t0), dV = t.hits[0] ? t.hits[0].dV : 0, err = Math.abs(dV - l.lost) / l.lost;
    const traffic = { contactKmh: +l.before.toFixed(1), lostKmh: +l.lost.toFixed(1), dVKmh: +dV.toFixed(1), errPct: +(err * 100).toFixed(1), ok: err <= 0.25 && dV > 18 };
    // the braked 62 km/h wall in the GAME with the extra bodies (a soft hit, a fresh car, then the hit): Jolt's first-step estimate read 5.6 there and the car graded nothing
    await page.goto(baseUrl + '/index.html?play=1&manual=1&touch=0'); await page.waitForFunction(() => window.__READY, null, { timeout: 150000 });
    const g = await page.evaluate(() => {
      const G = window.__GAME, est = []; G.phys.onHit((h) => { if (h.bodyA.kind === 'hero' && h.bodyB.kind === 'barrier') est.push(+h.dVkmh.toFixed(1)); });
      const wall = (kmh, dist) => { G.ui.input.scripted = { steer: 0, gas: false, brake: true }; G.advanceUntil(() => G.state.speedKmh <= kmh, 12); const p = G.hero.handle.pose().p; const id = G.phys.addStaticBox({ center: [p[0], 1.2, p[2] - dist - 2.8], half: [4, 1.2, 0.5], kind: 'barrier' }); const before = G.state.speedKmh; return { id, before }; };
      let w = wall(32, 3); G.advance(1.2); G.phys.removeBody(w.id); G.advance(6); G.freshCar(); G.advance(0.5);
      w = wall(68, 4); const n0 = G.hero.hits.length; G.advanceUntil(() => G.hero.hits.length > n0, 3); const vb = G.state.speedKmh; G.advance(0.1); const va = G.state.speedKmh; G.advance(0.4);
      const rec = G.hero.hits[G.hero.hits.length - 1];
      return { estimates: est, hitRecorded: !!rec && G.hero.hits.length > n0, gradedDV: rec ? +rec.crash.dV.toFixed(1) : 0, speedBefore: +vb.toFixed(1), speedAfter01: +va.toFixed(1) };
    });
    const brakedWall = g.hitRecorded && g.gradedDV >= 55 && g.gradedDV <= 70;
    return { pass: pass && traffic.ok && brakedWall, measured: { wall: rows, traffic, brakedWall62: g } };
  },
};
