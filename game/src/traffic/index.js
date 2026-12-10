// TRAFFIC (P3): cars, a pickup and a box truck driving their lanes at steady speeds, kinematic until hit (then Jolt owns them).
// Lanes (DESIGN 6): x = -5.4, -1.8 oncoming (+Z), +1.8, +5.4 our direction (-Z). Forward is -Z.
import * as THREE from 'three';
import { mulberry32 } from '../world/mesher.js';

const LANES = [
  { x: -5.4, dir: +1, kmh: 87, kinds: ['saloon', 'goblin', 'pickup', 'saloon'] },
  { x: -1.8, dir: +1, kmh: 92, kinds: ['goblin', 'saloon', 'pickup', 'goblin'] },
  { x: 1.8, dir: -1, kmh: 95, kinds: ['saloon', 'goblin', 'saloon', 'pickup'] },
  { x: 5.4, dir: -1, kmh: 80, kinds: ['boxtruck', 'pickup', 'saloon', 'boxtruck', 'goblin'] },
];
export const PAINTS = ['#B8322C', '#2D5C9E', '#E0B23C', '#2F5D4A', '#868C92', '#222427']; // never white (the hero)
export const SPAWN_DIST = 340;       // new vehicles appear this far ahead, never closer than 300 m
export const FILL_NEAR = 70;         // the first car of a lane at the start is at least this far from the player
const GAP = [64, 90];               // metres between consecutive vehicles of a lane (about 14 within 300 m ahead)
const BEHIND_DROP = 160;
const DRAW_DIST = 260;               // vehicles farther than this are not drawn (still simulated)

export function createTraffic({ scene, phys, family, seed = 1 }) {
  let rnd = mulberry32(seed), nextId = 1, lastPlayerZ = 0;
  const vehicles = [], nextGap = [80, 80, 80, 80];
  const spawnLog = [];               // distance ahead of the player at each spawn after reset (test reads it)
  const q0 = new THREE.Quaternion(), qPi = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);

  function make(laneIdx, z) {
    const L = LANES[laneIdx];
    const kind = L.kinds[Math.floor(rnd() * L.kinds.length)];
    const paint = PAINTS[Math.floor(rnd() * PAINTS.length)];
    const car = family.makeTraffic(kind, paint);
    scene.add(car.object3d);
    const handle = phys.addKinematicVehicle({ object3d: car.object3d, half: car.half, mass: car.mass, kind });
    const v = { id: nextId++, kind, lane: laneIdx, speedKmh: L.kmh, handle, half: car.half, object3d: car.object3d,
      pos: new THREE.Vector3(L.x, car.half[1], z), quat: L.dir > 0 ? qPi : q0, dynamic: false };
    handle.setPose(v.pos, v.quat);
    vehicles.push(v); return v;
  }
  function gapOf() { return GAP[0] + rnd() * (GAP[1] - GAP[0]); }
  function laneFarthest(i, pz) { // distance ahead of the player of the lane's farthest vehicle
    let d = -Infinity; for (const v of vehicles) if (v.lane === i) d = Math.max(d, -(v.pos.z - pz)); return d;
  }
  function remove(v) {
    scene.remove(v.object3d);
    phys.removeBody(v.handle);
    vehicles.splice(vehicles.indexOf(v), 1);
  }
  function reset(s = seed, playerZ = lastPlayerZ) {
    while (vehicles.length) remove(vehicles[0]);
    rnd = mulberry32(s); spawnLog.length = 0; for (let i = 0; i < 4; i++) nextGap[i] = gapOf(); lastPlayerZ = playerZ;
    for (let i = 0; i < LANES.length; i++) {
      let d = 30 + rnd() * 30;
      // the player's own lane (index 2) keeps a longer clear run at the start (the hero is not placed in a crash)
      if (i === 2) d = FILL_NEAR + 25 + rnd() * 20;
      while (d < SPAWN_DIST) { make(i, playerZ - d); d += gapOf(); }
    }
  }
  function update(dt, playerZ) {
    lastPlayerZ = playerZ;
    for (const v of [...vehicles]) {
      const L = LANES[v.lane];
      if (!v.handle.isDynamic) {
        v.pos.z += L.dir * (v.speedKmh / 3.6) * dt;
        v.handle.setPose(v.pos, v.quat);
      } else {
        v.dynamic = true;                       // Jolt owns it now; it keeps going wherever physics sends it
        v.object3d.getWorldPosition(v.pos);
      }
      v.object3d.visible = Math.abs(v.pos.z - playerZ) <= DRAW_DIST;   // beyond this they are a few pixels in haze: save the draw calls
      if (v.pos.z - playerZ > BEHIND_DROP || playerZ - v.pos.z > SPAWN_DIST + 400) remove(v);
    }
    for (let i = 0; i < LANES.length; i++) {
      const far = laneFarthest(i, playerZ);
      if (far === -Infinity || far + nextGap[i] <= SPAWN_DIST) { make(i, playerZ - SPAWN_DIST); spawnLog.push(SPAWN_DIST); nextGap[i] = gapOf(); }
    }
  }
  function rebase(dz) { for (const v of vehicles) { v.pos.z += dz; if (!v.handle.isDynamic) v.handle.setPose(v.pos, v.quat); } lastPlayerZ += dz; }
  reset(seed, 0);
  return { update, reset, rebase, vehicles, spawnLog, lanes: LANES };
}
