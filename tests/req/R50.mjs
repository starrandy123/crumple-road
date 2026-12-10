// R50 (T2, 10 Dec): brake + full steer from 100 km/h is a drift: "swings the tail out into a big, readable slide that catches and straightens when the brake is let go".
// Scripted inputs in the game on an empty road (tools/t2_lib.mjs). The brake and the steer go down together at 0.2 s.
// Bars, from a frame-by-frame reading of public footage of a slide (body vs travel 20-25 deg after 1 s, about 30-35 deg after 2 s, speed kept 93 % after 1 s and 73 % after 2 s):
// (a) slip angle 1.0 s after the input: 18 to 28 deg (theirs 20-25); (b) speed at 1.0 s at least 85 % of the start (theirs 93 %: a slide, not a stop); (c) held for 2 s the yaw never passes 120 deg (no spin);
// (d) tyre smoke is emitted while the slip is over 15 deg: at least 10 such steps and no gap over 0.1 s (6 steps) without a new puff (puffs are spawned every 0.02 s of game time, so single steps between puffs are normal); (e) the skid ribbons: at least 2 wheel strips of 20 sections or more that bend by at least 4 deg (arcs, R47's mesh);
// (f) the brake let go at 1.2 s with the steering held: slip under 5 deg within 1.2 s of letting go; (g) the same with the steering let go too.
// (h) T3: at least 3 wheels on the road throughout the three runs, and no pageerror.
// Plant: the drift rule switched off (`this.drifting` never true): today's tree before T2 read 15-19 deg.
import { openGame } from './_game.mjs';
import { runScen, DRIFT, REL, stats } from '../../tools/t2_lib.mjs';
export default {
  id: 'R50', owner: 'T2',
  skipIf: async () => (/enabled: false/.test((await import('node:fs')).readFileSync(new URL('../../game/src/feel.js', import.meta.url), 'utf8').split('drift:')[1]?.slice(0, 40) || '') ? 'handling not shipped (T4, 10 Dec): DRIVE.drift.enabled is false; see R49' : null),
  plant: { file: 'game/src/car/drive.js', find: 'this.drifting = !dead && this.brake', replace: 'this.drifting = false && !dead && this.brake   /* PLANT: no drift */' },
  async run({ baseUrl, page }) {
    const pageErrors = []; page.on('pageerror', (e) => pageErrors.push(String(e).slice(0, 200)));
    await openGame(page, baseUrl, 'play=1&manual=1&touch=0');
    const tr = await runScen(page, DRIFT(100, 99, 2.0));
    const arcs = await page.evaluate(() => { const G = window.__GAME, m = G.scene.children.find((o) => o.name === 'skids'), P = m.geometry.getAttribute('position').array, I = m.geometry.index.array, SEC = I.length / 6 / 4; const rings = [0, 1, 2, 3].map(() => []);
      for (let q = 0; q < I.length / 6; q++) { const t = I.slice(q * 6, q * 6 + 6); if (t[0] === 0 && t[1] === 0 && t[2] === 0 && t[3] === 0) continue; const v = (i) => [P[i * 3], P[i * 3 + 2]]; rings[Math.floor(q / SEC)].push({ q, a: v(t[0]), b: v(t[2]) }); }
      return rings.map((r) => { if (r.length < 2) return { n: r.length, bend: 0 }; const hd = (e) => Math.atan2(e.b[0] - e.a[0], e.b[1] - e.a[1]) * 180 / Math.PI; let bend = 0; const h0 = hd(r[0]); for (const e of r) { const d = ((hd(e) - h0 + 540) % 360) - 180; bend = Math.max(bend, Math.abs(d)); } return { n: r.length, bend: +bend.toFixed(1) }; }); });
    const d = stats.drift(tr); const s1 = tr.find((x) => x.t >= 1.2).slip, maxYawHeld = Math.max(...tr.map((x) => Math.abs(x.yaw))); const over = tr.filter((s, i) => i > 0 && Math.abs(s.slip) > 15); let gap = 0, maxGap = 0, smoke = 0; tr.forEach((s, i) => { if (i === 0 || Math.abs(s.slip) <= 15) { gap = 0; return; } if (s.puffs > tr[i - 1].puffs) { smoke++; gap = 0; } else { gap++; maxGap = Math.max(maxGap, gap); } });   // smoke is spawned every 0.02 s of game time, so a step in two has no new puff: the bar is no gap over 6 steps (0.1 s)
    const rel = async (steerKeep) => { const r = await runScen(page, REL(100, 1.2, steerKeep)); const after = r.filter((s) => s.t >= 1.2); const ok = after.find((s) => s.t <= 2.4 && after.filter((z) => z.t >= s.t && z.t <= 2.4 + 0.3).every((z) => Math.abs(z.slip) < 5)); return { slipAtRelease: +r.find((s) => s.t >= 1.2).slip.toFixed(1), settleS: ok ? +(ok.t - 1.2).toFixed(2) : null, minWheelsOn: Math.min(...r.map((s) => s.on)), maxYawDeg: +Math.max(...r.map((s) => Math.abs(s.yaw))).toFixed(0), endKmh: +r[r.length - 1].kmh.toFixed(0) }; };
    const rA = await rel(-1), rB = await rel(0);
    const okArcs = arcs.filter((r) => r.n >= 20 && r.bend >= 4).length;
    const a = Math.abs(s1) >= 18 && Math.abs(s1) <= 28, b = d.speedKeptPct1s >= 85, c = over.length >= 10 && maxGap <= 6, e = okArcs >= 2, f = rA.settleS !== null, g = rB.settleS !== null;
    const wheels = Math.min(d.minWheelsOn, rA.minWheelsOn, rB.minWheelsOn), h = wheels >= 3 && pageErrors.length === 0;   // T3: at least 3 wheels on the road throughout every slide, and no page error
    return { pass: a && b && maxYawHeld <= 120 && c && e && f && g && h, measured: { minWheelsOn: wheels, pageErrors, h, slipAt1s: +s1.toFixed(1), maxYawHeld: +maxYawHeld.toFixed(0), drift: d, smokeSteps: smoke, maxGapSteps: maxGap, steps15: over.length, arcs, okArcs, releaseSteerHeld: rA, releaseSteerLet: rB, a, b, c, e, f, g } };
  },
};
