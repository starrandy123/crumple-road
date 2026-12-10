// Hills: FastNoiseLite (MIT) OpenSimplex2 fBm, 3 octaves, frequency 0.004, amplitude 25 m (DESIGN 6); flat near the road.
// Heights are a pure function of GLOBAL (x, z), so every chunk's edge matches its neighbour's. Far hills rise a little higher so the horizon has shape.
import FastNoiseLite from 'fastnoise-lite';
import { Mesher, smooth, mix, mulberry32 } from './mesher.js';
import { C } from './palette.js';

export const ROAD_HALF = 9.7;
export function makeHeightFn(seed) {
  const n = new FastNoiseLite(seed | 0);
  n.SetNoiseType(FastNoiseLite.NoiseType.OpenSimplex2);
  n.SetFractalType(FastNoiseLite.FractalType.FBm);
  n.SetFractalOctaves(3);
  n.SetFrequency(0.004);
  const f = (x, gz) => {
    const ax = Math.abs(x);
    const flat = smooth(18, 62, ax);                       // blended flat near the road
    if (flat === 0) return 0;
    const amp = 25 * (1 + 1.1 * smooth(120, 420, ax));      // far hills a little taller
    return Math.max(0, n.GetNoise(x, gz) * 0.5 + 0.5 - 0.12) * amp * flat * 1.1;
  };
  f.noise = n;
  return f;
}

const COLS = [ROAD_HALF, 11, 13, 16, 19, 22, 30, 42, 58, 80, 110, 150, 210, 290, 400, 560, 760, 950];
export const CHUNK = 200, ROW = 10;
export function buildTerrain(height, chunkZ0 /* global z of chunk start (north end, more positive) */, seed) {
  const m = new Mesher();
  const rnd = mulberry32((seed * 7919 + Math.round(chunkZ0 / CHUNK) * 104729) | 0);
  const rows = CHUNK / ROW;
  for (const side of [-1, 1]) {
    const xs = COLS.map(c => c * side);
    for (let r = 0; r < rows; r++) {
      const zA = -r * ROW, zB = -(r + 1) * ROW;
      for (let i = 0; i < COLS.length - 1; i++) {
        const xa = xs[i], xb = xs[i + 1];
        const p = (x, z) => [x, x === xs[0] ? -0.02 : height(x, chunkZ0 + z), z];
        const a = p(xa, zA), b = p(xb, zA), c = p(xb, zB), d = p(xa, zB);
        const dist = (Math.abs(xa) + Math.abs(xb)) / 2;
        const hh = (a[1] + b[1] + c[1] + d[1]) / 4;
        let col = dist < 60 ? mix(C.grassNear, C.grassMid, smooth(10, 60, dist)) : mix(C.grassMid, C.grassFar, smooth(60, 500, dist));
        col = mix(col, [col[0] * 0.82, col[1] * 0.9, col[2] * 0.8], Math.min(1, hh / 40) * 0.0); // height is shaded by light, not tinted
        const patch = height.noise.GetNoise(((xa + xb) / 2) * 6 + 500, (chunkZ0 + (zA + zB) / 2) * 6) * 0.5 + 0.5;   // meadow patches
        col = mix(col, mix(C.grassNear, C.grassFar, 0.55), patch * 0.55);
        const j = 0.92 + rnd() * 0.14; col = [col[0] * j, col[1] * j, col[2] * j];
        // split along the shorter diagonal so ridges read as ridges
        const flip = (r + i) & 1;
        if (flip) { m.tri(a, b, c, col, [0, 1, 0]); m.tri(a, c, d, col, [0, 1, 0]); }
        else { m.tri(a, b, d, col, [0, 1, 0]); m.tri(b, c, d, col, [0, 1, 0]); }
      }
    }
  }
  return m;
}
