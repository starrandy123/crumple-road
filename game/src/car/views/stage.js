// A small staging for the car views (sky, sun, ground, fog), not the game world (that is P3's). Palette from DESIGN.md 4.1.
import * as THREE from 'three';
import { makeSky } from '../../world/sky.js';
import { HEX } from '../../world/palette.js';

export function makeStage({ canvas, width, height, pixelRatio = Math.min(devicePixelRatio || 1, 1.5), shadows = true }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(pixelRatio); renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.5;
  renderer.shadowMap.enabled = shadows; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd6e4ea); scene.fog = new THREE.Fog(HEX.haze, 120, 900);
  // P3's sky, light and haze, so the car looks here as it does on the highway (game/src/world/sky.js, index.js)
  scene.background = new THREE.Color(HEX.haze);
  const sunDir = new THREE.Vector3(0.5, 0.82, 0.45).normalize();
  const { dome, envMap } = makeSky(renderer, sunDir); scene.add(dome);
  renderer.toneMappingExposure = 1.28;
  scene.add(new THREE.HemisphereLight('#DADDDF', HEX.hemiGround, 0.42));
  const sun = new THREE.DirectionalLight(HEX.sun, 3.6);
  sun.position.copy(sunDir.clone().multiplyScalar(60)); sun.castShadow = shadows;
  sun.shadow.mapSize.set(2048, 2048); const sc = sun.shadow.camera; sc.left = -15; sc.right = 15; sc.top = 15; sc.bottom = -15; sc.near = 1; sc.far = 140;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun); scene.add(sun.target);
  const padMat = new THREE.MeshLambertMaterial({ color: 0xb9b8b2 });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), padMat);
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const applyEnv = (root) => root.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial || (o.isMesh && o.material && o.material.isMeshPhysicalMaterial)) { o.material.envMap = envMap; o.material.envMapIntensity = 0.55; } });
  const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 1500);
  return { renderer, scene, camera, sun, ground, envMap, applyEnv, resize(w, h) { renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }, followSun(p) { sun.position.copy(sunDir.clone().multiplyScalar(60)).add(p); sun.target.position.copy(p); sun.target.updateMatrixWorld(); } };
}
