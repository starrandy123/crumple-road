// R34 (B1 round 1): no damage opens onto a black void. Every surface a hole can show (the cavities behind the hood, trunk, bumpers and doors, the underbody) is a LIT material (standard, not basic)
// of dark metal: luminance 0.04 to 0.30, roughness about 0.6, metalness about 0.5, never pure black; the nose has a steel crash beam (grey, metal) and a radiator with fins behind the front bumper.
import { openLab, fire, call } from './_lib.mjs';
const lum = (h) => { const f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return 0.2126 * f((h >> 16) & 255) + 0.7152 * f((h >> 8) & 255) + 0.0722 * f(h & 255); };
export default {
  id: 'R34', owner: 'B1',
  plant: { file: 'game/src/car/models.js', find: 'color: 0x7a7f86, roughness: 0.45, metalness: 0.8', replace: 'color: 0x000000, roughness: 0.45, metalness: 0.8   /* PLANT: a black crash beam */' },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    await fire(page, { speedKmh: 20, dir: 'front', obstacle: 'none', steps: 5 });
    const e = await call(page, 'exposed');
    const dark = (x) => /^Mesh(Standard|Physical)Material$/.test(x.type) && lum(x.color) >= 0.01 && x.roughness >= 0.4 && x.roughness <= 0.8 && x.metalness >= 0.3 && x.metalness <= 0.9;
    const plain = e.cavities.filter((c) => !/_beam|_radiator/.test(c.name));
    const beam = e.cavities.find((c) => /bumper_F_beam/.test(c.name)), rad = e.cavities.find((c) => /bumper_F_radiator/.test(c.name));
    const ok = plain.every(dark) && e.underbody.every(dark) && !!beam && /^Mesh(Standard|Physical)Material$/.test(beam.type) && lum(beam.color) > 0.15 && beam.metalness >= 0.6 && !!rad && dark(rad);
    return { pass: ok, measured: { plainCavities: plain.length, plainLuminance: plain.map((c) => +lum(c.color).toFixed(3)).slice(0, 3), underbodyMaterials: e.underbody.length, beam: !!beam, radiator: !!rad, types: [...new Set(e.cavities.map((c) => c.type))] } };
  },
};
