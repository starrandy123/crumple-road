// L3/L4: THE SOFT-BODY FRAME ON THE PLAYER'S CAR (PATH J). The bench's lattice (game/pages/bench/lattice.js, research/LATTICE.md) on the real hero:
// a node-beam frame in a small CAR-LOCAL Jolt world (Jolt's own soft body, XPBD edges, MIT), hit by THE OTHER BODY'S OWN JOLT SHAPE (body.GetShape(), a kinematic
// body in the damage world, its pose brought into car-local space). Model: Rigs of Rods / BeamNG nodes and beams (a beam's DEFORM limit moves its rest length, perfect plasticity;
// a BREAK limit), flexbody binding by part group (BeamNG's model; read as docs, no GPL code). L4: every outer node belongs to ONE part group and a visible mesh binds only to its
// own group's nodes with smooth Wendland C2 weights (Shepard-normalised, 8 kept); the skin runs on the GPU (a node displacement texture read in the vertex shader, the pattern of
// three's own skinning_pars_vertex), the CPU copy (m.disp) only on demand. The driving body stays the Jolt vehicle in the main world (drive.js).
import * as THREE from 'three';
import { CRUSH } from '../feel.js';
import { clearTyres } from './geomjob.js';

const STEP = 1 / 60;
const RAM_IN_S = 0.08;      // the impactor reaches its depth in this long (R46 g plants a slow solve)
const HOLD_S = 0.07;        // it holds this long at depth, then backs out over OUT_S
const OUT_S = 0.05;
const SETTLE_STEPS = 24;
const PLASTIC_ON = true;    // beams past their deform limit take a new rest length (R46 c plants this off)
const BREAK_ON = true;
const CABIN_CLIP = false;   // (R46 a plants the old per-vertex clip on a CPU copy: see SKIN_SEAM_PLANT)
const DEPTH_GAIN = 1.0;     // the ram travels this times the crush law's depth (R46 d plants a deeper hit)
const FLAT_IMPACTOR = false; // R46 b plants the other body's shape swapped for a flat wall
const KERNEL_R = 1.5;       // the binding radius is this times the local node spacing (R46 a plants a wide one: seams jump)
const VERT_R = 0.13;        // a node's own radius against the impactor: about half the finest spacing (L2)
const MAXW = 8;             // weights kept per vertex
// per zone (0 crumple, 1 body between the axles' doors and sills, 2 cabin): compliance of a 0.3 m beam (scaled with the beam's length: k ~ 1/L), deform strain, break strain
const COMP = [1e-5, 1e-6, 1e-7], LIM_CRUMPLE = 0.025, LIM_BODY = 0.05, LIM_CABIN = 0.12, BRK = 0.6;
const LIM = [LIM_CRUMPLE, LIM_BODY, LIM_CABIN];
const BUCKLE = 0.2, RAM_SPEED = 6.7;
const MAX_OUTER = 540, FINE = 0.15, COARSE = 0.3, INNER = 0.6;
const WEND = (q) => Math.pow(1 - q, 4) * (4 * q + 1);   // Wendland C2

/** The GPU skin, one source for the vertex shaders and for R46 h's readback: displacement = sum of 8 weights x node displacement texels. */
export const SKIN_VERT_PARS = `
attribute vec4 skinI0; attribute vec4 skinI1; attribute vec4 skinW0; attribute vec4 skinW1;
uniform sampler2D uNodeTex; uniform float uSkinOn;
vec3 skinNode(float i) { return texelFetch(uNodeTex, ivec2(int(i + 0.5), 0), 0).xyz; }
vec3 skinDisp() {
  vec3 d = skinW0.x * skinNode(skinI0.x) + skinW0.y * skinNode(skinI0.y) + skinW0.z * skinNode(skinI0.z) + skinW0.w * skinNode(skinI0.w)
         + skinW1.x * skinNode(skinI1.x) + skinW1.y * skinNode(skinI1.y) + skinW1.z * skinNode(skinI1.z) + skinW1.w * skinNode(skinI1.w);
  return d * uSkinOn;
}
`;
const BARE = `1.0 - clamp((vSkinD - ${CRUSH.barePastDepth.toFixed(3)}) / ${(CRUSH.bareFullDepth - CRUSH.barePastDepth).toFixed(3)}, 0.0, 1.0) * ${(1 - CRUSH.bareTint).toFixed(3)}`;
function patchMaterial(mat, tex, uOn, paint, depth) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNodeTex = { value: tex }; sh.uniforms.uSkinOn = uOn;
    sh.vertexShader = SKIN_VERT_PARS + '\nvarying float vSkinD;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vec3 skD = skinDisp(); transformed += skD; vSkinD = length(skD);');
    if (!depth) {
      let fs = 'varying float vSkinD;\n' + sh.fragmentShader;
      if (paint) fs = fs.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= ' + BARE + ';');
      // where the displacement is over 2 cm the fragment normal blends to the face normal from screen derivatives (three's own flat shading), so the folds catch the light
      fs = fs.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec3 fnrm = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))); #ifdef DOUBLE_SIDED\n fnrm *= faceDirection;\n #endif\n normal = normalize(mix(normal, fnrm, smoothstep(0.02, 0.05, vSkinD))); }');
      sh.fragmentShader = fs;
    }
  };
  mat.customProgramCacheKey = () => 'crumpleSkin' + (paint ? 'P' : '') + (depth ? 'D' : '');
}

export class SoftFrame {
  constructor(J, car) {
    this.J = J; this.car = car; this.active = false; this.imp = null; this.settle = 0; this.stepMs = []; this.t = 0; this.nodeV = 1; this.cpuV = 0;
    this._build();
  }

  // ---------------------------------------------------------------- the frame, generated from the hero's own shell, one node group per part
  _build() {
    const J = this.J, car = this.car, sh = car.shell, cabin = car.cabin;
    const hood = car.parts.get('hood'), beltY = hood ? hood.bounds.max.y + 0.02 : sh.max.y - 0.5;
    const cz0 = cabin.min[2], cz1 = cabin.max[2];
    // 1. outer nodes: the shell's vertices clustered by part, cell and facing (a face of a part is a node); the front and rear faces finer
    const meshes = []; car.panels.forEach((p, gid) => { for (const m of p.meshes) meshes.push({ p, m, gid }); });
    let kf = 1, outer = null;
    const lowEnd = (y, z) => y < beltY && y > sh.min.y + 0.25 && (z < sh.min.z + 0.3 || z > sh.max.z - 0.3);   // the outer front and rear faces, bumper height to the hood and trunk edges
    for (let attempt = 0; attempt < 16; attempt++) {
      const cl = new Map();
      for (const { m, gid } of meshes) {
        if (m.cavity || !m.isPaint) continue;
        const r = m.restC, nrm = m.mesh.geometry.getAttribute('normal').array;
        for (let i = 0; i < r.length; i += 3) {
          const x = r[i], y = r[i + 1], z = r[i + 2], nx = nrm[i], ny = nrm[i + 1], nz = nrm[i + 2];
          const ax = Math.abs(nx) > Math.abs(ny) && Math.abs(nx) > Math.abs(nz) ? 0 : Math.abs(ny) > Math.abs(nz) ? 1 : 2;
          const s = ax === 2 && lowEnd(y, z) ? FINE : COARSE * kf;
          const sg = (ax === 0 ? nx : ax === 1 ? ny : nz) >= 0 ? 1 : 0;   // (merging both sides of a sheet cancels the node's normal: measured, the inner layer went wrong and every hit read the same 0.2 m)
          const key = gid + '|' + s + '|' + Math.floor(x / s) + ',' + Math.floor(y / s) + ',' + Math.floor(z / s) + '|' + ax + sg;
          let c = cl.get(key); if (!c) { c = { gid, s, n: 0, sx: 0, sy: 0, sz: 0, nx: 0, ny: 0, nz: 0, pts: [] }; cl.set(key, c); }
          c.n++; c.sx += x; c.sy += y; c.sz += z; c.nx += nx; c.ny += ny; c.nz += nz; if (c.pts.length < 24) c.pts.push(x, y, z);
        }
      }
      const all = [...cl.values()], best = new Map(); for (const c of all) if (!best.has(c.gid) || c.n > best.get(c.gid).n) best.set(c.gid, c);
      outer = all.filter((c) => c.n >= 3 || best.get(c.gid) === c);   // a part always keeps at least its biggest cluster
      if (outer.length <= MAX_OUTER) break;
      kf *= 1.1;
    }
    const nO = outer.length, P = [], sp = [], gidN = [], nrmN = [];
    for (const c of outer) {   // a node sits on the cluster's own vertex nearest its centroid
      const cx = c.sx / c.n, cy = c.sy / c.n, cz = c.sz / c.n; let b = 0, bd = Infinity;
      for (let q = 0; q < c.pts.length; q += 3) { const d = (c.pts[q] - cx) ** 2 + (c.pts[q + 1] - cy) ** 2 + (c.pts[q + 2] - cz) ** 2; if (d < bd) { bd = d; b = q; } }
      const l = Math.hypot(c.nx, c.ny, c.nz) || 1;
      P.push([c.pts[b], c.pts[b + 1], c.pts[b + 2]]); sp.push(c.s); gidN.push(c.gid); nrmN.push([c.nx / l, c.ny / l, c.nz / l]);
    }
    { // the inner layer, 10 cm in, at about 0.3 m: one twin per coarse cell and facing
      const seen = new Set();
      for (let i = 0; i < nO; i++) {
        const k = gidN[i] + '|' + Math.floor(P[i][0] / INNER) + ',' + Math.floor(P[i][1] / INNER) + ',' + Math.floor(P[i][2] / INNER) + '|' + nrmN[i].map((v) => Math.round(v)).join();   // (INNER 0.45: about one inner node per 0.3 m of the outer layer's own spacing)
        if (seen.has(k)) continue; seen.add(k);
        const n = nrmN[i]; P.push([P[i][0] - 0.1 * n[0], P[i][1] - 0.1 * n[1], P[i][2] - 0.1 * n[2]]); sp.push(0.3); gidN.push(gidN[i]); nrmN.push(n);
      }
    }
    const nN = P.length, zone = new Uint8Array(nN);
    const zoneOf = (x, y, z) => (z < cz0 || z > cz1 ? 0 : y >= beltY ? 2 : 1);
    for (let i = 0; i < nN; i++) zone[i] = zoneOf(P[i][0], P[i][1], P[i][2]);
    // 2. beams: each node to its nearest neighbours (across a face, between the layers, and between a part and the body: those are the mount beams, whose strain springs a hood and pops a door)
    const seenE = new Set(), E = [];
    for (let i = 0; i < nN; i++) {
      const cand = [];
      for (let j = 0; j < nN; j++) if (j !== i) { const d = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], P[i][2] - P[j][2]); if (d < 1.5 * Math.max(sp[i], sp[j]) && d > 1e-6) cand.push([d, j]); }
      cand.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      for (const [, j] of cand.slice(0, 9)) { const k = Math.min(i, j) * 4096 + Math.max(i, j); if (!seenE.has(k)) { seenE.add(k); E.push([i, j]); } }
    }
    // 3. the damage world
    const jset = new J.JoltSettings(), pf = new J.ObjectLayerPairFilterTable(3);
    pf.EnableCollision(2, 1);   // layers: 1 the frame, 2 the impactor
    const bpi = new J.BroadPhaseLayerInterfaceTable(3, 1); for (let i = 0; i < 3; i++) bpi.MapObjectToBroadPhaseLayer(i, new J.BroadPhaseLayer(0));
    jset.mMaxBodies = 16; jset.mMaxBodyPairs = 256; jset.mMaxContactConstraints = 256; jset.mMaxWorkerThreads = 0;   // a damage world holds one soft body and one box
    jset.mObjectLayerPairFilter = pf; jset.mBroadPhaseLayerInterface = bpi; jset.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpi, 1, pf, 3);
    const jolt = new J.JoltInterface(jset), sys = jolt.GetPhysicsSystem(), bi = sys.GetBodyInterface();
    sys.SetGravity(new J.Vec3(0, 0, 0));
    const ss = new J.SoftBodySharedSettings();
    const pinned = (i) => i >= nO && P[i][2] >= cz0 && P[i][2] <= cz1;   // (R46 e plants this off)   // the cabin's inner layer is the car's rigid core
    for (let i = 0; i < nN; i++) { const v = new J.SoftBodySharedSettingsVertex(); v.mPosition = new J.Float3(P[i][0], P[i][1], P[i][2]); v.mInvMass = pinned(i) ? 0 : 1 / 3; ss.mVertices.push_back(v); }
    const lenOf = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1], P[a][2] - P[b][2]);
    const zoneB = (a, b) => zoneOf((P[a][0] + P[b][0]) / 2, (P[a][1] + P[b][1]) / 2, (P[a][2] + P[b][2]) / 2);
    for (const [a, b] of E) ss.mEdgeConstraints.push_back(new J.SoftBodySharedSettingsEdge(a, b, COMP[zoneB(a, b)] * lenOf(a, b) / 0.3));
    ss.CalculateEdgeLengths(); ss.Optimize();
    const ed = ss.mEdgeConstraints, nE = ed.size();
    const eA = new Uint16Array(nE), eB = new Uint16Array(nE), rest0 = new Float32Array(nE), rest = new Float32Array(nE), lim = new Float32Array(nE), broken = new Uint8Array(nE), panel = new Uint8Array(nE);
    for (let k = 0; k < nE; k++) {
      const e = ed.at(k), a = e.get_mVertex(0), b = e.get_mVertex(1); eA[k] = a; eB[k] = b; rest0[k] = rest[k] = e.mRestLength;
      lim[k] = LIM[zoneB(a, b)]; panel[k] = a < nO && b < nO ? 1 : 0;
    }
    const cs = new J.SoftBodyCreationSettings(ss, new J.RVec3(0, 0, 0), J.Quat.prototype.sIdentity(), 1);
    cs.mNumIterations = 10; cs.mAllowSleeping = false; cs.mUpdatePosition = false; cs.mLinearDamping = 30; cs.mVertexRadius = VERT_R; cs.mFriction = 0.2; cs.mRestitution = 0;
    const body = bi.CreateSoftBody(cs); bi.AddBody(body.GetID(), J.EActivation_Activate);
    const mp = J.castObject(body.GetMotionProperties(), J.SoftBodyMotionProperties), edges = mp.GetSettings().mEdgeConstraints;
    const vref = []; for (let i = 0; i < nN; i++) vref.push(mp.GetVertex(i));
    const off = [0, 0, 0]; { const p = vref[0].mPosition; off[0] = P[0][0] - p.GetX(); off[1] = P[0][1] - p.GetY(); off[2] = P[0][2] - p.GetZ(); }
    const np = new Float32Array(nN * 3), np0 = new Float32Array(nN * 3);
    for (let i = 0; i < nN; i++) { np[i * 3] = np0[i * 3] = P[i][0]; np[i * 3 + 1] = np0[i * 3 + 1] = P[i][1]; np[i * 3 + 2] = np0[i * 3 + 2] = P[i][2]; }
    Object.assign(this, { jolt, sys, bi, nO, nN, nE, P, zone, eA, eB, rest0, rest, lim, broken, panel, edges, vref, off, np, np0, beltY, cz0, cz1, gidN, nrmN });
    this.bodyPinned = pinned; this.prev = np.slice(); this.moved = new Uint8Array(nN);
    // 4. the flexbody binding: a mesh follows ONLY its own part's outer nodes, with smooth Wendland weights
    const byG = new Map(); for (let i = 0; i < nO; i++) { if (!byG.has(gidN[i])) byG.set(gidN[i], []); byG.get(gidN[i]).push(i); }
    const allOuter = Array.from({ length: nO }, (_, i) => i);
    this.meshes = []; let total = 0, nVertAll = 0;
    const dd = new Float64Array(nO), cand = new Int32Array(nO), ow = new Float64Array(MAXW), oi = new Int32Array(MAXW);
    this.texData = new Float32Array(nO * 4);
    this.tex = new THREE.DataTexture(this.texData, nO, 1, THREE.RGBAFormat, THREE.FloatType); this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter; this.tex.generateMipmaps = false; this.tex.needsUpdate = true;
    for (const { p, m, gid } of meshes) {
      const r = m.restC, g = m.g, nV = g.n, geo = m.mesh.geometry, nrm = geo.getAttribute('normal').array, nVert = r.length / 3;
      const pool = byG.get(gid) && byG.get(gid).length >= 3 ? byG.get(gid) : allOuter, nP = pool.length;
      const bi16 = new Uint16Array(nV * MAXW), bw16 = new Uint16Array(nV * MAXW);
      const aI0 = new Uint16Array(nVert * 4), aI1 = new Uint16Array(nVert * 4), aW0 = new Uint16Array(nVert * 4), aW1 = new Uint16Array(nVert * 4);
      for (let v = 0; v < nV; v++) {
        const rv = g.rep[v], x = r[rv * 3], y = r[rv * 3 + 1], z = r[rv * 3 + 2], vnx = nrm[rv * 3], vny = nrm[rv * 3 + 1], vnz = nrm[rv * 3 + 2];
        let d1 = 1e9, d2 = 1e9, d3 = 1e9, nearest = pool[0], sNear = COARSE;
        for (let q = 0; q < nP; q++) {
          const n = pool[q], d = Math.hypot(x - P[n][0], y - P[n][1], z - P[n][2]); dd[q] = d;
          if (d < d3) { if (d < d2) { d3 = d2; if (d < d1) { d2 = d1; d1 = d; nearest = n; sNear = sp[n]; } else d2 = d; } else d3 = d; }
        }
        const R = KERNEL_R * 1.1 * d3;   // 1.5 x the local node spacing, the spacing read as the vertex's own 3rd-nearest node distance (continuous: a table of spacings jumped between fine and coarse nodes)
        let cn = 0;
        for (let q = 0; q < nP; q++) if (dd[q] < R) cand[cn++] = q;   // (the part group keeps a hood off the floor; the brief's dot < 0.2 filter was MEASURED to tear bevels: two vertices 2 mm apart with normals 90 deg apart took different node sets, edge stretch 40-85x)
        let kept = 0;
        if (cn === 0) { oi[0] = nearest; ow[0] = 1; kept = 1; }
        else {
          for (let c = 0; c < cn; c++) {   // keep the MAXW largest
            const q = cand[c], w = WEND(dd[q] / R); let k = kept;
            if (kept < MAXW) kept++; else if (w <= ow[MAXW - 1]) continue; else k = MAXW - 1;
            while (k > 0 && ow[k - 1] < w) { ow[k] = ow[k - 1]; oi[k] = oi[k - 1]; k--; }
            ow[k] = w; oi[k] = pool[q];
          }
          let sum = 0; for (let k = 0; k < kept; k++) sum += ow[k];
          if (sum <= 1e-12) { oi[0] = nearest; ow[0] = 1; kept = 1; sum = 1; }
          for (let k = 0; k < kept; k++) ow[k] /= sum;
        }
        let acc = 0, big = 0;   // quantise to 16 bits, the largest takes the rounding so the sum is exact
        for (let k = 0; k < MAXW; k++) { const q16 = k < kept ? Math.round(ow[k] * 65535) : 0; bw16[v * MAXW + k] = q16; bi16[v * MAXW + k] = k < kept ? oi[k] : 0; acc += q16; if (q16 > bw16[v * MAXW + big]) big = k; }
        bw16[v * MAXW + big] += 65535 - acc;
        for (let q = g.start[v], e = g.start[v + 1]; q < e; q++) {
          const vi = g.mem[q] * 4;
          for (let k = 0; k < 4; k++) { aI0[vi + k] = bi16[v * MAXW + k]; aW0[vi + k] = bw16[v * MAXW + k]; aI1[vi + k] = bi16[v * MAXW + 4 + k]; aW1[vi + k] = bw16[v * MAXW + 4 + k]; }
        }
      }
      geo.setAttribute('skinI0', new THREE.BufferAttribute(aI0, 4, false)); geo.setAttribute('skinI1', new THREE.BufferAttribute(aI1, 4, false));
      geo.setAttribute('skinW0', new THREE.BufferAttribute(aW0, 4, true)); geo.setAttribute('skinW1', new THREE.BufferAttribute(aW1, 4, true));
      // a material of its own per mesh (a clone: draw calls stay the same), skinned from the car's node texture; the shadow's depth material too
      const uOn = { value: 1 }, paint = !!(m.isPaint && !m.cavity), mesh = m.mesh;
      if (!Array.isArray(mesh.material)) { const mat = mesh.material.clone(); patchMaterial(mat, this.tex, uOn, paint, false); mesh.material = mat; }
      const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); patchMaterial(dm, this.tex, uOn, false, true); mesh.customDepthMaterial = dm;
      const M = { p, m, g, gid, nV, nVert, bi16, bw16, uOn, rest: m.restC, loc: m.restLocal, dReal: m.disp, base: total, baked: false, cpu: false, mi: this.meshes.length, get torn() { return p.state === 'torn'; } };
      Object.defineProperty(m, 'disp', { configurable: true, get: () => { this._syncCPU(); return M.dReal; }, set: (v) => { M.dReal = v; } });
      this.meshes.push(M); total += nV; nVertAll += nVert;
    }
    this.nVerts = total;
    this.gMax = new Float32Array(car.panels.length); this.gAt = car.panels.map(() => [0, 0, 0]);
    this.ndisp = new Float32Array(nO * 3); this.panelRead = new Map();
    this.counts = { nodes: nN, outer: nO, inner: nN - nO, beams: nE, places: total, verts: nVertAll, spacing: [FINE * kf, COARSE * kf], attrBytes: nVertAll * 32 };
  }

  // ---------------------------------------------------------------- the CPU copy of the skin, on demand (the tests' measurements, a part's bake, the replay's snapshots)
  _syncCPU() {
    if (this.cpuV === this.nodeV) return; this.cpuV = this.nodeV;
    const nd = this.ndisp;
    for (const M of this.meshes) {
      if (M.baked) continue;
      if (this.gMax[M.gid] === 0 && !M.hadDisp) continue;   // a part nothing has touched stays at rest
      M.hadDisp = true;
      const { bi16, bw16, g, dReal: d } = M;
      for (let v = 0; v < M.nV; v++) {
        let dx = 0, dy = 0, dz = 0;
        for (let k = v * MAXW, e = k + MAXW; k < e; k++) { const w = bw16[k]; if (w === 0) continue; const n = bi16[k] * 3, wf = w / 65535; dx += wf * nd[n]; dy += wf * nd[n + 1]; dz += wf * nd[n + 2]; }
        for (let q = g.start[v], e = g.start[v + 1]; q < e; q++) { const i = g.mem[q] * 3; d[i] = dx; d[i + 1] = dy; d[i + 2] = dz; }
      }
    }
  }
  /** loc + disp for a mesh (the dented shape in the mesh's own space): the replay's and the snapshot's positions. */
  positionsOf(m) {
    const M = this.meshes.find((x) => x.m === m); if (!M) return null;
    this._syncCPU();
    if (!M.baked && !M.cpu && !M.hadDisp) return M.loc;   // undented: the rest positions themselves (read-only), no copy
    if (M.baked || M.cpu) return new Float32Array(M.m.mesh.geometry.getAttribute('position').array);
    this._syncCPU(); const out = new Float32Array(M.loc.length); for (let i = 0; i < out.length; i++) out[i] = M.loc[i] + M.dReal[i]; return out;
  }
  /** A part leaves the skin (it goes on its hinge or tears): it keeps the dented shape it had, as real positions, and the shader stops moving it. */
  bakePart(p) {
    for (const M of this.meshes) {
      if (M.p !== p || M.baked) continue;
      this._syncCPU(); const g = M.m.mesh.geometry, pos = g.getAttribute('position'), a = pos.array;
      for (let i = 0; i < a.length; i++) a[i] = M.loc[i] + M.dReal[i];
      pos.needsUpdate = true; M.uOn.value = 0; M.baked = true;
      if (!M.m.cavity && g.index) g.computeVertexNormals();
    }
  }
  /** The replay writes its own positions for a mesh: the skin steps aside for it until the next hit or repair. */
  takeCPU(m) { const M = this.meshes.find((x) => x.m === m); if (M && !M.baked) { M.uOn.value = 0; M.cpu = true; } }
  releaseCPU() { for (const M of this.meshes) if (M.cpu && !M.baked) { M.cpu = false; M.uOn.value = 1; const pos = M.m.mesh.geometry.getAttribute('position'); pos.array.set(M.loc); pos.needsUpdate = true; } }

  // ---------------------------------------------------------------- the hit: the other body's own Jolt shape, in car-local space
  hit(cr, other, carPose) {
    const car = this.car, J = this.J;
    if (cr.frameImp) { this.setTarget(cr, cr.target); return; }
    this.releaseCPU();
    const q = carPose.q, iq = [-q[0], -q[1], -q[2], q[3]];
    const rot = (v, qq) => { const [x, y, z, w] = qq, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]); return [v[0] + w * tx + (y * tz - z * ty), v[1] + w * ty + (z * tx - x * tz), v[2] + w * tz + (x * ty - y * tx)]; };
    const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
    let half = null, c = null, ql = [0, 0, 0, 1], shape = null, ctrOff = [0, 0, 0], kind = 'flat';
    if (other && other.body && !FLAT_IMPACTOR) {   // THE OTHER BODY'S OWN SHAPE: a Jolt shape is reference-counted and can serve a body in another PhysicsSystem
      const bp = other.body.GetPosition(), br = other.body.GetRotation();
      shape = other.body.GetShape(); const lb = shape.GetLocalBounds(), e = lb.GetExtent(), cc = lb.GetCenter();
      half = [e.GetX(), e.GetY(), e.GetZ()]; kind = 'shape';
      c = rot([bp.GetX() - carPose.p[0], bp.GetY() - carPose.p[1], bp.GetZ() - carPose.p[2]], iq);
      ql = qmul(iq, [br.GetX(), br.GetY(), br.GetZ(), br.GetW()]); ctrOff = rot([cc.GetX(), cc.GetY(), cc.GetZ()], ql);
    } else {   // R46 b's plant (a flat face across the contact patch), and a hit with no body to read
      const m = cr.sources.reduce((a, s) => [a[0] + s[0] / cr.sources.length, a[1] + s[1] / cr.sources.length, a[2] + s[2] / cr.sources.length], [0, 0, 0]);
      half = FLAT_IMPACTOR ? [8, 2, 0.3] : [0.5, 0.4, 0.3]; c = m.slice();
      const d = cr.dir; const up = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const zz = d, xx = [up[1] * zz[2] - up[2] * zz[1], up[2] * zz[0] - up[0] * zz[2], up[0] * zz[1] - up[1] * zz[0]]; const nx = Math.hypot(...xx); xx[0] /= nx; xx[1] /= nx; xx[2] /= nx;
      const yy = [zz[1] * xx[2] - zz[2] * xx[1], zz[2] * xx[0] - zz[0] * xx[2], zz[0] * xx[1] - zz[1] * xx[0]];
      const tr = xx[0] + yy[1] + zz[2]; let qq;
      if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; qq = [(yy[2] - zz[1]) / s, (zz[0] - xx[2]) / s, (xx[1] - yy[0]) / s, s / 4]; }
      else if (xx[0] > yy[1] && xx[0] > zz[2]) { const s = Math.sqrt(1 + xx[0] - yy[1] - zz[2]) * 2; qq = [s / 4, (yy[0] + xx[1]) / s, (zz[0] + xx[2]) / s, (yy[2] - zz[1]) / s]; }
      else if (yy[1] > zz[2]) { const s = Math.sqrt(1 + yy[1] - xx[0] - zz[2]) * 2; qq = [(yy[0] + xx[1]) / s, s / 4, (zz[1] + yy[2]) / s, (zz[0] - xx[2]) / s]; }
      else { const s = Math.sqrt(1 + zz[2] - xx[0] - yy[1]) * 2; qq = [(zz[0] + xx[2]) / s, (zz[1] + yy[2]) / s, s / 4, (xx[1] - yy[0]) / s]; }
      ql = qq; shape = new J.BoxShape(new J.Vec3(half[0], half[1], half[2]), 0.01, null);
    }
    // far extent of the shape along dirInto (the face that touches the car): move it so it ends where the car's contact face begins, less a node's radius
    const d = cr.dir, dl = Math.hypot(...d) || 1, dd = [d[0] / dl, d[1] / dl, d[2] / dl];
    const ld = rot(dd, [-ql[0], -ql[1], -ql[2], ql[3]]);
    const support = Math.abs(ld[0]) * half[0] + Math.abs(ld[1]) * half[1] + Math.abs(ld[2]) * half[2];
    const far = (c[0] + ctrOff[0]) * dd[0] + (c[1] + ctrOff[1]) * dd[1] + (c[2] + ctrOff[2]) * dd[2] + support, want = cr.faceS - VERT_R, shf = want - far;
    c = [c[0] + dd[0] * shf, c[1] + dd[1] * shf, c[2] + dd[2] * shf];
    const cset = new J.BodyCreationSettings(shape, new J.RVec3(c[0], c[1], c[2]), new J.Quat(ql[0], ql[1], ql[2], ql[3]), J.EMotionType_Kinematic, 2);
    const body = this.bi.CreateBody(cset); this.bi.AddBody(body.GetID(), J.EActivation_Activate);
    this.imp = { body, c0: c, q: ql, dir: dd, depth: 0, d0: 0, d1: 0, t0: this.t, held: 0 };
    this.dbg = { c, half, ql, dd, faceS: cr.faceS, support, shf, kind: other && other.kind, impactor: kind }; cr.frameImp = true; this.cr = cr; this.active = true; this.settle = 0; this.snapshotBefore(cr);
    this.setTarget(cr, cr.target);
  }
  setTarget(cr, target) {
    const im = this.imp; if (!im) return;
    const d1 = target * DEPTH_GAIN; if (d1 <= im.d1 + 1e-6) return;
    im.d0 = im.depth; im.d1 = d1; im.t0 = this.t; im.held = 0; im.out = false; this.active = true;
  }
  snapshotBefore(cr) {
    for (const M of this.meshes) if (M.p.state !== 'torn' && !cr.before.has(M.m)) cr.before.set(M.m, this.positionsOf(M.m));
  }

  // ---------------------------------------------------------------- stepping
  readNodes() {
    const np = this.np, vref = this.vref, off = this.off, prev = this.prev, moved = this.moved;
    for (let i = 0; i < this.nN; i++) {
      const p = vref[i].mPosition, x = p.GetX() + off[0], y = p.GetY() + off[1], z = p.GetZ() + off[2], j = i * 3;
      moved[i] = Math.abs(x - prev[j]) + Math.abs(y - prev[j + 1]) + Math.abs(z - prev[j + 2]) > 3e-5 ? 1 : 0;
      np[j] = x; np[j + 1] = y; np[j + 2] = z;
    }
  }
  setNode(i, x, y, z) { this.vref[i].mPosition.Set(x - this.off[0], y - this.off[1], z - this.off[2]); }
  beams() {
    const { nE, eA, eB, np, rest, rest0, lim, broken, panel, vref, nO, moved, nrmN } = this, writes = [], edges = this.edges;
    for (let k = 0; k < nE; k++) {
      if (broken[k]) continue;
      const na = eA[k], nb = eB[k]; if (!moved[na] && !moved[nb]) continue;   // only beams with a node that is moving (the impactor moves nodes: the near ones)
      const a = na * 3, b = nb * 3, dx = np[a] - np[b], dy = np[a + 1] - np[b + 1], dz = np[a + 2] - np[b + 2], len = Math.sqrt(dx * dx + dy * dy + dz * dz), s = (len - rest[k]) / rest[k];
      if (BREAK_ON && s > BRK) { broken[k] = 1; edges.at(k).mCompliance = 1e9; continue; }
      if (PLASTIC_ON && (s > lim[k] || s < -lim[k])) {   // perfect plasticity: the rest length follows, so a beam never pulls back by more than its yield strain
        const y = lim[k], r = s > 0 ? len / (1 + y) : Math.max(len / (1 - y), 0.15 * rest0[k]);
        if (s < 0 && BUCKLE > 0 && panel[k]) writes.push([k, rest[k] - r]);
        rest[k] = r; edges.at(k).mRestLength = r;
      }
    }
    for (const [k, squeeze] of writes) {   // a squeezed panel beam buckles a little out of its panel, along a seeded side per place
      const a = eA[k], b = eB[k], mx = (np[a * 3] + np[b * 3]) * 0.5, mz = (np[a * 3 + 2] + np[b * 3 + 2]) * 0.5;
      const side = Math.sin(Math.floor(mx * 3.1) * 12.9898 + Math.floor(mz * 3.1) * 78.233) > 0 ? 1 : -1;
      for (const n of [a, b]) {
        if (n >= nO || vref[n].mInvMass === 0) continue;
        const nn = nrmN[n]; this.setNode(n, np[n * 3] + side * BUCKLE * squeeze * nn[0], np[n * 3 + 1] + side * BUCKLE * squeeze * nn[1], np[n * 3 + 2] + side * BUCKLE * squeeze * nn[2]);
      }
    }
  }
  depthAt(t, im) {
    const dur = Math.max(RAM_IN_S, (im.d1 - im.d0) / RAM_SPEED);   // the ram never travels farther in a step than a node's radius (0.13 m): a faster ram tunnels through the nodes (measured: 60 and 90 km/h dents 30% shallow)
    if (t < dur) return im.d0 + (im.d1 - im.d0) * (t / dur);
    return im.d1;
  }
  /** One game step (called from Car.update). Returns true while it wrote the node texture this step. */
  update() {
    if (!this.active) return false;
    const t0 = performance.now(), im = this.imp, J = this.J;
    if (im) {
      const tt = this.t - im.t0; let depth = this.depthAt(tt, im);
      const growing = this.cr && (this.cr.stepsLeft > 0 || this.car.time - this.cr.lastT < 0.15);   // a contact still adding to its target keeps the impactor in
      if (tt >= Math.max(RAM_IN_S, (im.d1 - im.d0) / RAM_SPEED) && !growing) { im.held += STEP; if (im.held > HOLD_S) { const u = Math.min(1, (im.held - HOLD_S) / OUT_S); depth = im.d1 * (1 - u * u * (3 - 2 * u)); if (u >= 1) im.out = true; } }
      im.depth = depth;
      this.bi.MoveKinematic(im.body.GetID(), new J.RVec3(im.c0[0] + im.dir[0] * depth, im.c0[1] + im.dir[1] * depth, im.c0[2] + im.dir[2] * depth), new J.Quat(im.q[0], im.q[1], im.q[2], im.q[3]), STEP);
      if (im.out) { this.bi.RemoveBody(im.body.GetID()); this.bi.DestroyBody(im.body.GetID()); this.imp = null; this.settle = 0; }
    } else this.settle++;
    this.jolt.Step(STEP, 1); this.readNodes(); this.beams(); this.readNodes(); this.prev.set(this.np);
    this.t += STEP; const tp = performance.now() - t0;
    this._upload(); this.skinMs = Math.max(this.skinMs || 0, performance.now() - t0 - tp); this.physMs = Math.max(this.physMs || 0, tp);
    if (!this.imp && this.settle >= SETTLE_STEPS) { this.active = false; this.finished = true; }
    this.stepMs.push(performance.now() - t0);
    return true;
  }
  /** The node displacements -> the texture the vertex shader reads (the only per-step upload), the wheels' clearance, the per-part maxima the part states read. */
  _upload() {
    const { nO, np, np0, ndisp, texData, car } = this;
    for (let i = 0; i < nO * 3; i++) ndisp[i] = np[i] - np0[i];
    const wheels = car.wheels.some((w) => w.pushed && !w.off) ? car.wheels.map((w) => ({ pushed: w.pushed || 0, off: !!w.off, x: w.pivot.position.x, y: w.pivot.position.y, z: w.pivot.position.z })) : null;
    if (wheels) { const spec = { radius: car.model.spec.radius, width: car.model.spec.width }, tmp = [0, 0, 0]; for (let i = 0; i < nO; i++) { tmp[0] = ndisp[i * 3]; tmp[1] = ndisp[i * 3 + 1]; tmp[2] = ndisp[i * 3 + 2]; clearTyres(wheels, spec, np0, tmp, i * 3, true); ndisp[i * 3] = tmp[0]; ndisp[i * 3 + 1] = tmp[1]; ndisp[i * 3 + 2] = tmp[2]; } }
    this.gMax.fill(0);
    for (let i = 0; i < nO; i++) {
      const x = ndisp[i * 3], y = ndisp[i * 3 + 1], z = ndisp[i * 3 + 2]; texData[i * 4] = x; texData[i * 4 + 1] = y; texData[i * 4 + 2] = z;
      const mag = Math.sqrt(x * x + y * y + z * z), g = this.gidN[i]; if (mag > this.gMax[g]) { this.gMax[g] = mag; const a = this.gAt[g]; a[0] = np0[i * 3]; a[1] = np0[i * 3 + 1]; a[2] = np0[i * 3 + 2]; }
    }
    this.tex.needsUpdate = true; this.nodeV++;
    for (const M of this.meshes) if (!M.baked && this.gMax[M.gid] > M.m.maxDisp) { M.m.maxDisp = this.gMax[M.gid]; const a = this.gAt[M.gid]; M.m.maxAt[0] = a[0]; M.m.maxAt[1] = a[1]; M.m.maxAt[2] = a[2]; }
  }
  /** How far the crushed structure ahead of a front wheel has moved back past the tyre's front, read from the nodes around the wheel's hub in damage space (the road's plane only: it never goes down). */
  hubPush(w, wheelFront) {
    let dz = 0;
    for (let i = 0; i < this.nO; i++) {
      const j = i * 3, z0 = this.np0[j + 2]; if (z0 >= w.hub.z || Math.abs(this.np0[j] - w.hub.x) > 0.45 || this.np0[j + 1] > w.hub.y + 0.5) continue;
      dz = Math.max(dz, z0 + this.ndisp[j + 2] - (wheelFront - 0.04));
    }
    return Math.max(0, dz);
  }
  /** per panel, the deepest paint-mesh displacement now (the state reads' depth) */
  reads() {
    const out = [];
    for (const p of this.car.panels) {
      let mx = 0; for (const m of p.meshes) if (m.isPaint && !m.cavity && m.maxDisp > mx) mx = m.maxDisp;
      if (mx > (this.panelRead.get(p.name) || 0) + 0.004) { this.panelRead.set(p.name, mx); out.push({ panel: p.name, early: false, depth: mx }); }
    }
    return out;
  }
  cabinMaxM() { let m = 0; for (let i = 0; i < this.nO; i++) if (this.zone[i] === 2) m = Math.max(m, Math.hypot(this.np[i * 3] - this.np0[i * 3], this.np[i * 3 + 1] - this.np0[i * 3 + 1], this.np[i * 3 + 2] - this.np0[i * 3 + 2])); return m; }
  /** R46 h: the GPU's answer for sampled vertices (the same GLSL chunk, drawn as points into a float target and read back) against the CPU copy. Returns the worst difference in metres. */
  gpuCheck(renderer, perMesh = 600) {
    this._syncCPU();
    const pos = [], I0 = [], I1 = [], W0 = [], W1 = [], want = [];
    for (const M of this.meshes) {
      if (M.baked) continue; const geo = M.m.mesh.geometry, a = geo.attributes; const idx = [];
      for (let v = 0; v < M.nVert; v++) if (Math.hypot(M.dReal[v * 3], M.dReal[v * 3 + 1], M.dReal[v * 3 + 2]) > 0.001) idx.push(v);
      const stepN = Math.max(1, Math.floor(idx.length / perMesh));
      for (let q = 0; q < idx.length; q += stepN) { const v = idx[q];
        for (let k = 0; k < 4; k++) { I0.push(a.skinI0.array[v * 4 + k]); I1.push(a.skinI1.array[v * 4 + k]); W0.push(a.skinW0.array[v * 4 + k] / 65535); W1.push(a.skinW1.array[v * 4 + k] / 65535); }
        pos.push(0, 0, 0); want.push(M.dReal[v * 3], M.dReal[v * 3 + 1], M.dReal[v * 3 + 2]); }
    }
    const n = pos.length / 3; if (!n) return { n: 0, worst: 0 };
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    geo.setAttribute('skinI0', new THREE.BufferAttribute(new Float32Array(I0), 4)); geo.setAttribute('skinI1', new THREE.BufferAttribute(new Float32Array(I1), 4));
    geo.setAttribute('skinW0', new THREE.BufferAttribute(new Float32Array(W0), 4)); geo.setAttribute('skinW1', new THREE.BufferAttribute(new Float32Array(W1), 4));
    const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, uniforms: { uNodeTex: { value: this.tex }, uSkinOn: { value: 1 }, uN: { value: n } },
      vertexShader: SKIN_VERT_PARS + 'uniform float uN; out vec3 vOut; void main() { vOut = skinDisp(); gl_Position = vec4(((float(gl_VertexID) + 0.5) / uN) * 2.0 - 1.0, 0.0, 0.0, 1.0); gl_PointSize = 1.0; }',
      fragmentShader: 'precision highp float; in vec3 vOut; layout(location = 0) out vec4 o; void main() { o = vec4(vOut, 1.0); }', depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; const scene = new THREE.Scene(); scene.add(pts);
    const rt = new THREE.WebGLRenderTarget(n, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
    renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(scene, new THREE.Camera()); renderer.setRenderTarget(null);
    const buf = new Float32Array(n * 4); renderer.readRenderTargetPixels(rt, 0, 0, n, 1, buf);
    let worst = 0; for (let i = 0; i < n; i++) worst = Math.max(worst, Math.hypot(buf[i * 4] - want[i * 3], buf[i * 4 + 1] - want[i * 3 + 1], buf[i * 4 + 2] - want[i * 3 + 2]));
    rt.dispose(); geo.dispose(); mat.dispose(); return { n, worst };
  }
  destroy() { if (this.jolt) { this.J.destroy(this.jolt); this.jolt = null; } if (this.tex) this.tex.dispose(); this.active = false; }
  reset() {
    const edges = this.edges; this.broken.fill(0); this.rest.set(this.rest0);
    for (let k = 0; k < this.nE; k++) { const e = edges.at(k); e.mRestLength = this.rest0[k]; }
    for (let i = 0; i < this.nN; i++) this.setNode(i, this.np0[i * 3], this.np0[i * 3 + 1], this.np0[i * 3 + 2]);
    this.np.set(this.np0); this.prev.set(this.np0); this.ndisp.fill(0); this.texData.fill(0); this.tex.needsUpdate = true; this.nodeV++; this.gMax.fill(0);
    if (this.imp) { this.bi.RemoveBody(this.imp.body.GetID()); this.bi.DestroyBody(this.imp.body.GetID()); this.imp = null; } this.active = false; this.finished = false; this.panelRead.clear();
    for (const M of this.meshes) { M.baked = false; M.cpu = false; M.hadDisp = false; M.uOn.value = 1; M.dReal.fill(0); }
    this.cpuV = this.nodeV;
  }
}
