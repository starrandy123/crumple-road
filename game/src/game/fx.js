// EFFECTS (DESIGN 10): glass shards, sparks, a smoke puff from the hood. three.quarks 0.18.0 (MIT): one BatchedRenderer, a ParticleSystem per burst
// (the library's documented pattern: system.emitter into the scene, batch.addSystem, batch.update(dt) every frame). At most GAME.maxParticles alive.
import * as THREE from 'three';
import { BatchedRenderer, ParticleSystem, RenderMode, ConstantValue, IntervalValue, ConstantColor, ColorRange, Vector3 as QV3, Vector4 as QV4, SizeOverLife, PiecewiseBezier, Bezier, ColorOverLife, Gradient, ForceOverLife, ApplyCollision, SphereEmitter, ConeEmitter, RotationOverLife } from 'three.quarks';
import { GAME } from '../feel.js';

function shardTexture() {   // a thin pale triangle with a glint along one edge, partly transparent
  const c = document.createElement('canvas'); c.width = 32; c.height = 64; const g = c.getContext('2d');
  g.beginPath(); g.moveTo(16, 2); g.lineTo(28, 62); g.lineTo(4, 62); g.closePath();
  const gr = g.createLinearGradient(4, 0, 28, 64); gr.addColorStop(0, 'rgba(235,248,255,0.95)'); gr.addColorStop(0.5, 'rgba(190,225,240,0.55)'); gr.addColorStop(1, 'rgba(170,210,230,0.7)');
  g.fillStyle = gr; g.fill(); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; g.beginPath(); g.moveTo(16, 2); g.lineTo(4, 62); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function streakTexture() {   // a bright core fading to both ends: stretched along the velocity it is a spark streak, never a dot
  const c = document.createElement('canvas'); c.width = 16; c.height = 64; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.35, 'rgba(255,240,200,0.9)'); gr.addColorStop(0.8, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0.6)');
  g.fillStyle = gr; g.fillRect(5, 0, 6, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function softTexture(hard = false) {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  if (hard) { g.fillStyle = '#fff'; g.fillRect(8, 8, 48, 48); }
  else { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.45, 'rgba(255,255,255,0.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const hex = (h, a = 1) => { const c = new THREE.Color(h); return new QV4(c.r, c.g, c.b, a); };

export function createFx({ scene }) {
  const batch = new BatchedRenderer(); scene.add(batch);
  const texSoft = softTexture(false), texShard = shardTexture(), texStreak = streakTexture();
  const road = { resolve(pos, normal) { if (pos.y < 0.03) { pos.y = 0.03; normal.set(0, 1, 0); return true; } return false; } };
  const matSpark = new THREE.MeshBasicMaterial({ map: texStreak, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const matShard = new THREE.MeshBasicMaterial({ map: texShard, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const matSmoke = new THREE.MeshBasicMaterial({ map: texSoft, transparent: true, depthWrite: false, fog: false });
  const live = [];                      // { system, dies }
  let clock = 0;

  const alive = () => { let n = 0; for (const l of live) n += l.system.particleNum; for (const s of persistent) n += s.system.particleNum; return n; };
  const persistent = [];

  function emitBurst(pos, o) {
    const room = GAME.maxParticles - alive(); const count = Math.min(o.count, room); if (count <= 0) return null;
    const system = new ParticleSystem({
      duration: 0.05, looping: false, autoDestroy: false, worldSpace: true, material: o.material, renderMode: o.renderMode ?? RenderMode.BillBoard, speedFactor: o.speedFactor ?? 0,
      shape: o.shape ?? new SphereEmitter({ radius: 0.04, thickness: 1, arc: Math.PI * 2 }),
      startLife: o.life, startSpeed: o.speed, startSize: o.size, startRotation: o.rotation ?? new ConstantValue(0), startColor: o.color,
      emissionOverTime: new ConstantValue(0), emissionBursts: [{ time: 0, count: new ConstantValue(count), cycle: 1, interval: 0.01, probability: 1 }],
      behaviors: o.behaviors,
    });
    system.emitter.position.copy(pos); scene.add(system.emitter); batch.addSystem(system);
    live.push({ system, dies: clock + (o.maxLife ?? 1.5) + 0.2 });
    return system;
  }

  const api = {
    batch,
    /** a spray of sparks at a hit or a scrape; `dir` biases them along the hit */
    sparks(pos, strength = 1) {
      emitBurst(pos, { count: Math.round(14 + 18 * strength), material: matSpark, life: new IntervalValue(0.2, 0.4), speed: new IntervalValue(4, 10 + 6 * strength), size: new IntervalValue(0.025, 0.05), maxLife: 0.4,
        color: new ColorRange(hex('#FFC65A'), hex('#FFF4C8')), renderMode: RenderMode.StretchedBillBoard, speedFactor: 0.07,
        behaviors: [new ForceOverLife(new ConstantValue(0), new ConstantValue(-12), new ConstantValue(0)), new ApplyCollision(road, 0.3), new ColorOverLife(new Gradient([[new QV3(1, 0.95, 0.7), 0], [new QV3(1, 0.5, 0.12), 1]], [[1, 0], [1, 0.6], [0, 1]]))] });
    },
    /** glass: thin pale shards (2 to 5 cm) that tumble, land on the road and lie there a moment */
    glass(pos, strength = 1) {
      emitBurst(pos, { count: Math.round(22 + 26 * strength), material: matShard, life: new IntervalValue(1.1, 1.8), speed: new IntervalValue(1.2, 5), size: new IntervalValue(0.03, 0.07), maxLife: 1.8,
        rotation: new IntervalValue(0, Math.PI * 2), color: new ColorRange(hex('#EAF6FF', 0.9), hex('#BFDDEB', 0.7)),
        behaviors: [new ForceOverLife(new ConstantValue(0), new ConstantValue(-9.5), new ConstantValue(0)), new ApplyCollision(road, 0.12), new RotationOverLife(new IntervalValue(-12, 12)), new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0]], [[1, 0], [1, 0.75], [0, 1]]))] });
    },
    /** a one-off puff of dust and smoke (a hit's cloud) */
    puff(pos, dark = false) {
      emitBurst(pos, { count: 7, material: matSmoke, life: new IntervalValue(0.7, 1.2), speed: new IntervalValue(0.6, 2), size: new IntervalValue(0.5, 0.9), maxLife: 1.2,
        color: new ColorRange(hex(dark ? '#5A5A5A' : '#A0A0A0', 0.55), hex(dark ? '#3A3A3A' : '#C8C8C8', 0.4)),
        behaviors: [new SizeOverLife(new PiecewiseBezier([[new Bezier(0.5, 0.9, 1.3, 1.8), 0]])), new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0]], [[0.7, 0], [0, 1]]))] });
    },
    /** engine smoke: a continuous light puff stream (under 60 health) or dark and steady (under 30), from `pos` */
    smokeSystem(dark) {
      const system = new ParticleSystem({
        duration: 1, looping: true, autoDestroy: false, worldSpace: true, material: matSmoke, renderMode: RenderMode.BillBoard,
        shape: new ConeEmitter({ radius: 0.12, angle: 0.25, thickness: 1, arc: Math.PI * 2 }),
        startLife: new IntervalValue(0.9, 1.5), startSpeed: new IntervalValue(1.2, 2.4), startSize: new IntervalValue(0.28, 0.5), startRotation: new IntervalValue(0, 6),
        startColor: new ColorRange(hex(dark ? '#4A4A4A' : '#9A9A9A', 0.7), hex(dark ? '#2C2C2C' : '#BEBEBE', 0.55)),
        emissionOverTime: new ConstantValue(0),
        behaviors: [new SizeOverLife(new PiecewiseBezier([[new Bezier(0.6, 1.0, 1.7, 2.6), 0]])), new ColorOverLife(new Gradient([[new QV3(1, 1, 1), 0]], [[0.9, 0], [0, 1]])), new ForceOverLife(new ConstantValue(0), new ConstantValue(1.2), new ConstantValue(0))],
      });
      system.emitter.rotation.x = -Math.PI / 2;   // the cone points up
      scene.add(system.emitter); batch.addSystem(system);
      const s = { system, dark, rate: 0 };
      persistent.push(s); return s;
    },
    setSmoke(s, rate, pos) { if (s.rate !== rate) { s.rate = rate; s.system.emissionOverTime = new ConstantValue(rate); } if (pos) s.system.emitter.position.copy(pos); },
    update(dt) {
      clock += dt; batch.update(dt);
      for (let i = live.length - 1; i >= 0; i--) { const l = live[i]; if (clock >= l.dies) { scene.remove(l.system.emitter); batch.deleteSystem(l.system); l.system.dispose?.(); live.splice(i, 1); } }
    },
    clear() { for (const l of live) { scene.remove(l.system.emitter); batch.deleteSystem(l.system); } live.length = 0; for (const s of persistent) { s.rate = 0; s.system.emissionOverTime = new ConstantValue(0); s.system.particles.length = 0; s.system.particleNum = 0; } },
    alive,
    /** world positions of every live particle (the attract test counts those inside the camera's frustum) */
    positions() { const out = []; for (const l of live) for (let i = 0; i < l.system.particleNum; i++) { const q = l.system.particles[i]; if (q) out.push([q.position.x, q.position.y, q.position.z]); } return out; },
    get persistentSystems() { return persistent; },
  };
  return api;
}
