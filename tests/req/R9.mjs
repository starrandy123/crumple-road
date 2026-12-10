// R9: a hard crash replays in slow motion with no HUD, then play goes on with the damage kept (REQUIREMENTS.md; DESIGN 5.5).
// Real physics: the hero is braked to ~60 km/h and meets a barrier; a ~25 km/h hit is run too and must trigger nothing.
import { openGame, realHit } from './_game.mjs';
export default {
  id: 'R9', owner: 'P4',
  plant: { file: 'game/src/game/game.js', find: 'ui.setHudVisible(false); ui.setPadsVisible(false);\n    fx.clear();', replace: 'ui.setPadsVisible(false);   /* PLANT: the HUD stays on in the replay */\n    fx.clear();' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    const soft = await realHit(page, 32, 3);
    const softReplays = await page.evaluate(() => window.__GAME.S.replayCount);
    await page.evaluate(() => { const G = window.__GAME; G.phys.removeBody(window.__wallId); G.advance(6); G.freshCar(); G.advance(0.5); });
    const hard = await realHit(page, 68, 4, 0);
    const r = await page.evaluate(() => {
      const G = window.__GAME, S = G.S; let guard = 0;
      // the replay starts 0.45 s of game time after the impact; the world pauses; run its frames
      G.advanceUntil(() => S.mode === 'replay', 4);
      const started = S.mode === 'replay' || S.replayCount > 0;
      G.advanceUntil(() => S.mode !== 'replay', 8);
      const hardDv = +S.replayDV.toFixed(1); G.phys.removeBody(window.__wallId);
      const log = S.lastReplayLog, A = S.snapshots.atPause, B = S.snapshots.atResume;
      let maxPose = 0; if (A && B && A.poses.length === B.poses.length) for (let i = 0; i < A.poses.length; i++) for (let k = 0; k < 7; k++) maxPose = Math.max(maxPose, Math.abs(A.poses[i][k] - B.poses[i][k])); else maxPose = 99;
      const out = { hardDv, started, replays: S.replayCount, delay: S.replayDelay, wall: log && log.wallSeconds, before: log && log.segments.before, after: log && log.segments.after, hudVisibleFrames: log && log.hudVisibleFrames, frames: log && log.frames,
        hashSame: !!A && !!B && A.hash === B.hash && A.panels === B.panels, maxPose, dollarsKept: !!A && A.dollars === B.dollars && B.dollars > 0, mode: S.mode, hudAfter: getComputedStyle(G.ui.el.hud).display, torn: log && log.torn, panelsAnimated: log && log.panels };
      // never two within 5 s: another hard hit right after the end must not replay
      const pr = S.replayCount; const hero = G.hero; const { p, q } = hero.handle.pose();
      hero._hit({ bodyA: hero.handle, bodyB: { kind: 'saloon' }, point: [p[0], p[1] + 0.2, p[2] - 2.2], points: [[p[0], p[1] + 0.2, p[2] - 2.2]], normal: [0, 0, -1], dVkmh: 55, dVkmhB: 0, impulse: 20000 });
      G.advance(1.5); out.secondWithin5s = S.replayCount - pr;
      G.advance(6); G.freshCar(); G.advance(0.3); const pr2 = S.replayCount;
      const h2 = G.hero.handle.pose(); G.hero._hit({ bodyA: G.hero.handle, bodyB: { kind: 'saloon' }, point: [h2.p[0], h2.p[1] + 0.2, h2.p[2] - 2.2], points: [[h2.p[0], h2.p[1] + 0.2, h2.p[2] - 2.2]], normal: [0, 0, -1], dVkmh: 55, dVkmhB: 0, impulse: 20000 });
      G.advanceUntil(() => S.replayCount > pr2, 3); out.afterGapReplays = S.replayCount - pr2;
      return out;
    });
    const near = (a, b, tol) => Math.abs(a - b) <= tol;
    const ok = softReplays === 0 && r.hardDv >= 40 && r.hardDv < 90 && r.started && r.replays === 1 && (r.delay >= 0.45 - 0.04 && r.delay <= 2.0)   /* B1 round 1: the hit's geometry is written over about a second on a slow phone budget; the replay starts when it has settled (never before 0.45 s, never after 2 s) */ && near(r.wall, 3.0, 0.1) && near(r.before, 1.2, 0.1) && near(r.after, 1.8, 0.1)
      && r.frames > 100 && r.hudVisibleFrames === 0 && r.hashSame && r.maxPose <= 1e-4 && r.dollarsKept && r.mode === 'play' && r.hudAfter !== 'none' && r.secondWithin5s === 0 && r.afterGapReplays === 1;
    return { pass: ok, measured: { softHit: soft, softReplays, hardHit: hard, ...r } };
  },
};
