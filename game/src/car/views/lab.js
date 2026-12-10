// The test lab: fire a car at a wall or a pole from any side, then read what the geometry says. Used by tests/req/*.mjs and the shots.
// Measurement functions here READ the vertices (rest and dented); they never infer.
import * as THREE from 'three';
import { createPhysics } from '../physics.js';
import { loadCarFamily } from '../models.js';
import { STEP } from '../../feel.js';
import { makeStage } from './stage.js';
import { attachDrive } from '../drive.js';

let familyP = null;
const SPIN = -1;   // Jolt's wheel angular velocity for forward travel in our frame
export async function createLab() {
  const family = await (familyP || (familyP = loadCarFamily()));
  const lab = {
    family,
    /**
     * fire({ speedKmh, dir:'front'|'rear'|'left'|'right', obstacle:'wall'|'pole', lateral (m, along the obstacle face, chassis frame), seed, steps, scene })
     * The car travels along its own `dir` (front = nose first). Returns { car, phys, steps }.
     */
    async fire({ speedKmh = 50, dir = 'front', obstacle = 'wall', lateral = 0, seed = 1, steps = 240, scene = null, recordInputs = null, drive = false, settle = 45, noCrumple = false, afterS = null, worker = false, onStep = null } = {}) {
      if (lab.last) { for (const c of lab.last.cars || [lab.last.car]) if (c && c.stopGeometryWorker) c.stopGeometryWorker(); lab.last.phys.dispose(); lab.last = null; }      // one Jolt world at a time: each holds megabytes of the wasm heap
      const phys = await createPhysics({ seed });
      const car = family.makeHero({ seed });
      if (noCrumple) for (const p of car.panels) for (const m of p.meshes) m.crumple = null;
      if (worker) await car.startGeometryWorker();
      if (scene) scene.add(car.object3d);
      const sh = car.shell, v = speedKmh / 3.6;
      // travel axis in world: front = -z, rear = +z, right = +x, left = -x (the car sits at yaw 0)
      const axis = { front: [0, 0, -1], rear: [0, 0, 1], right: [1, 0, 0], left: [-1, 0, 0] }[dir];
      const ext = { front: -sh.min.z, rear: sh.max.z, right: sh.max.x, left: -sh.min.x }[dir];
      const lat = (dir === 'front' || dir === 'rear') ? [1, 0, 0] : [0, 0, 1];
      phys.addStaticBox({ center: [0, -1, 0], half: [300, 1, 300], kind: 'road', friction: drive ? 1.0 : 0 });   // a driven car needs a road that grips
      const arrive = 0.8, dist = v * arrive + ext;
      const wallC = axis.map((a, i) => a * (dist + 1) + (lat[i] * lateral));
      const poleY = 0.42, half = obstacle === 'pole' ? [0.15, 0.2, 0.15] :   // a 0.4 m bollard, 30 cm square, its top below the beltline
         (axis[0] !== 0 ? [1, 2, 12] : [12, 2, 1]);
      if (obstacle === 'wall') { wallC[0] = axis[0] ? wallC[0] : 0; wallC[2] = axis[2] ? wallC[2] : 0; }
      const cy = obstacle === 'pole' ? poleY : 1.5;
      const wallId = obstacle === 'none' ? null : phys.addStaticBox({ center: [wallC[0], cy, wallC[2]], half, kind: 'barrier' });
      if (scene && obstacle === 'pole') { const m = new THREE.Mesh(new THREE.BoxGeometry(half[0] * 2, half[1] * 2, half[2] * 2), new THREE.MeshStandardMaterial({ color: 0x9ca0a4, roughness: 0.85 })); m.position.set(wallC[0], cy, wallC[2]); m.castShadow = m.receiveShadow = true; scene.add(m); }
      car.attach(phys, { position: [0, drive ? 0.75 : 0.322, 0], speedKmh: 0, seed });
      if (drive) { attachDrive(car, phys); for (let i = 0; i < settle; i++) { car.drive.update(); phys.step(); car.update(); car.drive.syncWheels(); } }
      car.handle.setVelocity([axis[0] * v, 0, axis[2] * v]);
      if (drive) for (let i = 0; i < 4; i++) car.drive.constraint.GetWheel(i).SetAngularVelocity(SPIN * v / car.model.spec.radius);   // the wheels already turn at road speed
      const rec = [];
      const speeds = [];   // [time, km/h] after every step: the speed the car really had and lost
      for (let i = 0; i < steps; i++) { if (worker) while (car.geometryDue()) await car.geometryWait(); if (afterS !== null && car.crashes.length && car.time >= car.crashes[0].t0 + afterS) break; if (drive) car.drive.update(); phys.step(); car.update(); if (drive) car.drive.syncWheels(); if (onStep) onStep(car); if (recordInputs) rec.push(car.snapshot()); const vv = car.handle.velocity(); speeds.push([car.time, Math.hypot(vv[0], vv[1], vv[2]) * 3.6]); }
      if (worker) while (car.jobs.length) await car.geometryWait();
      return (lab.last = { car, phys, steps, hashes: rec, wallId, speeds });
    },
    /** L3 (R46 f): TWO heroes in one physics world, side by side, each driven nose-first into its own wall at kmh. Returns every whole step's ms (phys.step + both cars' update). */
    /** L4 R46 h: the GPU skin read back from a render (one float target) against the CPU copy, in metres. */
    gpuCheck(car) { const r = new THREE.WebGLRenderer({ canvas: document.createElement('canvas'), antialias: false }); try { return car.frame.gpuCheck(r); } finally { r.dispose(); } },
    async twinHit({ kmh = 60, seed = 1, steps = 150 } = {}) {
      if (lab.last) { for (const c of lab.last.cars || [lab.last.car]) if (c && c.stopGeometryWorker) c.stopGeometryWorker(); lab.last.phys.dispose(); lab.last = null; }
      const phys = await createPhysics({ seed }), cars = [lab.family.makeHero({ seed }), lab.family.makeHero({ seed: seed + 1 })];
      phys.addStaticBox({ center: [0, -1, 0], half: [300, 1, 300], kind: 'road', friction: 0 });
      const v = kmh / 3.6, sh = cars[0].shell, dist = v * 0.8 + -sh.min.z;
      cars.forEach((c, i) => { const x = i ? 6 : -6; phys.addStaticBox({ center: [x, 1.5, -(dist + 1)], half: [3, 2, 1], kind: 'barrier' }); c.attach(phys, { position: [x, 0.322, 0], speedKmh: 0, seed }); c.handle.setVelocity([0, 0, -v]); });
      const ms = [];
      for (let i = 0; i < steps; i++) { const t = performance.now(); phys.step(); for (const c of cars) c.update(); ms.push(performance.now() - t); }
      lab.last = { car: cars[0], cars, phys, steps, ms }; return lab.last;
    },
    /** The DRIVEN hero (vehicle controller on) hits a kinematic saloon from behind: heroKmh into a car going carKmh. Returns the speed lost and the crash's dV. */
    async trafficHit({ heroKmh = 130, carKmh = 80, seed = 1 } = {}) {
      if (lab.last) { for (const c of lab.last.cars || [lab.last.car]) if (c && c.stopGeometryWorker) c.stopGeometryWorker(); lab.last.phys.dispose(); lab.last = null; }
      const phys = await createPhysics({ seed }), car = lab.family.makeHero({ seed }), t = lab.family.makeTraffic('saloon', '#B8322C');
      phys.addStaticBox({ center: [0, -1, 0], half: [300, 1, 300], kind: 'road', friction: 1.0 });
      car.attach(phys, { position: [0, 0.75, 0], speedKmh: 0, seed }); attachDrive(car, phys);
      for (let i = 0; i < 45; i++) { car.drive.update(); phys.step(); car.update(); car.drive.syncWheels(); }
      const v = heroKmh / 3.6; car.handle.setVelocity([0, 0, -v]);
      for (let i = 0; i < 4; i++) car.drive.constraint.GetWheel(i).SetAngularVelocity(SPIN * v / car.model.spec.radius);
      const h = phys.addKinematicVehicle({ object3d: t.object3d, half: t.half, mass: t.mass, kind: 'saloon' });
      let z = -20; const vc = carKmh / 3.6, pose = () => h.setPose(new THREE.Vector3(0, t.half[1] + 0.05, z), new THREE.Quaternion());
      pose(); const speeds = [];
      for (let i = 0; i < 420; i++) { if (!h.isDynamic) { z -= vc / 60; pose(); } car.drive.update(); phys.step(); car.update(); car.drive.syncWheels(); const vv = car.handle.velocity(); speeds.push([car.time, Math.hypot(vv[0], vv[1], vv[2]) * 3.6]); }
      lab.last = { car, phys, steps: 420, speeds }; return lab.last;
    },
    /** B1: the hero (not driven) at kmh into the TAIL of a stationary box truck, 300 steps. Returns { car, phys }; the car keeps every event it pushed. */
    async truckHit({ kmh = 60, seed = 1, steps = 300, scene = null, noCrumple = false, afterS = null, worker = false, drive = false, onStep = null } = {}) {
      if (lab.last) { for (const c of lab.last.cars || [lab.last.car]) if (c && c.stopGeometryWorker) c.stopGeometryWorker(); lab.last.phys.dispose(); lab.last = null; }
      const phys = await createPhysics({ seed }), car = lab.family.makeHero({ seed }), t = lab.family.makeTraffic('boxtruck', '#E8E4DA');
      if (scene) { scene.add(car.object3d); scene.add(t.object3d); }
      if (noCrumple) for (const p of car.panels) for (const m of p.meshes) m.crumple = null;
      phys.addStaticBox({ center: [0, -1, 0], half: [300, 1, 300], kind: 'road', friction: 0 });
      if (worker) await car.startGeometryWorker();
      car.attach(phys, { position: [0, drive ? 0.75 : 0.322, 0], speedKmh: 0, seed });
      if (drive) { attachDrive(car, phys); for (let i = 0; i < 45; i++) { car.drive.update(); phys.step(); car.update(); car.drive.syncWheels(); } }
      const v = kmh / 3.6; car.handle.setVelocity([0, 0, -v]);
      const h = phys.addKinematicVehicle({ object3d: t.object3d, half: t.half, mass: t.mass, kind: 'boxtruck' });
      const z = -(v * 0.8 + (-car.shell.min.z) + t.half[2]);
      const pose = () => h.setPose(new THREE.Vector3(0, t.half[1] + 0.05, z), new THREE.Quaternion());
      pose(); const log = [], doorLog = [], stepMs = [], physMs = [];
      for (let i = 0; i < steps; i++) { if (worker) while (car.geometryDue()) await car.geometryWait(); if (afterS !== null && car.crashes.length && car.time >= car.crashes[0].t0 + afterS) break; if (!h.isDynamic) pose(); const ts = performance.now(); if (drive) car.drive.update(); phys.step(); const tp = performance.now() - ts; car.update(); physMs.push(tp); if (drive) car.drive.syncWheels(); stepMs.push(performance.now() - ts); if (onStep) onStep(car); for (const e of car.events) log.push(e); car.events.length = 0; const dn = car.parts.get('door_FL'); doorLog.push([car.time, dn.node.quaternion.angleTo(dn.homeQuat)]); }
      if (worker) while (car.jobs.length) await car.geometryWait();
      return (lab.last = { car, phys, steps, truck: t, eventLog: log, doorLog, stepMs, physMs });
    },
    /** B1: the hood's top surface along its centre line (|x| < 0.03) after the hit: [[rest z, y now], ...] sorted along the car (by where each vertex WAS: the sheet's own order), the highest vertex of each 3 cm bucket. */
    hoodProfile(car) {
      const hood = car.parts.get('hood'), buckets = new Map();
      for (const m of hood.meshes) { if (m.cavity || !m.isPaint) continue; const r = m.restC, d = m.disp;
        for (let i = 0; i < r.length; i += 3) { if (Math.abs(r[i]) > 0.03) continue; const k = Math.round((r[i + 2]) / 0.03), y = r[i + 1] + d[i + 1], z = r[i + 2]; const b = buckets.get(k); if (!b || y > b[1]) buckets.set(k, [z, y]); } }
      return [...buckets.values()].sort((a, b) => a[0] - b[0]);
    },
    /** B1: the outer skin of the most dented door along z at its mid height, after the hit: [[z, |x|], ...]. */
    doorProfile(car) {
      let best = null;
      for (const n of ['door_FL', 'door_FR', 'door_RL', 'door_RR']) { const p = car.parts.get(n); let mx = 0; for (const m of p.meshes) if (!m.cavity && m.maxDisp > mx) mx = m.maxDisp; if (!best || mx > best.mx) best = { n, p, mx }; }
      const { n, p } = best, b = p.bounds, ym = (b.min.y + b.max.y) / 2, buckets = new Map();
      for (const m of p.meshes) { if (m.cavity || !m.isPaint) continue; const r = m.restC, d = m.disp;
        for (let i = 0; i < r.length; i += 3) { if (Math.abs(r[i + 1] - ym) > 0.05) continue; const k = Math.round(r[i + 2] / 0.04), x = Math.abs(r[i] + d[i]); const bk = buckets.get(k); if (!bk || x > bk[1]) buckets.set(k, [r[i + 2], x]); } }
      return { door: n, maxDispM: best.mx, line: [...buckets.values()].sort((a, c) => a[0] - c[0]) };
    },
    /** B1 round 1: seams. For every dentable part that has not torn, the vertex pairs within 1 mm at rest (across the part's meshes too): how many are farther apart than 1 mm now. */
    // a pair is torn when it ends over 1.25 mm apart: 1 mm plus the cabin clamp's own 1 mm stand-off (clipToBox) at a box face
    measureSeams(car) {
      let pairs = 0, torn = 0, worst = 0; const per = {};
      for (const p of car.panels) {
        if (p.state === 'torn') { torn++; continue; }
        const cells = new Map(), all = [];
        for (const m of p.meshes) { if (m.cavity) continue; const r = m.restC, d = m.disp; for (let i = 0; i < r.length; i += 3) all.push([r[i], r[i + 1], r[i + 2], r[i] + d[i], r[i + 1] + d[i + 1], r[i + 2] + d[i + 2]]); }
        const key = (a, b, c) => a + ',' + b + ',' + c;
        all.forEach((v, n) => { const k = key(Math.round(v[0] * 1000), Math.round(v[1] * 1000), Math.round(v[2] * 1000)); const l = cells.get(k); if (l) l.push(n); else cells.set(k, [n]); });
        let bad = 0;
        for (const v of all) {
          const cx = Math.round(v[0] * 1000), cy = Math.round(v[1] * 1000), cz = Math.round(v[2] * 1000);
          for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) { const l = cells.get(key(cx + dx, cy + dy, cz + dz)); if (!l) continue; for (const n of l) { const w = all[n]; if (w === v) continue; if (Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) >= 0.001) continue; pairs++; const dd = Math.hypot(v[3] - w[3], v[4] - w[4], v[5] - w[5]); if (dd > worst) worst = dd; if (dd > 0.00125) bad++; } }
        }
        per[p.name] = bad;
      }
      return { pairs, tornSkipped: torn, worstGapM: worst, bad: Object.values(per).reduce((a, b) => a + b, 0), per };
    },
    /** B1 round 1: what an opened hole can show. */
    measureExposed(car) {
      const out = { cavities: [], underbody: [] };
      car.object3d.traverse((o) => { if (!o.isMesh) return; const m = o.material; if (o.name.startsWith('cavity_')) out.cavities.push({ name: o.name, type: m.type, color: m.color.getHex(), roughness: m.roughness, metalness: m.metalness }); else if (m.name === 'underbody') out.underbody.push({ name: o.name, type: m.type, color: m.color.getHex(), roughness: m.roughness, metalness: m.metalness }); });
      return out;
    },
    // ---- measurements (read from the vertices) ----
    /** R1: where is the biggest dent, and how far does it reach. */
    measureLocality(car, contact) {
      const cr = car.crashes[0]; const R = Math.max(cr.R || (0.30 + 0.5 * cr.target), cr.target * Math.PI / (2 * 0.6)), P = contact || cr.centroid;   // `contact`: the obstacle's own place, known to the test, never the car's record
      let best = { d: 0 }, sumFar = 0, nFar = 0;
      for (const p of car.panels) for (const m of p.meshes) {
        if (m.cavity || !m.isPaint) continue;
        const r = m.restC, d = m.disp;
        for (let i = 0; i < r.length; i += 3) {
          const mag = Math.hypot(d[i], d[i + 1], d[i + 2]);
          if (mag > best.d) best = { d: mag, at: [r[i], r[i + 1], r[i + 2]], panel: p.name };
          if (Math.hypot(r[i] - P[0], r[i + 1] - P[1], r[i + 2] - P[2]) > 2 * R) { sumFar += mag; nFar++; }
        }
      }
      const dist = Math.hypot(best.at[0] - P[0], best.at[1] - P[1], best.at[2] - P[2]);
      return { R, contact: P, maxDispM: best.d, maxAt: best.at, panel: best.panel, distFromContactM: dist, meanFarM: sumFar / Math.max(1, nFar), nFar, crushTargetM: cr.target };
    },
    /** R3: the hood's centre line, its crease and its sideways motion. */
    measureHood(car) {
      const hood = car.parts.get('hood'); const L = hood.fold.L, z0 = hood.fold.leadZ;
      let maxUp = 0, upAt = 0, outward = 0; const cand = [];
      for (const m of hood.meshes) {
        if (m.cavity || !m.isPaint) continue;
        const r = m.restC, d = m.disp;
        for (let i = 0; i < r.length; i += 3) {
          if (Math.abs(r[i]) < 0.03) cand.push([r[i + 2], r[i + 1], d[i + 2], d[i + 1]]);
          if (d[i + 1] > maxUp) { maxUp = d[i + 1]; upAt = (r[i + 2] - z0) / L; }
          outward = Math.max(outward, Math.abs(r[i] + d[i]) - Math.abs(r[i]));
        }
      }
      // the centre line: the upper skin at REST (highest y per z bucket), then the same vertices after the hit
      const buckets = new Map(); for (const q of cand) { const k = Math.round(q[0] / 0.03); const b = buckets.get(k); if (!b || q[1] > b[1]) buckets.set(k, q); }
      const line = [...buckets.values()].sort((a, b) => a[0] - b[0]);
      const len = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };
      const rest = line.map((q) => [q[0], q[1]]), now = line.map((q) => [q[0] + q[2], q[1] + q[3]]);
      const lenRest = len(rest), lenNow = len(now);
      // P2b: the up creases of the centre line = local maxima of the vertical displacement (dy) above 0.05 m, found over a +-4 sample window, then merged when closer than 0.15 m
      const dy = line.map((q) => q[3]), peaks = [];
      for (let i = 0; i < dy.length; i++) { if (dy[i] <= 0.05) continue; let isMax = true; for (let k = Math.max(0, i - 4); k <= Math.min(dy.length - 1, i + 4); k++) if (dy[k] > dy[i]) isMax = false; if (isMax && !(peaks.length && Math.abs(line[i][0] - peaks[peaks.length - 1]) < 0.15)) peaks.push(line[i][0]); }
      return { upCreases: peaks.length, lengthRest: lenRest, lengthNow: lenNow, lengthChangePct: Math.abs(lenNow - lenRest) / lenRest * 100, maxRiseM: maxUp, creaseAtFraction: upAt, outwardM: outward, hoodL: L, samples: line.length };
    },
    /** R4: the closest any dented vertex came to the passenger cell (box from the REST shell and the design's caps). */
    measureCell(car, caps) {
      const sh = car.shell; const xs = [];
      for (const n of ['door_FL', 'door_FR', 'door_RL', 'door_RR']) for (const m of car.parts.get(n).meshes) { if (!m.isPaint) continue; for (let i = 0; i < m.restC.length; i += 3) xs.push(Math.abs(m.restC[i])); }
      xs.sort((a, b) => a - b); const doorX = xs[Math.floor(xs.length * 0.99)];
      const box = { min: [-(doorX - caps.side), sh.min.y + 0.05, sh.min.z + caps.front], max: [doorX - caps.side, sh.max.y - caps.roof, sh.max.z - caps.rear] };
      let minDist = Infinity, worst = null, n = 0;
      const hoodBox = { min: box.min.slice(), max: box.max.slice() }; hoodBox.min[2] = car.parts.get('hood').bounds.max.z;   // the hood's own limit: the windshield's plane
      for (const p of car.panels) for (const m of p.meshes) {
        if (m.cavity || !m.isPaint) continue;
        const bx = p.name === 'hood' ? hoodBox : box;
        const r = m.restC, d = m.disp;
        for (let i = 0; i < r.length; i += 3) {
          if (d[i] === 0 && d[i + 1] === 0 && d[i + 2] === 0) continue;
          const q = [r[i], r[i + 1], r[i + 2]];
          const restInside = q[0] > bx.min[0] && q[0] < bx.max[0] && q[1] > bx.min[1] && q[1] < bx.max[1] && q[2] > bx.min[2] && q[2] < bx.max[2];
          if (restInside) continue;                              // the hood over the engine bay starts inside the box's z range: judged by its displacement, not its rest place
          n++;
          const x = q[0] + d[i], y = q[1] + d[i + 1], z = q[2] + d[i + 2];
          const dx = Math.max(bx.min[0] - x, 0, x - bx.max[0]), dy = Math.max(bx.min[1] - y, 0, y - bx.max[1]), dz = Math.max(bx.min[2] - z, 0, z - bx.max[2]);
          const out = Math.hypot(dx, dy, dz);
          const dist = out > 0 ? out : -Math.min(x - bx.min[0], bx.max[0] - x, y - bx.min[1], bx.max[1] - y, z - bx.min[2], bx.max[2] - z);
          if (dist < minDist) { minDist = dist; worst = { panel: p.name, at: [x, y, z] }; }
        }
      }
      return { minDistM: minDist, worst, damagedVertices: n, box };
    },
    /** Round 1: stretch. Per dented panel: the longest triangle edge now over its rest length (tessellated meshes). */
    measureStretch(car, only) {
      let worst = 1, where = null;
      for (const p of car.panels) { if (only && p.name !== only) continue; for (const m of p.meshes) {
        if (m.cavity || !m.solver) continue;
        const r = m.restC, d = m.disp, n = r.length / 9;
        for (let t = 0; t < n; t++) { const o = t * 9;
          for (let e = 0; e < 3; e++) { const a = o + e * 3, b = o + ((e + 1) % 3) * 3;
            if (d[a] === 0 && d[a + 1] === 0 && d[a + 2] === 0 && d[b] === 0 && d[b + 1] === 0 && d[b + 2] === 0) continue;
            const l0 = Math.hypot(r[a] - r[b], r[a + 1] - r[b + 1], r[a + 2] - r[b + 2]); if (l0 < 0.02) continue;   // micro edges of the tessellation are not an edge of the sheet
            const l1 = Math.hypot(r[a] + d[a] - r[b] - d[b], r[a + 1] + d[a + 1] - r[b + 1] - d[b + 1], r[a + 2] + d[a + 2] - r[b + 2] - d[b + 2]);
            if (l1 / l0 > worst) { worst = l1 / l0; where = p.name + '@' + [r[a], r[a + 1], r[a + 2], l0, d[a], d[a + 1], d[a + 2], d[b], d[b + 1], d[b + 2]].map((v) => +v.toFixed(3)).join(','); } } } } }
      return { worstEdgeRatio: worst, panel: where };
    },
    /** Round 1: the hood's surface area change, its worst edge, whether any vertex enters the cabin box or passes the windshield plane. */
    measureHoodSheet(car, caps) {
      const hood = car.parts.get('hood'); let a0 = 0, a1 = 0, worst = 1, pastWs = 0;
      const cell = this.measureCell(car, caps);
      for (const m of hood.meshes) { if (m.cavity || !m.solver) continue;
        const r = m.restC, d = m.disp, n = r.length / 9;
        for (let t = 0; t < n; t++) { const o = t * 9;
          const tri = (k) => { const P = [], Q = []; for (let v = 0; v < 3; v++) { const i = o + v * 3; P.push([r[i], r[i + 1], r[i + 2]]); Q.push([r[i] + (k ? d[i] : 0), r[i + 1] + (k ? d[i + 1] : 0), r[i + 2] + (k ? d[i + 2] : 0)]); } return k ? Q : P; };
          const area = (T) => { const u = [T[1][0] - T[0][0], T[1][1] - T[0][1], T[1][2] - T[0][2]], w = [T[2][0] - T[0][0], T[2][1] - T[0][1], T[2][2] - T[0][2]]; return 0.5 * Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); };
          a0 += area(tri(0)); a1 += area(tri(1)); }
        for (let i = 0; i < r.length; i += 3) if (r[i + 2] + d[i + 2] > hood.bounds.max.z + 1e-4) pastWs++; }
      const st = this.measureStretch(car, 'hood');
      return { areaChangePct: Math.abs(a1 - a0) / a0 * 100, worstEdgeRatio: st.worstEdgeRatio, cellMinDistM: cell.minDistM, pastWindshieldPlane: pastWs };
    },
    torn(car) {
      const out = {}; for (const [n, p] of car.parts) if (p.state === 'torn' && !/^(glass|light|mirror)/.test(n)) out[n] = p.depth;
      return { torn: out, freeBodies: car.debris.length, wheelsOff: car.wheels.filter((w) => w.off).length };
    },
  };
  /** R6: a 150 km/h head-on, then the barrier is lifted and the gas held 3 s. */
  /** B1 shots: the truck hit staged and rendered `afterS` seconds after the first contact. */
  lab.shotTruck = async function (canvas, w, h, spec, cam) {
    lab.stage = lab.stage || makeStage({ canvas, width: w, height: h, pixelRatio: 1 });
    const st = lab.stage; st.resize(w, h);
    const keep = st.scene.children.length;
    const r = await lab.truckHit({ ...spec, scene: st.scene, steps: 600 }); st.applyEnv(r.car.object3d);
    st.scene.children.slice(keep).forEach((o) => { o.userData.shotProp = true; });
    r.car.object3d.updateMatrixWorld(true);
    const hp = r.car.handle.pose().p;
    st.camera.aspect = w / h; st.camera.fov = cam.fov || 40;
    st.camera.position.set(hp[0] + cam.pos[0], cam.pos[1], hp[2] + cam.pos[2]); st.camera.lookAt(hp[0] + cam.look[0], cam.look[1], hp[2] + cam.look[2]); st.camera.updateProjectionMatrix(); st.camera.updateMatrixWorld();
    st.followSun(new THREE.Vector3(hp[0], 0, hp[2]));
    st.renderer.render(st.scene, st.camera);
    return r;
  };
  lab.wreckDrives = async function (speedKmh = 150) {
    const r = await lab.fire({ speedKmh, dir: 'front', obstacle: 'wall', drive: true, steps: 150 });
    const { car, phys } = r; const d = car.drive;
    phys.removeBody(r.wallId);
    for (let i = 0; i < 90; i++) { d.update(); phys.step(); car.update(); d.syncWheels(); }   // let it settle and stop
    const v0 = d.forwardSpeedKmh(); d.gas = true;
    for (let i = 0; i < 180; i++) { d.update(); phys.step(); car.update(); d.syncWheels(); }
    return { health: car.damage.engineHealth, totaled: car.damage.totaled, v0, v1: d.forwardSpeedKmh(), x: car.handle.pose().p[0], loss: 100 - car.damage.engineHealth };
  };
  /** R7: no obstacle, 100 km/h cruise, no steering; heading drift in degrees toward `side` (-1 left, +1 right) after 2 s with the front wheel bent. */
  lab.heading = async function (bendDeg, side = -1) {
    const r = await lab.fire({ speedKmh: 100, dir: 'front', obstacle: 'none', drive: true, steps: 0 });
    const { car, phys } = r; const d = car.drive;
    car.wheels[side < 0 ? 0 : 1].bend = bendDeg; car.wheels[side < 0 ? 0 : 1].bendSide = side;
    const yaw = () => { const q = car.handle.pose().q; const f = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3])); return Math.atan2(f.x, -f.z) * 180 / Math.PI; };
    for (let i = 0; i < 60; i++) { d.update(); phys.step(); car.update(); d.syncWheels(); }   // let the drive settle straight first
    const y0 = yaw();
    for (let i = 0; i < 120; i++) { d.update(); phys.step(); car.update(); d.syncWheels(); }
    return { driftTowardSideDeg: (yaw() - y0) * side, speed: d.forwardSpeedKmh() };
  };
  /** R8: the same seed and inputs, a head-on crash, 600 steps; the hash of every dent vertex and the pose. */
  lab.replay = async function (seed) {
    const r = await lab.fire({ speedKmh: 110, dir: 'front', obstacle: 'wall', drive: true, steps: 600, seed, settle: 30 });
    const car = r.car; const { p, q } = car.handle.pose();
    return { hash: car.snapshot(), pose: p.concat(q), dents: car.measuredCrushM() };
  };
  /** A staged picture: fire a car, then render it from a camera. `stage` is made once per page. */
  lab.shot = async function (canvas, w, h, spec, cam) {
    lab.stage = lab.stage || makeStage({ canvas, width: w, height: h, pixelRatio: 1 });
    const st = lab.stage; st.resize(w, h);
    if (lab.stageCar) { st.scene.remove(lab.stageCar); }
    // remove an earlier pole
    st.scene.children.filter((o) => o.userData.shotProp).forEach((o) => st.scene.remove(o));
    const before = st.scene.children.length;
    const r = await lab.fire({ ...spec, scene: st.scene }); st.applyEnv(r.car.object3d);
    st.scene.children.slice(before).forEach((o) => { o.userData.shotProp = true; });
    if (cam.hide) r.car.object3d.traverse((o) => { if (o.isMesh && cam.hide.includes(o.name)) o.visible = false; });   // a debugging aid for shots: mesh names to leave out
    let hp = r.car.handle.pose().p; const off = cam.rel ? { x: hp[0], y: 0, z: hp[2] } : { x: 0, y: 0, z: 0 };   // rel: the camera and its target are given relative to where the car came to rest
    if (cam.local) { r.car.object3d.updateMatrixWorld(true); const a = r.car.object3d.localToWorld(new THREE.Vector3(...cam.pos)), b = r.car.object3d.localToWorld(new THREE.Vector3(...cam.look)); cam = { ...cam, pos: [a.x, a.y, a.z], look: [b.x, b.y, b.z], rel: false }; off.x = off.y = off.z = 0; }   // local: given in the car's own frame (it may have spun)
    st.camera.fov = cam.fov || 40; st.camera.position.set(cam.pos[0] + off.x, cam.pos[1] + off.y, cam.pos[2] + off.z); st.camera.lookAt(cam.look[0] + off.x, cam.look[1] + off.y, cam.look[2] + off.z); st.camera.updateProjectionMatrix(); st.camera.updateMatrixWorld();
    const c = r.car.object3d.position; st.followSun(new THREE.Vector3(c.x, 0, c.z));
    st.renderer.render(st.scene, st.camera);
    return r;
  };
  /** W1 4b: for every wheel shoved back into its arch, the skin's vertices (displaced) inside the tyre's own cylinder (radius - 5 mm, its width): how many, and the deepest. */
  lab.tyreIntrusion = function (car) {
    const R = car.model.spec.radius - 0.005, hw = car.model.spec.width / 2; let inside = 0, deepest = 0, pushedWheels = 0;
    for (const w of car.wheels) {
      if (!w.pushed || w.off) continue; pushedWheels++; const c = w.pivot.position;
      for (const p of car.panels) for (const m of p.meshes) { if (m.cavity) continue; const r0 = m.restC, d = m.disp;
        for (let i = 0; i < r0.length; i += 3) { if (Math.abs(r0[i] + d[i] - c.x) > hw) continue; const r = Math.hypot(r0[i + 1] + d[i + 1] - c.y, r0[i + 2] + d[i + 2] - c.z); if (r < R) { inside++; deepest = Math.max(deepest, R - r); } } }
    }
    return { pushedWheels, inside, deepestM: deepest };
  };
  /** W1 item 3: the undamaged hero (model 'hero_v2' or 'saloon') seen from 8 orbit views at 1080p, every cavity mesh painted unlit magenta: the pixels of that colour that reach the screen. */
  lab.cavityPixels = async function (canvas, which = 'hero_v2', w = 1920, h = 1080) {
    const st = makeStage({ canvas, width: w, height: h, pixelRatio: 1, shadows: false });
    const car = lab.family.makeHero({ seed: 1, model: which }); car.object3d.position.set(0, car.model.spec.radius, 0); st.scene.add(car.object3d); st.applyEnv(car.object3d); car.object3d.updateMatrixWorld(true);
    const mag = new THREE.MeshBasicMaterial({ color: 0xff00ff, toneMapped: false, side: THREE.DoubleSide }); let cav = 0;
    car.object3d.traverse((o) => { if (o.isMesh && o.name.startsWith('cavity_')) { o.material = mag; if (o.visible) cav++; } });
    const gl = st.renderer.getContext(), buf = new Uint8Array(w * h * 4), per = [];
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, r = k % 2 ? 6.2 : 5.2, y = k % 2 ? 2.2 : 0.9;
      st.camera.fov = 40; st.camera.aspect = w / h; st.camera.position.set(Math.sin(a) * r, y, Math.cos(a) * r); st.camera.lookAt(0, 0.6, 0); st.camera.updateProjectionMatrix(); st.camera.updateMatrixWorld();
      st.renderer.render(st.scene, st.camera); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      let n = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i] > 235 && buf[i + 1] < 40 && buf[i + 2] > 235) n++; per.push(n);
    }
    st.renderer.dispose(); return { cavityMeshes: cav, perView: per, total: per.reduce((x, y) => x + y, 0) };
  };
  return lab;
}
