// THE WRECK CAMERA (DESIGN_V2 4.4), exactly: under 5 km/h for 1 s after a hit over dV 30, the camera eases over 0.8 s to 4.5 m from the most damaged side, 1.2 m up,
// and orbits at 8 degrees a second; gas brings the chase camera back; a ray keeps it out of walls. The follow smoothing (a lerp of the camera toward its target at the frame's delta) is racing-game's
// (MIT, src/models/vehicle/Vehicle.tsx `defaultCamera.position.lerp(v, delta)`), see tyrefx.js and vendor/racing-game/LICENSE.
export const WRECK = { hitKmh: 30, stillKmh: 5, stillS: 1, easeS: 0.8, dist: 4.5, up: 1.2, orbitDegPerS: 8 };
const DIR = { front: [0, -1], rear: [0, 1], left: [-1, 0], right: [1, 0], top: [0, -1] };   // the car's local (x, z) toward the side a hit came from
export function createWreckCam() {
  const C = { big: false, still: 0, active: false, blend: 0, az: 0, returning: false, started: 0 };
  /** the most damaged side: the zone whose hits crushed deepest in total; a local (x, z) direction */
  C.sideOf = (crashes) => { const sum = {}; for (const c of crashes) sum[c.zone] = (sum[c.zone] || 0) + (c.target || 0); const z = Object.keys(sum).sort((a, b) => sum[b] - sum[a])[0] || 'front'; return DIR[z] || DIR.front; };
  C.hit = (dV) => { if (dV > WRECK.hitKmh) { C.big = true; C.still = 0; } };
  /** per frame: speed (km/h), gas held, dt, the hero's yaw (rad, its heading), crashes; returns the blend 0..1 */
  C.update = (dt, { speedKmh, gas, yaw, crashes, gameDt = dt }) => {   // dt: wall seconds (the ease and the orbit); gameDt: the simulation's seconds (the stillness clock)
    if (!C.active) {
      if (C.big && Math.abs(speedKmh) < WRECK.stillKmh) C.still += gameDt; else if (Math.abs(speedKmh) >= WRECK.stillKmh) C.still = 0;
      if (C.big && C.still >= WRECK.stillS && !gas) { C.active = true; C.returning = false; C.blend = 0; const [lx, lz] = C.sideOf(crashes); C.az = Math.atan2(lx * Math.cos(yaw) + lz * Math.sin(yaw), -lx * Math.sin(yaw) + lz * Math.cos(yaw)) ; C.az = Math.atan2(Math.cos(yaw) * lx + Math.sin(yaw) * lz, Math.cos(yaw) * lz - Math.sin(yaw) * lx); C.started++; }
    } else {
      if (gas) C.returning = true;
      C.blend += (C.returning ? -1 : 1) * dt / WRECK.easeS; C.blend = Math.max(0, Math.min(1, C.blend));
      if (!C.returning) C.az += WRECK.orbitDegPerS * Math.PI / 180 * dt;
      if (C.returning && C.blend <= 0) { C.active = false; C.big = false; C.still = 0; }
    }
    return C.blend;
  };
  /** the camera's offset from the hero: 4.5 m out along the orbit's azimuth (0 = +z of the world, the side the car's local direction pointed at, turned into the world), 1.2 m up */
  C.offset = (out) => { out[0] = Math.sin(C.az) * WRECK.dist; out[1] = WRECK.up; out[2] = Math.cos(C.az) * WRECK.dist; return out; };
  C.reset = () => { C.big = false; C.still = 0; C.active = false; C.blend = 0; C.returning = false; };
  return C;
}
/** distance along a ray (origin o, unit direction d) to an oriented box { center, half, quat:[x,y,z,w] } or Infinity; the camera stays this far short of a wall */
export function rayBox(o, d, box) {
  const [qx, qy, qz, qw] = box.quat || [0, 0, 0, 1];
  // rotate by the inverse quaternion (conjugate): v' = v + 2*w*(q x v) + 2*(q x (q x v)) with q = -xyz
  const rot = (v) => { const ax = -qx, ay = -qy, az = -qz; const cx = ay * v[2] - az * v[1], cy = az * v[0] - ax * v[2], cz = ax * v[1] - ay * v[0]; const dx = ay * cz - az * cy, dy = az * cx - ax * cz, dz = ax * cy - ay * cx; return [v[0] + 2 * (qw * cx + dx), v[1] + 2 * (qw * cy + dy), v[2] + 2 * (qw * cz + dz)]; };
  const lo = rot([o[0] - box.center[0], o[1] - box.center[1], o[2] - box.center[2]]), ld = rot(d);
  let t0 = 0, t1 = Infinity;
  for (let a = 0; a < 3; a++) {
    if (Math.abs(ld[a]) < 1e-9) { if (Math.abs(lo[a]) > box.half[a]) return Infinity; continue; }
    let u = (-box.half[a] - lo[a]) / ld[a], v = (box.half[a] - lo[a]) / ld[a]; if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); if (t0 > t1) return Infinity;
  }
  return t0;
}
