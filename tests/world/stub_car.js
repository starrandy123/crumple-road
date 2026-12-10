// Stand-ins for P2's car API (briefs/SEAMS.md) until game/src/car/physics.js and models.js exist.
import * as THREE from 'three';
const SIZES = { saloon: [4.6, 1.45, 1.8], goblin: [4.4, 1.3, 1.85], pickup: [5.3, 1.8, 1.95], boxtruck: [8.0, 3.2, 2.5] };
const MASS = { saloon: 1300, goblin: 1300, pickup: 1900, boxtruck: 7500 };
function carBox(kind, hex) {   // length L along Z (front at -Z), height H, width W
  const [L, H, W] = SIZES[kind]; const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.4, metalness: 0.1, flatShading: true });
  if (kind === 'boxtruck') {
    const cab = new THREE.Mesh(new THREE.BoxGeometry(W, H * 0.62, 2.4), new THREE.MeshStandardMaterial({ color: '#2D5C9E', roughness: 0.45, flatShading: true })); cab.position.set(0, -H * 0.19, -L / 2 + 1.2);
    const box = new THREE.Mesh(new THREE.BoxGeometry(W, H * 0.8, L - 2.7), new THREE.MeshStandardMaterial({ color: '#E6E6E2', roughness: 0.6, flatShading: true })); box.position.set(0, H * 0.1, 1.35);
    g.add(cab, box);
  } else {
    const low = new THREE.Mesh(new THREE.BoxGeometry(W, H * 0.5, L), mat); low.position.y = -H * 0.2;
    const top = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, H * 0.4, L * (kind === 'pickup' ? 0.3 : 0.5)), new THREE.MeshStandardMaterial({ color: '#1E2A33', roughness: 0.2, flatShading: true }));
    top.position.set(0, H * 0.25, kind === 'pickup' ? -L * 0.12 : 0.02 * L);
    g.add(low, top);
  }
  for (const sx of [-1, 1]) for (const sz of [-0.32, 0.32]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.22, 10).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1B1B1C' })); w.position.set(sx * W / 2, -H / 2 + 0.34, sz * L); g.add(w); }
  g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
export async function loadCarFamily() {
  return {
    makeHero() { return { object3d: carBox('saloon', '#F4F5F2'), half: SIZES.saloon.map((v, i) => [v, v, v][i] / 2), mass: 1350 }; },
    makeTraffic(kind, hex) { const s = SIZES[kind]; return { object3d: carBox(kind, hex), half: [s[2] / 2, s[1] / 2, s[0] / 2], mass: MASS[kind] }; },
  };
}
export async function createPhysics() {   // enough of the seam to drive traffic: poses and a hit that makes a body dynamic
  const handles = [];
  return {
    step() { for (const h of handles) if (h.isDynamic) { h.object3d.position.addScaledVector(h.vel, 1 / 60); h.vel.multiplyScalar(0.97); } },
    addStaticBox() { return 0; }, removeBody(h) { const i = handles.indexOf(h); if (i >= 0) handles.splice(i, 1); }, onHit() {}, rebase() {},
    addKinematicVehicle({ object3d, half, mass, kind }) {
      const h = { object3d, half, mass, kind, isDynamic: false, vel: new THREE.Vector3(),
        setPose(p, q) { object3d.position.copy(p); object3d.quaternion.copy(q); },
        hit(vz) { h.isDynamic = true; h.vel.set(0, 0, vz); }, remove() { handles.splice(handles.indexOf(h), 1); } };
      handles.push(h); return h;
    },
  };
}
