# CRUMPLE ROAD

A browser game you play on a phone or a laptop: you drive a white sedan down a highway through traffic, and every hit folds the car exactly where it landed, while the wreck limps on until it is totaled.
A remake study inspired by Crash Engine on Roblox (Softbody Games); not affiliated with or endorsed by its makers. Mechanics were studied from public footage only; no names, art or sounds are theirs.

## Setup
Node 20 or newer.
```
npm ci          # install the pinned dependencies
npm run dev     # the game at the address Vite prints (game/index.html)
npm run build   # a static bundle in dist/
npm run smoke   # a quick boot check (needs Playwright's Chromium: npx playwright install chromium)
node tools/prove.mjs        # every requirement test (tests/req/R*.mjs), each also run against a planted defect that must make it fail
node tools/prove.mjs R1 R5  # only those
```
The requirements and what each test measures are in REQUIREMENTS.md. The tests drive the running game in a headless browser, so they are slow and heavy; run them one at a time.

## Built on open tools
- [JoltPhysics](https://github.com/jrouwe/JoltPhysics) through [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) (MIT): rigid bodies, the wheeled vehicle, the contact listener, the soft-body frame under the car.
- [three.js](https://github.com/mrdoob/three.js) (MIT): rendering, the GLTF loader, tessellation, the sky.
- [pmndrs/racing-game](https://github.com/pmndrs/racing-game) (MIT): the skid marks and tyre dust (`game/src/game/tyrefx.js`) and the chase camera's smoothing, ported.
- [Open Road](https://github.com/daranjacquet/open-road) (MIT): the split, pivoted car models and the loader and crack-glass ideas the car code follows.
- [UnitySkidmarks by Nition](https://github.com/Nition/UnitySkidmarks) (BSD 2-Clause): the skid ribbon method (a ring buffer of sections), method only.
- Car models from Sketchfab, all CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), used as modified copies (split into crash parts, repainted, simplified; see CREDITS.md):
  - Thunderbolt '96 - Low Poly Model by Daniel Zhabotinsky: https://sketchfab.com/3d-models/thunderbolt-96-low-poly-model-25a4ff2002834ec1b4441c57ecd7ca9f
  - Bokaroo '67 - Low poly model by Daniel Zhabotinsky: https://sketchfab.com/3d-models/bokaroo-67-low-poly-model-22015d1863d6455aa31cfd738b972c50
  - Fictional supercar - V12 Goblin by ollitei: https://sketchfab.com/3d-models/fictional-supercar-v12-goblin-0a20e49ad5774d778567cb5c3f345786
  - Generic Sedan Car by MMC Works: https://sketchfab.com/3d-models/generic-sedan-car-58c33766470d46e7b2aed542650494e5
- [Blender](https://www.blender.org/) (headless) and [meshoptimizer](https://github.com/zeux/meshoptimizer) (MIT): the hero car was decimated, split into crash parts and packed with them.
- The crush law is Campbell's crash model, the basis of NHTSA CRASH3 (C = (dV - b0) / b1); the constants are our own tuning.
- Also: postprocessing, three.quarks, fastnoise-lite, zzfx, Vite, Playwright (licences in `vendor/licenses/`).

## Shortcomings, said plainly
- The crash looks below the original's.
- The dents are pre-made shapes, not a full live deformation.
- Torn pieces can sink into a wall at a hit.
- Drift is not shipped.
- On phones there is a frame hitch after a hit.

## Credits and licences
Our code and tests: MIT (`LICENSE`). Everything third-party keeps its own licence: see `CREDITS.md` (the four CC BY 4.0 car models are credited there with author, source link and licence) and `vendor/licenses/`.
