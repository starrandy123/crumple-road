// Distant rolling hills: three low-poly rings 700 to 2500 m out, 60 to 180 m tall, fading into the haze colour.
// Not fogged by three (fog ends at 900 m): each layer's colour is mixed toward the haze by hand, so the horizon reads as hills in haze.
import * as THREE from 'three';
import { Mesher, mix, smooth } from './mesher.js';
import { C } from './palette.js';

export function buildHills(height) {
  const m = new Mesher(), N = 72;
  const layers = [{ R: 760, H: [60, 120], haze: 0.42 }, { R: 1400, H: [90, 150], haze: 0.6 }, { R: 2400, H: [110, 180], haze: 0.76 }];
  const sun = new THREE.Vector3(0.5, 0.82, 0.45).normalize();
  layers.forEach((L, li) => {
    const ring = (rf, hf, a) => { let n = height.noise.GetNoise(Math.cos(a) * L.R * 0.3 + li * 900, Math.sin(a) * L.R * 0.3) * 0.5 + 0.5; n = 0.12 + 0.88 * smooth(0.25, 0.75, n);
      const h = (L.H[0] + (L.H[1] - L.H[0]) * n) * hf; return [Math.cos(a) * L.R * rf, h, Math.sin(a) * L.R * rf]; };
    const rings = [[0.8, 0], [0.9, 0.55], [1.0, 1.0], [1.08, 0.25]];
    for (let i = 0; i < N; i++) {
      const a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
      for (let r = 0; r < rings.length - 1; r++) {
        const p = [ring(...rings[r], a0), ring(...rings[r], a1), ring(...rings[r + 1], a1), ring(...rings[r + 1], a0)];
        // shade by facet like the lit land, then fade to haze
        const e1 = new THREE.Vector3(...p[1]).sub(new THREE.Vector3(...p[0])), e2 = new THREE.Vector3(...p[3]).sub(new THREE.Vector3(...p[0]));
        const nrm = e1.cross(e2).normalize(); if (nrm.y < 0) nrm.negate();
        const sh = 0.72 + 0.4 * Math.max(0, nrm.dot(sun));
        const base = mix(C.grassMid, C.grassFar, 0.5 + 0.3 * li / 2);
        const col = mix([base[0] * sh, base[1] * sh, base[2] * sh], C.haze, L.haze);
        m.quad(p[0], p[1], p[2], p[3], col, [0, 1, 0]);
      }
    }
  });
  const g = m.geometry();
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide, depthWrite: true }));
  mesh.frustumCulled = false; mesh.renderOrder = -5;
  return mesh;
}
