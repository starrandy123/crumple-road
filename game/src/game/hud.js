// THE SCREENS AND THE HANDS (DESIGN 7): the HUD (damage counter, crash count, the car's top-view outline), the painted touch pads, the attract's
// "TAP TO START", the totaled screen, the loading screen of our own; keyboard, gamepad and multi-touch input. Plain DOM, one stylesheet.
import { GAME } from '../feel.js';
import { createFeed, lineText } from './feed.js';

const css = `
#ui{position:fixed;inset:0;pointer-events:none;overflow:hidden;font-family:"Avenir Next","Helvetica Neue",Arial,sans-serif;color:#fff;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;touch-action:none}
#ui *{box-sizing:border-box}
#hud{position:absolute;inset:0}
#gear{position:absolute;left:50%;top:calc(env(safe-area-inset-top,0px) + 66px);transform:translateX(-50%);display:none;font-weight:900;font-size:22px;color:#ffd24a;border:3px solid #ffd24a;border-radius:8px;padding:0 9px;background:rgba(0,0,0,.35)}
#dollars{position:absolute;left:50%;top:calc(env(safe-area-inset-top,0px) + 12px);transform:translateX(-50%);font-weight:900;font-size:44px;line-height:1;letter-spacing:-0.5px;text-shadow:0 2px 0 rgba(0,0,0,.55),0 0 10px rgba(0,0,0,.25);transform-origin:50% 0;white-space:nowrap}
#crashes{position:absolute;left:50%;top:calc(env(safe-area-inset-top,0px) + 62px);transform:translateX(-50%);font-weight:800;font-size:14px;letter-spacing:2px;text-shadow:0 1px 0 rgba(0,0,0,.55);white-space:nowrap}
#pop{position:absolute;left:50%;top:calc(env(safe-area-inset-top,0px) + 86px);transform:translateX(-50%);font-weight:900;font-size:26px;color:#FF4B3A;text-shadow:0 2px 0 rgba(0,0,0,.6);opacity:0;white-space:nowrap}
#outline{position:absolute;right:calc(env(safe-area-inset-right,0px) + 14px);top:calc(env(safe-area-inset-top,0px) + 12px);width:64px;height:110px;filter:drop-shadow(0 1px 2px rgba(0,0,0,.45))}
#pads{position:absolute;inset:0}
.pad{position:absolute;pointer-events:auto;touch-action:none;border-radius:22px;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.55);box-shadow:0 3px 0 rgba(0,0,0,.28);display:flex;align-items:center;justify-content:center;transition:background .06s,transform .06s}
.pad svg{width:46%;height:46%;fill:#fff;opacity:.92;filter:drop-shadow(0 1px 0 rgba(0,0,0,.45))}
.pad.on{background:rgba(255,255,255,.42);transform:translateY(2px)}
#padL{left:calc(env(safe-area-inset-left,0px) + 14px);bottom:calc(env(safe-area-inset-bottom,0px) + 22px);width:92px;height:128px}
#padR{left:calc(env(safe-area-inset-left,0px) + 114px);bottom:calc(env(safe-area-inset-bottom,0px) + 22px);width:92px;height:128px}
#padGas{right:calc(env(safe-area-inset-right,0px) + 14px);bottom:calc(env(safe-area-inset-bottom,0px) + 22px);width:96px;height:196px;background:rgba(120,220,120,.18);border-color:rgba(190,255,190,.7)}
#padBrake{right:calc(env(safe-area-inset-right,0px) + 122px);bottom:calc(env(safe-area-inset-bottom,0px) + 22px);width:92px;height:128px;background:rgba(255,90,70,.18);border-color:rgba(255,170,150,.7)}
@media (orientation:landscape) and (max-height:520px){.pad{border-radius:18px}#padL,#padR,#padBrake{height:104px;width:84px}#padGas{height:164px;width:88px}#padR{left:calc(env(safe-area-inset-left,0px) + 106px)}#padBrake{right:calc(env(safe-area-inset-right,0px) + 112px)}#dollars{font-size:38px}#crashes{top:calc(env(safe-area-inset-top,0px) + 54px)}#pop{top:calc(env(safe-area-inset-top,0px) + 76px)}}
#feed{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(env(safe-area-inset-bottom,0px) + 236px);width:min(78vw,340px);display:flex;flex-direction:column;align-items:center;gap:3px;pointer-events:none;font-weight:900;text-shadow:0 2px 0 rgba(0,0,0,.6),0 0 8px rgba(0,0,0,.3)}
#feedTotal{font-size:26px;color:#fff;line-height:1;margin-bottom:3px;transition:opacity .2s}
.fl{display:flex;gap:10px;justify-content:space-between;width:100%;font-size:15px;letter-spacing:1.2px;color:#fff;white-space:nowrap}
.fl b{color:#FF4B3A;font-weight:900}
@media (orientation:landscape) and (max-height:520px){#feed{bottom:calc(env(safe-area-inset-bottom,0px) + 16px);font-size:13px}.fl{font-size:13px}#feedTotal{font-size:22px}}
#attract{position:absolute;left:0;right:0;bottom:calc(env(safe-area-inset-bottom,0px) + 9%);text-align:center;font-weight:900;font-size:22px;letter-spacing:5px;text-shadow:0 2px 0 rgba(0,0,0,.6),0 0 12px rgba(0,0,0,.35);opacity:0}
#totaled{position:absolute;inset:0;background:rgba(0,0,0,.55);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;opacity:0;text-align:center;padding:0 16px}
#t-title{font-weight:900;font-size:64px;line-height:1;color:#FF4B3A;letter-spacing:1px;text-shadow:0 3px 0 rgba(0,0,0,.55)}
#t-sub{font-weight:800;font-size:20px;letter-spacing:1.5px;text-shadow:0 2px 0 rgba(0,0,0,.6)}
#t-tap{margin-top:18px;font-weight:900;font-size:18px;letter-spacing:4px;text-shadow:0 2px 0 rgba(0,0,0,.6)}
#loading{position:absolute;inset:0;background:linear-gradient(#6FA8DC,#D6E4EA);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;pointer-events:auto;transition:opacity .35s}
#l-title{font-weight:900;font-size:40px;letter-spacing:2px;color:#fff;text-shadow:0 3px 0 rgba(30,60,90,.45);font-style:italic}
#l-bar{width:min(52vw,240px);height:8px;border-radius:5px;background:rgba(255,255,255,.45);overflow:hidden}
#l-fill{height:100%;width:8%;background:#fff;border-radius:5px;transition:width .25s}
#l-note{font-weight:800;font-size:13px;letter-spacing:3px;color:rgba(30,60,90,.7)}
`;

const STATE_FILL = { intact: '#FFFFFF', dented: '#F2C14E', crushed: '#E8612C' };
// the top view: front is up. Region -> svg rect.
const OUTLINE = [
  ['bumper_F', 'rect', { x: 17, y: 2, width: 30, height: 8, rx: 4 }],
  ['hood', 'rect', { x: 15, y: 11, width: 34, height: 25, rx: 5 }],
  ['body', 'rect', { x: 14, y: 37, width: 36, height: 33, rx: 6 }],
  ['trunk', 'rect', { x: 15, y: 71, width: 34, height: 22, rx: 5 }],
  ['bumper_R', 'rect', { x: 17, y: 94, width: 30, height: 8, rx: 4 }],
  ['door_FL', 'rect', { x: 5, y: 38, width: 8, height: 15, rx: 3 }],
  ['door_RL', 'rect', { x: 5, y: 54, width: 8, height: 15, rx: 3 }],
  ['door_FR', 'rect', { x: 51, y: 38, width: 8, height: 15, rx: 3 }],
  ['door_RR', 'rect', { x: 51, y: 54, width: 8, height: 15, rx: 3 }],
  ['wheel_0', 'rect', { x: 0, y: 12, width: 5, height: 14, rx: 2 }],
  ['wheel_1', 'rect', { x: 59, y: 12, width: 5, height: 14, rx: 2 }],
  ['wheel_2', 'rect', { x: 0, y: 76, width: 5, height: 14, rx: 2 }],
  ['wheel_3', 'rect', { x: 59, y: 76, width: 5, height: 14, rx: 2 }],
];
const TEAR = { bumper_F: 0.30, bumper_R: 0.30, hood: 0.72, trunk: 0.65, door_FL: 0.22, door_FR: 0.22, door_RL: 0.22, door_RR: 0.22, body: 0.5 };
const fmt = (n) => '$' + Math.round(n).toLocaleString('en-US');
const arrow = (rot) => `<svg viewBox="0 0 24 24" style="transform:rotate(${rot}deg)"><path d="M15.5 4 7 12l8.5 8 2-2L11 12l6.5-6z"/></svg>`;

export function createUI({ root = document.body, touch } = {}) {
  const style = document.createElement('style'); style.textContent = css; document.head.appendChild(style);
  const ui = document.createElement('div'); ui.id = 'ui';
  const showPads = touch ?? (matchMedia('(any-pointer: coarse)').matches || 'ontouchstart' in window);
  ui.innerHTML = `
    <div id="hud"><div id="dollars">$0</div><div id="crashes">CRASHES 0</div><div id="gear">R</div><div id="pop"></div>
      <svg id="outline" viewBox="0 0 64 110">${OUTLINE.map(([n, , a]) => `<rect data-p="${n}" ${Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')} fill="#FFFFFF" stroke="rgba(0,0,0,.5)" stroke-width="1"/>`).join('')}</svg></div>
    <div id="feed"><div id="feedTotal"></div><div id="feedLines"></div></div>
    <div id="pads" style="display:${showPads ? 'block' : 'none'}">
      <div class="pad" id="padL">${arrow(0)}</div><div class="pad" id="padR">${arrow(180)}</div>
      <div class="pad" id="padBrake"><svg viewBox="0 0 24 24" style="transform:rotate(90deg)"><path d="M7 4l-2 2 6 6-6 6 2 2 8-8z"/><path d="M13 4l-2 2 6 6-6 6 2 2 8-8z" opacity=".55"/></svg></div>
      <div class="pad" id="padGas"><svg viewBox="0 0 24 24" style="transform:rotate(-90deg)"><path d="M7 4l-2 2 6 6-6 6 2 2 8-8z"/><path d="M13 4l-2 2 6 6-6 6 2 2 8-8z" opacity=".55"/></svg></div></div>
    <div id="attract">TAP TO START</div>
    <div id="totaled"><div id="t-title">TOTALED</div><div id="t-sub"></div><div id="t-tap">TAP FOR A FRESH CAR</div></div>
    <div id="loading"><div id="l-title">CRUMPLE ROAD</div><div id="l-bar"><div id="l-fill"></div></div><div id="l-note">LOADING</div></div>`;
  root.appendChild(ui);
  const $ = (id) => ui.querySelector('#' + id);
  let gearOn = false;
  const el = { gear: $('gear'), hud: $('hud'), dollars: $('dollars'), crashes: $('crashes'), pop: $('pop'), pads: $('pads'), attract: $('attract'), totaled: $('totaled'), title: $('t-title'), sub: $('t-sub'), tap: $('t-tap'), loading: $('loading'), fill: $('l-fill'), note: $('l-note') };
  const feed = createFeed(); const feedEl = $('feed'), feedLines = $('feedLines'), feedTotal = $('feedTotal'); feedEl.style.display = 'none';
  const parts = {}; ui.querySelectorAll('[data-p]').forEach((r) => (parts[r.dataset.p] = r));

  // ---------------------------------------------------------------- input
  const held = { l: false, r: false, gas: false, brake: false };
  const keys = {}; const touches = { l: new Set(), r: new Set(), gas: new Set(), brake: new Set() };
  const padEl = { l: $('padL'), r: $('padR'), gas: $('padGas'), brake: $('padBrake') };
  for (const k of Object.keys(padEl)) {
    const e = padEl[k];
    const down = (ev) => { ev.preventDefault(); e.setPointerCapture?.(ev.pointerId); touches[k].add(ev.pointerId); e.classList.add('on'); };
    const up = (ev) => { touches[k].delete(ev.pointerId); if (!touches[k].size) e.classList.remove('on'); };
    e.addEventListener('pointerdown', down); e.addEventListener('pointerup', up); e.addEventListener('pointercancel', up); e.addEventListener('lostpointercapture', up);
    e.addEventListener('contextmenu', (ev) => ev.preventDefault());
  }
  addEventListener('keydown', (e) => { keys[e.key.toLowerCase()] = true; if (e.key.startsWith('Arrow') || e.key === ' ') e.preventDefault(); });
  addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  const input = {
    scripted: null,    // a test can hold the inputs: { steer, gas, brake }
    read() {
      if (input.scripted) return input.scripted;
      let steer = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0), gas = !!(keys.arrowup || keys.w), brake = !!(keys.arrowdown || keys.s || keys[' ']);
      steer += (touches.r.size ? 1 : 0) - (touches.l.size ? 1 : 0); gas = gas || touches.gas.size > 0; brake = brake || touches.brake.size > 0;
      const gp = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
      if (gp) { const ax = gp.axes[0] || 0; if (Math.abs(ax) > 0.12) steer += ax; gas = gas || (gp.buttons[7] && gp.buttons[7].value > 0.2) || (gp.buttons[0] && gp.buttons[0].pressed); brake = brake || (gp.buttons[6] && gp.buttons[6].value > 0.2) || (gp.buttons[1] && gp.buttons[1].pressed) || (gp.buttons[2] && gp.buttons[2].pressed); }
      return { steer: Math.max(-1, Math.min(1, steer)), gas, brake };
    },
  };

  // ---------------------------------------------------------------- the HUD
  let shown = 0, from = 0, to = 0, t0 = -1, wall = 0, punchT = 1, popT = 1;
  const api = {
    el, input, showPads, feed, feedInReplay: false,
    /** a tap anywhere (not on a pad) */
    onTap(fn) { addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.pad')) return; fn(e); }); addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') fn(e); }); },
    setLoading(frac, note) { el.fill.style.width = Math.round(8 + 92 * frac) + '%'; if (note) el.note.textContent = note; },
    hideLoading(instant) { if (instant) { el.loading.style.display = 'none'; return; } el.loading.style.opacity = '0'; setTimeout(() => (el.loading.style.display = 'none'), 380); },
    setHudVisible(v) { el.hud.style.display = v ? 'block' : 'none'; },
    setPadsVisible(v) { el.pads.style.visibility = v ? 'visible' : 'hidden'; },
    setAttractText(a) { el.attract.style.opacity = String(a); },
    /** the HUD's numbers jump to a new value over 0.4 s with a punch */
    setReverse(on) { if (on !== gearOn) { gearOn = on; el.gear.style.display = on ? 'block' : 'none'; } },
    setDollars(d, instant = false) { if (d === to) return; from = instant ? d : shown; to = d; t0 = wall; if (!instant) punchT = 0; else shown = d; el.dollars.textContent = fmt(shown); },
    setCrashes(n) { el.crashes.textContent = 'CRASHES ' + n; },
    pop(delta) { if (delta <= 0) return; el.pop.textContent = '+' + fmt(delta); popT = 0; },
    showTotaled(dollars, crashes) {
      el.sub.textContent = `${fmt(dollars)} OF DAMAGE · ${crashes} ${crashes === 1 ? 'CRASH' : 'CRASHES'}`;
      el.totaled.style.opacity = '1'; el.totaled.style.pointerEvents = 'auto'; api.totaledVisible = true; el.hud.style.display = 'none'; el.pads.style.visibility = 'hidden';
    },
    hideTotaled() { el.totaled.style.opacity = '0'; el.totaled.style.pointerEvents = 'none'; api.totaledVisible = false; },
    totaledVisible: false,
    /** damage outline: every panel tinted by state */
    setOutline(car) {
      for (const [n] of OUTLINE) {
        const r = parts[n]; let st = 'intact';
        if (n.startsWith('wheel_')) { const w = car.wheels[+n.slice(6)]; st = !w ? 'intact' : w.off ? 'gone' : w.bend > 12 ? 'crushed' : w.bend > 3 ? 'dented' : 'intact'; }
        else { const p = car.damage.parts[n]; if (p) { const tear = TEAR[n] || 0.5; st = p.state === 'torn' ? 'gone' : p.state === 'loose' ? 'crushed' : p.depth >= tear * 0.55 ? 'crushed' : p.depth > 0.03 ? 'dented' : 'intact'; } }
        if (r.dataset.s === st) continue; r.dataset.s = st;
        if (st === 'gone') { r.setAttribute('fill', 'none'); r.setAttribute('stroke', 'rgba(255,255,255,.4)'); r.setAttribute('stroke-dasharray', '3 2'); }
        else { r.setAttribute('fill', STATE_FILL[st]); r.setAttribute('stroke', 'rgba(0,0,0,.5)'); r.removeAttribute('stroke-dasharray'); }
      }
    },
    /** wall-clock animation of the counter, the punch and the pop */
    update(dt) {
      wall += dt;
      feed.update(dt);
      if (t0 >= 0) { const k = Math.min(1, (wall - t0) / GAME.countUpSeconds), e = 1 - (1 - k) * (1 - k); const v = Math.round(from + (to - from) * e); if (v !== shown) { shown = v; el.dollars.textContent = fmt(v); } if (k >= 1) { shown = to; el.dollars.textContent = fmt(to); t0 = -1; } }
      if (punchT < 1) { punchT = Math.min(1, punchT + dt / GAME.countUpSeconds); const s = 1 + (GAME.punchScale - 1) * (1 - punchT) * (1 - punchT); el.dollars.style.transform = `translateX(-50%) scale(${s})`; if (punchT >= 1) el.dollars.style.transform = 'translateX(-50%)'; }
      if (popT < 1) { popT = Math.min(1, popT + dt / GAME.popSeconds); const rise = popT < 0.15 ? popT / 0.15 : 1; el.pop.style.opacity = String(popT < 0.7 ? 1 : 1 - (popT - 0.7) / 0.3); el.pop.style.transform = `translateX(-50%) translateY(${-18 * popT}px) scale(${0.6 + 0.4 * rise + (popT < 0.15 ? 0.25 : 0)})`; if (popT >= 1) el.pop.style.opacity = '0'; }
      if (api.totaledVisible) { el.tap.style.opacity = String(0.55 + 0.45 * (0.5 + 0.5 * Math.sin(wall * 3.2))); }
      // W1 item 9: the damage feed (DESIGN_V2 4.3): lines at the bottom centre, the total counting up above them (after the counter above, so the two agree)
      { const L = feed.lines; feedEl.style.display = L.length && (el.hud.style.display !== 'none' || api.feedInReplay) ? 'flex' : 'none';
        while (feedLines.children.length > L.length) feedLines.lastChild.remove();
        if (feedEl.style.display === 'flex') {
          feedTotal.textContent = fmt(shown);
          while (feedLines.children.length < L.length) { const d = document.createElement('div'); d.className = 'fl'; d.innerHTML = '<span></span><b></b>'; feedLines.appendChild(d); }
          L.forEach((l, i) => { const d = feedLines.children[i]; d.style.opacity = String(feed.opacity(l)); d.firstChild.textContent = lineText(l); d.lastChild.textContent = fmt(l.cost); });
        } }
    },
    get shownDollars() { return shown; },
    resetHud() { feed.clear(); feed.log.length = 0; shown = to = from = 0; t0 = -1; el.dollars.textContent = '$0'; el.crashes.textContent = 'CRASHES 0'; el.pop.style.opacity = '0'; punchT = popT = 1; el.dollars.style.transform = 'translateX(-50%)'; for (const k in parts) delete parts[k].dataset.s; },
  };
  return api;
}
