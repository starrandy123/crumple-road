// Material tuning and the glass-crack overlay, PORTED from open-road (MIT, Copyright (c) 2026 Open Road contributors):
// src/render/car/paint.ts (tunePaint, makeCrackable). Changes: plain JS; paint keeps vertex colours for the bare-metal blend;
// the dark back face is kept (a panel seen from inside, or an opened hole, reads as a dark cavity, never see-through).
import * as THREE from 'three';

export function tunePaint(m, opts = {}) {
  if (m.userData.tuned) return;
  tunePaintInner(m, opts);
}
function tunePaintInner(m, { vertexColors = false } = {}) {
  m.userData.tuned = true;
  const name = m.name;
  if (name === 'paint' || name === 'carbon') {
    m.side = THREE.DoubleSide;
    m.vertexColors = vertexColors;
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        if (!gl_FrontFacing) { diffuseColor.rgb = vec3(0.085, 0.09, 0.10); roughnessFactor = 0.6; }   // B1 round 1: a panel's back face is LIT dark metal (albedo about 0.1), never a black void`,
      );
      shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        if (!gl_FrontFacing) metalnessFactor = 0.5;`);
    };
    m.customProgramCacheKey = () => 'paint-' + name + (vertexColors ? '-vc' : '');
  } else if (/glass|lens/.test(name)) {
    m.transparent = true; m.depthWrite = false; m.side = THREE.DoubleSide;
    if (name.startsWith('glass') && m.opacity >= 1) m.opacity = 0.45;
  } else if (name === 'honeycomb') {
    m.transparent = false; m.alphaTest = 0.5; m.side = THREE.DoubleSide;
  } else if (name === 'gap' || name === 'well' || name === 'underbody' || name === 'trim_gloss' || name === 'trim_matte') {
    m.side = THREE.DoubleSide;
  }
}

/**
 * A crack overlay for a laminated glass material, driven by uniforms the damage code sets (B1 round 1). Not a doily around the pane's middle: each hit is an ORIGIN (the point of the
 * glass nearest the hit; up to three, a second hit adds one), from which straight radial cracks run, of uneven length and angle, some branching, with short concentric ring segments
 * between neighbouring radials near the centre only; lines are about one pixel wide (fwidth) and brighter where they catch light.
 * Idea and its checks: the radial/concentric crack behaviour of fractured glass (Materials-science-driven pattern generation for fracturing computer-generated glass, core.ac.uk/download/79649543.pdf)
 * and the impact-origin glass shaders of godotshaders.com (Impact Glass, Glass Shatter Impact Points); the GLSL here is written new (no code taken), see research/UPGRADE_RESEARCH.md.
 */
export function makeCrackable(m, normal) {
  const n = normal.clone().normalize();
  const t = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(n).normalize() : new THREE.Vector3(1, 0, 0).cross(n).normalize();
  const b = n.clone().cross(t);
  const u = {
    uCrack: { value: 0 },
    uCrackCenter: { value: new THREE.Vector3() },
    uCrackBasis: { value: new THREE.Matrix3().set(t.x, t.y, t.z, b.x, b.y, b.z, n.x, n.y, n.z) },
    uCrackN: { value: 0 },
    uCrackO: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },   // xy: the origin in the pane's plane, metres; z: its seed
  };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uCrack = u.uCrack; shader.uniforms.uCrackCenter = u.uCrackCenter; shader.uniforms.uCrackBasis = u.uCrackBasis; shader.uniforms.uCrackN = u.uCrackN; shader.uniforms.uCrackO = u.uCrackO;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocalPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocalPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uCrack; uniform vec3 uCrackCenter; uniform mat3 uCrackBasis; uniform int uCrackN; uniform vec3 uCrackO[3];
varying vec3 vLocalPos;
float ch(float x) { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
// distance from point d to the ray at angle th, length L (a segment from the origin)
float seg(vec2 d, float th, float L) { vec2 e = vec2(cos(th), sin(th)); float t = clamp(dot(d, e), 0.0, L); return length(d - e * t); }
float crackAt(vec2 d, float seed, float w) {
  const float N = 11.0; const float TAU = 6.2831853;
  float r = length(d), a = atan(d.y, d.x); if (a < 0.0) a += TAU;
  float id0 = floor(a / TAU * N), best = 1e3, ring = 1e3;
  for (int k = -1; k <= 1; k++) {
    float id = mod(id0 + float(k) + N, N);
    float s = seed * 17.0 + id;
    float th = (id + 0.5 + (ch(s) - 0.5) * 0.7) * TAU / N;          // uneven angle
    float L = 0.16 + 0.62 * ch(s + 3.0) * ch(s + 3.0) + 0.1 * ch(s + 5.0);   // uneven length
    best = min(best, seg(d, th, L));
    // a branch leaves some radials part-way, at a sharper angle
    if (ch(s + 7.0) > 0.45) { float t0 = L * (0.35 + 0.3 * ch(s + 9.0)); vec2 o = vec2(cos(th), sin(th)) * t0; float bth = th + (ch(s + 11.0) > 0.5 ? 0.55 : -0.55); best = min(best, seg(d - o, bth, L * 0.45)); }
    // short ring segments between this radial and the next, near the centre only
    float th2 = (mod(id + 1.0, N) + 0.5 + (ch(seed * 17.0 + mod(id + 1.0, N)) - 0.5) * 0.7) * TAU / N;
    float da = th2 - th; if (da < 0.0) da += TAU;
    float ang = a - th; if (ang < 0.0) ang += TAU;
    if (ang < da && ch(s + 13.0) > 0.35) { float rr = 0.045 + 0.05 * floor(ch(s + 15.0) * 3.0); ring = min(ring, abs(r - rr * (1.0 + 0.1 * sin(a * 9.0)))); }
  }
  float line = 1.0 - smoothstep(w * 0.3, w * 1.0, best);
  float rg = (1.0 - smoothstep(w * 0.3, w * 1.0, ring)) * (1.0 - smoothstep(0.1, 0.16, r));
  float spark = 0.6 + 0.4 * ch(floor(a * 40.0) + seed);
  return max(line, rg * 0.8) * spark + (1.0 - smoothstep(0.0, w * 3.0, r)) * 0.6;
}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uCrack > 0.0 && uCrackN > 0) {
          vec2 q = (uCrackBasis * (vLocalPos - uCrackCenter)).xy;
          float w = fwidth(q.x) + fwidth(q.y); w = max(w, 0.0006);
          float crack = 0.0;
          for (int i = 0; i < 3; i++) { if (i < uCrackN) crack = max(crack, crackAt(q - uCrackO[i].xy, uCrackO[i].z, w)); }
          crack = clamp(crack, 0.0, 1.0);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.93, 0.97, 1.0), crack * 0.9);
          gl_FragColor.a = max(gl_FragColor.a, crack * 0.95);
        }`);
  };
  m.customProgramCacheKey = () => 'glass-crack-2';
  return u;
}
