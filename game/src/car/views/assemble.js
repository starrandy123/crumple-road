// ?assemble=1 : the car builds panel by panel (shell, wheels drop on, doors swing in, hood, trunk, bumpers, glass, lights, mirrors),
// 0.35 s each, every part labelled with its name and the dent depth at which it tears off, then loops. No physics: a pure function of time.
import * as THREE from 'three';
import { loadCarFamily } from '../models.js';
import { makeStage } from './stage.js';
import { PARTS } from '../../feel.js';

const ORDER = ['body', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'door_FL', 'door_FR', 'door_RL', 'door_RR', 'hood', 'trunk', 'bumper_F', 'bumper_R',
  'glass_front', 'glass_rear', 'glass_FL', 'glass_FR', 'glass_RL', 'glass_RR', 'light_FL', 'light_FR', 'light_RL', 'light_RR', 'mirror_L', 'mirror_R'];
const STEP_S = 0.35, HOLD_S = 1.6;
const ease = (s) => 1 - Math.pow(1 - s, 3);
const tearOf = (n) => { const c = PARTS[/^door_/.test(n) ? 'door' : n]; return c && Number.isFinite(c.tear) ? `${(c.tear * 100).toFixed(0)} cm` : null; };

export async function createAssemble({ canvas, labels, width = 1080, height = 1920, family, seed = 1, pixelRatio } = {}) {
  family = family || (await loadCarFamily());
  const stage = makeStage({ canvas, width, height, pixelRatio });
  const car = family.makeHero({ seed });
  stage.scene.add(car.object3d);
  car.object3d.position.set(0, car.model.spec.radius, 0);
  // items
  const items = ORDER.map((name, i) => {
    const w = /^wheel_/.test(name) ? car.wheels.find((x) => 'wheel_' + x.tag === name) : null;
    const node = w ? w.pivot : car.parts.get(name).node;
    const it = { name, node, t0: i * STEP_S, wheel: !!w, homePos: node.position.clone(), homeQuat: node.quaternion.clone(), homeScale: node.scale.clone() };
    const sign = Math.sign(node.position.x) || 1;
    it.offset = new THREE.Vector3(); it.angle = 0; it.axis = new THREE.Vector3(0, 1, 0); it.scaleFrom = 1;
    if (it.wheel) it.offset.set(0, 0.9, 0);
    else if (/^door_/.test(name)) { it.angle = -sign * 1.1; it.offset.set(sign * 0.3, 0, 0); }
    else if (name === 'hood') { it.axis.set(1, 0, 0); it.angle = 1.0; it.offset.set(0, 0.6, 0); }
    else if (name === 'trunk') { it.axis.set(1, 0, 0); it.angle = -1.0; it.offset.set(0, 0.6, 0); }
    else if (name === 'bumper_F') it.offset.set(0, 0, -0.9);
    else if (name === 'bumper_R') it.offset.set(0, 0, 0.9);
    else if (/^glass_/.test(name)) it.offset.set(0, 0.35, 0);
    else if (/^(light|mirror)_/.test(name)) { it.scaleFrom = 0.01; it.offset.set(sign * 0.25, 0, 0); }
    else if (name === 'body') { it.scaleFrom = 0.001; }
    node.visible = false; return it;
  });
  const els = items.map((it) => { const e = document.createElement('div'); e.style.cssText = 'position:absolute;transform:translate(-50%,-100%);color:#fff;font:600 22px/1.2 system-ui,sans-serif;text-shadow:0 1px 3px #000,0 0 2px #000;text-align:center;white-space:nowrap;pointer-events:none;opacity:0'; (labels || document.body).appendChild(e); return e; });
  const total = ORDER.length * STEP_S + HOLD_S;
  const q = new THREE.Quaternion(), tmp = new THREE.Vector3();
  const view = {
    car, stage, camera: stage.camera, scene: stage.scene, total, items,
    /** the whole picture as a pure function of time t (seconds into the loop) */
    seek(t) {
      t = t % total;
      items.forEach((it, i) => {
        const s = it.t0 >= t && !(t >= it.t0) ? 0 : Math.min(1, Math.max(0, (t - it.t0) / STEP_S));
        it.node.visible = t >= it.t0;
        const k = 1 - ease(s);
        it.node.position.copy(it.homePos).addScaledVector(it.offset, k);
        q.setFromAxisAngle(it.axis, it.angle * k); it.node.quaternion.copy(it.homeQuat).multiply(q);
        const sc = it.scaleFrom + (1 - it.scaleFrom) * ease(s); it.node.scale.copy(it.homeScale).multiplyScalar(sc);
        it.progress = s; it.placed = t >= it.t0 + STEP_S;
      });
      this.t = t;
    },
    placedCount() { return items.filter((i) => i.placed).length; },
    updateLabels() {
      const w = stage.renderer.domElement.clientWidth || width, h = stage.renderer.domElement.clientHeight || height;
      items.forEach((it, i) => {
        const e = els[i]; const active = this.t >= it.t0 && this.t < it.t0 + STEP_S * 2.2;
        const b = new THREE.Box3().setFromObject(it.node); b.getCenter(tmp); tmp.y = b.max.y + 0.05;
        const p = tmp.clone().project(stage.camera);
        e.style.left = ((p.x + 1) / 2 * w) + 'px'; e.style.top = ((1 - p.y) / 2 * h) + 'px';
        const tr = tearOf(it.name);
        e.innerHTML = `${it.name.replace('_', ' ')}${tr ? `<div style="font-size:17px;opacity:.85">tears at ${tr}</div>` : ''}`;
        e.style.opacity = active ? '1' : '0';
      });
    },
    render() { stage.followSun(new THREE.Vector3(0, 0, 0)); this.updateLabels(); stage.renderer.render(stage.scene, stage.camera); },
    dispose() { els.forEach((e) => e.remove()); },
  };
  stage.camera.fov = 34;
  view.cameraAt = (angle = 0.9, dist = 8.5, h = 2.6) => { stage.camera.position.set(Math.sin(angle) * dist, h, Math.cos(angle) * dist); stage.camera.lookAt(0, 0.55, 0); stage.camera.updateMatrixWorld(); };
  view.cameraAt();
  view.seek(0);
  window.__CRUMPLE_VIEW = view;
  return view;
}
