// R16 (sound, DESIGN 9): read the audio graph. Nothing plays before the first tap; after it a crunch's buffer grows with delta-V (0.15 to 0.6 s),
// the engine loop's playbackRate follows speed and drops with health, the scrape loop sounds only while a wheel is gone and the car moves.
import { openGame } from './_game.mjs';
export default {
  id: 'R16', owner: 'P4',
  plant: { file: 'game/src/game/audio.js', find: 'dur = 0.15 + 0.45 * k,', replace: 'dur = 0.3,   /* PLANT: every crunch the same length */' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    const hit = (dV) => page.evaluate((dV) => { const G = window.__GAME, h = G.hero, { p } = h.handle.pose(); h._hit({ bodyA: h.handle, bodyB: { kind: 'saloon' }, point: [p[0], p[1] + 0.2, p[2] - 2.2], points: [[p[0], p[1] + 0.2, p[2] - 2.2]], normal: [0, 0, -1], dVkmh: dV, dVkmhB: 0, impulse: dV * 400 }); G.advanceUntil(() => G.S.mode === 'play' && !G.S.replayRequest, 8); G.advance(1.2); }, dV);
    const before = await page.evaluate(() => { const G = window.__GAME; G.advance(0.5); return { logLen: G.audio.log.length, ctx: !!G.audio.ctx, unlocked: G.audio.unlocked }; });
    await hit(60);
    const beforeAfterHit = await page.evaluate(() => ({ logLen: window.__GAME.audio.log.length, ctx: !!window.__GAME.audio.ctx }));
    await page.mouse.click(640, 360);
    await page.evaluate(() => { const G = window.__GAME; G.freshCar(); G.advance(1); });
    const lens = [];
    for (const dV of [14, 25, 40, 90]) { await hit(dV); await page.evaluate(() => { const G = window.__GAME; G.advance(3); G.freshCar(); G.advance(0.6); }); }
    const r = await page.evaluate(() => {
      const G = window.__GAME, a = G.audio, h = G.hero;
      const cr = a.log.filter((e) => e.kind === 'crunch'); const crunch = cr.map((e) => [+e.dV.toFixed(1), +e.len.toFixed(3)]).sort((x, y) => x[0] - y[0]);
      // the engine: speed by speed, then health
      const rateAt = (kmh, health, scrape) => { h.damage.engineHealth = health; G.ui.input.scripted = { steer: 0, gas: false, brake: kmh < 90 }; G.advanceUntil(() => G.state.speedKmh <= kmh, 12); G.ui.input.scripted = null; G.frame(1 / 60, false); return { speed: G.state.speedKmh, rate: a.engine.source.playbackRate.value, gain: a.engine.gain.gain.value, scrapeGain: a.scrape.gain.gain.value }; };
      G.freshCar(); G.advance(0.5);
      const fast = rateAt(100, 100), slow = rateAt(45, 100);
      G.freshCar(); G.advance(0.5); const hurt = rateAt(100, 30);
      G.freshCar(); G.advance(0.5); h.wheels[0].off = true; G.ui.input.scripted = { steer: 0, gas: false, brake: false }; G.advance(0.3); const scraping = a.scrape.gain.gain.value; h.wheels[0].off = false; G.advance(0.2); const quiet = a.scrape.gain.gain.value;
      return { crunch, fast, slow, hurt, scraping, quiet, kinds: [...new Set(a.log.map((e) => e.kind))], unlocked: a.unlocked, engineLoop: a.engine.source.loop };
    });
    const L = r.crunch.map((c) => c[1]), inc = L.length >= 4 && r.crunch.every((c, i) => i === 0 || (c[1] >= r.crunch[i - 1][1] - 0.005)) && Math.min(...L) >= 0.14 && Math.max(...L) <= 0.65 && Math.max(...L) - Math.min(...L) > 0.25;
    const ok = before.logLen === 0 && !before.ctx && beforeAfterHit.logLen === 0 && !beforeAfterHit.ctx && r.unlocked && inc && r.engineLoop
      && r.fast.rate > r.slow.rate * 1.3 && r.hurt.rate < r.fast.rate * 0.95 && r.scraping > 0.05 && r.quiet === 0 && r.kinds.includes('engine') && r.kinds.includes('scrape');
    return { pass: ok, measured: { before, beforeAfterHit, ...r } };
  },
};
