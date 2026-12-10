// R20 (P2b): no traffic car reads white beside the white hero. Every traffic paint, on the saloon and on the goblin, rendered on P3's world in the sun from the side:
// the mean of the vehicle's own pixels (glass and wheels excluded by an id render) must stay under 200 of 255 in its lightest channel-mean.
export default {
  id: 'R20', owner: 'P2',
  plant: { file: 'game/src/traffic/index.js', find: "'#868C92'", replace: "'#E6E8EA'" },
  async run({ baseUrl, page }) {
    await page.setViewportSize({ width: 720, height: 405 });
    await page.goto(baseUrl + '/pages/car/drive.html?manual=1&w=720&h=405'); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const r = await page.evaluate(async () => {
      const D = window.__DRIVE, T = await import('/src/traffic/index.js'), M = await import('/src/car/models.js'), fam = await M.loadCarFamily();
      for (const v of D.traffic.vehicles) v.object3d.visible = false; D.hero.object3d.visible = false;
      const grab = () => new Promise((res) => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); res(x.getImageData(0, 0, im.width, im.height).data); }; im.src = D.renderer.domElement.toDataURL('image/png'); });
      for (let i = 0; i < 30; i++) D.step();
      const p = D.hero.handle.pose().p, out = [];
      for (const kind of ['saloon', 'goblin']) for (const paint of T.PAINTS) {
        const t = fam.makeTraffic(kind, paint); D.scene.add(t.object3d); t.object3d.position.set(p[0], t.half[1] + 0.02, p[2] - 3);
        D.cam.position.set(p[0] + 6, 1.2, p[2] - 3); D.cam.lookAt(p[0], 0.7, p[2] - 3); D.cam.updateMatrixWorld(); t.object3d.updateMatrixWorld(true);
        D.renderer.render(D.scene, D.cam); const beauty = await grab();
        const meshes = []; t.object3d.traverse((o) => { if (o.isMesh) meshes.push(o); });
        const MB = (() => { let c = null; D.scene.traverse((o) => { if (!c && o.isMesh && o.material && o.material.isMeshBasicMaterial) c = o.material.constructor; }); return c; })();   // any basic material in the scene (the hero's cavities are lit now)
        const mag = new MB({ color: 0xff00ff, toneMapped: false }), blk = new MB({ color: 0, toneMapped: false });
        const swaps = []; D.scene.traverse((o) => { if (o.isMesh) { swaps.push([o, o.material]); o.material = (meshes.includes(o) && !o.material.transparent && !o.material.vertexColors) ? mag : blk; } });
        const fog = D.scene.fog, bg = D.scene.background; D.scene.fog = null; D.scene.background = null; D.renderer.setClearColor(0, 1);
        D.renderer.render(D.scene, D.cam); const ids = await grab();
        swaps.forEach(([o, m]) => { o.material = m; }); D.scene.fog = fog; D.scene.background = bg; D.scene.remove(t.object3d);
        let n = 0, sum = 0; for (let i = 0; i < ids.length; i += 4) if (ids[i] > 150 && ids[i + 2] > 150 && ids[i + 1] < 80) { n++; sum += (beauty[i] + beauty[i + 1] + beauty[i + 2]) / 3; }
        out.push({ kind, paint, pixels: n, mean: n ? +(sum / n).toFixed(1) : null });
      }
      return out;
    });
    const worst = Math.max(...r.map((x) => x.mean ?? 255)), seen = r.every((x) => x.pixels > 1500);
    return { pass: seen && worst < 200, measured: { worstMean: worst, rendered: seen, rows: r } };
  },
};
