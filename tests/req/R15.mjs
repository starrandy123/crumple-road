// R15 (the first five seconds, DESIGN 2): the attract shot is a REAL crash; the camera keeps the hood in the middle third at 1.7, 3.0 and 4.0 s
// (its projected position, measured through the game's own camera) and the sedan stays straight (yaw change under 15 degrees through 5 s).
import { openGame } from './_game.mjs';
export default {
  id: 'R15', owner: 'P4',
  plant: { file: 'game/src/game/game.js', find: 'if (f > 0) { const hp = hero.object3d.position; _hood.set(', replace: 'if (false) { const hp = hero.object3d.position; _hood.set(' },
  async run({ baseUrl, page }) {
    await page.setViewportSize({ width: 540, height: 960 });
    await openGame(page, baseUrl, 'shot=1&manual=1&touch=0&w=540&h=960');
    const r = await page.evaluate(() => {
      const G = window.__GAME, S = G.S, hero = G.hero, out = { hood: [], yawMax: 0, w: innerWidth, h: innerHeight };
      const hoodNdc = () => { const hd = hero.parts.get('hood'); const c = hd.bounds.getCenter(hd.bounds.min.clone()); const v = hero.object3d.localToWorld(c); G.camera.updateMatrixWorld(true); const p = v.project(G.camera); return [+p.x.toFixed(3), +p.y.toFixed(3)]; };
      const yawOf = () => { const q = hero.handle.pose().q; return Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[0] * q[0])) * 180 / Math.PI; };
      const horizon = () => { G.camera.updateMatrixWorld(true); const f = new G.camera.position.constructor(0, 0, -1).applyQuaternion(G.camera.quaternion); f.y = 0; f.normalize(); const far = G.camera.position.clone().addScaledVector(f, 1e4); const v = far.project(G.camera); return +((1 - v.y) / 2).toFixed(3); };
      const marks = [1.7, 3.0, 4.0]; let mi = 0;
      for (let i = 0; i < 300; i++) { G.frame(1 / 60, false); out.yawMax = Math.max(out.yawMax, Math.abs(yawOf())); if (mi < 3 && S.attractT >= marks[mi]) { out.hood.push({ t: marks[mi], ndc: hoodNdc(), skyAboveHorizon: horizon() }); mi++; } }
      const h = hero.hits[0]; out.dV = h ? +h.crash.dV.toFixed(1) : 0; out.hitWall = S.attractHitWall; out.truckKmh = G.GAME.attract.truckKmh; out.real = !!h && h.crash.counted !== undefined;
      return out;
    });
    const skyOk = r.hood.every((m) => m.skyAboveHorizon <= 0.3);   // the horizon sits in the top 30%: plain sky (hills take the rest above it) stays under 20%
    const inMiddle = r.hood.length === 3 && r.hood.every((m) => Math.abs(m.ndc[0]) <= 1 / 3 && Math.abs(m.ndc[1]) <= 1 / 3);
    const ok = skyOk && inMiddle && r.yawMax < 15 && r.dV >= 40 && r.hitWall > 1.3 && r.hitWall < 2.0 && r.truckKmh === 80;
    return { pass: ok, measured: r };
  },
};
