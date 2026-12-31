// What a sandbox (an agent's shell, say) forbids a test. A test is skipped for it only when the very thing
// it needs has just been tried and was refused with a permission error: never on an environment variable, a
// guess, or a test that failed. Each function gives the reason for `{ skip }`, or false. On a machine without
// a sandbox nothing here is refused, so nothing is skipped; and if it were, bin/test-tree.mjs, which runs
// before every landing, passes no tree with a skipped test in it.
import { spawnSync, execFileSync } from 'node:child_process';
import { closeSync, openSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const refused = err => err?.code === 'EPERM' || err?.code === 'EACCES';
export const SANDBOX = 'sandbox: ';

// Starting this program at all. A program that starts and then fails is no refusal.
export function startRefused(file, args = []) {
  const { error } = spawnSync(file, args, { stdio: 'ignore', timeout: 10e3 });
  return refused(error) ? `${SANDBOX}starting ${file} is refused (${error.code})` : false;
}

// Making a file in this folder.
export function writeRefused(dir, why = '') {
  const path = join(dir, `ccr-probe-${process.pid}-${Date.now()}`);
  try { closeSync(openSync(path, 'wx', 0o600)); } catch (err) {
    return refused(err) ? `${SANDBOX}writing in ${dir} is refused (${err.code})${why}` : false;
  }
  rmSync(path, { force: true });
  return false;
}

// sips writes its own temp file in the account's temp folder, whatever TMPDIR says.
export function sipsRefused() {
  let dir;
  try { dir = execFileSync('/usr/bin/getconf', ['DARWIN_USER_TEMP_DIR'], { encoding: 'utf8', timeout: 10e3 }).trim(); } catch { return false; }
  return dir.startsWith('/') ? writeRefused(dir, ', and sips makes its temp file there') : false;
}
