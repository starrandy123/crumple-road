// THE REPLAY (DESIGN 5.5, R9): a hard crash replays from phys.ring (2 s of every body's pose) while the live world is paused:
// 0.6 s before the impact at 0.5x, then 0.45 s from it at 0.25x (3.0 s on screen). The hit panels are animated from snapshots.before to
// snapshots.after on the recorded timing, so the crumple GROWS. A part that tore rides on the car until its tear step, then flies (from the ring).
// The live world is never touched: poses and panel vertices are saved at the start and put back exactly at the end.
import * as THREE from 'three';
import { STEP, GAME } from '../feel.js';

const G = GAME;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();

export function createReplay({ scene, hero, phys, traffic, fx, camera, audio }) {
  const R = {
    active: false, wall: 0, tau: 0, skipped: false, log: null,
    camera: null,
    /** @param info { rec, impactStep, point:[x,y,z], tornNames:[...], dV, glass } */
    start(info) {
      const rec = info.rec;
      const ring = phys.ring.slice();
      const first = ring[0].step, last = ring[ring.length - 1].step;
      const s = { ring, first, last, info, objs: [], panels: [], saved: { objs: [], panels: [], parts: [] }, fired: false, camFrom: null };
      // 1. who is who in the ring
      const bodies = [];      // { id, obj, isHero, part? }
      bodies.push({ id: hero.handle.id, obj: hero.object3d, hero: true });
      for (const v of traffic.vehicles) bodies.push({ id: v.handle.id, obj: v.object3d });
      for (const d of hero.debris) bodies.push({ id: d.handle.id, obj: d.part.node, part: d.part, torn: true });   // H2: every part with a body (hanging ones too) is replayed from the ring
      // 2. save the live world
      for (const b of bodies) { s.saved.objs.push({ obj: b.obj, p: b.obj.position.clone(), q: b.obj.quaternion.clone(), v: b.obj.visible }); }
      // torn parts with no debris body left stay where they are
      s.bodies = bodies;
      for (const b of bodies) if (b.part && b.torn) {
        // offset from the hero to the part at the part's first ring entry
        let f = -1; for (let i = 0; i < ring.length; i++) { const e = idMap(ring[i]).get(b.id); if (e) { f = i; break; } }
        if (f < 0) { b.torn = false; continue; }
        const h = idMap(ring[f]).get(hero.handle.id), pe = idMap(ring[f]).get(b.id);
        const hq = new THREE.Quaternion(...h.q), pq = new THREE.Quaternion(...pe.q), hp = new THREE.Vector3(...h.p), pp = new THREE.Vector3(...pe.p);
        const ihq = hq.clone().invert();
        b.firstStep = ring[f].step; b.offP = pp.sub(hp).applyQuaternion(ihq); b.offQ = ihq.multiply(pq);
      }
      // 3. the hit panels: before -> after on the recorded timing
      const timing = rec.timing || { steps: 6 };
      const byPanel = new Map();
      for (const sn of rec.snapshots || []) { if (!byPanel.has(sn.panel)) byPanel.set(sn.panel, []); byPanel.get(sn.panel).push(sn); }
      for (const [name, snaps] of byPanel) {
        const part = hero.parts.get(name); if (!part) continue;
        const live = hero.getPanelPositions(name); const buf = new Float32Array(live); const segs = []; let off = 0;
        for (const m of part.meshes) {
          const len = m.mesh.geometry.getAttribute('position').array.length;
          const sn = snaps.find((x) => x.mesh === m.mesh.name);
          if (sn && sn.before.length === len && sn.after.length === len) segs.push({ off, before: sn.before, after: sn.after });
          off += len;
        }
        s.panels.push({ name, buf, segs }); s.saved.panels.push({ name, live });
      }
      s.timingSteps = timing.steps || 6;
      // glass and small parts are whole until their own step (car.events: crack, shatter, smash)
      s.glass = [];
      for (const ev of info.events || []) {
        const part = hero.parts.get(ev.name); if (!part) continue;
        const step = info.impactStep + Math.round((ev.t - rec.t) / STEP);
        if (ev.type === 'crack') { if (part.crack) s.glass.push({ kind: 'crack', part, step, was: part.crack.uCrack.value }); }
        else s.glass.push({ kind: 'vis', part, step, was: part.node.visible });
      }
      // 4. the camera: 0.45 m above the road, 7 m beside the impact, 2 m ahead along the travel, aimed at the impact point, FOV 40
      const he = idMap(ring.find((e) => e.step === info.impactStep) || ring[ring.length - 1]).get(hero.handle.id);
      const fwd = _a.set(0, 0, -1).applyQuaternion(_qa.set(...he.q)); fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const P = new THREE.Vector3(...info.point);
      let side = P.x > 0 ? -1 : 1; if (Math.abs(P.x + side * right.x * G.replayCam.beside) > 9.2) side = -side;
      s.cam = { pos: P.clone().addScaledVector(right, side * G.replayCam.beside).addScaledVector(fwd, G.replayCam.ahead), fwd: fwd.clone(), aim: P.clone() };
      s.cam.pos.y = G.replayCam.up;
      R.s = s; R.active = true; R.wall = 0; R.tau = -G.replayBefore; R.skipped = false;
      R.log = { wallSeconds: 0, segments: { before: 0, after: 0 }, hudVisibleFrames: 0, frames: 0, impactStep: info.impactStep, torn: info.tornNames.slice(), panels: s.panels.map((p) => p.name) };
      R.camera = camera; camera.fov = G.replayCam.fov; camera.updateProjectionMatrix();
      R.apply();
    },
    skip() { if (R.active) R.skipped = true; },
    /** one frame of wall time; returns true while it is still playing */
    update(dt) {
      if (!R.active) return false;
      const s = R.s;
      const scale = R.tau < 0 ? G.replayBeforeScale : G.replayAfterScale;
      const dtGame = dt * scale;
      if (R.tau < 0) R.log.segments.before += dt; else R.log.segments.after += dt;
      R.wall += dt; R.log.wallSeconds = R.wall; R.log.frames++;
      R.tau += dtGame;
      if (!s.fired && R.tau >= 0) { s.fired = true; R.burst(); }
      fx.update(dtGame);
      if (R.tau >= G.replayAfter || R.skipped) { R.end(); return false; }
      R.apply(); return true;
    },
    burst() {
      const s = R.s, P = new THREE.Vector3(...s.info.point); const k = Math.min(1.5, s.info.dV / 60);
      if (audio) { audio.crunch(s.info.dV, G.replayAfterScale * 2); if (s.info.glass) audio.glass(G.replayAfterScale * 2); }   // the slow motion pitches them down: once per replay, at its impact step
      fx.sparks(P, k); if (s.info.glass) fx.glass(P.clone().add(new THREE.Vector3(0, 0.5, 0)), k);
    },
    apply() {
      const s = R.s, ring = s.ring;
      const sf = Math.min(s.last, Math.max(s.first, s.info.impactStep + R.tau / STEP));
      const i0 = Math.min(ring.length - 2, Math.max(0, Math.floor(sf) - s.first)), f = Math.min(1, Math.max(0, sf - (s.first + i0)));
      const A = idMap(ring[i0]), B = idMap(ring[i0 + 1]);
      const pose = (id, outP, outQ) => { const a = A.get(id), b = B.get(id); if (!a && !b) return false; const aa = a || b, bb = b || a; outP.set(...aa.p).lerp(_b.set(...bb.p), f); outQ.set(...aa.q).slerp(_qb.set(...bb.q), f); return true; };
      const hp = new THREE.Vector3(), hq = new THREE.Quaternion(), tp = new THREE.Vector3(), tq = new THREE.Quaternion();
      pose(hero.handle.id, hp, hq);
      for (const b of s.bodies) {
        if (b.hero) { b.obj.position.copy(hp); b.obj.quaternion.copy(hq); continue; }
        if (b.part) {
          if (!b.torn) continue;
          if (sf < b.firstStep) { tp.copy(b.offP).applyQuaternion(hq).add(hp); tq.copy(hq).multiply(b.offQ); }   // still riding on the car
          else if (!pose(b.id, tp, tq)) continue;
          b.obj.position.copy(tp); b.obj.quaternion.copy(tq); b.obj.visible = true; continue;
        }
        if (pose(b.id, tp, tq)) { b.obj.position.copy(tp); b.obj.quaternion.copy(tq); }
      }
      for (const g of s.glass) { if (g.kind === 'crack') g.part.crack.uCrack.value = sf < g.step ? 0 : g.was; else g.part.node.visible = sf < g.step; }
      // the crumple grows on the recorded timing
      const k = Math.min(1, Math.max(0, (sf - s.info.impactStep) / s.timingSteps));
      for (const p of s.panels) { for (const sg of p.segs) { const bf = sg.before, af = sg.after, o = sg.off; for (let i = 0; i < bf.length; i++) p.buf[o + i] = bf[i] + (af[i] - bf[i]) * k; } hero.setPanelPositions(p.name, p.buf); }
      // the camera and its slow dolly
      const c = s.cam, elapsed = R.tau + G.replayBefore;
      R.camera.position.copy(c.pos).addScaledVector(c.fwd, G.replayCam.dolly * elapsed); R.camera.lookAt(c.aim);
      R.camera.updateMatrixWorld(true);
    },
    /** put the live world back exactly as it was paused */
    end() {
      const s = R.s;
      for (const o of s.saved.objs) { o.obj.position.copy(o.p); o.obj.quaternion.copy(o.q); o.obj.visible = o.v; }
      for (const p of s.saved.panels) hero.setPanelPositions(p.name, p.live);
      for (const g of s.glass) { if (g.kind === 'crack') g.part.crack.uCrack.value = g.was; else g.part.node.visible = g.was; }
      fx.clear();
      R.active = false; R.endedAt = performance.now();
    },
  };
  return R;
}
const maps = new WeakMap();
function idMap(entry) { let m = maps.get(entry); if (!m) { m = new Map(entry.bodies.map((b) => [b.id, b])); maps.set(entry, m); } return m; }
