// R18 (P2b): the box truck's rear reads as a truck, in geometry (no texture) and still 3 draw calls at most: a roll-up door of at least 12 horizontal ribs
// in a dark frame, two red and two amber tail lights, a steel underride bar 0.55 m above the road, a dark chassis. No translucent contact-shadow sheet (it read as a light rectangle).
export default {
  id: 'R18', owner: 'P2',
  plant: { file: 'game/src/car/models.js', find: '    addTruckRear(groups, model);\n  }', replace: '    /* PLANT: a plain box */\n  }' },
  async run({ baseUrl, page }) {
    await page.goto(baseUrl + '/pages/car/lab.html'); await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
    const m = await page.evaluate(async () => {
      const mod = await import('/src/car/models.js'); const fam = await mod.loadCarFamily(); const t = fam.makeTraffic('boxtruck', '#E6E6E2');
      let draws = 0, dark = null, glass = null; t.object3d.traverse((o) => { if (o.isMesh) { draws++; if (o.material.vertexColors) dark = o; else if (o.material.transparent) glass = o; } });
      const hex = (r, g, b) => { const f = (c) => Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055) * 255); return ((f(r) << 16) | (f(g) << 8) | f(b)).toString(16).padStart(6, '0'); };
      const P = dark.geometry.getAttribute('position'), C = dark.geometry.getAttribute('color'), cnt = {}, bar = { n: 0, ymin: 9, ymax: -9 };
      const half = t.half, ground = -half[1], zRear = P.count ? Math.max(...Array.from({ length: P.count }, (_, i) => P.getZ(i))) : 0;
      for (let i = 0; i < P.count; i++) { const h = hex(C.getX(i), C.getY(i), C.getZ(i)); cnt[h] = (cnt[h] || 0) + 1; if (h === '9a9c9e') { bar.n++; bar.ymin = Math.min(bar.ymin, P.getY(i)); bar.ymax = Math.max(bar.ymax, P.getY(i)); } }
      let shadowSheet = 0; { const GP = glass.geometry.getAttribute('position'); for (let i = 0; i < GP.count; i += 3) if (Math.abs(GP.getY(i) - GP.getY(i + 1)) < 1e-4 && Math.abs(GP.getY(i) - GP.getY(i + 2)) < 1e-4) shadowSheet++; }
      let tyreMin = 9; for (let i = 0; i < P.count; i++) tyreMin = Math.min(tyreMin, P.getY(i));   // the lowest point of the dark mesh is the tyres' tread
      return { draws, ribVerts: cnt['a3a5a2'] || 0, redVerts: cnt['d12a22'] || 0, amberVerts: cnt['f0a020'] || 0, frameVerts: cnt['4a4d50'] || 0, chassisVerts: cnt['1a1b1d'] || 0, barVerts: bar.n, barHeightAboveRoadM: bar.n ? +(((bar.ymin + bar.ymax) / 2) - tyreMin).toFixed(3) : null, shadowSheets: shadowSheet };
    });
    const ok = m.draws <= 3 && m.ribVerts >= 12 * 24 && m.redVerts >= 2 * 24 && m.amberVerts >= 2 * 24 && m.frameVerts >= 4 * 24 && m.chassisVerts >= 2 * 24 && m.barVerts >= 24 && Math.abs(m.barHeightAboveRoadM - 0.55) < 0.06 && m.shadowSheets === 0;
    return { pass: ok, measured: m };
  },
};
