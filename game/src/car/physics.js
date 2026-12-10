// The Jolt world adapter (jolt-physics 1.1.2, MIT). The API P3 and P4 build to is in API.md.
// Contact listener pattern after JoltPhysics.js Examples/contact_listener.html (MIT); the delta-V comes from Jolt's own
// sEstimateCollisionResponse (restitution 0), merged per body pair per step, delivered after the step.
import initJolt from 'jolt-physics';
import { STEP, BODY } from '../feel.js';
import { mulberry32 } from './rng.js';

const SWITCH_TO_DEBRIS = true;
const DEEP = 0.25;   // T5: a piece deeper than this in a wall (the pillar: 0.49 m) is cleared by the whole-hull face shift; shallower ones keep the gentle rule
const PUSH_OUT_PIECES = false;   // T5 round 2 (10 Dec): OFF. The code (whole-hull face shift, static boxes only) clears the pillar case (0.515 m -> 0.026 m) but no variant tried keeps R48 and R40 green together in the lab: a piece pinned between the wall and its own crushed nose is either left in the wall or pushed into the car (see proof/S2_DONE T5).
const L_STATIC = 0, L_MOVING = 1, L_DEBRIS = 2, L_ROAD = 3, L_FRESH = 4;   // H2: a road is its own static layer; a FRESH part (hull from the early read, not yet the finished crush) meets only the road
const KMH = 3.6;

let joltP = null;
export async function createPhysics({ seed = 1 } = {}) {
  const J = await (joltP || (joltP = initJolt()));
  const rng = mulberry32(seed);
  const settings = new J.JoltSettings();
  const nLayers = 5;
  const pairFilter = new J.ObjectLayerPairFilterTable(nLayers);
  pairFilter.EnableCollision(L_STATIC, L_MOVING); pairFilter.EnableCollision(L_MOVING, L_MOVING);
  pairFilter.EnableCollision(L_STATIC, L_DEBRIS); pairFilter.EnableCollision(L_DEBRIS, L_DEBRIS);
  pairFilter.EnableCollision(L_ROAD, L_MOVING); pairFilter.EnableCollision(L_ROAD, L_DEBRIS); pairFilter.EnableCollision(L_ROAD, L_FRESH); pairFilter.EnableCollision(L_FRESH, L_MOVING);
  pairFilter.EnableCollision(L_FRESH, L_FRESH); pairFilter.EnableCollision(L_FRESH, L_DEBRIS); pairFilter.EnableCollision(L_FRESH, L_STATIC);   /* S2 round 4: a torn piece meets walls from the step it tears, so it is never inside one when it joins L_DEBRIS (that is what pushed the bumper down through the road) */   // S2: a freed piece (fresh or not) meets every other piece; attached parts still ignore each other by the group filter
  pairFilter.EnableCollision(L_MOVING, L_DEBRIS);   // G1: a torn part collides with every car (its own too, once clear of it: the group filter below)
  const bpi = new J.BroadPhaseLayerInterfaceTable(nLayers, 2);
  bpi.MapObjectToBroadPhaseLayer(L_STATIC, new J.BroadPhaseLayer(0));
  bpi.MapObjectToBroadPhaseLayer(L_MOVING, new J.BroadPhaseLayer(1));
  bpi.MapObjectToBroadPhaseLayer(L_DEBRIS, new J.BroadPhaseLayer(1)); bpi.MapObjectToBroadPhaseLayer(L_ROAD, new J.BroadPhaseLayer(0)); bpi.MapObjectToBroadPhaseLayer(L_FRESH, new J.BroadPhaseLayer(1));
  settings.mObjectLayerPairFilter = pairFilter;
  settings.mBroadPhaseLayerInterface = bpi;
  settings.mObjectVsBroadPhaseLayerFilter = new J.ObjectVsBroadPhaseLayerFilterTable(bpi, 2, pairFilter, nLayers);
  // G1: Jolt's GroupFilterTable (as for a ragdoll's neighbouring parts): subgroup 0 = a car, 1 = one of its torn parts, which ignore each other while they share the car's group id.
  // When a part is clear of its car (or 0.25 s old) its group id becomes 0 and it collides with that car like anything else.
  // H2: one subgroup per part (1..15): a part ignores its car (0) and its sibling parts while it is attached or fresh-torn.
  const groupFilter = new J.GroupFilterTable(17); for (let a = 0; a < 16; a++) for (let b = a + 1; b < 16; b++) groupFilter.DisableCollision(a, b);   // S2: only the attached parts (subgroups 0..15: a car's body and the parts on its joints, whose hulls overlap at rest) ignore each other; subgroup 16 is a FREED piece, which ignores nothing
  let nextGroup = 1;
  const ji = new J.JoltInterface(settings);
  J.destroy(settings);
  const system = ji.GetPhysicsSystem();
  const bi = system.GetBodyInterface();
  system.SetGravity(new J.Vec3(0, -9.81, 0));

  const handles = new Map();            // body id (number) -> handle
  const hitCbs = [];
  let stepCount = 0;
  const pending = new Map();            // pair key -> accumulated hit
  const tmpV = new J.Vec3(), tmpQ = new J.Quat(0, 0, 0, 1), tmpR = new J.RVec3(0, 0, 0), zeroV = new J.Vec3(0, 0, 0);
  const idOf = (body) => body.GetID().GetIndexAndSequenceNumber();

  // ---- contact listener ----
  const listener = new J.ContactListenerJS();
  const estimate = new J.CollisionEstimationResult();
  listener.OnContactValidate = () => J.ValidateResult_AcceptAllContactsForThisBodyPair;
  listener.OnContactAdded = (b1p, b2p, mp, sp) => {
    const b1 = J.wrapPointer(b1p, J.Body), b2 = J.wrapPointer(b2p, J.Body);
    const id1 = idOf(b1), id2 = idOf(b2);
    const h1 = handles.get(id1), h2 = handles.get(id2);
    if (!h1 || !h2 || h1.kind === 'debris' || h2.kind === 'debris') return;   // a torn part is not a crash (G1)
    const m = J.wrapPointer(mp, J.ContactManifold), s = J.wrapPointer(sp, J.ContactSettings);
    s.mCombinedRestitution = 0;
    J.JoltInterface.prototype.sEstimateCollisionResponse(b1, b2, m, estimate, s);
    const v1 = b1.GetLinearVelocity(), v2 = b2.GetLinearVelocity();
    const e1 = estimate.mLinearVelocity1, e2 = estimate.mLinearVelocity2;
    const d1 = Math.hypot(e1.GetX() - v1.GetX(), e1.GetY() - v1.GetY(), e1.GetZ() - v1.GetZ());
    const d2 = Math.hypot(e2.GetX() - v2.GetX(), e2.GetY() - v2.GetY(), e2.GetZ() - v2.GetZ());
    const n = m.mWorldSpaceNormal;                       // from body 1 toward body 2
    const key = id1 < id2 ? id1 + ':' + id2 : id2 + ':' + id1;
    let acc = pending.get(key);
    if (!acc) { acc = { h1, h2, pts: [], n: [0, 0, 0], d1: 0, d2: 0, cnt: 0 }; pending.set(key, acc); }
    const np = m.mRelativeContactPointsOn1.size();
    for (let i = 0; i < np && acc.pts.length < 32; i++) {
      const p = m.GetWorldSpaceContactPointOn1(i);
      acc.pts.push([p.GetX(), p.GetY(), p.GetZ()]);
    }
    const same = acc.h1 === h1;                          // the pair may arrive in either order
    const sign = same ? 1 : -1;
    acc.n[0] += sign * n.GetX(); acc.n[1] += sign * n.GetY(); acc.n[2] += sign * n.GetZ(); acc.cnt++;
    acc.d1 = Math.max(acc.d1, same ? d1 : d2); acc.d2 = Math.max(acc.d2, same ? d2 : d1);
  };
  listener.OnContactPersisted = () => {};
  listener.OnContactRemoved = () => {};
  system.SetContactListener(listener);

  const phys = {
    raw: { Jolt: J, system, bodyInterface: bi },
    rng, stepCount: () => stepCount,
    gravity: -9.81,

    addStaticBox({ center, half, quat = [0, 0, 0, 1], kind = 'road', friction }) {
      const shape = new J.BoxShape(new J.Vec3(half[0], half[1], half[2]), 0.02, null);
      const cs = new J.BodyCreationSettings(shape, new J.RVec3(center[0], center[1], center[2]), new J.Quat(quat[0], quat[1], quat[2], quat[3]), J.EMotionType_Static, kind === 'road' ? L_ROAD : L_STATIC);
      cs.mFriction = friction ?? (kind === 'rail' ? 0.2 : 0.8); cs.mRestitution = 0;
      const body = bi.CreateBody(cs); J.destroy(cs);
      bi.AddBody(body.GetID(), J.EActivation_DontActivate);
      const id = idOf(body);
      const h = { id, kind, isStatic: true, body, center: center.slice(), half: half.slice(), mass: Infinity };
      handles.set(id, h);
      return id;
    },
    removeBody(idOrHandle) {
      const id = typeof idOrHandle === 'number' ? idOrHandle : idOrHandle.id;
      const h = handles.get(id); if (!h) return;
      for (const j of h.mounts || []) j.remove();
      h.removed = true;   /* T1 (10 Dec): release() on a retired piece read a destroyed body (wasm 'memory access out of bounds', Car._freePart <- _tear <- _stepJoints) */
      bi.RemoveBody(h.body.GetID()); bi.DestroyBody(h.body.GetID()); handles.delete(id);
    },

    /** A dynamic box body posed by the owner while it is "kinematic", free once hit. */
    addKinematicVehicle({ object3d, half, mass, kind = 'saloon', center = [0, 0, 0] }) {
      const shape = new J.BoxShape(new J.Vec3(half[0], half[1], half[2]), 0.02, null);
      const p = object3d.position;
      const cs = new J.BodyCreationSettings(shape, new J.RVec3(p.x, p.y, p.z), new J.Quat(0, 0, 0, 1), J.EMotionType_Dynamic, L_MOVING);
      cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; cs.mMassPropertiesOverride.mMass = mass;
      cs.mFriction = BODY.friction; cs.mRestitution = 0; cs.mAllowSleeping = false;
      const body = bi.CreateBody(cs); J.destroy(cs);
      body.GetMotionProperties().SetGravityFactor(0);
      bi.AddBody(body.GetID(), J.EActivation_Activate);
      const id = idOf(body);
      const h = {
        id, kind, mass, body, object3d, isDynamic: false, isStatic: false, userData: {}, half,
        prev: null, vel: [0, 0, 0], onHit: object3d.userData && object3d.userData.onHit,
        setPose(pos, quat) {
          if (h.isDynamic) return;
          const dt = STEP;
          const vx = h.prev ? (pos.x - h.prev[0]) / dt : 0, vy = h.prev ? (pos.y - h.prev[1]) / dt : 0, vz = h.prev ? (pos.z - h.prev[2]) / dt : 0;
          h.prev = [pos.x, pos.y, pos.z]; h.vel = [vx, vy, vz];
          tmpR.Set(pos.x, pos.y, pos.z); tmpQ.Set(quat.x, quat.y, quat.z, quat.w); tmpV.Set(vx, vy, vz);
          bi.SetPositionRotationAndVelocity(h.body.GetID(), tmpR, tmpQ, tmpV, zeroV);
        },
        becomeDynamic() {
          if (h.isDynamic) return;
          h.isDynamic = true; h.body.GetMotionProperties().SetGravityFactor(1);
        },
      };
      handles.set(id, h);
      return h;
    },

    /**
     * P2 internal: a car body, a compound of a cabin core and crush-zone slabs (MutableCompoundShape). Position is the chassis origin.
     * core: {center, half}; zones: [{ center, half }]; returns a handle with zone and pose helpers.
     */
    addCarBody({ core, zones, mass, position, quat = [0, 0, 0, 1], velocity = [0, 0, 0], kind = 'hero', userData = {} }) {
      const mc = new J.MutableCompoundShapeSettings();
      const add = (c, hf) => mc.AddShape(new J.Vec3(c[0], c[1], c[2]), new J.Quat(0, 0, 0, 1), new J.BoxShapeSettings(new J.Vec3(hf[0], hf[1], hf[2]), 0.01), 0);
      add(core.center, core.half);
      for (const z of zones) add(z.center, z.half);
      // T3: the hero's centre of mass is lowered the way JoltPhysics.js Examples/vehicle_wheeled.html and Jolt's VehicleConstraintTest do it (OffsetCenterOfMassShapeSettings around the car shape): a tall body on its natural COM lifts wheels in a lane change.
      const lower = kind === 'hero' ? (BODY.heroComLower || 0) : 0;
      const shape = lower ? new J.OffsetCenterOfMassShapeSettings(new J.Vec3(0, -lower, 0), mc).Create().Get() : mc.Create().Get();
      const cs = new J.BodyCreationSettings(shape, new J.RVec3(position[0], position[1], position[2]), new J.Quat(quat[0], quat[1], quat[2], quat[3]), J.EMotionType_Dynamic, L_MOVING);
      cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; cs.mMassPropertiesOverride.mMass = mass;
      cs.mFriction = BODY.friction; cs.mRestitution = BODY.restitution; cs.mAllowSleeping = false;
      cs.mLinearDamping = BODY.linearDamping; cs.mAngularDamping = BODY.angularDamping;
      cs.mMotionQuality = J.EMotionQuality_LinearCast;
      const body = bi.CreateBody(cs); J.destroy(cs);
      bi.AddBody(body.GetID(), J.EActivation_Activate);
      bi.SetLinearVelocity(body.GetID(), new J.Vec3(velocity[0], velocity[1], velocity[2]));
      const compound = J.castObject(lower ? J.castObject(body.GetShape(), J.OffsetCenterOfMassShape).GetInnerShape() : body.GetShape(), J.MutableCompoundShape);
      const id = idOf(body);
      const group = nextGroup++;
      bi.SetCollisionGroup(body.GetID(), new J.CollisionGroup(groupFilter, group, 0));
      const h = {
        id, kind, mass, body, group, core, isDynamic: true, isStatic: false, userData, compound, zones: zones.map((z) => ({ ...z, offset: 0 })),
        pose() { const p = body.GetPosition(), q = body.GetRotation(); return { p: [p.GetX(), p.GetY(), p.GetZ()], q: [q.GetX(), q.GetY(), q.GetZ(), q.GetW()] }; },
        velocity() { const v = body.GetLinearVelocity(); return [v.GetX(), v.GetY(), v.GetZ()]; },
        angularVelocity() { const v = body.GetAngularVelocity(); return [v.GetX(), v.GetY(), v.GetZ()]; },
        setVelocity(v) { bi.SetLinearVelocity(body.GetID(), new J.Vec3(v[0], v[1], v[2])); },
        /** Move zone i back by `d` metres along its `inward` axis (car frame) in total; the shape and broadphase are updated. */
        setZoneOffset(i, total) {
          const z = h.zones[i]; if (!z) return;
          z.offset = total;
          const c = [z.center[0] + z.inward[0] * total, z.center[1] + z.inward[1] * total, z.center[2] + z.inward[2] * total];
          compound.ModifyShape(i + 1, new J.Vec3(c[0], c[1], c[2]), new J.Quat(0, 0, 0, 1));
          const ic = compound.GetCenterOfMass(), com = new J.Vec3(ic.GetX(), ic.GetY() - lower, ic.GetZ());   // T3: the body's COM is the compound's, lowered
          bi.NotifyShapeChanged(body.GetID(), com, false, J.EActivation_Activate);
        },
        /** Teleport the body by a world-space vector (the cabin advancing while a zone recedes). */
        advance(d) {
          const p = body.GetPosition();
          bi.SetPosition(body.GetID(), new J.RVec3(p.GetX() + d[0], p.GetY() + d[1], p.GetZ() + d[2]), J.EActivation_Activate);
          for (const ph of h.attachedParts || []) if (ph.attached && !ph.removed) { const q = ph.body.GetPosition(); bi.SetPosition(ph.body.GetID(), new J.RVec3(q.GetX() + d[0], q.GetY() + d[1], q.GetZ() + d[2]), J.EActivation_Activate); }   // the parts ride along
        },
        setPose(pos, quat) { bi.SetPositionAndRotation(body.GetID(), new J.RVec3(pos[0], pos[1], pos[2]), new J.Quat(quat[0], quat[1], quat[2], quat[3]), J.EActivation_Activate); },
      };
      handles.set(id, h);
      return h;
    },

    /** A part body (H2): a dynamic CONVEX HULL of `points` (node-local, at most 48) at `position`/`quat`. Attached to its car by joints (`attached`) or torn.
     *  Without `points` the box `half` at `center` becomes its eight corners (still a hull). Collides with the road, other debris and every car; its own car (`owner`) only after it has separated (G1). */
    addDebris({ center = [0, 0, 0], half, points = null, mass, position, quat, velocity, angular, owner = null, subgroup = 1, attached = false, fresh = false, freeNow = false, userData = {} }) {
      let pts = points;
      if (!pts) { pts = []; for (let k = 0; k < 8; k++) pts.push([center[0] + (k & 1 ? half[0] : -half[0]), center[1] + (k & 2 ? half[1] : -half[1]), center[2] + (k & 4 ? half[2] : -half[2])]); }
      const hs = new J.ConvexHullShapeSettings(); hs.mMaxConvexRadius = 0.01; const arr = hs.mPoints;
      for (const q of pts) arr.push_back(new J.Vec3(q[0], q[1], q[2]));
      const res = hs.Create(); const sh = res.Get();
      let ctrM = [0, 0, 0]; for (const q of pts) { ctrM[0] += q[0] / pts.length; ctrM[1] += q[1] / pts.length; ctrM[2] += q[2] / pts.length; }
      const cs = new J.BodyCreationSettings(sh, new J.RVec3(position[0], position[1], position[2]), new J.Quat(quat[0], quat[1], quat[2], quat[3]), J.EMotionType_Dynamic, fresh ? L_FRESH : L_DEBRIS);
      cs.mOverrideMassProperties = J.EOverrideMassProperties_CalculateInertia; cs.mMassPropertiesOverride.mMass = mass;
      cs.mFriction = 0.35; cs.mRestitution = 0.15; cs.mLinearDamping = attached ? 0.02 : 0.15; cs.mAngularDamping = attached ? 0.05 : 0.15;
      cs.mMotionQuality = J.EMotionQuality_LinearCast; cs.mAllowSleeping = !attached; cs.mNumPositionStepsOverride = 8;   /* S2: debris bodies only get more position iterations */
      const body = bi.CreateBody(cs); J.destroy(cs);
      bi.AddBody(body.GetID(), J.EActivation_Activate);
      bi.SetLinearVelocity(body.GetID(), new J.Vec3(velocity[0], velocity[1], velocity[2]));
      bi.SetAngularVelocity(body.GetID(), new J.Vec3(angular[0], angular[1], angular[2]));
      const id = idOf(body);
      if (owner && owner.group) bi.SetCollisionGroup(body.GetID(), new J.CollisionGroup(groupFilter, owner.group, subgroup));
      let rad = 0; for (const q of pts) rad = Math.max(rad, Math.hypot(q[0], q[1], q[2]));
      /** T4: a piece is never born inside a wall. The piece's hull is tested against every static box (the narrow-phase answer for a box: the deepest hull vertex's depth to the nearest face, the axis of that face) and the body is placed out along that axis, repeated until clear. (Measured on the pillar film scene: a torn piece freed 0.49 m inside the pillar, 0.56 m at worst.) */
      // The analytic box resolve is exact ONLY because every static here is an addStaticBox box (axis-aligned centre + half extents); it is the narrow-phase answer for a box. Out to 2.5 cm inside (only when over 3.5 cm) (under R48's 4 cm bar): a piece wedged between a wall and its car is not shoved the whole way into the car's parts.
      const pushOutOfWalls = (hh, minDepth = 0.035) => {
        if (!PUSH_OUT_PIECES || !hh.hull || !hh.hull.length || hh.removed) return;
        for (let it = 0; it < 4; it++) {
          const o = body.GetPosition(), r = body.GetRotation(), q = [r.GetX(), r.GetY(), r.GetZ(), r.GetW()]; let moved = false;
          for (const w of handles.values()) { if (!w.isStatic || w.kind === 'road' || !w.half || !w.center) continue;
            // the deepest hull vertex inside this box says whether the piece is in it; the way out is the box FACE with the smallest shift that clears the WHOLE hull (SAT on the box's three face axes: shift = how far the hull's extreme vertex along that axis is past the face), not the nearest face of one vertex (that one only slid a piece sideways inside the pillar, 0.22 m of its 0.49)
            const W = []; let best = 0;
            for (const v of hh.hull) { const [x, y, z, ww] = q, tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
              const P = [o.GetX() + v[0] + ww * tx + (y * tz - z * ty), o.GetY() + v[1] + ww * ty + (z * tx - x * tz), o.GetZ() + v[2] + ww * tz + (x * ty - y * tx)]; W.push(P);
              let dm = 9; for (let k = 0; k < 3; k++) dm = Math.min(dm, P[k] - (w.center[k] - w.half[k]), w.center[k] + w.half[k] - P[k]); if (dm > best) best = dm; }
            if (best > minDepth) {
              let bs = 1e9, bax = 0, bsg = 1; const opts = [];
              for (let k = 0; k < 3; k++) { let mn = 1e9, mx = -1e9; for (const P of W) { if (P[k] < mn) mn = P[k]; if (P[k] > mx) mx = P[k]; }
                opts.push([w.center[k] + w.half[k] - mn, k, 1], [mx - (w.center[k] - w.half[k]), k, -1]); }
              opts.sort((u, v) => u[0] - v[0]);
              [bs, bax, bsg] = opts[0];   // the nearest box face that clears the whole hull (never a far face to dodge the car)
              { const c = [o.GetX(), o.GetY(), o.GetZ()]; c[bax] += bsg * (bs - 0.025);   // pinned between the wall and its own crushed car: the face push would put the centre into the car, so the piece is left (R40, R48: it ignores its own car by design and no far face is taken to dodge it)
                if (hh.carRef && phys.pointInside(hh.carRef, c, 0)) continue; }
              const d = [0, 0, 0]; d[bax] = bsg * (bs - 0.025); bi.SetPosition(body.GetID(), new J.RVec3(o.GetX() + d[0], o.GetY() + d[1], o.GetZ() + d[2]), J.EActivation_Activate); moved = true;
              // a piece the push leaves inside its own car's hull (pinned between the wall and the crushed nose) keeps ignoring that car until its own motion takes the centre out: the owner is put back (the step loop clears it again once the centre is out)
              if (hh.carRef && !hh.owner && !hh.attached) { const c = body.GetPosition(); if (phys.pointInside(hh.carRef, [c.GetX(), c.GetY(), c.GetZ()], 0)) { bi.SetCollisionGroup(body.GetID(), new J.CollisionGroup(groupFilter, hh.carRef.group, hh.subgroup)); hh.owner = hh.carRef; } }
              break; } }
          if (!moved) break; }
      };
      const h = { id, kind: 'debris', fresh, carRef: owner && owner.group ? owner : null, mass, body, owner: owner && owner.group ? owner : null, born: stepCount, radius: rad, userData, isStatic: false, isDynamic: true, attached, subgroup, hull: pts, mounts: [],
        shapeType: () => (body.GetShape().GetSubType() === J.EShapeSubType_ConvexHull ? 'convex-hull' : 'other'),
        pose() { const p = body.GetPosition(), q = body.GetRotation(); return { p: [p.GetX(), p.GetY(), p.GetZ()], q: [q.GetX(), q.GetY(), q.GetZ(), q.GetW()] }; },
        velocity() { const v = body.GetLinearVelocity(); return [v.GetX(), v.GetY(), v.GetZ()]; },
        release() { if (h.removed) return; h.attached = false; pushOutOfWalls(h); h.born = stepCount; h.freedAt = stepCount; bi.SetLinearVelocity(body.GetID(), body.GetLinearVelocity()); } };
      h.pushOut = (m) => pushOutOfWalls(h, m);
      if (freeNow) { pushOutOfWalls(h); h.freedAt = stepCount; h.reshaped = true; }   // already the finished hull: it meets the road alone until clear of walls and its car
      handles.set(id, h);
      if (attached && owner) (owner.attachedParts || (owner.attachedParts = [])).push(h);
      return h;
    },

    /** H2: a joint from a car body to a part body, in world space. kind: 'hinge' {point, axis, normal, min, max, friction} | 'point' {point} | 'fixed' {point}.
     *  Returns { kind, c, lambda() } (lambda = the constraint's impulse over the last step, N s) or reads the mirror's own velocity change for a fixed joint. */
    addJoint(kind, carH, partH, s) {
      let set, cast = null;
      const rv = (v) => new J.RVec3(v[0], v[1], v[2]), v3 = (v) => new J.Vec3(v[0], v[1], v[2]);
      if (kind === 'hinge') {
        set = new J.HingeConstraintSettings(); set.mSpace = J.EConstraintSpace_WorldSpace;
        set.mPoint1 = rv(s.point); set.mPoint2 = rv(s.point); set.mHingeAxis1 = v3(s.axis); set.mHingeAxis2 = v3(s.axis); set.mNormalAxis1 = v3(s.normal); set.mNormalAxis2 = v3(s.normal);
        set.mLimitsMin = s.min; set.mLimitsMax = s.max; set.mMaxFrictionTorque = s.friction; cast = J.HingeConstraint;
      } else if (kind === 'point') {
        set = new J.PointConstraintSettings(); set.mSpace = J.EConstraintSpace_WorldSpace; set.mPoint1 = rv(s.point); set.mPoint2 = rv(s.point); cast = J.PointConstraint;
      } else {
        set = new J.FixedConstraintSettings(); set.mSpace = J.EConstraintSpace_WorldSpace; set.mAutoDetectPoint = true;
      }
      const c0 = set.Create(carH.body, partH.body); J.destroy(set);
      c0.SetNumVelocityStepsOverride(32); c0.SetNumPositionStepsOverride(32);   // a hinge holds its line under a hard brake
      system.AddConstraint(c0);
      const c = cast ? J.castObject(c0, cast) : c0;
      const j = { kind, c, part: partH, alive: true, peak: 0, lastV: null };
      j.lambda = () => {
        if (cast) { const l = c.GetTotalLambdaPosition(); return Math.hypot(l.GetX(), l.GetY(), l.GetZ()); }
        const v = partH.body.GetLinearVelocity(); const cur = [v.GetX(), v.GetY(), v.GetZ()]; const last = j.lastV || cur; j.lastV = cur;
        return partH.mass * Math.hypot(cur[0] - last[0], cur[1] - last[1] + 9.81 * STEP, cur[2] - last[2]);   // the fixed joint's impulse: the mirror's only forces are the joint and gravity
      };
      j.angle = () => (kind === 'hinge' ? c.GetCurrentAngle() : 0);
      j.remove = () => { if (!j.alive) return; j.alive = false; system.RemoveConstraint(c0); };
      (partH.mounts || (partH.mounts = [])).push(j);
      return j;
    },

    /** H2: rebuild a free part's hull from its finished vertices, the body's origin staying where it is */
    reshape(h, pts) {
      const hs = new J.ConvexHullShapeSettings(); hs.mMaxConvexRadius = 0.01; const arr = hs.mPoints; for (const q of pts) arr.push_back(new J.Vec3(q[0], q[1], q[2]));
      const res = hs.Create(); if (res.HasError()) return; const o = h.body.GetPosition(); const ox = o.GetX(), oy = o.GetY(), oz = o.GetZ();
      bi.SetShape(h.body.GetID(), res.Get(), false, J.EActivation_Activate);
      bi.SetPosition(h.body.GetID(), new J.RVec3(ox, oy, oz), J.EActivation_Activate); h.hull = pts; h.reshaped = true; if (h.pushOut && !h.attached) h.pushOut();
    },

    onHit(cb) { hitCbs.push(cb); },

    /** G1: is the world point inside the car's collider (core + crush slabs at their current offsets, or a traffic box)? A margin shrinks the boxes. */
    pointInside(h, w, margin = 0) {
      const p = h.body.GetPosition(), q = h.body.GetRotation();
      const qx = -q.GetX(), qy = -q.GetY(), qz = -q.GetZ(), qw = q.GetW();   // inverse rotation
      const vx = w[0] - p.GetX(), vy = w[1] - p.GetY(), vz = w[2] - p.GetZ();
      const tx = 2 * (qy * vz - qz * vy), ty = 2 * (qz * vx - qx * vz), tz = 2 * (qx * vy - qy * vx);
      const l = [vx + qw * tx + (qy * tz - qz * ty), vy + qw * ty + (qz * tx - qx * tz), vz + qw * tz + (qx * ty - qy * tx)];
      const boxes = h.core ? [h.core, ...h.zones.map((z) => ({ center: z.center.map((c, i) => c + z.inward[i] * (z.offset || 0)), half: z.half }))] : [{ center: h.center || [0, 0, 0], half: h.half }];
      return boxes.some((b) => [0, 1, 2].every((i) => Math.abs(l[i] - b.center[i]) < b.half[i] - margin));
    },

    step() {
      const clearOfWalls = (h) => { const c = h.body.GetPosition(); const r = h.radius; if (h.carRef && phys.pointInside(h.carRef, [c.GetX(), c.GetY(), c.GetZ()], -r)) return false; for (const w of handles.values()) if (w.isStatic && w.kind !== 'road' && w.half) { if (Math.abs(c.GetX() - w.center[0]) < w.half[0] + r && Math.abs(c.GetY() - w.center[1]) < w.half[1] + r && Math.abs(c.GetZ() - w.center[2]) < w.half[2] + r) return false; } return true; };
      for (const h of handles.values()) if (h.fresh && h.freedAt !== undefined && stepCount - h.freedAt >= 20 && (h.reshaped && clearOfWalls(h))) { if (SWITCH_TO_DEBRIS) { bi.SetObjectLayer(h.body.GetID(), L_DEBRIS); h.fresh = false; } }   /* S2 (R41): measured on the lab wall (a box that reaches 0.5 m under the road): the bumper rested at 0.00 m in FRESH and sank to -0.35 m the step it joined L_DEBRIS (the wall's part under the road pushed it down); pieces stay in FRESH, which meets the road, the cars and every other piece */   // a freed part meets walls and cars 1/3 s after it is let go
      // posed traffic is already written (setPose); a hit body is dynamic and free.
      ji.Step(STEP, 1);
      stepCount++;
      for (const h of handles.values()) if (h.pushOut && !h.attached && !h.removed && h.freedAt !== undefined && stepCount - h.freedAt < 240) h.pushOut(0.03);   // T4: a freed piece the contact solver let sink into a wall is placed back out (the first 4 s)
      for (const h of handles.values()) if (h.owner && !h.attached) {   // G1: a part leaves its car's group once its bounding sphere is clear of the car's boxes, or after 0.25 s
        const c = h.body.GetPosition(); const w = [c.GetX(), c.GetY(), c.GetZ()];
        if (!phys.pointInside(h.owner, w, 0)) {   /* S2 round 5: no 15-step clock: a torn piece ignores its OWN car until its centre has left the car's hull (measured: the bumper joined the car's collision after 15 steps while still inside it and was pushed out the short way, down through the road, -0.35 m) */ bi.SetCollisionGroup(h.body.GetID(), new J.CollisionGroup(groupFilter, nextGroup++, 16)); h.owner = null;   /* S2: a freed piece has a group of its own: it hits every piece and every car */ }
      }
      if (pending.size) {
        const list = [...pending.values()]; pending.clear();
        for (const a of list) {
          let { h1, h2 } = a; let dA = a.d1, dB = a.d2; let n = a.n.map((v) => v / Math.max(1, a.cnt));
          // bodyA is never static; if both movable the hero is A
          if (h1.isStatic || (!h2.isStatic && h2.kind === 'hero' && h1.kind !== 'hero')) { [h1, h2] = [h2, h1]; [dA, dB] = [dB, dA]; n = n.map((v) => -v); }
          const nl = Math.hypot(...n) || 1; n = n.map((v) => v / nl);
          const pts = a.pts; const c = [0, 0, 0];
          for (const p of pts) { c[0] += p[0]; c[1] += p[1]; c[2] += p[2]; }
          const k = Math.max(1, pts.length); c[0] /= k; c[1] /= k; c[2] /= k;
          const dVkmh = dA * KMH, dVkmhB = h2.isStatic ? 0 : dB * KMH;   // a static body has no delta-V
          // a kinematic traffic body that was struck turns dynamic
          for (const hh of [h1, h2]) if (!hh.isStatic && hh.becomeDynamic && !hh.isDynamic && (hh === h1 ? dVkmh : dVkmhB) >= BODY.minDvKmh) hh.becomeDynamic();
          const hit = { bodyA: h1, bodyB: h2, point: c, points: pts, normal: n, dVkmh, dVkmhB, impulse: dA * h1.mass };
          for (const cb of hitCbs) cb(hit);
          if (h1.onHit) h1.onHit(hit, true, dVkmh); if (h2.onHit) h2.onHit(hit, false, dVkmhB);
        }
      }
      { const bodies = []; for (const h of handles.values()) { if (h.isStatic) continue; const p = h.body.GetPosition(), q = h.body.GetRotation(); bodies.push({ id: h.id, kind: h.kind, p: [p.GetX(), p.GetY(), p.GetZ()], q: [q.GetX(), q.GetY(), q.GetZ(), q.GetW()] }); }
        phys.ring.push({ step: stepCount, t: stepCount * STEP, bodies }); if (phys.ring.length > 240) phys.ring.shift(); }
      // write poses of dynamic traffic
      for (const h of handles.values()) {
        if (h.object3d && h.isDynamic) {
          const p = h.body.GetPosition(), q = h.body.GetRotation();
          h.object3d.position.set(p.GetX(), p.GetY(), p.GetZ()); h.object3d.quaternion.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
        }
      }
    },

    /** The last 4 s (240 steps: the replay now waits for the hit's geometry, B1 round 1) of every body's pose, for P4's replay: [{ step, t, bodies:[{id, kind, p, q}] }] */
    ring: [],
    rebase(dz) {
      for (const h of handles.values()) {
        const p = h.body.GetPosition();
        bi.SetPosition(h.body.GetID(), new J.RVec3(p.GetX(), p.GetY(), p.GetZ() + dz), J.EActivation_DontActivate);
        if (h.prev) h.prev[2] += dz;
        if (h.object3d) h.object3d.position.z += dz;
      }
    },
    /** S2 (R48): the debris handles (parts and pieces), for the ghosting test */
    /** S2 (R48): the static boxes that are not the road */
    staticBoxes() { return [...handles.values()].filter((h) => h.isStatic && h.kind !== 'road' && h.half && h.center); },
    debrisHandles() { return [...handles.values()].filter((h) => h.kind === 'debris'); },
    dispose() { if (phys._dead) return; phys._dead = true; handles.clear(); J.destroy(ji); },   // the listener and filters are tiny and Jolt may still hold them: left alone
  };
  return phys;
}
