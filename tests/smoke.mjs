// Smoke: vite dev server + chromium and webkit. Usage: node tests/smoke.mjs
import { createServer } from 'vite';
import { chromium, webkit } from 'playwright';
const server = await createServer({ configFile: new URL('../vite.config.mjs', import.meta.url).pathname, server: { port: 5199, strictPort: true } });
await server.listen();
let fail = 0;
for (const [name, type] of [['chromium', chromium], ['webkit', webkit]]) {
  const b = await type.launch();
  try {
    const page = await b.newPage();
    page.on('pageerror', e => console.log(`  [${name}] pageerror ${e.message}`));
    await page.goto('http://127.0.0.1:5199/pages/smoke.html');
    await page.waitForFunction(() => window.__SMOKE, null, { timeout: 60000 });
    const R = await page.evaluate(() => window.__SMOKE);
    for (const k of ['three-render-pixel', 'jolt-box-lands', 'quarks-and-composer-construct', 'fastnoise', 'zzfx-buffer']) {
      const r = R[k]; const ok = r && r.ok; if (!ok) fail++;
      console.log(`${ok ? 'PASS' : 'FAIL'} [${name}] ${k} ${r ? r.detail.split('\n')[0] : 'missing'}`);
    }
  } catch (e) { fail++; console.log(`FAIL [${name}] ${e.message}`); }
  await b.close();
}
await server.close();
process.exit(fail ? 1 : 0);
