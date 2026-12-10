# Credits (CRUMPLE ROAD, the car and the crumple)

## Car models (CC BY 4.0, attribution required; used here as MODIFIED copies)
Each model is CC BY 4.0 on its Sketchfab page (confirmed 8 Dec 2026 through Sketchfab's public API: licence "CC Attribution", author named below).
The files in `assets/cars/` are the already-modified models published by open-road (below), which split them into crash parts, added hinge pivots,
rebuilt wheels, renamed and repainted the materials, removed badges and converted the textures to WebP. We changed them further: converted to our frame
(forward -Z, right +X), re-tessellated and given dark cavities at load, repainted white (#F4F5F2) for the hero.

| File | In the game | Model | Author | Source | Licence |
|---|---|---|---|---|---|
| `assets/cars/sedan.glb` | the hero (white) and the traffic saloon | Thunderbolt '96 - Low Poly Model | Daniel Zhabotinsky | https://sketchfab.com/3d-models/thunderbolt-96-low-poly-model-25a4ff2002834ec1b4441c57ecd7ca9f | CC BY 4.0 |
| `assets/cars/offroad.glb` | the pickup in traffic (and the cab of the box truck, Phase B) | Bokaroo '67 - Low poly model | Daniel Zhabotinsky | https://sketchfab.com/3d-models/bokaroo-67-low-poly-model-22015d1863d6455aa31cfd738b972c50 | CC BY 4.0 |
| `assets/cars/supercar.glb` | the V12 Goblin in traffic | Fictional supercar - V12 Goblin | ollitei | https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786 | CC BY 4.0 |
The split, pivoted GLBs come from https://github.com/daranjacquet/open-road (`public/models/sedan.glb`, `offroad.glb`, `supercar.glb`), MIT, "Copyright (c) 2026 Open Road contributors"; its CREDITS.md says the models are CC BY 4.0 and lists the modifications above.

## Code ported (MIT)
- open-road, MIT, Copyright (c) 2026 Open Road contributors (https://github.com/daranjacquet/open-road): `game/src/car/paint.js` (tunePaint with the dark back face; makeCrackable, the glass crack shader) is ported from `src/render/car/paint.ts`; `game/src/car/models.js` follows `src/render/car/glb.ts` (meshopt-decoded GLB, parts by node extras `part_name` and `chassis_pivot`, geometry baked to chassis space, door glass hung under its door); `game/src/car/car.js` keeps open-road's PartsManager idea (parts torn by dent depth become free bodies with a box collider and a seeded kick) and its elastic travel (front 0.08 m) as the bumper's absorb. See `game/src/car/METHOD.md`.
- JoltPhysics.js (jrouwe), MIT: `Examples/contact_listener.html` (the contact listener and `sEstimateCollisionResponse` pattern) and `Examples/vehicle_wheeled.html` (WheeledVehicleController, Phase B) read at source. jolt-physics 1.1.2 is vendored in `vendor/jolt/` with its LICENSE.
- three.js r187 (MIT): GLTFLoader, MeshoptDecoder (meshoptimizer, MIT), TessellateModifier, `toCreasedNormals`, Sky.
- The form of the crush law, C = (dV - b0) / b1, is Campbell's crush model (the basis of NHTSA CRASH3); b0 = 8 km/h and b1 = 79 km/h per metre are our tuning, not published values.

## Read, not copied
aphix/crush-stream (no licence): read for method only, nothing copied. The game is a remake study inspired by Crash Engine (Softbody Games, Roblox); not affiliated. Behaviour read from public footage only; none of its names, art or sounds.
Forma (GPL) was not used: the licence held at source, so no panel was built there.

`assets/cars/supercar_lite.glb` is `supercar.glb` (V12 Goblin, ollitei, CC BY 4.0) simplified to about 27 % of its triangles with three.js's SimplifyModifier (a modification; the original is kept beside it).

## The v2 hero car (CC BY 4.0, H1, 9 Dec 2026)
| File | In the game | Model | Author | Source | Licence |
|---|---|---|---|---|---|
| `assets/cars/hero_v2.glb` | the v2 hero (white) | Generic Sedan Car | MMC Works | https://sketchfab.com/3d-models/generic-sedan-car-58c33766470d46e7b2aed542650494e5 | CC BY 4.0 |
Modified: decimated, split (into the game's named crash parts with hinge pivots), repainted white, converted (Blender 5 headless: `tools/hero/hero_v2_blender.py`, then `tools/hero/hero_v2_pack.mjs` with gltf-transform and meshoptimizer, MIT). Licence text and notice: `vendor/hero_src/LICENSE.txt`.

| `game/src/game/tyrefx.js` | skid marks and tyre dust, ported from pmndrs/racing-game `src/effects/Skid.tsx`, `Dust.tsx` (and the camera's follow smoothing) | racing-game | pmndrs contributors | https://github.com/pmndrs/racing-game | MIT (`vendor/racing-game/LICENSE`) |

## S2 (10 Dec 2026): skid ribbon
Method of Nition/UnitySkidmarks (Skidmarks.cs, BSD 2-Clause, Copyright Nition 2017): one mesh, a ring buffer of sections, edge points across the direction of travel, a strip per wheel. Method only; the code in game/src/game/tyrefx.js is our own, no source copied.

## T2 (10 Dec 2026): handling and the drift
- JoltPhysics (jrouwe, MIT) and JoltPhysics.js: the tyre curves (`WheelSettingsWV.mLateralFriction`), `VehicleAntiRollBar`, the wheel spring and the handbrake input are Jolt's own, tuned in `game/src/feel.js` DRIVE (as `Examples/vehicle_wheeled.html` and `Samples/Tests/Vehicle/VehicleConstraintTest.cpp` set them up).
- SergeyMakeev/ArcadeCarPhysics (MIT, Unity): only its README was read (it lists Handbrakes, Ackermann steering, Stabilizer-bar forces; no method is described there, the Assets source was not read): the drift's stabiliser that pulls the yaw back toward the travel direction (`drive.js`, the DR block) is our own, built on that idea. Marco Monster, "Car Physics for Games": the slip angle and the lateral force curve against it (the shape of `latFront`/`latRear`).
- Crash Engine (Softbody Games): the slide read from public footage only; nothing of theirs in the game.
