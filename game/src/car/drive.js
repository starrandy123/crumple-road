// The drive: Jolt's WheeledVehicleController on the car's compound body (set up as in JoltPhysics.js Examples/vehicle_wheeled.html, MIT:
// VehicleConstraintSettings, WheelSettingsWV, WheeledVehicleControllerSettings, differentials, VehicleCollisionTesterRay, the step listener).
// Arcade on a phone: with no input the car holds 100 km/h; steering angle falls with speed; damage changes the drive (DESIGN 5.4).
// REVERSE (RV): the direction flips the way Jolt's own vehicle sample does (Samples/Tests/Vehicle/VehicleTest.cpp, MIT: it tracks `mPreviousForward`; a reverse input while the
// vehicle still rolls forward is turned into the brake, and only once it is nearly stopped does the input go negative and the automatic transmission pick the reverse gear,
// and the mirror for forward input while rolling back): brake held = brake while moving forward, reverse from rest (up to DRIVE.reverseMaxKmh); gas while backing = brake, then forward.
// Every number is in feel.js.
import * as THREE from 'three';
import { DRIVE, WHEEL, STEP } from '../feel.js';

const KMH = 3.6;
const lerp = (a, b, t) => a + (b - a) * t;
const _sq = new THREE.Quaternion();

export function attachDrive(car, phys) {
  const J = phys.raw.Jolt, body = car.handle.body, sys = phys.raw.system;
  const vs = new J.VehicleConstraintSettings();
  vs.mForward = new J.Vec3(0, 0, -1); vs.mUp = new J.Vec3(0, 1, 0);
  vs.mMaxPitchRollAngle = Math.PI;                 // never refuse to simulate a rolled car: the recovery decides
  vs.mWheels.clear();
  const spec = car.model.spec;
  const curve = (c, pts, k = 1) => { c.Clear(); for (const [x, y] of pts) c.AddPoint(x, y * k); c.Sort(); };
  car.wheels.forEach((w, i) => {
    const ws = new J.WheelSettingsWV();
    ws.mPosition = new J.Vec3(w.hub.x, w.hub.y + DRIVE.suspAttachUp, w.hub.z);
    ws.mWheelForward = new J.Vec3(0, 0, -1); ws.mWheelUp = new J.Vec3(0, 1, 0);
    ws.mSuspensionDirection = new J.Vec3(0, -1, 0); ws.mSteeringAxis = new J.Vec3(0, 1, 0);
    ws.mRadius = spec.radius; ws.mWidth = spec.width;
    ws.mSuspensionMinLength = DRIVE.suspMin; ws.mSuspensionMaxLength = DRIVE.suspMax;
    ws.mMaxSteerAngle = w.hub.z < 0 ? DRIVE.maxSteerRad : 0;       // the front pair steers (front is -Z)
    ws.mMaxHandBrakeTorque = w.hub.z < 0 ? 0 : 4000;
    if (DRIVE.tuneTyres) {   // T5: OFF = T1's car (Jolt's default tyre curve and spring); on = T2's tuned curves and spring
      curve(ws.mLateralFriction, w.hub.z < 0 ? DRIVE.latFront : DRIVE.latRear);   // T2: Jolt's tyre curve (slip angle -> friction), front and rear
      ws.mSuspensionSpring.mFrequency = DRIVE.suspFreq; ws.mSuspensionSpring.mDamping = DRIVE.suspDamp;
    }
    vs.mWheels.push_back(ws);
  });
  const cs = new J.WheeledVehicleControllerSettings();
  cs.mEngine.mMaxTorque = DRIVE.engineTorque;
  cs.mTransmission.mClutchStrength = 10;
  vs.mController = cs;
  cs.mDifferentials.clear();
  const front = new J.VehicleDifferentialSettings(); front.mLeftWheel = 0; front.mRightWheel = 1; front.mEngineTorqueRatio = 0.5; cs.mDifferentials.push_back(front);
  const rear = new J.VehicleDifferentialSettings(); rear.mLeftWheel = 2; rear.mRightWheel = 3; rear.mEngineTorqueRatio = 0.5; cs.mDifferentials.push_back(rear);
  if (DRIVE.antiRoll > 0) for (const [l, r] of [[0, 1], [2, 3]]) { const ar = new J.VehicleAntiRollBar(); ar.mLeftWheel = l; ar.mRightWheel = r; ar.mStiffness = DRIVE.antiRoll; vs.mAntiRollBars.push_back(ar); }   // T2: anti-roll bars
  const constraint = new J.VehicleConstraint(body, vs);
  constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterRay(1));
  sys.AddConstraint(constraint);
  sys.AddStepListener(new J.VehicleConstraintStepListener(constraint));
  const controller = J.castObject(constraint.GetController(), J.WheeledVehicleController);

  // T2 drift: Jolt's supported per-step hook (WheeledVehicleController tire max-impulse callback, JoltPhysics.js WheeledVehicleControllerCallbacksJS): everything is Jolt's own
  // (impulse = friction x suspension impulse) except the REAR wheels' lateral impulse, scaled by d.rearGrip (1 normally; down to DR.rearK while brake + steer are held above 40 km/h).
  // Installed ONLY when the drift is on: with it off the vehicle runs Jolt's own default tyre impulse (the same formula), with no JS call per wheel per step (phone frame time).
  const tireCb = DRIVE.drift.enabled ? new J.WheeledVehicleControllerCallbacksJS() : null;
  if (tireCb) tireCb.OnTireMaxImpulseCallback = (wheel, outPtr, susp, lonF, latF) => {
    const r = J.wrapPointer(outPtr, J.TireMaxImpulseCallbackResult);
    r.mLongitudinalImpulse = lonF * susp; r.mLateralImpulse = latF * susp * (wheel >= 2 && DRIVE.drift.enabled ? d.rearGrip : 1);
  };
  if (tireCb) tireCb.SetWheeledVehicleController(controller);

  const d = {
    rearGrip: 1,
    steer: 0, gas: false, brake: false,            // inputs: steer in [-1, 1] (+1 right), gas and brake held
    record: null, playback: null, k: 0,   // inputs: set record = [] to log every step, playback = [...] to replay them
    driftK: 0, drifting: false, reversing: false, angle: 0, stuckT: 0, recoverT: 0, recovered: 0, events: [], throttleOut: 0,
    constraint, controller, tireCb,
    forwardSpeedKmh() { const q = car.handle.pose().q, v = car.handle.velocity(); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3])); return (v[0] * f.x + v[1] * f.y + v[2] * f.z) * KMH; },
    power() { return DRIVE.powerFloor + DRIVE.powerFromHealth * car.damage.engineHealth / 100; },
    /** the steering pull of bent wheels, in radians of wheel angle toward the bent side (+ = right) */
    pull() { let p = 0; for (const w of car.wheels) if (!w.off) p += WHEEL.steerPullRadPerDeg * w.bend * (Math.sign(w.hub.x) || 1); return p; },
    smoke() { const h = car.damage.engineHealth; return h < DRIVE.smokeHeavy ? 'dark' : h < DRIVE.smokeLight ? 'light' : 'none'; },
    wheelsOff() { return car.wheels.filter((w) => w.off).length; },
    totaled() { return car.damage.totaled || this.wheelsOff() >= 3; },
    scraping() { return this.wheelsOff() > 0; },
    /** the body's slip angle in radians: where the car points against where it goes (+ = pointing right of its travel), 0 under 1.5 m/s */
    slipRad() { const q = car.handle.pose().q, v = car.handle.velocity(); const f = new THREE.Vector3(0, 0, -1).applyQuaternion(_sq.set(q[0], q[1], q[2], q[3])); const sp = Math.hypot(v[0], v[2]); if (sp < 1.5) return 0; let d = Math.atan2(f.x, -f.z) - Math.atan2(v[0], -v[2]); while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; },
    /** one fixed step of driver input, BEFORE phys.step() */
    update() {
      if (this.playback) { const i = this.playback[this.k++] || this.playback[this.playback.length - 1]; if (i) { this.steer = i.steer; this.gas = i.gas; this.brake = i.brake; } }
      if (this.record) this.record.push({ steer: this.steer, gas: this.gas, brake: this.brake });
      const sp = this.forwardSpeedKmh(), pw = this.power();
      const dead = this.totaled();
      const target = dead ? 0 : (this.gas ? DRIVE.topKmh : DRIVE.cruiseKmh) * pw;
      let fwd = 0, br = 0, hand = 0;
      const flip = DRIVE.reverseFlipKmh;
      this.reversing = !dead && (sp < -flip || (this.brake && sp <= flip));
      if (dead) { br = 1; }
      else if (this.brake) {                                  // brake held: brake while rolling forward; from (nearly) rest, back up (the transmission picks reverse on a negative input)
        if (sp > flip) br = 1; else if (sp > -DRIVE.reverseMaxKmh * pw) fwd = -DRIVE.reverseThrottle; else br = 1;
        this.integ = 0;
      } else if (sp < -flip) { br = 1; this.integ = 0; }     // gas (or the cruise) while rolling backward: brake first, then it drives forward
      else { const err = target - sp; this.integ = Math.max(0, Math.min(0.6, (this.integ || 0) + err * DRIVE.throttleIntegral)); if (err >= 0) fwd = Math.min(pw, err * DRIVE.throttleGain + this.integ); else { br = Math.min(1, -err * DRIVE.brakeGain); this.integ *= 0.98; } }
      // speed-sensitive wheel angle with its own rate; bent wheels pull
      const sNorm = Math.min(1, Math.max(0, Math.abs(sp) / DRIVE.topKmh));
      const maxAng = lerp(DRIVE.steerAtZero, DRIVE.steerAtTop, sNorm);
      const want = this.steer * maxAng;
      const rate = (Math.abs(want) < Math.abs(this.angle) ? DRIVE.steerReturn : DRIVE.steerRate) * STEP;
      this.angle += Math.max(-rate, Math.min(rate, want - this.angle));
      // T2 drift: brake + steer above 40 km/h breaks the rears loose (Jolt's handbrake torque on them) and moves their lateral-friction curve to a drift curve: it peaks near 9 deg of slip and falls to about 0.65 of
      // the peak past 30 deg (Marco Monster's lateral force curve), so the tail slides but the tyres still bite. The grip is blended back over DR.releaseS when the brake or the steering lets go
      // (ArcadeCarPhysics' handbrake slippery-time, which also eases the grip back by a smooth step). The cruise keeps some power on.
      const DR = DRIVE.drift, sl = this.slipRad();
      const v3 = car.handle.velocity(); this.drifting = DR.enabled && !dead && this.brake && Math.abs(this.steer) > DR.steerMin && Math.hypot(v3[0], v3[2]) * KMH > DR.minKmh;   // the speed gate is the car's travel speed, not its forward part (a car sliding sideways is still drifting)
      this.driftK = Math.max(0, Math.min(1, this.driftK + (this.drifting ? STEP / DR.blendS : -STEP / DR.releaseS)));
      const sk = this.driftK * this.driftK * (3 - 2 * this.driftK);   // smooth step
      this.rearGrip = lerp(1, DR.rearK, sk);   // read by the tire callback below: the rear wheels' lateral impulse is scaled by it (the curves themselves are set once)
      let steerAng = this.angle + this.pull() - sk * DR.counter * sl;
      if (this.drifting) { fwd = DR.power * pw; br = DR.brake; hand = DR.handbrake; }
      // traction control: the cruise would otherwise hold full throttle while the car is sideways or at full lock (4 km/h under the target is full throttle), and driven wheels with wheelspin lose their lateral grip in Jolt's combined-slip limit:
      // the throttle is cut with the slip angle and with the steering (DRIVE.tractionSlipDeg / tractionSteerCut), so the tyres keep their sideways grip and a released slide catches
      if (DR.tractionControl && !dead && fwd > 0) fwd *= (1 - Math.max(0, Math.min(1, (Math.abs(sl) * 57.2958 - DR.tractionSlipDeg) / DR.tractionSlipSpan))) * (1 - DR.tractionSteerCut * Math.abs(this.steer));
      const right2 = Math.max(-1, Math.min(1, steerAng / DRIVE.maxSteerRad));
      controller.SetDriverInput(fwd, right2, br, hand);
      this.throttleOut = fwd;
      // scrape: a gone wheel drags
      body.GetMotionProperties().SetLinearDamping(this.wheelsOff() * DRIVE.scrapeDamping * 0.1);
      this._recovery(sp);
    },
    _recovery(sp) {
      const q = car.handle.pose().q; const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(q[0], q[1], q[2], q[3]));
      const flipped = up.y < DRIVE.upsideDownUp, stuck = this.gas && Math.abs(sp) < DRIVE.stuckKmh;
      if (this.recoverT > 0) { this.recoverT -= STEP; if (this.recoverT <= 0) this._setBack(); return; }
      this.stuckT = (flipped || stuck) ? this.stuckT + STEP : 0;
      if (this.stuckT >= DRIVE.stuckSeconds) { this.recoverT = DRIVE.recoverSeconds; this.stuckT = 0; this.events.push({ type: 'recover_start', t: car.time }); }
    },
    _setBack() {
      const { p } = car.handle.pose(); const lanes = DRIVE.lanes; let lx = lanes[0]; for (const l of lanes) if (Math.abs(l - p[0]) < Math.abs(lx - p[0])) lx = l;
      car.handle.setPose([lx, car.model.spec.radius + 0.35, p[2]], [0, 0, 0, 1]);
      car.handle.setVelocity([0, 0, -DRIVE.cruiseKmh / KMH]); phys.raw.bodyInterface.SetAngularVelocity(body.GetID(), new J.Vec3(0, 0, 0));
      this.angle = 0; this.recovered++; this.events.push({ type: 'recovered', t: car.time });
    },
    /** wheels follow the physics: spin, steer, suspension (the car's _wheelVisuals adds push, camber and toe) */
    syncWheels() {
      car.wheels.forEach((w, i) => {
        const jw = constraint.GetWheel(i);
        w.spin.rotation.x = jw.GetRotationAngle() * -1;
        w.steerVisual = -jw.GetSteerAngle();
        w.susp = jw.GetSuspensionLength ? jw.GetSuspensionLength() : null;
      });
    },
  };
  car.drive = d;
  // T1: the wheel's y is where Jolt's wheel is (its spring's top minus the spring), so the visible tyre stands ON the road (the old extra -0.04 sank it 4-5 cm)
  const base = car._wheelVisuals.bind(car);
  const _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _ax = new THREE.Vector3(), _up = new THREE.Vector3(), HW = car.model.spec.width / 2, RAD = car.model.spec.radius;
  car._wheelVisuals = function () {
    base();
    car.wheels.forEach((w, i) => {
      if (w.steerVisual) w.pivot.rotation.y += w.steerVisual;
      if (w.susp == null) return;
      w.pivot.position.y = w.hub.y + (DRIVE.suspAttachUp - w.susp) + (w.tiltLift || 0);
      // T1: the tyre's lowest point is never under the road Jolt's wheel touches (a bump stop, a rolled body or a bent wheel would sink it): lift the hub by what is missing
      const jw = constraint.GetWheel(i); if (!jw.HasContact()) return;
      const cy = jw.GetContactPosition().GetY(), pq = car.handle.pose(); _q.set(pq.q[0], pq.q[1], pq.q[2], pq.q[3]);
      _v.set(w.pivot.position.x, w.pivot.position.y, w.pivot.position.z).applyQuaternion(_q);
      _ax.set(1, 0, 0).applyEuler(w.pivot.rotation).applyQuaternion(_q);
      const low = pq.p[1] + _v.y - (HW * Math.abs(_ax.y) + RAD * Math.sqrt(Math.max(0, 1 - _ax.y * _ax.y)));
      if (low < cy) { _up.set(0, 1, 0).applyQuaternion(_q); w.pivot.position.y += (cy - low) / Math.max(0.3, _up.y); }
    });
  };
  return d;
}
