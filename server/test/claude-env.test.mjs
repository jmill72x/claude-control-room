// Every claude this server starts gets the Command Line Tools ahead of /usr/bin on
// PATH, with SDKROOT and xcrun_nocache=1 (lib/claude-env.mjs, board 792b32ca, Vision
// 12-13): the git that claude runs for the five-minute /usage poll is then the real
// binary, never xcrun's shim, which adds to the per-user xcrun_db cache on each run.
// (DISABLE_AUTOUPDATER and the launch sites are pinned in no-autoupdate.test.mjs.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { CLT_BIN, CLT_SDK, CLT_ENV, DEFAULT_PATH, cltFirstPath, claudeEnv } from '../lib/claude-env.mjs';

const C = '/Library/Developer/CommandLineTools/usr/bin';

test('the values are the ones the LinkedIn plists and the lead\'s start scripts set', () => {
  assert.equal(CLT_BIN, C);
  assert.equal(CLT_SDK, '/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk');
  assert.deepEqual(CLT_ENV, { SDKROOT: CLT_SDK, xcrun_nocache: '1' });
  assert.ok(Object.isFrozen(CLT_ENV));
  assert.equal(DEFAULT_PATH, '/usr/bin:/bin:/usr/sbin:/sbin', 'launchd\'s own');
});

test('cltFirstPath: the Command Line Tools just before the first /usr/bin, nothing else moved', () => {
  // The service's PATH (the launchd template's).
  assert.equal(cltFirstPath('/Users/me/.local/bin:/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin'),
    `/Users/me/.local/bin:/opt/homebrew/bin:${C}:/usr/bin:/bin:/usr/sbin:/sbin`);
  assert.equal(cltFirstPath('/usr/bin'), `${C}:/usr/bin`);
  assert.equal(cltFirstPath('/a:/usr/bin/:/b:/usr/bin'), `/a:${C}:/usr/bin/:/b:/usr/bin`, 'a trailing slash is still /usr/bin, and only the first counts');
  // Already ahead of /usr/bin: left as it is, wherever it stands.
  for (const path of [`${C}:/opt/homebrew/bin:/usr/bin`, `/opt/homebrew/bin:${C}/:/usr/bin:/bin`, `${C}`, `/a:${C}`]) assert.equal(cltFirstPath(path), path);
  // After /usr/bin: moved up, and not left twice.
  assert.equal(cltFirstPath(`/a:/usr/bin:/bin:${C}`), `/a:${C}:/usr/bin:/bin`);
  assert.equal(cltFirstPath(`/usr/bin:${C}:/bin:${C}/`), `${C}:/usr/bin:/bin`);
  // No /usr/bin: at the end, so no earlier folder loses its place.
  assert.equal(cltFirstPath('/opt/homebrew/bin:/bin'), `/opt/homebrew/bin:/bin:${C}`);
  // Missing or empty: launchd's default, with the Command Line Tools ahead of /usr/bin.
  for (const none of [undefined, null, '', 7]) assert.equal(cltFirstPath(none), `${C}:${DEFAULT_PATH}`);
  // Empty entries (the current folder, to a shell) are kept where they were.
  assert.equal(cltFirstPath(':/usr/bin::/bin'), `:${C}:/usr/bin::/bin`);
  // Look-alikes are other folders.
  assert.equal(cltFirstPath('/usr/bin2:/usr/local/bin:/usr/bin'), `/usr/bin2:/usr/local/bin:${C}:/usr/bin`);
  assert.equal(cltFirstPath(`${C}2:/usr/bin`), `${C}2:${C}:/usr/bin`);
});

test('claudeEnv: PATH, SDKROOT and xcrun_nocache win over the base, the rest kept, the base unchanged', () => {
  const base = Object.freeze({ PATH: '/x/bin:/usr/bin', SDKROOT: '/elsewhere/sdk', xcrun_nocache: '0', HOME: '/Users/someone', DISABLE_AUTOUPDATER: '0' });
  assert.deepEqual(claudeEnv(base), {
    PATH: `/x/bin:${C}:/usr/bin`, SDKROOT: CLT_SDK, xcrun_nocache: '1', HOME: '/Users/someone', DISABLE_AUTOUPDATER: '1'
  });
  assert.equal(claudeEnv({}).PATH, `${C}:${DEFAULT_PATH}`, 'a base with no PATH gets launchd\'s, with the Command Line Tools first');
  assert.equal(claudeEnv(undefined).PATH, claudeEnv(process.env).PATH);
});

// The real lookup: on claude's PATH a bare git and python3 are the Command Line Tools'
// own binaries. A python3 started through xcrun's shim is handed CPATH and LIBRARY_PATH
// (seen 12-14), so a run without them came straight from the folder.
test('on claudeEnv\'s PATH, a bare git and python3 are the real binaries, not /usr/bin\'s shims', { skip: !existsSync(`${C}/git`) && 'needs the Command Line Tools' }, () => {
  const env = claudeEnv({ PATH: '/usr/bin:/bin', HOME: process.env.HOME ?? '/' });
  assert.equal(execFileSync('/usr/bin/which', ['git'], { env, encoding: 'utf8' }).trim(), `${C}/git`);
  assert.equal(execFileSync('/usr/bin/which', ['python3'], { env, encoding: 'utf8' }).trim(), `${C}/python3`);
  const seen = JSON.parse(execFileSync('/usr/bin/env', ['python3', '-I', '-c', 'import json, os; print(json.dumps(sorted(os.environ)))'], { env, encoding: 'utf8' }));
  for (const shimOnly of ['CPATH', 'LIBRARY_PATH', 'MANPATH']) assert.ok(!seen.includes(shimOnly), `${shimOnly} set: python3 came through xcrun's shim`);
});
