// Low-poly trees, 60% rounded broadleaf (2 to 4 blobs on a trunk) and 40% conifer, in the palette's two greens (a little desaturated),
// clumps and clearings from a second noise. Baked into ONE mesh per chunk (one draw call); none within 14 m of the road edge.
import * as THREE from 'three';
import FastNoiseLite from 'fastnoise-lite';
import { mulberry32, smooth } from './mesher.js';
import { HEX } from './palette.js';
import { CHUNK, ROAD_HALF } from './terrain.js';

const desat = (hex, k) => { const c = new THREE.Color(hex), l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11; return c.setRGB(c.r + (l - c.r) * k, c.g + (l - c.g) * k, c.b + (l - c.b) * k); };
const GREENS = [desat(HEX.treeA, 0.25), desat(HEX.treeB, 0.25)], TRUNK = new THREE.Color(HEX.trunk);
const nonIdx = g => { const o = g.index ? g.toNonIndexed() : g; return o; };
const CONE_A = nonIdx(new THREE.ConeGeometry(2.0, 4.2, 7, 1, true).translate(0, 3.6, 0));
const CONE_B = nonIdx(new THREE.ConeGeometry(1.5, 3.4, 7, 1, true).translate(0, 5.6, 0));
const TRUNK_C = nonIdx(new THREE.CylinderGeometry(0.22, 0.34, 2.0, 5, 1, true).translate(0, 1.0, 0));
const TRUNK_B = nonIdx(new THREE.CylinderGeometry(0.28, 0.4, 2.6, 5, 1, true).translate(0, 1.3, 0));
const BLOB = nonIdx(new THREE.IcosahedronGeometry(1, 0));

let patchNoise;
export function buildTrees(height, chunkZ0, seed, count = 120) {
  if (!patchNoise || patchNoise.seed !== seed) { patchNoise = new FastNoiseLite((seed + 77) | 0); patchNoise.SetFrequency(0.009); patchNoise.seed = seed; }
  const rnd = mulberry32((seed * 31337 + Math.round(chunkZ0 / CHUNK) * 7777) | 0);
  const P = [], N = [], Cc = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), tr = new THREE.Vector3(), v = new THREE.Vector3(), n3 = new THREE.Vector3();
  const nm = new THREE.Matrix3();
  const put = (geo, mat, col) => {
    const pa = geo.attributes.position, na = geo.attributes.normal; nm.getNormalMatrix(mat);
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(mat); n3.fromBufferAttribute(na, i).applyMatrix3(nm).normalize();
      P.push(v.x, v.y, v.z); N.push(n3.x, n3.y, n3.z); Cc.push(col.r, col.g, col.b);
    }
  };
  const tmp = new THREE.Color();
  let placed = 0;
  for (let tries = 0; tries < count * 8 && placed < count; tries++) {
    const side = rnd() < 0.5 ? -1 : 1;
    const x = side * (ROAD_HALF + 14 + Math.pow(rnd(), 1.7) * 430), lz = -rnd() * CHUNK, gz = chunkZ0 + lz;
    const dens = patchNoise.GetNoise(x, gz) * 0.5 + 0.5;
    if (rnd() > smooth(0.42, 0.68, dens)) continue;           // clearings where the second noise is low, clumps where high
    const y = height(x, gz) - 0.1, s = 0.7 + rnd() * 0.8, ry = rnd() * 6.283, tone = rnd() < 0.5 ? 0 : 1;
    const g = tmp.copy(GREENS[tone]).multiplyScalar(0.85 + rnd() * 0.3).clone();
    placed++;
    const base = (geo, ox = 0, oy = 0, oz = 0, k = 1) => m4.compose(tr.set(x, y, lz).add(v.set(ox * s, oy * s, oz * s)), q.setFromEuler(e.set(0, ry, 0)), sc.set(s * k, s * k, s * k));
    if (rnd() < 0.6) {          // broadleaf: trunk + 2 to 4 blobs
      put(TRUNK_B, base(), TRUNK);
      const nb = 2 + Math.floor(rnd() * 3);
      for (let i = 0; i < nb; i++) {
        const a = rnd() * 6.283, r = i === 0 ? 0 : 0.9 + rnd() * 0.5, oy = 3.1 + (i === 0 ? 0.3 : rnd() * 1.1), k = (i === 0 ? 1.9 : 1.3 + rnd() * 0.5);
        const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
        tr.set(x, y, lz); v.set(ox * s, oy * s, oz * s); tr.add(v);
        m4.compose(tr, q.setFromEuler(e.set(rnd() * 0.6, rnd() * 6.283, rnd() * 0.6)), sc.set(s * k, s * k * 0.85, s * k));
        put(BLOB, m4, g);
      }
    } else {                    // conifer
      m4.compose(tr.set(x, y, lz), q.setFromEuler(e.set(0, ry, 0)), sc.set(s, s * (0.9 + rnd() * 0.3), s));
      put(TRUNK_C, m4, TRUNK); put(CONE_A, m4, g); put(CONE_B, m4, g);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(Cc, 3));
  geo.computeBoundingSphere();
  return geo;
}
export const treeMaterial = (() => { const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); m.envMapIntensity = 0; return m; })();
