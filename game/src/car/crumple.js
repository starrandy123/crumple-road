// The crumple math: pure functions on plain numbers (no three.js, no Jolt), so every rule can be measured on its own.
// Form from DESIGN.md 5.3. The in-place plastic idea (a dent never springs back) and the sheet-folds-to-keep-its-length idea
// come from open-road (MIT, src/damage/Deformer.ts: "its length is conserved, so each vertex gets a wrinkle"); the maths here is new.
import { CRUSH, CRUMPLE } from '../feel.js';
import { valueNoise3 } from './rng.js';

const C_ = CRUSH;
/** Crush depth in metres from delta-V in km/h (the Campbell line, capped). */
export function crushDepthM(dVkmh, capM) {
  return Math.max(0, Math.min(capM, (dVkmh - C_.b0Kmh) / C_.b1KmhPerM));
}
export function dentRadius(C) { return C_.radiusBase + C_.radiusPerCrush * C; }
export function cosWeight(r, R) { return r >= R ? 0 : 0.5 * (1 + Math.cos(Math.PI * r / R)); }


const HOOD_GAP = 0.05;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const gau = (x, c, w) => { const t = (x - c) / w; return Math.exp(-t * t); };

// ---- THE CRUMPLED COPY (DESIGN_V2 4.1): the shipped "deformed copy" method (War Thunder's Dagor engine: a second, pre-crumpled
// shape with the same vertex order, blended in per vertex by an amount that only ever goes up). crumpleDelta is a pure function of a
// vertex's REST place, so a vertex that appears twice (paint and underbody) gets the same delta and a panel's vertex order is its own.
/**
 * The delta (metres, chassis frame) a vertex travels at amount 1. `ctx`: { seed, b (the panel's rest bounds, {min,max}), centre z of the shell, roofY, hubs }.
 * Hood and trunk: two ridges across (30-45 % and 60-75 % of the length, the second higher), a sink between and at the nose, the rear edge lifting toward the
 * windshield. Bumpers: a V fold across plus a horizontal crease and one end sagging. Doors: a diagonal buckle. Body shell: wrinkles in the fenders behind the
 * wheel arches and a buckle in the roof. Noise on top (seeded; Dagor's crumple_rnd 0.5, noise_power 1.3).
 */
export function crumpleDelta(out, name, x, y, z, ctx) {
  const K = CRUMPLE, b = ctx.b;
  let dx = 0, dy = 0, dz = 0;
  const cx = (b.min.x + b.max.x) / 2, cy = (b.min.y + b.max.y) / 2, cz = (b.min.z + b.max.z) / 2;
  const hw = Math.max(1e-3, (b.max.x - b.min.x) / 2), hh = Math.max(1e-3, (b.max.y - b.min.y) / 2), hl = Math.max(1e-3, (b.max.z - b.min.z) / 2);
  if (name === 'hood' || name === 'trunk') {
    const hood = name === 'hood', len = 2 * hl;
    const u = hood ? (z - b.min.z) / len : (b.max.z - z) / len;   // 0 at the leading edge, 1 at the hinge
    const xn = (x - cx) / hw, e = 1 - 0.3 * xn * xn;
    const g1 = gau(u, K.ridge1 + 0.05 * xn, K.ridgeW), g2 = gau(u, K.ridge2 - 0.04 * xn, K.ridgeW);
    dy = (K.ridge1H * g1 + K.ridge2H * g2 - 0.05 * gau(u, 0.52, 0.08) - 0.05 * gau(u, 0.12, 0.06)) * e + K.rearLift * sstep(0.86, 1.0, u) + 0.015 * Math.sin(3 * Math.PI * xn) * (g1 + g2);
    dz = (hood ? 1 : -1) * 0.05 * (g1 + g2);
  } else if (/^bumper_/.test(name)) {
    const xn = (x - cx) / hw, yn = (y - cy) / hh, into = cz < 0 ? 1 : -1;   // front bumper folds back toward +z
    dz = into * (0.09 * gau(xn, 0.12, 0.45) + 0.05 * gau(yn, 0.1, 0.35) * (0.4 + 0.6 * gau(xn, -0.1, 0.7)) + 0.025 * Math.sin(7 * xn + 1.3));
    dy = -0.07 * sstep(0, 1, xn);
  } else if (/^door_/.test(name)) {
    const side = Math.sign(cx) || 1, zn = (z - cz) / hl, yn = (y - cy) / hh, s = 0.8 * zn + 0.6 * yn;
    dx = side * (0.07 * gau(s, 0.15, 0.14) - 0.06 * gau(s, -0.3, 0.12) + 0.05 * gau(s, 0.5, 0.12) - 0.04 * gau(s, 0.8, 0.1));
    dy = -0.02 * gau(s, 0.15, 0.3);
  } else if (name === 'body') {
    // roof buckle: the sag between a ridge ahead of it and a ridge behind it
    const ry = sstep(ctx.roofY - 0.14, ctx.roofY - 0.03, y) * Math.max(0, 1 - (x / 0.75) * (x / 0.75));
    if (ry > 0) dy += ry * (-0.07 * gau(z, ctx.zc, 0.45) + 0.04 * gau(z, ctx.zc + 0.42, 0.09) + 0.03 * gau(z, ctx.zc - 0.42, 0.09));
    // fender wrinkles behind each front arch (toward the cabin), ahead of each rear arch
    if (Math.abs(x) > 0.55) {
      for (const h of ctx.hubs) {
        const front = h.z < 0, d = front ? z - h.z : h.z - z;   // distance behind the arch, towards the cabin
        if (d < 0.38 || d > 1.0) continue;
        const env = sstep(0.38, 0.5, d) * (1 - sstep(0.85, 1.0, d)) * sstep(h.y + 0.05, h.y + 0.2, y) * (1 - sstep(h.y + 0.6, h.y + 0.8, y));
        if (env > 0 && Math.sign(x) === Math.sign(h.x)) { dx += Math.sign(x) * K.fenderWrinkle * Math.sin(2 * Math.PI * d / 0.2) * env; dy += 0.012 * Math.cos(2 * Math.PI * d / 0.2) * env; }
      }
    }
  }
  // noise on top: crumple_rnd 0.5, noise_power 1.3
  const nw = K.noiseWavelength, s0 = ctx.seed | 0;
  const n = (ox) => { const v = valueNoise3(x / nw + ox, y / nw + ox * 0.7, z / nw - ox, s0 + ox * 131); return Math.sign(v) * Math.pow(Math.abs(v), K.noisePower); };
  out[0] = dx + K.noiseAmp * n(0); out[1] = dy + K.noiseAmp * n(3); out[2] = dz + K.noiseAmp * n(7);
  return out;
}
/** How much of the crumpled copy a hit puts on a vertex NOW (0..1): smooth falloff over 0.25 m + 0.006 m per km/h of delta-V from the contact, times how hard it was and how far it has grown. */
export function crumpleWeight(x, y, z, crash) {
  const K = CRUMPLE, bx = crash.box || (crash.box = boxOf(crash.sources));
  const R = crash.cR !== undefined ? crash.cR : (crash.cR = crumpleRadius(crash.dV));
  const ddx = Math.max(bx.min[0] - x, 0, x - bx.max[0]);
  if (ddx >= R) return 0;
  let dist;
  if (crash.axial) {   // the crush runs back along the car: the folds ride along the hood and the fenders, so the reach along the push is a fifth of the distance
    const s = Math.max(0, (x * crash.dir[0] + y * crash.dir[1] + z * crash.dir[2]) - crash.faceS) * K.axialReach;
    if (s >= R) return 0;
    const ddy = Math.max(bx.min[1] - y, 0, y - bx.max[1]) * K.axialUp;
    dist = Math.sqrt(ddx * ddx + ddy * ddy + s * s);
  } else {
    const ddy = Math.max(bx.min[1] - y, 0, y - bx.max[1]), ddz = Math.max(bx.min[2] - z, 0, z - bx.max[2]);
    dist = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);
  }
  if (dist >= R) return 0;
  const w = 0.5 * (1 + Math.cos(Math.PI * dist / R)) * crash.sev * crash.prog;
  return w < CRUMPLE.minWeight ? 0 : w;   // the far fringe of the falloff is under a millimetre: not worth a vertex
}
export function crumpleRadius(dV) { return CRUMPLE.radiusBase + CRUMPLE.radiusPerKmh * dV; }
export function crumpleSeverity(dV) { return Math.min(1, Math.max(CRUMPLE.sevMin, (dV - C_.b0Kmh) / CRUMPLE.sevSpanKmh)); }

/** The contact patch as a box, shrunk by PATCH_SHRINK on every side: a wall patch stays a wide flat, a pole's patch becomes a point. */
const PATCH_SHRINK = 0.15;
export function boxOf(src) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const s of src) for (let a = 0; a < 3; a++) { if (s[a] < min[a]) min[a] = s[a]; if (s[a] > max[a]) max[a] = s[a]; }
  for (let a = 0; a < 3; a++) { const mid = (min[a] + max[a]) / 2, h = Math.max(0, (max[a] - min[a]) / 2 - PATCH_SHRINK); min[a] = mid - h; max[a] = mid + h; }
  return { min, max };
}
export function dentDisp(out, x, y, z, crash, C, ctx) {
  out[0] = out[1] = out[2] = 0;
  if (C <= 0) return out;
  const R = crash.R, src = crash.sources;
  const bx = crash.box || (crash.box = boxOf(src));
  // distance to the contact patch (a flat wall flattens the whole face; a pole is a point)
  const ddx = Math.max(bx.min[0] - x, 0, x - bx.max[0]), ddy = Math.max(bx.min[1] - y, 0, y - bx.max[1]), ddz = Math.max(bx.min[2] - z, 0, z - bx.max[2]);
  const f = ctx.fold;
  if (f && crash.axial && Math.sign(crash.dir[2]) === f.hitSign) {
    // The hood and trunk are pushed back along their own sheet: the leading edge by the LOCAL crush C(v) (an off-centre hit moves one side more), the push dying
    // out toward the hinge. The folds themselves are the crumpled copy's (crumpleDelta); this only says WHERE and HOW DEEP.
    const w = cosWeight(ddx, Math.max(R + 0.1, C * Math.PI / (2 * 0.15)));
    if (w <= 0) return out;
    const Cv = C * w - HOOD_GAP;   // the hood's nose sits behind the bumper face, so it moves HOOD_GAP less than the crush
    if (Cv < 0.004) return out;
    const Lf = Math.min(f.L, 2 * R + C);
    const u = (y - f.leadY) * f.a[0] + (z - f.leadZ) * f.a[1];
    const tail = Math.min(1, Math.max(0, 1 - u / Lf)), along = Cv * tail * tail * (3 - 2 * tail);
    out[1] = along * f.a[0];
    out[2] = along * f.a[1];
    return out;
  }
  const dir = crash.dir;
  if (crash.wide && !f && crash.zoneLen) {
    // Wide contact: the crush zone SHORTENS like an accordion: z scaled by (Zc - C) / Zc about the firewall, the side skins buckle outward.
    const Zc = crash.zoneLen;
    const s = (x * dir[0] + y * dir[1] + z * dir[2]) - crash.faceS;     // distance from the contact face along the push
    if (s < 0 || s >= Zc) return out;
    // lateral reach: distance to the patch ignoring the push axis
    const a0 = Math.abs(dir[0]) > 0.7 ? 0 : ddx, a1 = Math.abs(dir[1]) > 0.7 ? 0 : ddy, a2 = Math.abs(dir[2]) > 0.7 ? 0 : ddz;
    const w = cosWeight(Math.sqrt(a0 * a0 + a1 * a1 + a2 * a2), Math.max(R, C * Math.PI / (2 * C_.maxSlope)));
    if (w <= 0) return out;
    let k = C * (1 - s / Zc) * w;
    out[0] = dir[0] * k; out[1] = dir[1] * k; out[2] = dir[2] * k;
    // side skins buckle outward in wrinkles (not for the hood/trunk, which fold)
    const ax = Math.abs(x);
    const sk = Math.min(1, Math.max(0, (ax - (crash.skinX - 0.12)) / 0.12));   // a smooth ramp onto the outer skin
    if (sk > 0) {
      const wr = Math.max(0, Math.sin(2 * Math.PI * C_.wrinkles * s / Zc));
      out[0] += Math.sign(x) * sk * C_.wrinkleOut * C * wr * (1 - s / Zc) * w;
    }
    return out;
  }
  // cosine dent (a pole, a corner), its slope capped so nothing stretches into flaps
  const Re = Math.max(R, C * Math.PI / (2 * C_.maxSlope));
  const w = cosWeight(Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz), Re);
  if (w <= 0) return out;
  let k = C * w;
  if (ctx.noise) {
    const nw = C_.noiseWavelength;
    k *= 1 - C_.noiseAmp * Math.min(1, Math.max(0, 0.5 + 1.6 * valueNoise3(x / nw, y / nw, z / nw, crash.seed)));
  }
  out[0] = dir[0] * k; out[1] = dir[1] * k; out[2] = dir[2] * k;
  return out;
}

/**
 * Where does a vertex moving from `rest` by `d` first touch the box? Returns the fraction s in [0, 1] of the move it may make
 * (1 = never enters). The vertex stops on the box face it reached; it is never thrown sideways.
 */
export function clipToBox(rx, ry, rz, dx, dy, dz, box) {
  const { min, max } = box;
  let t0 = 0, t1 = 1;
  const r = [rx, ry, rz], d = [dx, dy, dz];
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-12) { if (r[a] <= min[a] || r[a] >= max[a]) return 1; continue; }
    let ta = (min[a] - r[a]) / d[a], tb = (max[a] - r[a]) / d[a];
    if (ta > tb) { const t = ta; ta = tb; tb = t; }
    if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
    if (t0 >= t1) return 1;
  }
  return t0 < 1 && t0 >= 0 ? Math.max(0, t0 - 1e-3) : 1;
}
/** Distance from a point to a box: <= 0 inside (negative = depth), > 0 outside. */
export function distToBox(p, box) {
  const { min, max } = box;
  let out2 = 0, inside = Infinity;
  for (let a = 0; a < 3; a++) {
    const d = Math.max(min[a] - p[a], 0, p[a] - max[a]);
    out2 += d * d;
    inside = Math.min(inside, Math.min(p[a] - min[a], max[a] - p[a]));
  }
  return out2 > 0 ? Math.sqrt(out2) : -inside;
}

/**
 * Creased vertex normals for a NON-indexed triangle soup, recomputed in place: a vertex takes the area-weighted normals of
 * the faces that meet at its position and lie within `creaseDeg` of its own face (the rule of three's toCreasedNormals, which
 * builds the rest normals; this keeps them current as a panel dents, for that panel only).
 */
export class CreasedNormals {
  constructor(positions, creaseDeg = C_.creaseDegrees) {
    this.nV = positions.length / 3; this.nT = this.nV / 3;
    this.cos = Math.cos(creaseDeg * Math.PI / 180);
    const map = new Map(); const groupOf = new Int32Array(this.nV); let ng = 0;
    for (let v = 0; v < this.nV; v++) {
      const key = Math.round(positions[v * 3] * 1e4) + ',' + Math.round(positions[v * 3 + 1] * 1e4) + ',' + Math.round(positions[v * 3 + 2] * 1e4);
      let g = map.get(key); if (g === undefined) { g = ng++; map.set(key, g); }
      groupOf[v] = g;
    }
    const counts = new Int32Array(ng + 1);
    for (let v = 0; v < this.nV; v++) counts[groupOf[v] + 1]++;
    for (let g = 0; g < ng; g++) counts[g + 1] += counts[g];
    this.start = counts; this.faces = new Int32Array(this.nV); this.groupOf = groupOf;
    const fill = counts.slice(0, ng);
    for (let v = 0; v < this.nV; v++) this.faces[fill[groupOf[v]]++] = (v / 3) | 0;
    this.fn = new Float32Array(this.nT * 3); this.un = new Float32Array(this.nT * 3);
  }
  /** The sliced patch update (B1 round 1): beginPatch(); patchFaces(p, faceList, a, b) for slices of the flagged faces; then patchGroups(out, a, b) for slices of 0..patchGroupCount(). */
  beginPatch() {
    if (!this._gstamp) { this._gstamp = new Int32Array(this.start.length); this._stamp = 0; this._gl = []; }
    this._stamp++; this._gl.length = 0;
  }
  patchFaces(p, list, a, b) {
    const { fn, un, groupOf } = this, stamp = this._stamp, gl = this._gl;
    for (let q = a; q < b; q++) {
      const t = list[q], i = t * 9;
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-12) { un[t * 3] = nx / l; un[t * 3 + 1] = ny / l; un[t * 3 + 2] = nz / l; } else { un[t * 3] = un[t * 3 + 1] = un[t * 3 + 2] = 0; }
      for (let k = 0; k < 3; k++) { const g = groupOf[t * 3 + k]; if (this._gstamp[g] !== stamp) { this._gstamp[g] = stamp; gl.push(g); } }
    }
  }
  patchGroupCount() { return this._gl.length; }
  patchGroups(out, a, b) {
    const { fn, un, cos, start, faces, groupOf } = this, gl = this._gl;
    for (let q = a; q < b; q++) {
      const g = gl[q];
      for (let w = start[g]; w < start[g + 1]; w++) {
        const t = faces[w]; let v = t * 3; while (groupOf[v] !== g) v++;
        let sx = 0, sy = 0, sz = 0;
        const ux = un[t * 3], uy = un[t * 3 + 1], uz = un[t * 3 + 2];
        for (let k = start[g]; k < start[g + 1]; k++) {
          const f = faces[k];
          if (ux * un[f * 3] + uy * un[f * 3 + 1] + uz * un[f * 3 + 2] >= cos) { sx += fn[f * 3]; sy += fn[f * 3 + 1]; sz += fn[f * 3 + 2]; }
        }
        const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (l > 1e-12) { out[v * 3] = sx / l; out[v * 3 + 1] = sy / l; out[v * 3 + 2] = sz / l; }
      }
    }
  }
  /** The patch update (DESIGN_V2 4.1): only the faces flagged in `fd` (1 per face) are re-measured, and only the vertices that share a position with one of them get a new normal. */
  updatePatch(p, out, fd) {
    const { nT, fn, un, cos, start, faces, groupOf } = this;
    if (!this._gstamp) { this._gstamp = new Int32Array(start.length); this._stamp = 0; this._gl = []; }
    const stamp = ++this._stamp, gl = this._gl; gl.length = 0;
    for (let t = 0; t < nT; t++) {
      if (!fd[t]) continue;
      const i = t * 9;
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-12) { un[t * 3] = nx / l; un[t * 3 + 1] = ny / l; un[t * 3 + 2] = nz / l; } else { un[t * 3] = un[t * 3 + 1] = un[t * 3 + 2] = 0; }
      for (let k = 0; k < 3; k++) { const g = groupOf[t * 3 + k]; if (this._gstamp[g] !== stamp) { this._gstamp[g] = stamp; gl.push(g); } }
    }
    for (const g of gl) {
      for (let a = start[g]; a < start[g + 1]; a++) {
        const t = faces[a]; let v = t * 3; while (groupOf[v] !== g) v++;
        let sx = 0, sy = 0, sz = 0;
        const ux = un[t * 3], uy = un[t * 3 + 1], uz = un[t * 3 + 2];
        for (let k = start[g]; k < start[g + 1]; k++) {
          const f = faces[k];
          if (ux * un[f * 3] + uy * un[f * 3 + 1] + uz * un[f * 3 + 2] >= cos) { sx += fn[f * 3]; sy += fn[f * 3 + 1]; sz += fn[f * 3 + 2]; }
        }
        const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
        if (l > 1e-12) { out[v * 3] = sx / l; out[v * 3 + 1] = sy / l; out[v * 3 + 2] = sz / l; }
      }
    }
  }
  update(p, out) {
    const { nT, fn, un, cos, start, faces, groupOf } = this;
    for (let t = 0; t < nT; t++) {
      const i = t * 9;
      const ax = p[i + 3] - p[i], ay = p[i + 4] - p[i + 1], az = p[i + 5] - p[i + 2];
      const bx = p[i + 6] - p[i], by = p[i + 7] - p[i + 1], bz = p[i + 8] - p[i + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l > 1e-12) { un[t * 3] = nx / l; un[t * 3 + 1] = ny / l; un[t * 3 + 2] = nz / l; } else { un[t * 3] = un[t * 3 + 1] = un[t * 3 + 2] = 0; }
    }
    for (let v = 0; v < this.nV; v++) {
      const t = (v / 3) | 0, g = groupOf[v];
      let sx = 0, sy = 0, sz = 0;
      const ux = un[t * 3], uy = un[t * 3 + 1], uz = un[t * 3 + 2];
      for (let k = start[g]; k < start[g + 1]; k++) {
        const f = faces[k];
        if (ux * un[f * 3] + uy * un[f * 3 + 1] + uz * un[f * 3 + 2] >= cos) { sx += fn[f * 3]; sy += fn[f * 3 + 1]; sz += fn[f * 3 + 2]; }
      }
      const l = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (l > 1e-12) { out[v * 3] = sx / l; out[v * 3 + 1] = sy / l; out[v * 3 + 2] = sz / l; }
    }
  }
}
