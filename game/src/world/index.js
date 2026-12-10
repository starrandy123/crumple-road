// THE WORLD (P3): a four-lane highway along -Z streamed in 200 m chunks, rolling low-poly hills, instanced trees, haze, a high sun.
// Forward is -Z, right is +X. `rebase(dz)` shifts everything by dz along Z (the origin rebase every 2 km).
import * as THREE from 'three';
import { makeHeightFn, buildTerrain, CHUNK } from './terrain.js';
import { buildRoad, buildRails, roadColliders } from './road.js';
import { buildTrees, treeMaterial } from './trees.js';
import { buildHills } from './hills.js';
import { makeSky } from './sky.js';
import { HEX } from './palette.js';

const SUN_I = 3.6, HEMI_I = 0.42, HEX_HEMI_SKY = '#DADDDF';
const AHEAD = 5, BEHIND = 1; // chunks kept ahead of / behind the player's chunk (6 x 200 = 1.2 km ahead; fog ends at 900 m)

export async function createWorld({ scene, renderer, seed = 1, phone = false }) {
  const height = makeHeightFn(seed);
  let shift = 0;                                  // local z = global z + shift
  const chunks = new Map();                       // k -> { group, geos, colliders:[{id,...}] }
  let nextId = 1;
  const addCbs = [], removeCbs = [];
  const live = new Map();                         // collider id -> collider

  // light and atmosphere
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.28;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  scene.fog = new THREE.Fog(HEX.haze, 120, 900);
  scene.background = new THREE.Color(HEX.haze);
  const sunDir = new THREE.Vector3(0.5, 0.82, 0.45).normalize(); // 55 deg up, behind-right of the driving direction
  const sun = new THREE.DirectionalLight(HEX.sun, SUN_I);
  const SH = phone ? 1024 : 2048;
  sun.castShadow = true; sun.shadow.mapSize.set(SH, SH);
  const sc = sun.shadow.camera; sc.left = -15; sc.right = 15; sc.top = 15; sc.bottom = -15; sc.near = 1; sc.far = 140;
  sun.shadow.radius = 3; sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);
  scene.add(new THREE.HemisphereLight(HEX_HEMI_SKY, HEX.hemiGround, HEMI_I));
  const { dome, envMap, envSize } = makeSky(renderer, sunDir);
  scene.add(dome);   // no scene.environment: lit ground and trees take sun + hemisphere only; steel and the cars' paint take world.envMap
  let shadowTarget = null;
  const _p = new THREE.Vector3();

  const roadMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  roadMat.envMapIntensity = 0; roadMat.polygonOffset = true; roadMat.polygonOffsetFactor = -1; roadMat.polygonOffsetUnits = -1;

  const railMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6, envMapIntensity: 1.0 });
  railMat.envMap = envMap;
  const hills = buildHills(height); scene.add(hills);
  function addChunk(k) {
    const z0 = -k * CHUNK;                        // global z of the chunk's start
    const group = new THREE.Group(); group.position.z = z0 + shift; group.name = 'chunk' + k;
    const m = buildRoad(z0), t = buildTerrain(height, z0, seed);       // road + land in ONE mesh: one draw call a chunk
    for (const k of ['p', 'n', 'c']) m[k].push(...t[k]);
    const land = new THREE.Mesh(m.geometry(), roadMat); land.receiveShadow = true; land.castShadow = true;
    group.add(land);
    const rails = new THREE.Mesh(buildRails(z0).geometry(), railMat); rails.castShadow = true; rails.receiveShadow = true;
    const trees = new THREE.Mesh(buildTrees(height, z0, seed), treeMaterial);
    group.add(rails, trees);
    scene.add(group);
    const cols = roadColliders().map(c => {
      const o = { id: nextId++, center: [c.center[0], c.center[1], c.center[2] + z0 + shift], half: c.half, quat: c.quat, kind: c.kind };
      live.set(o.id, o); return o;
    });
    chunks.set(k, { group, cols });
    for (const o of cols) for (const cb of addCbs) cb(o);
  }
  function dropChunk(k) {
    const ch = chunks.get(k); scene.remove(ch.group);
    ch.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    for (const o of ch.cols) { live.delete(o.id); for (const cb of removeCbs) cb(o); }
    chunks.delete(k);
  }
  function update(playerPos, { all = false } = {}) {
    const gz = playerPos.z - shift;
    const k0 = Math.max(0, Math.floor(-gz / CHUNK));
    for (const k of [...chunks.keys()]) if (k < k0 - BEHIND || k > k0 + AHEAD + 2) dropChunk(k);
    let built = 0;
    for (let k = Math.max(0, k0 - BEHIND); k <= k0 + AHEAD; k++) if (!chunks.has(k)) { addChunk(k); if (!all && ++built >= 1) break; } // one new chunk per frame when streaming
    hills.position.set(playerPos.x * 0.9, 0, playerPos.z * 0.9);
    if (shadowTarget) followSun();
  }
  function followSun() {
    shadowTarget.getWorldPosition(_p);
    // snap to the shadow texel grid in light space so shadows do not swim
    const l = sunDir, r = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), l).normalize(), u = new THREE.Vector3().crossVectors(l, r);
    const tex = 30 / SH, a = _p.dot(r), b = _p.dot(u);
    _p.addScaledVector(r, Math.round(a / tex) * tex - a).addScaledVector(u, Math.round(b / tex) * tex - b);
    sun.target.position.copy(_p); sun.position.copy(_p).addScaledVector(sunDir, 70);
    sun.target.updateMatrixWorld();
  }
  function setShadowTarget(o) { shadowTarget = o; followSun(); }
  function rebase(dz) {
    shift += dz;
    for (const ch of chunks.values()) ch.group.position.z += dz;
    for (const o of live.values()) o.center[2] += dz;
    if (shadowTarget) followSun();
  }
  function firstShotCamera(impactZ = -100, { aspect = 1080 / 1920 } = {}) {
    // DESIGN 2 (settled): x = 15.5 just outside the rail, y = 1.2, z = impact + 1.5, aimed at (5.4, 0.9, impact + 1), vertical FOV 50. impactZ is local.
    const cam = new THREE.PerspectiveCamera(50, aspect, 0.1, 1600);
    cam.position.set(15.5, 1.2, impactZ + 1.5); cam.lookAt(5.4, 0.9, impactZ + 1.0); cam.updateMatrixWorld(true);
    return cam;
  }
  function firstShotAim(impactZ = -100, t01 = 1, out = new THREE.Vector3()) {   // the pan: (5.4, 1.0, impact + 40) at 0 -> (5.4, 0.9, impact + 1) at 1, smoothstep
    const t = Math.min(1, Math.max(0, t01)), k = t * t * (3 - 2 * t);
    return out.set(5.4, 1.0 + (0.9 - 1.0) * k, impactZ + 40 + (1.0 - 40) * k);
  }

  update(new THREE.Vector3(0, 0, -100 + shift), { all: true });
  return {
    update, rebase, setShadowTarget, firstShotCamera, firstShotAim, sun, envMap, envSize: envSize, height, get shift() { return shift; },
    chunkCount: () => chunks.size,
    colliders: {
      onAdd(cb) { addCbs.push(cb); for (const o of live.values()) cb(o); },
      onRemove(cb) { removeCbs.push(cb); },
      list() { return [...live.values()]; },
    },
  };
}
