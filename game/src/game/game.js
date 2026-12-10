// CRUMPLE ROAD: THE GAME (P4). One fixed 1/60 s step with an accumulator and a time scale; the render interpolates every body between the last
// two steps. Modes: loading -> attract (DESIGN 2: a REAL seeded crash through the same car code) -> play -> (replay) -> totaled -> play ...
// The car (game/src/car), the world (game/src/world) and the traffic (game/src/traffic) are used through their APIs and never edited.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, HueSaturationEffect, BrightnessContrastEffect, VignetteEffect, ToneMappingEffect, ToneMappingMode } from 'postprocessing';
import { createWorld } from '../world/index.js';
import { createTraffic } from '../traffic/index.js';
import { createPhysics } from '../car/physics.js';
import { loadCarFamily } from '../car/models.js';
import { attachDrive } from '../car/drive.js';
import { attachDebug } from '../car/views/debug.js';
import { STEP, GAME } from '../feel.js';
import { createUI } from './hud.js';
import { lineFor, ZONE_LINE } from './feed.js';
import { createFx } from './fx.js';
import { createTyreFx, TYRE } from './tyrefx.js';
import { createWreckCam, WRECK, rayBox } from './wreckcam.js';
import { createReplay } from './replay.js';
import { createAudio } from './audio.js';

const G = GAME, A = GAME.attract;
const KMH = 3.6, clamp = (x, a, b) => Math.min(b, Math.max(a, x)), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

export async function createGame({ canvas, q }) {
  const seed = +(q.get('seed') || 1), manual = q.has('manual'), shot = q.get('shot') === '1';
  const W0 = +(q.get('w') || innerWidth), H0 = +(q.get('h') || innerHeight);
  const coarse = matchMedia('(any-pointer: coarse)').matches || q.get('touch') === '1';
  const ui = createUI({ touch: q.has('touch') ? q.get('touch') === '1' : undefined });
  document.getElementById('boot')?.remove(); ui.setLoading(0.05, 'LOADING');
  // THE PIXEL BUDGET (B1 round 1, the platform pass's phone memory failure): the drawing buffer is at most one 1080p frame of pixels on any screen under 1000 CSS px on its short side,
  // whatever the pointer says (that pass is not 'coarse': it drew 780x1688 buffers at 4 samples), at most 2 samples there, and the budget is asked again at every size.
  const PIXEL_BUDGET = 1920 * 1080;
  const smallScreen = (w, h) => Math.min(w, h) < 1000, lean = coarse || smallScreen(W0, H0);
  const fitPixelRatio = (w, h) => { let pr = q.has('pr') ? +q.get('pr') : Math.min(devicePixelRatio || 1, lean || smallScreen(w, h) ? 1.5 : 2); if (smallScreen(w, h)) pr = Math.min(pr, Math.sqrt(PIXEL_BUDGET / (w * h))); return pr; };
  const pixelRatio = fitPixelRatio(W0, H0);
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: manual });
  renderer.setPixelRatio(pixelRatio); renderer.setSize(W0, H0, false);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, W0 / H0, 0.1, 1600);

  const t0 = performance.now();
  const [family, phys] = await Promise.all([loadCarFamily(), createPhysics({ seed })]);
  ui.setLoading(0.45, 'LOADING');
  const world = await createWorld({ scene, renderer, seed, phone: coarse });
  const staticIds = new Map();    // the world's collider id -> the physics id (they are different numberings)
  // The rails hold at every speed (P5's walk lost a car over the 0.86 m rail at x = 9.9): each rail gets a tall, thick backing wall just outside it, overlapping the next chunk by 0.5 m.
  const colliders = new Map();   // the wreck camera's ray reads the walls it must stay out of
  world.colliders.onAdd((c) => {
    colliders.set(c.id, c);
    const ids = [phys.addStaticBox(c)];
    if (c.kind === 'rail') { const sg = Math.sign(c.center[0]) || 1; ids.push(phys.addStaticBox({ center: [c.center[0] + sg * 0.6, 1.6, c.center[2]], half: [0.5, 1.6, c.half[2] + 0.5], quat: c.quat, kind: 'rail' })); }
    staticIds.set(c.id, ids);
  });
  world.colliders.onRemove((c) => { colliders.delete(c.id); const ids = staticIds.get(c.id); if (ids) for (const id of ids) phys.removeBody(id); staticIds.delete(c.id); });
  const traffic = createTraffic({ scene, phys, family, seed });
  clearTraffic();
  const hero = family.makeHero({ seed }); scene.add(hero.object3d);
  hero.object3d.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial) o.material.envMap = world.envMap; });
  world.setShadowTarget(hero.object3d);
  // the phone's draw-call budget (R12, under 120): only the body shell casts the car's shadow (the shadow pass draws every caster twice; the doors, hood, glass and lights sit inside its footprint)
  for (const [n, p] of hero.parts) if (n !== 'body') p.node.traverse((o) => { if (o.isMesh) o.castShadow = false; });
  ui.setLoading(0.8, 'LOADING');
  hero.attach(phys, { position: [G.startLaneX, G.startY, -100], speedKmh: 0, seed });
  const drive = attachDrive(hero, phys);
  if (!manual) await hero.startGeometryWorker();   // T1: a hit's dent is written off the main thread (a held clock, tests and films, writes it inline: the same function)
  const fx = createFx({ scene });
  const tyre = createTyreFx({ scene }), wreck = createWreckCam();   // W1 item 10: ported skids and dust (racing-game), the wreck camera (DESIGN_V2 4.4)
  const audio = createAudio();
  const unlockAudio = () => audio.unlock(); addEventListener('pointerdown', unlockAudio, true); addEventListener('keydown', unlockAudio, true);
  const smokeLight = fx.smokeSystem(false), smokeDark = fx.smokeSystem(true);
  // W1 item 4c: every program a hit will need is compiled now, not at the first impact (the crush voids, the glass crack, the debris and the fx are invisible until a hit, and a hidden object is never compiled)
  hero._showCavities?.(true); renderer.compile(scene, camera); hero._showCavities?.(false);
  const replay = createReplay({ scene, hero, phys, traffic, fx, camera, audio });
  const debug = q.get('debug') === '1' ? attachDebug({ scene, cars: [hero], container: document.body }) : null;
  const loadMs = Math.round(performance.now() - t0);

  // ------------------------------------------------------------------ the post look: ONLY in the replay and the attract shot (DESIGN 4.2)
  let composer = null;
  function getComposer() {
    if (composer) return composer;
    composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: lean ? 2 : 4 });
    composer.addPass(new RenderPass(scene, camera));
    const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
    composer.addPass(new EffectPass(camera, tone, new HueSaturationEffect({ saturation: -0.2 }), new BrightnessContrastEffect({ contrast: 0.12 }), new VignetteEffect({ darkness: 0.45, offset: 0.35 })));
    composer.setSize(W0, H0, false);
    return composer;
  }

  // ------------------------------------------------------------------ state
  const S = {
    mode: 'loading', wall: 0, acc: 0, simSteps: 0, run: 0,
    attractT: 0, truck: null, attractHitStep: -1,
    crashes: [], seen: new WeakSet(), tearLog: [], lastDollars: 0, lastReplayEnd: -1e9, replayRequest: null, replayCount: 0,
    shake: null, camX: 0, camYawSmooth: 0, fovSpeed: 100, totaledAt: -1, orbit: null, lastScrape: -1e9,
    vHist: [], offT: 0, sideT: 0, recoveries: 0, replayDV: 0, evLog: [], feedSaid: new Set(), lastGlassT: -1e9, pending: [], snapshots: { atPause: null, atResume: null }, lastReplayLog: null, freshMs: 0,
  };
  const tr = new Map();   // interpolation: object -> { pp, pq, cp, cq }
  function trackedObjects() {
    const l = [hero.object3d]; for (const v of traffic.vehicles) l.push(v.object3d); if (S.truck) l.push(S.truck.object3d); for (const d of hero.debris) l.push(d.part.node); return l;
  }
  function captureTracked() {
    const list = trackedObjects(), set = new Set(list);
    for (const o of list) { let r = tr.get(o); if (!r) { r = { pp: o.position.clone(), pq: o.quaternion.clone(), cp: o.position.clone(), cq: o.quaternion.clone() }; tr.set(o, r); } else { r.pp.copy(r.cp); r.pq.copy(r.cq); r.cp.copy(o.position); r.cq.copy(o.quaternion); } }
    for (const o of [...tr.keys()]) if (!set.has(o)) tr.delete(o);
  }
  const restoreTracked = () => { for (const [o, r] of tr) { o.position.copy(r.cp); o.quaternion.copy(r.cq); } };
  const interpTracked = (a) => { for (const [o, r] of tr) { o.position.lerpVectors(r.pp, r.cp, a); o.quaternion.slerpQuaternions(r.pq, r.cq, a); } };

  // a vehicle that rests exactly on the road reports a contact with it at its lane speed (80 to 90 km/h) and turns dynamic at once: lift it 4 cm (P3's spawn is not touched)
  const LIFT = 0.04;
  function liftTraffic() { for (const v of traffic.vehicles) if (!v._lifted) { v._lifted = true; v.pos.y += LIFT; if (!v.handle.isDynamic) v.handle.setPose(v.pos, v.quat); envFor(v.object3d); } }
  function envFor(o) { if (o.userData._env) return; o.userData._env = true; o.traverse((m) => { if (m.isMesh) m.castShadow = false; }); o.traverse((m) => { if (m.isMesh && m.material && m.material.isMeshStandardMaterial) { m.material.envMap = world.envMap; m.material.envMapIntensity = Math.max(m.material.envMapIntensity ?? 1, 0.9); } }); }
  function clearTraffic() { while (traffic.vehicles.length) { const v = traffic.vehicles[0]; scene.remove(v.object3d); phys.removeBody(v.handle); traffic.vehicles.splice(0, 1); } }

  // ------------------------------------------------------------------ the car: a fresh one at speed, in one place
  function placeHero(x, z, kmh) {
    hero.repair();
    for (let i = 0; i < 4; i++) hero.handle.setZoneOffset(i, 0);
    const J = phys.raw.Jolt, bi = phys.raw.bodyInterface;
    hero.handle.setPose([x, G.startY, z], [0, 0, 0, 1]); hero.handle.setVelocity([0, 0, 0]); bi.SetAngularVelocity(hero.handle.body.GetID(), new J.Vec3(0, 0, 0));
    Object.assign(drive, { angle: 0, integ: 0, stuckT: 0, recoverT: 0, throttleOut: 0, steer: 0, gas: false, brake: false }); drive.events.length = 0; hero.events.length = 0;
    for (let i = 0; i < 4; i++) drive.constraint.GetWheel(i).SetAngularVelocity(0);
    for (let i = 0; i < G.settleSteps; i++) { drive.update(); phys.step(); hero.update(); drive.syncWheels(); }
    const v = kmh / KMH; hero.handle.setVelocity([0, 0, -v]);
    for (let i = 0; i < 4; i++) drive.constraint.GetWheel(i).SetAngularVelocity(-v / hero.model.spec.radius);
    phys.ring.length = 0; tr.clear(); captureTracked();
    S.crashes.length = 0; S.pending.length = 0; S.tearLog.length = 0; S.evLog.length = 0; S.feedSaid.clear(); ui.feed.clear(); wreck.reset(); tyre.clear(); S.replayRequest = null; S.shake = null; S.totaledAt = -1; S.lastDollars = 0;
  }

  // ------------------------------------------------------------------ modes
  function startAttract() {
    S.mode = 'attract'; S.attractT = 0; S.acc = 0; S.run++; S.attractHitStep = -1; S.attractHitWall = -1; S.seen = new WeakSet();
    clearTraffic(); fx.clear(); removeTruck();
    world.update(new THREE.Vector3(0, 0, A.impactZ), { all: true });   // the road under the shot exists before anything is placed on it
    ui.setHudVisible(false); ui.setPadsVisible(false); ui.hideTotaled(); ui.setAttractText(0); ui.resetHud();
    const kind = 'boxtruck', t = family.makeTraffic(kind, '#E6E6E2'); scene.add(t.object3d); envFor(t.object3d);
    const T = A.hitAt, rear0 = A.impactZ + (A.truckKmh / KMH) * T, cz = rear0 - t.half[2];
    t.object3d.position.set(A.laneX, t.half[1] + LIFT, cz); t.object3d.updateMatrixWorld(true);
    const handle = phys.addKinematicVehicle({ object3d: t.object3d, half: t.half, mass: t.mass, kind });
    S.truck = { object3d: t.object3d, handle, pos: new THREE.Vector3(A.laneX, t.half[1] + LIFT, cz), quat: new THREE.Quaternion() };
    handle.setPose(S.truck.pos, S.truck.quat);
    const heroZ = rear0 + A.gap - hero.shell.min.z;
    placeHero(A.laneX + A.heroOffsetX, heroZ, A.heroKmh);
    S.truck.pos.set(A.laneX, t.half[1] + LIFT, cz); handle.setPose(S.truck.pos, S.truck.quat); t.object3d.position.copy(S.truck.pos); tr.clear(); captureTracked();
    world.update(new THREE.Vector3(0, 0, A.impactZ), { all: true });
    camera.aspect = W / H; camera.updateProjectionMatrix();
  }
  function removeTruck() { if (!S.truck) return; scene.remove(S.truck.object3d); phys.removeBody(S.truck.handle); S.truck = null; }
  function startPlay() {
    const z = hero.handle.pose().p[2];
    removeTruck(); fx.clear(); clearTraffic();
    world.update(new THREE.Vector3(G.startLaneX, 0, z), { all: true });
    S.run++;
    placeHero(G.startLaneX, z, G.startKmh);
    traffic.reset(seed + S.run, z); liftTraffic();
    ui.resetHud(); ui.hideTotaled(); ui.setAttractText(0); ui.setHudVisible(true); ui.setPadsVisible(true); ui.setOutline(hero);
    S.mode = 'play'; S.acc = 0; S.camX = G.startLaneX; S.fovSpeed = G.startKmh; S.orbit = null;
    camera.fov = chaseFov(); camera.updateProjectionMatrix();
  }
  function freshCar() { const t = performance.now(); startPlay(); S.freshMs = performance.now() - t; }
  function enterTotaled() {
    S.mode = 'totaled'; S.orbit = { a: 0, blend: 0 };
    ui.showTotaled(hero.damage.dollars, hero.damage.crashes);
  }

  // ------------------------------------------------------------------ the sim step
  function timeScale() {
    if (S.mode !== 'attract') return 1;
    const t = S.attractT;
    if (t < A.easeStart) return 1;
    if (t < A.easeStart + A.easeSeconds) return 1 + (A.slowScale - 1) * smooth((t - A.easeStart) / A.easeSeconds);
    if (t < A.easeBack) return A.slowScale;
    if (t < A.easeBack + A.easeBackSeconds) return A.slowScale + (1 - A.slowScale) * smooth((t - A.easeBack) / A.easeBackSeconds);
    return 1;
  }
  // the attract's scripted driver: flat out up to the impact, then off the gas and counter-steering to stay straight in the lane (inputs through the same drive code)
  function attractInput() {
    if (S.attractHitStep < 0) return { steer: 0, gas: true, brake: false };
    const q = hero.handle.pose().q, yaw = new THREE.Euler().setFromQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3]), 'YXZ').y, x = hero.handle.pose().p[0];
    return { steer: clamp(yaw * 5 - (x - A.laneX) * 0.4, -1, 1), gas: false, brake: false };
  }
  // The recovery clause (round: P5's walk): a car OFF THE ROAD for 1 s (|x| > 11 or y < -1) or ON ITS SIDE for 3 s (up.y < 0.5) at any speed is set back in the nearest lane,
  // upright, at cruise speed. Only while playing: never in the replay, the attract or the totaled screen.
  function recoverClause() {
    if (S.mode !== 'play') { S.offT = S.sideT = 0; return; }
    const { p, q } = hero.handle.pose(), up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3]));
    const off = Math.abs(p[0]) > G.offRoadX || p[1] < G.offRoadY, side = up.y < G.sideUpY;
    S.offT = off ? S.offT + STEP : 0; S.sideT = side ? S.sideT + STEP : 0;
    if (S.offT >= G.offRoadSeconds || S.sideT >= G.sideSeconds) {
      const J = phys.raw.Jolt, bi = phys.raw.bodyInterface, lane = Math.abs(p[0] - G.startLaneX) < Math.abs(p[0] - 5.4) ? G.startLaneX : 5.4, v = G.startKmh / KMH;
      hero.handle.setPose([lane, G.startY, p[2]], [0, 0, 0, 1]); hero.handle.setVelocity([0, 0, -v]); bi.SetAngularVelocity(hero.handle.body.GetID(), new J.Vec3(0, 0, 0));
      for (let i = 0; i < 4; i++) drive.constraint.GetWheel(i).SetAngularVelocity(-v / hero.model.spec.radius);
      Object.assign(drive, { angle: 0, integ: 0, stuckT: 0, recoverT: 0 }); drive.recovered = (drive.recovered || 0) + 1; drive.events.push({ type: 'recovered', t: hero.time });
      S.offT = S.sideT = 0; S.recoveries = (S.recoveries || 0) + 1; tr.clear(); captureTracked();
    }
  }
  function simStep() {
    const inp = S.mode === 'attract' ? attractInput() : (S.mode === 'totaled' ? { steer: 0, gas: false, brake: true } : ui.input.read());
    drive.steer = inp.steer; drive.gas = !!inp.gas; drive.brake = !!inp.brake; ui.setReverse(drive.reversing);
    const hp = hero.handle.pose().p;
    if (S.mode !== 'attract') { traffic.update(STEP, hp[2]); liftTraffic(); }
    else if (S.truck && S.truck.handle.isDynamic && S.attractHitStep >= 0 && S.simSteps - S.attractHitStep > 6 && S.simSteps - S.attractHitStep < 12) { const J = phys.raw.Jolt; phys.raw.bodyInterface.SetLinearVelocity(S.truck.handle.body.GetID(), new J.Vec3(0, 0, -A.truckAfterKmh / KMH)); }   // the truck brakes hard after the hit, so the wreck stays in the shot
    else if (S.truck && !S.truck.handle.isDynamic) { S.truck.pos.z -= (A.truckKmh / KMH) * STEP; S.truck.handle.setPose(S.truck.pos, S.truck.quat); }
    if (S.mode === 'attract' && S.attractHitStep < 0) { const v = hero.handle.velocity(), want = -A.heroKmh / KMH; if (v[2] > want) hero.handle.setVelocity([v[0], v[1], want]); }   // the scripted run holds its speed up to the impact; the crash itself is Jolt's
    drive.update(); phys.step(); hero.update(); drive.syncWheels();
    if (!S.truck || S.truck.handle.isDynamic) { /* physics writes dynamic bodies */ }
    for (const v of traffic.vehicles) if (!v.handle.isDynamic) { v.object3d.position.copy(v.pos); v.object3d.quaternion.copy(v.quat); }
    if (S.truck && !S.truck.handle.isDynamic) { S.truck.object3d.position.copy(S.truck.pos); S.truck.object3d.quaternion.copy(S.truck.quat); }
    for (const v of traffic.vehicles) if (Math.abs(v.pos.z - hp[2]) > G.trafficDrawM) v.object3d.visible = false;   // beyond this they are a few pixels in haze: the phone's draw calls
    S.simSteps++;
    recoverClause();
    afterStep();
  }
  const heroWorld = (local) => hero.object3d.localToWorld(new THREE.Vector3(...local));
  function afterStep() {
    const lastRing = phys.ring.length ? phys.ring[phys.ring.length - 1].step : 0;
    S.vHist.push(hero.handle.velocity()); if (S.vHist.length > 8) S.vHist.shift();
    // new hits on the hero
    for (const rec of hero.hits) if (!S.seen.has(rec)) {
      S.seen.add(rec);
      const P = heroWorld(rec.point), dV = rec.crash.dV;
      if (S.mode === 'attract' && S.attractHitStep < 0) { S.attractHitStep = S.simSteps; S.attractHitWall = S.attractT; }
      if (S.mode === 'play') wreck.hit(dV);
      fx.sparks(P, clamp(dV / 60, 0.3, 1.5)); audio.crunch(Math.max(dV, rec.dVkmh || 0));
      S.shake = { t0: S.wall, amp: G.shakeMetresPer10Kmh * dV / 10, rec };
      if (S.mode === 'play') S.pending.push({ rec, t0: hero.time, impactStep: lastRing, dollarsBefore: S.lastDollars, popped: false, checked: false, vBefore: S.vHist[Math.max(0, S.vHist.length - 4)] || hero.handle.velocity(), dV });
    }
    if (S.shake && S.shake.rec) S.shake.amp = Math.max(S.shake.amp, G.shakeMetresPer10Kmh * S.shake.rec.crash.dV / 10);
    // events: glass, torn parts, a wheel that is gone
    for (const ev of hero.events) {
      if (S.mode === 'play') S.evLog.push({ type: ev.type, name: ev.name, t: ev.t });
      if (ev.type === 'glass' || ev.type === 'smash') { const P = ev.point ? new THREE.Vector3(...ev.point) : heroWorld([0, 0.9, -1.2]); if (ev.type === 'glass') { fx.glass(P, 1); audio.glass(); S.lastGlassT = hero.time; } else { fx.sparks(P, 0.6); fx.glass(P, 0.5); } }   // a lamp or a mirror: sparks and lens shards
      else if (ev.type === 'crack') { fx.glass(heroWorld([0, 0.95, -0.9]), 0.4); audio.glass(); S.lastGlassT = hero.time; }
      else if (ev.type === 'tear') { S.tearLog.push({ name: ev.name, t: ev.t }); fx.puff(heroWorld([0, 0.6, -1.5])); }
      else if (ev.type === 'wheel_off') fx.sparks(heroWorld([0, 0.1, 0]), 0.8);
      if (S.mode === 'play' && ev.type === 'state') ui.feed.fromEvent(ev);   // W1 item 9: the damage feed's lines, one per part state change
    }
    if (S.mode === 'play') feedExtras();
    hero.events.length = 0;
    // scrape: a gone wheel drags
    if (drive.scraping() && drive.forwardSpeedKmh() > 12 && hero.time - S.lastScrape > 0.07) { S.lastScrape = hero.time; const w = hero.wheels.find((x) => x.off); if (w) fx.sparks(heroWorld([w.hub.x, 0.05, w.hub.z]), 0.35); }
    if (S.mode === 'play' || S.mode === 'totaled') {
      // the counter
      const D = hero.damage;
      for (const c of S.pending) {
        if (hero.time - c.t0 <= G.severitySeconds) { const v = hero.handle.velocity(), b = c.vBefore; c.dV = Math.max(c.dV, c.rec.crash.dV, Math.hypot(v[0] - b[0], v[1] - b[1], v[2] - b[2]) * KMH); }
        if (!c.popped && hero.time - c.t0 >= G.popAfterSeconds) { c.popped = true; if (c.dV >= G.crashMinKmh) ui.pop(D.dollars - c.dollarsBefore); }
        if (!c.checked && hero.time - c.t0 >= G.replayStartAfter && !hero.settling) {   // the hit's geometry is written in slices (B1 round 1): the replay waits for the snapshots
          c.checked = true;
          if (S.mode === 'play' && !replay.active && !S.replayRequest && c.dV >= G.replayMinKmh && S.wall - S.lastReplayEnd >= G.replayGapSeconds && c.rec.snapshots && c.rec.snapshots.length) S.replayRequest = c;
        }
      }
      S.pending = S.pending.filter((c) => !(c.popped && c.checked));
      S.lastDollars = D.dollars;
      if (S.mode === 'play' && drive.totaled() && S.totaledAt < 0) S.totaledAt = S.wall;
      if (S.mode === 'play' && S.totaledAt >= 0 && !S.replayRequest && (Math.abs(drive.forwardSpeedKmh()) < G.totaledStopKmh || S.wall - S.totaledAt > G.totaledMaxWait)) enterTotaled();
    }
  }

  // ported skids and dust: the wheels' contacts and the body's slip, measured each frame (item 10)
  const _fw = new THREE.Vector3(), _rt = new THREE.Vector3(), _q = new THREE.Quaternion(), _wp = new THREE.Vector3();
  function tyreStep(dt) {
    if (S.mode !== 'play' && S.mode !== 'totaled') return;
    const pose = hero.handle.pose(), v = hero.handle.velocity(); _q.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]);
    _fw.set(0, 0, -1).applyQuaternion(_q); _rt.set(1, 0, 0).applyQuaternion(_q);
    const speedMs = Math.hypot(v[0], v[2]), vLong = v[0] * _fw.x + v[2] * _fw.z, vLat = v[0] * _rt.x + v[2] * _rt.z;
    const grounded = Math.abs(v[1]) < 2 && pose.p[1] < G.startY + 0.6;
    const wheels = hero.wheels.map((w) => { hero.object3d.localToWorld(_wp.copy(w.pivot.position)); return { x: _wp.x, y: 0.02, z: _wp.z, onGround: grounded && !w.off }; });
    tyre.step(dt, wheels, { speedMs, vLong, vLat, brake: !!drive.brake, yaw: new THREE.Euler().setFromQuaternion(_q, 'YXZ').y, vLongX: v[0], vLongZ: v[2] });
  }
  // the feed's lines that are not one part's state: the body's crush by zone, a bent wheel, the engine's steam and smoke (DESIGN_V2 4.3)
  function feedExtras() {
    const say = (key, text, cost = 0) => { if (S.feedSaid.has(key)) return; S.feedSaid.add(key); ui.feed.push(text, cost, hero.time); ui.feed.log.push({ t: hero.time, text, cost }); };
    for (const c of hero.crashes) { const z = ZONE_LINE[c.zone]; if (z && c.target > 0.12 && c.t0 !== undefined) say('zone' + c.t0 + z, z); }
    hero.wheels.forEach((w, i) => { if (w.bend > 12 && !w.off) say('bent' + i + '_' + hero.damage.crashes, 'WHEEL BENT', 0); });
    const h = hero.damage.engineHealth; if (h < 60) say('steam' + hero.damage.crashes, 'ENGINE STEAMING'); if (h < 30) say('smoke' + hero.damage.crashes, 'ENGINE SMOKING');
  }
  // ------------------------------------------------------------------ the replay
  const poseDump = () => trackedObjects().map((o) => [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w]);
  const panelHash = () => { let h = 2166136261 >>> 0; for (const p of hero.panels) { const a = hero.getPanelPositions(p.name); for (let i = 0; i < a.length; i += 7) h = Math.imul(h ^ Math.round(a[i] * 1e5), 16777619) >>> 0; } return h; };
  function startReplay(c) {
    S.replayRequest = null; S.replayCount++;
    const rec = c.rec, tNow = hero.time; S.replayDelay = tNow - rec.t;
    const tornNames = S.tearLog.filter((e) => e.t >= rec.t - 0.01).map((e) => e.name);
    const glass = S.lastGlassT >= rec.t - 0.01;
    const P = heroWorld(rec.point);
    if (manual) S.snapshots.atPause = { poses: poseDump(), hash: hero.snapshot(), panels: panelHash(), dollars: hero.damage.dollars, crashes: hero.damage.crashes };   // W1 4c: the test hook's hashes walk every vertex of the car (a 100+ ms frame on a phone): only in the tests' manual mode
    ui.setHudVisible(false); ui.setPadsVisible(false);
    fx.clear();
    ui.feed.clear(); ui.feedInReplay = true; S.feedReplay = ui.feed.log.filter((e) => e.t >= rec.t - 0.01).map((e) => ({ ...e, at: e.t - rec.t })); S.feedReplayI = 0;   // the lines come back with the hit (item 9)
    S.replayDV = c.dV;
    replay.start({ rec, impactStep: c.impactStep, point: P.toArray(), tornNames, dV: c.dV, glass, events: S.evLog.filter((e) => e.t >= rec.t - 0.01 && /^(glass|smash|crack)$/.test(e.type)) });
    S.mode = 'replay';
    getComposer();
  }
  function afterReplay() {
    S.lastReplayLog = replay.log; S.lastReplayEnd = S.wall;
    S.mode = 'play'; ui.setHudVisible(true); ui.setPadsVisible(true); ui.feedInReplay = false; ui.feed.clear();
    if (manual) S.snapshots.atResume = { poses: poseDump(), hash: hero.snapshot(), panels: panelHash(), dollars: hero.damage.dollars, crashes: hero.damage.crashes };
    tr.clear(); captureTracked(); S.acc = 0; camera.fov = chaseFov(); camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ cameras
  let W = W0, H = H0;
  const portrait = () => W / H < 1;
  function chaseFov() { return (portrait() ? G.chase.fovPortrait : G.chase.fovLandscape) + clamp((S.fovSpeed - 60) / 110, 0, 1) * G.chase.fovPerSpeed; }
  const _p = new THREE.Vector3(), _aim = new THREE.Vector3(), _hood = new THREE.Vector3();
    function shakeOffset(out) {
    out.set(0, 0, 0); const s = S.shake; if (!s) return out;
    const k = (S.wall - s.t0) / G.shakeSeconds; if (k >= 1) { S.shake = null; return out; }
    const a = s.amp * (1 - k) * (1 - k), w = S.wall;
    return out.set(Math.sin(w * 63.1) * a, Math.sin(w * 71.7 + 1.3) * a, Math.sin(w * 57.3 + 2.1) * a * 0.6);
  }
  function placeCamera(dt) {
    const sh = shakeOffset(new THREE.Vector3());
    if (S.mode === 'attract') {
      const t = S.attractT; camera.position.set(A.camX, A.camY, A.impactZ + 1.0).add(sh);
      if (t < A.easeBack) {   // DESIGN 2: aimed up the road at the sedan, panning to the impact, then keeping the hood centred while the wreck limps on
        const k = smooth(t / A.panSeconds); _aim.set(5.4, 1.0 + (A.aimY - 1.0) * k, A.impactZ + 40 + (-0.2 - 40) * k);
        const f = smooth((t - A.followFrom) / A.followSeconds);
        if (f > 0) { const hp = hero.object3d.position; _hood.set(hp.x, A.aimY, hp.z - 1.3); _aim.lerp(_hood, f); camera.position.z += f * (_hood.z + A.trackBehind - camera.position.z); camera.position.x += f * (A.trackX - camera.position.x); }
        attractHold.copy(_aim);
      } else _aim.copy(attractHold);
      camera.lookAt(_aim);
      const fov = portrait() ? A.fovPortrait : A.fovLandscape; if (camera.fov !== fov) { camera.fov = fov; camera.updateProjectionMatrix(); }
      return;
    }
    const hp = hero.object3d.position;
    S.fovSpeed += (clamp(drive.forwardSpeedKmh(), 0, 200) - S.fovSpeed) * Math.min(1, dt * 3);
    const fov = chaseFov(); if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    if (S.mode === 'totaled' && S.orbit) {
      S.orbit.a += G.orbitRadPerSec * dt; S.orbit.blend = Math.min(1, S.orbit.blend + dt / 0.8);
      const a = S.orbit.a, r = G.orbitRadius;
      const orb = new THREE.Vector3(hp.x + Math.sin(a) * r, G.orbitUp, hp.z + Math.cos(a) * r);
      const chase = new THREE.Vector3(S.camX, G.chase.up, hp.z + G.chase.behind);
      camera.position.lerpVectors(chase, orb, smooth(S.orbit.blend)).add(sh); camera.lookAt(hp.x, hp.y + 0.5, hp.z); return;
    }
    S.camX += (hp.x * G.chase.followX - S.camX) * Math.min(1, dt * 6);
    camera.position.set(S.camX, G.chase.up, hp.z + G.chase.behind).add(sh);
    // the chase camera's roll into a turn: racing-game's `rotation.z = lerp(rotation.z, -steering * speed / 40, delta)` (MIT), kept to a few degrees
    S.roll = (S.roll || 0) + ((-(drive.steer || 0) * clamp(drive.forwardSpeedKmh(), 0, 150) / 150) * 0.045 - (S.roll || 0)) * Math.min(1, dt * 2);
    const pitch = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * (1 - 2 * G.chase.horizonFrac));
    const yaw = Math.atan2(S.camX - hp.x, G.chase.behind) * 0.8;
    camera.rotation.set(-pitch, yaw, S.roll || 0, 'YXZ');
    if (S.mode === 'play') wreckCamera(dt, hp);
  }
  /** the wreck camera's state runs with the simulation (every frame, drawn or not) */
  function wreckStep(dt) {
    if (S.mode !== 'play') return;
    const q = hero.handle.pose().q; _q.set(q[0], q[1], q[2], q[3]);
    const gameDt = Math.max(0, hero.time - (S.lastWreckT ?? hero.time)); S.lastWreckT = hero.time;   // the stillness clock is the simulation's own
    wreck.update(dt, { speedKmh: drive.forwardSpeedKmh(), gas: !!drive.gas, yaw: new THREE.Euler().setFromQuaternion(_q, 'YXZ').y, crashes: hero.crashes, gameDt });
  }
  const _wo = [0, 0, 0], _wch = new THREE.Vector3();
  /** DESIGN_V2 4.4: eased to 4.5 m from the most damaged side, 1.2 m up, orbiting; a ray keeps it out of walls */
  function wreckCamera(dt, hp) {
    const b = wreck.blend; S.wreckBlend = b; if (b <= 0) return;
    wreck.offset(_wo); let dist = WRECK.dist; const len = Math.hypot(_wo[0], _wo[2]) || 1, d = [_wo[0] / len, 0, _wo[2] / len], o = [hp.x, hp.y + WRECK.up, hp.z];
    for (const c of colliders.values()) { if (Math.abs(c.center[2] - hp.z) > 60) continue; const t = rayBox(o, d, c); if (t < dist) dist = Math.max(0.8, t - 0.3); }
    S.wreckDist = dist;
    _wch.set(hp.x + d[0] * dist, hp.y + WRECK.up, hp.z + d[2] * dist);
    const k = b * b * (3 - 2 * b); camera.position.lerp(_wch, k);
    const look = new THREE.Vector3(hp.x, hp.y + 0.5, hp.z); const fromC = camera.position.clone(); camera.lookAt(look);
    const wq = camera.quaternion.clone(); camera.rotation.set(-Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * (1 - 2 * G.chase.horizonFrac)), Math.atan2(S.camX - hp.x, G.chase.behind) * 0.8, 0, 'YXZ'); const cq = camera.quaternion.clone();
    camera.quaternion.copy(cq).slerp(wq, k); camera.position.copy(fromC);
  }
  const attractHold = new THREE.Vector3(5.4, 0.9, A.impactZ);

  // ------------------------------------------------------------------ the frame
  function frame(dtWall, doRender = true) {
    dtWall = Math.min(dtWall, 0.1); S.wall += dtWall;
    ui.update(dtWall);
    if (S.mode === 'loading') return;
    if (S.mode === 'replay') {
      const playing = replay.update(dtWall);
      while (S.feedReplay && S.feedReplayI < S.feedReplay.length && S.feedReplay[S.feedReplayI].at <= replay.tau) { const e = S.feedReplay[S.feedReplayI++]; ui.feed.push(e.text, e.cost, e.at); }
      replayProbe();
      if (!playing) afterReplay();
    } else {
      if (S.mode === 'attract') S.attractT += dtWall;
      S.acc += dtWall * timeScale();
      let n = Math.min(G.maxStepsPerFrame, Math.floor(S.acc / STEP)); S.acc -= Math.floor(S.acc / STEP) * STEP;
      if (n > 0) restoreTracked();
      let ran = 0;
      for (let i = 0; i < n; i++) { if (hero.geometryDue()) { S.acc += (n - i) * STEP; break; } simStep(); ran++; if (S.replayRequest) break; }   // T1: a dent more than 3 steps late holds the sim for the worker (it lands on the same step every time)
      if (S.replayRequest) startReplay(S.replayRequest);
      else if (ran > 0) captureTracked();
      if (S.mode !== 'replay') interpTracked(S.acc / STEP);
      // the world and the effects
      world.update(_p.copy(hero.object3d.position));
      fx.update(dtWall * timeScale());
      tyreStep(dtWall * timeScale()); wreckStep(dtWall);
      const sm = drive.smoke(), hood = hero.parts.get('hood');
      const hp = hood && hood.bounds ? hero.object3d.localToWorld(hood.bounds.getCenter(new THREE.Vector3()).setY(hood.bounds.max.y)) : null;
      fx.setSmoke(smokeLight, sm === 'light' ? 16 : 0, hp); fx.setSmoke(smokeDark, sm === 'dark' ? 34 : 0, hp);
      audio.update({ speed: Math.abs(drive.forwardSpeedKmh()), health: hero.damage.engineHealth, scraping: drive.scraping(), silent: S.mode === 'attract' || S.mode === 'totaled' });
      if (S.mode === 'play' || S.mode === 'totaled') { const D = hero.damage; ui.setDollars(D.dollars); ui.setCrashes(D.crashes); ui.setOutline(hero); }
      if (S.mode === 'attract') {
        ui.setAttractText(shot ? 0 : smooth((S.attractT - A.tapAt) / 0.5));
        if (S.attractT >= A.loopAt) startAttract();
      }
      placeCamera(dtWall);
    }
    if (debug) debug.update();
    if (doRender) render();
  }
  function replayProbe() { if (!replay.log) return; const d = getComputedStyle(ui.el.hud).display; if (d !== 'none') replay.log.hudVisibleFrames++; if (ui.el.pads.style.visibility !== 'hidden') replay.log.padsVisibleFrames = (replay.log.padsVisibleFrames || 0) + 1; }
  let firstPainted = false;
  function render() {
    if (S.mode === 'replay' || S.mode === 'attract') getComposer().render(); else renderer.render(scene, camera);
    if (!firstPainted) { firstPainted = true; ui.hideLoading(manual); if (window.__MOSA_BOOT) window.__MOSA_BOOT.ok = true; }
  }

  // ------------------------------------------------------------------ GPU memory, counted from the renderer's own objects (R12)
  function gpuBytes() {
    const seen = new Set(); let tex = 0, buf = 0, rt = 0; const parts = { textures: 0, buffers: 0, targets: 0, canvas: 0 };
    const addTex = (t) => { if (!t || seen.has(t)) return; seen.add(t); const im = t.image || (t.source && t.source.data) || {}; const w = t.isRenderTargetTexture ? 0 : (im.width || im.videoWidth || 0), h = im.height || im.videoHeight || 0; const bpp = t.type === THREE.FloatType ? 16 : t.type === THREE.HalfFloatType ? 8 : 4; const mip = (t.generateMipmaps || (t.minFilter !== THREE.LinearFilter && t.minFilter !== THREE.NearestFilter)) ? 4 / 3 : 1; const faces = im.length ? im.length : 1; tex += w * h * bpp * mip * faces; };
    const addRT = (r, ms = 1) => { if (!r || seen.has(r)) return; seen.add(r); const n = Array.isArray(r.textures) ? r.textures.length : 1; const bpp = r.texture.type === THREE.HalfFloatType ? 8 : r.texture.type === THREE.FloatType ? 16 : 4; rt += r.width * r.height * bpp * n * (r.texture.generateMipmaps ? 4 / 3 : 1) * Math.max(1, r.samples || ms) + (r.depthBuffer ? r.width * r.height * 4 * Math.max(1, r.samples || 1) : 0); };
    const addGeo = (g) => { if (!g || seen.has(g)) return; seen.add(g); for (const a of Object.values(g.attributes)) buf += (a.array ? a.array.byteLength : 0); if (g.index) buf += g.index.array.byteLength; };
    scene.traverse((o) => { if (o.geometry) addGeo(o.geometry); const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) for (const k of ['map', 'envMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'emissiveMap']) if (m[k]) { if (m[k].isRenderTargetTexture) continue; addTex(m[k]); } });
    for (const b of fx.batch.batches) addGeo(b.geometry);
    if (world.sun.shadow.map) addRT(world.sun.shadow.map);
    { const es = world.envSize || [0, 0]; tex += es[0] * es[1] * 8; }   // the sky's PMREM render target (half float)
    if (composer) { addRT(composer.inputBuffer, lean ? 2 : 4); addRT(composer.outputBuffer); }
    const dpr = renderer.getPixelRatio(), cw = Math.round(W * dpr), ch = Math.round(H * dpr); const canvasBytes = cw * ch * 4 * 2 + cw * ch * 4;
    parts.textures = tex; parts.buffers = buf; parts.targets = rt; parts.canvas = canvasBytes;
    return { total: tex + buf + rt + canvasBytes, ...parts, mb: +((tex + buf + rt + canvasBytes) / 1048576).toFixed(1), info: { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, textures: renderer.info.memory.textures, geometries: renderer.info.memory.geometries } };
  }

  // ------------------------------------------------------------------ taps, resize
  ui.onTap((e) => {
    if (S.mode === 'attract' && S.attractT > 0.3) startPlay();
    else if (S.mode === 'totaled' && S.orbit) freshCar();
    else if (S.mode === 'replay') replay.skip();
  });
  function resize() {
    W = +(q.get('w') || innerWidth); H = +(q.get('h') || innerHeight);
    renderer.setPixelRatio(fitPixelRatio(W, H)); renderer.setSize(W, H, false); camera.aspect = W / H; camera.updateProjectionMatrix(); if (composer) composer.setSize(W, H, false);
  }
  addEventListener('resize', resize); addEventListener('orientationchange', () => setTimeout(resize, 120));

  // ------------------------------------------------------------------ the test hook (measured, never inferred)
  const api = {
    GAME, S, hero, drive, phys, traffic, world, ui, replay, fx, family, scene, camera, renderer, composer: () => composer, loadMs,
    tyre, wreck, colliders, audio, gpuBytes: () => gpuBytes(), frame, startPlay, startAttract, freshCar, enterTotaled, placeHero, panelHash, poseDump, render,
    advance(sec, { render: r = false } = {}) { const n = Math.round(sec * 60); for (let i = 0; i < n; i++) frame(1 / 60, r && i === n - 1); },
    advanceUntil(pred, maxSec = 20) { const n = Math.round(maxSec * 60); for (let i = 0; i < n; i++) { if (pred()) return true; frame(1 / 60, false); } return pred(); },
    get state() { return { mode: S.mode, wall: S.wall, dollars: hero.damage.dollars, crashes: hero.damage.crashes, health: hero.damage.engineHealth, totaled: drive.totaled(), replayActive: replay.active, replays: S.replayCount, speedKmh: drive.forwardSpeedKmh(),
      dollarsText: ui.el.dollars.textContent, crashesText: ui.el.crashes.textContent, hudDisplay: getComputedStyle(ui.el.hud).display, totaledTitle: ui.el.title.textContent, totaledSub: ui.el.sub.textContent, totaledShown: ui.totaledVisible }; },
  };
  Object.defineProperty(window, '__CRUMPLE', { configurable: true, get() { return { cars: [hero.report()], time: hero.time, steps: hero.steps, view: 'game', game: api.state }; } });
  window.__GAME = api;

  // ------------------------------------------------------------------ go
  ui.setLoading(1, 'READY');
  { const Z = new THREE.Vector3(0, -40, -100); fx.sparks(Z, 0.2); fx.glass(Z, 0.2); fx.puff(Z, true); fx.puff(Z, false); fx.update(0.02); renderer.compile(scene, camera); fx.clear(); }   // W1 4c: the first burst's materials too
  getComposer().render(0);   // W1 4c: the post chain's programs are compiled now, not at the first replay (that frame was the 0.5 to 2 s hitch)
  if (q.get('play') === '1') startPlay(); else startAttract();
  if (!manual) {
    let last = performance.now();
    (function loop(now) { const dt = Math.min(0.1, (now - last) / 1000); last = now; frame(dt, true); requestAnimationFrame(loop); })(last);
  } else { frame(0, true); }
  window.__READY = true;
  return api;
}
