// ?crashtest=1 : three identical white cars fired into a rigid concrete barrier at 30, 60 and 90 km/h, side by side.
// Over each car: its label, then its MEASURED crush (cm, read from the geometry), delta-V and parts off.
import * as THREE from 'three';
import { createPhysics } from '../physics.js';
import { loadCarFamily } from '../models.js';
import { makeStage } from './stage.js';
import { STEP } from '../../feel.js';

export async function createCrashTest({ canvas, labels, width = 1280, height = 720, seed = 1, speeds = [30, 60, 90], family, pixelRatio, arriveAt = 1.6 } = {}) {
  family = family || (await loadCarFamily());
  const stage = makeStage({ canvas, width, height, pixelRatio });
  const phys = await createPhysics({ seed });
  const { scene, camera } = stage;
  // ground (a road-grey slab for the wheels to rest on) and the barrier (#9CA0A4)
  phys.addStaticBox({ center: [0, -1, 0], half: [200, 1, 200], kind: 'road', friction: 0 });   // a slick test slab: the cars arrive at the speed they were fired
  const wallZ = -40, gap = 6.5;
  const wallH = 1.2;   // the rigid concrete barrier block
  phys.addStaticBox({ center: [0, wallH / 2, wallZ - 0.3], half: [11, wallH / 2, 0.3], kind: 'barrier' });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(22, wallH, 0.6), new THREE.MeshLambertMaterial({ color: 0x9ca0a4 }));
  wall.position.set(0, wallH / 2, wallZ - 0.3); wall.castShadow = false; scene.add(wall);
  // lane stripes so the eye reads speed
  for (let i = -1; i <= 1; i++) { const s = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 120), new THREE.MeshBasicMaterial({ color: 0xf2f2ee })); s.rotation.x = -Math.PI / 2; s.position.set(i * gap + gap / 2, 0.01, wallZ + 50); scene.add(s); }
  // the undamaged car's silhouette (the profile hull of the rest vertices), its nose on the barrier face: crush reads as lost length
  const hullOf = (car) => {
    const pts = []; for (const p of car.panels) for (const m of p.meshes) { if (m.cavity || !m.isPaint) continue; for (let i = 0; i < m.restC.length; i += 21) pts.push([m.restC[i + 2], m.restC[i + 1]]); }
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const rulerTex = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 205; const g = c.getContext('2d');
    g.fillStyle = '#f2f2ee'; g.fillRect(0, 0, 1024, 205); g.fillStyle = '#111'; g.font = 'bold 46px system-ui'; g.textAlign = 'center';
    for (let cm = 0; cm <= 100; cm += 5) { const x = 1024 - 12 - (cm / 100) * 1000; g.fillRect(x - 2, 0, 4, cm % 10 === 0 ? 90 : 50); if (cm % 20 === 0) g.fillText(String(cm), x, 150); }
    g.font = 'bold 24px system-ui'; g.textAlign = 'left'; g.fillText('cm', 12, 190);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const cars = [], panes = [];
  const mid = (speeds.length - 1) / 2;
  for (let i = 0; i < speeds.length; i++) {
    const car = family.makeHero({ seed: seed * 10 + i });
    scene.add(car.object3d); stage.applyEnv(car.object3d);
    const v = speeds[i] / 3.6, nose = Math.abs(car.shell.min.z), cx = (i - mid) * gap;
    const z0 = wallZ + nose + v * arriveAt + 0.02;                // arrives together
    // ghost, ruler (before the car moves, from its rest geometry)
    const hull = hullOf(car), zr = wallZ + nose + 0.01;
    const gp = hull.map(([z, y]) => new THREE.Vector3(cx + 0.02, 0.322 + y, zr + z));
    const ghost = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(gp), new THREE.LineBasicMaterial({ color: 0xffffff })); scene.add(ghost);
    const ruler = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 0.2), new THREE.MeshBasicMaterial({ map: rulerTex })); ruler.rotation.y = Math.PI / 2; ruler.position.set(cx + 1.2, 0.07, wallZ + 0.5); scene.add(ruler);
    car.attach(phys, { position: [cx, 0.322, z0], speedKmh: speeds[i] });
    car.speedSet = speeds[i];
    // each pane sees only its own car, ghost and ruler (render layer i + 1); the barrier, pad and lights are layer 0
    for (const o of [car.object3d, ghost, ruler]) o.traverse((q) => q.layers.set(i + 1));
    cars.push(car); panes.push({ cx, ghost, ruler });
  }
  const nodesOf = (c) => [c.object3d, ...[...c.parts.values()].map((p) => p.node)];
  const els = cars.map(() => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;top:14px;transform:translateX(-50%);color:#fff;font:600 17px/1.25 system-ui,sans-serif;text-shadow:0 1px 3px #000,0 0 2px #000;text-align:center;white-space:nowrap;pointer-events:none'; (labels || document.body).appendChild(e); return e; });
  const view = {
    phys, cars, stage, camera, scene, time: 0, steps: 0, wallZ, panes,
    step() { phys.step(); for (const c of cars) c.update(); this.steps++; this.time += STEP; },
    stepN(n) { for (let i = 0; i < n; i++) this.step(); },
    /** true while any car is within 1.2 s of its impact: the page slows time then */
    inImpact() { return cars.some((c) => c.crashes.length && this.time - c.crashes[0].t0 < 1.2) || cars.some((c) => !c.crashes.length && c.object3d.position.z - wallZ < c.speedSet / 3.6 * 0.25 + 3); },
    paneCamera(i) { const cx = panes[i].cx; camera.fov = 40; camera.position.set(cx + 14.6, 0.24, wallZ + 2.3); camera.lookAt(cx, 0.24, wallZ + 2.3); camera.updateMatrixWorld(); },
    sideCamera() { this.paneCamera(1); },
    updateLabels(W, H) {
      cars.forEach((c, i) => {
        const e = els[i]; e.style.left = ((i + 0.5) / cars.length * W) + 'px';
        const off = [...c.parts.values()].filter((q) => q.state === 'torn').length + c.wheels.filter((x) => x.off).length;
        e.innerHTML = `<div style="font-size:26px">${c.speedSet} km/h</div><div>crush ${(c.measuredCrushM() * 100).toFixed(0)} cm</div><div style="opacity:.9">\u0394V ${c.crashes.length ? c.crashes[0].dV.toFixed(0) : 0} km/h \u00b7 parts off ${off}</div>`;
      });
    },
    render() {
      const r = stage.renderer, W = r.domElement.clientWidth || width, H = r.domElement.clientHeight || height, n = cars.length;
      const size = new THREE.Vector2(); r.getSize(size);
      r.setScissorTest(true); r.autoClear = false; r.clear();
      cars.forEach((c, i) => {
        camera.layers.set(0); camera.layers.enable(i + 1);
        const vw = size.x / n; r.setViewport(i * vw, 0, vw, size.y); r.setScissor(i * vw, 0, vw, size.y);
        camera.aspect = vw / size.y; camera.updateProjectionMatrix(); this.paneCamera(i);
        stage.followSun(new THREE.Vector3(panes[i].cx, 0, wallZ + 2));
        r.render(scene, camera);
      });
      r.setScissorTest(false); r.setViewport(0, 0, size.x, size.y);
      this.updateLabels(W, H);
    },
    publish() { window.__CRUMPLE = { cars: cars.map((c) => c.report()), time: this.time, steps: this.steps, view: 'crashtest' }; },
    dispose() { els.forEach((e) => e.remove()); },
  };
  window.__CRUMPLE_VIEW = view;
  return view;
}
