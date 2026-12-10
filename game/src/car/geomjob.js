// T1: ONE crash's geometry, written off the main thread. The same function runs in a Web Worker (the standard pattern: MDN "Transferable objects" -
// the worker owns its copy of the car's vertex data, and hands the finished position / colour / normal / displacement arrays back as transferables, so
// the main thread only swaps arrays: no copy, no per-vertex work) and, in `inline` mode (a held clock: tests and films), directly on the car's own
// arrays. One code path, so the same hit gives the same vertices either way (R8). Pure: no three.js, no Jolt; the maths is crumple.js's, unchanged.
import { CRUSH, CRUMPLE, PARTS } from '../feel.js';
import { dentDisp, clipToBox, crumpleRadius, crumpleSeverity, crumpleWeight, boxOf, CreasedNormals } from './crumple.js';

const _a = [0, 0, 0], _b = [0, 0, 0];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const cellKey = (ix, iy, iz) => ((ix + 512) * 1024 + (iy + 512)) * 1024 + (iz + 512);
export const PART_KEY = (n) => (/^door_/.test(n) ? 'door' : n);

/** How far along the push (times the axial reach) the nearest corner of a panel's box is from the contact face. */
function panelReach(b, cr) {
  let m = Infinity;
  for (let k = 0; k < 8; k++) { const v = ((k & 1 ? b.max.x : b.min.x) * cr.dir[0] + (k & 2 ? b.max.y : b.min.y) * cr.dir[1] + (k & 4 ? b.max.z : b.min.z) * cr.dir[2]); if (v < m) m = v; }
  return Math.max(0, m - cr.faceS) * CRUMPLE.axialReach;
}

/** The world a job runs on. panels: [{ name, bounds:{min,max}, fold, meshes:[index] }]; meshes: per mesh { restC, restLocal, crumple, clampable, g, isPaint, cavity, solver, disp, amount, pos, col, nrm, maxDisp, maxAt }. */
export class GeomWorld {
  constructor(panels, meshes) { this.panels = panels; this.meshes = meshes; }
  /** Run one job. Returns { touched: [mesh index], reads: [{ panel, early, depth }], units }. */
  run({ old, next, box, wheels, spec, hero, frozen = [] }) {
    const R = next.R + 0.15, Rc = crumpleRadius(next.dV) + 0.05, Rr = Math.max(R, Rc);
    next.prog = 1; next.sev = crumpleSeverity(next.dV);
    const bxp = boxOf(next.sources), touched = new Set(), reads = []; let units = 0;
    const dist = (p) => { let m = Infinity; for (const s of next.sources) { const b = p.bounds; m = Math.min(m, Math.hypot(Math.max(b.min.x - s[0], 0, s[0] - b.max.x), Math.max(b.min.y - s[1], 0, s[1] - b.max.y), Math.max(b.min.z - s[2], 0, s[2] - b.max.z))); } return m + (p.name === 'body' ? 0.5 : 0); };
    const sorted = [...this.panels].sort((a, c) => dist(a) - dist(c));
    // THE EARLY READ: every part's state is decided from a sample of its welded positions before any geometry is written
    for (const p of sorted) {
      if (!PARTS[PART_KEY(p.name)] || p.name === 'body') continue;
      let mxd = 0;
      for (const mi of p.meshes) {
        const m = this.meshes[mi];
        if (!m.isPaint || m.cavity) continue;
        const g = m.g, rest = m.restC, ctx = { fold: p.fold ? p.fold : null, noise: true };
        for (let gi = 0; gi < g.n; gi += 12) {
          const v0 = g.rep[gi], x = rest[v0 * 3], y = rest[v0 * 3 + 1], z = rest[v0 * 3 + 2];
          dentDisp(_a, x, y, z, next, next.C, ctx);
          if (old) { dentDisp(_b, x, y, z, old, old.C, ctx); _a[0] -= _b[0]; _a[1] -= _b[1]; _a[2] -= _b[2]; }
          const w = crumpleWeight(x, y, z, next), da = Math.max(0, w - m.amount[v0]), c = m.crumple, i = v0 * 3;
          const dx = m.disp[i] + _a[0] + da * c[i], dy = m.disp[i + 1] + _a[1] + da * c[i + 1], dz = m.disp[i + 2] + _a[2] + da * c[i + 2];
          const mag = Math.sqrt(dx * dx + dy * dy + dz * dz); if (mag > mxd) mxd = mag;
        }
      }
      reads.push({ panel: p.name, early: true, depth: mxd });
    }
    for (const p of sorted) {
      if (frozen.includes(p.name)) continue;   // a part that already tore off has its hull from the finished crush: its mesh is not written again
      const b = p.bounds; let hit = false;
      for (const s of next.sources) {
        const dx = Math.max(b.min.x - s[0], 0, s[0] - b.max.x), dy = Math.max(b.min.y - s[1], 0, s[1] - b.max.y), dz = Math.max(b.min.z - s[2], 0, s[2] - b.max.z);
        if (next.axial) { if (dx <= Rr && ((p.fold && Math.sign(next.dir[2]) === p.fold.hitSign) || panelReach(b, next) < Rc)) { hit = true; break; } } else if (dx * dx + dy * dy + dz * dz <= Rr * Rr) { hit = true; break; }
      }
      if (!hit) continue;
      let depth = 0, any = false;
      const order = p.meshes.map((i) => this.meshes[i]).sort((a, c) => (c.isPaint && !c.cavity) - (a.isPaint && !a.cavity));
      const paintCount = p.meshes.filter((i) => this.meshes[i].isPaint && !this.meshes[i].cavity).length;
      let stateDone = false;
      for (const m of order) {
        const g = m.g, pos = m.pos, col = m.col, nrm = m.nrm;
        const ctx = { fold: p.fold && !m.cavity ? p.fold : null, noise: !m.cavity };
        const rest = m.restC, d = m.disp, loc = m.restLocal, amount = m.amount, crumple = m.crumple, fd = m.solver ? (m.fd || (m.fd = new Uint8Array(rest.length / 9))) : null;
        let list;
        if (!next.axial) {
          list = []; const c = g.cell, Rg = Math.max(Rr, next.C * Math.PI / (2 * CRUSH.maxSlope) + 0.05), lo = [bxp.min[0] - Rg, bxp.min[1] - Rg, bxp.min[2] - Rg], hi = [bxp.max[0] + Rg, bxp.max[1] + Rg, bxp.max[2] + Rg];
          for (let ix = Math.floor(lo[0] / c); ix <= Math.floor(hi[0] / c); ix++) for (let iy = Math.floor(lo[1] / c); iy <= Math.floor(hi[1] / c); iy++) for (let iz = Math.floor(lo[2] / c); iz <= Math.floor(hi[2] / c); iz++) { const a = g.grid.get(cellKey(ix, iy, iz)); if (a) for (const gi of a) list.push(gi); }
        } else { list = g.all; }
        if (!list.length) continue;
        if (this.hook) this.hook.take(m);
        const dirtyFaces = []; let mx = 0, at = 0, moved = false;
        for (let k = 0; k < list.length; k++) {
          const gi = list[k], v0 = g.rep[gi], x = rest[v0 * 3], y = rest[v0 * 3 + 1], z = rest[v0 * 3 + 2];
          dentDisp(_a, x, y, z, next, next.C, ctx);
          if (old) { dentDisp(_b, x, y, z, old, old.C, ctx); _a[0] -= _b[0]; _a[1] -= _b[1]; _a[2] -= _b[2]; }
          let dx = _a[0], dy = _a[1], dz = _a[2], ch = dx !== 0 || dy !== 0 || dz !== 0;
          if (crumple) {
            const w = crumpleWeight(x, y, z, next);
            if (w > amount[v0] + 1e-4) { const da = w - amount[v0], c = crumple; dx += da * c[v0 * 3]; dy += da * c[v0 * 3 + 1]; dz += da * c[v0 * 3 + 2]; ch = true; for (let q = g.start[gi]; q < g.start[gi + 1]; q++) amount[g.mem[q]] = w; }
          }
          if (!ch) { units += 0.1; continue; }
          moved = true; units += 1;
          for (let q = g.start[gi]; q < g.start[gi + 1]; q++) {
            const v = g.mem[q], i = v * 3;
            d[i] += dx; d[i + 1] += dy; d[i + 2] += dz;
            if (m.clampable && m.clampable[v]) {
              const fx = rest[i] + d[i], fy = rest[i + 1] + d[i + 1], fz = rest[i + 2] + d[i + 2];
              if (fx > box.min[0] && fx < box.max[0] && fy > box.min[1] && fy < box.max[1] && fz > box.min[2] && fz < box.max[2]) {
                const sc = clipToBox(rest[i], rest[i + 1], rest[i + 2], d[i], d[i + 1], d[i + 2], box);
                if (sc < 1) { d[i] *= sc; d[i + 1] *= sc; d[i + 2] *= sc; }
              }
            }
            if (!m.cavity && hero) clearTyres(wheels, spec, rest, d, i);
            if (p.name === 'hood' && rest[i + 2] + d[i + 2] > p.bounds.max.z) d[i + 2] = p.bounds.max.z - rest[i + 2];
            pos[i] = loc[i] + d[i]; pos[i + 1] = loc[i + 1] + d[i + 1]; pos[i + 2] = loc[i + 2] + d[i + 2];
            const mag = Math.sqrt(d[i] * d[i] + d[i + 1] * d[i + 1] + d[i + 2] * d[i + 2]);
            if (mag > mx) { mx = mag; at = i; }
            if (col) { const t = clamp01((mag - CRUSH.barePastDepth) / (CRUSH.bareFullDepth - CRUSH.barePastDepth)); const vv = 1 - t * (1 - CRUSH.bareTint); col[i] = col[i + 1] = col[i + 2] = vv; }
            if (fd) { const f = (v / 3) | 0; if (!fd[f]) { fd[f] = 1; dirtyFaces.push(f); } }
          }
        }
        if (!moved) { if (this.hook) this.hook.drop(m); continue; }
        any = true; touched.add(m.index);
        m.maxDisp = Math.max(m.maxDisp, mx); if (mx >= m.maxDisp) m.maxAt = [rest[at], rest[at + 1], rest[at + 2]];
        if (m.solver) {
          const sv = m.solver; sv.beginPatch(); sv.patchFaces(pos, dirtyFaces, 0, dirtyFaces.length);
          sv.patchGroups(nrm, 0, sv.patchGroupCount()); units += dirtyFaces.length * 0.25;
          for (const f of dirtyFaces) fd[f] = 0;
        } else if (!m.cavity) m.needsNormals = true;
        if (m.isPaint && !m.cavity) depth = Math.max(depth, m.maxDisp);
        if (!stateDone && m === order[Math.max(0, paintCount - 1)] && any) { stateDone = true; reads.push({ panel: p.name, early: false, depth }); }
      }
    }
    return { touched: [...touched], reads, units };
  }
}

/** W1 4b: a vertex of the displaced skin inside a pushed wheel's tyre is moved outward around the axle, in the wheel's plane. */
export function clearTyres(wheels, spec, rest, d, i, own = false) {
  const j = own ? 0 : i;   // L3: `own` = d is a 3-array for the vertex at rest[i]
  for (const w of wheels) {
    if (!w.pushed || w.off) continue;
    const R = spec.radius + 0.02, hw = spec.width / 2 + 0.06;
    const fx = rest[i] + d[j], fy = rest[i + 1] + d[j + 1], fz = rest[i + 2] + d[j + 2];
    if (Math.abs(fx - w.x) > hw) continue;
    const ry = fy - w.y, rz = fz - w.z, r = Math.hypot(ry, rz);
    if (r >= R) continue;
    const k = r > 1e-4 ? R / r : 0; d[j + 1] += (k ? ry * k : R) - ry; d[j + 2] += (k ? rz * k : 0) - rz;
  }
}

// ---- the worker side of the protocol ----
export function workerMain(scope) {
  let world = null, epoch = 0;
  scope.onmessage = (e) => {
    const m = e.data;
    if (m.type === 'init') {
      const meshes = m.meshes.map((s, index) => {
        const o = { ...s, index, pos: new Float32Array(s.restLocal), col: s.isPaint && s.hasCol ? new Float32Array(s.restLocal.length).fill(1) : null, nrm: new Float32Array(s.nrm0), disp: new Float32Array(s.restLocal.length), amount: s.crumple ? new Float32Array(s.restLocal.length / 3) : null, maxDisp: 0, maxAt: [0, 0, 0], solver: null };
        if (s.tess) { o.solver = new CreasedNormals(s.restLocal, CRUSH.creaseDegrees); o.solver.update(o.pos, new Float32Array(o.pos.length)); }
        return o;
      });
      world = new GeomWorld(m.panels, meshes); scope.postMessage({ type: 'ready' });
    } else if (m.type === 'reset') {
      epoch++;
      for (const o of world.meshes) { o.pos.set(o.restLocal); if (o.col) o.col.fill(1); o.disp.fill(0); if (o.amount) o.amount.fill(0); o.maxDisp = 0; o.maxAt = [0, 0, 0]; if (o.solver) { o.solver.update(o.pos, o.nrm); } }
    } else if (m.type === 'job') {
      const t0 = performance.now(); const r = world.run(m);
      const out = [], xfer = [];
      for (const mi of r.touched) { const o = world.meshes[mi]; const pk = { mi, pos: o.pos.slice(), col: o.col ? o.col.slice() : null, nrm: o.nrm.slice(), disp: o.disp.slice(), after: o.pos.slice(), amount: o.amount ? o.amount.slice() : null, maxDisp: o.maxDisp, maxAt: o.maxAt, needsNormals: !!o.needsNormals }; out.push(pk); xfer.push(pk.pos.buffer, pk.nrm.buffer, pk.disp.buffer, pk.after.buffer); if (pk.col) xfer.push(pk.col.buffer); if (pk.amount) xfer.push(pk.amount.buffer); }
      scope.postMessage({ type: 'done', id: m.id, touched: out, reads: r.reads, units: r.units, ms: performance.now() - t0 }, xfer);
    }
  };
}
