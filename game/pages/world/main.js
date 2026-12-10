// World test page. ?view=first5|chase|wide  or  ?test=r11   (P3). Uses P2's real car modules when they exist, else tests/world/stub_car.js.
import * as THREE from 'three';
import { createWorld } from '/src/world/index.js';
import { createTraffic } from '/src/traffic/index.js';
const Q = new URLSearchParams(location.search);
const view = Q.get('view') || 'first5', test = Q.get('test'), seed = +(Q.get('seed') || 1);
const CAR = '/src/car/';
async function loadCar() {
  try {
    if (Q.get('real') !== '1') throw new Error('stand-ins by default; ?real=1 uses P2 modules');
    const [m, p] = await Promise.all([import(/* @vite-ignore */ CAR + 'models.js'), import(/* @vite-ignore */ CAR + 'physics.js')]);
    return { family: await m.loadCarFamily(), phys: await p.createPhysics({ seed }), real: true };
  } catch (e) {
    const s = await import(/* @vite-ignore */ '/@fs' + Q.get('stub'));
    return { family: await s.loadCarFamily(), phys: await s.createPhysics({ seed }), real: false };
  }
}
const W = innerWidth, H = innerHeight;
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(1); renderer.setSize(W, H);
const scene = new THREE.Scene();
const { family, phys, real } = await loadCar();
const world = await createWorld({ scene, renderer, seed, phone: true });
world.colliders.onAdd(c => phys.addStaticBox(c)); world.colliders.onRemove(c => phys.removeBody(c.id));
const traffic = createTraffic({ scene, phys, family, seed });
const kmh = v => v / 3.6;

async function run() {
  if (test === 'r11') return r11();
  // simulate hero 120 km/h in the right-centre lane for 12 s so traffic and chunks are streaming
  const hero = family.makeHero(); scene.add(hero.object3d);
  const pos = new THREE.Vector3(1.8, hero.half[1], -100);
  const dt = 1 / 60;
  for (let i = 0; i < 60 * 12; i++) { pos.z -= kmh(120) * dt; traffic.update(dt, pos.z); phys.step(); world.update(pos, { all: true }); }
  hero.object3d.position.copy(pos); world.setShadowTarget(hero.object3d);
  let cam;
  if (view === 'first5') {
    // truck stand-in in the right lane, sedan stand-in behind it (from the camera's side, farther back up the road)
    while (traffic.vehicles.length) traffic.vehicles.pop().object3d.removeFromParent();
    const t = family.makeTraffic('boxtruck', '#E6E6E2'), s = family.makeTraffic('saloon', '#F4F5F2');
    const impact = pos.z;   // the truck's tail and the sedan's nose meet here
    t.object3d.position.set(5.4, t.half[1], impact - 4.0); s.object3d.position.set(5.4, s.half[1], impact + 2.3);
    hero.object3d.removeFromParent(); scene.add(t.object3d, s.object3d);
    cam = world.firstShotCamera(impact, { aspect: W / H });
    world.setShadowTarget(t.object3d);
  } else {
    cam = new THREE.PerspectiveCamera(view === 'wide' ? 50 : 62, W / H, 0.1, 1600);
    cam.position.set(1.8, 2.7, pos.z + 7.5); cam.lookAt(1.8, 1.2, pos.z - 30);
  }
  scene.updateMatrixWorld(true);
  let pixels = null;
  if (view === 'chase') pixels = measure(cam, pos);
  renderer.render(scene, cam); renderer.render(scene, cam);
  const hid = scene.children.filter(c => !c.isLight && !(c.name || '').startsWith('chunk') && !(c.material && c.material.type === 'ShaderMaterial') && c.visible);
  hid.forEach(c => c.visible = false); renderer.render(scene, cam);
  const worldOnly = { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
  hid.forEach(c => c.visible = true); renderer.render(scene, cam);
  window.__SHOT = { pixels, worldOnly, view, real, info: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures },
    gpu: gpuEstimate(), chunks: world.chunkCount(), vehicles: traffic.vehicles.length };
}
function px(cam, p) {
  renderer.render(scene, cam);
  const v = p.clone().project(cam), x = Math.round((v.x * 0.5 + 0.5) * W), y = Math.round((1 - (v.y * 0.5 + 0.5)) * H);
  const gl = renderer.getContext(), a = new Uint8Array(4); gl.readPixels(x, H - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, a);
  return { rgb: [a[0], a[1], a[2]], at: [x, y], spread: Math.max(a[0], a[1], a[2]) - Math.min(a[0], a[1], a[2]) };
}
function measure(chaseCam, pos) {
  const out = {};
  const hid = scene.children.filter(c => !c.isLight && !(c.name || '').startsWith('chunk') && !(c.material && c.material.type === 'ShaderMaterial') && c.visible);
  hid.forEach(c => c.visible = false);   // no car in the way of the pixel
  out.asphaltLit = px(chaseCam, new THREE.Vector3(-1.8, 0, pos.z - 9));   // oncoming lane's unworn middle, sunlit, ahead
  hid.forEach(c => c.visible = true);
  // a white box standing alone on the grass: its sunlit face (+Z, toward the sun) and its shaded face (-X, away from it)
  const bx = 40, bz = pos.z + 30;
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.45, 4.6), new THREE.MeshStandardMaterial({ color: '#F4F5F2', roughness: 0.35, metalness: 0.1 }));
  box.position.set(bx, 0.725, bz); scene.add(box);
  const mc = new THREE.PerspectiveCamera(50, W / H, 0.1, 400); mc.position.set(bx - 7, 1.6, bz + 8); mc.lookAt(bx, 0.7, bz); mc.updateMatrixWorld(true);
  out.boxSunlitFace = px(mc, new THREE.Vector3(bx, 0.725, bz + 2.3));
  out.boxShadedFace = px(mc, new THREE.Vector3(bx - 0.9, 0.725, bz));
  scene.remove(box);
  return out;
}
// GPU memory estimate: geometry buffers + textures that exist (shadow map, PMREM env) + the drawing surface (colour + depth, x4 samples when antialiased).
function gpuEstimate(w = W, h = H, dpr = 1) {
  const seen = new Set(); let geo = 0;
  scene.traverse(o => { const g = o.geometry; if (!g || seen.has(g)) return; seen.add(g);
    for (const a of Object.values(g.attributes)) geo += a.array.byteLength; if (g.index) geo += g.index.array.byteLength; if (o.isInstancedMesh) geo += o.instanceMatrix.array.byteLength + (o.instanceColor ? o.instanceColor.array.byteLength : 0); });
  const shadow = world.sun.shadow.mapSize.x * world.sun.shadow.mapSize.y * 4;           // depth map
  const pmrem = world.envSize[0] * world.envSize[1] * 4 * 1.34;
  const surf = Math.round(w * dpr) * Math.round(h * dpr) * 4 * (2 + 2 * 4);               // colour+depth, plus 4x MSAA copies
  const MB = x => +(x / 1048576).toFixed(2);
  return { geometryMB: MB(geo), shadowMapMB: MB(shadow), envMapMB: MB(pmrem), surfaceMB: MB(surf), totalMB: MB(geo + shadow + pmrem + surf), assumes: `${w}x${h} at ratio ${dpr}` };
}
async function r11() {
  const dt = 1 / 60, pos = new THREE.Vector3(1.8, 1, -100), out = { seconds: [], spawns: [] };
  const kmhHero = 100; const prev = new Map(); const laneSpeeds = [[], [], [], []]; const counts = [];
  let hitDone = false, hitInfo = null;
  for (let s = 0; s < 60; s++) {
    for (let i = 0; i < 60; i++) { pos.z -= kmh(kmhHero) * dt; traffic.update(dt, pos.z); phys.step(); world.update(pos, { all: true }); }
    // measure from position changes between 1 s readings
    const now = new Map(); let ahead = 0;
    for (const v of traffic.vehicles) {
      now.set(v.id, v.pos.z);
      if (prev.has(v.id) && !v.dynamic) laneSpeeds[v.lane].push(Math.abs(v.pos.z - prev.get(v.id)) * 3.6);
      const d = pos.z - v.pos.z; if (d > 0 && d <= 300) ahead++;
    }
    prev.clear(); for (const [k, z] of now) prev.set(k, z);
    counts.push(ahead);
    if (s === 20 && !hitDone) { // a hit: the physics side makes one dynamic; traffic must stop posing it
      const v = traffic.vehicles.find(v => v.lane === 3 && pos.z - v.pos.z > 40 && pos.z - v.pos.z < 200) || traffic.vehicles[0];
      const before = v.pos.z; v.handle.hit ? v.handle.hit(-6) : null; v.handle.isDynamic = true;
      for (let i = 0; i < 60; i++) { traffic.update(dt, pos.z); phys.step(); }
      const moved = Math.abs(v.object3d.position.z - before); const nominal = kmh(80) * 1;
      prev.clear(); hitInfo = { becameDynamic: v.dynamic === true, movedM: +moved.toFixed(2), laneKeepM: +nominal.toFixed(2), slowedBelowLane: moved < nominal * 0.8 }; hitDone = true;
    }
  }
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
  const spd = laneSpeeds.map(a => ({ n: a.length, mean: +avg(a).toFixed(1), min: +Math.min(...a).toFixed(1), max: +Math.max(...a).toFixed(1) }));
  const minSpawn = traffic.spawnLog.length ? Math.min(...traffic.spawnLog) : null;
  window.__R11 = { real, spd, counts, countMin: Math.min(...counts), countMax: Math.max(...counts), spawns: traffic.spawnLog.length, minSpawnDistM: minSpawn, hitInfo };
}
await run(); window.__READY = true;
