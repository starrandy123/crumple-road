// The bench page: window.__LAT.run(spec) measures a hit; window.__LAT.film* draws the block frame by frame (three.js, flat-shaded paint).
import * as THREE from 'three';
import { createBlock, crushDepthM, STEP } from './lattice.js';

const frontIdx = (L) => { const a = []; for (let v = 0; v < L.nV; v++) if (L.mesh.pos[v * 3] > 2.29) a.push(v); return Uint32Array.from(a); };
function depthOf(L, front) { let m = 0; for (let q = 0; q < front.length; q++) { const v = front[q], d = L.mesh.pos[v * 3] - L.cur[v * 3]; if (d > m) m = d; } return m; }
function stretchMax(L) {   // the largest triangle edge, current / rest
  const { tri } = L.mesh, P = L.mesh.pos, C = L.cur; let m = 0, wv = -1;
  for (let t = 0; t < tri.length; t += 3) for (let e = 0; e < 3; e++) { const a = tri[t + e], b = tri[t + (e + 1) % 3]; const r = Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]); if (r < 1e-6) continue; const c = Math.hypot(C[a * 3] - C[b * 3], C[a * 3 + 1] - C[b * 3 + 1], C[a * 3 + 2] - C[b * 3 + 2]), s = c / r; if (s > m) { m = s; wv = a; } }
  return { max: m, at: wv };
}
function followMax(L) {   // a vertex must not move more than 1.5x its frame's displacement (plus 1 mm)
  let worst = 0; for (let v = 0; v < L.nV; v++) { const dx = L.cur[v * 3] - L.mesh.pos[v * 3], dy = L.cur[v * 3 + 1] - L.mesh.pos[v * 3 + 1], dz = L.cur[v * 3 + 2] - L.mesh.pos[v * 3 + 2], d = Math.hypot(dx, dy, dz), f = Math.hypot(L.frameDisp[v * 3], L.frameDisp[v * 3 + 1], L.frameDisp[v * 3 + 2]); const r = d / (1.5 * f + 1e-3); if (r > worst) worst = r; }
  return worst;
}
function extent(L, front, ymin, ymax, frac, peak) {   // z extent of front vertices in a height band displaced at least frac of the peak
  let lo = 9, hi = -9; for (let q = 0; q < front.length; q++) { const v = front[q], y = L.mesh.pos[v * 3 + 1]; if (y < ymin || y > ymax) continue; const d = L.mesh.pos[v * 3] - L.cur[v * 3]; if (d >= frac * peak) { const z = L.mesh.pos[v * 3 + 2]; if (z < lo) lo = z; if (z > hi) hi = z; } }
  return hi < lo ? 0 : hi - lo;
}
async function run({ kind = 'pole', kmh = 60, z = 0, y, plate = false, after = 2.0 }) {
  const L = await createBlock({ plate }); const front = frontIdx(L);
  const D = crushDepthM(kmh, 0.8);
  const x0 = plate ? 2.475 : 2.375;   // the surface starts at the first node's own radius, so the first contact is at depth 0
  L.setRam(kind, x0, D, { z, y }); L.hitT0 = L.time + 0.05;
  const cabinNodes = []; for (let i = 0; i < L.fr.nOuter; i++) if (L.fr.zone[i] === 1) cabinNodes.push(i);
  let peak = 0, peakT = 0, cabinMax = 0, stretchPeak = null, followPeak = 0, depth120 = 0, gapAt120 = false, tHit = L.hitT0;
  const series = [];
  const endT = tHit + after; let snapped = false;
  const plateLog = [];
  while (L.time < endT) {
    L.step();
    const tt = L.time - tHit, d = depthOf(L, front);
    if (tt >= 0 && d > peak) { peak = d; peakT = tt; }
    if (!gapAt120 && tt >= 0.12) { depth120 = d; gapAt120 = true; }
    for (const n of cabinNodes) { const dd = Math.hypot(L.np[n * 3] - L.np0[n * 3], L.np[n * 3 + 1] - L.np0[n * 3 + 1], L.np[n * 3 + 2] - L.np0[n * 3 + 2]); if (dd > cabinMax) cabinMax = dd; }
    if (!snapped && tt >= 0.14) { snapped = true; L.snapDepth = d; L.snapExtent = extent(L, front, 0.5, 0.7, 0.5, d); L.snapSpan = extent(L, front, 0.45, 0.75, 0.5, d); stretchPeak = stretchMax(L); followPeak = followMax(L); }
  }
  const settled = depthOf(L, front), widthEnd = extent(L, front, 0.5, 0.7, 0.5, settled), stretchEnd = stretchMax(L), followEnd = followMax(L);
  const st = L.stepMs.slice().sort((a, b) => a - b);
  const res = { kind, kmh, D: +D.toFixed(3), peak: +peak.toFixed(3), peakT: +peakT.toFixed(3), depth120: +depth120.toFixed(3), settled: +settled.toFixed(3), widthPeak: +L.snapExtent.toFixed(3), spanPeak: +L.snapSpan.toFixed(3), widthEnd: +widthEnd.toFixed(3), spanEnd: +extent(L, front, 0.45, 0.75, 0.5, settled).toFixed(3),
    stretchPeak: +stretchPeak.max.toFixed(2), stretchEnd: +stretchEnd.max.toFixed(2), followPeak: +followPeak.toFixed(2), followEnd: +followEnd.toFixed(2), cabinMaxM: +cabinMax.toFixed(4), worstStepMs: +st[st.length - 1].toFixed(2), medStepMs: +st[st.length >> 1].toFixed(2), nodes: L.nN, beams: L.nE, verts: L.nV, tris: L.mesh.tri.length / 3, memMB: +(L.memBytes() / 1048576).toFixed(2), brokenBeams: L.broken.reduce((s, b) => s + b, 0) };
  if (plate) {
    const att = []; for (let k = 0; k < L.nE; k++) if (L.kind[k] === 2) att.push(k); res.armsAlive = L.fr.plateRC.map((n) => att.filter((k) => (L.eA[k] === n || L.eB[k] === n) && !L.broken[k]).length); res.attach = att.length; res.attachBroken = att.filter((k) => L.broken[k]).length; res.torn = L.torn;
    if (L.rigid) { const bb = L.rigid.GetWorldSpaceBounds(); res.plateLowestY = +bb.mMin.GetY().toFixed(4); res.plateRigidY = +L.rigid.GetPosition().GetY().toFixed(3); }
    const pr = L.fr.plateRC; if (!L.torn) { res.plateYdrop = pr.map((n) => +(0.35 + 0.3 * (n === pr[0] || n === pr[5] ? 0 : 0) - 0).toFixed(2)); res.plateNodeY = pr.map((n) => +L.np[n * 3 + 1].toFixed(3)); res.plateNodeY0 = pr.map((n) => +L.np0[n * 3 + 1].toFixed(3)); }
  }
  { const w = stretchEnd.at, P = L.mesh.pos, C = L.cur; res.worstAt = [0, 1, 2].map((i) => +P[w * 3 + i].toFixed(2)); res.worstDisp = [0, 1, 2].map((i) => +(C[w * 3 + i] - P[w * 3 + i]).toFixed(2)); }
  L.destroy(); return res;
}
window.__LAT = { run, STEP };
window.__READY = true;

// ---- the film: the block drawn frame by frame (the page is stepped by the driver, tools/l1_film.mjs)
let F = null;
window.__LAT.filmStart = async (kind, kmh = 60) => {
  const L = await createBlock({}); const r = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), antialias: true, preserveDrawingBuffer: true }); r.setSize(720, 720);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xaab6c2); scene.fog = new THREE.Fog(0xaab6c2, 12, 40);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x556070, 1.1)); const sun = new THREE.DirectionalLight(0xffffff, 2.4); sun.position.set(4, 8, 5); scene.add(sun);
  const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x3b3f45, roughness: 1 })); road.rotation.x = -Math.PI / 2; scene.add(road);
  const g = new THREE.BufferGeometry(); const pos = new THREE.BufferAttribute(L.cur, 3); pos.setUsage(THREE.DynamicDrawUsage); g.setAttribute('position', pos); g.setIndex(new THREE.BufferAttribute(L.mesh.tri, 1)); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc23b2e, metalness: 0.35, roughness: 0.4, side: THREE.DoubleSide })); scene.add(m);
  const D = crushDepthM(kmh, 0.8), x0 = 2.375; L.setRam(kind, x0, D, { y: 0.75 }); L.hitT0 = L.time + 0.5;
  const rm = L.ram; const geo = kind === 'pole' ? new THREE.CylinderGeometry(0.15, 0.15, 2, 24) : kind === 'wall' ? new THREE.BoxGeometry(0.4, 2, 5.2) : new THREE.BoxGeometry(0.3, 0.16, 2.2);
  const im = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.9 })); scene.add(im);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 100); cam.position.set(6.2, 2.6, 4.4); cam.lookAt(1.2, 0.7, 0);
  F = { L, r, scene, cam, g, im, rm, frames: 0 };
};
window.__LAT.filmFrame = () => {
  const { L, r, scene, cam, g, im, rm } = F; for (let i = 0; i < 4; i++) L.step();
  g.attributes.position.needsUpdate = true; g.computeVertexNormals();
  const pen = rm.pen || 0; im.position.set(rm.x0 - pen + rm.half, rm.y, rm.z); r.render(scene, cam); return { t: +L.time.toFixed(3), pen: +pen.toFixed(3) };
};
