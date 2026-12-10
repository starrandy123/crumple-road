// R39 (W1 item 3): no cavity box shows through the closed hero_v2. 8 orbit views of the undamaged car at 1080p, every cavity mesh painted unlit magenta: zero magenta pixels.
// The planted FAIL leaves the crush-void boxes (beam, radiator) showing on the undamaged car.
import { openLab, call } from './_lib.mjs';
export default {
  id: 'R39', owner: 'W1',
  plant: { file: 'game/src/car/car.js', find: "    if (model.key === 'hero_v2') this._showCavities(false);\n", replace: "" },
  async run({ baseUrl, page }) {
    await openLab(page, baseUrl);
    const r = await call(page, 'cavityPixels', 'hero_v2');
    return { pass: r.total === 0, measured: r };
  },
};
