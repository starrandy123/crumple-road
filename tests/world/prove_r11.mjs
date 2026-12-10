// Stand-in for tools/prove.mjs (P2's) until it exists: plant half must FAIL, real half must PASS. Appends proof/prove.jsonl.
import { cp, readFile, writeFile, mkdtemp, symlink, appendFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os'; import { join } from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { createServer } from 'vite'; import { chromium } from 'playwright';
const root = fileURLToPath(new URL('../../', import.meta.url));
const mod = (await import(pathToFileURL(root + 'tests/req/R11.mjs').href)).default;
async function half(dir, port) {
  const server = await createServer({ configFile: join(dir, 'vite.config.mjs'), server: { port, strictPort: true, fs: { allow: [dir, root] } } }); await server.listen();
  const b = await chromium.launch({ args: ['--use-angle=metal'] }); const page = await b.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', e => console.log('pageerror', e.message));
  try { return await mod.run({ baseUrl: `http://127.0.0.1:${port}`, page }); } finally { await b.close(); await server.close(); }
}
const tmp = await mkdtemp(join(tmpdir(), 'r11-'));
await cp(root, tmp, { recursive: true, filter: s => !/node_modules|\/dist|\/proof/.test(s) });
await symlink(root + 'node_modules', join(tmp, 'node_modules'));
const f = join(tmp, mod.plant.file), src = await readFile(f, 'utf8');
if (!src.includes(mod.plant.find)) throw new Error('plant find string not in file');
await writeFile(f, src.replace(mod.plant.find, mod.plant.replace));
const planted = await half(tmp, 5241); console.log('PLANTED', planted.pass ? 'PASS (BROKEN TEST)' : 'FAIL (good)', JSON.stringify(planted.measured.checks));
const real = await half(root, 5242); console.log('REAL', real.pass ? 'PASS' : 'FAIL', JSON.stringify(real.measured));
await mkdir(root + 'proof', { recursive: true });
await appendFile(root + 'proof/prove.jsonl', JSON.stringify({ req: 'R11', owner: 'P3', plant: mod.plant, planted: planted.pass ? 'PASS' : 'FAIL', real: real.pass ? 'PASS' : 'FAIL', measured: real.measured, at: new Date().toISOString(), runner: 'tests/world/prove_r11.mjs (tools/prove.mjs absent)' }) + '\n');
process.exit(!planted.pass && real.pass ? 0 : 1);
