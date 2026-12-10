// L1 LATTICE BENCH (PATH J): a node-beam frame on a Jolt 1.1.2 soft body (MIT) + a flexbody skin over a sedan-sized test block.
// Model: Rigs of Rods / BeamNG nodes and beams (a beam has a DEFORM limit: past it the rest length moves and the dent stays, and a BREAK limit),
// flexbodies (the detailed mesh follows the coarse frame, bound once at load). Solver: Jolt's own soft-body XPBD; collision with the impactor is Jolt's.
// Deform and break act from outside each step through the edge's mRestLength / mCompliance (proven live in tools/l1_step0.mjs). No code from a GPL project.
import initJolt from 'jolt-physics';

export const STEP = 1 / 120;
const RAM_IN_S = 0.08;      // the impactor reaches its depth in this long (R43 g plants a slow solve)
const HOLD_S = 0.15;        // it holds until here, then backs out over OUT_S
const OUT_S = 0.05;
const PLASTIC_ON = true;    // beams past their deform limit take a new rest length (R43 c plants this off)
const BREAK_ON = true;      // beams past their break strain go off (R43 h plants this off)
const CABIN_CLIP = false;   // the old per-vertex clip (R43 a plants this on)
const COMP_ZONE = 1e-5;   // a crumple-zone beam's compliance (1 / stiffness): it stretches under load, then yields
const YIELD_KEEP = 0.2;   // a yielding beam keeps this fraction of its limit as strain
const BUCKLE = 0.2;         // a squeezed panel beam nudges its ends out of the panel along a seeded side (fraction of the squeeze)
const LIM_ZONE = 0.03, LIM_CABIN = 0.12, LIM_MID = 0.06, BRK = 0.6, BRK_PLATE = 0.07;

// ---- the block: lower body x[-2.3,2.3] y[0.2,1.0] z[-0.9,0.9], cabin x[-1.5,0.9] y[1.0,1.6] z[-0.8,0.8] (x forward)
const LOW = { x0: -2.3, x1: 2.3, y0: 0.2, y1: 1.0, z0: -0.9, z1: 0.9 }, CAB = { x0: -1.5, x1: 0.9, y0: 1.0, y1: 1.6, z0: -0.8, z1: 0.8 };
const CELL = 0.0415;
const CAB_LO = [CAB.x0, CAB.y0, CAB.z0], CAB_HI = [CAB.x1, CAB.y1, CAB.z1];

function buildMesh() {
  const pos = [], tri = [];
  function quad(o, u, v, out, skip) {
    const lu = Math.hypot(...u), lv = Math.hypot(...v), nu = Math.max(1, Math.round(lu / CELL)), nv = Math.max(1, Math.round(lv / CELL));
    const base = pos.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(o[0] + u[0] * i / nu + v[0] * j / nv, o[1] + u[1] * i / nu + v[1] * j / nv, o[2] + u[2] * i / nu + v[2] * j / nv);
    const nrm = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], flip = nrm[0] * out[0] + nrm[1] * out[1] + nrm[2] * out[2] < 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      if (skip) { const cx = o[0] + u[0] * (i + .5) / nu + v[0] * (j + .5) / nv, cz = o[2] + u[2] * (i + .5) / nu + v[2] * (j + .5) / nv; if (skip(cx, cz)) continue; }
      const a = base + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
      if (flip) tri.push(a, c, b, b, c, d); else tri.push(a, b, c, b, d, c);
    }
  }
  const box = (B, skipTop, noBottom) => {
    const { x0, x1, y0, y1, z0, z1 } = B, dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    quad([x1, y0, z0], [0, 0, dz], [0, dy, 0], [1, 0, 0]); quad([x0, y0, z0], [0, 0, dz], [0, dy, 0], [-1, 0, 0]);
    quad([x0, y0, z1], [dx, 0, 0], [0, dy, 0], [0, 0, 1]); quad([x0, y0, z0], [dx, 0, 0], [0, dy, 0], [0, 0, -1]);
    quad([x0, y1, z0], [dx, 0, 0], [0, 0, dz], [0, 1, 0], skipTop || null); if (!noBottom) quad([x0, y0, z0], [dx, 0, 0], [0, 0, dz], [0, -1, 0]);
  };
  box(LOW, (cx, cz) => cx > CAB.x0 && cx < CAB.x1 && Math.abs(cz) < CAB.z1);   // the lower top is open under the cabin
  box(CAB, null, true);
  return { pos: new Float32Array(pos), tri: new Uint32Array(tri) };
}

// ---- the frame: an outer layer on the surface, an inner layer 10 cm in, beams to neighbours (across faces and between the layers)
function buildFrame(withPlate) {
  const P = [], spacing = [], zone = [];   // zone: 0 lower, 1 cabin
  const key = new Map();
  const addNode = (x, y, z, s, cab) => { const k = Math.round(x * 500) + ',' + Math.round(y * 500) + ',' + Math.round(z * 500); if (key.has(k)) return key.get(k); P.push([x, y, z]); spacing.push(s); zone.push(cab); key.set(k, P.length - 1); return P.length - 1; };
  const lin = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
  const DENSE = 0.15;   // L2: nodes this far apart in the crumple zones (front 1.0 m, rear 0.8 m of the lower body), BeamNG's way
  const xsLow = [...lin(-2.3, -1.5, 5), ...lin(-1.5, 1.3, 9).slice(1), ...lin(1.3, 2.3, 7).slice(1)];
  const faces = (B, coordsFor, sOf, cab, skipCabin) => {
    const { x0, x1, y0, y1, z0, z1 } = B, dims = [[x0, x1], [y0, y1], [z0, z1]];
    for (let ax = 0; ax < 3; ax++) for (const side of [0, 1]) {
      const o = [0, 1, 2].filter((a) => a !== ax), c0 = coordsFor(o[0]), c1 = coordsFor(o[1]);
      if (cab && ax === 1 && side === 0) continue;
      for (const u of c0) for (const w of c1) {
        const p = [0, 0, 0]; p[ax] = dims[ax][side]; p[o[0]] = u; p[o[1]] = w;
        if (skipCabin && ax === 1 && side === 1 && p[0] > CAB.x0 + 1e-6 && p[0] < CAB.x1 - 1e-6 && Math.abs(p[2]) < CAB.z1 - 1e-6) continue;
        addNode(p[0], p[1], p[2], sOf(p), cab);
      }
    }
  };
  faces(LOW, (a) => (a === 0 ? xsLow : a === 1 ? lin(0.2, 1.0, 5) : lin(-0.9, 0.9, 12)), (p) => (p[0] > 1.3 - 1e-6 || p[0] < -1.5 + 1e-6 ? DENSE + 0.01 : 0.32), 0, true);
  faces(CAB, (a) => lin(CAB_LO[a], CAB_HI[a], Math.max(1, Math.round((CAB_HI[a] - CAB_LO[a]) / 0.6))), () => 0.60, 1, false);
  const nOuter = P.length;
  const normalOf = (p) => { const n = [0, 0, 0]; const chk = (B) => { const e = 1e-6; if (p[0] > B.x0 - e && p[0] < B.x1 + e && p[1] > B.y0 - e && p[1] < B.y1 + e && p[2] > B.z0 - e && p[2] < B.z1 + e) { if (Math.abs(p[0] - B.x1) < e) n[0]++; if (Math.abs(p[0] - B.x0) < e) n[0]--; if (Math.abs(p[1] - B.y1) < e) n[1]++; if (Math.abs(p[1] - B.y0) < e) n[1]--; if (Math.abs(p[2] - B.z1) < e) n[2]++; if (Math.abs(p[2] - B.z0) < e) n[2]--; } }; chk(LOW); chk(CAB); const l = Math.hypot(...n) || 1; return [n[0] / l, n[1] / l, n[2] / l]; };
  for (let i = 0; i < nOuter; i++) { const p = P[i], n = normalOf(p); P.push([p[0] - 0.1 * n[0], p[1] - 0.1 * n[1], p[2] - 0.1 * n[2]]); spacing.push(spacing[i]); zone.push(zone[i]); }
  const nHull = P.length;
  const isPlate = new Uint8Array(nHull + 12);
  const plateRC = [];
  if (withPlate) for (let r = 0; r < 2; r++) for (let c = 0; c < 5; c++) { P.push([2.40, 0.35 + 0.3 * r, -0.8 + 0.4 * c]); spacing.push(0.4); zone.push(0); isPlate[P.length - 1] = 1; plateRC.push(P.length - 1); }
  const beams = [];   // [a, b, kind] kind 0 body, 1 plate-internal, 2 plate-attach
  const d = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1], P[a][2] - P[b][2]);
  for (let i = 0; i < nHull; i++) {
    const cand = [];
    for (let j = 0; j < nHull; j++) if (j !== i) { const dd = d(i, j), lim = 1.5 * Math.max(spacing[i], spacing[j]); if (dd < lim && dd > 1e-6) cand.push([dd, j]); }
    cand.sort((p, q) => p[0] - q[0]);
    for (const [, j] of cand.slice(0, 9)) beams.push([i, j, 0]);
  }
  // dedupe
  const seen = new Set(), uniq = []; for (const b of beams) { const k = Math.min(b[0], b[1]) + '_' + Math.max(b[0], b[1]); if (!seen.has(k)) { seen.add(k); uniq.push(b); } }
  if (withPlate) {
    for (const a of plateRC) for (const b of plateRC) if (a < b && d(a, b) < 0.62) uniq.push([a, b, 1]);
    for (const a of plateRC) { const near = []; for (let j = nOuter; j < nHull; j++) if (Math.abs(P[j][0]) < 1.4) near.push([d(a, j), j]); near.sort((p, q) => p[0] - q[0]); for (const [, j] of near.slice(0, 1)) uniq.push([a, j, 2]); }   // the plate hangs on long arms to the rigid core: pushed back, they shorten
  }
  return { P, nOuter, nHull, zone, beams: uniq, plateRC, isPlate };
}

// ---- build one world: Jolt, the frame as a soft body, the flexbody binding
let JP = null;
export async function createBlock({ plate = false } = {}) {
  const J = await (JP || (JP = initJolt()));
  const mesh = buildMesh(), fr = buildFrame(plate), nV = mesh.pos.length / 3, nN = fr.P.length;
  // layers: 0 road, 1 soft, 2 impactor, 3 debris (a torn part)
  const jset = new J.JoltSettings(), pf = new J.ObjectLayerPairFilterTable(4);
  pf.EnableCollision(0, 1); pf.EnableCollision(2, 1); pf.EnableCollision(0, 3); pf.EnableCollision(3, 3);
  const bpi = new J.BroadPhaseLayerInterfaceTable(4, 1); for (let i = 0; i < 4; i++) bpi.MapObjectToBroadPhaseLayer(i, new J.BroadPhaseLayer(0));
  jset.mObjectLayerPairFilter = pf; jset.mBroadPhaseLayerInterface = bpi; jset.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpi, 1, pf, 4);
  const jolt = new J.JoltInterface(jset), sys = jolt.GetPhysicsSystem(), bi = sys.GetBodyInterface();
  sys.SetGravity(new J.Vec3(0, -9.81, 0));
  const mk = (shape, p, layer, motion = J.EMotionType_Static) => { const c = new J.BodyCreationSettings(shape, new J.RVec3(p[0], p[1], p[2]), J.Quat.prototype.sIdentity(), motion, layer); const b = bi.CreateBody(c); bi.AddBody(b.GetID(), motion === J.EMotionType_Static ? J.EActivation_DontActivate : J.EActivation_Activate); return b; };
  mk(new J.BoxShape(new J.Vec3(40, 0.5, 40)), [0, -0.5, 0], 0);   // the road, top at y = 0
  // soft body
  const ss = new J.SoftBodySharedSettings();
  const pinned = (i) => i >= fr.nOuter && i < fr.nHull && Math.abs(fr.P[i][0]) < 1.4;
  for (let i = 0; i < nN; i++) { const v = new J.SoftBodySharedSettingsVertex(); v.mPosition = new J.Float3(...fr.P[i]); v.mInvMass = pinned(i) ? 0 : (fr.isPlate[i] ? 1 / 1.4 : 1 / 3); ss.mVertices.push_back(v); }
  const eIn = fr.beams.map((b) => ({ a: b[0], b: b[1], kind: b[2] }));
  const cmp = (e) => (e.kind ? (e.kind === 1 ? 1e-7 : 1e-6) : (fr.zone[e.a] || fr.zone[e.b]) ? 1e-7 : Math.abs((fr.P[e.a][0] + fr.P[e.b][0]) / 2) > 1.4 ? COMP_ZONE : 1e-6);
  for (const e of eIn) ss.mEdgeConstraints.push_back(new J.SoftBodySharedSettingsEdge(e.a, e.b, cmp(e)));
  ss.CalculateEdgeLengths(); ss.Optimize();
  const ed = ss.mEdgeConstraints, nE = ed.size();
  const eA = new Uint16Array(nE), eB = new Uint16Array(nE), rest0 = new Float32Array(nE), rest = new Float32Array(nE), lim = new Float32Array(nE), brk = new Float32Array(nE), kind = new Uint8Array(nE), broken = new Uint8Array(nE), panel = new Uint8Array(nE);
  const kindOf = new Map(eIn.map((e) => [Math.min(e.a, e.b) + '_' + Math.max(e.a, e.b), e.kind]));
  for (let k = 0; k < nE; k++) {
    const e = ed.at(k), a = e.get_mVertex(0), b = e.get_mVertex(1); eA[k] = a; eB[k] = b; rest0[k] = rest[k] = e.mRestLength;
    const kd = kindOf.get(Math.min(a, b) + '_' + Math.max(a, b)); kind[k] = kd;
    const cab = fr.zone[a] || fr.zone[b], mx = (fr.P[a][0] + fr.P[b][0]) / 2;
    lim[k] = kd === 1 ? 1e9 : kd === 2 ? 1e9 : cab ? LIM_CABIN : Math.abs(mx) > 1.4 ? LIM_ZONE : LIM_MID;
    brk[k] = kd === 2 ? BRK_PLATE : kd === 1 ? 1e9 : BRK;
    panel[k] = (a < fr.nOuter && b < fr.nOuter) ? 1 : 0;
  }
  const cs = new J.SoftBodyCreationSettings(ss, new J.RVec3(0, 0, 0), J.Quat.prototype.sIdentity(), 1);
  cs.mNumIterations = 12; cs.mAllowSleeping = false; cs.mUpdatePosition = false; cs.mLinearDamping = 30; cs.mVertexRadius = 0.075; cs.mFriction = 0.2; cs.mRestitution = 0;
  const body = bi.CreateSoftBody(cs); bi.AddBody(body.GetID(), J.EActivation_Activate);
  const mp = J.castObject(body.GetMotionProperties(), J.SoftBodyMotionProperties), edges = mp.GetSettings().mEdgeConstraints;
  const vref = []; for (let i = 0; i < nN; i++) vref.push(mp.GetVertex(i));
  const off = [0, 0, 0]; { const p = vref[0].mPosition; off[0] = fr.P[0][0] - p.GetX(); off[1] = fr.P[0][1] - p.GetY(); off[2] = fr.P[0][2] - p.GetZ(); }
  const np = new Float32Array(nN * 3), np0 = new Float32Array(nN * 3), prevNp = new Float32Array(nN * 3);
  const readNodes = () => { for (let i = 0; i < nN; i++) { const p = vref[i].mPosition; np[i * 3] = p.GetX() + off[0]; np[i * 3 + 1] = p.GetY() + off[1]; np[i * 3 + 2] = p.GetZ() + off[2]; } };
  const setNode = (i, x, y, z) => vref[i].mPosition.Set(x - off[0], y - off[1], z - off[2]);

  // ---- flexbody binding: the K nearest OUTER nodes, compact weights (continuous across the surface); duplicates at a seam share a rest place and so a weight
  const K = 14, bi_ = new Uint16Array(nV * K), bw = new Float32Array(nV * K), nOut = fr.nOuter;
  for (let v = 0; v < nV; v++) {
    const x = mesh.pos[v * 3], y = mesh.pos[v * 3 + 1], z = mesh.pos[v * 3 + 2], c = [];
    for (let i = 0; i < nOut; i++) { const dx = x - fr.P[i][0], dy = y - fr.P[i][1], dz = z - fr.P[i][2]; c.push([dx * dx + dy * dy + dz * dz, i]); }
    c.sort((p, q) => p[0] - q[0]); const dK = Math.sqrt(c[K][0]) + 1e-9; let s = 0;
    for (let k = 0; k < K; k++) { const w = Math.pow(Math.max(0, 1 - Math.sqrt(c[k][0]) / dK), 2) + 1e-6; bi_[v * K + k] = c[k][1]; bw[v * K + k] = w; s += w; }
    for (let k = 0; k < K; k++) bw[v * K + k] /= s;
  }
  // node -> vertices (CSR), so a moved node re-skins only its vertices
  const cnt = new Uint32Array(nOut + 1); for (let q = 0; q < nV * K; q++) if (bw[q] > 1e-4) cnt[bi_[q] + 1]++;
  for (let i = 0; i < nOut; i++) cnt[i + 1] += cnt[i];
  const nvList = new Uint32Array(cnt[nOut]), fill = cnt.slice(0, nOut);
  for (let v = 0; v < nV; v++) for (let k = 0; k < K; k++) if (bw[v * K + k] > 1e-4) nvList[fill[bi_[v * K + k]]++] = v;
  const cur = new Float32Array(mesh.pos), frameDisp = new Float32Array(nV * 3), skinnedAt = new Float32Array(nOut * 3), dirty = new Uint8Array(nV), dirtyList = new Uint32Array(nV);

  const L = { frameDisp, J, jolt, sys, bi, mesh, fr, nV, nN, nE, cur, np, np0, rest, rest0, broken, kind, eA, eB, lim, brk, bw, bi_, K, time: 0, stepMs: [], torn: false, rigid: null, ram: null };
  L.memBytes = () => [mesh.pos, mesh.tri, cur, frameDisp, np, np0, prevNp, eA, eB, rest0, rest, lim, brk, bi_, bw, nvList, cnt, skinnedAt].reduce((s, a) => s + a.byteLength, 0);

  function skin(force) {
    let nd = 0;
    for (let i = 0; i < nOut; i++) {
      const ex = np[i * 3] - skinnedAt[i * 3], ey = np[i * 3 + 1] - skinnedAt[i * 3 + 1], ez = np[i * 3 + 2] - skinnedAt[i * 3 + 2];
      if (force || ex * ex + ey * ey + ez * ez > 4e-8) { skinnedAt[i * 3] = np[i * 3]; skinnedAt[i * 3 + 1] = np[i * 3 + 1]; skinnedAt[i * 3 + 2] = np[i * 3 + 2]; for (let q = cnt[i]; q < cnt[i + 1]; q++) { const v = nvList[q]; if (!dirty[v]) { dirty[v] = 1; dirtyList[nd++] = v; } } }
    }
    for (let q = 0; q < nd; q++) {
      const v = dirtyList[q]; dirty[v] = 0; let dx = 0, dy = 0, dz = 0;
      for (let k = 0; k < K; k++) { const w = bw[v * K + k], n = bi_[v * K + k]; dx += w * (np[n * 3] - np0[n * 3]); dy += w * (np[n * 3 + 1] - np0[n * 3 + 1]); dz += w * (np[n * 3 + 2] - np0[n * 3 + 2]); }
      frameDisp[v * 3] = dx; frameDisp[v * 3 + 1] = dy; frameDisp[v * 3 + 2] = dz;
      cur[v * 3] = mesh.pos[v * 3] + dx; cur[v * 3 + 1] = mesh.pos[v * 3 + 1] + dy; cur[v * 3 + 2] = mesh.pos[v * 3 + 2] + dz;
    }
    if (CABIN_CLIP) {   // the old way: any vertex inside a box is pushed to its nearest face, one at a time
      for (let v = 0; v < nV; v++) { const x = cur[v * 3], y = cur[v * 3 + 1], z = cur[v * 3 + 2]; if (x > 1.75 && x < 2.4 && y > 0.3 && y < 1.0 && Math.abs(z) < 0.2) { cur[v * 3] = 2.4; } }
    }
    return nd;
  }
  // deform and break: from outside, each step
  function beams() {
    const writes = [];
    for (let k = 0; k < nE; k++) {
      if (broken[k]) continue;
      const a = eA[k] * 3, b = eB[k] * 3, dx = np[a] - np[b], dy = np[a + 1] - np[b + 1], dz = np[a + 2] - np[b + 2], len = Math.sqrt(dx * dx + dy * dy + dz * dz), s = (len - rest[k]) / rest[k];
      if (BREAK_ON && (kind[k] === 2 ? Math.abs(s) > brk[k] : s > brk[k])) { broken[k] = 1; ed_set(k, 'mCompliance', 1e9); continue; }
      if (PLASTIC_ON && (s > lim[k] || s < -lim[k])) {
        let r = s > 0 ? len / (1 + YIELD_KEEP * lim[k]) : Math.max(len / (1 - YIELD_KEEP * lim[k]), 0.15 * rest0[k]);
        if (s < 0 && BUCKLE > 0 && panel[k]) writes.push([k, rest[k] - r]);
        rest[k] = r; ed_set(k, 'mRestLength', r);
      }
    }
    for (const [k, squeeze] of writes) {   // a squeezed panel beam buckles a little out of its panel, along a seeded side per place
      const a = eA[k], b = eB[k]; const mx = (np[a * 3] + np[b * 3]) * 0.5, mz = (np[a * 3 + 2] + np[b * 3 + 2]) * 0.5;
      const side = (Math.sin(Math.floor(mx * 3.1) * 12.9898 + Math.floor(mz * 3.1) * 78.233) > 0 ? 1 : -1);
      for (const n of [a, b]) { const o = n < fr.nOuter ? n : -1; if (o < 0) continue; const ix = n + fr.nOuter; const nx = np[n * 3] - np[ix * 3], ny = np[n * 3 + 1] - np[ix * 3 + 1], nz = np[n * 3 + 2] - np[ix * 3 + 2], nl = Math.hypot(nx, ny, nz) || 1; if (vref[n].mInvMass === 0) continue; setNode(n, np[n * 3] + side * BUCKLE * squeeze * nx / nl, np[n * 3 + 1] + side * BUCKLE * squeeze * ny / nl, np[n * 3 + 2] + side * BUCKLE * squeeze * nz / nl); }
    }
  }
  function ed_set(k, prop, v) { const e = edges.at(k); if (prop === 'mRestLength') e.mRestLength = v; else e.mCompliance = v; }
  // a torn bumper plate becomes a rigid body (only when ALL of its attach beams are off)
  function checkTear() {
    if (L.torn || !plate) return;
    for (let k = 0; k < nE; k++) if (kind[k] === 2 && !broken[k]) return;
    L.torn = true; L.tornAt = L.time;
    const pr = fr.plateRC, c = [0, 0, 0], v = [0, 0, 0]; for (const n of pr) for (let i = 0; i < 3; i++) { c[i] += np[n * 3 + i] / pr.length; v[i] += (np[n * 3 + i] - prevNp[n * 3 + i]) / STEP / pr.length; }
    const zA = [np[pr[4] * 3] - np[pr[0] * 3], np[pr[4] * 3 + 1] - np[pr[0] * 3 + 1], np[pr[4] * 3 + 2] - np[pr[0] * 3 + 2]], yA = [np[pr[5] * 3] - np[pr[0] * 3], np[pr[5] * 3 + 1] - np[pr[0] * 3 + 1], np[pr[5] * 3 + 2] - np[pr[0] * 3 + 2]];
    const nz = Math.hypot(...zA), z = zA.map((q) => q / nz), xA = [z[1] * yA[2] - z[2] * yA[1], z[2] * yA[0] - z[0] * yA[2], z[0] * yA[1] - z[1] * yA[0]], nx = Math.hypot(...xA), x = xA.map((q) => q / nx), y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    const tr = x[0] + y[1] + z[2]; let q;   // rotation matrix columns x,y,z -> quaternion
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
    else if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; q = [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
    else if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; q = [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
    else { const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2; q = [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s]; }
    const shape = new J.BoxShape(new J.Vec3(0.04, 0.15, 0.8)), cset = new J.BodyCreationSettings(shape, new J.RVec3(c[0], c[1], c[2]), new J.Quat(q[0], q[1], q[2], q[3]), J.EMotionType_Dynamic, 3);
    cset.mMotionQuality = J.EMotionQuality_LinearCast; const rb = bi.CreateBody(cset); bi.AddBody(rb.GetID(), J.EActivation_Activate); bi.SetLinearVelocity(rb.GetID(), new J.Vec3(v[0], v[1], v[2])); L.rigid = rb;
    for (const n of pr) { setNode(n, 0, -60, 0); vref[n].mInvMass = 0; }
  }
  // the impactor: a kinematic body whose front surface travels to `depth` along -x
  L.setRam = (kind_, x0, depth, opts = {}) => {
    let shape, half, y = 0.6, z = opts.z || 0;
    if (kind_ === 'pole') { shape = new J.CylinderShape(1.0, 0.15); half = 0.15; }
    else if (kind_ === 'wall') { shape = new J.BoxShape(new J.Vec3(0.2, 1.0, 2.6)); half = 0.2; y = 0.8; }
    else { shape = new J.BoxShape(new J.Vec3(0.15, 0.08, 1.1)); half = 0.15; y = opts.y || 0.75; }
    const body = mk(shape, [x0 + half, y, z], 2, J.EMotionType_Kinematic);
    L.ram = { body, x0, half, y, z, depth, t: 0 };
  };
  const penAt = (t, D) => { if (t < RAM_IN_S) { const u = t / RAM_IN_S; return D * u * u * (3 - 2 * u); } if (t < HOLD_S) return D; if (t < HOLD_S + OUT_S) { const u = (t - HOLD_S) / OUT_S; return D * (1 - u * u * (3 - 2 * u)); } return 0; };
  L.step = () => {
    const t0 = performance.now(); prevNp.set(np);
    if (L.ram) { const r = L.ram, tt = L.time - L.hitT0; const pen = tt >= 0 ? penAt(tt, r.depth) : 0, nx = r.x0 - pen + r.half; L.ram.pen = pen; bi.MoveKinematic(r.body.GetID(), new J.RVec3(nx, r.y, r.z), J.Quat.prototype.sIdentity(), STEP); }
    jolt.Step(STEP, 1); readNodes(); beams(); readNodes(); checkTear(); skin(false);
    L.time += STEP; L.stepMs.push(performance.now() - t0);
  };
  // settle (gravity on the plate and the zones), then the baseline
  L.hitT0 = 1e9;
  for (let i = 0; i < 90; i++) { jolt.Step(STEP, 1); }
  readNodes(); np0.set(np); skin(true); L.stepMs.length = 0;
  L.destroy = () => { J.destroy(jolt); };
  L.nOut = nOut;
  return L;
}
export const crushDepthM = (dV, cap) => Math.max(0, Math.min(cap, (dV - 8) / 79));
