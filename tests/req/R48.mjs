// R48 (S2, 10 Dec): crash pieces never ghost into each other. After a 60 km/h head-on, a 50 km/h side hit and a corner hit (40 km/h), from 1 s to 3 s after the first contact (every 3rd step): no two parts' or pieces' hulls overlap by more than 4 cm (Jolt's PhysicsSettings.mPenetrationSlop default 0.02 m, which lets touching bodies sit inside each other, + the 1-2 cm the hull fits the drawn mesh: 2 + 2 = 4 cm; a run-to-run swing of 0 to 3.4 cm on timing alone showed 2 cm was tighter than the engine's own guarantee)
// (a hull vertex of one sunk more than 2 cm into the other's oriented box, the box taken from the hull's own points) and no piece that has left its car has its centre inside the car's body.
// A piece still wedged in its OWN car's nose (it ignores that car until its centre has left the car's hull) is not counted as inside the body; the check applies once it has left, and to every other car.
// T4: plus the pillar case in the game scene (plant: the pieces' push-out removed).
// Plant: a freed piece put back in group 0 with its old subgroup (every freed piece ignores every other, the old line 274) -> FAIL. Two parts still attached ignore each other by design and are not counted.
import { openLab } from './_lib.mjs';
import { PILLAR_JS } from '../../tools/t4_lib.mjs';
import { openGame } from './_game.mjs';
export default {
  id: 'R48', owner: 'S2',
  plants: [
    { file: 'game/src/car/physics.js', find: 'const pushOutOfWalls = (hh, minDepth = 0.035) => {', replace: 'const pushOutOfWalls = (hh, minDepth = 0.035) => { return;   /* PLANT: no push-out of a piece from a wall */' },
    { file: 'game/src/car/physics.js', find: 'pairFilter.EnableCollision(L_FRESH, L_STATIC);', replace: '/* PLANT: a fresh piece ignores walls: it is inside one */' },
{ file: 'game/src/car/physics.js', find: 'new J.CollisionGroup(groupFilter, nextGroup++, 16)); h.owner = null;', replace: 'new J.CollisionGroup(groupFilter, 0, h.subgroup)); h.owner = null;   /* PLANT: a freed piece back in group 0 with its subgroup: it ignores every other freed piece */' }],
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const scen = [['head60', { speedKmh: 60, dir: 'front', obstacle: 'wall', lateral: 0, steps: 320, drive: true }], ['side50', { speedKmh: 50, dir: 'right', obstacle: 'wall', lateral: -0.6, steps: 320, drive: true }], ['corner40', { speedKmh: 40, dir: 'front', obstacle: 'wall', lateral: 0.8, steps: 320, drive: true }]];
    const out = {};
    for (const [name, spec] of scen) {
      out[name] = await page.evaluate(async (spec) => {
        let t0 = null, n = 0, worstCm = 0, inWall = 0, inBody = 0, pairs = 0, worstPair = '', maxPieces = 0;
        const qrot = (q, v) => { const [x, y, z, w] = q, [vx, vy, vz] = v; const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx); return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)]; };
        const inv = (q) => [-q[0], -q[1], -q[2], q[3]];
        const world = (pose, v) => { const r = qrot(pose.q, v); return [r[0] + pose.p[0], r[1] + pose.p[1], r[2] + pose.p[2]]; };
        const planes = (h) => { if (h._pl) return h._pl; const P = h.hull.map((p) => [p[0], p[1], p[2]]), n = P.length, out = [];
          for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
            const u = [P[j][0] - P[i][0], P[j][1] - P[i][1], P[j][2] - P[i][2]], w = [P[k][0] - P[i][0], P[k][1] - P[i][1], P[k][2] - P[i][2]];
            let nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0]; const L = Math.hypot(nx, ny, nz); if (L < 1e-9) continue; nx /= L; ny /= L; nz /= L;
            const o = nx * P[i][0] + ny * P[i][1] + nz * P[i][2]; let pos = 0, neg = 0; for (let m = 0; m < n; m++) { const d = nx * P[m][0] + ny * P[m][1] + nz * P[m][2] - o; if (d > 1e-6) pos++; else if (d < -1e-6) neg++; if (pos && neg) break; }
            if (pos && neg) continue; out.push(pos ? [-nx, -ny, -nz, -o] : [nx, ny, nz, o]); }
          return (h._pl = out); };   // the hull's outward planes (n.x <= o), found once per piece
        const onStep = (car) => {
          if (!car.crashes.length) return; if (t0 === null) t0 = car.time; if (car.time - t0 > 3) return; if (car.time - t0 < 1.0) return;   // a part torn at the hit spawns inside its neighbours; the first second is it being shoved clear, the window is 1 s to 3 s after contact if ((n++) % 3) return;
          const hs = car.phys.debrisHandles().filter((h) => h.hull && h.hull.length); maxPieces = Math.max(maxPieces, hs.length);
          const poses = hs.map((h) => h.pose()), PL = hs.map(planes);
          for (let i = 0; i < hs.length; i++) {
            if (!hs[i].attached) { const p0 = poses[i]; for (const sb of car.phys.staticBoxes ? car.phys.staticBoxes() : []) { let dmin = 9; for (const v of hs[i].hull) { const w = world(p0, v); const d = Math.min(...[0, 1, 2].map((k) => Math.min(w[k] - (sb.center[k] - sb.half[k]), sb.center[k] + sb.half[k] - w[k]))); dmin = Math.min(dmin, d); } if (dmin > 0.02 && car.time - t0 > 2) inWall++; } }   // a piece's hull vertex deeper than 2 cm inside a wall box, 2 s on
            if (!hs[i].attached && !hs[i].owner) { const c = poses[i].p; if (car.phys.pointInside(car.handle, c, 0)) inBody++; }
            for (let j = 0; j < hs.length; j++) { if (i === j || (hs[i].attached && hs[j].attached)) continue;   // two parts still on their car's joints ignore each other by design (their hulls overlap at rest) pairs++;
              let deep = 0; const ij = inv(poses[j].q);
              for (const v of hs[i].hull) { const w = world(poses[i], v), l = qrot(ij, [w[0] - poses[j].p[0], w[1] - poses[j].p[1], w[2] - poses[j].p[2]]);
                let d = 9; for (const pl of PL[j]) { d = Math.min(d, pl[3] - (pl[0] * l[0] + pl[1] * l[1] + pl[2] * l[2])); if (d <= 0) break; } if (d > 0 && d < 9) deep = Math.max(deep, d); }
              if (deep * 100 > worstCm) { worstCm = deep * 100; worstPair = JSON.stringify(hs[i].userData).slice(0, 40) + '/' + JSON.stringify(hs[j].userData).slice(0, 40) + (hs[i].attached ? ' A' : ' F') + (hs[j].attached ? 'A' : 'F'); } }
          }
        };
        await window.__LAB.fire({ ...spec, onStep });
        return { worstOverlapCm: +worstCm.toFixed(1), worstPair, pieceInsideBody: inBody, pieceInsideWall: inWall, maxPieces, pairsChecked: pairs };
      }, spec);
    }
    // T4 (10 Dec): the GAME scene, not the lab: the hero at 55 km/h into a concrete pillar 39 m ahead (the film's scene): from 0.5 s after the hit, no piece that has left its car has a drawn (hull) vertex more than 4 cm inside the pillar.
    const gp = await page.context().newPage(); await openGame(gp, baseUrl, 'play=1&manual=1&touch=0');
    out.pillar55 = await gp.evaluate(`${PILLAR_JS}({})`); await gp.close();
    const pillarOk = out.pillar55.pieces.length >= 1 && out.pillar55.worstAfter05 <= 0.04;
    const ok = pillarOk && Object.entries(out).filter(([k]) => k !== 'pillar55').every(([, o]) => o.worstOverlapCm <= 4 && o.pieceInsideBody === 0 && o.pieceInsideWall === 0 && o.maxPieces >= 2);
    return { pass: ok, measured: out };
  },
};
