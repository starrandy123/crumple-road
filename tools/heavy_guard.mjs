// THE HOUSE-LOCK GUARD: code of ours that starts a browser calls requireHeavyLock() first. It refuses (exit 77) unless an ancestor process
// holds ~/.mosa/heavy.sh's lock, so no browser of ours ever runs on top of another session's heavy job (T2 PROVE-FAST, 9 Dec 2026).
// Sources: ~/.mosa/heavy.sh (the owner file: line 1 `pid=<holder>` or `pid=hand`, line 2 `who · what · since`; re-entrant for a holder's
// children, the same ancestor walk); MOSA_HEAVY_HOME moves the lock folder (heavy.sh's own test hook, used by tests/tooling).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const GUARD = { who: 'county-line', exitCode: 77, maxDepth: 64 };
const home = (env) => env.MOSA_HEAVY_HOME || path.join(os.homedir(), '.mosa');
const ppidOf = (pid) => { try { return Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim()); } catch { return 0; } };

export function lockStatus(env = process.env) {
  let owner;
  try { owner = fs.readFileSync(path.join(home(env), 'heavy.lock', 'owner'), 'utf8').split('\n'); } catch { return { held: false, why: 'the lock is free: nobody holds it' }; }
  const pid = (/^pid=(\w+)$/.exec(owner[0] || '') || [])[1];
  if (pid === 'hand') return /^county-line /.test(owner[1] || '') ? { held: true, pid, owner: owner[1] } : { held: false, why: `held by hand by another: ${owner[1]}` };
  if (!pid) return { held: false, why: 'the owner file has no pid' };
  let a = process.ppid, n = 0;
  while (a > 1 && n++ < GUARD.maxDepth) { if (String(a) === pid) return { held: true, pid, owner: owner[1] }; a = ppidOf(a); }
  return { held: false, why: `the lock is held by ${owner[1]} (pid ${pid}), not by an ancestor of this process` };
}

export function requireHeavyLock(what = process.argv.slice(1).join(' '), env = process.env) {
  if (!fs.existsSync(path.join(home(env), 'heavy.sh'))) return { held: false, skipped: 'no house lock on this machine' };   // public copy: the guard only applies where the author's lock script exists
  const s = lockStatus(env);
  if (s.held) return s;
  console.error(`[heavy_guard] REFUSED: a browser of ours must run inside the house lock (${s.why}).\n  run it as:  bash ~/.mosa/heavy.sh run ${GUARD.who} -- node ${what}`);
  process.exit(GUARD.exitCode);
}
