// Shared by R9, R10 (P4): open the game with its own clock held (manual), no rendering (the sim and the DOM are what is measured).
export async function openGame(page, baseUrl, q = 'play=1&manual=1&touch=0') {
  await page.goto(baseUrl + '/index.html?' + q);
  await page.waitForFunction(() => window.__READY, null, { timeout: 150000 });
}
// the real thing: the hero brakes to ~kmh (and keeps braking into it), a concrete barrier stands `dist` m ahead, and the real physics does the rest. Returns the crash's measured delta-V.
export const realHit = (page, kmh, dist = 4, wait = 0.7) => page.evaluate(([kmh, dist, wait]) => {
  const G = window.__GAME; G.ui.input.scripted = { steer: 0, gas: false, brake: kmh < 100 };
  if (kmh < 100) G.advanceUntil(() => G.state.speedKmh <= kmh, 12);
  const p = G.hero.handle.pose().p; const wallId = G.phys.addStaticBox({ center: [p[0], 1.2, p[2] - dist - 2.3 - 0.5], half: [4, 1.2, 0.5], kind: 'barrier' });
  const before = G.hero.hits.length; G.advanceUntil(() => G.hero.hits.length > before, 3);
  if (wait > 0) G.advance(wait);
  const rec = G.hero.hits[G.hero.hits.length - 1]; window.__wallId = wallId;
  return { speedAtBarrier: kmh, dV: rec ? +rec.crash.dV.toFixed(1) : 0 };
}, [kmh, dist, wait]);
