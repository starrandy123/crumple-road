// R46 (L3, the soft-body frame on the player's car): the hero's dent is a Jolt soft-body frame (game/src/car/frame.js, PATH J) rammed by the OTHER body's own shape, the visible meshes bound to it.
// For a 0.3 m pole and a wall at 30, 60 and 90 km/h, a box truck at 35 and a wall side hit at 50:
// a smooth (no triangle edge past 1.6x its rest length, at 0.4 s, once the skin has caught up, and at 2 s) . b shaped (pole dent under 0.65 m wide at bumper height at 60 and narrower than the wall's; the wall's over 80 % of the front) .
// c stays (2 s on, within 10 % of the peak) . d depth (within 15 % of the crush law's depth) . e cabin nodes under 5 cm at 60 . g 90 % of the final dent by 0.12 s after first contact .
// f the worst whole step at 4x CPU under 8 ms with BOTH CARS denting, geometry memory within 10 MB, meshes (draw calls) unchanged. (The widths and 8 ms are the lead's numbers.)
import { openLab } from './_lib.mjs';
const FILE = 'game/src/car/frame.js';
export default {
  id: 'R46', owner: 'L4',
  skipIf: async () => (/export const HERO_FRAME = false/.test((await import('node:fs')).readFileSync(new URL('../../game/src/car/car.js', import.meta.url), 'utf8')) ? 'HERO_FRAME is false in car.js (S2, 10 Dec): the soft-body frame is off, the hero runs its 9 Dec shipped path' : null),
  plants: [
    { file: FILE, find: 'const q = cand[c], w = WEND(dd[q] / R);', replace: 'const q = cand[c], w = dd[q] <= d1 + 1e-9 ? 1 : 1e-6;   /* PLANT a: no smooth kernel, a vertex follows its nearest node: seams jump */' },
    { file: FILE, find: 'const FLAT_IMPACTOR = false;', replace: 'const FLAT_IMPACTOR = true;   /* PLANT b: not the other body\'s shape */' },
    { file: FILE, find: 'const PLASTIC_ON = true;', replace: 'const PLASTIC_ON = false;   /* PLANT c: the dent springs back */' },
    { file: FILE, find: 'const DEPTH_GAIN = 1.0;', replace: 'const DEPTH_GAIN = 1.5;   /* PLANT d: too deep */' },
    { file: FILE, find: 'const pinned = (i) => i >= nO && P[i][2] >= cz0 && P[i][2] <= cz1;', replace: 'const pinned = (i) => false;   /* PLANT e: a soft cabin */' },
    { file: FILE, find: 'this.tex.needsUpdate = true; this.nodeV++;', replace: 'this.tex.needsUpdate = true; this.nodeV++; this._syncCPU();   /* PLANT f: the CPU skin every step */' },
    { file: FILE, find: 'const RAM_IN_S = 0.08;', replace: 'const RAM_IN_S = 0.30;   /* PLANT g: the solve deferred */' },
    { file: FILE, find: 'vec3 d = skinW0.x * skinNode(skinI0.x) + skinW0.y', replace: 'vec3 d = skinW0.y' },
  ],
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const probe = (call, spec) => page.evaluate(async ([call, spec]) => {
      const out = { geoBefore: null, t120: null, tPeak: 0, stretch15: null };
      const bytesOf = (car) => { let b = 0, n = 0; car.object3d.traverse((o) => { if (o.isMesh) { n++; for (const k in o.geometry.attributes) b += o.geometry.attributes[k].array.byteLength; } }); return [b, n]; };
      const stretch = (car) => { let worst = 0; for (const p of car.panels) { if (p.state === 'torn') continue; for (const m of p.meshes) { if (m.cavity || !m.isPaint) continue; const g = m.mesh.geometry, ix = g.index ? g.index.array : null, r = m.restC, d = m.disp, nT = ix ? ix.length / 3 : r.length / 9;
        for (let t = 0; t < nT; t++) for (let e = 0; e < 3; e++) { const a = ix ? ix[t * 3 + e] : t * 3 + e, b = ix ? ix[t * 3 + (e + 1) % 3] : t * 3 + (e + 1) % 3, rl = Math.hypot(r[a * 3] - r[b * 3], r[a * 3 + 1] - r[b * 3 + 1], r[a * 3 + 2] - r[b * 3 + 2]); if (rl < 0.002) continue;
          const cl = Math.hypot(r[a * 3] + d[a * 3] - r[b * 3] - d[b * 3], r[a * 3 + 1] + d[a * 3 + 1] - r[b * 3 + 1] - d[b * 3 + 1], r[a * 3 + 2] + d[a * 3 + 2] - r[b * 3 + 2] - d[b * 3 + 2]); if (cl / rl > worst) worst = cl / rl; } } } return worst; };
      let t0 = null, carRef = null, first = true;
      const onStep = (car) => { carRef = car; if (first) { first = false; out.geoBefore = bytesOf(car); }
        if (!car.crashes.length) return; if (t0 === null) t0 = car.crashes[0].t0; const dt = car.time - t0, dir = car.crashes[0].dir;
        if (out.t120 === null && dt >= 0.12) out.t120 = car.measuredCrushM(dir);
        if (out.stretch15 === null && dt >= 0.4) out.stretch15 = stretch(car);
        if ((car.steps % 6) === 0 && dt >= 0.1) out.tPeak = Math.max(out.tPeak, car.measuredCrushM(dir)); };
      const r = await window.__LAB[call]({ ...spec, onStep }); const car = window.__LAST.car, cr = car.crashes[0], dir = cr.dir; out.gpu = window.__LAB.gpuCheck();
      const measured = car.measuredCrushM(dir); out.tPeak = Math.max(out.tPeak, measured);
      const bb = car.parts.get('bumper_F').bounds, yMid = (bb.min.y + bb.max.y) / 2, band = [], lat = Math.abs(dir[0]) > 0.7 ? 2 : 0;   // lateral axis
      let pk = 0, lo = 9, hi = -9, sx0 = 9, sx1 = -9;
      for (const p of car.panels) for (const m of p.meshes) { if (m.cavity || !m.isPaint) continue; const rr = m.restC, d = m.disp; for (let i = 0; i < rr.length; i += 3) { if (Math.abs(rr[i + 1] - yMid) > 0.12) continue; const dep = d[i] * dir[0] + d[i + 1] * dir[1] + d[i + 2] * dir[2]; band.push([rr[i + lat], dep]); if (dep > pk) pk = dep; sx0 = Math.min(sx0, rr[i + lat]); sx1 = Math.max(sx1, rr[i + lat]); } }
      for (const [x, dep] of band) if (dep >= 0.5 * pk && pk > 0.02) { lo = Math.min(lo, x); hi = Math.max(hi, x); }
      const gb = bytesOf(car);
      return { C: cr.target, dV: cr.dV, measured, peak: out.tPeak, t120: out.t120, stretch15: out.stretch15, stretchEnd: stretch(car), width: hi < lo ? 0 : hi - lo, front: sx1 - sx0, cabinM: car.frame ? car.frame.cabinMaxM() : null, geoMB: (gb[0] - out.geoBefore[0]) / 1048576, meshes: [out.geoBefore[1], gb[1]], gpu: out.gpu, dV0: car._dV0, imp: car.frame && car.frame.dbg && car.frame.dbg.impactor, nodes: car.frame && car.frame.counts };
    }, [call, spec]);
    const hits = {};
    for (const kind of ['pole', 'wall']) for (const kmh of [30, 60, 90]) hits[`${kind}${kmh}`] = await probe('fire', { speedKmh: kmh, dir: 'front', obstacle: kind, steps: 240 });
    hits.truck35 = await probe('truckHit', { kmh: 35, steps: 300 });
    hits.side50 = await probe('fire', { speedKmh: 50, dir: 'right', obstacle: 'wall', lateral: -0.6, steps: 240 });
    // f: both cars denting in one world, 4x CPU (warm-up first, then the median of three)
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    await page.evaluate(() => window.__LAB.twinHit({ kmh: 60 }));
    const runs = []; for (let i = 0; i < 3; i++) { const r = await page.evaluate(() => window.__LAB.twinHit({ kmh: 60 })); const s = r.ms.slice().sort((a, b) => a - b); runs.push({ worst: s[s.length - 1], dented: r.dented }); }
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    runs.sort((a, b) => a.worst - b.worst); const slow = runs[1];
    const fails = [], chk = (n, ok, why) => { if (!ok) fails.push(n + ': ' + why); };
    for (const [k, r] of Object.entries(hits)) {
      chk('a', r.stretch15 <= 1.6 && r.stretchEnd <= 1.6, `${k} edge stretch ${r.stretch15?.toFixed(2)}/${r.stretchEnd.toFixed(2)}`);
      chk('c', Math.abs(r.measured - r.peak) <= 0.1 * r.peak, `${k} at end ${r.measured.toFixed(3)} vs peak ${r.peak.toFixed(3)}`);
      chk('d', Math.abs(r.measured - r.C) <= 0.15 * r.C, `${k} depth ${r.measured.toFixed(3)} vs crush law ${r.C.toFixed(3)}`);
      chk('g', r.t120 >= 0.9 * r.measured, `${k} at 0.12 s ${r.t120?.toFixed(3)} vs final ${r.measured.toFixed(3)}`);
      chk('h', r.gpu.n > 0 && r.gpu.worst < 0.001, `${k} GPU vs CPU skin ${(r.gpu.worst * 1000).toFixed(2)} mm over ${r.gpu.n} vertices`);
      chk('b', r.imp === 'shape' || /*plant b*/ false, `${k} impactor is ${r.imp}, not the other body's own shape`);
      chk('f', r.geoMB < 10 && r.meshes[0] === r.meshes[1], `${k} geometry +${r.geoMB.toFixed(2)} MB, meshes ${r.meshes}`);
    }
    for (const s of [30, 60, 90]) { const p = hits['pole' + s], w = hits['wall' + s]; if (s === 60) chk('b', p.width < 0.65, `pole60 width ${p.width.toFixed(2)}`); chk('b', p.width < w.width, `pole${s} width ${p.width.toFixed(2)} not narrower than wall ${w.width.toFixed(2)}`); chk('b', w.width > 0.8 * w.front, `wall${s} width ${w.width.toFixed(2)} of front ${w.front.toFixed(2)}`); }
    chk('e', ['pole60', 'wall60'].every((k) => hits[k].cabinM < 0.05), `cabin ${hits.pole60.cabinM}/${hits.wall60.cabinM}`);
    chk('f', slow.worst < 8, `4x worst step with two cars denting ${slow.worst.toFixed(1)} ms`);
    chk('f', slow.dented.every((d) => d > 0.2), `both cars must dent: ${slow.dented}`);
    const row = (r) => ({ C: +r.C.toFixed(3), depth: +r.measured.toFixed(3), peak: +r.peak.toFixed(3), t120: +(r.t120 || 0).toFixed(3), width: +r.width.toFixed(2), stretch: `${r.stretch15?.toFixed(2)}/${r.stretchEnd.toFixed(2)}`, cabinCm: +((r.cabinM || 0) * 100).toFixed(1), gpuMm: +(r.gpu.worst * 1000).toFixed(3), dV0: +(r.dV0 || 0).toFixed(1), imp: r.imp });
    return { pass: fails.length === 0, measured: { fails: fails.slice(0, 16), failCount: fails.length, nodes: hits.pole60.nodes, worstStepTwoCars4xMs: +slow.worst.toFixed(1), allThree: runs.map((r) => +r.worst.toFixed(1)), hits: Object.fromEntries(Object.entries(hits).map(([k, r]) => [k, row(r)])) } };
  },
};
