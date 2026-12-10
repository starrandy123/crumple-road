// The car family: open-road's three cars (CC BY 4.0 models, MIT code ideas; see CREDITS.md and METHOD.md).
// Loading and rebuilding a part hierarchy with float chassis-space geometry and per-part pivots is PORTED from
// open-road src/render/car/glb.ts (MIT): meshopt-decoded GLB, parts named by node extras `part_name` and `chassis_pivot`.
// New here: the frame is converted to ours (forward -Z, right +X); dentable panels are re-tessellated to 0.06 m with
// creased normals; dark cavities sit behind the lifting panels; every dentable mesh keeps its rest vertices for the crumple.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { toCreasedNormals, mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { dentDisp, crushDepthM, dentRadius } from './crumple.js';
import { CRUSH, BODY } from '../feel.js';
import { tunePaint, makeCrackable } from './paint.js';
import { CreasedNormals } from './crumple.js';
import { Car } from './car.js';
import sedanUrl from '../../../assets/cars/sedan.glb?url';
import offroadUrl from '../../../assets/cars/offroad.glb?url';
import heroV2Url from '../../../assets/cars/hero_v2.glb?url';   // W1: the player's car (H1: 62K triangles, its own parts and lamps)
import supercarUrl from '../../../assets/cars/supercar_lite.glb?url';   // the traffic Goblin at 27 % of its triangles (tools/simplify_goblin.mjs); the original supercar.glb is kept

// Wheel hubs from open-road's src/vehicle/cars/*.json (its frame: +Z forward, +X left; chassis origin at axle height).
const SPECS = {
  saloon: { url: sedanUrl, mass: BODY.heroMass, hubs: { FL: [0.74, 0, 1.354], FR: [-0.739, 0, 1.354], RL: [0.74, 0, -1.236], RR: [-0.739, 0, -1.236] }, radius: 0.312, width: 0.251 },
  hero_v2: { url: heroV2Url, mass: BODY.heroMass, hubs: { FL: [0.817, 0, 1.575], FR: [-0.814, 0, 1.575], RL: [0.817, 0, -1.3405], RR: [-0.814, 0, -1.3405] }, radius: 0.3436, width: 0.2575 },   // assets/cars/hero_v2.meta.json
  pickup: { url: offroadUrl, mass: BODY.pickupMass, hubs: { FL: [0.784, 0, 1.429], FR: [-0.784, 0, 1.429], RL: [0.784, 0, -1.191], RR: [-0.784, 0, -1.191] }, radius: 0.39, width: 0.319 },
  goblin: { url: supercarUrl, mass: BODY.goblinMass, hubs: { FL: [0.801, 0, 1.217], FR: [-0.8, 0, 1.217], RL: [0.908, 0, -1.415], RR: [-0.908, 0, -1.415] }, radius: 0.357, width: 0.381 },
};
const DENT_PARTS = /^(body|hood|trunk|bumper_[FR]|door_[FR][LR])$/;
const TESS_MATS = { body: ['paint'] };       // everything else dentable: paint and underbody (the inside of a folded hood shows)
const WHEEL_RE = /^(tire|caliper)_(FL|FR|RL|RR)$/;

const partName = (o) => (typeof o.userData.part_name === 'string' ? o.userData.part_name : null);
function ownMeshes(o) {
  const out = []; if (o.isMesh) out.push(o);
  const walk = (n) => { for (const c of n.children) { if (partName(c)) continue; if (c.isMesh) out.push(c); walk(c); } };
  walk(o); return out;
}
function allParts(root) {
  const out = []; root.traverse((o) => { if (partName(o)) out.push(o); }); return out;
}

/** GLB frame (+Z forward, +X left) to ours (forward -Z, right +X): a half turn about Y. */
const flip = (v) => new THREE.Vector3(-v.x, v.y, -v.z);

/** Connected pieces of a mesh: triangles that share a vertex position (rounded to 0.1 mm). Returns [{ tris:[...], min, max }]. */
export function componentsOf(g) {
  const pa = g.getAttribute('position'), idx = g.index, nt = idx ? idx.count / 3 : pa.count / 3;
  const vi = (t, k) => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  const par = new Int32Array(nt).map((_, i) => i); const find = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const seen = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const v = vi(t, k), key = Math.round(pa.getX(v) * 1e4) + ',' + Math.round(pa.getY(v) * 1e4) + ',' + Math.round(pa.getZ(v) * 1e4);
    const o = seen.get(key); if (o === undefined) seen.set(key, t); else par[find(t)] = find(o);
  }
  const comps = new Map();
  for (let t = 0; t < nt; t++) {
    const r = find(t); let c = comps.get(r); if (!c) { c = { tris: [], min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }; comps.set(r, c); }
    c.tris.push(t);
    for (let k = 0; k < 3; k++) { const v = vi(t, k); for (let a = 0; a < 3; a++) { const x = a === 0 ? pa.getX(v) : a === 1 ? pa.getY(v) : pa.getZ(v); if (x < c.min[a]) c.min[a] = x; if (x > c.max[a]) c.max[a] = x; } }
  }
  return [...comps.values()];
}
/** A copy of the geometry without the given triangles (as a non-indexed soup of the same attributes). */
export function withoutTriangles(g, drop) {
  const src = g.index ? g.toNonIndexed() : g, kill = new Set(drop);
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(src.attributes)) {
    const a = src.getAttribute(name), n = a.itemSize, keep = [];
    for (let t = 0; t < a.count / 3; t++) if (!kill.has(t)) for (let k = 0; k < 3 * n; k++) keep.push(a.array[t * 3 * n + k]);
    out.setAttribute(name, new THREE.BufferAttribute(new Float32Array(keep), n));
  }
  return out;
}
/**
 * P2b, a CLEAN WHITE SEDAN (DESIGN 5.1): the hero's body is a rally car's; its rear wing (in the trunk lid's mesh, above y = 0.535) and
 * the hood scoop (a raised rim in the hood's paint plus a vent insert in its underbody) are cut out. The wing's triangles are dropped; the
 * scoop's vertices are laid back on the hood's own surface (the profile read from the paint just outside it), the vent insert is dropped and
 * the opening it leaves is closed with a fan, so the hood stays one closed surface for the fold.
 */
const WING_VERT_Y = 0.56, WING_MIN_Y = 0.535, WING_LEG_Y = 0.5, WING_MIN_Z = 1.9;
const SCOOP = { x: 0.40, z0: -2.06, z1: -1.4 };
export function cleanHero(part, mat, g) {
  if (part === 'trunk' && mat === 'paint') {
    const pa = g.getAttribute('position'), ix = g.index, drop = [];
    for (let t = 0; t < (ix ? ix.count : pa.count) / 3; t++) {
      let y = 0, z = 0, yMax = -Infinity, zMax = -Infinity; const q = [0, 0, 0].map(() => [0, 0, 0]);
      for (let k = 0; k < 3; k++) { const v = ix ? ix.getX(t * 3 + k) : t * 3 + k; y += pa.getY(v) / 3; z += pa.getZ(v) / 3; yMax = Math.max(yMax, pa.getY(v)); zMax = Math.max(zMax, pa.getZ(v)); q[k] = [pa.getX(v), pa.getY(v), pa.getZ(v)]; }
      const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]], e2 = [q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2]];
      const nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0], nl = Math.hypot(nx, ny, nz) || 1;
      const upright = Math.abs(ny) / nl;   // 1 = lying flat, 0 = standing: the wing's legs and end plates stand on the lid
      if (zMax > WING_MIN_Z && (yMax > WING_VERT_Y || y > WING_MIN_Y || (y > WING_LEG_Y && upright < 0.6))) drop.push(t);
      else if (zMax > 1.75 && z > 1.75 && Math.abs(q[0][0] + q[1][0] + q[2][0]) / 3 > 0.45 && y > 0.40 && upright < 0.7) drop.push(t);   // P4 round 2: the two stubs left of the wing's legs at the lid's rear corners   // any vertex on the wing's side of the lid, or its standing legs
    }
    return withoutTriangles(g, drop);
  }
  if (part === 'trunk' && mat === 'underbody') {   // P4 round 2: the two stubs of the cut wing's legs stand on the lid at both rear corners: the small pieces out at the corners
    const drop = []; for (const c of componentsOf(g)) if (Math.min(Math.abs(c.min[0]), Math.abs(c.max[0])) > 0.25 && c.max[0] - c.min[0] < 0.35 && c.min[0] * c.max[0] > 0) drop.push(...c.tris);
    return drop.length ? withoutTriangles(g, drop) : g;
  }
  if (part === 'hood' && mat === 'underbody') {   // the vent insert: the piece lying inside the scoop's footprint
    const drop = []; for (const c of componentsOf(g)) if (c.min[0] > -SCOOP.x && c.max[0] < SCOOP.x && c.min[2] > SCOOP.z0 && c.max[2] < SCOOP.z1) drop.push(...c.tris);
    return drop.length ? withoutTriangles(g, drop) : g;
  }
  if (part === 'hood' && mat === 'paint') {   // pieces lying wholly inside the footprint (the vent's pocket) float free of the sheet: they go
    const inner = []; for (const c of componentsOf(g)) if (c.min[0] > -SCOOP.x && c.max[0] < SCOOP.x && c.min[2] > SCOOP.z0 && c.max[2] < SCOOP.z1) inner.push(...c.tris);
    return flattenScoop(inner.length ? withoutTriangles(g, inner) : g);
  }
  return g;
}
function flattenScoop(g0) {
  // The scoop's footprint is laid back onto the hood by relaxation: vertices outside it stay, the heights of those inside are the average of
  // their neighbours' (a membrane stretched across the footprint), and the vent's opening is closed with a fan. x and z never move.
  const g = g0.index ? g0.toNonIndexed() : g0.clone(), p = g.getAttribute('position'), n = p.count;
  const key = (i) => Math.round(p.getX(i) * 1e4) + ',' + Math.round(p.getY(i) * 1e4) + ',' + Math.round(p.getZ(i) * 1e4);
  const id = new Map(), vid = new Int32Array(n), pos = [];
  for (let i = 0; i < n; i++) { const k = key(i); let u = id.get(k); if (u === undefined) { u = pos.length; id.set(k, u); pos.push([p.getX(i), p.getY(i), p.getZ(i)]); } vid[i] = u; }
  const nb = pos.map(() => new Set()), edges = new Map();
  for (let t = 0; t < n / 3; t++) for (let k = 0; k < 3; k++) {
    const a = vid[t * 3 + k], b = vid[t * 3 + (k + 1) % 3]; nb[a].add(b); nb[b].add(a);
    const ek = a < b ? a + '_' + b : b + '_' + a; edges.set(ek, (edges.get(ek) || 0) + 1);
  }
  const y0 = pos.map((q) => q[1]);
  const F = (q) => Math.abs(q[0]) < SCOOP.x && q[2] > SCOOP.z0 && q[2] < SCOOP.z1, free = pos.map(F);
  for (let it = 0; it < 800; it++) for (let u = 0; u < pos.length; u++) if (free[u] && nb[u].size) { let s = 0; for (const v of nb[u]) s += pos[v][1]; pos[u][1] = s / nb[u].size; }
  if (false) { let mx = 0, at = null; pos.forEach((q, u) => { if (Math.abs(q[1] - y0[u]) > mx) { mx = Math.abs(q[1] - y0[u]); at = q.map((v) => +v.toFixed(2)); } }); console.log('SC free', free.filter(Boolean).length, 'of', pos.length, 'maxdy', mx.toFixed(3), at); }
  // the opening: boundary edges inside the footprint, chained into loops, each closed with a fan from its centre
  const next = new Map(); for (const [ek, c] of edges) if (c === 1) { const [a, b] = ek.split('_').map(Number); if (free[a] && free[b]) { (next.get(a) || next.set(a, []).get(a)).push(b); (next.get(b) || next.set(b, []).get(b)).push(a); } }
  const tris = []; const used = new Set();
  for (const start of next.keys()) {
    if (used.has(start)) continue; const loop = [start]; used.add(start); let cur = start;
    for (;;) { const nx = next.get(cur).find((v) => !used.has(v)); if (nx === undefined) break; loop.push(nx); used.add(nx); cur = nx; }
    if (loop.length < 3) continue;
    const c = [0, 0, 0]; for (const v of loop) for (let a = 0; a < 3; a++) c[a] += pos[v][a] / loop.length;
    const ci = pos.push(c) - 1; for (let i = 0; i < loop.length; i++) tris.push([ci, loop[i], loop[(i + 1) % loop.length]]);
  }
  const out = new Float32Array((n + tris.length * 3) * 3);
  for (let i = 0; i < n; i++) { const q = pos[vid[i]]; out[i * 3] = q[0]; out[i * 3 + 1] = q[1]; out[i * 3 + 2] = q[2]; }
  let o = n * 3; for (const t of tris) for (const v of t) { out[o++] = pos[v][0]; out[o++] = pos[v][1]; out[o++] = pos[v][2]; }
  const res = new THREE.BufferGeometry(); res.setAttribute('position', new THREE.BufferAttribute(out, 3));
  // the fan triangles' winding is made to face up (the hood's outside)
  const rp = res.getAttribute('position'); for (let t = n / 3; t < rp.count / 3; t++) { const a = t * 3, ux = rp.getX(a + 1) - rp.getX(a), uz = rp.getZ(a + 1) - rp.getZ(a), vx = rp.getX(a + 2) - rp.getX(a), vz = rp.getZ(a + 2) - rp.getZ(a); if (uz * vx - ux * vz < 0) { const x = rp.getX(a + 1), y = rp.getY(a + 1), z = rp.getZ(a + 1); rp.setXYZ(a + 1, rp.getX(a + 2), rp.getY(a + 2), rp.getZ(a + 2)); rp.setXYZ(a + 2, x, y, z); } }
  const uvOld = g.getAttribute('uv'); if (uvOld) { const uv = new Float32Array(rp.count * 2); uv.set(uvOld.array); res.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  res.computeVertexNormals();
  return res;
}
/** Float, chassis-space (our frame) copy of a mesh's geometry. */
function bake(mesh) {
  const src = mesh.geometry, g = new THREE.BufferGeometry();
  const m = mesh.matrixWorld;
  const nm = new THREE.Matrix3().getNormalMatrix(m);
  const pa = src.getAttribute('position'), na = src.getAttribute('normal'), ua = src.getAttribute('uv');
  const n = pa.count, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    v.set(pa.getX(i), pa.getY(i), pa.getZ(i)).applyMatrix4(m); pos[i * 3] = -v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = -v.z;
    if (na) { v.set(na.getX(i), na.getY(i), na.getZ(i)).applyMatrix3(nm).normalize(); nor[i * 3] = -v.x; nor[i * 3 + 1] = v.y; nor[i * 3 + 2] = -v.z; }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (ua) { const uv = new Float32Array(n * 2); for (let i = 0; i < n; i++) { uv[i * 2] = ua.getX(i); uv[i * 2 + 1] = ua.getY(i); } g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
  if (src.index) {
    const ix = new Uint32Array(src.index.array);
    if (m.determinant() < 0) for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }   // a mirrored node (negative scale) flips winding
    g.setIndex(new THREE.BufferAttribute(ix, 1));
  } else if (m.determinant() < 0) {
    for (const k of ['position', 'normal']) { const a = g.getAttribute(k).array; for (let i = 0; i < a.length; i += 9) for (let j = 0; j < 3; j++) { const t = a[i + 3 + j]; a[i + 3 + j] = a[i + 6 + j]; a[i + 6 + j] = t; } }
  }
  // the half turn about Y is a proper rotation, so winding is otherwise kept
  return g;
}

const templates = new Map();
async function loadTemplate(key) {
  if (templates.has(key)) return templates.get(key);
  const p = (async () => {
    await MeshoptDecoder.ready;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const buf = await (await fetch(SPECS[key].url)).arrayBuffer();
    const gltf = await loader.parseAsync(buf, '');
    gltf.scene.updateMatrixWorld(true);
    return gltf.scene;
  })();
  templates.set(key, p); return p;
}

// Tessellated geometry is built once per template and cloned per car.
const geomCache = new Map();
function tessellated(g, edge) {
  const nonIdx = g.index ? g.toNonIndexed() : g;
  const t = new TessellateModifier(edge, 14).modify(nonIdx);
  return toCreasedNormals(t, CRUSH.creaseDegrees * Math.PI / 180);
}

function pivotOf(o) { const p = o.userData.chassis_pivot; return p && p.length === 3 ? flip(new THREE.Vector3(p[0], p[1], p[2])) : new THREE.Vector3(); }

/** Build one car's scene graph from a template. */
function buildModel(key, template, opts) {
  const spec = SPECS[key];
  const hero = !!opts.hero;
  const root = new THREE.Group(); root.name = 'car_' + key;
  const parts = new Map();       // name -> { name, node, pivot, panel?, kind }
  const panels = [];
  const wheelMeshes = { FL: [], FR: [], RL: [], RR: [] };
  const matCache = new Map();
  const disposables = [];
  const material = (m, dentable, noAO = false) => {
    const k = m.uuid + (dentable ? 'd' : '') + (noAO ? 'n' : '');
    let out = matCache.get(k);
    if (!out) {
      out = m;
      if (m.name === 'paint') {
        out = m.clone();
        if (key === 'hero_v2') {   // W1 item 3: a clear-coated white paint (clearcoat 1, coat roughness 0.08) reflecting the scene's environment map
          out = new THREE.MeshPhysicalMaterial({ color: m.color.clone(), map: m.map, normalMap: m.normalMap, aoMap: m.aoMap }); out.name = 'paint'; out.userData = { ...m.userData };
          out.roughness = 0.38; out.metalness = 0.15; out.clearcoat = 1; out.clearcoatRoughness = 0.08; out.envMapIntensity = 1.2;
        } else {
        if (opts.paint !== undefined) { out.color.setHex(opts.paint); out.map = null; }
        if (hero) { out.roughness = 0.35; out.metalness = 0.1; }
        }
        if (noAO) out.aoMap = null;   // the baked ambient occlusion still draws the cut-out scoop's outline on the hood
        tunePaint(out, { vertexColors: dentable });
        disposables.push(out);
      } else if (m.name === 'underbody') { out = m.clone(); out.color.setHex(0x26282c); out.map = null; out.roughness = 0.6; out.metalness = 0.5; out.emissive?.setHex(0x000000); tunePaint(out); disposables.push(out); }
      else if (/^glass/.test(m.name)) { out = m.clone(); tunePaint(out); disposables.push(out); }
      else if (key === 'hero_v2' && /^(lamp_core|lamp_metal|lens_head|lens_led|lamp_tail|lens_tail)$/.test(m.name)) {   // W1 item 6: a glass lens over a chrome reflector; only the LED strip and the projector's centre glow, at a level that does not bloom white by day
        out = m.clone(); disposables.push(out);
        if (m.name === 'lamp_core') { out.color.setHex(0xaab0b6); out.metalness = 0.6; out.roughness = 0.12; out.emissiveIntensity = 0.28; }
        else if (m.name === 'lamp_metal') { out.color.setHex(0xc4c9cf); out.metalness = 1; out.roughness = 0.14; out.envMapIntensity = 1.6; out.side = THREE.DoubleSide; }
        else if (m.name === 'lens_head') { out.transparent = true; out.opacity = 0.22; out.roughness = 0.03; out.depthWrite = false; out.side = THREE.DoubleSide; }
        else if (m.name === 'lens_led') { out.emissiveIntensity = 0.55; out.side = THREE.DoubleSide; }
        else if (m.name === 'lamp_tail') { out.emissiveIntensity = 0.5; }
      }
      else tunePaint(out);
      matCache.set(k, out);
    }
    return out;
  };
  const bbox = new THREE.Box3();
  for (const src of allParts(template)) {
    const name = partName(src);
    const wheel = WHEEL_RE.exec(name);
    const pivot = pivotOf(src);
    if (wheel) {
      for (const m of ownMeshes(src)) { const g = bake(m); wheelMeshes[wheel[2]].push({ kind: wheel[1], geometry: g, material: m.material }); }
      continue;
    }
    const node = new THREE.Group(); node.name = name; node.position.copy(pivot); root.add(node);
    const dentable = DENT_PARTS.test(name);
    const part = { name, node, pivot: pivot.clone(), kind: name.replace(/_.*/, ''), dentable, meshes: [] };
    parts.set(name, part);
    const geoms = [];
    for (const m of ownMeshes(src)) {
      const matName = m.material.name;
      let g;
      if (dentable && hero && (TESS_MATS[name] ?? ['paint', 'underbody']).includes(matName)) {
        const ck = key + '|' + name + '|' + matName + '|' + m.id;
        let cg = geomCache.get(ck);
        if (!cg) { let b0 = bake(m); if (key === 'saloon') b0 = cleanHero(name, matName, b0); const edge = key === 'hero_v2' ? (name === 'body' ? 0.14 : /^door/.test(name) ? CRUSH.maxEdge : /^bumper/.test(name) ? 0.10 : CRUSH.maxEdge)   // W1: hero_v2 is 4x denser than the Thunderbolt: the panels that carry no ridges are cut coarser so a hit still settles in 2 s on a phone (R32)
          : (name === 'body' ? CRUSH.bodyMaxEdge : CRUSH.maxEdge);
        cg = tessellated(b0, edge); geomCache.set(ck, cg); }
        g = cg.clone(); g.userData = { tess: true };
      } else g = bake(m);
      g.translate(-pivot.x, -pivot.y, -pivot.z);
      const isPaint = matName === 'paint';
      const mat = material(m.material, dentable && isPaint, hero && (name === 'hood' || name === 'trunk'));
      let gm = g;
      if (/^glass_/.test(name)) {
        const mat2 = mat.clone(); disposables.push(mat2);
        const nrm = g.getAttribute('normal').array; const avg = new THREE.Vector3();
        for (let k = 0; k < nrm.length; k += 3) avg.add(new THREE.Vector3(nrm[k], nrm[k + 1], nrm[k + 2]));
        if (avg.lengthSq() === 0) avg.set(0, 0, -1);
        part.crack = makeCrackable(mat2, avg);
        part.glassMat = mat2; geoms.push({ g: gm, mat: mat2, matName, isPaint });
      } else geoms.push({ g: gm, mat, matName, isPaint });
    }
    for (const { g, mat, matName, isPaint } of geoms) {
      if (dentable) {
        const pos = g.getAttribute('position'); pos.setUsage(THREE.DynamicDrawUsage);
        g.getAttribute('normal').setUsage(THREE.DynamicDrawUsage);
        if (isPaint) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3));
      }
      const mesh = new THREE.Mesh(g, mat); mesh.name = name + ':' + matName; mesh.frustumCulled = false;
      mesh.castShadow = matName === 'paint' || matName === 'underbody'; mesh.receiveShadow = !/glass|lens/.test(matName);
      node.add(mesh);
      if (dentable) {
        const pos = g.getAttribute('position').array;
        const restC = new Float32Array(pos.length);
        for (let i = 0; i < pos.length; i += 3) { restC[i] = pos[i] + pivot.x; restC[i + 1] = pos[i + 1] + pivot.y; restC[i + 2] = pos[i + 2] + pivot.z; }
        part.meshes.push({
          mesh, restC, restLocal: new Float32Array(pos), disp: new Float32Array(pos.length), isPaint, matName,
          solver: g.userData.tess ? new CreasedNormals(pos, CRUSH.creaseDegrees) : null,
          clampable: null, dirty: false, maxDisp: 0, maxAt: [0, 0, 0],
        });
      }
      disposables.push(g);
    }
    node.updateMatrixWorld(true);
  }
  // part bounds in chassis space (rest)
  for (const part of parts.values()) {
    const b = new THREE.Box3();
    part.node.traverse((o) => { if (o.isMesh) { o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox.clone(); bb.translate(part.pivot); b.union(bb); } });
    part.bounds = b; bbox.union(b);
  }
  // wheels: a pivot at the hub (yaws and bends), a spin group inside
  const wheels = [];
  for (const tag of ['FL', 'FR', 'RL', 'RR']) {
    const hub = flip(new THREE.Vector3(...spec.hubs[tag]));
    const pivotG = new THREE.Group(), spin = new THREE.Group(); pivotG.name = 'wheel_' + tag; pivotG.position.copy(hub);
    for (const w of wheelMeshes[tag]) {
      const g = w.geometry; const mat = material(w.material, false);
      const mesh = new THREE.Mesh(g, mat); mesh.name = w.kind + '_' + tag; mesh.frustumCulled = false; mesh.castShadow = w.kind === 'tire';
      (w.kind === 'caliper' ? pivotG : spin).add(mesh); disposables.push(g);
    }
    pivotG.add(spin); root.add(pivotG);
    wheels.push({ tag, pivot: pivotG, spin, hub, bend: 0, off: false, pushed: 0 });
  }
  // dark cavities (engine bay, door frames, boot, behind the bumpers): the dentable body moves them, a lost panel shows dark
  // B1 round 1: nothing damage can open onto is a black void. Every exposed surface is LIT dark metal (albedo about 0.1, roughness 0.6, metalness 0.5), never pure black;
  // behind a bumper there is a steel crash beam, and behind the front one a radiator with fins (a generated fin texture as bump, one 64x64 canvas).
  const cavMat = new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide }); disposables.push(cavMat);
  const beamMat = new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.45, metalness: 0.8, side: THREE.DoubleSide }); disposables.push(beamMat);
  let radMat;
  { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); x.fillStyle = '#808080'; x.fillRect(0, 0, 64, 64); x.fillStyle = '#e0e0e0'; for (let i = 0; i < 64; i += 4) x.fillRect(0, i, 64, 2);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 6); disposables.push(t);
    radMat = new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.55, metalness: 0.6, bumpMap: t, bumpScale: 2, side: THREE.DoubleSide }); disposables.push(radMat); }
  const body = parts.get('body');
  const cavity = (name, min, max, mat = cavMat, seg0 = null) => {
    const sz = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    const seg = seg0 || sz.map((s) => Math.max(1, Math.ceil(s / 0.3)));
    const g = new THREE.BoxGeometry(sz[0], sz[1], sz[2], seg[0], seg[1], seg[2]);
    g.translate((min[0] + max[0]) / 2 - body.pivot.x, (min[1] + max[1]) / 2 - body.pivot.y, (min[2] + max[2]) / 2 - body.pivot.z);
    const pos = g.getAttribute('position'); pos.setUsage(THREE.DynamicDrawUsage);
    const mesh = new THREE.Mesh(g, mat); mesh.name = 'cavity_' + name; mesh.frustumCulled = false; body.node.add(mesh);
    const restC = new Float32Array(pos.array.length);
    for (let i = 0; i < restC.length; i += 3) { restC[i] = pos.array[i] + body.pivot.x; restC[i + 1] = pos.array[i + 1] + body.pivot.y; restC[i + 2] = pos.array[i + 2] + body.pivot.z; }
    body.meshes.push({ mesh, restC, restLocal: new Float32Array(pos.array), disp: new Float32Array(pos.array.length), isPaint: false, matName: 'cavity', solver: null, clampable: null, dirty: false, maxDisp: 0, maxAt: [0, 0, 0], cavity: true });
    disposables.push(g);
  };
  if (body) {
    for (const [n, p] of parts) {
      const b = p.bounds; if (!b || b.isEmpty()) continue;
      const halfBody = body.bounds.max.x;
      if (key === 'hero_v2' && (n === 'hood' || n === 'trunk')) { /* W1 item 3: the body mesh has a real engine bay (bay) and trunk floor; no box shows through the skin */ }
      else if (n === 'hood' || n === 'trunk') cavity(n, [b.min.x + 0.15, b.min.y - 0.5, b.min.z + 0.15], [b.max.x - 0.15, b.min.y - 0.05, b.max.z - 0.1]);
      else if (/^bumper_/.test(n)) {
        const front = n === 'bumper_F', zFace = front ? b.min.z : b.max.z;
        if (key !== 'hero_v2') cavity(n, [b.min.x + 0.28, b.min.y + 0.12, front ? zFace + 0.14 : zFace - 0.42], [b.max.x - 0.28, b.max.y - 0.14, front ? zFace + 0.42 : zFace - 0.14]);
        // the crash beam: grey steel across the whole width, at the bumper's mid height, just inside the cavity's face
        const my = (b.min.y + b.max.y) / 2, bz0 = front ? zFace + 0.16 : zFace - 0.24, bz1 = front ? zFace + 0.24 : zFace - 0.16;
        cavity(n + '_beam', [b.min.x + 0.22, my - 0.07, bz0], [b.max.x - 0.22, my + 0.07, bz1], beamMat, [4, 1, 1]);
        // the radiator face behind the front bumper: dark grey with horizontal fins
        if (front) cavity(n + '_radiator', [-0.42, b.min.y + 0.16, zFace + 0.30], [0.42, b.max.y + 0.08, zFace + 0.36], radMat, [3, 2, 1]);
      } else if (/^door_/.test(n)) {
        const s = Math.sign((b.min.x + b.max.x) / 2), xo = Math.min(Math.max(Math.abs(b.min.x), Math.abs(b.max.x)), halfBody) - 0.10;
        const xa = s * xo, xb = s * (xo - 0.12);
        if (key !== 'hero_v2') cavity(n, [Math.min(xa, xb), b.min.y + 0.10, b.min.z + 0.10], [Math.max(xa, xb), b.min.y + 0.55 * (b.max.y - b.min.y), b.max.z - 0.10]);   // below the beltline
      }
    }
  }
  // glass is hung under its door when a pane lies along one (it swings and tears with it)
  for (const [n, p] of parts) {
    const m = /^glass_([FR][LR])$/.exec(n); const door = m && parts.get('door_' + m[1]);
    if (!door) continue;
    const gb = p.bounds, db = door.bounds;
    const along = Math.min(gb.max.z, db.max.z) - Math.max(gb.min.z, db.min.z);
    if (along >= 0.8 * (gb.max.z - gb.min.z)) { door.node.attach(p.node); p.parentPart = door; }
  }
  return { root, parts, wheels, spec, key, bbox, hero, disposables };
}

// ---- traffic: one merged vehicle of 1 to 3 draw calls (paint, dark, glass), dented coarsely on the merged paint mesh when hit ----
const DROP_MATS = /^(interior|underbody|plate|honeycomb|gap|well)$/;     // never seen at highway distances
const DARK = { tire: 0x1b1b1c, trim_matte: 0x2a2d30, trim_gloss: 0x2a2d30, lights: 0xc9402a, carbon: 0x2a2d30 };
/**
 * P2b: the box truck's rear, the most seen surface of the first five seconds. Geometry only (no texture), all in the merged vehicle's three draw
 * calls: a roll-up door of horizontal ribs in a dark frame, two red and two amber tail lights, a steel underride bar at 0.55 m with dark struts,
 * a dark chassis with its rear axle under the box, Body #E6E6E2 (the box above).
 * Frame: the rear face of the box is at z = 4.6, the ground at y = -radius.
 */
const TRUCK = { zRear: 4.6, yBottom: 0.1 };
function addTruckRear(groups, model) {
  const col = new THREE.Color(), ground = -model.spec.radius, zr = TRUCK.zRear;
  const add = (w, h, d, cx, cy, cz, hex, into = groups.dark) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.deleteAttribute('uv'); g.translate(cx, cy, cz);
    col.setHex(hex); const n = g.getAttribute('position').count, ca = new Float32Array(n * 3);   // setHex already converts sRGB to the working (linear) space
    for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); into.push(g);
  };
  // roll-up door: a dark frame around an opening 1.9 m wide, 1.76 m tall, and 12 ribs across it
  const yLo = 0.55, yHi = 2.31, xo = 0.95, ft = 0.07;
  add(2 * xo + 2 * ft, ft, 0.05, 0, yHi + ft / 2, zr + 0.025, 0x4a4d50); add(2 * xo + 2 * ft, ft, 0.05, 0, yLo - ft / 2, zr + 0.025, 0x4a4d50);
  add(ft, yHi - yLo, 0.05, -(xo + ft / 2), (yHi + yLo) / 2, zr + 0.025, 0x4a4d50); add(ft, yHi - yLo, 0.05, xo + ft / 2, (yHi + yLo) / 2, zr + 0.025, 0x4a4d50);
  const ribs = 12, rh = (yHi - yLo) / ribs;
  for (let i = 0; i < ribs; i++) { add(2 * xo, 0.05, 0.035, 0, yLo + rh * (i + 0.5), zr + 0.02, 0xa3a5a2); add(2 * xo, 0.012, 0.025, 0, yLo + rh * i + 0.006, zr + 0.015, 0x6d7073); }
  add(0.5, 0.05, 0.07, 0, yLo + 0.16, zr + 0.06, 0x2a2d30);                                   // the door's handle bar
  // tail lights beside the frame: red below, amber above, both sides
  for (const sx of [-1, 1]) { add(0.1, 0.36, 0.05, sx * 1.095, 0.95, zr + 0.025, 0xd12a22); add(0.1, 0.16, 0.05, sx * 1.095, 1.28, zr + 0.025, 0xf0a020); }
  // the underride guard: a steel bar at 0.55 m above the road, on dark struts, over a dark chassis with the rear axle
  const yBar = ground + 0.55;
  add(2.1, 0.11, 0.1, 0, yBar, zr + 0.15, 0x9a9c9e);
  for (const sx of [-1, 1]) add(0.07, 0.11, 0.62, sx * 0.78, yBar - 0.0, zr - 0.16, 0x2a2d30);
  for (const sx of [-1, 1]) { add(0.12, 0.14, 4.4, sx * 0.55, -0.04, 2.4, 0x1a1b1d); add(0.07, 0.3, 0.1, sx * 0.78, yBar - 0.17, zr + 0.12, 0x2a2d30); }
  add(1.5, 0.1, 0.12, 0, -0.04, 3.9, 0x1a1b1d); add(1.5, 0.1, 0.12, 0, -0.04, 1.2, 0x1a1b1d);
  const hubZ = model.wheels[2].pivot.position.z; add(1.56, 0.1, 0.1, 0, 0, hubZ, 0x1a1b1d);   // the rear axle
  // no contact-shadow sheet: a lit translucent sheet read as a LIGHT grey rectangle on the road; the sun's shadow already grounds the truck
}
function mergeTraffic(model, kind, paintHex) {
  const root = model.root; root.updateMatrixWorld(true);
  const groups = { paint: [], dark: [], glass: [] };
  const col = new THREE.Color();
  const cabHex = kind === 'boxtruck' ? 0x2d5c9e : paintHex;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const nm = o.material.name;
    if (DROP_MATS.test(nm)) return;
    if (o.name.startsWith('tire') || o.name.startsWith('caliper')) return;   // wheels become 12-sided cylinders below
    let g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (nm === 'paint') { groups.paint.push(g); return; }
    if (/glass|lens/.test(nm)) { groups.glass.push(g); return; }
    const isWheel = o.name.startsWith('tire') || o.name.startsWith('caliper'); g.userData.wheel = isWheel;
    const c = isWheel ? 0x1b1b1c : (DARK[nm] ?? 0x2a2d30);
    col.setHex(c).convertSRGBToLinear();
    const n = g.getAttribute('position').count, ca = new Float32Array(n * 3); for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); groups.dark.push(g);
  });
  for (const w of model.wheels) {   // a plain tyre and a lighter hub: far cheaper than the hero's wheel mesh, the same size
    const g = new THREE.CylinderGeometry(model.spec.radius, model.spec.radius, model.spec.width, 12, 1).rotateZ(Math.PI / 2).toNonIndexed();
    g.deleteAttribute('uv'); g.translate(w.pivot.position.x, w.pivot.position.y, w.pivot.position.z); g.userData.wheel = true;
    const n = g.getAttribute('position').count, ca = new Float32Array(n * 3); col.setHex(0x1b1b1c).convertSRGBToLinear(); for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(ca, 3)); groups.dark.push(g);
  }
  if (kind === 'boxtruck') {   // cut the pickup behind its cab and bolt on a plain box body (cab = the Bokaroo's, in the cab blue)
    const zCut = -0.1;
    const cut = (g) => {
      if (g.userData.wheel) return g;
      const P = g.getAttribute('position'), N = g.getAttribute('normal'), C = g.getAttribute('color'), pa = [], na = [], ca = [];
      for (let t = 0; t < P.count; t += 3) { const cz = (P.getZ(t) + P.getZ(t + 1) + P.getZ(t + 2)) / 3; if (cz > zCut) continue; for (let v = 0; v < 3; v++) { pa.push(P.getX(t + v), P.getY(t + v), P.getZ(t + v)); na.push(N.getX(t + v), N.getY(t + v), N.getZ(t + v)); if (C) ca.push(C.getX(t + v), C.getY(t + v), C.getZ(t + v)); } }
      const o = new THREE.BufferGeometry(); o.setAttribute('position', new THREE.Float32BufferAttribute(pa, 3)); o.setAttribute('normal', new THREE.Float32BufferAttribute(na, 3)); if (C) o.setAttribute('color', new THREE.Float32BufferAttribute(ca, 3)); return o;
    };
    for (const k of ['paint', 'glass', 'dark']) groups[k] = groups[k].map(cut).filter((g) => g.getAttribute('position').count > 0);
    const box = new THREE.BoxGeometry(2.3, 2.5, 4.7).toNonIndexed(); box.translate(0, 1.35, 2.25); box.deleteAttribute('uv');
    col.setHex(0xe6e6e2); const n = box.getAttribute('position').count, ca = new Float32Array(n * 3); for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; } box.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    groups.dark.push(box);
    addTruckRear(groups, model);
  }
  const mk = (arr) => { if (!arr.length) return null; const aligned = arr.map((g) => { const h = g.getAttribute('color'); if (!h && arr.some((x) => x.getAttribute('color'))) { const n = g.getAttribute('position').count; g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3)); } return g; }); return mergeGeometries(aligned, false); };
  const wrapper = new THREE.Group();
  const meshes = {};
  const paintG = mk(groups.paint), darkG = mk(groups.dark), glassG = mk(groups.glass);
  const all = new THREE.Box3(); for (const g of [paintG, darkG, glassG]) if (g) { g.computeBoundingBox(); all.union(g.boundingBox); }
  const ctr = all.getCenter(new THREE.Vector3()), half = all.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const inner = new THREE.Group(); inner.position.copy(ctr).negate(); wrapper.add(inner);
  if (paintG) { const m = model.root.getObjectByProperty('isMesh', true); const pm = new THREE.MeshStandardMaterial({ color: cabHex, roughness: 0.4, metalness: 0.1 }); const mesh = new THREE.Mesh(paintG, pm); mesh.castShadow = true; inner.add(mesh); meshes.paint = mesh; }
  if (darkG) { const mesh = new THREE.Mesh(darkG, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })); inner.add(mesh); meshes.dark = mesh; }
  if (glassG) { const mesh = new THREE.Mesh(glassG, new THREE.MeshStandardMaterial({ color: 0x1e2a33, roughness: 0.1, transparent: true, opacity: 0.55, depthWrite: false })); inner.add(mesh); meshes.glass = mesh; }
  if (meshes.paint) { const pg = meshes.paint.geometry; pg.userData.rest = new Float32Array(pg.getAttribute('position').array); pg.userData.disp = new Float32Array(pg.userData.rest.length); pg.getAttribute('position').setUsage(THREE.DynamicDrawUsage); }
  return { object3d: wrapper, half: [half.x, half.y, half.z], center: ctr, meshes, inner };
}
/** A coarse dent on the merged paint mesh: the same cosine dent as the hero's, by the hit's delta-V. */
export function coarseDent(veh, hit, isA, dVkmh) {
  const pm = veh.meshes.paint; if (!pm) return;
  const C = crushDepthM(dVkmh, 0.5); if (C <= 0) return;
  veh.object3d.updateMatrixWorld(true);
  const inv = veh.object3d.matrixWorld.clone().invert();
  const pt = new THREE.Vector3(...hit.point).applyMatrix4(inv).add(veh.inner.position.clone().negate());
  const n = new THREE.Vector3(...hit.normal).transformDirection(inv); if (!isA) n.negate();   // from this vehicle toward the other
  const dir = n.clone().negate();                                  // the push, into the vehicle
  const crash = { R: dentRadius(C) + 0.2, sources: [[pt.x, pt.y, pt.z]], dir: [dir.x, dir.y, dir.z], axial: false, seed: 7, wide: false };
  const g = pm.geometry, r = g.userData.rest, d = g.userData.disp, pos = g.getAttribute('position'), o = [0, 0, 0];
  for (let i = 0; i < r.length; i += 3) {
    dentDisp(o, r[i], r[i + 1], r[i + 2], crash, C, { fold: null, noise: false });
    if (o[0] || o[1] || o[2]) { d[i] += o[0]; d[i + 1] += o[1]; d[i + 2] += o[2]; pos.array[i] = r[i] + d[i]; pos.array[i + 1] = r[i + 1] + d[i + 1]; pos.array[i + 2] = r[i + 2] + d[i + 2]; }
  }
  pos.needsUpdate = true; g.computeVertexNormals();
}

export async function loadCarFamily() {
  const [saloon, pickup, goblin, hero_v2] = await Promise.all([loadTemplate('saloon'), loadTemplate('pickup'), loadTemplate('goblin'), loadTemplate('hero_v2')]);
  const tmpl = { saloon, pickup, goblin, hero_v2 };
  return {
    makeHero({ seed = 1, model: which = 'hero_v2' } = {}) {   // W1: hero_v2 everywhere the hero appears; 'saloon' (the Thunderbolt) stays as a fallback, never loaded by default
      const model = which === 'saloon' ? buildModel('saloon', tmpl.saloon, { hero: true, paint: 0xf4f5f2 }) : buildModel('hero_v2', tmpl.hero_v2, { hero: true });
      return new Car(model, { id: 'hero', kind: 'hero', mass: BODY.heroMass, seed });
    },
    /** One merged vehicle (1 to 3 draw calls), origin at its box centre; returns { object3d, half, mass, car:null, onHit }. */
    makeTraffic(kind, paintHex = 0xb8322c) {
      const key = kind === 'goblin' ? 'goblin' : kind === 'pickup' || kind === 'boxtruck' ? 'pickup' : 'saloon';
      const model = buildModel(key, tmpl[key], { hero: false, paint: typeof paintHex === 'string' ? parseInt(paintHex.replace('#', ''), 16) : paintHex });
      if (kind === 'boxtruck') { model.wheels[2].pivot.position.z += 2.1; model.wheels[3].pivot.position.z += 2.1; }   // a longer chassis: the rear axle moves back
      const veh = mergeTraffic(model, kind, typeof paintHex === 'string' ? parseInt(paintHex.replace('#', ''), 16) : paintHex);
      const mass = kind === 'boxtruck' ? BODY.boxTruckMass : SPECS[key].mass;
      for (const d of model.disposables) d.dispose?.();
      const onHit = (hit, isA, dV) => coarseDent(veh, hit, isA, dV);
      veh.object3d.userData.onHit = onHit;                           // the physics adapter picks it up
      return { object3d: veh.object3d, half: veh.half, mass, car: null, kind, onHit };
    },
    SPECS,
  };
}
