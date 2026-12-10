// A gradient dome (zenith -> haze, the haze colour is the fog colour) plus a pale sun glow; its PMREM is the paint's environment map.
import * as THREE from 'three';
import { HEX } from './palette.js';

function domeMaterial() {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(HEX.skyZenith) }, hor: { value: new THREE.Color(HEX.haze) }, sunDir: { value: new THREE.Vector3(0.5, 0.82, 0.45).normalize() }, sunCol: { value: new THREE.Color(HEX.sun) } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }',
    fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vD;
      void main(){ float h = clamp(vD.y, 0.0, 1.0); float t = smoothstep(0.0, 0.62, h);
        vec3 c = mix(hor, top, t);
        float s = max(dot(normalize(vD), sunDir), 0.0);
        c += sunCol * (pow(s, 600.0) * 0.9 + pow(s, 14.0) * 0.12);
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
export function makeSky(renderer, sunDir) {
  const mat = domeMaterial(); mat.uniforms.sunDir.value.copy(sunDir);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), mat);
  dome.renderOrder = -10; dome.frustumCulled = false;
  dome.onBeforeRender = (r, s, cam) => dome.position.copy(cam.position);
  // environment: render the same dome plus a dim asphalt-grey ground (P2b: it was grass green and tinted every mirror and paint) into a PMREM
  const envScene = new THREE.Scene();
  const d2 = new THREE.Mesh(new THREE.SphereGeometry(100, 24, 12), mat.clone()); envScene.add(d2);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 16).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#5A5E62' }));
  ground.position.y = -1; envScene.add(ground);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(envScene, 0, 0.1, 500); const envMap = rt.texture, envSize = [rt.width, rt.height]; pm.dispose();
  return { dome, envMap, envSize };
}
