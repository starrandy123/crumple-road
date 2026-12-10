// ?debug=1 : every contact point as a red dot, its impulse as an arrow scaled by size, the dented vertices as a heat colour
// (blue 0 to red at the cap), and a list of the last five hits (panel, delta-V, depth, torn or not). Works on any scene with cars.
import * as THREE from 'three';
import { CRUSH } from '../../feel.js';

const heat = (t, out) => { t = Math.min(1, Math.max(0, t)); out.setHSL((1 - t) * 0.667, 1, 0.5); return out; };

export function attachDebug({ scene, cars, container }) {
  const group = new THREE.Group(); scene.add(group);
  const dotGeo = new THREE.SphereGeometry(0.07, 10, 8), dotMat = new THREE.MeshBasicMaterial({ color: 0xff2020, depthTest: false });
  const panel = document.createElement('pre');
  panel.style.cssText = 'position:absolute;left:10px;top:10px;margin:0;padding:8px 10px;background:rgba(0,0,0,.55);color:#fff;font:12px/1.35 ui-monospace,monospace;pointer-events:none;border-radius:4px;white-space:pre';
  (container || document.body).appendChild(panel);
  const shown = new Map(); const c = new THREE.Color();
  const api = {
    heatOn: true,
    update() {
      const lines = [];
      cars.forEach((car, ci) => {
        for (const cr of car.crashes) {
          const key = ci + ':' + cr.id;
          let rec = shown.get(key);
          if (!rec) { rec = { dot: new THREE.Mesh(dotGeo, dotMat), arrow: new THREE.ArrowHelper(new THREE.Vector3(0, 0, 1), new THREE.Vector3(), 1, 0xff2020), seen: -1 }; rec.dot.renderOrder = 10; group.add(rec.dot, rec.arrow); shown.set(key, rec); }
          const w = car.object3d.localToWorld(new THREE.Vector3(...cr.centroid));
          rec.dot.position.copy(w);
          const d = new THREE.Vector3(...cr.dir).transformDirection(car.object3d.matrixWorld).negate();   // the push, outward from the car toward what it hit
          const len = Math.min(3, 0.4 + (cr.impulse || 0) / 12000);
          rec.arrow.position.copy(w).addScaledVector(d, -len); rec.arrow.setDirection(d); rec.arrow.setLength(len, 0.2, 0.12);
        }
        if (api.heatOn && car._debugSeen !== car.steps) {
          for (const p of car.panels) for (const m of p.meshes) {
            if (m.cavity) continue; const col = m.mesh.geometry.getAttribute('color'); if (!col) continue;
            let any = false;
            for (let i = 0; i < m.disp.length; i += 3) { const mag = Math.hypot(m.disp[i], m.disp[i + 1], m.disp[i + 2]); if (mag > 0) { any = true; heat(mag / CRUSH.capFront, c); col.array[i] = c.r; col.array[i + 1] = c.g; col.array[i + 2] = c.b; } }
            if (any) col.needsUpdate = true;
          }
          car._debugSeen = car.steps;
        }
        const recs = car.crashes.slice(-5).reverse();
        lines.push(`car ${ci}  $${car.damage.dollars}  engine ${car.damage.engineHealth.toFixed(0)}`);
        for (const cr of recs) {
          const top = Object.entries(car.damage.parts).filter(([, p]) => p.depth > 0).sort((a, b) => b[1].depth - a[1].depth)[0];
          const torn = Object.entries(car.damage.parts).filter(([, p]) => p.state === 'torn').map(([n]) => n);
          lines.push(`  ${cr.zone.padEnd(5)} dV ${cr.dV.toFixed(0).padStart(3)} km/h  depth ${(cr.applied * 100).toFixed(0).padStart(3)} cm  ${top ? top[0] : '-'}  ${torn.length ? 'torn: ' + torn.join(',') : 'attached'}`);
        }
      });
      panel.textContent = 'DEBUG\n' + lines.join('\n');
    },
    dispose() { scene.remove(group); panel.remove(); },
  };
  return api;
}
