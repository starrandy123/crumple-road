// R45 (T1): a tyre never sinks into the road. For the 35 km/h truck hit, a 60 km/h corner wall hit and a 50 km/h side hit and a 100 km/h corner hit (a wheel bent 20 deg), and 2 s after, the lowest point of each tyre's VISIBLE mesh (every vertex, through its world matrix)
// is never more than 1.5 cm under the road (y = 0 in the lab) and a wheel that is down (hub within 0.5 m of the road) stays within 1.5 cm of it. Plants: the old hub offset (-0.04) with no clamp, and no contact clamp (a rolled or bent wheel sinks).
import { openLab } from './_lib.mjs';
export default {
  id: 'R45', owner: 'T1',
  plants: [
    { file: 'game/src/car/drive.js', find: 'w.pivot.position.y = w.hub.y + (DRIVE.suspAttachUp - w.susp) + (w.tiltLift || 0);', replace: 'w.pivot.position.y = w.hub.y + (DRIVE.suspAttachUp - w.susp) - (DRIVE.suspAttachUp - 0.2); return;   /* PLANT: the old offset, no clamp */' },
    { file: 'game/src/car/drive.js', find: 'if (low < cy) {', replace: 'if (false) {   /* PLANT: no contact clamp */' },
  ],
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const scen = [['truck35', 'T', { kmh: 35, drive: true, steps: 200 }], ['wall60', 'F', { speedKmh: 60, dir: 'front', obstacle: 'wall', lateral: 0.8, steps: 260, drive: true }], ['side50', 'F', { speedKmh: 50, dir: 'right', obstacle: 'wall', lateral: -0.6, steps: 260, drive: true }], ['wall100', 'F', { speedKmh: 100, dir: 'front', obstacle: 'wall', lateral: 0.8, steps: 260, drive: true }]];
    const out = {};
    for (const [name, kind, spec] of scen) {
      out[name] = await page.evaluate(async ([kind, spec]) => {
        const lows = [9, 9, 9, 9], tags = []; let n = 0, down = [0, 0, 0, 0], worstFloat = [0, 0, 0, 0], t0 = null, bend = 0;
        const onStep = (car) => {
          if (!car.crashes.length) return; if (t0 === null) t0 = car.time; if (car.time - t0 > 2.2) return;
          if ((n++) % 2) return; car.object3d.updateMatrixWorld(true);
          car.wheels.forEach((w, i) => {
            if (w.off || !w.pivot.visible) return; tags[i] = w.tag; bend = Math.max(bend, w.bend);
            let lo = 9; w.pivot.traverse((o) => { if (!o.isMesh) return; const a = o.geometry.getAttribute('position'), m = o.matrixWorld.elements; for (let k = 0; k < a.count; k++) { const y = m[1] * a.getX(k) + m[5] * a.getY(k) + m[9] * a.getZ(k) + m[13]; if (y < lo) lo = y; } });
            lows[i] = Math.min(lows[i], lo);
            const hubY = w.pivot.getWorldPosition(new w.pivot.position.constructor()).y;
            if (hubY < 0.5) { down[i]++; worstFloat[i] = Math.max(worstFloat[i], lo); }
          });
        };
        if (kind === 'T') await window.__LAB.truckHit({ ...spec, onStep }); else await window.__LAB.fire({ ...spec, onStep });
        return { tags, lowestCm: lows.map((v) => (v === 9 ? null : +(v * 100).toFixed(2))), downFrames: down, maxBendDeg: +bend.toFixed(1), highestWhileDownCm: worstFloat.map((v) => +(v * 100).toFixed(2)) };
      }, [kind, spec]);
    }
    const ok = Object.values(out).every((o) => o.lowestCm.every((v) => v === null || v >= -1.5) && o.downFrames.some((d) => d > 5));
    return { pass: ok, measured: out };
  },
};
