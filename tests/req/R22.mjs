// R22 (round 2 point 3): the replay is not silent. At its impact step it plays the crunch for the hit's delta-V (and the glass if the glass broke),
// pitched down by the slow motion (playbackRate 0.5 in the 0.25x part), once per replay. Read from the audio graph's log.
import { openGame, realHit } from './_game.mjs';
export default {
  id: 'R22', owner: 'P4',
  plant: { file: 'game/src/game/replay.js', find: 'if (audio) { audio.crunch(s.info.dV, G.replayAfterScale * 2);', replace: 'if (false) { audio.crunch(s.info.dV, G.replayAfterScale * 2);' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    await page.mouse.click(640, 360);                       // the first tap unlocks the sound
    await page.evaluate(() => { const G = window.__GAME; G.freshCar(); G.advance(0.5); });
    await realHit(page, 100, 25, 0);
    const r = await page.evaluate(() => {
      const G = window.__GAME, a = G.audio, S = G.S; const n0 = a.log.length;
      G.advanceUntil(() => S.mode === 'replay', 4); const atStart = a.log.slice(n0).length;
      const live = a.log.slice(n0 - 3).filter((e) => e.kind === 'crunch' && e.rate === 1).length;
      G.advanceUntil(() => S.mode !== 'replay', 8);
      const during = a.log.slice(n0).filter((e) => (e.kind === 'crunch' || e.kind === 'glass'));
      return { replays: S.replayCount, crunchRates: during.filter((e) => e.kind === 'crunch').map((e) => ({ rate: e.rate, dV: +e.dV.toFixed(1), len: +e.len.toFixed(3) })), glassRates: during.filter((e) => e.kind === 'glass').map((e) => e.rate), replayDV: +S.replayDV.toFixed(1) };
    });
    const pitched = r.crunchRates.filter((c) => c.rate === 0.5);
    return { pass: r.replays === 1 && pitched.length === 1 && pitched[0].len >= 0.4 && r.glassRates.filter((g) => g === 0.5).length <= 1 && r.glassRates.every((g) => g === 0.5 || g === 1), measured: r };
  },
};
