// R43 (L1, the lattice bench): a Jolt soft-body frame with a flexbody skin, on a sedan-sized test block, hit by a 0.3 m pole, a wall and a truck bed's rear edge at 30, 60 and 90 km/h.
// a smooth (no triangle edge past 1.6x, no vertex past 1.5x its frame) . b shaped (pole narrow, wall wide) . c stays (2 s later within 10 % of the peak) . d depth (within 15 % of crushDepthM)
// e cabin holds (under 5 cm at 60) . f cost (worst step under 8 ms at 4x, frame and binding under 10 MB) . g on time (90 % of the final depth by 0.12 s) . h parts (a plate hangs at 30 corner, tears whole at 90 head-on, lands on the road)
const PAGE = '/pages/bench/lattice.html';
const KINDS = ['pole', 'wall', 'bar'], SPEEDS = [30, 60, 90];
export default {
  id: 'R43', owner: 'L1',
  plants: [
    { file: 'game/pages/bench/lattice.js', find: 'const CABIN_CLIP = false;', replace: 'const CABIN_CLIP = true;   /* PLANT a: the per-vertex clip */' },
    { file: 'game/pages/bench/lattice.js', find: 'const PLASTIC_ON = true;', replace: 'const PLASTIC_ON = false;   /* PLANT c: the deform limit off */' },
    { file: 'game/pages/bench/lattice.js', find: 'const RAM_IN_S = 0.08;', replace: 'const RAM_IN_S = 0.30;   /* PLANT g: the solve deferred */' },
    { file: 'game/pages/bench/lattice.js', find: 'const BREAK_ON = true;', replace: 'const BREAK_ON = false;   /* PLANT h: the break limit off */' },
    { file: 'game/pages/bench/lattice.js', find: 'new J.CylinderShape(1.0, 0.15); half = 0.15;', replace: 'new J.CylinderShape(1.0, 0.6); half = 0.6;   /* PLANT b: a fat pole */' },
    { file: 'game/pages/bench/lattice.js', find: 'const K = 14,', replace: 'const K = 60,   /* PLANT f: a heavy binding */ ' },
    { file: 'game/pages/bench/lattice_page.js', find: "const D = crushDepthM(kmh, 0.8);", replace: "const D = crushDepthM(kmh, 0.8) * 1.5;   /* PLANT d: too deep */" },
    { file: 'game/pages/bench/lattice.js', find: 'const LIM_ZONE = 0.03, LIM_CABIN = 0.12,', replace: 'const LIM_ZONE = 0.03, LIM_CABIN = 0.0005,   /* PLANT e: a soft cabin */' },
  ],
  async run({ baseUrl, page }) {
    await page.goto(baseUrl + PAGE); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const hits = {};
    for (const kind of KINDS) for (const kmh of SPEEDS) hits[`${kind}${kmh}`] = await page.evaluate((s) => window.__LAT.run(s), { kind, kmh });
    const corner = await page.evaluate((s) => window.__LAT.run(s), { kind: 'pole', kmh: 30, z: 0.4, y: 0.5, plate: true });
    const tear = await page.evaluate((s) => window.__LAT.run(s), { kind: 'wall', kmh: 90, plate: true });
    // f: the worst step of a 60 km/h pole hit at 4x CPU slowdown (R32's method: warm up, then the median of three)
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (let i = 0; i < 1; i++) await page.evaluate((s) => window.__LAT.run(s), { kind: 'pole', kmh: 60, after: 0.4 });
    const runs = []; for (let i = 0; i < 3; i++) runs.push(await page.evaluate((s) => window.__LAT.run(s), { kind: 'pole', kmh: 60, after: 0.4 }));
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    runs.sort((a, b) => a.worstStepMs - b.worstStepMs); const slow = runs[1];
    const all = Object.entries(hits), fails = [];
    const chk = (name, ok, why) => { if (!ok) fails.push(name + ': ' + why); };
    for (const [k, r] of all) {
      chk('a', r.stretchPeak <= 1.6 && r.stretchEnd <= 1.6, `${k} edge stretch ${r.stretchPeak}/${r.stretchEnd}`);
      chk('a', r.followPeak <= 1 && r.followEnd <= 1, `${k} vertex vs frame ${r.followPeak}/${r.followEnd}`);
      chk('c', Math.abs(r.settled - r.peak) <= 0.1 * r.peak || r.peak === 0, `${k} settled ${r.settled} vs peak ${r.peak}`);
      chk('d', Math.abs(r.settled - r.D) <= 0.15 * r.D, `${k} settled ${r.settled} vs crushDepthM ${r.D}`);
      chk('g', r.depth120 >= 0.9 * r.settled, `${k} depth at 0.12 s ${r.depth120} vs final ${r.settled}`);
    }
    for (const s of SPEEDS) { const p = hits['pole' + s], w = hits['wall' + s]; chk('b', p.widthEnd < 0.5, `pole${s} width ${p.widthEnd}`); chk('b', w.spanEnd >= 0.8 * 1.8, `wall${s} span ${w.spanEnd}`); }
    chk('e', ['pole60', 'wall60', 'bar60'].every((k) => hits[k].cabinMaxM < 0.05), `cabin ${['pole60', 'wall60', 'bar60'].map((k) => hits[k].cabinMaxM).join('/')}`);
    chk('f', slow.worstStepMs < 8 && slow.memMB < 10, `4x worst step ${slow.worstStepMs} ms, ${slow.memMB} MB`);
    chk('h', corner.armsAlive.some((n) => n === 0) && corner.armsAlive.some((n) => n > 0) && !corner.torn && corner.plateNodeY.every((y, i) => y < corner.plateNodeY0[i] + 0.02), `corner 30: arms alive per plate node ${corner.armsAlive}, torn ${corner.torn}`);
    chk('h', tear.torn && tear.attachBroken === tear.attach && tear.plateLowestY > -0.015, `head-on 90: torn ${tear.torn}, ${tear.attachBroken}/${tear.attach}, lowest ${tear.plateLowestY}`);
    const row = (r) => ({ D: r.D, peak: r.peak, at2s: r.settled, t120: r.depth120, width: r.widthEnd, span: r.spanEnd, stretch: r.stretchPeak + '/' + r.stretchEnd, follow: r.followPeak + '/' + r.followEnd, cabinCm: +(r.cabinMaxM * 100).toFixed(1), worstMs: r.worstStepMs });
    const measured = { fails: fails.slice(0, 14), failCount: fails.length, nodes: hits.pole60.nodes, beams: hits.pole60.beams, verts: hits.pole60.verts, memMB: slow.memMB, worstStepAt4xMs: slow.worstStepMs, corner30: { broken: `${corner.attachBroken}/${corner.attach}`, armsAlive: corner.armsAlive, torn: corner.torn }, tear90: { torn: tear.torn, broken: `${tear.attachBroken}/${tear.attach}`, lowestY: tear.plateLowestY }, hits: Object.fromEntries(all.map(([k, r]) => [k, row(r)])) };
    return { pass: fails.length === 0, measured };
  },
};
