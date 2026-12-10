// Usage: node tools/prove.mjs [R1 R2 ...]   (no argument: all). For each requirement: copy the project, apply the plant THERE, run the
// test and expect FAIL; then run it on the real tree and expect PASS; append one JSON line to proof/prove.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import { serve, openBrowser, ROOT } from './lib.mjs';
import { sweepStale, makeSandbox } from './prove_sandbox.mjs';
import { requireHeavyLock } from './heavy_guard.mjs';
requireHeavyLock('tools/prove.mjs ' + process.argv.slice(2).join(' '));
sweepStale('/private/tmp/claude-501');

const want = process.argv.slice(2);
const dir = path.join(ROOT, 'tests/req');
const files = fs.readdirSync(dir).filter((f) => /^R\d+\.mjs$/.test(f)).sort((a, b) => parseInt(a.slice(1)) - parseInt(b.slice(1)));
const reqs = [];
for (const f of files) { const m = (await import(path.join(dir, f))).default; if (!want.length || want.includes(m.id)) reqs.push(m); }

function plantedCopy(plant) {
  const tmp = fs.mkdtempSync('/private/tmp/claude-501/prove-crash-');
  makeSandbox(ROOT, tmp, { withAssets: false });
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(tmp, 'node_modules'));
  const f = path.join(tmp, plant.file); const src = fs.readFileSync(f, 'utf8');
  const n = src.split(plant.find).length - 1;
  if (n !== 1) throw new Error(`plant for the test must match exactly once, matched ${n}: ${plant.file} :: ${plant.find}`);
  fs.writeFileSync(f, src.replace(plant.find, () => plant.replace));
  return tmp;
}
async function runOn(root, req, browser) {
  const { server, baseUrl } = await serve(root);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } }); const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('   pageerror', e.message));
  try { return await req.run({ baseUrl, page }); } catch (e) { return { pass: false, measured: { error: String(e.message || e).slice(0, 300) } }; }
  finally { await ctx.close(); await server.close(); }
}
const browser = await openBrowser({ gpu: false });
let bad = 0;
fs.mkdirSync(path.join(ROOT, 'proof'), { recursive: true });
for (const req of reqs) {
  if (req.skipIf) { const why = await req.skipIf(); if (why) { console.log(`${req.id}  SKIPPED: ${why}`); fs.appendFileSync(path.join(ROOT, 'proof/prove.jsonl'), JSON.stringify({ req: req.id, skipped: why, at: new Date().toISOString() }) + '\n'); continue; } }
  const plants = req.plants || [req.plant];   // H2: a requirement may carry several plants (one per part); EACH must turn it red
  const plantedRuns = [];
  for (const pl of plants) { const tmp = plantedCopy(pl); plantedRuns.push({ plant: pl, res: await runOn(tmp, req, browser) }); fs.rmSync(tmp, { recursive: true, force: true }); }
  const real = await runOn(ROOT, req, browser);
  const plantedFail = plantedRuns.every((r) => !r.res.pass), realPass = real.pass;
  const planted = { measured: plantedRuns.length === 1 ? plantedRuns[0].res.measured : plantedRuns.map((r) => ({ plant: r.plant.find.slice(0, 50), pass: r.res.pass, measured: r.res.measured })) };
  const line = { req: req.id, owner: req.owner, plant: plants.map((pl) => `${pl.file}: ${pl.find.slice(0, 90)} => ${pl.replace.slice(0, 90)}`).join(' || '), planted: plantedFail ? 'FAIL' : 'PASS', real: realPass ? 'PASS' : 'FAIL', measured: { planted: planted.measured, real: real.measured }, at: new Date().toISOString() };
  console.log(`${req.id}  planted ${line.planted} (want FAIL)  real ${line.real} (want PASS)`);
  if (!(plantedFail && realPass)) { bad++; console.log('   BROKEN:', JSON.stringify(line.measured).slice(0, 900)); }
  fs.appendFileSync(path.join(ROOT, 'proof/prove.jsonl'), JSON.stringify(line) + '\n');
}
await browser.close();
process.exit(bad ? 1 : 0);
