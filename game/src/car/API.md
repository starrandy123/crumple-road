# The car's API (P2). P3 and P4 code against this. A change goes through the lead.

Frame: forward is -Z, right is +X, Y up, metres, seconds. One fixed physics step = 1/60 s. All randomness is `mulberry32(seed)` (`game/src/car/rng.js`).

## game/src/car/physics.js  (the Jolt world adapter)
```js
import { createPhysics } from './physics.js';
const phys = await createPhysics({ seed });      // Jolt wasm (vendor/jolt, jolt-physics 1.1.2), gravity -9.81
phys.step();                                     // ONE fixed 1/60 s step; then calls every onHit callback with this step's hits
phys.addStaticBox({ center:[x,y,z], half:[x,y,z], quat:[x,y,z,w], kind:'road'|'rail'|'barrier' })   // -> id (number)
phys.removeBody(id)                              // a static id, or a handle.id
phys.addKinematicVehicle({ object3d, half:[x,y,z], mass, kind })   // -> handle  (traffic; box body of the vehicle's size)
handle.setPose(pos /*THREE.Vector3*/, quat /*THREE.Quaternion*/)    // call each step while kinematic
handle.isDynamic                                 // false until the first hit with delta-V >= 3 km/h; then true: the body became dynamic with
                                                 // its last kinematic velocity; traffic stops calling setPose (the adapter now writes object3d)
handle.id, handle.kind, handle.mass, handle.userData
phys.onHit(cb)  // cb({ bodyA, bodyB, point:[x,y,z], points:[[x,y,z],...], normal:[x,y,z], dVkmh, dVkmhB, impulse })
                // bodyA/bodyB are handles ({id, kind, mass, car?}); a static body's handle has kind 'road'|'rail'|'barrier'.
                // bodyA is never static; if both are movable the hero (kind 'hero') is bodyA. `normal` points from bodyA toward bodyB.
                // `dVkmh` is bodyA's delta-V in km/h (change in its velocity at the contact: Jolt's own sEstimateCollisionResponse,
                // restitution 0); `dVkmhB` is bodyB's; `impulse` is the contact impulse in N s; `point` is the patch centre.
                // One call per body pair per step (patch points merged).
phys.rebase(dz)                                  // shift every body by dz along Z
phys.raw                                         // { Jolt, system, bodies } for the car module; not for P3/P4
```
`phys.addCarBody(...)` and the vehicle controller are P2 internals used by `car.js`.

## game/src/car/models.js
```js
const family = await loadCarFamily();            // GLBs from assets/cars/, parsed once
const hero = family.makeHero();                  // -> Car (see car.js): the white Thunderbolt '96, dentable panels
const t = family.makeTraffic(kind, paintHex);    // kind 'saloon'|'goblin'|'pickup'|'boxtruck' -> { object3d, half:[x,y,z], mass, car }
```
`hero.object3d` is a THREE.Group already facing -Z (it is converted from the GLB's +Z). Add it to your scene; physics writes its pose.

## game/src/car/car.js (the Car)
```js
const car = hero;                                // or t.car
car.attach(phys, { position:[x,y,z], speedKmh, seed })   // creates the Jolt body (compound: cabin core + crush zones) and starts it
car.update(dt)                                   // after phys.step(): sync pose, grow crushes, loosen/tear parts, free debris
car.damage                                       // { dollars, crashes, engineHealth, wheels:[{bend,off}x4], totaled, parts:{name:{state,depth}} }
car.hits                                         // [{ point, normal, dVkmh, crushM, panels:[...], t }]
car.repair()                                     // clean car (panels, parts, damage)
car.measuredCrushM()                             // front-most setback read from the geometry, metres
car.snapshot()                                   // hash of every dentable vertex + pose, for the determinism test
```

## Test hook: window.__CRUMPLE  (measured, never inferred)
`{ cars: [{ id, panels:{name:{maxDispM, maxAt:[x,y,z], state, depthM}}, engineHealth, wheelBend:[..], hits:[..], hash }], time, steps }`
Views (`?crashtest=1`, `?assemble=1`, `?debug=1`) live in `game/src/car/views/*.js`; dev pages in `game/pages/car/`.

## Round 2 and Phase B additions
```js
// traffic: every vehicle is ONE merged object of 1 to 3 draw calls (paint, dark, glass), origin at its box centre (so pos.y = half[1] puts it on the road)
const t = family.makeTraffic('saloon'|'goblin'|'pickup'|'boxtruck', '#B8322C')   // -> { object3d, half, mass, car:null, onHit }   (onHit is picked up by phys.addKinematicVehicle)
phys.removeBody(handleOrId); phys.rebase(dz);                                      // both work for statics, kinematic traffic, cars and debris
phys.ring                                                                          // last 240 steps (4 s): [{ step, t, bodies:[{ id, kind, p:[x,y,z], q:[x,y,z,w] }] }]
// the drive (game/src/car/drive.js)
import { attachDrive } from './drive.js';  const d = attachDrive(car, phys);       // after car.attach(); car.drive === d
d.steer = -1..1 (+1 right); d.gas = bool; d.brake = bool;                          // held inputs; with none the car holds 100 km/h
d.update(); phys.step(); car.update(); d.syncWheels();                             // ONE fixed step, in this order
d.power()  d.smoke() ('none'|'light'|'dark')  d.pull()  d.wheelsOff()  d.scraping()  d.totaled()  d.forwardSpeedKmh()
d.events                                                                           // [{ type:'recover_start'|'recovered', t }]
d.record = []  // logs {steer,gas,brake} per step;  d.playback = [...]  // replays them
// damage state read by the HUD and effects
car.damage = { dollars, crashes, engineHealth, totaled, deepestCrush, parts:{name:{state,depth}} };  car.wheels[i] = { bend (deg), off, pushed (m), hub };  car.events (tear/glass/crack/smash/wheel_off, clear after reading)
// the replay's data (P4)
car.hits[i] = { crash, point, normal, dVkmh, crushM, snapshots:[{ panel, mesh, before:Float32Array, after:Float32Array }], timing:{ startStep, steps:6, seconds:0.1 } }
car.getPanelPositions(name) -> Float32Array;  car.setPanelPositions(name, array)   // animate before -> after over timing.seconds in slow motion
car.snapshot() -> hash of every dent vertex and the pose (determinism test R8)
```

## v2 (B1): the crumpled copy and the parts letting go
```js
// DESIGN_V2 4.1: every dentable paint/underbody mesh m has m.crumple (Float32Array, the delta a vertex travels at amount 1, same vertex order) and m.amount (Float32Array 0..1, the memory, only upward).
// A hit sets amount = max(amount, cosWeight(dist, 0.25 + 0.006 dV) x severity x growth); position = rest + disp(push) + amount x crumple. Pure maths: crumple.js crumpleDelta / crumpleWeight.
// Normals: CreasedNormals.updatePatch(positions, normals, faceFlags) re-measures only the flagged faces and the vertices that share a place with them.
car.perf                 // { hitMs, applyMs, finishMs, steps, worstStepMs }: CPU spent growing dents (R30 reads it on a 4x throttled phone profile)
car.damage.parts[n].phase  // 'attached' | 'sprung' | 'hanging' | 'popped' | 'cracked' | 'burst' | 'smashed' | 'snapped' | 'torn'  (state stays attached | loose | torn)

// DESIGN_V2 4.2 / 4.3: ONE event per part STATE change, pushed into car.events (cleared by the reader, like the others):
//   { type: 'state', part: 'door_FL', from: 'attached', to: 'sprung', cost: 650 /* our damage dollars billed at this change */, t: 1.234 /* car.time, seconds */ }
// parts and their states:  door  attached > sprung (frame crush > 0.30 m, 0.15 s after contact; swings after) > torn
//   bumper_F/R attached > hanging (one end lets go) > torn      hood, trunk  attached > popped (latch) > torn
//   glass_front attached > cracked > burst      other glass attached > burst      light_* attached > smashed (lens shards)      mirror_* attached > snapped (a free body, tumbles)
// The old events ('crack', 'glass', 'smash', 'tear', 'wheel_off') still fire beside these; the feed reads type 'state'.
```
