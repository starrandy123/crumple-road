// THE DAMAGE FEED (DESIGN_V2 4.3): one line per part state change from car.events ({ type:'state', part, from, to, cost, t }), worded as the design lists them.
// Pure logic (no DOM): hud.js draws it, game.js feeds it, R37 tests it. Up to 5 lines, newest at the bottom, a line holds 2.5 s then fades,
// identical lines inside one hit merge as "x2" (their dollars add up), every line carries what it billed.
export const FEED = { maxLines: 5, holdS: 2.5, fadeS: 0.4, mergeS: 0.8 };
const WORDS = {
  smashed: (p) => (/^light_F/.test(p) ? 'HEADLIGHT SMASHED' : 'TAILLIGHT SMASHED'),
  cracked: () => 'WINDSHIELD CRACKED',
  burst: (p) => (p === 'glass_front' ? 'WINDSHIELD SHATTERED' : 'WINDOW SHATTERED'),
  snapped: () => 'MIRROR SNAPPED OFF',
  hanging: () => 'BUMPER HANGING',
  popped: (p) => (p === 'trunk' ? 'TRUNK POPPED' : 'HOOD POPPED'),
  sprung: () => 'DOOR SPRUNG',
  torn: (p) => (/^bumper/.test(p) ? 'BUMPER TORN OFF' : p === 'hood' ? 'HOOD TORN OFF' : p === 'trunk' ? 'TRUNK TORN OFF' : /^door/.test(p) ? 'DOOR TORN OFF' : /^mirror/.test(p) ? 'MIRROR SNAPPED OFF' : /^light_F/.test(p) ? 'HEADLIGHT SMASHED' : /^light_/.test(p) ? 'TAILLIGHT SMASHED' : null),
};
/** the feed's text for one car event, or null when the event is not a line */
export function lineFor(ev) {
  if (!ev || ev.type !== 'state') return null;
  const w = WORDS[ev.to]; return w ? w(ev.part) : null;
}
export const ZONE_LINE = { front: 'FRONT CRUSHED', left: 'SIDE CAVED', right: 'SIDE CAVED', top: 'ROOF CAVED' };
export function createFeed() {
  const F = { lines: [], wall: 0, log: [] };
  /** push(text, dollars, t): t is the event's own time (the car's clock), used to merge identical events of one hit */
  F.push = (text, cost = 0, t = F.wall) => {
    if (!text) return null;
    const same = F.lines.find((l) => l.text === text && t - l.t <= FEED.mergeS && F.wall - l.born < FEED.holdS + FEED.fadeS);
    if (same) { same.count++; same.cost += cost; same.t = t; same.born = F.wall; return same; }
    const l = { text, cost, count: 1, t, born: F.wall }; F.lines.push(l); while (F.lines.length > FEED.maxLines) F.lines.shift(); return l;
  };
  F.fromEvent = (ev) => { const text = lineFor(ev); if (text) F.log.push({ t: ev.t, text, cost: ev.cost || 0 }); return text ? F.push(text, ev.cost || 0, ev.t) : null; };
  F.update = (dt) => { F.wall += dt; F.lines = F.lines.filter((l) => F.wall - l.born < FEED.holdS + FEED.fadeS); };
  F.opacity = (l) => { const a = F.wall - l.born; return a <= FEED.holdS ? 1 : Math.max(0, 1 - (a - FEED.holdS) / FEED.fadeS); };
  F.clear = () => { F.lines.length = 0; };
  return F;
}
export const lineText = (l) => l.text + (l.count > 1 ? ' x' + l.count : '');
