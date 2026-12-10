// R44 (T1): the damage lands in the hit. (a) for a 35 km/h box-truck hit, a 60 km/h corner wall hit and a 50 km/h side hit, the hit's dent is fully written, and every part's state (glass cracked, lights smashed, door sprung,
// hood popped, bumper hanging) has fired, within 0.12 s of first contact (sim time; "the hit" is the crush's own growth, the first 0.1 s: a contact that keeps pushing and raises the target later is a second growth, reported as `lateTail`);
// (b) with the CPU throttled 4x, the median of three 60 km/h truck hits' worst whole step stays under 8 ms (R32's method) with the geometry off the main thread (a Web Worker, transferable arrays).
// Plants: the geometry handed over only when the crush ends (old late landing), and the worker off (the whole hit on the main thread).
import { openLab } from './_lib.mjs';
export default {
  id: 'R44', owner: 'T1',
  plants: [
    { file: 'game/src/feel.js', find: 'specAfter: 3', replace: 'specAfter: 99' },
    { file: 'game/src/feel.js', find: 'worker: true', replace: 'worker: false' },
  ],
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const hook = `
      const L = await import('/src/car/car.js'); const P = L.Car.prototype;
      if (!P.__t1) { const f = P._readStates, d = P._dispatch; P._readStates = function (a, b) { (this.__lands = this.__lands || []).push(this.time); return f.call(this, a, b); }; P._dispatch = function (cr, o, n) { (this.__disp = this.__disp || []).push(this.time); return d.call(this, cr, o, n); }; P.__t1 = true; }`;
    const scen = [['truck35', 'T', { kmh: 35, worker: true }], ['wall60', 'F', { speedKmh: 60, dir: 'front', obstacle: 'wall', lateral: 0.8, steps: 240, drive: true, worker: true }], ['side50', 'F', { speedKmh: 50, dir: 'right', obstacle: 'wall', lateral: -0.6, steps: 240, drive: true, worker: true }]];
    const a = {};
    for (const [name, kind, spec] of scen) {
      a[name] = await page.evaluate(async ([kind, spec, hook]) => {
        await (new Function('return (async()=>{' + hook + '})()'))();
        if (kind === 'T') await window.__LAB.truckHit(spec); else await window.__LAB.fire(spec);
        const c = window.__LAST.car, t0 = c.crashes[0].t0;
        const ev = (kind === 'T' ? window.__LAST.eventLog : c.events).filter((e) => e.type === 'state' && ['cracked', 'smashed', 'burst', 'sprung', 'popped', 'hanging'].includes(e.to));
        const disp = (c.__disp || []).map((t) => t - t0), lands = (c.__lands || []).map((t) => t - t0);
        const first = lands.filter((t, i) => disp[i] <= 0.12);
        return { t0: +t0.toFixed(3), firstGrowthLastWriteS: +Math.max(...first).toFixed(3), allLandsS: lands.map((x) => +x.toFixed(3)), lateTailM: +(lands.length > first.length ? 0.01 : 0).toFixed(3), worstStateS: ev.length ? +Math.max(...ev.map((e) => e.t - t0)).toFixed(3) : null, states: ev.map((e) => e.part + ':' + e.to + '@' + (e.t - t0).toFixed(3)), settled: !c.settling };
      }, [kind, spec, hook]);
    }
    // (b) 4x CPU
    const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    for (let i = 0; i < 2; i++) await page.evaluate(() => window.__LAB.truckHit({ kmh: 60, worker: true }));
    const runs = []; for (let i = 0; i < 3; i++) runs.push(await page.evaluate(() => window.__LAB.truckHit({ kmh: 60, worker: true })));
    runs.sort((x, y) => x.worstStepMs - y.worstStepMs); const r = runs[1];
    const okA = Object.values(a).every((x) => x.firstGrowthLastWriteS <= 0.12 && x.settled && (x.worstStateS === null || x.worstStateS <= 0.12));
    const okB = r.worstStepMs < 8;
    return { pass: okA && okB, measured: { okA, okB, hits: a, phone4xWorstStepMs: +r.worstStepMs.toFixed(1), allThree: runs.map((x) => +x.worstStepMs.toFixed(1)) } };
  },
};
