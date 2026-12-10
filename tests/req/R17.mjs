// R17 (the replay shows nothing in its after state before its step, round 1 point 3): a 100 km/h hit tears the front bumper; in the replay the bumper
// rides on the car (its offset in the car's frame is constant) until its tear step and flies after it. Glass is whole until its own event step.
import { openGame, realHit } from './_game.mjs';
export default {
  id: 'R17', owner: 'P4',
  plant: { file: 'game/src/game/replay.js', find: 'if (sf < b.firstStep) {', replace: 'if (false) {' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    await page.evaluate(() => window.__GAME.advance(0.5));
    await realHit(page, 100, 25, 0);
    const r = await page.evaluate(() => {
      const G = window.__GAME, S = G.S, hero = G.hero, out = { frames: [] };
      G.advanceUntil(() => S.mode === 'replay', 4);
      const rec = hero.hits[hero.hits.length - 1], tear = S.tearLog.find((e) => e.name === 'bumper_F'), part = hero.parts.get('bumper_F');
      out.tearFound = !!tear; if (!tear) return out;
      const impactStep = G.replay.s.info.impactStep, tearStep = impactStep + Math.round((tear.t - rec.t) / (1 / 60));
      out.tearStepRel = tearStep - impactStep;
      const glass = (G.replay.s.glass || []).filter((g) => g.kind === 'vis').map((g) => ({ name: g.part.name, rel: g.step - impactStep, visibleFrames: [] }));
      let guard = 0;
      while (S.mode === 'replay' && guard++ < 400) {
        const sf = impactStep + G.replay.tau / (1 / 60);
        const loc = hero.object3d.worldToLocal(part.node.getWorldPosition(new part.node.position.constructor()));
        out.frames.push({ rel: +(sf - impactStep).toFixed(2), off: [loc.x, loc.y, loc.z] });
        for (const g of glass) g.visibleFrames.push([+(sf - impactStep).toFixed(2), hero.parts.get(g.name).node.visible]);
        G.frame(1 / 60, false);
      }
      out.glass = glass; return out;
    });
    const f = r.frames || [], T = r.tearStepRel;
    const before = f.filter((x) => x.rel < T - 2), after = f.filter((x) => x.rel > T + 12);
    const d = (a, b) => Math.hypot(a.off[0] - b.off[0], a.off[1] - b.off[1], a.off[2] - b.off[2]);
    const ridesBefore = before.length >= 10 && before.every((x) => d(x, before[0]) < 1e-3);
    const fliesAfter = after.length >= 10 && d(after[after.length - 1], before[0] || f[0]) > 0.1;
    const glassOk = (r.glass || []).every((g) => g.visibleFrames.every(([rel, vis]) => (rel < g.rel - 1 ? vis === true : rel > g.rel + 1 ? vis === false : true)));
    return { pass: !!r.tearFound && ridesBefore && fliesAfter && glassOk, measured: { tearFound: r.tearFound, tearStepRel: T, ridesBefore, flies: after.length, flyDist: after.length ? +d(after[after.length - 1], before[0] || f[0]).toFixed(2) : null, glass: (r.glass || []).map((g) => ({ name: g.name, rel: g.rel })), glassOk, nBefore: before.length } };
  },
};
