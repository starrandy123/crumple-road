// A car: its panels (dentable, with rest vertices), its parts (loose / torn), its Jolt body, its damage ledger.
// The crush rule is DESIGN.md 5.2 / 5.3. Part detachment as free bodies with a seeded kick follows open-road's PartsManager (MIT).
import * as THREE from 'three';
import { CRUSH, PARTS, GLASS, SMALL, WHEEL, ENGINE, DEBRIS, BODY, STEP, CRUMPLE, SPRING, POP, JOB, JOINTS } from '../feel.js';
import { crushDepthM, dentRadius, dentDisp, clipToBox, distToBox, crumpleDelta, crumpleWeight, crumpleRadius, crumpleSeverity, boxOf } from './crumple.js';
import { mulberry32 } from './rng.js';
import { GeomWorld, PART_KEY } from './geomjob.js';
import { SoftFrame } from './frame.js';
/** S2 (10 Dec): the hero's soft-body frame (frame.js, L3/L4) is red, so it is OFF: the hero runs the crumpled-copy path it shipped with on 9 Dec. The frame code stays, off. R46 is skipped while this is false. */
export const HERO_FRAME = false;

const KMH = 3.6;
const _a = [0, 0, 0], _b = [0, 0, 0];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const cellKey = (ix, iy, iz) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
const hullPoints = (node, max, dense = false) => {
  const all = [];
  node.traverse((o) => { if (!o.isMesh || /^glass/.test(o.name) || (o.userData && o.userData.cavity) || !o.geometry.getAttribute('position')) return; const a = o.geometry.getAttribute('position'); const st = Math.max(1, Math.floor(a.count / (dense ? 2500 : 700))); for (let i = 0; i < a.count; i += st) all.push([a.getX(i), a.getY(i), a.getZ(i)]); if (dense && st > 1) { const ar = a.array, ex = [0, 0, 0, 0, 0, 0]; for (let i = 1; i < a.count; i++) for (let k = 0; k < 3; k++) { const v = ar[i * 3 + k]; if (v < ar[ex[k * 2] * 3 + k]) ex[k * 2] = i; if (v > ar[ex[k * 2 + 1] * 3 + k]) ex[k * 2 + 1] = i; } for (const i of ex) all.push([ar[i * 3], ar[i * 3 + 1], ar[i * 3 + 2]]); } });   // T1: a thinned pick always keeps each axis' extremes of the whole mesh (a hull that misses the dent's far vertices lets the mesh sink into the road)
  if (all.length <= max) return all;
  // S2 (R41): the points are the EXTREME vertex in each of ~70 even directions (a Fibonacci sphere + the axes), so the hull covers the mesh to within a few cm in every direction; the old farthest-point pick left a door's mesh up to 29 cm outside its hull (it sank into the road)
  const pick = [], dirs = []; for (let k = 0; k < 64; k++) { const y = 1 - 2 * (k + 0.5) / 64, r = Math.sqrt(1 - y * y), th = k * 2.399963229728653; dirs.push([r * Math.cos(th), y, r * Math.sin(th)]); }
  for (const u of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) dirs.push(u);
  for (const u of dirs) { let bi = 0, bv = -Infinity; for (let i = 0; i < all.length; i++) { const v = all[i][0] * u[0] + all[i][1] * u[1] + all[i][2] * u[2]; if (v > bv) { bv = v; bi = i; } } if (!pick.includes(bi)) pick.push(bi); }
  const out = pick.map((i) => all[i]);
  if (!dense) return out;
  const c = [0, 0, 0]; for (const q of out) { c[0] += q[0] / out.length; c[1] += q[1] / out.length; c[2] += q[2] / out.length; }
  return out.map((q) => { const d = [q[0] - c[0], q[1] - c[1], q[2] - c[2]], l = Math.hypot(...d) || 1; return [q[0] + d[0] / l * 0.015, q[1] + d[1] / l * 0.015, q[2] + d[2] / l * 0.015]; });   // 1.5 cm over, so the 48 points never leave mesh vertices poking through
};

const _sm = new THREE.Matrix4(), _si = new THREE.Matrix4(), _sp = new THREE.Vector3(), _sq = new THREE.Quaternion(), _ss = new THREE.Vector3();
export class Car {
  constructor(model, { id, kind, mass, seed = 1 }) {
    this.id = id; this.kind = kind; this.mass = mass; this.seed = seed; this.model = model;
    this.object3d = model.root; this.parts = model.parts; this.wheels = model.wheels; this.bbox = model.bbox;
    this.rng = mulberry32(seed);
    this.panels = [...this.parts.values()].filter((p) => p.dentable);
    this.phys = null; this.handle = null;
    this.time = 0; this.steps = 0;
    this.hero = HERO_FRAME && model.key === 'hero_v2'; this.frame = null;   // L3: the hero's dents are a soft-body frame (frame.js); the other models keep the crumpled copy until round C
    this.crashes = []; this.hits = []; this.debris = []; this._deferred = []; this._mountQ = [];
    if (model.key === 'hero_v2') this._showCavities(false);
    this.events = [];                       // { type, name, point, t } for effects and sound (P4 reads and clears)
    this.damage = { dollars: 0, crashes: 0, engineHealth: ENGINE.startHealth, totaled: false, deepestCrush: 0, parts: {}, billed: {} };
    for (const [n, p] of this.parts) { p.state = 'attached'; p.depth = 0; p.loose = 0; p.homePos = p.node.position.clone(); p.homeQuat = p.node.quaternion.clone(); this.damage.parts[n] = { state: 'attached', phase: 'attached', depth: 0 }; p.phase = 'attached'; }
    this._measureShell();
    this._prepareClamps();
    this._prepareCrumple();
    this.jobs = [];
    this.perf = { hitMs: 0, units: 0, steps: 0, worstStepMs: 0 };   // CPU spent growing dents (the crumple measurement, R25)
  }

  halfExtents() { const s = new THREE.Vector3(); this.bbox.getSize(s); return [s.x / 2, s.y / 2, s.z / 2]; }

  /** Shell bounds, the passenger-cell box (DESIGN 5.2), the fold contexts of the hood and trunk. */
  _measureShell() {
    const sh = new THREE.Box3(); let roofY = -Infinity, tmp = new THREE.Vector3(); const doorXs = [];
    for (const p of this.panels) {
      for (const m of p.meshes) {
        if (!m.isPaint) continue;
        for (let i = 0; i < m.restC.length; i += 3) {
          tmp.set(m.restC[i], m.restC[i + 1], m.restC[i + 2]); sh.expandByPoint(tmp);
          if (p.name.startsWith('door_')) doorXs.push(Math.abs(tmp.x));
        }
      }
    }
    roofY = sh.max.y;
    doorXs.sort((a, b) => a - b); const doorX = doorXs[Math.floor(doorXs.length * 0.99)];   // the door skin (the top 1 % is a handle or a flare)
    this.shell = sh;
    const cap = CRUSH;
    this.cabin = {
      min: [-(doorX - cap.capSide), sh.min.y + 0.05, sh.min.z + cap.capFront],
      max: [doorX - cap.capSide, roofY - cap.capRoof, sh.max.z - cap.capRear],
    };
    this.doorX = doorX;
    for (const p of this.panels) {
      if (p.name !== 'hood' && p.name !== 'trunk') continue;
      const hood = p.name === 'hood', b = p.bounds;
      // the panel's own frame in the y-z plane: `a` from the leading edge toward the hinge, `n` up from the sheet; the fold is a motion in this plane
      const zl = hood ? b.min.z : b.max.z, zt = hood ? b.max.z : b.min.z;
      const ys = (zz) => { let sum = 0, cnt = 0; for (const m of p.meshes) { if (!m.isPaint || m.cavity) continue; for (let i = 0; i < m.restC.length; i += 3) if (Math.abs(m.restC[i + 2] - zz) < 0.04 && Math.abs(m.restC[i]) < 0.25) { sum += m.restC[i + 1]; cnt++; } } return sum / Math.max(1, cnt); };
      const zlIn = zl, yl = ys(zl), yt = ys(zt);
      const len = Math.hypot(yt - yl, zt - zl);
      const a = [(yt - yl) / len, (zt - zl) / len];                  // (y, z)
      let n = [-a[1], a[0]]; if (n[0] < 0) n = [-n[0], -n[1]];
      p.fold = { leadZ: zlIn, leadY: yl, a, n, sign: hood ? 1 : -1, L: len, hitSign: hood ? 1 : -1 };
    }
  }
  _prepareClamps() {
    const box = { min: this.cabin.min, max: this.cabin.max };
    for (const p of this.panels) for (const m of p.meshes) {
      if (m.cavity || p.name === 'hood') { m.clampable = null; continue; }   // paint and underbody are clamped alike: a seam between them must not open   // the hood folds over the engine bay: its limit is the windshield's plane
      const c = new Uint8Array(m.restC.length / 3), q = [0, 0, 0];
      for (let i = 0; i < c.length; i++) { q[0] = m.restC[i * 3]; q[1] = m.restC[i * 3 + 1]; q[2] = m.restC[i * 3 + 2]; c[i] = distToBox(q, box) > 1e-7 ? 1 : 0; }
      m.clampable = c;
    }
  }

  /** Welded positions: every vertex that shares a rest place with another moves with it (so a seam cannot tear), and a spatial grid over them (cells of JOB.cell metres), built once at load. */
  _buildGroups(m) {
    const r = m.restC, nV = r.length / 3, map = new Map(), gOf = new Int32Array(nV), rep = []; let ng = 0;
    for (let v = 0; v < nV; v++) {
      const key = Math.round(r[v * 3] * 1e3) + ',' + Math.round(r[v * 3 + 1] * 1e3) + ',' + Math.round(r[v * 3 + 2] * 1e3);   // within about a millimetre = one position
      let g = map.get(key); if (g === undefined) { g = ng++; map.set(key, g); rep.push(v); }
      gOf[v] = g;
    }
    const start = new Int32Array(ng + 1); for (let v = 0; v < nV; v++) start[gOf[v] + 1]++;
    for (let g = 0; g < ng; g++) start[g + 1] += start[g];
    const mem = new Int32Array(nV), fill = start.slice(0, ng); for (let v = 0; v < nV; v++) mem[fill[gOf[v]]++] = v;
    const grid = new Map(), c = JOB.cell;
    for (let g = 0; g < ng; g++) { const v = rep[g], k = cellKey(Math.floor(r[v * 3] / c), Math.floor(r[v * 3 + 1] / c), Math.floor(r[v * 3 + 2] / c)); const a = grid.get(k); if (a) a.push(g); else grid.set(k, [g]); }
    m.g = { n: ng, start, mem, rep: Int32Array.from(rep), grid, cell: c, all: Array.from({ length: ng }, (_, i) => i) };
  }
  /** THE CRUMPLED COPY (DESIGN_V2 4.1): per dentable paint/underbody mesh, the delta each vertex travels at amount 1 (same vertex order as the mesh) and its amount (the memory, only upward). */
  _prepareCrumple() {
    const o = [0, 0, 0], hubs = this.wheels.map((w) => ({ x: w.hub.x, y: w.hub.y, z: w.hub.z }));
    const zc = (this.shell.min.z + this.shell.max.z) / 2;
    for (const p of this.panels) {
      const ctx = { seed: this.seed * 31 + 17, b: p.bounds, roofY: this.shell.max.y, zc, hubs };
      for (const m of p.meshes) {
        this._buildGroups(m);   // (L3: the hero keeps the welded groups: the frame skins one vertex per place)
        if (this.hero) { m.crumple = null; m.amount = null; continue; }   // L3: no crumpled copy for the hero
        if (m.cavity) { m.crumple = null; m.amount = null; continue; }
        const r = m.restC, c = new Float32Array(r.length);
        for (let i = 0; i < r.length; i += 3) { crumpleDelta(o, p.name, r[i], r[i + 1], r[i + 2], ctx); c[i] = o[0]; c[i + 1] = o[1]; c[i + 2] = o[2]; }
        m.crumple = c; m.amount = new Float32Array(r.length / 3);
      }
    }
  }

  // ------------------------------------------------------------------ physics body
  attach(phys, { position = [0, 0, 0], speedKmh = 0, quat = [0, 0, 0, 1], seed } = {}) {
    if (seed !== undefined) this.rng = mulberry32(seed);
    this.phys = phys;
    const sh = this.shell, half = this.doorX, slab = BODY.slabDepth;   // sides at the door skin, not at a handle or a flare
    const cz0 = this.cabin.min[2], cz1 = this.cabin.max[2], yTop = this.cabin.max[1] + CRUSH.capRoof, yBot = -this.model.spec.radius;
    const core = { center: [0, (yTop + yBot) / 2, (cz0 + cz1) / 2], half: [this.cabin.max[0] + 0.12, (yTop - yBot) / 2, (cz1 - cz0) / 2] };
    const zy = [-0.30, 0.50], zc = (zy[0] + zy[1]) / 2, zh = (zy[1] - zy[0]) / 2;
    const zones = [
      { name: 'front', center: [0, zc, sh.min.z + slab / 2], half: [half, zh, slab / 2], inward: [0, 0, 1], axis: [0, 0, -1] },
      { name: 'rear', center: [0, zc, sh.max.z - slab / 2], half: [half, zh, slab / 2], inward: [0, 0, -1], axis: [0, 0, 1] },
      { name: 'left', center: [-(half - slab / 2), zc, (cz0 + cz1) / 2], half: [slab / 2, zh, (cz1 - cz0) / 2], inward: [1, 0, 0], axis: [-1, 0, 0] },
      { name: 'right', center: [half - slab / 2, zc, (cz0 + cz1) / 2], half: [slab / 2, zh, (cz1 - cz0) / 2], inward: [-1, 0, 0], axis: [1, 0, 0] },
    ];
    this.zoneIndex = { front: 0, rear: 1, left: 2, right: 3 };
    const v = [0, 0, -speedKmh / KMH];
    this.handle = phys.addCarBody({ core, zones, mass: this.mass, position, quat, velocity: v, kind: this.kind, userData: { car: this } });
    this.handle.car = this;
    if (this.hero && !this.frame) this.frame = new SoftFrame(phys.raw.Jolt, this);   // L3: built once at load, asleep between crashes
    this._syncPose();
    phys.onHit((hit) => this._hit(hit));
    return this.handle;
  }
  _syncPose() {
    if (!this.handle) return;
    const { p, q } = this.handle.pose();
    this.object3d.position.set(p[0], p[1], p[2]); this.object3d.quaternion.set(q[0], q[1], q[2], q[3]);
  }
  speedKmh() { const v = this.handle.velocity(); return Math.hypot(v[0], v[1], v[2]) * KMH; }
  // the contact is reported inside the step, before update() syncs the mesh: use the body's CURRENT pose, never the mesh's
  _toLocal(w) {
    const { q } = this.handle.pose(); const iq = new THREE.Quaternion(q[0], q[1], q[2], q[3]).invert(); return new THREE.Vector3(w[0], w[1], w[2]).applyQuaternion(iq);
  }
  _pointToLocal(w) {
    const { p, q } = this.handle.pose(); const iq = new THREE.Quaternion(q[0], q[1], q[2], q[3]).invert();
    return new THREE.Vector3(w[0] - p[0], w[1] - p[1], w[2] - p[2]).applyQuaternion(iq);
  }

  // ------------------------------------------------------------------ the hit
  _hit(hit) {
    if (!this.handle) return;
    const isA = hit.bodyA === this.handle, isB = hit.bodyB === this.handle;
    if (!isA && !isB) return;
    let dV = isA ? hit.dVkmh : hit.dVkmhB;
    const n = hit.normal; const nOut = isA ? n : [-n[0], -n[1], -n[2]];   // from this car toward the obstacle, world
    if (dV <= CRUSH.b0Kmh) {
      // nothing permanent by Jolt's first-step estimate; but that estimate depends on the bodies and their slot order (a braked 62 km/h wall read 5.6).
      // The hit is the car's own velocity change across the contact: a contact the car approached faster than 20 km/h along its normal is a hit, and _measureDeltaV grades it.
      const vv = this._vLast || (this.handle.velocity ? this.handle.velocity() : null);
      const closing = vv ? (vv[0] * nOut[0] + vv[1] * nOut[1] + vv[2] * nOut[2]) * 3.6 : 0;
      if (closing < 20) return;
    }
    // L4: the hero's dV at FIRST contact is known by conservation of momentum (a plastic collision's common velocity): closing speed x m_other / (m_hero + m_other); a static body has infinite mass, so dV = the closing speed. The measured dV may still deepen it, never make it shallower.
    if (this.hero && this.frame && !this.crashes.some((x) => x.zone && this.time - x.lastT <= CRUSH.mergeSeconds)) {
      const vv = this._vLast || (this.handle.velocity ? this.handle.velocity() : null), other = isA ? hit.bodyB : hit.bodyA;
      if (vv) {
        const closing = (vv[0] * nOut[0] + vv[1] * nOut[1] + vv[2] * nOut[2]) * 3.6, mo = other && other.mass, mh = this.mass;
        const f = !mo || !isFinite(mo) ? 1 : mo / (mh + mo);
        if (closing > 0) { dV = Math.max(dV, closing * f); this._dV0 = closing * f; }
      }
    }
    const dirInto = this._toLocal([-nOut[0], -nOut[1], -nOut[2]]).normalize();
    const pts = (hit.points.length ? hit.points : [hit.point]).map((p) => this._pointToLocal(p));
    // sources: the contact patch, its centre and the edge midpoints (a flat wall flattens the whole contact face)
    const src = pts.map((p) => [p.x, p.y, p.z]);
    const c = [0, 0, 0]; for (const s of src) { c[0] += s[0]; c[1] += s[1]; c[2] += s[2]; } c[0] /= src.length; c[1] /= src.length; c[2] /= src.length;
    src.push(c);
    const base = src.length - 1; for (let i = 0; i < base; i++) { const a = src[i], b = src[(i + 1) % base]; src.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2]); }
    // zone and cap from the dominant axis of the push
    const ax = Math.abs(dirInto.x), ay = Math.abs(dirInto.y), az = Math.abs(dirInto.z);
    let zone, cap;
    if (az >= ax && az >= ay) { zone = dirInto.z > 0 ? 'front' : 'rear'; cap = dirInto.z > 0 ? CRUSH.capFront : CRUSH.capRear; }
    else if (ax >= ay) { zone = dirInto.x > 0 ? 'left' : 'right'; cap = CRUSH.capSide; }
    else if (dirInto.y < 0) { zone = 'top'; cap = CRUSH.capRoof; } else return;
    const C = crushDepthM(dV, cap);
    const axial = az >= Math.cos(CRUSH.axialDegrees * Math.PI / 180) && (zone === 'front' || zone === 'rear');
    const now = this.time;
    let cr = this.crashes.find((x) => x.zone === zone && now - x.lastT <= CRUSH.mergeSeconds);
    if (!cr) {
      cr = { id: this.crashes.length, zone, t0: now, lastT: now, dV: 0, target: 0, applied: 0, stepsLeft: 0, sources: [], dir: [dirInto.x, dirInto.y, dirInto.z], axial, cap,
        seed: (this.seed * 7919 + this.crashes.length * 104729) | 0, centroid: c.slice(), before: new Map(), snap: null, engineApplied: 0, bendApplied: [0, 0, 0, 0], effectsDV: 0, dirSum: [dirInto.x, dirInto.y, dirInto.z], count: 1, normalWorld: nOut.slice() };
      this.crashes.push(cr);
      cr.counted = dV >= CRUSH.crashMinKmh; if (cr.counted) this.damage.crashes++;
      cr.v0 = this._vLast ? this._vLast.slice() : (this.handle.velocity ? this.handle.velocity() : null);   // the body's velocity on the step BEFORE the first contact
      this.hits.push({ crash: cr, point: c.slice(), normal: dirInto.toArray(), dVkmh: dV, crushM: 0, panels: [], t: now });
    } else { cr.count++; for (let i = 0; i < 3; i++) cr.dirSum[i] += [dirInto.x, dirInto.y, dirInto.z][i]; const l = Math.hypot(...cr.dirSum) || 1; cr.dir = cr.dirSum.map((v) => v / l); }
    cr.lastT = now; cr.axial = cr.axial && axial;
    for (const s of src) if (!cr.sources.some((o) => Math.hypot(o[0] - s[0], o[1] - s[1], o[2] - s[2]) < 0.04)) cr.sources.push(s);
    { const ex = [Infinity, -Infinity, Infinity, -Infinity]; for (const q of cr.sources) { ex[0] = Math.min(ex[0], q[0]); ex[1] = Math.max(ex[1], q[0]); ex[2] = Math.min(ex[2], q[1]); ex[3] = Math.max(ex[3], q[1]); }
      cr.wide = (zone === 'front' || zone === 'rear') && (ex[1] - ex[0]) > CRUSH.wideContact; cr.zoneLen = cap;
      cr.faceS = Math.min(...cr.sources.map((q) => q[0] * cr.dir[0] + q[1] * cr.dir[1] + q[2] * cr.dir[2])); }
    cr.dV = Math.max(cr.dV, dV); cr.impulse = Math.max(cr.impulse || 0, hit.impulse || 0);
    if (C > cr.target + 1e-6) { cr.target = C; cr.stepsLeft = Math.round(CRUSH.growSeconds / STEP); }
    this.damage.deepestCrush = Math.max(this.damage.deepestCrush, cr.target);
    this._effects(cr);
    this._engine(cr);
    const rec = this.hits.find((h) => h.crash === cr); if (rec) { rec.dVkmh = cr.dV; rec.point = c.slice(); }
    if (this.frame) this.frame.hit(cr, isA ? hit.bodyB : hit.bodyA, this.handle.pose());   // L3: the other body's own shape rams the frame
  }

  /** Glass, lights, mirrors, wheels: delta-V and reach (DESIGN 5.2). */
  _effects(cr) {
    const R = dentRadius(cr.target) + 0.25;
    const near = (part, reach = R) => {
      const b = part.bounds; if (!b) return false;
      const ctr = b.getCenter(new THREE.Vector3());
      for (const s of cr.sources) if (Math.hypot(ctr.x - s[0], ctr.y - s[1], ctr.z - s[2]) <= reach + b.getSize(new THREE.Vector3()).length() * 0.5) return true;
      return false;
    };
    for (const [n, p] of this.parts) {
      if (p.state === 'torn') continue;
      if (n === 'glass_front') {
        if (cr.zone === 'front' && cr.dV >= GLASS.windshieldCrack && p.crack && !cr.cracked && p.crack.uCrackN.value < 3) { cr.cracked = true; this._crackOrigin(p, cr); p.crack.uCrack.value = Math.max(p.crack.uCrack.value, 0.5); this.events.push({ type: 'crack', name: n, t: this.time }); if (p.phase !== 'cracked') this._phase(p, 'cracked', GLASS.cost.glass_front * 0.35); }
        if (cr.zone === 'front' && cr.dV >= GLASS.windshieldShatter) this._shatter(p, GLASS.cost.glass_front);
      } else if (n === 'glass_rear') { if (cr.zone === 'rear' && cr.dV >= GLASS.rearSideShatter) this._shatter(p, GLASS.cost.glass_rear); }
      else if (/^glass_/.test(n)) { if (cr.dV >= GLASS.rearSideShatter && near(p, R)) this._shatter(p, GLASS.cost.side); }
      else if (/^light_/.test(n)) { if (cr.dV >= SMALL.light.shatterKmh && near(p, R)) this._shatter(p, n.startsWith('light_F') ? SMALL.light.cost.front : SMALL.light.cost.rear); }
      else if (/^mirror_/.test(n)) { if (cr.dV >= SMALL.mirror.shatterKmh && near(p, R)) this._shatter(p, SMALL.mirror.cost); }
    }
    // wheels
    this.wheels.forEach((w, i) => {
      let d = Infinity; for (const s of cr.sources) d = Math.min(d, Math.hypot(w.hub.x - s[0], w.hub.y - s[1], w.hub.z - s[2]));
      if (d <= WHEEL.reach && cr.dV > WHEEL.bendKmh) {
        const bend = (cr.dV - WHEEL.bendKmh) * WHEEL.bendDegPerKmh;
        if (bend > cr.bendApplied[i]) { w.bend += bend - cr.bendApplied[i]; w.bendSide = Math.sign(w.hub.x) || 1; cr.bendApplied[i] = bend; this._billWheel(i); }
        if (!w.off && (cr.dV >= WHEEL.tearKmh || w.bend >= WHEEL.tearBendDeg)) { w.off = true; this.events.push({ type: 'wheel_off', name: w.tag, t: this.time }); this._billWheel(i, true); }
      }
    });
  }
  /** The crack starts at the point of the glass NEAREST the hit (a corner hit cracks at its corner); a second hit adds a new origin (up to three). */
  _crackOrigin(p, cr) {
    const c = cr.centroid, pv = p.pivot; let best = Infinity, bx = 0, by = 0, bz = 0;
    p.node.traverse((o) => { if (!o.isMesh) return; const a = o.geometry.getAttribute('position').array; for (let i = 0; i < a.length; i += 3) { const d = (a[i] + pv.x - c[0]) ** 2 + (a[i + 1] + pv.y - c[1]) ** 2 + (a[i + 2] + pv.z - c[2]) ** 2; if (d < best) { best = d; bx = a[i]; by = a[i + 1]; bz = a[i + 2]; } } });
    const ctr = p.bounds.getCenter(new THREE.Vector3()).sub(pv); p.crack.uCrackCenter.value.copy(ctr);
    const q = new THREE.Vector3(bx, by, bz).sub(ctr).applyMatrix3(p.crack.uCrackBasis.value);
    const k = p.crack.uCrackN.value; p.crack.uCrackO.value[k].set(q.x, q.y, (this.seed % 97) * 0.13 + cr.id * 0.37 + k * 1.9 + 0.5); p.crack.uCrackN.value = k + 1;
  }
  /** When the crush passes a wheel's front, the wheel goes back with it and bends (this IS DESIGN 5.4's wheel bend, so the pull follows). */
  _wheelsPushed() {
    const noseZ = this.shell.min.z;
    let front = 0; for (const cr of this.crashes) if (cr.zone === 'front') front = Math.max(front, cr.applied);
    this.wheels.forEach((w, i) => {
      if (w.hub.z > 0 || w.off) return;                                  // the front pair
      const wheelFront = w.hub.z - this.model.spec.radius;
      const dz = this.frame ? this.frame.hubPush(w, wheelFront) : Math.max(0, noseZ + front - (wheelFront - 0.04));       // how far the crushed nose has passed the tyre's front (L4: the hero reads it from the frame's nodes around the hub, in the road's plane)
      if (dz > w.pushed) {
        w.pushed = dz;
        const bend = Math.min(20, dz * 60);                              // degrees: a wheel shoved back 0.1 m is bent 6
        if (bend > w.bend) { w.bend = bend; w.bendSide = Math.sign(w.hub.x) || 1; this._billWheel(i); }
      }
    });
  }
  /** The wheel's look follows its state: pushed back, camber and toe from the bend, a torn wheel gone. */
  _wheelVisuals() {
    for (const w of this.wheels) {
      w.pivot.visible = !w.off;
      w.pivot.position.set(w.hub.x, w.hub.y, w.hub.z + (w.pushed || 0));
      const r = Math.PI / 180, side = Math.sign(w.hub.x) || 1;
      w.pivot.rotation.set(0, w.bend * r * 0.8 * (w.bendSide || side), -w.bend * r * 1.0 * side);   // toe about Y, camber about the road axis (P2b: the visual bend is the whole bend, so 15 degrees is plain from the chase camera)
      // T1: a bent wheel tilts about its contact patch, never about its hub: tipped, a cylinder's lowest point drops by half-width x |axis y| + radius x (sqrt(1 - axis y^2) - 1), so the hub is lifted by that much and the tyre stays on the road
      { const ay = Math.sin(-w.bend * r * 1.0 * side) * Math.cos(w.bend * r * 0.8 * (w.bendSide || side)), sp = this.model.spec; w.tiltLift = Math.max(0, sp.width / 2 * Math.abs(ay) + sp.radius * (Math.sqrt(Math.max(0, 1 - ay * ay)) - 1)); w.pivot.position.y += w.tiltLift; }
    }
  }
  _billWheel(i, full) { const w = this.wheels[i]; this._bill('wheel_' + w.tag, full ? WHEEL.cost : WHEEL.cost * Math.min(1, w.bend / WHEEL.tearBendDeg)); }
  _shatter(p, cost) {
    p.state = 'torn'; this.damage.parts[p.name].state = 'torn';
    const mirror = /^mirror_/.test(p.name);
    this._phase(p, /^glass/.test(p.name) ? 'burst' : mirror ? 'snapped' : 'smashed', cost);
    const w = p.bounds.getCenter(new THREE.Vector3());
    if (mirror && this.phys && this.handle) { this._mount(p, 'snapped'); if (!p.mount && !p.mountWait) this._spawnDebris(p, 1.5); } else p.node.visible = false;   // a mirror snaps off and tumbles; glass and lamps burst into shards
    this.events.push({ type: /^glass/.test(p.name) ? 'glass' : 'smash', name: p.name, point: [w.x, w.y, w.z], t: this.time });
    this._bill(p.name, cost);
  }
  _engine(cr) {
    const len = this.shell.max.z - this.shell.min.z; const third = this.shell.min.z + len / 3;
    const inFront = cr.sources.some((s) => s[2] <= third) && cr.dir[2] > 0.3;
    if (!inFront || cr.dV <= ENGINE.frontThirdKmh) return;
    const loss = Math.min(ENGINE.maxLossPerHit, (cr.dV - ENGINE.frontThirdKmh) * ENGINE.lossPerKmh);
    if (loss > cr.engineApplied) { this.damage.engineHealth = Math.max(0, this.damage.engineHealth - (loss - cr.engineApplied)); cr.engineApplied = loss; this._bill('engine', ENGINE.cost * (1 - this.damage.engineHealth / 100)); }
    if (this.damage.engineHealth <= 0) this.damage.totaled = true;
  }
  /** One part's state change, said once: { type:'state', part, from, to, cost, t } (the damage feed, DESIGN_V2 4.3, reads these; API.md). */
  _phase(p, to, cost = 0) {
    const from = p.phase || 'attached'; if (from === to) return;
    p.phase = to; this.damage.parts[p.name].phase = to;
    this.events.push({ type: 'state', part: p.name, from, to, cost: Math.round(cost), t: this.time });
    if (to === 'sprung' || to === 'popped' || to === 'hanging') this._mount(p, to);   // H2: from here on the part is a Jolt body held by joints
  }
  /** H2: the part becomes a dynamic convex-hull body (its own crumpled vertices) held to the chassis by joints: doors, hood, trunk on hinges; a bumper on two point joints; a mirror on a fixed joint. */
  /** the body is made on the next step, one part a step, never inside the geometry job's slice (R32's worst step) */
  _mount(p, to) {
    if (p.mount || p.mountWait || !this.handle || this.model.key !== 'hero_v2') return;
    if (this.frame) this.frame.bakePart(p);   // L4: it leaves the GPU skin with the dented shape it had
    p.mountWait = true; this._mountQ.push([p, to]);
  }
  _mountNow(p, to) {
    if (p.mount || p.state === 'torn' && !/^mirror_/.test(p.name) || !this.handle || this.model.key !== 'hero_v2') return;
    const n = p.name, key = /^door_/.test(n) ? 'door' : /^bumper_/.test(n) ? 'bumper' : /^mirror_/.test(n) ? 'mirror' : n; const cfg = JOINTS[key]; if (!cfg) return;
    if (key === 'bumper') { const cr0 = this.crashes[this.crashes.length - 1]; if (((cr0 && cr0.dV) || 0) >= cfg.ripKmh) { if (p.hangT == null) p.hangT = this.time; return; } }   // a hit past ripKmh rips the bumper off at once: it tears (as a torn part, its hull the finished crush) 0.05 s on
    const node = p.node, parent = this.object3d.parent, cp = this.handle.pose();
    const cq = new THREE.Quaternion(cp.q[0], cp.q[1], cp.q[2], cp.q[3]), cpos = new THREE.Vector3(...cp.p);
    node.position.copy(p.homePos); node.quaternion.copy(p.homeQuat);            // the scripted loosening is gone: the body starts from the part's own place
    const W = (v) => new THREE.Vector3(v.x, v.y, v.z).applyQuaternion(cq).add(cpos);   // chassis space -> world
    const wq = cq.clone().multiply(p.homeQuat), wp = W(p.homePos);
    const pts = hullPoints(node, JOINTS.hullPoints);
    const cv = this.handle.velocity(), cw = this.handle.angularVelocity(), r = wp.clone().sub(cpos);
    const vel = [cv[0] + cw[1] * r.z - cw[2] * r.y, cv[1] + cw[2] * r.x - cw[0] * r.z, cv[2] + cw[0] * r.y - cw[1] * r.x];
    const sub = 1 + (this._sub = (this._sub || 0) % 15) % 15; this._sub++;
    const mass = key === 'mirror' ? JOINTS.mirror.mass : (PARTS[key] || {}).mass || 10;
    const h = this.phys.addDebris({ points: pts, mass, position: [wp.x, wp.y, wp.z], quat: [wq.x, wq.y, wq.z, wq.w], velocity: vel, angular: cw, owner: this.handle, subgroup: sub, attached: true, fresh: true });
    if (parent) parent.attach(node);
    const glass = /^door_/.test(n) ? this.parts.get('glass_' + n.slice(5)) : null;   // a door carries its window
    if (glass && glass.state !== 'torn') { node.add(glass.node); glass.node.position.copy(glass.homePos).sub(p.homePos); glass.node.quaternion.identity(); }
    const joints = [], lim = JOINTS[key].breakNs;
    const add = (kind, spec, limit = lim) => { const j = this.phys.addJoint(kind, this.handle, h, spec); j.limit = limit; j.name = spec.name; joints.push(j); return j; };
    if (key === 'door' || key === 'hood' || key === 'trunk') {
      const s = key === 'door' ? (Math.sign(p.pivot.x) || 1) : key === 'hood' ? -1 : 1;   // positive hinge angle = opening
      const ax = key === 'door' ? new THREE.Vector3(0, s, 0) : new THREE.Vector3(-s, 0, 0);
      const wax = ax.clone().applyQuaternion(cq), nrm = (key === 'door' ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0)).applyQuaternion(cq);
      const kick = cfg.kick; const w3 = [cw[0] + wax.x * kick, cw[1] + wax.y * kick, cw[2] + wax.z * kick];
      this.phys.raw.bodyInterface.SetAngularVelocity(h.body.GetID(), new this.phys.raw.Jolt.Vec3(w3[0], w3[1], w3[2]));
      add('hinge', { point: [wp.x, wp.y, wp.z], axis: [wax.x, wax.y, wax.z], normal: [nrm.x, nrm.y, nrm.z], min: 0, max: cfg.limitDeg * Math.PI / 180, friction: cfg.friction });
    } else if (key === 'bumper') {
      const front = n === 'bumper_F', b = p.bounds, cr = this.crashes[this.crashes.length - 1];
      let lat = 0; if (cr) { for (const q of cr.sources) lat += q[0]; lat /= Math.max(1, cr.sources.length); }
      const hit = lat >= 0 ? 1 : -1, zM = front ? b.max.z - 0.05 : b.min.z + 0.05, yM = (b.min.y + b.max.y) / 2, xo = (b.max.x - b.min.x) / 2 - cfg.endInset;
      const ends = [hit, -hit].map((sg) => { const c = { x: sg * xo, y: yM, z: zM }, w = W(c); const j = add('point', { point: [w.x, w.y, w.z], name: sg === hit ? 'near' : 'far' }); const lp = w.clone().sub(wp).applyQuaternion(wq.clone().invert()); j.anchorC = [c.x, c.y, c.z]; j.anchorP = [lp.x, lp.y, lp.z]; return j; });
      const dV = (cr && cr.dV) || 0;
      p.mountNear = ends[0];
      if (dV >= cfg.ripKmh) { for (const e of ends) e.remove(); }   // ripped at once: _stepJoints sees no joint left and tears it
      else {
        ends[0].remove();                                             // the end nearer the hit lets go: the bumper hangs from the other, its free end falling away
        const wz = new THREE.Vector3(0, 0, -hit * 2.5).applyQuaternion(cq);
        this.phys.raw.bodyInterface.SetAngularVelocity(h.body.GetID(), new this.phys.raw.Jolt.Vec3(cw[0] + wz.x, cw[1] + wz.y, cw[2] + wz.z));
      }
    } else {   // mirror
      add('fixed', {});
    }
    this.debris.push({ part: p, handle: h, t0: this.time, attached: true });
    p.mount = { h, joints, born: this.steps, key };
  }
  /** a crush still growing, or its geometry still being written */
  _busy() { return this.jobs.length > 0 || (this.frame && this.frame.active) || this.crashes.some((cr) => (cr.stepsLeft > 0 && cr.applied < cr.target - 1e-9) || this.time - cr.lastT < CRUSH.mergeSeconds + 2 * STEP); }   // T1: and while the contact may still push (a later growth writes the dent into a part that already tore: its hull must be the finished crush)
  _runDeferred() { if (!this._deferred.length || (this._busy() && this.time - this._deferred[0].t < 1.5)) return; const d = this._deferred.shift(); d.fn(); }   // T1: one deferred piece a step (a torn part's hull is a few ms on a phone)
  /** a part that tears within a second of a crash flies back off the obstacle onto the pad, as a freshly torn one always did (the kick of _spawnDebris) */
  _releaseKick(h) {
    const cr = this.crashes[this.crashes.length - 1]; if (!cr || this.time - cr.t0 > 1.2) return;
    const out = new THREE.Vector3(-cr.dir[0], -cr.dir[1], -cr.dir[2]).applyQuaternion(this.object3d.quaternion), r = this.rng, cv = h.velocity();
    const nO = out.clone().normalize(), toward = cv[0] * nO.x + cv[1] * nO.y + cv[2] * nO.z;
    const v = [cv[0] - nO.x * toward - nO.x * (0.8 + r() * 0.8) + 0.9 + r() * 0.8, Math.max(cv[1], 0) + DEBRIS.up * (1 + r()), cv[2] - nO.z * toward - nO.z * (0.8 + r() * 0.8) + (r() - 0.5) * 1];
    const bi = this.phys.raw.bodyInterface, Jt = this.phys.raw.Jolt;
    bi.SetLinearVelocity(h.body.GetID(), new Jt.Vec3(v[0], v[1], v[2])); bi.SetAngularVelocity(h.body.GetID(), new Jt.Vec3((r() - 0.5) * 8, (r() - 0.5) * 8, (r() - 0.5) * 8));
  }
  /** the part's body was made from the early read (the crush is written over the next ~0.8 s): once it is free, its hull is rebuilt from the finished vertices */
  /** let a joint-held part go: it gets its kick now */
  _freePart(p) {
    const m = p.mount; if (!m || m.freed) return; m.freed = true;
    m.h.release(); this._releaseKick(m.h); const d = this.debris.find((x) => x.part === p); if (d) d.t0 = this.time;
    this._deferReshape(p, m.h);   // it flies at once on the early hull (meeting only the road); the finished crush's hull replaces it when written
  }
  _deferReshape(p, h) { this._deferred.push({ t: this.time, fn: () => { if (this.debris.some((d) => d.handle === h)) { this.phys.reshape(h, hullPoints(p.node, JOINTS.hullPoints, true)); p.hullFinal = true; } } }); }
  _hingeAngle(p) { const j = p.mount && p.mount.joints[0]; return j && j.alive ? j.angle() : null; }
  /** H2: every step, read each joint's impulse; past its threshold it breaks. A part with no joint left is torn. */
  _stepJoints() {
    for (const [n, p] of this.parts) {
      const m = p.mount; if (!m || m.done) continue;
      if (this.steps - m.born >= JOINTS.settleSteps) for (const j of m.joints) { if (!j.alive) continue; const l = j.lambda(); if (l > j.peak) j.peak = l; if (l > j.limit) { j.remove(); this.events.push({ type: 'joint', name: n, end: j.name || j.kind, impulse: +l.toFixed(1), t: this.time }); } }
      if (!m.joints.some((j) => j.alive)) { m.done = true; if (p.state !== 'torn') this._tear(p, PARTS[PART_KEY(n)] || { cost: 0, mass: 10 }); else this._freePart(p); }
    }
  }
  _bill(name, amount) {
    const b = this.damage.billed; if (amount > (b[name] || 0)) b[name] = amount;
    let t = 0; for (const k in b) t += b[k]; this.damage.dollars = Math.round(t);
  }

  // ------------------------------------------------------------------ stepping
  /**
   * P2b, the crash's delta-V is MEASURED. Jolt's estimate at the first contact (sEstimateCollisionResponse) is only the first step's share of the impulse:
   * a driven car (wheels on a vehicle controller) reads 16 km/h for a 62 km/h wall while the rest arrives on later steps. So for CRUSH.growSeconds after the
   * first contact the crash's dV is the body's velocity change along the contact normal (velocity before the first contact minus velocity now), never less
   * than the estimate; the crush depth, the glass, the wheels and the engine follow it inside the same 0.1 s growth.
   */
  _measureDeltaV() {
    const v = this.handle && this.handle.velocity ? this.handle.velocity() : null;
    if (v) {
      for (const cr of this.crashes) {
        if (!cr.v0 || this.time - cr.t0 > CRUSH.growSeconds + STEP / 2) continue;
        const n = cr.normalWorld, dv = ((cr.v0[0] - v[0]) * n[0] + (cr.v0[1] - v[1]) * n[1] + (cr.v0[2] - v[2]) * n[2]) * 3.6;
        if (dv <= cr.dV + 1e-6) continue;
        cr.dV = dv;
        if (!cr.counted && dv >= CRUSH.crashMinKmh) { cr.counted = true; this.damage.crashes++; }
        const C = crushDepthM(dv, cr.cap);
        if (C > cr.target + 1e-6) { cr.target = C; cr.stepsLeft = Math.max(cr.stepsLeft, Math.round(CRUSH.growSeconds / STEP)); }
        this.damage.deepestCrush = Math.max(this.damage.deepestCrush, cr.target);
        this._effects(cr); this._engine(cr);
        const rec = this.hits.find((h) => h.crash === cr); if (rec) rec.dVkmh = cr.dV;
      }
      this._vLast = v;
    }
  }
  update() {
    this.time += STEP; this.steps++;
    if (this.model.key === 'hero_v2' && this.crashes.length && !this._cavShown) this._showCavities(true);   // W1: an undamaged hero_v2 shows its real engine bay; the crush voids (beam, radiator) appear with the first crash
    this._syncPose();
    this._measureDeltaV();
    let grew = false;
    for (const cr of this.crashes) {
      if (cr.stepsLeft <= 0 || cr.applied >= cr.target - 1e-9) continue;
      const Cnew = cr.applied + (cr.target - cr.applied) / cr.stepsLeft;
      const next = { C: Cnew, R: dentRadius(cr.target), sources: cr.sources.map((s) => s.slice()), dir: cr.dir.slice(), axial: cr.axial, seed: cr.seed, wide: cr.wide, zoneLen: cr.zoneLen, faceS: cr.faceS, skinX: this.doorX * 0.65 };
      cr.R = next.R;
      // the zone recedes and the body advances by the same amount: the nose stays on what it hit
      const dC = Cnew - cr.applied;
      if (this.handle && this.zoneIndex[cr.zone] !== undefined) {
        const zi = this.zoneIndex[cr.zone];
        this.handle.setZoneOffset(zi, this.handle.zones[zi].offset + dC);
        const o = cr.normalWorld; this.handle.advance([o[0] * dC, o[1] * dC, o[2] * dC]);
      }
      cr.applied = Cnew; cr.stepsLeft--;
      // T1: the geometry is handed over once the crush's target has settled (growth step JOB.specAfter), as the dent to reach; at the end of the growth only a changed dent is sent again
      cr.growN = (cr.growN || 0) + 1;
      const fin = cr.stepsLeft <= 0 || cr.applied >= cr.target - 1e-9;
      const want = { ...next, C: cr.target, sources: next.sources, dir: next.dir };
      const sig = (n) => JSON.stringify([n.C, n.R, n.sources, n.dir, n.axial, n.wide, n.zoneLen, n.faceS, cr.dV]);
      if (this.frame) { /* L3: the frame is stepped below; nothing is handed to a job */ }
      else if (!cr.sent && (cr.growN >= JOB.specAfter || fin)) { cr.sent = sig(want); this._dispatch(cr, cr.snap, want); }
      else if (fin && cr.sent !== sig(want)) { cr.sent = sig(want); this._dispatch(cr, cr.snap, want); }
      if (fin) { cr.growN = 0; cr.sent = null; }
      const rec = this.hits.find((h) => h.crash === cr); if (rec) rec.crushM = Cnew;
      grew = true;
    }
    if (this.frame) for (const cr of this.crashes) if (cr.frameImp) this.frame.setTarget(cr, cr.target);   // _measureDeltaV raises a target after the hit's own call
    if (this.frame && this.frame.active) {
      const wrote = this.frame.update(), fr = this.frame;
      if (wrote) { const rd = fr.reads(); if (rd.length) this._statesOnly(rd); }
      if (fr.finished) { fr.finished = false; const cr = this.crashes[this.crashes.length - 1]; if (cr) this._snapshotHit(cr, null); }
    }
    if (grew) this._wheelsPushed();
    { const q = this._mountQ.shift(); if (q) { q[0].mountWait = false; this._mountNow(q[0], q[1]); } }
    this._runDeferred();
    this._stepJoints();
    this._pendingTears();
    this._springDoors();
    this._wheelVisuals();
    this._syncDebris();
  }
  _pendingTears() {
    for (const [n, p] of this.parts) if (p.hangT != null && !p.mount && p.state !== 'torn' && this.time - p.hangT >= 0.05) this._tear(p, PARTS[PART_KEY(n)]);
  }
  /** Is anything still being written? (tests wait on this) */
  get settling() { return this.jobs.length > 0 || !!(this.frame && this.frame.active); }

  /** For P4's replay: the hit panels' vertex positions BEFORE and AFTER, and the crush's timing (6 fixed steps = 0.1 s from startStep). */
  _snapshotHit(cr, afters) {
    const rec = this.hits.find((h) => h.crash === cr); if (!rec) return;
    rec.snapshots = [];
    for (const [m, before] of cr.before) {
      const sn = { panel: this.panels.find((p) => p.meshes.includes(m)).name, mesh: m.mesh.name, before };
      if (afters && afters.get(m)) sn.after = afters.get(m);
      else if (this.frame) { let cache = null; Object.defineProperty(sn, 'after', { enumerable: true, get: () => cache || (cache = this.frame.positionsOf(m)) }); }   // L4: the dented shape is read when the replay asks (a step never pays for ten meshes' CPU skin)
      else sn.after = new Float32Array(m.mesh.geometry.getAttribute('position').array);
      rec.snapshots.push(sn);
    }
    rec.timing = { startStep: Math.round(cr.t0 / STEP), steps: Math.round(CRUSH.growSeconds / STEP), seconds: CRUSH.growSeconds };
  }
  /** Concatenated local vertex positions of a panel's meshes (a replay reads and writes these). */
  getPanelPositions(name) {
    const p = this.parts.get(name); const arrs = p.meshes.map((m) => (this.frame && this.frame.positionsOf(m)) || m.mesh.geometry.getAttribute('position').array);
    const out = new Float32Array(arrs.reduce((a, x) => a + x.length, 0)); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out;
  }
  /** Put a panel's vertices where the replay wants them (normals follow); the live state is untouched until repair or the next hit. */
  setPanelPositions(name, array) {
    const p = this.parts.get(name); let o = 0;
    for (const m of p.meshes) {
      if (this.frame) this.frame.takeCPU(m);   // L4: the replay's positions replace the skin until the next hit
      const g = m.mesh.geometry, pos = g.getAttribute('position'); pos.array.set(array.subarray(o, o + pos.array.length)); o += pos.array.length; pos.needsUpdate = true;
      if (m.solver) { m.solver.update(pos.array, g.getAttribute('normal').array); g.getAttribute('normal').needsUpdate = true; }
    }
  }

  // ------------------------------------------------------------------ the geometry job (T1: written off the main thread, landed inside the hit)
  /** Start the geometry worker (Web Worker, transferable arrays: geomjob.js). Resolves when it holds the car's vertex data. Without one (or with JOB.worker false) a hit's geometry runs inline on the car's own arrays. */
  startGeometryWorker() {
    if (this.hero) return Promise.resolve(false);   // L3: nothing to hand a worker
    if (this._gw || !JOB.worker || typeof Worker === 'undefined') return Promise.resolve(false);
    const meshes = [], panels = [];
    for (const p of this.panels) {
      const idx = []; const b = p.bounds;
      for (const m of p.meshes) { m.gi = meshes.length; idx.push(m.gi); meshes.push(m); }
      panels.push({ name: p.name, bounds: { min: { x: b.min.x, y: b.min.y, z: b.min.z }, max: { x: b.max.x, y: b.max.y, z: b.max.z } }, fold: p.fold || null, meshes: idx });
    }
    this._gmeshes = meshes;
    const w = new Worker(new URL('./geomworker.js', import.meta.url), { type: 'module' });
    this._gw = w; this._epoch = this._jobId || 0;
    const ready = new Promise((res) => { this._gwReady = res; });
    w.onmessage = (e) => { const m = e.data; if (m.type === 'ready') this._gwReady(true); else if (m.type === 'done') this._landJob(m); };
    w.postMessage({ type: 'init', panels, meshes: meshes.map((m) => { const g = m.mesh.geometry; return { restC: m.restC, restLocal: m.restLocal, crumple: m.crumple, clampable: m.clampable, g: m.g, isPaint: m.isPaint, cavity: !!m.cavity, tess: !!m.solver, nrm0: new Float32Array(g.getAttribute('normal').array), hasCol: !!g.getAttribute('color') }; }) });
    return ready;
  }
  stopGeometryWorker() { if (this.frame) { this.frame.destroy(); this.frame = null; } if (this._gw) { this._gw.terminate(); this._gw = null; } this.jobs.length = 0; this._wake(); }
  /** True when a hit's geometry is more than JOB.latencySteps steps late: the host must hold the step until it lands (so the same crash always lands on the same step, R8). */
  geometryDue() { return this.jobs.length > 0 && this.steps - this.jobs[0].step >= JOB.latencySteps; }
  geometryWait() { return new Promise((r) => (this._waiters || (this._waiters = [])).push(r)); }
  _wake() { const w = this._waiters; if (w && w.length) { this._waiters = []; for (const r of w) r(); } }
  _inlineWorld() {
    if (this._iw) return this._iw;
    const meshes = [], panels = [];
    for (const p of this.panels) {
      const idx = [];
      for (const m of p.meshes) {
        const g = m.mesh.geometry; idx.push(meshes.length);
        meshes.push({ index: meshes.length, src: m, restC: m.restC, restLocal: m.restLocal, crumple: m.crumple, clampable: m.clampable, g: m.g, isPaint: m.isPaint, cavity: !!m.cavity, solver: m.solver, disp: m.disp, amount: m.amount, pos: g.getAttribute('position').array, col: g.getAttribute('color') ? g.getAttribute('color').array : null, nrm: g.getAttribute('normal').array, maxDisp: 0, maxAt: [0, 0, 0] });
      }
      panels.push({ name: p.name, bounds: p.bounds, fold: p.fold || null, meshes: idx });
    }
    return (this._iw = new GeomWorld(panels, meshes));
  }
  /** Hand a crash's geometry to the worker (or run it here, inline). `next` is the dent to reach, `old` the one already written. */
  _dispatch(cr, old, next) {
    next.dV = cr.dV; next.prog = 1; next.sev = crumpleSeverity(next.dV); cr.snap = next;
    const job = { id: (this._jobId = (this._jobId || 0) + 1), cr, step: this.steps };
    const msg = { type: 'job', id: job.id, old, next, box: { min: this.cabin.min, max: this.cabin.max }, spec: { radius: this.model.spec.radius, width: this.model.spec.width }, hero: this.model.key === 'hero_v2', frozen: [...this.parts].filter(([, q]) => q.state === 'torn').map(([n]) => n),
      wheels: this.wheels.map((w) => ({ pushed: w.pushed || 0, off: !!w.off, x: w.pivot.position.x, y: w.pivot.position.y, z: w.pivot.position.z })) };
    if (this._gw) { this.jobs.push(job); this._gw.postMessage(msg); return; }
    const world = this._inlineWorld(), t0 = performance.now();
    for (const m of world.meshes) { m.maxDisp = m.src.maxDisp; m.maxAt = m.src.maxAt; }
    world.hook = { take: (m) => { if (!cr.before.has(m.src)) { cr.before.set(m.src, new Float32Array(m.pos)); m._took = true; } }, drop: (m) => { if (m._took) { cr.before.delete(m.src); m._took = false; } } };
    const r = world.run(msg);
    for (const i of r.touched) { const m = world.meshes[i], o = m.src; o.maxDisp = m.maxDisp; o.maxAt = m.maxAt; m._took = false; const g = o.mesh.geometry; g.getAttribute('position').needsUpdate = true; if (m.col) g.getAttribute('color').needsUpdate = true; if (m.solver) g.getAttribute('normal').needsUpdate = true; else if (!m.cavity && g.index) g.computeVertexNormals(); }
    const ms = performance.now() - t0; this.perf.hitMs += ms; this.perf.units += r.units; this.perf.steps++; if (ms > this.perf.worstStepMs) this.perf.worstStepMs = ms;
    this._readStates(r.reads, cr);
  }
  /** The worker's answer: swap its arrays in (no copy), then read the part states and bill, in the order the job read them. */
  _landJob(m) {
    const k = this.jobs.findIndex((j) => j.id === m.id); if (k < 0) return;   // a job the car was reset past
    const job = this.jobs[k], cr = job.cr;
    for (const pk of m.touched) {
      const o = this._gmeshes[pk.mi], g = o.mesh.geometry, pos = g.getAttribute('position');
      if (!cr.before.has(o)) cr.before.set(o, pos.array);
      pos.array = pk.pos; pos.needsUpdate = true;
      if (pk.col) { const c = g.getAttribute('color'); c.array = pk.col; c.needsUpdate = true; }
      const n = g.getAttribute('normal'); n.array = pk.nrm; n.needsUpdate = true;
      o.disp = pk.disp; if (pk.amount) o.amount = pk.amount; o.maxDisp = pk.maxDisp; o.maxAt = pk.maxAt;
      if (pk.needsNormals && g.index) g.computeVertexNormals();
    }
    this.jobs.splice(k, 1);
    this.perf.hitMs += m.ms; this.perf.units += m.units; this.perf.steps++;
    const t0 = performance.now(); this._readStates(m.reads, cr, new Map(m.touched.map((pk) => [this._gmeshes[pk.mi], pk.after]))); const ms = performance.now() - t0; if (ms > this.perf.worstStepMs) this.perf.worstStepMs = ms;
    this._wake();
  }
  _statesOnly(reads) { this._readStates(reads, null, null, true); }
  _readStates(reads, cr, afters, noSnap = false) {
    for (const r of reads) {
      const p = this.parts.get(r.panel), cfg = PARTS[PART_KEY(r.panel)]; if (!p || !cfg) continue;
      if (r.early) { const dd = Math.max(0, r.depth - (cfg.absorb || 0)); if (dd > p.depth) { p.depth = dd; this.damage.parts[p.name].depth = p.depth; this._partState(p, cfg); } }
      else { p.depth = Math.max(p.depth, Math.max(0, r.depth - (cfg.absorb || 0))); this.damage.parts[p.name].depth = p.depth; this._partState(p, cfg); }
    }
    if (this.damage.deepestCrush > ENGINE.frameFrom) this._bill('frame', ENGINE.frameCost * Math.min(1, (this.damage.deepestCrush - ENGINE.frameFrom) / ENGINE.frameSpan));
    if (!noSnap) this._snapshotHit(cr, afters);
  }

  _partState(p, cfg) {
    if (!cfg) return;
    if (p.name === 'body') { this._bill('body', cfg.cost * Math.min(1, p.depth / cfg.billedAt)); return; }
    if (p.state === 'torn') return;
    this._bill(p.name, cfg.cost * Math.min(1, p.depth / cfg.tear));
    if (p.depth >= cfg.tear) {
      if (cfg.kind === 'bumper' && p.mount) return;   // H2: a bumper on joints tears by the impulse rule, not by depth
      if (cfg.kind === 'bumper' && p.hangT == null) { p.hangT = this.time; p.loose = Math.max(p.loose, 0.99); p.state = 'loose'; this.damage.parts[p.name].state = 'loose'; this._loosen(p, p.loose); this._phase(p, 'hanging', cfg.cost * 0.3); return; }   // a bumper hangs first, and tears 0.05 s later (_pendingTears)
      this._tear(p, cfg); return;
    }
    const pop = POP[p.name];
    if (pop && !p.popped && p.depth >= pop.depth) { p.popped = true; p.popAngle = pop.angle; this._phase(p, 'popped', cfg.cost * 0.2); this._loosen(p, p.loose); }   // the hood's latch pops
    const amount = clamp01((p.depth - cfg.loosen) / (cfg.tear - cfg.loosen));
    if (amount > p.loose) {
      p.loose = amount; p.state = 'loose'; this.damage.parts[p.name].state = 'loose'; this._loosen(p, amount);
      this._phase(p, cfg.kind === 'bumper' ? 'hanging' : cfg.kind === 'door' ? 'sprung' : 'popped', cfg.cost * 0.3);
    }
  }
  /** DESIGN_V2 4.2: a door springs a hand's width on its hinge when the frame crush passes 0.30 m (0.15 s after contact), then swings with the motion (a damped swing). */
  _springDoors() {
    for (const cr of this.crashes) {
      if (cr.applied <= SPRING.crushM || this.time - cr.t0 < SPRING.delayS) continue;
      for (const [n, p] of this.parts) {
        if (!/^door_/.test(n) || p.state === 'torn' || p.spring) continue;
        const reach = cr.zone === 'top' || (cr.zone === 'front' && n[5] === 'F') || (cr.zone === 'rear' && n[5] === 'R') || (cr.zone === 'left' && n[6] === 'L') || (cr.zone === 'right' && n[6] === 'R');
        if (!reach) continue;
        p.spring = SPRING.angle; p.springT = this.time; p.swingF = 1;
        this._phase(p, 'sprung', PARTS.door.cost * 0.25); this._bill(n, PARTS.door.cost * 0.25); this._loosen(p, p.loose);
      }
    }
    for (const [n, p] of this.parts) {
      if (p.springT == null || p.state === 'torn') continue;
      const dt = this.time - p.springT; if (dt > 2.5) { if (p.swingF !== 1) { p.swingF = 1; this._loosen(p, p.loose); } continue; }
      p.swingF = 1 + SPRING.swing * Math.exp(-SPRING.swingDecay * dt) * Math.cos(2 * Math.PI * SPRING.swingHz * dt);
      this._loosen(p, p.loose);
    }
  }
  _loosen(p, a) {
    if (p.mount) return;   // H2: a joint-held part is driven by Jolt
    const n = p.node, q = new THREE.Quaternion();
    n.position.copy(p.homePos); n.quaternion.copy(p.homeQuat);
    if (p.name === 'hood') { n.quaternion.copy(p.homeQuat).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.max(p.popAngle || 0, 0.45 * a))); }
    else if (p.name === 'trunk') { n.quaternion.copy(p.homeQuat).multiply(q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.min(p.popAngle || 0, -0.7 * a))); }
    else if (/^door_/.test(p.name)) { const s = Math.sign(p.pivot.x) || 1; n.quaternion.copy(p.homeQuat).multiply(q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s * Math.max((p.spring || 0) * (p.swingF || 1), 0.55 * a))); }
    else if (/^bumper_/.test(p.name)) {
      const front = p.name === 'bumper_F', cr = this.crashes[this.crashes.length - 1];
      let lat = 0; if (cr) { for (const s of cr.sources) lat += s[0]; lat /= Math.max(1, cr.sources.length); }
      const hit = lat >= 0 ? 1 : -1;                        // the end nearest the hit lets go
      const half = (p.bounds.max.x - p.bounds.min.x) / 2;
      const E = new THREE.Vector3(-hit * half, 0, 0);       // the end that holds
      const dirSign = (front ? 1 : -1) * Math.sign(hit * 2 * half);
      const th = 0.75 * a * dirSign;
      const R = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), th);
      n.quaternion.copy(p.homeQuat).multiply(R);
      n.position.copy(p.homePos).add(E.clone().sub(E.clone().applyQuaternion(R)));
    }
  }

  _tear(p, cfg) {
    if (this.frame) this.frame.bakePart(p);
    p.state = 'torn'; this.damage.parts[p.name].state = 'torn';
    this._bill(p.name, cfg.cost);
    this.events.push({ type: 'tear', name: p.name, t: this.time }); this._phase(p, 'torn', cfg.cost);
    if (p.mount) { p.mount.done = true; for (const j of p.mount.joints) j.remove(); this._freePart(p); return; }
    if (this._busy()) { this._deferred.push({ t: this.time, fn: () => { p._hullPts = hullPoints(p.node, JOINTS.hullPoints, true); this._deferred.unshift({ t: this.time, fn: () => { this._spawnDebris(p, cfg.mass || 10); p._hullPts = null; } }); } }); return; }   // its hull is the finished crush
    this._spawnDebris(p, cfg.mass || 10);
  }
  _spawnDebris(p, mass) {
    p.debrisMade = true;
    const node = p.node, parent = this.object3d.parent;
    node.updateWorldMatrix(true, false);
    const wp = new THREE.Vector3(), wq = new THREE.Quaternion(), ws = new THREE.Vector3();
    node.matrixWorld.decompose(wp, wq, ws);
    const b = new THREE.Box3(); node.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); b.union(o.geometry.boundingBox); } });
    const ctr = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    if (parent) parent.attach(node);
    if (!this.phys) { p.debris = null; return; }
    const cv = this.handle.velocity(); const cr = this.crashes[this.crashes.length - 1];
    const out = cr ? new THREE.Vector3(-cr.dir[0], -cr.dir[1], -cr.dir[2]).applyQuaternion(this.object3d.quaternion) : new THREE.Vector3(0, 0, 0);
    const r = this.rng;
    const kick = DEBRIS.kick * (0.6 + r());
    // a torn part flies back off the obstacle onto the pad, never into it: remove the velocity component toward what was hit, add a rebound
    const nO = out.clone().normalize(); const toward = cv[0] * nO.x + cv[1] * nO.y + cv[2] * nO.z;
    const vel = [cv[0] - nO.x * toward - nO.x * (0.8 + r() * 0.8) + 0.9 + r() * 0.8,   // torn parts also slide out to the +X side: they lie on the pad where a side camera sees them
       Math.max(cv[1], 0) + DEBRIS.up * (1 + r()), cv[2] - nO.z * toward - nO.z * (0.8 + r() * 0.8) + (r() - 0.5) * 1];
    const ang = [(r() - 0.5) * 8, (r() - 0.5) * 8, (r() - 0.5) * 8];
    if (this.debris.length >= DEBRIS.max) this._retire(this.debris[0]);
    const h = this.phys.addDebris({ points: p._hullPts || hullPoints(node, JOINTS.hullPoints, true), mass, position: [wp.x, wp.y, wp.z], quat: [wq.x, wq.y, wq.z, wq.w], velocity: vel, angular: ang, owner: this.handle, subgroup: 1 + (this._sub = (this._sub || 0) + 1) % 15, fresh: true, freeNow: true });
    this.debris.push({ part: p, handle: h, t0: this.time });
  }
  _syncDebris() {
    // (attached parts live in this.debris too: their mesh follows the body in play and in the replay)
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      const { p, q } = d.handle.pose();
      const nd = d.part.node, par = nd.parent;
      if (par && par !== this.object3d.parent && par.matrixWorld) {   // S2: a car that is not in a scene (the lab) leaves the torn piece under the car's own group; the body's pose is a WORLD pose, so it is taken through the parent's inverse (else the piece is drawn at the car's position plus its own)
        par.updateWorldMatrix(true, false); _sm.compose(_sp.set(p[0], p[1], p[2]), _sq.set(q[0], q[1], q[2], q[3]), _ss.set(1, 1, 1)).premultiply(_si.copy(par.matrixWorld).invert()); _sm.decompose(nd.position, nd.quaternion, _ss);
      } else { nd.position.set(p[0], p[1], p[2]); nd.quaternion.set(q[0], q[1], q[2], q[3]); }
      if (!d.attached && !d.part.hullFinal && this.time - d.t0 > 0.25 && !this._busy()) { this.phys.reshape(d.handle, hullPoints(d.part.node, JOINTS.hullPoints, true)); d.part.hullFinal = true; }   // S2 (R41): the hull is taken again from the finished mesh once the crush has stopped growing, so the piece rests on what is drawn
      if (this.time - d.t0 > DEBRIS.lieSeconds) this._retire(d);
    }
  }
  _retire(d) { d.part.node.visible = false; this.phys.removeBody(d.handle); const i = this.debris.indexOf(d); if (i >= 0) this.debris.splice(i, 1); }

  // ------------------------------------------------------------------ measurement
  /** The deepest setback along the crash direction, read from the dented vertices (torn parts included), metres. The crumpled copy's share (the folds) is taken out: this is the crush law's depth. */
  measuredCrushM(dir) {
    let d = dir; if (!d) { const cr = this.crashes.reduce((a, c) => (!a || c.target > a.target ? c : a), null); d = cr ? cr.dir : [0, 0, 1]; }
    let best = 0;
    for (const p of this.panels) for (const m of p.meshes) { if (m.cavity) continue; const a = m.disp, c = m.crumple, am = m.amount; for (let i = 0; i < a.length; i += 3) { const k = am && c ? am[i / 3] : 0; const v = (a[i] - (k ? k * c[i] : 0)) * d[0] + (a[i + 1] - (k ? k * c[i + 1] : 0)) * d[1] + (a[i + 2] - (k ? k * c[i + 2] : 0)) * d[2]; if (v > best) best = v; } }   // the crush law's depth: the push, not the folds' share
    return best;
  }
  /** Per panel: max displacement and where, state, depth. The measured hook. */
  report() {
    const panels = {};
    for (const [n, p] of this.parts) {
      let mx = 0, at = [0, 0, 0];
      for (const m of p.meshes || []) if (!m.cavity && m.maxDisp > mx) { mx = m.maxDisp; at = m.maxAt; }
      panels[n] = { maxDispM: mx, maxAt: at, state: p.state, depthM: p.depth };
    }
    return { id: this.id, panels, engineHealth: this.damage.engineHealth, wheelBend: this.wheels.map((w) => w.bend), wheelOff: this.wheels.map((w) => w.off), dollars: this.damage.dollars, crashes: this.damage.crashes,
      hits: this.crashes.map((c) => ({ zone: c.zone, dVkmh: c.dV, crushM: c.applied, targetM: c.target, point: c.sources[c.sources.length > 4 ? c.sources.length - 1 - Math.floor((c.sources.length - 1) / 2) : 0] })), hash: this.snapshot(), measuredCrushM: this.measuredCrushM(), totaled: this.damage.totaled };
  }
  /** A hash of every dentable vertex displacement and the body pose, for the determinism test. */
  snapshot() {
    let h = 2166136261 >>> 0; const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
    const mix = (v) => { f32[0] = v; h = Math.imul(h ^ u32[0], 16777619) >>> 0; };
    for (const p of this.panels) for (const m of p.meshes) { const a = m.disp; for (let i = 0; i < a.length; i++) mix(a[i]); }
    if (this.handle) { const { p, q } = this.handle.pose(); p.forEach(mix); q.forEach(mix); }
    return h;
  }
  _showCavities(on) { this._cavShown = on; this.object3d.traverse((o) => { if (o.isMesh && o.name.startsWith('cavity_')) o.visible = on; }); }
  repair() {
    if (this.model.key === 'hero_v2') this._showCavities(false);
    if (this.frame) this.frame.reset();
    this.jobs.length = 0; this._mountQ.length = 0; this._deferred.length = 0; if (this._gw) { this._epoch = this._jobId || 0; this._gw.postMessage({ type: 'reset' }); }
    for (const p of this.panels) for (const m of p.meshes) {
      m.disp.fill(0); if (m.amount) m.amount.fill(0); m.maxDisp = 0; const g = m.mesh.geometry, pos = g.getAttribute('position'); pos.array.set(m.restLocal); pos.needsUpdate = true;
      const col = g.getAttribute('color'); if (col) { col.array.fill(1); col.needsUpdate = true; }
      if (m.solver) { m.solver.update(pos.array, g.getAttribute('normal').array); g.getAttribute('normal').needsUpdate = true; }
    }
    for (const [n, p] of this.parts) { p.state = 'attached'; p.phase = 'attached'; p.depth = 0; p.loose = 0; p.spring = 0; p.springT = null; p.hangT = null; p.popped = false; p.popAngle = 0; p.mountWait = false; p.debrisMade = false; p.hullFinal = false; p.node.visible = true; this.object3d.add(p.node); p.node.position.copy(p.homePos); p.node.quaternion.copy(p.homeQuat); this.damage.parts[n] = { state: 'attached', phase: 'attached', depth: 0 }; if (p.crack) { p.crack.uCrack.value = 0; p.crack.uCrackN.value = 0; } }
    for (const d of [...this.debris]) this._retire(d);
    this.wheels.forEach((w) => { w.bend = 0; w.off = false; w.pushed = 0; });
    this.crashes.length = 0; this.hits.length = 0;
    Object.assign(this.damage, { dollars: 0, crashes: 0, engineHealth: ENGINE.startHealth, totaled: false, deepestCrush: 0, billed: {} });
  }
}
