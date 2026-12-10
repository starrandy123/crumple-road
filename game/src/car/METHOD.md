# Method: what came from open-road, what is new, why

open-road (github.com/daranjacquet/open-road, MIT) was read BEFORE any crumple code was written: `src/damage/Deformer.ts`, `PartsManager.ts`, `CrushSystem.ts` (skimmed), `docs/TUNING.md`, `src/render/car/glb.ts`, `paint.ts`.

## Came from open-road (ported or followed, with its licence in CREDITS.md)
- The cars: the three CC BY 4.0 models already split into crash parts with hinge pivots (`part_name`, `chassis_pivot`). `models.js` follows `glb.ts`: meshopt GLB, bake each mesh to chassis space, re-centre each part on its pivot, door glass hung under its door.
- `paint.js`: `tunePaint` (paint is double sided and its back face is near black, so a panel seen from behind or an opened hole reads dark, never see-through) and `makeCrackable` (the spider-web glass crack shader, driven by one uniform).
- Parts tear by dent depth into free bodies with a box collider from their bounds and a seeded kick; a deformation is plastic (the dent never springs back). Hinge animation by "ajar" amount between a loosen depth and a tear depth (`PartsManager.ts`).
- The bumper's first 0.08 m is absorbed (open-road `elastic` front 0.08): the part's dent depth is the vertex depth minus 0.08 for the table's loosen and tear tests.

## Why open-road's deformer was NOT ported whole
Its `Deformer` is a 10 cm volumetric lattice relaxed by a screened Laplace solve, imprinted by the Rapier obstacle shape. It is tied to Rapier (`containsPoint`, `castRay` on the other collider), has no notion of delta-V, a per-hit radius or a fold, and cannot give the numbers DESIGN.md and R1 to R5 measure (crush linear in delta-V, local versus axial fold, a stop at the passenger cell, the same crash replaying the same). Its sheet-folds-to-keep-its-length idea IS the model for the axial fold here.

## New here
- Jolt instead of Rapier. The contact listener (OnContactAdded) feeds `sEstimateCollisionResponse` (restitution 0) for each body's delta-V; hits are merged per body pair per step and delivered after the step (`physics.js`). The car is a MutableCompoundShape: a cabin core plus four crush-zone slabs.
- The crush: C = (dV - 8)/79 m capped (0.80 front, 0.70 rear, 0.22 sides, 0.25 roof), radius R = 0.30 + 0.5 C, cosine falloff from the contact patch (a wall patch stays flat, a pole's is a point), a seeded one-sided crumple noise (the full depth C is kept; texture is 0 to 12 % below it). It grows over 6 fixed steps (0.1 s) while the zone slab recedes by C and the body advances by C (`ModifyShape` + `SetPosition`), so the nose stays on what it hit.
- The axial fold (hood, trunk) in the sheet's own plane: a zig-zag polyline of the sheet's length (one crease at 40 %, an accordion past 0.40 m C), solved by bisection so the length is kept; local to 2R of the hit.
- The cabin clamp: a vertex that would end inside the passenger-cell box (door skin minus 0.22, roof minus 0.25, front plane at nose + 0.80, rear 0.70) stops on the face it reached.
- Re-tessellation at load (TessellateModifier to 0.06 m; the body shell to 0.10 m to keep the hero under 60K triangles, measured 59.8K with wheels) with `toCreasedNormals` at 30 degrees; for a dented panel the same crease rule is recomputed in place (`CreasedNormals` in `crumple.js`), that panel's normals only. Dark cavity boxes sit behind the hood, trunk, bumpers and doors; the dentable body moves them.
- Loosen (hood and trunk flap on their hinge, doors swing, a bumper hangs from one end) then tear (a free Jolt body in its own collision layer: road and other debris, never a car).
- Everything seeded: `mulberry32`, a fixed 1/60 s step.

## P2b (simplify and clean) : sources and what is new
- One crease: the sheet keeps its length (open-road Deformer.ts idea, MIT); the polyline is nose, one crease, hinge. The rise is capped at 0.35 m; the length the crease cannot take goes DOWN as a tilted front facet (the crease moves back, at most to 55 %, when that tilt would pass 4 cm). The hood's nose moves 0.05 m less than the bumper (it sits behind the bumper face). The measured stretch limit 1.4 is the binding one (the crown's edges are not rotated with the facet; rotating them made it far worse, tried and dropped).
- Delta-V in play: the body's measured velocity change along the contact normal over CRUSH.growSeconds after the first contact (the idea of reading the crash's severity from the velocity change, as accident reconstruction does: NHTSA CRASH3 / Campbell, see DESIGN 5.3), never below Jolt's estimate.
- Clean sedan: wing triangles dropped from the trunk mesh; the scoop is relaxed back onto the hood (a membrane over its footprint) with its pocket and vent insert dropped and its opening fanned shut; the baked AO map is dropped from hood and trunk (it drew the scoop's outline).
- The green: the world's hemisphere ground colour and the environment map's ground disc were grass green; both are asphalt grey now (world/palette.js, world/sky.js).
- The goblin: three.js SimplifyModifier (r187, MIT; it wraps meshoptimizer's simplifier), `node tools/simplify_goblin.mjs`, 44.7K to 12.8K traffic triangles. The original GLB is kept.
- The truck's rear is geometry only, written new (no source; a delivery box truck's roll-up door, tail lamps and underride guard from ordinary photographs, no asset).
