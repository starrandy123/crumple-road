// T2 (10 Dec): the handling measurements, shared by tools/t2_measure.mjs and tests R49/R50. In-page: drive the real game with scripted inputs, one 60 Hz step at a time,
// and sample heading, yaw rate, slip angle (body heading vs travel direction), speed, wheels on the road, smoke puffs. cfg = { kmh, seconds, keys: [{ t, steer, gas, brake }, ...] } (the last key with t <= now holds).
export const SCEN = `(cfg) => {
  const G = window.__GAME, RAD = 180 / Math.PI;
  G.ui.input.scripted = null; G.startPlay(); G.tyre.clear(); G.traffic.update = () => {}; while (G.traffic.vehicles.length) { const v = G.traffic.vehicles[0]; G.scene.remove(v.object3d); G.phys.removeBody(v.handle); G.traffic.vehicles.splice(0, 1); }   /* an empty road: the measurement is the car's */ { const pp = G.hero.handle.pose(); G.hero.handle.setPose([cfg.x0 ?? 5.4, Math.min(pp.p[1], 0.45), pp.p[2]], [0, 0, 0, 1]); } { const J = G.phys.raw.Jolt; G.phys.raw.system.GetBodyInterface().SetAngularVelocity(G.hero.handle.body.GetID(), new J.Vec3(0, 0, 0)); } G.hero.handle.setVelocity([0, 0, -cfg.kmh / 3.6]); G.advance(1.5);   /* a straight pre-roll: the cruise controller settles at the speed before the inputs start, so every scenario starts the same */
  const out = []; let last = null, unwrap = 0; const puffs0 = G.tyre.puffsWritten;
  const fwd = (q) => { const [x, y, z, w] = q; return [-2 * (x * z + w * y), -(1 - 2 * (x * x + y * y))]; };   // the car's forward (0,0,-1) turned by q, horizontal part
  const wheelsOn = () => { const c = G.hero.drive.constraint; let n = 0; for (let i = 0; i < 4; i++) if (c.GetWheel(i).HasContact()) n++; return n; };
  const steps = Math.round(cfg.seconds * 60);
  for (let i = 0; i <= steps; i++) {
    const t = i / 60; let k = cfg.keys[0]; for (const c of cfg.keys) if (c.t <= t + 1e-9) k = c;
    G.ui.input.scripted = { steer: k.steer || 0, gas: !!k.gas, brake: !!k.brake };
    const p = G.hero.handle.pose(), v = G.hero.handle.velocity(), f = fwd(p.q), hd = Math.atan2(f[0], -f[1]) * RAD;   // 0 = along -Z, positive = turned toward +X (right)
    let yawRate = 0; if (last !== null) { let d = hd - last; while (d > 180) d -= 360; while (d < -180) d += 360; unwrap += d; yawRate = d * 60; }
    const sp = Math.hypot(v[0], v[2]), tr = Math.atan2(v[0], -v[2]) * RAD; let slip = 0;
    if (sp > 1.5) { let d = hd - tr; while (d > 180) d -= 360; while (d < -180) d += 360; slip = d; }
    out.push({ t, yaw: unwrap, yawRate, slip, kmh: sp * 3.6, on: wheelsOn(), puffs: G.tyre.puffsWritten - puffs0, x: p.p[0], y: p.p[1], slipping: G.tyre.slipping, dk: G.hero.drive.driftK, ang: G.hero.drive.angle });
    last = hd; if (i < steps) G.advance(1 / 60);
  }
  G.ui.input.scripted = null; return out; }`;
export const runScen = (page, cfg) => page.evaluate(`(${SCEN})(${JSON.stringify(cfg)})`);
// the two scenarios of R49 / R50
export const LANE = (kmh) => ({ kmh, seconds: 3, keys: [{ t: 0, steer: 0 }, { t: 0.3, steer: -1 }, { t: 0.7, steer: 1 }, { t: 1.1, steer: 0 }] });   // full left 0.4 s, full right 0.4 s, centre
export const STEER = (kmh) => ({ kmh, seconds: 1.9, keys: [{ t: 0, steer: 0 }, { t: 0.2, steer: -1 }] });
export const DRIFT = (kmh, releaseAt = 99, seconds = 3.5) => ({ kmh, seconds, keys: [{ t: 0, steer: 0 }, { t: 0.2, steer: -1, brake: true }, ...(releaseAt < 99 ? [{ t: releaseAt, steer: 0, brake: false }] : [])] });
export const REL = (kmh, releaseAt, steerKeep = 0) => ({ kmh, seconds: releaseAt + 2.5, keys: [{ t: 0, steer: 0 }, { t: 0.2, steer: -1, brake: true }, { t: releaseAt, steer: steerKeep, brake: false }] });
export const stats = {
  lane(tr) { const T = tr.filter((s) => s.t >= 1.1 + 0.8); const afterC = tr.filter((s) => s.t >= 1.1); const yawEnd = tr[tr.length - 1].yaw; const peakRate = Math.max(...tr.map((s) => Math.abs(s.yawRate)));
    const settle = tr.find((s) => s.t >= 1.1 && afterC.filter((a) => a.t >= s.t).every((a) => Math.abs(a.yawRate) < 2)); return { endHeadingDeg: +yawEnd.toFixed(2), peakSlipDeg: +Math.max(...tr.map((s) => Math.abs(s.slip))).toFixed(2), peakYawRate: +peakRate.toFixed(1), settleAfterCentreS: settle ? +(settle.t - 1.1).toFixed(2) : null, minWheelsOn: Math.min(...tr.map((s) => s.on)) }; },
  steer(tr) { const t0 = 0.2, tail = tr.filter((s) => s.t >= 1.3), ss = tail.reduce((a, s) => a + Math.abs(s.yawRate), 0) / tail.length; const hit = tr.find((s) => s.t >= t0 && Math.abs(s.yawRate) >= 0.9 * ss); return { steadyYawRate: +ss.toFixed(1), riseS90: hit ? +(hit.t - t0).toFixed(2) : null, peakYawRate: +Math.max(...tr.map((s) => Math.abs(s.yawRate))).toFixed(1), wobblePct: (() => { const w = tr.filter((s) => s.t >= 0.6 && s.t <= 1.6).map((s) => Math.abs(s.yawRate)); return +(100 * (Math.max(...w) - Math.min(...w)) / (w.reduce((a, b) => a + b, 0) / w.length)).toFixed(0); })(), overshootPct: +(100 * (Math.max(...tr.map((s) => Math.abs(s.yawRate))) / ss - 1)).toFixed(0), peakSlipDeg: +Math.max(...tr.map((s) => Math.abs(s.slip))).toFixed(2) }; },
  drift(tr, start = 0.2) { const w1 = tr.filter((s) => s.t <= start + 1.0), k0 = tr.find((s) => s.t >= start).kmh, at1 = tr.find((s) => s.t >= start + 1.0);
    const peak = Math.max(...w1.map((s) => Math.abs(s.slip))), tp = w1.find((s) => Math.abs(s.slip) === peak).t; const smokeDuring = tr.filter((s, i) => i > 0 && Math.abs(s.slip) > 15 && s.puffs > tr[i - 1].puffs).length;
    return { peakSlipDegIn1s: +peak.toFixed(1), peakAtS: +tp.toFixed(2), speedKeptPct1s: +(100 * at1.kmh / k0).toFixed(0), kmh0: +k0.toFixed(0), kmhAt1s: +at1.kmh.toFixed(0), smokeStepsOver15deg: smokeDuring, maxYawDeg: +Math.max(...tr.map((s) => Math.abs(s.yaw))).toFixed(0), minWheelsOn: Math.min(...tr.map((s) => s.on)) }; },
};
