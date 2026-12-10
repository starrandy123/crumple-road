// R38 (W1 item 10, DESIGN_V2 4.4): the ported skid marks and tyre dust, and the wreck camera.
//  - skids are ONE instanced draw of 256 quads whose slots are recycled (600 marks written: the ring wrapped, the mesh still has 256);
//  - puffs and marks only appear while the slip passes the threshold (below it, over a second of frames: none; at speed, sideways: both; below the minimum speed: none);
//  - the wreck camera: not before the car has stood under 5 km/h for 1 s after a hit over dV 30; then 0.8 s to 4.5 m out and 1.2 m up; the orbit turns 8 degrees a second;
//    a wall on the ray shortens it; gas brings the chase camera back.
import { openGame, realHit } from './_game.mjs';
export default {
  id: 'R38', owner: 'W1',
  plant: { file: 'game/src/game/wreckcam.js', find: 'stillS: 1,', replace: 'stillS: 0,' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl, 'play=1&manual=1&touch=0');
    const u = await page.evaluate(async () => {
      const { createTyreFx, TYRE } = await import('/src/game/tyrefx.js'); const G = window.__GAME;
      const sc = new G.scene.constructor(), T = createTyreFx({ scene: sc }); const out = {};
      const inst = sc.children.filter((o) => o.name === 'skids'); out.skidMeshes = inst.length; out.skidCount = TYRE.sectionCount; out.skidCap = inst[0].geometry.getAttribute('position').count / 2; out.skidDraws = 1;
      out.inGameSkidMeshes = G.scene.children.filter((o) => o.name === 'skids').length;
      const st = T.strips[0]; for (let i = 0; i < 3000; i++) T.lay(st, i * 0.25, 0); out.written = T.marksWritten; out.index = T.index; out.capAfter = inst[0].geometry.getAttribute('position').count / 2; out.bornSlot0 = inst[0].geometry.getAttribute('aBorn').getX(0);
      T.clear();
      const wheels = [0, 1, 2, 3].map((i) => ({ x: i, y: 0, z: 0, onGround: true })); let x = 0;
      const run = (body, sec) => { const m0 = T.marksWritten, p0 = T.puffsWritten; for (let i = 0; i < sec * 60; i++) { x += body.vLong / 60; for (const w of wheels) w.z = -x; T.step(1 / 60, wheels, body); } return { marks: T.marksWritten - m0, puffs: T.puffsWritten - p0 }; };
      out.straight = run({ speedMs: 25, vLong: 25, vLat: 0.5, brake: false, yaw: 0 }, 1.2);
      out.slow = run({ speedMs: 3, vLong: 1, vLat: 3, brake: false, yaw: 0 }, 1.2);
      out.sliding = run({ speedMs: 22, vLong: 20, vLat: 8, brake: false, yaw: 0 }, 1.2);
      out.puffLife = TYRE.dustLifeS; out.alive = T.alive;
      return out;
    });
    // the wreck camera on the real game: a hit at 70 into a wall, the car stops against it
    const info = () => page.evaluate(() => { const G = window.__GAME; G.advance(0.02, { render: true }); const hp = G.hero.object3d.position, c = G.camera.position; return { active: G.wreck.active, blend: G.wreck.blend, az: G.wreck.az, speed: G.state.speedKmh, horiz: Math.hypot(c.x - hp.x, c.z - hp.z), dy: c.y - hp.y, wallDist: G.S.wreckDist, started: G.wreck.started, t: G.hero.time }; });
    const w = {}; w.hit = await realHit(page, 70, 4, 0.1);
    await page.evaluate(() => { window.__GAME.ui.input.scripted = { steer: 0, gas: false, brake: false }; });   // S2 (10 Dec): DESIGN_V2 4.4 starts the wreck camera when the car is under 5 km/h for 1 s; realHit holds the brake, which at rest REVERSES the car away at 18 km/h (normal car controls), so the keys are let go after the hit, as a player does
    // the trigger's clock: from the first frame under 5 km/h to the frame the wreck camera starts (design: 1 s)
    w.clock = await page.evaluate(() => { const G = window.__GAME; let still = 0, prev = G.hero.time, early = false, onAt = null; for (let i = 0; i < 60 * 14 && onAt === null; i++) { G.frame(1 / 60, false); const dt = G.hero.time - prev; prev = G.hero.time; if (Math.abs(G.state.speedKmh) < 5) still += dt; else still = 0; if (G.wreck.active) { onAt = still; if (still < 0.85) early = true;   /* the test's own clock reads about 0.1 s behind the game's (frame order); the plant fires at 0 */ } } return { stillForWhenOn: onAt, early }; });
    await page.evaluate(() => { const G = window.__GAME; G.advanceUntil(() => G.S.replayCount >= 1 && G.S.mode === 'play' && !G.replay.active, 15); });   // the hit's replay plays out first, as in the game
    w.at1_4 = await info();
    // a wall on the ray shortens it; removed, it is the design's 4.5 m
    await page.evaluate(() => { const G = window.__GAME, hp = G.hero.object3d.position, az = G.wreck.az; G.colliders.set('t', { id: 't', center: [hp.x + Math.sin(az) * 3.2, 1, hp.z + Math.cos(az) * 3.2], half: [1.6, 3, 1.6], quat: [0, 0, 0, 1], kind: 'barrier' }); G.advance(0.5); }); w.walled = await info();
    await page.evaluate(() => { const G = window.__GAME; G.colliders.clear(); G.phys.removeBody(window.__wallId); G.advance(1.2); }); w.open = await info();
    await page.evaluate(() => window.__GAME.advance(2.0)); w.open2 = await info();
    // gas brings the chase camera back
    await page.evaluate(() => { window.__GAME.ui.input.scripted = { steer: 0, gas: true, brake: false }; window.__GAME.advance(1.2); }); w.back = await info();
    const dAz = (w.open2.az - w.open.az) * 180 / Math.PI / (w.open2.t - w.open.t);   // degrees a second over the 2 s between the two readings
    const ok = u.skidMeshes === 1 && u.skidCount === 2048 && u.skidCap === 2048 && u.capAfter === 2048 && u.inGameSkidMeshes === 1 && u.written === 3000 && u.index === 3000 % 512
      && u.straight.marks === 0 && u.straight.puffs === 0 && u.slow.marks === 0 && u.slow.puffs === 0 && u.sliding.marks > 8 && u.sliding.puffs > 8
      && w.clock.stillForWhenOn !== null && !w.clock.early && w.clock.stillForWhenOn <= 1.12 && w.at1_4.active && w.at1_4.blend > 0 && w.walled.wallDist < 4.4 && Math.abs(w.open.horiz - 4.5) < 0.12 && Math.abs(w.open.dy - 1.2) < 0.25 && Math.abs(dAz - 8) < 0.8 && !w.back.active && w.back.horiz > 5;
    return { pass: ok, measured: { u, w, orbitDegPerS: +dAz.toFixed(2) } };
  },
};
