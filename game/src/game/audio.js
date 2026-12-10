// SOUND (DESIGN 9): everything is made in code with ZzFX 1.4.0 (MIT): ZZFX.buildSamples -> AudioBuffer -> Web Audio. Nothing plays, and no context
// exists, before the first tap (browsers keep audio locked until a gesture). A crunch whose length grows with delta-V (0.15 to 0.6 s), glass,
// a looped scrape by speed, and an engine loop whose playbackRate follows speed and drops and misfires with health. `log` is the audio graph's
// record, read by the sound test: { kind, len (seconds of buffer), rate, t }.
import { ZZFX } from 'zzfx';
import { GAME } from '../feel.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export function createAudio() {
  let ctx = null, master = null, engine = null, scrape = null;
  const cache = new Map(), log = [];
  let rng = 12345; const rand = () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 4294967296);
  const A = {
    log, unlocked: false, muted: false,
    get ctx() { return ctx; }, get engine() { return engine; }, get scrape() { return scrape; },
    unlock() {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      ctx = new AC(); ZZFX.sampleRate = ctx.sampleRate; master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      if (ctx.state === 'suspended') ctx.resume();
      A.unlocked = true;
      engine = loop('engine', ZZFX.buildSamples(0.7, 0, 52, 0.01, 0.22, 0.02, 2, 1.2, 0, 0, 0, 0, 0, 0.1, 0, 0, 0, 1, 0, 0.12, 0), 0.0);
      scrape = loop('scrape', ZZFX.buildSamples(0.8, 0.2, 700, 0, 0.3, 0.05, 4, 1, 0, 0, 0, 0, 0, 3, 0, 0, 0, 1, 0, 0, 0), 0.0);
    },
    /** a crunch: the longer and lower the more delta-V; 0.15 s at 12 km/h to 0.6 s at 100 */
    crunch(dV, rate = 1) {
      if (!ctx) return;
      const k = clamp((dV - 12) / 88, 0, 1), dur = 0.15 + 0.45 * k, key = 'crunch' + Math.round(dur * 100);
      const buf = cached(key, () => ZZFX.buildSamples(1, 0.1, 150 - 70 * k, 0, dur * 0.35, dur * 0.65, 4, 2, -6, 0, 0, 0, 0, 1.6, 0, 0.25 + 0.2 * k, 0, 0.8, 0.02, 0, 0), dur);
      play('crunch', buf, 1, rate, dur, dV);
    },
    glass(rate = 1) { if (!ctx) return; const buf = cached('glass', () => ZZFX.buildSamples(0.7, 0.1, 2400, 0, 0.03, 0.22, 1, 1.4, 0, 0, 500, 0.03, 0.04, 0.4, 0, 0, 0, 0.6, 0.01, 0, 0), 0.25); play('glass', buf, 1, rate, 0.25); },
    /** called every frame: the engine's pitch by speed, dropping and misfiring with health; the scrape loop by speed while scraping */
    update({ speed, health, scraping, silent }) {
      if (!ctx || !engine) return;
      const sp = Math.max(0, speed), h = clamp(health, 0, 100) / 100;
      const rate = (0.55 + sp / 110 * 1.3) * (0.55 + 0.45 * h);
      let g = silent ? 0 : 0.22 + 0.1 * clamp(sp / 150, 0, 1);
      if (health < 40 && rand() < 0.1) g *= 0.15;         // it misfires
      if (health <= 0) g = 0;
      engine.source.playbackRate.value = rate; engine.gain.gain.value = g; engine.rate = rate;
      const sr = 0.7 + sp / 100;
      scrape.source.playbackRate.value = sr; scrape.gain.gain.value = scraping && !silent ? clamp(sp / 50, 0.1, 1) * 0.4 : 0; scrape.rate = sr;
    },
  };
  function cached(key, make, dur) {
    let b = cache.get(key); if (b) return b;
    const s = make(); b = ctx.createBuffer(1, s.length, ctx.sampleRate); b.getChannelData(0).set(s); cache.set(key, b); return b;
  }
  function play(kind, buf, vol, rate, dur, dV) {
    const src = ctx.createBufferSource(), g = ctx.createGain(); src.buffer = buf; src.playbackRate.value = rate; g.gain.value = vol * 0.9; src.connect(g); g.connect(master); src.start();
    log.push({ kind, len: buf.length / buf.sampleRate, rate: src.playbackRate.value, t: ctx.currentTime, dV });
  }
  function loop(kind, samples, vol) {
    const buf = ctx.createBuffer(1, samples.length, ctx.sampleRate); buf.getChannelData(0).set(samples);
    const source = ctx.createBufferSource(), gain = ctx.createGain(); source.buffer = buf; source.loop = true; gain.gain.value = vol; source.connect(gain); gain.connect(master); source.start();
    log.push({ kind, len: buf.length / buf.sampleRate, rate: 1, t: ctx.currentTime });
    return { source, gain, rate: 1 };
  }
  return A;
}
