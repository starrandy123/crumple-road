// The prove tool's sandboxes: CLONE, DON'T COPY (T2 PROVE-FAST, 9 Dec 2026; the measurement and the choice are in research/PROVE_FAST.md).
// Sources: clonefile(2), reached by `cp -c` (macOS cp(1): "-c copy files using clonefile(2)": copy-on-write on APFS, no bytes until a file is written);
// Node's own fs.cpSync/copyFileSync with COPYFILE_FICLONE was MEASURED on this machine (Node 26.12.1) and does NOT clone: 100 MB used, same as a copy
// (research/PROVE_FAST.md); Stryker Mutator's sandbox idea (one working copy per run, the original never touched), kept as one clone per plant.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const SANDBOX = {
  prefix: 'prove-',
  staleMs: 60 * 60 * 1000,                                  // a prove-* folder older than this is a leftover of a killed run
  skip: new Set(['dist', 'proof', 'reel', 'research', 'node_modules', '.git', '.stack-cache', 'frames']),
  skipFile: /\.(mp4|mov)$/,
  assets: 'assets',                                         // 430 MB: cloned only for a test that reads or writes it, else linked read-only-in-practice
  needsAssets: /(?<![\w/.])assets\//,                       // a test whose source names a top-level assets/ path
  cloneCmd: ['cp', '-c', '-R'],                              // clonefile(2); the fallback below is a plain recursive copy
  copyCmd: ['cp', '-R']
};

export const testNeedsAssets = (source) => SANDBOX.needsAssets.test(source);

export function sweepStale(tmp = os.tmpdir(), now = Date.now()) {
  const gone = [];
  for (const e of fs.readdirSync(tmp, { withFileTypes: true })) {
    if (!e.isDirectory() || !e.name.startsWith(SANDBOX.prefix)) continue;
    const p = path.join(tmp, e.name);
    try { if (now - fs.statSync(p).mtimeMs > SANDBOX.staleMs) { fs.rmSync(p, { recursive: true, force: true }); gone.push(p); } } catch { /* raced with its owner */ }
  }
  return gone;
}

const cloneTo = (from, dest) => {
  const [c, ...a] = SANDBOX.cloneCmd; if (spawnSync(c, [...a, from, dest]).status === 0) return 'clone';
  fs.rmSync(dest, { recursive: true, force: true }); const [k, ...b] = SANDBOX.copyCmd; const r = spawnSync(k, [...b, from, dest]); if (r.status !== 0) throw new Error('the sandbox copy failed: ' + r.stderr); return 'copy';
};
const prune = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (SANDBOX.skip.has(e.name) || SANDBOX.skipFile.test(e.name)) fs.rmSync(p, { recursive: true, force: true }); else if (e.isDirectory()) prune(p); } };

// the sandbox: every top-level entry of root but the skipped ones, cloned (then the skipped names pruned out of the clone); assets/ cloned or linked
export function makeSandbox(root, to, { withAssets = false, dirs = null } = {}) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(root, { withFileTypes: true })) {
    if (SANDBOX.skip.has(e.name) || SANDBOX.skipFile.test(e.name) || (dirs && !dirs.includes(e.name))) continue;
    const from = path.join(root, e.name), dest = path.join(to, e.name);
    if (e.name === SANDBOX.assets && !withAssets) { fs.symlinkSync(from, dest); continue; }
    cloneTo(from, dest);
    if (e.isDirectory() && e.name !== SANDBOX.assets) prune(dest);
  }
  return to;
}

// a linked assets/ is shared with the real tree: a plant that writes into it would damage the real files, so its top-level entries are watched
export function assetsSnapshot(root) {
  const dir = path.join(root, SANDBOX.assets);
  try { return fs.readdirSync(dir).sort().map((n) => `${n}:${fs.statSync(path.join(dir, n)).mtimeMs}`).join('|'); } catch { return ''; }
}
