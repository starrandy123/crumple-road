// R10: totaled shows the real dollars and crashes, and one tap gives a fresh car (REQUIREMENTS.md; DESIGN 7). Five rounds in a row, a real click each time.
import { openGame } from './_game.mjs';
export default {
  id: 'R10', owner: 'P4',
  plant: { file: 'game/src/game/game.js', find: 'ui.showTotaled(hero.damage.dollars, hero.damage.crashes);', replace: 'ui.showTotaled(84300, 7);   /* PLANT: hard-coded numbers */' },
  async run({ baseUrl, page }) {
    await openGame(page, baseUrl);
    await page.evaluate(() => { window.addEventListener('pointerdown', () => { window.__t0 = performance.now(); }, true); });
    const rounds = [];
    for (let i = 0; i < 5; i++) {
      const a = await page.evaluate(() => {
        const G = window.__GAME, S = G.S, hero = G.hero;
        const hit = (dV) => { const { p } = hero.handle.pose(); hero._hit({ bodyA: hero.handle, bodyB: { kind: 'saloon' }, point: [p[0], p[1] + 0.2, p[2] - 2.2], points: [[p[0], p[1] + 0.2, p[2] - 2.2]], normal: [0, 0, -1], dVkmh: dV, dVkmhB: 0, impulse: dV * 400 }); };
        G.advance(0.4); hit(38); G.advance(1.2); hit(33); G.advance(0.9);
        hero.damage.engineHealth = 0; hero.damage.totaled = true;     // the engine is gone: the wreck stops by itself
        const reached = G.advanceUntil(() => S.mode === 'totaled', 14);
        const D = hero.damage, fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
        const want = `${fmt(D.dollars)} OF DAMAGE · ${D.crashes} ${D.crashes === 1 ? 'CRASH' : 'CRASHES'}`;
        const sub = document.getElementById('t-sub'), box = document.getElementById('totaled');
        const hits12 = hero.hits.filter((h) => h.crash.dV >= 12).length;
        return { reached, hits12, hitsAll: hero.hits.length, dollars: D.dollars, crashes: D.crashes, shown: sub.textContent, want, visible: getComputedStyle(box).opacity === '1', title: document.getElementById('t-title').textContent };
      });
      await page.mouse.click(640, 360);
      const b = await page.evaluate(async () => {
        const G = window.__GAME, S = G.S, hero = G.hero, since = performance.now() - window.__t0;
        const fresh = G.family.makeHero({ seed: 1 }); let same = true;
        for (const p of hero.panels) { const x = hero.getPanelPositions(p.name), y = fresh.getPanelPositions(p.name); if (x.length !== y.length) same = false; else for (let k = 0; k < x.length; k++) if (x[k] !== y[k]) { same = false; break; } }
        const parts = Object.values(hero.damage.parts).every((p) => p.state === 'attached' && p.depth === 0);
        return { mode: S.mode, sinceClickMs: Math.round(since), freshMs: Math.round(S.freshMs), dollars: hero.damage.dollars, crashesAfter: hero.damage.crashes, health: hero.damage.engineHealth, totaled: hero.drive.totaled(), speed: Math.round(G.state.speedKmh), panelsEqualFresh: same, partsAttached: parts, dollarsText: G.ui.el.dollars.textContent, scrimGone: getComputedStyle(document.getElementById('totaled')).opacity === '0' };
      });
      rounds.push({ ...a, ...b });
    }
    const ok = rounds.every((r) => r.reached && r.shown === r.want && r.crashes >= 1 && r.crashes === r.hits12 && r.visible && r.title === 'TOTALED' && r.mode === 'play' && r.sinceClickMs < 1000 && r.freshMs < 1000 && r.dollars === 0 && r.crashesAfter === 0
      && r.health === 100 && !r.totaled && r.speed >= 95 && r.speed <= 105 && r.panelsEqualFresh && r.partsAttached && r.dollarsText === '$0' && r.scrimGone);
    return { pass: ok, measured: { rounds: rounds.map((r) => ({ hits12: r.hits12, hitsAll: r.hitsAll, shown: r.shown, want: r.want, dollars: r.dollars, sinceClickMs: r.sinceClickMs, speed: r.speed, panelsEqualFresh: r.panelsEqualFresh, mode: r.mode })) } };
  },
};
