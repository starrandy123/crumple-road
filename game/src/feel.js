// Every feel number lives here (DESIGN.md sections 5.2 to 5.5). Nothing in the car code carries a bare tuning number.
// Units: metres, seconds, kg, km/h where the name says KMH, radians. Forward is -Z.
export const STEP = 1 / 60;            // fixed physics step, s

// ---- the crush (DESIGN 5.3): the FORM of Campbell's crush model, C = (dV - b0) / b1; b0 and b1 are OUR tuning ----
export const CRUSH = {
  b0Kmh: 8,                // nothing permanent below this delta-V
  b1KmhPerM: 79,           // km/h of delta-V per metre of crush (public theses report 49 to 104)
  capFront: 0.80, capRear: 0.70, capSide: 0.22, capRoof: 0.25,   // the cabin never caves in: crush stops here (metres)
  radiusBase: 0.30, radiusPerCrush: 0.5,   // R = 0.30 + 0.5 C
  noiseAmp: 0.03, noiseWavelength: 0.25,   // crumple noise: at most 3 % of the depth at 0.25 m (the lead's round 1)
  creaseRound: 0.03,       // a fold's crease is rounded over about this length
  maxSlope: 0.6,           // a cosine dent never displaces a vertex more than this per metre from an undisplaced neighbour
  wideContact: 0.6,        // a contact patch wider than this shortens the front like an accordion instead of denting it
  wrinkles: 2.5, wrinkleOut: 0.04,   // side skins buckle outward in 2 to 3 wrinkles, amplitude as a fraction of C
  growSeconds: 0.1,        // a crush takes 0.1 s of game time (6 steps)
  mergeSeconds: 0.5,       // contacts within 0.5 s are one crash
  crashMinKmh: 12,         // a crash
  axialDegrees: 35,        // within this of the long axis: axial fold on hood, trunk
  foldCreaseFraction: 0.40, accordionFromC: 0.40,
  barePastDepth: 0.08, bareFullDepth: 0.20, bareTint: 0.63,   // vertex colour: paint to bare metal
  creaseDegrees: 30,       // toCreasedNormals angle
  maxEdge: 0.06,           // re-tessellation, metres (hood, trunk, doors, bumpers)
  bodyMaxEdge: 0.10,       // the body shell (fenders, roof, pillars): broad dents; 0.06 here would put the hero over 60K triangles (measured 71K)
  bumperAbsorb: 0.18,      // the bumper's foam and crash box swallow the first 8 cm (open-road elastic travel, front 0.08) before it counts as the PART's dent depth
};

// ---- the parts (DESIGN 5.2): [loosenAt, tearAt, cost $]; depths are the panel's own dent depth in metres ----
export const PARTS = {
  bumper_F: { loosen: 0.15, tear: 0.30, cost: 1900, kind: 'bumper', absorb: CRUSH.bumperAbsorb, mass: 14 },
  bumper_R: { loosen: 0.15, tear: 0.30, cost: 1700, kind: 'bumper', absorb: CRUSH.bumperAbsorb, mass: 14 },
  hood:     { loosen: 0.40, tear: 0.72, cost: 2800, kind: 'hood', mass: 16 },
  trunk:    { loosen: 0.35, tear: 0.65, cost: 2400, kind: 'trunk', mass: 14 },
  door:     { loosen: 0.12, tear: 0.22, cost: 2600, kind: 'door', mass: 24 },   // each door
  body:     { loosen: Infinity, tear: Infinity, cost: 9000, kind: 'shell', mass: 0, billedAt: 0.80 },
};
export const GLASS = {   // delta-V (km/h) at the glass; windshield cracks then shatters
  windshieldCrack: 25, windshieldShatter: 50, cost: { glass_front: 1400, glass_rear: 900, side: 450 },
  rearSideShatter: 30,
};
export const SMALL = {   // delta-V (km/h) within reach of the part
  light: { shatterKmh: 20, cost: { front: 650, rear: 380 }, reach: 0.45 },
  mirror: { shatterKmh: 15, cost: 320, reach: 0.40 },
};
export const WHEEL = { tearKmh: 55, reach: 0.60, bendKmh: 15, bendDegPerKmh: 0.3, tearBendDeg: 20, cost: 3200, steerPullRadPerDeg: 0.0007 };
export const ENGINE = { startHealth: 100, frontThirdKmh: 15, lossPerKmh: 1.6, maxLossPerHit: 45, cost: 22000, frameCost: 15000, frameFrom: 0.30, frameSpan: 0.50 };

// ---- debris (DESIGN 10) ----
export const DEBRIS = { max: 16, lieSeconds: 20, kick: 2.5, up: 1.5, linearDamping: 0.05, angularDamping: 0.15 };

// ---- physics bodies ----
export const BODY = {
  heroMass: 1350, saloonMass: 1300, pickupMass: 1900, boxTruckMass: 7500, goblinMass: 1300,
  friction: 0.05, restitution: 0.0, linearDamping: 0.0, angularDamping: 0.3,
  heroComLower: 0,         // T3: metres the hero's centre of mass is lowered (Jolt OffsetCenterOfMassShape, as vehicle_wheeled.html does)
  slabDepth: 0.25,         // thickness of a crush-zone slab
  minDvKmh: 3,             // a kinematic traffic body turns dynamic at this delta-V
};

// ---- the drive (DESIGN 5.4; Phase B wires these) ----
export const DRIVE = {
  cruiseKmh: 100, topKmh: 170,
  steerAtZero: 0.50, steerAtTop: 0.12, steerRate: 2.5, steerReturn: 4.0,
  powerFloor: 0.4, powerFromHealth: 0.6,
  smokeLight: 60, smokeHeavy: 30, misfire: 40,
  wheelbaseM: 2.6, maxSteerRad: 0.5,       // Jolt's steer angle at input 1; our speed-sensitive angle is a fraction of it
  throttleGain: 0.3, throttleIntegral: 0.0004, brakeGain: 0.05,     // the cruise controller: forward = gain x speed error (km/h)
  engineTorque: 450,                       // N m, the Jolt engine (the cruise controller decides the throttle)
  reverseFlipKmh: 2, reverseMaxKmh: 25, reverseThrottle: 0.7,   // RV: brake held under 2 km/h reverses, up to 25 km/h
  suspMin: 0.12, suspMax: 0.32, suspAttachUp: 0.24,   // metres: the spring's top sits this far above the hub
  scrapeDamping: 0.35,                     // extra linear damping per wheel that is gone
  stuckKmh: 5, stuckSeconds: 3, recoverSeconds: 1.5,   // under 5 km/h with gas for 3 s, or upside down: back on its wheels after 1.5 s
  upsideDownUp: 0.15,                      // body up-vector y below this is upside down
  lanes: [-5.4, -1.8, 1.8, 5.4],
  // T2 (10 Dec): handling. Jolt's own tyre model (WheelSettingsWV curves, VehicleAntiRollBar, the spring) tuned first; the drift is Jolt's handbrake on the rears + a lower rear lateral curve while it lasts.
  // curves are [slip angle deg, friction] points (Jolt's mLateralFriction: friction coefficient against slip angle in degrees)
  latFront: [[0, 0], [3, 1.2], [20, 1.0]],
  latRear: [[0, 0], [3, 1.5], [20, 1.3]],       // the rear holds a little more than the front: planted, understeers into a corner, never snaps
  tuneTyres: false,                        // T5 (10 Dec): OFF = T1's tested car (Jolt's own tyre curve and spring); T2's tuned curves, spring and anti-roll bars wait behind this and antiRoll
  antiRoll: 0,                             // N/m (T2 used 3000) on the front and rear pair (Jolt VehicleAntiRollBar); 0 adds NO bar at all
  suspFreq: 1.5, suspDamp: 0.5,            // Jolt's wheel spring defaults (1.6 Hz / 0.7 flips the car)
  drift: { enabled: false, tractionControl: false, minKmh: 40, steerMin: 0.3, rearK: 0.55, counter: 0.5, handbrake: 0, power: 0.3, brake: 0, blendS: 0.12, releaseS: 0.4, tractionSlipDeg: 6, tractionSlipSpan: 14, tractionSteerCut: 0.5 },   // T2: brake + steer above 40 km/h scales the rear wheels' lateral impulse to rearK (swept: 0.25 of the curve peak lands 25 deg at 1 s), blended back over releaseS
};

// ---- the game (P4; DESIGN 2, 5.5, 7, 10) ----
export const GAME = {
  startKmh: 100, startLaneX: 1.8, startY: 0.75, settleSteps: 45,
  maxStepsPerFrame: 5,
  // a crash and the counter
  crashMinKmh: 12, severitySeconds: 0.3, countUpSeconds: 0.4, punchScale: 1.25, popAfterSeconds: 0.25, popSeconds: 1.1,
  shakeMetresPer10Kmh: 0.08, shakeSeconds: 0.35,
  // the replay (DESIGN 5.5)
  replayMinKmh: 40, replayStartAfter: 0.45, replayBefore: 0.6, replayBeforeScale: 0.5, replayAfter: 0.45, replayAfterScale: 0.25, replayGapSeconds: 5,
  replayCam: { up: 0.45, beside: 4, ahead: 2, fov: 50, dolly: 0.6 },
  // the chase camera: horizon 30 to 35 % from the top
  chase: { behind: 7.5, up: 3.4, fovPortrait: 58, fovLandscape: 52, fovPerSpeed: 8, horizonFrac: 0.32, followX: 0.85 },
  // totaled
  totaledStopKmh: 2, totaledMaxWait: 6, orbitRadius: 7.5, orbitUp: 3.2, orbitRadPerSec: 0.4,
  // effects
  offRoadX: 11, offRoadY: -1, offRoadSeconds: 1, sideUpY: 0.5, sideSeconds: 3, maxParticles: 400, trafficDrawM: 140, smokeLightHealth: 60, smokeDarkHealth: 30,
  // the attract shot (DESIGN 2): all in seconds of the shot's own clock
  attract: { camX: -0.6, trackX: -0.9, trackBehind: 3.2, camY: 3.0, aimY: 0.9, fovPortrait: 66, fovLandscape: 42, hitAt: 1.34, heroKmh: 150, truckKmh: 80, truckAfterKmh: 25, laneX: 5.4, heroOffsetX: 0, gap: 26, impactZ: -120, easeStart: 1.2, easeSeconds: 0.15, slowScale: 0.2, easeBack: 4.4, easeBackSeconds: 0.5, tapAt: 5.0, panSeconds: 1.9, followFrom: 1.2, followSeconds: 0.8, loopAt: 14 },
};

// ---- the crumpled copy (DESIGN_V2 4.1): a second, pre-crumpled shape per panel blended in by a per-vertex amount (Dagor's deformed copy) ----
export const CRUMPLE = {
  radiusBase: 0.25, radiusPerKmh: 0.006,   // falloff radius from the contact: 0.25 m + 0.006 m per km/h of delta-V
  sevMin: 0.2, sevSpanKmh: 45,             // how much of the copy a hit shows: (dV - 8) / 45 of it, at least 20 %
  axialReach: 0.2, axialUp: 0.3,           // an axial hit reaches back along the car: a fifth of the distance along the push counts
  ridge1: 0.30, ridge2: 0.58, ridgeW: 0.085, ridge1H: 0.13, ridge2H: 0.18, rearLift: 0.08,   // the hood's ridges (fractions of its length) and heights (m); they ride a slope, so the peaks MEASURE 30-45 % and 60-75 %
  fenderWrinkle: 0.035,
  minWeight: 0.03, noiseAmp: 0.012, noiseWavelength: 0.18, noisePower: 1.3,
};
// ---- the parts letting go (DESIGN_V2 4.2) ----
export const SPRING = { crushM: 0.30, delayS: 0.05, angle: 0.16, swing: 0.6, swingHz: 2.2, swingDecay: 3 };   // a door springs a hand's width when the frame crush passes 0.30 m, 0.05 s after contact
export const POP = { hood: { depth: 0.20, angle: 0.12 }, trunk: { depth: 0.20, angle: -0.12 } };       // the latch pops at this dent depth

// ---- the geometry job (B1 round 1): a hit is written over several steps, a fixed count of welded positions each ----
export const JOB = { worker: true, specAfter: 3, latencySteps: 3, cell: 0.3 };   // T1: a hit's geometry is handed to a Web Worker at growth step 3 and must land within 3 steps (0.05 s): inside 0.12 s of contact; cell = the welded-position grid

// ---- H2: parts on joints (DESIGN: hinges hold, bend and break by impulse). breakNs = the joint's impulse over ONE 1/60 s step (N s) past which it lets go ----
export const JOINTS = {
  door:   { limitDeg: 70, friction: 40, kick: 1.2, breakNs: 400 },
  hood:   { limitDeg: 80, friction: 40, kick: 1.5, breakNs: 400 },
  trunk:  { limitDeg: 80, friction: 40, kick: 1.5, breakNs: 400 },
  bumper: { endInset: 0.12, breakNs: 65, ripKmh: 55 },   // a hit at or past ripKmh rips both ends at once; below it the end nearer the hit lets go and the bumper hangs and drags
  mirror: { mass: 1.5, breakNs: 1.5 },
  hullPoints: 48, settleSteps: 2,
};
