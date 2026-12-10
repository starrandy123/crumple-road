// H2 film rig: the hero hits a wall with its corner (or a door-side scene) on the manual clock; the page steps and renders by hand so a clip is frame-stepped.
import * as THREE from 'three';
import { createPhysics } from '../physics.js';
import { loadCarFamily } from '../models.js';
import { makeStage } from './stage.js';
import { attachDrive } from '../drive.js';

export async function setupFilm({ canvas, W, H, kind }) {
  const family = await loadCarFamily();
  const stage = makeStage({ canvas, width: W, height: H, pixelRatio: 1 });
  const phys = await createPhysics({ seed: 1 }), car = family.makeHero({ seed: 1 });
  stage.scene.add(car.object3d);
  const v = 40 / 3.6, ext = -car.shell.min.z, dist = v * 0.8 + ext;
  phys.addStaticBox({ center: [0, -1, 0], half: [300, 1, 300], kind: 'road', friction: 1.0 });
  const wallId = phys.addStaticBox({ center: [0, 1.5, -(dist + 1)], half: [12, 2, 1], kind: 'barrier' });
  const wall = new THREE.Mesh(new THREE.BoxGeometry(24, 4, 2), new THREE.MeshStandardMaterial({ color: 0x9ca0a4, roughness: 0.85 })); wall.position.set(0, 1.5, -(dist + 1)); wall.castShadow = wall.receiveShadow = true; stage.scene.add(wall);
  car.attach(phys, { position: [0, 0.75, 0], speedKmh: 0, seed: 1 }); attachDrive(car, phys);
  const tick = () => { car.drive.update(); phys.step(); car.update(); car.drive.syncWheels(); };
  for (let i = 0; i < 45; i++) tick();
  const lat = kind === 'door' ? 0.8 : 0.8;
  phys.removeBody(wallId); const wid2 = phys.addStaticBox({ center: [lat * 0 + 0, 1.5, -(dist + 1)], half: [12, 2, 1], kind: 'barrier' });
  car.handle.setVelocity([0, 0, -v]); for (let i = 0; i < 4; i++) car.drive.constraint.GetWheel(i).SetAngularVelocity(-1 * v / car.model.spec.radius);
  let n = 0, wallGone = false;
  const cam = stage.camera; cam.fov = 46; cam.updateProjectionMatrix();
  const api = {
    car, time: () => car.time,
    step() {
      n++;
      const t0 = car.crashes.length ? car.crashes[0].t0 : null;
      if (kind === 'corner' && t0 !== null && car.time > t0 + 1.4) { if (!wallGone) { phys.removeBody(wid2); wall.visible = false; wallGone = true; } car.handle.setVelocity([0, 0, -(Math.min(50, (car.time - t0 - 1.4) * 25 + 5)) / 3.6]); }
      if (kind === 'door' && t0 !== null && car.time > t0 + 1.2) { if (!wallGone) { phys.removeBody(wid2); wall.visible = false; wallGone = true; api.brakeAt = car.time; } const dt = car.time - api.brakeAt; car.handle.setVelocity([0, 0, -(dt < 0.25 ? 11.1 : Math.max(0, 11.1 - 8 * (dt - 0.25)))]); }
      tick();
    },
    render() {
      const p = car.handle.pose().p; const side = kind === 'door' ? 6.8 : -7.4;
      cam.position.set(p[0] + side, 1.35, p[2] - (kind === 'door' ? -0.3 : 1.6)); cam.lookAt(p[0], 0.5, p[2] - (kind === 'door' ? 0.0 : 1.8)); cam.updateMatrixWorld(true);
      stage.renderer.render(stage.scene, cam);
    },
  };
  window.__H2 = api; return api;
}
