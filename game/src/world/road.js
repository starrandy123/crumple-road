// One chunk of the strip: asphalt, worn tyre lanes, lane lines, shoulders, steel guardrails with posts. One merged mesh, vertex colours, no textures.
import { Mesher } from './mesher.js';
import { C } from './palette.js';
import { CHUNK, ROAD_HALF } from './terrain.js';

export const LANE_X = [-5.4, -1.8, 1.8, 5.4];
export const RAIL_X = 9.9;
import { mix } from './mesher.js';
const WORN = mix(C.asphalt, C.worn, 0.6);
const Y = { asphalt: 0.0, worn: 0.012, line: 0.02 };

export function buildRoad(chunkZ0) {
  const m = new Mesher();
  const zN = 0, zS = -CHUNK;
  m.flat(-7.2, 7.2, zN, zS, Y.asphalt, C.asphalt);
  m.flat(-ROAD_HALF, -7.2, zN, zS, Y.asphalt, C.shoulder);
  m.flat(7.2, ROAD_HALF, zN, zS, Y.asphalt, C.shoulder);
  for (const lx of LANE_X) for (const o of [-0.85, 0.85]) m.flat(lx + o - 0.35, lx + o + 0.35, zN, zS, Y.worn, WORN); // worn tyre lanes
  // centre double yellow, solid edge lines
  m.flat(-0.22, -0.1, zN, zS, Y.line, C.yellow); m.flat(0.1, 0.22, zN, zS, Y.line, C.yellow);
  for (const x of [-7.05, 7.05]) m.flat(x - 0.075, x + 0.075, zN, zS, Y.line, C.line);
  // dashes 3 m on / 9 m off, phase fixed in global z so chunk seams are invisible
  const period = 12;
  const nFirst = Math.ceil(-chunkZ0 / period) - 1, nLast = Math.floor((-chunkZ0 + CHUNK) / period) + 1;
  for (let k = nFirst; k <= nLast; k++) {
    const gz = -k * period, z0 = gz - chunkZ0, z1 = z0 - 3;
    if (z0 < zS || z1 > zN) { /* clip */ }
    const a = Math.min(zN, z0), b = Math.max(zS, z1);
    if (a <= b) continue;
    for (const x of [-3.6, 3.6]) m.flat(x - 0.075, x + 0.075, a, b, Y.line, C.line);
  }
  return m;
}

// Guardrails in their own mesh (steel: standard material with the env map). W-beam profile extruded along the chunk:
// two ridges, 0.31 m tall, centred 0.55 m up; slim posts every 4 m (global phase).
const WBEAM = [[0.395, 0.02], [0.43, 0.085], [0.51, 0.085], [0.55, 0.0], [0.59, 0.085], [0.67, 0.085], [0.705, 0.02]]; // [y, depth toward the road]
export function buildRails(chunkZ0) {
  const m = new Mesher(), zN = 0, zS = -CHUNK;
  for (const s of [-1, 1]) {
    const toRoad = -s; // +x side's beam bulges toward -x
    const X = d => s * RAIL_X + toRoad * d;
    for (let i = 0; i < WBEAM.length - 1; i++) {
      const [y0, d0] = WBEAM[i], [y1, d1] = WBEAM[i + 1];
      const a = [X(d0), y0, zN], b = [X(d0), y0, zS], c = [X(d1), y1, zS], d = [X(d1), y1, zN];
      const dy = y1 - y0, dd = d1 - d0; const nrm = [toRoad * dy, -dd, 0];            // normal facing the road side of the profile
      m.quad(a, b, c, d, C.rail, nrm); m.quad(a, b, c, d, C.rail, [-nrm[0], -nrm[1], 0]);
    }
    const k0 = Math.ceil(-chunkZ0 / 4), k1 = Math.floor((-chunkZ0 + CHUNK) / 4);
    for (let k = k0; k < k1; k++) {
      const z = -k * 4 - chunkZ0;
      m.box(s * (RAIL_X + 0.12), 0.43, z - 0.06, 0.075, 0.43, 0.06, C.post);
    }
  }
  return m;
}

// Colliders as data, in chunk-local coordinates (z from 0 to -CHUNK), converted by the caller.
export function roadColliders() {
  const cz = -CHUNK / 2, hz = CHUNK / 2, q = [0, 0, 0, 1];
  return [
    { center: [0, -0.5, cz], half: [ROAD_HALF, 0.5, hz], quat: q, kind: 'road' },
    { center: [-RAIL_X, 0.43, cz], half: [0.12, 0.43, hz], quat: q, kind: 'rail' },
    { center: [RAIL_X, 0.43, cz], half: [0.12, 0.43, hz], quat: q, kind: 'rail' },
  ];
}
