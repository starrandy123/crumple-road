// R21 (the first five seconds, round 2): the burst is IN FRAME in the attract: at 1.8 s at least 40 live particles (sparks, glass) project inside the
// camera's frustum, and the torn front bumper's body is inside the frame at 3.5 s (read through the game's own camera, in portrait).
import { openGame } from './_game.mjs';
export default {
  id: 'R21', owner: 'P4',
  plant: { file: 'game/src/game/fx.js', find: 'const room = GAME.maxParticles - alive();', replace: 'const room = 0;   /* PLANT: no particles */' },
  async run({ baseUrl, page }) {
    await page.setViewportSize({ width: 540, height: 960 });
    await openGame(page, baseUrl, 'shot=1&manual=1&touch=0&w=540&h=960');
    const r = await page.evaluate(() => {
      const G = window.__GAME, S = G.S, hero = G.hero, out = {};
      const inFrame = (p) => { const v = new G.camera.position.constructor(p[0], p[1], p[2]).project(G.camera); return v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1; };
      G.advance(1.8 - S.attractT); G.camera.updateMatrixWorld(true);
      const ps = G.fx.positions(); out.particlesAlive = ps.length; out.particlesInFrame = ps.filter(inFrame).length;
      G.advance(3.5 - S.attractT); G.camera.updateMatrixWorld(true);
      out.torn = Object.entries(hero.damage.parts).filter(([n, p]) => p.state === 'torn').map(([n]) => n);
      const b = hero.debris.find((d) => d.part.name === 'bumper_F'); out.bumperInFrame = !!b && inFrame(b.part.node.getWorldPosition(b.part.node.position.clone()).toArray());
      return out;
    });
    return { pass: r.particlesInFrame >= 40 && r.bumperInFrame, measured: r };
  },
};
