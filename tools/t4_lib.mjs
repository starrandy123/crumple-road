// T4 (10 Dec): the pillar scene in the game, shared by tools/t4_pieces.mjs and tests R48 (the pillar case).
export const PILLAR_JS = `(async (opts) => {
  const G = window.__GAME, Z0 = -100, D = opts.D ?? 39, pz = Z0 - D, hw = 0.9, hh = 3, X = 1.8;
  G.ui.input.scripted = null; G.startPlay(); G.S.lastReplayEnd = 1e12; G.traffic.update = () => {}; while (G.traffic.vehicles.length) { const v = G.traffic.vehicles[0]; G.scene.remove(v.object3d); G.phys.removeBody(v.handle); G.traffic.vehicles.splice(0, 1); }
  G.placeHero(X, Z0, opts.kmh ?? 55); const pc = { id: 'f4pillar', center: [X, hh, pz], half: [hw, hh, hw], quat: [0, 0, 0, 1], kind: 'wall' }; G.phys.addStaticBox(pc); G.colliders.set(pc.id, pc);
  const qrot = (q, v) => { const [x, y, z, w] = q, [vx, vy, vz] = v; const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx); return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)]; };
  const depthOf = (h) => { const p = h.pose(); let m = 0; for (const v of h.hull) { const r = qrot(p.q, v), w = [r[0] + p.p[0], r[1] + p.p[1], r[2] + p.p[2]]; const d = Math.min(w[0] - (X - hw), X + hw - w[0], w[1] - 0, 2 * hh - w[1], w[2] - (pz - hw), pz + hw - w[2]); if (d > m) m = d; } return m; };
  const seen = new Map(); let t0 = null, steps = 0, hitStep = -1; const rows = [];
  for (let i = 0; i < 60 * 9; i++) {
    G.ui.input.scripted = G.hero.hits.length ? { steer: 0, gas: false, brake: true } : { steer: 0, gas: true, brake: false }; G.frame(1 / 60, false); steps++;
    if (hitStep < 0 && G.hero.hits.length) hitStep = steps;
    if (hitStep < 0) continue;
    const t = (steps - hitStep) / 60; if (t > 3.2) break;
    for (const h of G.phys.debrisHandles()) { if (h.attached || !h.hull || !h.hull.length) continue; const d = depthOf(h); const k = h.id; let r = seen.get(k);
      if (!r) { r = { id: k, name: JSON.stringify(h.userData).slice(0, 40), tFree: +t.toFixed(2), depthAtFree: +d.toFixed(3), worst: 0, worstAfter05: 0, worstAt: 0, fresh: !!h.fresh }; seen.set(k, r); }
      if (d > r.worst) { r.worst = +d.toFixed(3); r.worstAt = +t.toFixed(2); } if (t >= 0.5 && d > r.worstAfter05) r.worstAfter05 = +d.toFixed(3); }
  }
  return { hitStep, pieces: [...seen.values()], worstAfter05: Math.max(0, ...[...seen.values()].map((r) => r.worstAfter05)), heroY: G.hero.handle.pose().p };
})`;
