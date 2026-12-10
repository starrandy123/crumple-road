// R37 (W1 item 9, DESIGN_V2 4.3): the damage feed. A real 60 km/h hit; 0.4 s after it the feed's DOM lines are the PREDICTED ones, in the order the parts changed state, identical
// events of the hit merged as "xN", each with its dollars, the total above; they are gone after 2.5 s + the fade; none in the attract; upright and turned (5 lines) the feed never overlaps the pads,
// the counters or the outline. The words and the merge rule below are written from the design, not read from the code.
import { openGame, realHit } from './_game.mjs';
const NAME = { smashed: (p) => (/^light_F/.test(p) ? 'HEADLIGHT SMASHED' : 'TAILLIGHT SMASHED'), cracked: () => 'WINDSHIELD CRACKED', burst: (p) => (p === 'glass_front' ? 'WINDSHIELD SHATTERED' : 'WINDOW SHATTERED'), snapped: () => 'MIRROR SNAPPED OFF', hanging: () => 'BUMPER HANGING', popped: (p) => (p === 'trunk' ? 'TRUNK POPPED' : 'HOOD POPPED'), sprung: () => 'DOOR SPRUNG' };
const TORN = (p) => (/^bumper/.test(p) ? 'BUMPER TORN OFF' : p === 'hood' ? 'HOOD TORN OFF' : /^door/.test(p) ? 'DOOR TORN OFF' : p === 'trunk' ? 'TRUNK TORN OFF' : null);
export default {
  id: 'R37', owner: 'W1',
  plant: { file: 'game/src/game/game.js', find: "if (S.mode === 'play' && ev.type === 'state') ui.feed.fromEvent(ev);", replace: ';' },
  async run({ baseUrl, page }) {
    await page.setViewportSize({ width: 390, height: 844 });
    await openGame(page, baseUrl, 'play=1&manual=1&touch=1');
    await realHit(page, 60, 4, 0.4);   // T1: the whole hit lands inside 0.12 s now and the replay starts at G.replayStartAfter (0.45 s): the feed is read before it (the old slow job pushed the replay past 1 s)
    const r = await page.evaluate(() => { const G = window.__GAME, h = G.hero; return {
      dom: [...document.querySelectorAll('#feed .fl')].map((d) => ({ text: d.firstChild.textContent, cost: d.lastChild.textContent })), total: document.querySelector('#feedTotal').textContent, shown: G.ui.shownDollars,
      visible: getComputedStyle(document.querySelector('#feed')).display, log: G.ui.feed.log.map((e) => ({ ...e })), evTypes: G.S.evLog.map((e) => e.type), mode: G.S.mode, phases: Object.fromEntries(Object.entries(h.damage.parts).map(([n, p]) => [n, p.phase])) }; });
    // predicted: every part state the car reached, worded from the design; the log (what the feed was told) must be exactly those, then merged as the design says
    const predicted = []; for (const [p, ph] of Object.entries(r.phases)) { const f = ph === 'torn' ? TORN(p) : NAME[ph]?.(p); if (f) predicted.push(f); }
    const stateLog = r.log.filter((e) => !/CRUSHED|CAVED|BENT|STEAM|SMOK/.test(e.text));
    const allowed = new Set(predicted); if (r.phases.glass_front === 'burst' || r.phases.glass_front === 'cracked') allowed.add('WINDSHIELD CRACKED'); for (const b of ['bumper_F', 'bumper_R']) if (r.phases[b] === 'torn') allowed.add('BUMPER HANGING');   // the state a part passed through on its way
    const sameSet = predicted.every((t) => stateLog.some((e) => e.text === t)) && stateLog.every((e) => allowed.has(e.text));
    const merged = []; for (const e of r.log) { const m = merged.find((l) => l.text === e.text && e.t - l.t <= 0.8); if (m) { m.n++; m.t = e.t; } else merged.push({ text: e.text, n: 1, t: e.t }); }
    const expect = merged.slice(-5).map((l) => l.text + (l.n > 1 ? ' x' + l.n : ''));
    const domOk = r.dom.length > 0 && r.dom.length <= 5 && JSON.stringify(r.dom.map((d) => d.text)) === JSON.stringify(expect) && r.dom.every((d) => /^\$[\d,]+$/.test(d.cost));
    const totalOk = r.visible === 'flex' && r.total === '$' + Math.round(r.shown).toLocaleString('en-US');
    // fades: 2.5 s hold + 0.4 s fade
    await page.evaluate(() => { const G = window.__GAME; G.advanceUntil(() => G.S.replayCount >= 1 && G.S.mode === 'play' && !G.replay.active, 15); G.advance(3.2); }); const gone = await page.evaluate(() => document.querySelectorAll('#feed .fl').length + (getComputedStyle(document.querySelector('#feed')).display === 'none' ? 0 : 1));
    // overlap: 5 lines, upright then turned
    const rects = () => page.evaluate(() => { const G = window.__GAME; for (let i = 0; i < 5; i++) G.ui.feed.push('LINE ' + i + ' LONG NAME', 99999, 100 + i * 5); G.advance(0.05);
      const R = (s) => [...document.querySelectorAll(s)].map((e) => { const b = e.getBoundingClientRect(); return b.width ? [b.left, b.top, b.right, b.bottom] : null; }).filter(Boolean);
      return { feed: R('#feed')[0], others: [...R('.pad'), ...R('#outline'), ...R('#dollars'), ...R('#crashes'), ...R('#pop')], w: innerWidth, h: innerHeight, padsShown: R('.pad').length }; });
    const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
    const up = await rects(); await page.setViewportSize({ width: 844, height: 390 }); await page.waitForTimeout(600); await page.evaluate(() => window.__GAME.advance(3.2)); const turned = await rects();
    const clear = (x) => x.feed && x.padsShown >= 4 && !x.others.some((o) => hit(x.feed, o)) && x.feed[0] >= 0 && x.feed[2] <= x.w && x.feed[1] >= 0;
    // the attract: no lines
    const page2 = await page.context().newPage(); await page2.setViewportSize({ width: 540, height: 960 }); await openGame(page2, baseUrl, 'shot=1&manual=1&touch=0&w=540&h=960');
    const att = await page2.evaluate(() => { const G = window.__GAME; let mx = 0; for (let i = 0; i < 300; i++) { G.frame(1 / 60, false); mx = Math.max(mx, document.querySelectorAll('#feed .fl').length, G.ui.feed.lines.length); } return { maxLines: mx, hits: G.hero.hits.length, display: getComputedStyle(document.querySelector('#feed')).display }; }); await page2.close();
    const ok = sameSet && predicted.length >= 2 && domOk && totalOk && gone === 0 && clear(up) && clear(turned) && att.hits > 0 && att.maxLines === 0 && att.display === 'none';
    return { pass: ok, measured: { evTypes: r.evTypes, mode: r.mode, predicted, log: r.log.map((e) => e.text), expect, dom: r.dom, total: r.total, goneAfter3_2s: gone, upright: up, turned, attract: att, sameSet, domOk, totalOk } };
  },
};
