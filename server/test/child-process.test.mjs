// Every program this server starts gets xcrun_nocache=1 (board 434c0ddd, Ultron's H2,
// 2026-12-03): /usr/bin/python3 and /usr/bin/git are xcrun's shims, and without the
// variable a shim finds the real binary through a per-user cache file that anything
// running as this user can write. Three things hold it:
//   1. lib/child-process.mjs is the only file outside the tests that names
//      node:child_process, so there is no other way to start a program;
//   2. its spawn and execFile (the callback form and the promisified one) put the
//      variable in every child's environment: read here from real children;
//   3. the sites that build an environment themselves say so too: the two claude
//      launches, and the #pepper poster, which now gets the short environment.
// The repo's launchd template sets the variable as well, for the server itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile as nodeExecFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join, dirname, resolve, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn, execFile, noCacheEnv, XCRUN_NOCACHE } from '../lib/child-process.mjs';
import { runPoster } from '../notify.mjs';
import { runUsageCli } from '../collectors/usage.mjs';
import { runPlanCli } from '../collectors/plan.mjs';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
// Prints its environment, one NAME=value a line. Not one of xcrun's shims.
const ENV = '/usr/bin/env';
const lines = out => String(out).split('\n').filter(Boolean).sort();
const has = (out, line) => lines(out).includes(line);

// This process's environment with `changes` for the length of `fn` (undefined removes).
async function withProcessEnv(changes, fn) {
  const before = Object.fromEntries(Object.keys(changes).map(k => [k, process.env[k]]));
  for (const [k, v] of Object.entries(changes)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(before)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  }
}

const spawned = (...args) => new Promise((done, fail) => {
  const child = spawn(...args);
  let out = '';
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', c => { out += c; });
  child.on('error', fail);
  child.on('close', code => done({ code, out }));
});
// A callback that never comes fails the test in 10 s, not at the runner's limit.
const within = (promise, what) => {
  let timer;
  const late = new Promise((_, fail) => { timer = setTimeout(() => fail(new Error(`${what} never settled`)), 10e3); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
};
const called = (...args) => within(new Promise((done, fail) => {
  execFile(...args, (err, stdout) => (err ? fail(err) : done(String(stdout))));
}), 'execFile');

test('noCacheEnv: the environment kept, xcrun_nocache forced to 1, the base not changed', () => {
  assert.deepEqual(XCRUN_NOCACHE, { xcrun_nocache: '1' });
  assert.ok(Object.isFrozen(XCRUN_NOCACHE));
  const base = { PATH: '/usr/bin:/bin', xcrun_nocache: '0' };
  assert.deepEqual(noCacheEnv(base), { PATH: '/usr/bin:/bin', xcrun_nocache: '1' }, 'a base that says 0 is overruled');
  assert.equal(base.xcrun_nocache, '0');
  assert.deepEqual(noCacheEnv({}), { xcrun_nocache: '1' });
  assert.equal(noCacheEnv().PATH, process.env.PATH, "by default, this process's own environment");
});

test('spawn: a child given no environment gets this process\'s own, plus xcrun_nocache=1', async () => {
  await withProcessEnv({ xcrun_nocache: undefined, CCR_CHILD_TEST: 'kept' }, async () => {
    for (const args of [[ENV], [ENV, []], [ENV, [], {}], [ENV, {}], [ENV, [], { stdio: ['ignore', 'pipe', 'ignore'] }], [ENV, undefined, null]]) {
      const { code, out } = await spawned(...args);
      assert.equal(code, 0);
      assert.ok(has(out, 'xcrun_nocache=1'), `spawn(${JSON.stringify(args)}) without the variable`);
      assert.ok(has(out, 'CCR_CHILD_TEST=kept'), 'the rest of this process\'s environment still reaches the child');
    }
    assert.ok(!('xcrun_nocache' in process.env), 'this process\'s own environment is not changed');
  });
});

test('spawn: an environment the caller passes is kept as it is, with the variable added over any other value', async () => {
  await withProcessEnv({ CCR_CHILD_TEST: 'not passed' }, async () => {
    assert.deepEqual(lines((await spawned(ENV, [], { env: {} })).out), ['xcrun_nocache=1'], 'an empty environment stays empty but for the variable');
    const env = { A: 'b', xcrun_nocache: '0' };
    const options = { env };
    assert.deepEqual(lines((await spawned(ENV, [], options)).out), ['A=b', 'xcrun_nocache=1']);
    assert.deepEqual(lines((await spawned(ENV, options)).out), ['A=b', 'xcrun_nocache=1'], 'with no argument list');
    assert.deepEqual(options, { env: { A: 'b', xcrun_nocache: '0' } }, 'the caller\'s options and env are not changed');
    assert.equal(options.env, env);
    // The arguments still arrive: env(1) runs what follows, here itself.
    assert.deepEqual(lines((await spawned(ENV, ['C=d', ENV], { env: { A: 'b' } })).out), ['A=b', 'C=d', 'xcrun_nocache=1']);
  });
});

test('execFile, callback form: every shape of its arguments gets the variable', async () => {
  await withProcessEnv({ xcrun_nocache: '0', CCR_CHILD_TEST: 'kept' }, async () => {
    for (const args of [[ENV], [ENV, []], [ENV, [], {}], [ENV, { timeout: 10e3 }], [ENV, [], { timeout: 10e3 }], [ENV, null, undefined]]) {
      const out = await called(...args);
      assert.ok(has(out, 'xcrun_nocache=1'), `execFile(${JSON.stringify(args)}) without the variable`);
      assert.ok(has(out, 'CCR_CHILD_TEST=kept'));
    }
    assert.deepEqual(lines(await called(ENV, [], { env: {} })), ['xcrun_nocache=1']);
    assert.deepEqual(lines(await called(ENV, { env: { A: 'b', xcrun_nocache: '0' } })), ['A=b', 'xcrun_nocache=1']);
    assert.deepEqual(lines(await called(ENV, ['C=d', ENV], { env: { A: 'b' } })), ['A=b', 'C=d', 'xcrun_nocache=1']);
    assert.equal(process.env.xcrun_nocache, '0', 'this process\'s own environment is not changed');
  });
  // The other options still apply: a child killed at its time limit, as node reports it.
  await assert.rejects(called('/bin/sleep', ['30'], { timeout: 200, killSignal: 'SIGKILL', env: {} }), { killed: true, signal: 'SIGKILL' });
  // And it returns the child, as node's does (notify.mjs writes to its stdin).
  const child = execFile('/bin/cat', [], { env: {} }, () => {});
  assert.equal(typeof child.stdin.end, 'function');
  child.stdin.end();
  // A missing callback after the options does not lose them.
  const quiet = execFile(ENV, [], { env: { A: 'b' } }, undefined);
  let out = '';
  quiet.stdout.on('data', c => { out += c; });
  await new Promise(done => quiet.on('close', done));
  assert.deepEqual(lines(out), ['A=b', 'xcrun_nocache=1']);
  assert.deepEqual(lines((await spawned(ENV, [], { env: { A: 'b' } }, null)).out), ['A=b', 'xcrun_nocache=1']);
});

test('execFile, promisified: { stdout, stderr } as node gives them, and the variable in every shape', async () => {
  const run = promisify(execFile);
  await withProcessEnv({ xcrun_nocache: undefined, CCR_CHILD_TEST: 'kept' }, async () => {
    for (const args of [[ENV], [ENV, []], [ENV, [], { timeout: 10e3 }], [ENV, { timeout: 10e3 }]]) {
      const got = await run(...args);
      assert.deepEqual(Object.keys(got).sort(), ['stderr', 'stdout']);
      assert.ok(has(got.stdout, 'xcrun_nocache=1'), `promisified execFile(${JSON.stringify(args)}) without the variable`);
      assert.ok(has(got.stdout, 'CCR_CHILD_TEST=kept'));
    }
  });
  assert.deepEqual(lines((await run(ENV, [], { env: { A: 'b', xcrun_nocache: '0' } })).stdout), ['A=b', 'xcrun_nocache=1']);
  assert.deepEqual(lines((await run(ENV, ['C=d', ENV], { env: {} })).stdout), ['C=d', 'xcrun_nocache=1']);
  // A failed run rejects with the exit code, as node's does.
  await assert.rejects(run('/usr/bin/false', [], { env: {} }), { code: 1 });
  await assert.rejects(run('/no/such/program', []), { code: 'ENOENT' });
});

test('the /usage poll and the plan check start claude with xcrun_nocache=1, updates still off', async () => {
  const base = { PATH: '/usr/bin:/bin', HOME: '/Users/someone', xcrun_nocache: '0', DISABLE_AUTOUPDATER: '0' };
  const calls = [];
  await runUsageCli({ env: base, exec: async (file, args, opts) => { calls.push({ file, opts }); return { stdout: '' }; } });
  await runPlanCli({ env: base, exec: async (file, args, opts) => { calls.push({ file, opts }); return { stdout: '{}' }; } });
  assert.equal(calls.length, 2);
  for (const { file, opts } of calls) {
    assert.equal(file, 'claude');
    assert.deepEqual(opts.env, { PATH: '/usr/bin:/bin', HOME: '/Users/someone', xcrun_nocache: '1', DISABLE_AUTOUPDATER: '1' });
  }
  assert.equal(base.xcrun_nocache, '0', 'the base itself is not changed');
});

test("the #pepper poster gets the short environment and xcrun_nocache=1, nothing else of this service's", async () => {
  const dir = await mkdtemp(join(tmpdir().length <= 60 ? tmpdir() : '/tmp', 'ccr-poster-'));
  try {
    // A stand-in for discord-post that writes down the environment it was given.
    const poster = join(dir, 'poster');
    await writeFile(poster, '#!/bin/sh\n/usr/bin/env > "$1"\n', { mode: 0o700 });
    const seen = async name => lines(await readFile(join(dir, name), 'utf8'));
    await withProcessEnv({
      HOME: '/Users/someone', LANG: 'en_GB.UTF-8', LC_ALL: 'C', CCR_POSTER_TEST: 'not for the poster', NODE_OPTIONS: undefined,
      xcrun_db: '/tmp/forged', xcrun_nocache: '0', DEVELOPER_DIR: '/elsewhere', SDKROOT: '/elsewhere/sdk', TOOLCHAINS: 'x', PYTHONPATH: '/elsewhere/py'
    }, async () => {
      assert.equal(await within(runPoster(poster, [join(dir, 'default')], { input: 'hello' }), 'the poster'), 0);
    });
    const got = await seen('default');
    for (const line of ['xcrun_nocache=1', 'HOME=/Users/someone', 'LANG=en_GB.UTF-8', 'LC_ALL=C', `PATH=${process.env.PATH}`]) assert.ok(got.includes(line), `the poster did not get ${line.split('=')[0]}`);
    // sh adds a few of its own (PWD, SHLVL, _), so the check is for what must not pass.
    assert.deepEqual(got.filter(l => /^(CCR_POSTER_TEST|xcrun_db|DEVELOPER_DIR|SDKROOT|TOOLCHAINS|PYTHONPATH)=/.test(l)), []);
    assert.deepEqual(got.filter(l => l.startsWith('xcrun_nocache=')), ['xcrun_nocache=1']);
    // An environment handed in is used as it is, and still can't turn the cache back on.
    assert.equal(await within(runPoster(poster, [join(dir, 'given')], { input: '', env: { A: 'b', xcrun_nocache: '0' } }), 'the poster'), 0);
    const given = await seen('given');
    assert.ok(given.includes('A=b') && given.includes('xcrun_nocache=1') && !given.some(l => l.startsWith('HOME=')), given.join(' '));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

// The guard for call sites still to come. A file that never names node:child_process
// (or node:cluster, which starts processes through it) can start a program only
// through lib/child-process.mjs, which always adds the variable.
const SKIP_DIRS = new Set(['node_modules', 'dist', 'test', 'tests', '.git', 'todos-history', 'data']);
const SOURCE = /\.(mjs|cjs|js|jsx|ts|tsx)$/;
const STARTS_PROGRAMS = /child_process|node:cluster|['"`]cluster['"`]/;

function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name)) sources(path, out); continue; }
    if (SOURCE.test(name) || (relative(REPO, dir) === 'bin' && !name.includes('.'))) out.push(path);
  }
  return out;
}

test('only lib/child-process.mjs names node:child_process; everything else starts programs through it', () => {
  const naming = [];
  const through = [];
  let read = 0;
  for (const dir of ['server', 'bin', 'mod', 'deploy', join('web', 'src')]) {
    for (const path of sources(join(REPO, dir))) {
      const text = readFileSync(path, 'utf8');
      read += 1;
      if (STARTS_PROGRAMS.test(text)) naming.push(relative(REPO, path));
      if (/from\s+['"][./]+(?:lib\/)?child-process\.mjs['"]/.test(text)) through.push(relative(REPO, path));
    }
  }
  assert.deepEqual(naming, ['server/lib/child-process.mjs'], 'start programs with spawn or execFile from server/lib/child-process.mjs, never node:child_process itself');
  // The scan really reads the tree: the files known to start programs are all seen.
  assert.ok(read > 100, `only ${read} source files read`);
  for (const known of ['server/notify.mjs', 'server/collectors/usage.mjs', 'server/collectors/plan.mjs', 'server/collectors/crons.mjs', 'server/collectors/health.mjs', 'server/collectors/to-push.mjs', 'server/lib/heal-programs.mjs', 'server/lib/jarvis-recover.mjs', 'server/lib/vapid-store.mjs', 'server/lib/chat-verify.mjs', 'server/lib/chat-speech.mjs', 'server/lib/heic-convert.mjs']) {
    assert.ok(through.includes(known), `${known} no longer starts its programs through lib/child-process.mjs, or the scan missed it`);
  }
});

test('the launchd template sets xcrun_nocache=1 for the server itself, beside HOME and PATH', async () => {
  const { stdout } = await promisify(nodeExecFile)('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(REPO, 'deploy', 'control-room.plist.example')], { env: {} });
  const env = JSON.parse(stdout).EnvironmentVariables;
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'PATH', 'xcrun_nocache']);
  assert.equal(env.xcrun_nocache, '1');
});
