// SKID MARKS AND TYRE DUST, PORTED from pmndrs/racing-game (MIT, Copyright 2021 pmdrs contributors; vendor/racing-game/LICENSE, the sources kept beside it):
//   src/effects/Skid.tsx - (replaced 10 Dec by a continuous ribbon per wheel, below);
//   src/effects/Dust.tsx - ONE InstancedMesh of spheres, a puff written at the wheel while sliding or braking, its size from the slide's intensity, old puffs shrunk each frame.
// Changes for our design (DESIGN_V2 4.4): plain three.js (no react-three-fiber); a ribbon of sections that FADES over 30 s (a per-vertex birth time read by the shader, one draw call);
// the slide is MEASURED (slip angle and brake lock, `slipOf`) instead of a brake flag; marks are laid by distance so a fast slide does not burn the ring in a second;
// the puffs rise and spread over about 1.5 s (the original only shrinks them) and are white.
import * as THREE from 'three';

export const TYRE = { sectionCount: 2048, skidFadeS: 30, sectionSpacing: 0.2, dustCount: 160, dustLifeS: 1.5, slipThresholdRad: 0.14, minSpeedMs: 6, brakeLockMs: 10, quadW: 0.27, quadL: 0.8 };
/** slip of a car body: the angle between where it points and where it goes, and a braking lock at speed (racing-game's `sliding || brake`, measured). > TYRE.slipThresholdRad is a slide. */
export function slipOf({ speedMs, vLong, vLat, brake }) {
  if (speedMs < TYRE.minSpeedMs) return 0;
  const angle = Math.atan2(Math.abs(vLat), Math.max(Math.abs(vLong), 1));
  const lock = brake && speedMs > TYRE.brakeLockMs ? TYRE.slipThresholdRad * 1.5 : 0;
  return Math.max(angle, lock);
}
export function createTyreFx({ scene }) {
  // ---- skid marks (S2, 10 Dec): ONE mesh, a ring buffer of SECTIONS (Skidmarks.cs' method: BSD-2, method only, own code). While a wheel slips, every TYRE.sectionSpacing of its travel it adds a section:
  // its contact and the left/right edge points half a tyre width either side ACROSS THE DIRECTION OF TRAVEL (last section -> this one, never the car's yaw). A quad joins a section to the one before it,
  // so a mark is one unbroken strip per wheel; a wheel that stops slipping ends its strip (no quad across a gap).
  const CAP = TYRE.sectionCount, pos = new Float32Array(CAP * 2 * 3), bornA = new Float32Array(CAP * 2).fill(-1e9), idx = new Uint16Array(CAP * 6);
  const joined = new Uint8Array(CAP);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aBorn', new THREE.BufferAttribute(bornA, 1)); g.setIndex(new THREE.BufferAttribute(idx, 1));
  const uTime = { value: 0 };
  const mat = new THREE.MeshBasicMaterial({ color: 0x0b0b0c, transparent: true, opacity: 0.62, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime; sh.uniforms.uFade = { value: TYRE.skidFadeS };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBorn; varying float vAge;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAge = aBorn;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uFade; varying float vAge;').replace('#include <opaque_fragment>', 'float k = clamp(1.0 - (uTime - vAge) / uFade, 0.0, 1.0); gl_FragColor = vec4(outgoingLight, diffuseColor.a * k);\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'skid-fade';
  const skid = new THREE.Mesh(g, mat); skid.name = 'skids'; skid.frustumCulled = false; skid.renderOrder = 1;
  scene.add(skid);
  let skidIndex = 0; const strips = [0, 1, 2, 3].map((i) => ({ has: false, n: 0, k: 0, base: i * (TYRE.sectionCount / 4) }));
  const hide = new THREE.Matrix4().makeScale(0, 0, 0);
  // ---- dust: Dust.tsx
  const dust = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, fog: true }), TYRE.dustCount);
  dust.name = 'tyre_dust'; dust.frustumCulled = false; dust.renderOrder = 2; for (let i = 0; i < TYRE.dustCount; i++) dust.setMatrixAt(i, hide); scene.add(dust);
  const puffs = Array.from({ length: TYRE.dustCount }, () => ({ age: 1e9, x: 0, y: 0, z: 0, s: 0, dx: 0, dz: 0 }));
  const o = new THREE.Object3D();   const SEC = CAP / 4;   // each wheel owns a ring of SEC sections, so a quad's two sections are always the same wheel's neighbours
  const put = (st, x, z, nx, nz, y, join) => {
    const l = st.k, q = st.base + l, p = st.base + (l + SEC - 1) % SEC, nq = st.base + (l + 1) % SEC, v = q * 2; pos.set([x - nx, y, z - nz, x + nx, y, z + nz], v * 3); bornA[v] = bornA[v + 1] = clock; joined[q] = join ? 1 : 0;
    idx.set(join ? [p * 2, p * 2 + 1, q * 2, p * 2 + 1, q * 2 + 1, q * 2] : [0, 0, 0, 0, 0, 0], q * 6); idx.fill(0, nq * 6, nq * 6 + 6);   // the next slot's old quad would join this new section to a stale one
    g.attributes.position.needsUpdate = true; g.attributes.aBorn.needsUpdate = true; g.index.needsUpdate = true; st.k = (l + 1) % SEC; skidIndex = st.base + st.k; T.marksWritten++;
  };
  let dustIndex = 0, clock = 0, spawnT = 0, intensity = 0;
  const T = { skid, dust, marksWritten: 0, puffsWritten: 0, slipping: false, intensity: 0,
    /** a wheel's strip: `st` is that wheel's state { px, pz, has } (the pending/last contact). Adds the section at (x, z) once the wheel has travelled sectionSpacing; returns true when one was written. */
    lay(st, x, z, y = 0.02) {
      if (!st.has) { st.px = x; st.pz = z; st.has = true; st.n = 0; return false; }
      const dx = x - st.px, dz = z - st.pz, d = Math.hypot(dx, dz); if (d < TYRE.sectionSpacing) return false;
      const nx = -dz / d * TYRE.quadW / 2, nz = dx / d * TYRE.quadW / 2;   // across the direction of travel
      if (st.n === 0) put(st, st.px, st.pz, nx, nz, y, false);   // the strip's first section, turned to the first segment's direction
      put(st, x, z, nx, nz, y, true); st.px = x; st.pz = z; st.n++; return true;
    },
    endStrip(st) { st.has = false; st.n = 0; },
    puff(x, y, z, size, dx = 0, dz = 0) { const p = puffs[dustIndex]; Object.assign(p, { age: 0, x: x + (Math.random() - 0.5) * 0.25, y: y + 0.1, z: z + (Math.random() - 0.5) * 0.25, s: size, dx, dz }); dustIndex = (dustIndex + 1) % TYRE.dustCount; T.puffsWritten++; },
    /** wheels: [{ x, y, z, onGround }] (the contact points), body: { speedMs, vLong, vLat, brake, yaw }; dt: seconds of game time */
    step(dt, wheels, body) {
      clock += dt; uTime.value = clock;
      const slip = slipOf(body), sliding = slip > TYRE.slipThresholdRad; T.slipping = sliding;
      // Dust.tsx: intensity = lerp(intensity, sliding * speed / 40, dt * 8)
      intensity += ((sliding ? body.speedMs : 0) / 14 - intensity) * Math.min(1, dt * 8); T.intensity = intensity;
      wheels.forEach((w, i) => {
        if (!sliding || !w.onGround) { T.endStrip(strips[i]); return; }
        T.lay(strips[i], w.x, w.z, w.y);
      });
      spawnT += dt;
      if (sliding && spawnT >= 0.02) { spawnT = 0; wheels.forEach((w) => { if (w.onGround && intensity > 0.05) T.puff(w.x, w.y, w.z, 0.18 + 0.5 * Math.min(1, intensity) * Math.random(), -body.vLongX * 0.12 || 0, -body.vLongZ * 0.12 || 0); }); }
      let alive = 0;
      for (let i = 0; i < TYRE.dustCount; i++) {
        const p = puffs[i]; if (p.age > TYRE.dustLifeS) { if (p.age !== 1e9 + 1) { dust.setMatrixAt(i, hide); p.age = 1e9 + 1; } continue; }
        p.age += dt; const k = Math.min(1, p.age / TYRE.dustLifeS); alive++;
        const grow = k < 0.35 ? k / 0.35 : 1 - (k - 0.35) / 0.65;   // spreads, then thins away
        o.position.set(p.x + p.dx * p.age, p.y + 0.55 * p.age, p.z + p.dz * p.age); o.scale.setScalar(Math.max(0.001, p.s * (0.5 + 1.4 * k) * grow)); o.rotation.set(0, 0, 0); o.updateMatrix(); dust.setMatrixAt(i, o.matrix);
      }
      dust.instanceMatrix.needsUpdate = true; T.alive = alive;
    },
    clear() { pos.fill(0); bornA.fill(-1e9); idx.fill(0); joined.fill(0); g.attributes.position.needsUpdate = true; g.attributes.aBorn.needsUpdate = true; g.index.needsUpdate = true; for (const p of puffs) p.age = 1e9; for (let i = 0; i < TYRE.dustCount; i++) dust.setMatrixAt(i, hide); strips.forEach((q) => T.endStrip(q)); skidIndex = 0; strips.forEach((q) => { q.k = 0; }); T.marksWritten = 0; T.puffsWritten = 0; },
    strips,
    get index() { return skidIndex; },
  };
  return T;
}
