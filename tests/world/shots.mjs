// node tests/world/shots.mjs  -> proof/shots/world_first5.png, world_chase.png (1080x1920), world_wide.png (1920x1080), proof/world_budget.json
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const server = await createServer({ configFile: root + 'vite.config.mjs', server: { port: 5231, strictPort: true } }); await server.listen();
const stub = root + 'tests/world/stub_car.js';
mkdirSync(root + 'proof/shots', { recursive: true });
const jobs = [['first5', 'world_first5', 1080, 1920], ['chase', 'world_chase', 1080, 1920], ['wide', 'world_wide', 1920, 1080]];
const b = await chromium.launch({ args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const budget = {};
for (const [view, name, w, h] of jobs) {
  const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  p.on('pageerror', e => console.log('pageerror', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('console', m.text()); });
  await p.goto(`http://127.0.0.1:5231/pages/world/index.html?view=${view}&stub=${stub}`);
  await p.waitForFunction(() => window.__READY, null, { timeout: 120000 });
  await p.screenshot({ path: `${root}proof/shots/${name}.png` });
  budget[name] = await p.evaluate(() => window.__SHOT); await p.close();
}
await b.close(); await server.close();
// the same scene on a phone profile (390x844 css, ratio capped 1.5): the surface term of the estimate changes only
for (const k of Object.keys(budget)) { const g = budget[k].gpu; const phoneSurf = Math.round(390 * 1.5) * Math.round(844 * 1.5) * 4 * 10 / 1048576; budget[k].gpuPhoneProfileMB = +(g.totalMB - g.surfaceMB + phoneSurf).toFixed(2); }
budget.note = 'calls/triangles = renderer.info.render of the last frame (shadow pass included). gpu = geometry buffers + shadow map + PMREM env + drawing surface (colour+depth, 4x MSAA), measured by formula on the page (gpuEstimate in game/pages/world/main.js). Textures in the world: shadow map 1024 and the PMREM only; no image textures.';
writeFileSync(root + 'proof/world_budget.json', JSON.stringify(budget, null, 1));
console.log(JSON.stringify(budget, null, 1));
