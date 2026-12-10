// Shared test tooling: a vite dev server over the project root and a Playwright browser with a real GPU path.
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Start vite on `root` (the real tree or a planted copy). Returns { server, baseUrl }. */
export async function serve(root = ROOT, port = 0) {
  const server = await createServer({ configFile: path.join(root, 'vite.config.mjs'), root: path.join(root, 'game'), logLevel: 'error',
    server: { port, strictPort: false, host: '127.0.0.1', fs: { allow: [root, ROOT] } }, optimizeDeps: { exclude: ['jolt-physics'] } });
  await server.listen();
  const addr = server.httpServer.address();
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}
export async function openBrowser({ gpu = true } = {}) {
  const args = gpu ? ['--use-gl=angle', '--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'] : [];
  return chromium.launch({ headless: true, args });
}
export async function openPage(browser, baseUrl, url, { width = 1280, height = 720, dpr = 1, log = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', e.message));
  if (log) page.on('console', (m) => console.log('  [page]', m.text()));
  await page.goto(baseUrl + url);
  await page.waitForFunction(() => window.__READY, null, { timeout: 120000 });
  return { page, ctx };
}
