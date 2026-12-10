// R13 (P2b): no green on the car. The hero is rendered on P3's world, clean and after a 60 km/h front hit, from a side three-quarter and a rear
// three-quarter camera; a second render with every other object black and the hero flat magenta gives the car's own pixels. Over those
// pixels at most 0.5 % may be green (g above r and above b by 25 or more). DESIGN.md 4.1: a back face and every cavity are #101112, bare metal #9A9C9E.
// Cause fixed in world/palette.js and world/sky.js: the hemisphere light's ground colour and the environment map's ground disc were grass green (#6B8F4E); both are asphalt grey now.
export default {
  id: 'R13', owner: 'P2',
  plant: { file: 'game/src/world/sky.js', find: "color: '#5A5E62'", replace: "color: '#6B8F4E'" },   // PLANT: the grass green ground disc is back in the environment map
  async run({ baseUrl, page }) {
    await page.setViewportSize({ width: 720, height: 405 });
    await page.goto(baseUrl + '/pages/car/drive.html?manual=1&w=720&h=405');
    await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const dbgDir = process.env.R13_DBG || null;
    const r = await page.evaluate(async (dbgDir) => {
      const D = window.__DRIVE; const out = {};
      const run = (n) => { for (let i = 0; i < n; i++) D.step(); };
      const grab = () => new Promise((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); res(x.getImageData(0, 0, im.width, im.height).data); }; im.src = D.renderer.domElement.toDataURL('image/png'); });
      const census = async (label, camPos, look) => {
        D.hero.object3d.updateMatrixWorld(true);
        const p = D.hero.handle.pose().p;
        D.cam.position.set(p[0] + camPos[0], p[1] + camPos[1], p[2] + camPos[2]); D.cam.lookAt(p[0] + look[0], p[1] + look[1], p[2] + look[2]); D.cam.updateMatrixWorld();
        D.renderer.render(D.scene, D.cam); const beauty = await grab();
        // id render: everything black, the hero's meshes flat magenta
        const heroMeshes = new Set(); D.hero.object3d.traverse((o) => { if (o.isMesh) heroMeshes.add(o); });
        let MB = null; D.scene.traverse((o) => { if (!MB && o.material && o.material.isMeshBasicMaterial) MB = o.material.constructor; });   // the page does not expose three; any basic material in the scene (the hero's cavities are lit now, B1 round 1)
        const magenta = new MB({ color: 0xff00ff, toneMapped: false }), black = new MB({ color: 0x000000, toneMapped: false });
        const fog = D.scene.fog, bg = D.scene.background; D.scene.fog = null; D.scene.background = null;
        // glass is see-through: the grass behind it is not the car's colour, so glass counts as background
        const swaps = []; D.scene.traverse((o) => { if (o.isMesh || o.isPoints || o.isLine) { swaps.push([o, o.material]); o.material = (heroMeshes.has(o) && !o.material.transparent) ? magenta : black; } });
        D.renderer.setClearColor(0x000000, 1); D.renderer.render(D.scene, D.cam); const ids = await grab();
        swaps.forEach(([o, m]) => { o.material = m; }); D.scene.fog = fog; D.scene.background = bg;
        // the car's own pixels, eroded by 2 px so an antialiased silhouette against the grass never counts as paint
        const w = D.renderer.domElement.width, h = D.renderer.domElement.height, M = new Uint8Array(w * h);
        for (let i = 0; i < w * h; i++) M[i] = (ids[i * 4] > 150 && ids[i * 4 + 2] > 150 && ids[i * 4 + 1] < 80) ? 1 : 0;
        let car = 0, green = 0;
        for (let y = 2; y < h - 2; y++) for (let x = 2; x < w - 2; x++) {
          const i = y * w + x; if (!(M[i] && M[i - 2] && M[i + 2] && M[i - 2 * w] && M[i + 2 * w])) continue;
          car++; const R = beauty[i * 4], G = beauty[i * 4 + 1], B = beauty[i * 4 + 2];
          if (G - R >= 25 && G - B >= 25) { green++; beauty[i * 4] = 255; beauty[i * 4 + 1] = 0; beauty[i * 4 + 2] = 255; }
        }
        if (dbgDir) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.putImageData(new ImageData(beauty, w, h), 0, 0); out[label + '_img'] = c.toDataURL('image/png'); }
        out[label] = { carPixels: car, greenPixels: green, greenPct: car ? +(100 * green / car).toFixed(3) : null };
      };
      run(30);
      const views = [['side', [4.0, 0.9, 0.2], [0, 0.55, 0]], ['rear3q', [-2.6, 1.3, 4.6], [0, 0.55, 0]], ['front3q', [3.0, 1.1, -4.2], [0, 0.55, -0.5]]];
      for (const [n, c, l] of views) await census('clean_' + n, c, l);
      D.hit([0, 0.3, -2.25], [0, 0, -1], 60); run(25);
      D.hit([0.85, 0.2, -2.2], [0.3, 0, -1], 40); run(25);
      for (const [n, c, l] of views) await census('hit_' + n, c, l);
      return out;
    }, dbgDir);
    if (dbgDir) { const fs = await import('node:fs'); for (const k of Object.keys(r)) if (k.endsWith('_img')) { fs.writeFileSync(`${dbgDir}/${k}.png`, Buffer.from(r[k].split(',')[1], 'base64')); delete r[k]; } }
    const worst = Math.max(...Object.values(r).map((v) => v.greenPct ?? 100));
    const seen = Object.values(r).every((v) => v.carPixels > 4000);
    return { pass: seen && worst <= 0.5, measured: { worstGreenPct: worst, carPixelsEnough: seen, views: r } };
  },
};
