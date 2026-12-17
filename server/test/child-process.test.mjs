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
// Since board 6deb4fa8 (Ultron's M1, 12-03) the wrapper also refuses a program named
// by anything but its absolute path, `claude` alone excepted, and node's call shapes
// it can't read the way node does; both are held further down.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile as nodeExecFile } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { join, dirname, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { spawn, execFile, noCacheEnv, checkProgram, BY_NAME, XCRUN_NOCACHE } from '../lib/child-process.mjs';
import { runPoster } from '../notify.mjs';
import { runUsageCli } from '../collectors/usage.mjs';
import { runPlanCli } from '../collectors/plan.mjs';
import { xcrunShims } from './helpers/clt.mjs';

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
    assert.deepEqual(opts.env, {
      PATH: '/Library/Developer/CommandLineTools/usr/bin:/usr/bin:/bin', HOME: '/Users/someone', xcrun_nocache: '1', DISABLE_AUTOUPDATER: '1',
      SDKROOT: '/Library/Developer/CommandLineTools/SDKs/MacOSX.sdk'
    }, 'and the Command Line Tools ahead of /usr/bin, with SDKROOT (lib/claude-env.mjs, board 792b32ca)');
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

// ---- every program by its absolute path, `claude` alone excepted (board 6deb4fa8) ----
//
// The service's PATH starts with folders this user can write (~/.local/bin,
// /opt/homebrew/bin), so a bare name runs whatever was planted there first. Two things
// hold it: the wrapper refuses any other name before a child starts (checked here for
// every call shape), and the scan below finds a bare name written at a call site, so it
// fails in the tests even on a path no test runs.
const refused = { code: 'ERR_PROGRAM_NOT_ABSOLUTE' };
const NOT_ABSOLUTE = ['security', 'launchctl', 'plutil', 'env', 'bin/env', './env', '../env', '~/env', '', ' /usr/bin/env', 'Claude', 'claude ', 'claude\0', './claude', 'claude/x'];

test('checkProgram: an absolute path or exactly "claude"; anything else refused', () => {
  assert.equal(BY_NAME, 'claude');
  for (const ok of ['/usr/bin/env', '/bin/launchctl', '/usr/bin/security', '/usr/bin/plutil', '/no/such/program', 'claude']) assert.doesNotThrow(() => checkProgram(ok), ok);
  for (const bad of NOT_ABSOLUTE) assert.throws(() => checkProgram(bad), { ...refused, name: 'TypeError' }, JSON.stringify(bad));
  // A file that is no string is node's to refuse, in its own words.
  for (const odd of [undefined, null, 7, ['/usr/bin/env']]) assert.doesNotThrow(() => checkProgram(odd));
});

test('spawn and execFile refuse a bare program name in every call shape, before any child starts', async () => {
  const run = promisify(execFile);
  for (const bad of NOT_ABSOLUTE) {
    for (const rest of [[], [[]], [['-h']], [{ env: {} }], [[], { env: {} }]]) {
      assert.throws(() => spawn(bad, ...rest), refused, `spawn(${JSON.stringify(bad)})`);
      assert.throws(() => execFile(bad, ...rest, () => assert.fail('a refused call never calls back')), refused, `execFile(${JSON.stringify(bad)})`);
      assert.throws(() => execFile(bad, ...rest), refused);
      // The promisified form rejects, as node's does on arguments it refuses.
      let promise;
      assert.doesNotThrow(() => { promise = run(bad, ...rest); });
      await assert.rejects(promise, refused);
    }
  }
  // node's own refusal of a file that is no string still comes first and unchanged.
  assert.throws(() => spawn(7), { code: 'ERR_INVALID_ARG_TYPE' });
  await assert.rejects(run(null, []), { code: 'ERR_INVALID_ARG_TYPE' });
});

// ---- node's call shapes, refused as node refuses them (Ultron's low, 12-03) ----

test('a string where the argument list goes is refused, as node refuses it, not read as options', async () => {
  const run = promisify(execFile);
  for (const args of ['-h', 'A=b /usr/bin/env', 7, true]) {
    assert.throws(() => spawn(ENV, args), { code: 'ERR_INVALID_ARG_TYPE', name: 'TypeError', message: /"args"/ }, `spawn(ENV, ${JSON.stringify(args)})`);
    assert.throws(() => execFile(ENV, args, () => {}), { code: 'ERR_INVALID_ARG_TYPE', message: /"args"/ });
    await assert.rejects(run(ENV, args), { code: 'ERR_INVALID_ARG_TYPE', message: /"args"/ });
  }
  // A function where the list goes is node's callback for execFile, an error for spawn.
  assert.throws(() => spawn(ENV, () => {}), { code: 'ERR_INVALID_ARG_TYPE' });
  assert.ok(has(await called(ENV, { env: { A: 'b' } }), 'A=b'), 'options where the list goes still work');
});

test('options that are not a plain object are refused, not copied into something else', async () => {
  const run = promisify(execFile);
  class Options { constructor() { this.env = { A: 'b' }; } }
  const odd = [new Options(), new Map([['env', { A: 'b' }]]), [], 'timeout', 7, true, new Date(0)];
  for (const options of odd) {
    assert.throws(() => spawn(ENV, [], options), { code: 'ERR_INVALID_ARG_TYPE', message: /"options"/ }, String(options?.constructor?.name ?? typeof options));
    assert.throws(() => execFile(ENV, [], options, () => {}), { code: 'ERR_INVALID_ARG_TYPE', message: /"options"/ });
    await assert.rejects(run(ENV, [], options), { code: 'ERR_INVALID_ARG_TYPE', message: /"options"/ });
  }
  // Plain ones pass: a literal, one with no prototype, a frozen one.
  const bare = Object.assign(Object.create(null), { env: { A: 'b' } });
  assert.deepEqual(lines(await called(ENV, [], bare)), ['A=b', 'xcrun_nocache=1']);
  assert.deepEqual(lines(await called(ENV, [], Object.freeze({ env: { C: 'd' } }))), ['C=d', 'xcrun_nocache=1']);
  // A callback that is not a function is refused too: node's own check, reached because
  // the wrapper passes it on where node looks for it.
  for (const cb of ['x', 7, {}]) assert.throws(() => execFile(ENV, [], {}, cb), { code: 'ERR_INVALID_ARG_TYPE', message: /"callback"/ });
});

// Board 01c73164 (Ultron's low, 12-03): a shell would read the command line itself and
// find names through PATH, so the absolute path would no longer say what runs.
test('a shell option is refused in every form, before any child starts; false or unset runs with no shell', async () => {
  const run = promisify(execFile);
  const ECHO = '/bin/echo';
  // A shell would expand this; with none, echo prints it as it is.
  const word = '$HOME';
  for (const shell of [true, '/bin/sh', '/bin/zsh', 1, 'true', {}]) {
    const options = { shell };
    assert.throws(() => spawn(ECHO, [word], options), { code: 'ERR_SHELL_REFUSED' }, JSON.stringify(shell));
    assert.throws(() => spawn(ECHO, options), { code: 'ERR_SHELL_REFUSED' }, 'options where the list goes');
    assert.throws(() => execFile(ECHO, [word], options, () => assert.fail('no child')), { code: 'ERR_SHELL_REFUSED' });
    await assert.rejects(run(ECHO, [word], options), { code: 'ERR_SHELL_REFUSED' });
  }
  // The message names the value's type, never a long string.
  assert.throws(() => spawn(ECHO, [], { shell: true }), { message: /without a shell.*type boolean/ });
  // A shell node would not act on (false, or a falsy value node takes: node's own test),
  // or none at all, starts the program itself. (A falsy number node refuses itself.)
  for (const options of [{ shell: false }, { shell: undefined }, { shell: '' }, { shell: null }, {}, undefined, null]) {
    assert.equal((await run(ECHO, [word], options)).stdout, `${word}\n`, JSON.stringify(options));
  }
  // A shell on the prototype is refused when options are given. With none, node 26
  // itself ignores it (it copies options onto a null prototype): checked here so a node
  // that reads it again shows up.
  Object.prototype.shell = true;
  try {
    assert.throws(() => spawn(ECHO, [word], {}), { code: 'ERR_SHELL_REFUSED' });
    assert.equal((await run(ECHO, [word])).stdout, `${word}\n`);
    assert.equal((await spawned(ECHO, [word])).out, `${word}\n`);
  } finally {
    delete Object.prototype.shell;
  }
});

// The guard for call sites still to come. A file that never names node:child_process
// (or node:cluster, which starts processes through it) can start a program only
// through lib/child-process.mjs, which always adds the variable. Folders are skipped
// only at their known paths (Ultron's low, 12-03), so a `test` or `data` folder made
// anywhere else is still read; node_modules and .git are never ours.
const SKIP_PATHS = new Set(['server/test', 'server/data', 'server/todos-history', 'server/node_modules', 'mod/tests', 'mod/node_modules']);
const SKIP_ANYWHERE = new Set(['.git', 'node_modules']);
const SOURCE = /\.(mjs|cjs|mts|cts|js|jsx|ts|tsx)$/;
const STARTS_PROGRAMS = /child_process|node:cluster|['"`]cluster['"`]/;
// What reaches a process without that module: the raw bindings, execve (replaces this
// process), dlopen (a native addon); and getBuiltinModule given anything but a plain
// quoted name, which could build 'child_process' at run time. Dot and quoted-bracket
// forms; this is a review aid for code written here, not a wall against hostile code.
const RAW_PROCESS = /\bprocess\s*(?:\.\s*|\[\s*['"`])(?:binding|_linkedBinding|execve|dlopen)\b/;
const BUILT_NAME = /\bgetBuiltinModule\s*\((?!\s*(['"])[\w:/.-]*\1\s*\))/;
// The same through the module loaders (board 01c73164, Ultron's low of 12-03): an
// import() given anything but one plain quoted name (`import('child_' + 'process')`,
// `import(name)`, a template), and createRequire in any form, since the require it makes
// takes a name built at run time. An empty `import()` (as prose in a comment says it)
// and `import.meta` are not calls with a name.
const BUILT_IMPORT = /\bimport\s*\((?!\s*\))(?!\s*(['"])[\w:/.@-]*\1\s*\))/;
const CREATE_REQUIRE = /\bcreateRequire\b/;

function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const st = statSync(path);
    if (st.isDirectory()) { if (!SKIP_ANYWHERE.has(name) && !SKIP_PATHS.has(relative(REPO, path))) sources(path, out); continue; }
    if (SOURCE.test(name) || (relative(REPO, dir) === 'bin' && !name.includes('.'))) out.push(path);
  }
  return out;
}
const ROOTS = ['server', 'bin', 'mod', 'deploy', join('web', 'src')];
const allSources = () => ROOTS.flatMap(dir => sources(join(REPO, dir)));
const WRAPPER_IMPORT = /from\s+['"][./]+(?:lib\/)?child-process\.mjs['"]/;

test('the scan reads .mts and .cts, skips test and data folders only at their known paths, and knows the raw process forms', () => {
  for (const name of ['a.mjs', 'a.cjs', 'a.mts', 'a.cts', 'a.js', 'a.jsx', 'a.ts', 'a.tsx']) assert.ok(SOURCE.test(name), name);
  for (const name of ['a.json', 'a.md', 'a.mjs.bak', 'a.d']) assert.ok(!SOURCE.test(name), name);
  for (const known of SKIP_PATHS) assert.ok(!['test', 'tests', 'data'].includes(known), `${known} is a path, not a bare name`);
  for (const src of ['process.binding("spawn_sync")', 'process . execve(x)', "process['dlopen'](m, f)", 'process._linkedBinding("x")', 'globalThis.process.binding(n)']) assert.ok(RAW_PROCESS.test(src), src);
  for (const src of ['process.env.binding', 'process.execPath', 'processes.binding(x)', 'process.exitCode']) assert.ok(!RAW_PROCESS.test(src), src);
  for (const src of ["process.getBuiltinModule('child_' + 'process')", 'process.getBuiltinModule(name)', 'getBuiltinModule(`node:${m}`)', 'getBuiltinModule(`node:fs`)', 'getBuiltinModule( x )']) assert.ok(BUILT_NAME.test(src), src);
  for (const src of ["process.getBuiltinModule('node:fs')", 'getBuiltinModule("path")', "getBuiltinModule( 'node:fs/promises' )"]) assert.ok(!BUILT_NAME.test(src), src);
  for (const src of ["await import('child_' + 'process')", 'import(name)', 'import(`node:${m}`)', 'import(`./lib/x.mjs`)', 'import( x )', "import('node:fs', { with: {} })", "import ('a' + b)", 'import(\n  name\n)']) assert.ok(BUILT_IMPORT.test(src), src);
  for (const src of ["await import('./lib/chat-speech.mjs')", "import('node:readline/promises')", 'import( "@scope/pkg" )', 'a dynamic `import()` in a try/catch', 'import.meta.url', "import { x } from 'y'", 'reimport(x)']) assert.ok(!BUILT_IMPORT.test(src), src);
  for (const src of ["createRequire(import.meta.url)('child_' + 'process')", "import { createRequire } from 'node:module'", 'module.createRequire(p)']) assert.ok(CREATE_REQUIRE.test(src), src);
  for (const src of ['require("x")', 'createRequired', 'notcreateRequire']) assert.ok(!CREATE_REQUIRE.test(src), src);
});

test('only lib/child-process.mjs names node:child_process; everything else starts programs through it', () => {
  const naming = [];
  const raw = [];
  const through = [];
  const seen = new Set();
  for (const path of allSources()) {
    const text = readFileSync(path, 'utf8');
    const rel = relative(REPO, path);
    seen.add(rel);
    if (STARTS_PROGRAMS.test(text)) naming.push(rel);
    if (RAW_PROCESS.test(text) || BUILT_NAME.test(text) || BUILT_IMPORT.test(text) || CREATE_REQUIRE.test(text)) raw.push(rel);
    if (WRAPPER_IMPORT.test(text)) through.push(rel);
  }
  assert.deepEqual(naming, ['server/lib/child-process.mjs'], 'start programs with spawn or execFile from server/lib/child-process.mjs, never node:child_process itself');
  assert.deepEqual(raw, [], 'no process.binding, execve, dlopen, createRequire, or getBuiltinModule or import() of a run-time name outside the tests');
  // The scan really reads the tree: every root, and the files known to start programs.
  assert.ok(seen.size > 100, `only ${seen.size} source files read`);
  // (deploy/ holds Python and a plist today: scanned, nothing to read.)
  for (const root of ['server/', 'bin/', 'mod/', 'web/src/']) assert.ok([...seen].some(p => p.startsWith(root)), `nothing read under ${root}`);
  assert.ok(![...seen].some(p => p.startsWith('server/test/') || p.startsWith('mod/tests/')), 'the tests are skipped');
  for (const known of ['server/notify.mjs', 'server/collectors/usage.mjs', 'server/collectors/plan.mjs', 'server/collectors/crons.mjs', 'server/collectors/health.mjs', 'server/collectors/to-push.mjs', 'server/lib/heal-programs.mjs', 'server/lib/jarvis-recover.mjs', 'server/lib/vapid-store.mjs', 'server/lib/chat-verify.mjs', 'server/lib/chat-speech.mjs', 'server/lib/heic-convert.mjs']) {
    assert.ok(through.includes(known), `${known} no longer starts its programs through lib/child-process.mjs, or the scan missed it`);
  }
});

// A program named at a call site in a file that starts programs: a quoted name, or a
// constant whose value is a quoted string, as a call's first argument. Constants are
// looked up across the server's sources (`const NAME = '...'`, exported or not); a
// name defined twice is checked under every value it has.
const QUOTED_FIRST = /\b([A-Za-z_$][\w$]*)\(\s*(['"`])([^'"`\n]*)\2\s*,\s*\[/g;
const CONST_FIRST = /\b([A-Za-z_$][\w$]*)\(\s*([A-Z][A-Z0-9_]*)\s*,/g;
const STRING_CONST = /\bconst\s+([A-Z][A-Z0-9_]*)\s*=\s*(['"])([^'"\n]*)\2\s*;/g;

function programNames() {
  const consts = new Map();
  const files = allSources().map(path => ({ rel: relative(REPO, path), text: readFileSync(path, 'utf8') }));
  for (const { text } of files) {
    for (const [, name, , value] of text.matchAll(STRING_CONST)) consts.set(name, [...(consts.get(name) ?? []), value]);
  }
  const named = [];
  for (const { rel, text } of files.filter(f => WRAPPER_IMPORT.test(f.text) || f.rel === 'server/lib/child-process.mjs')) {
    for (const [, callee, , value] of text.matchAll(QUOTED_FIRST)) named.push({ rel, callee, value, how: 'quoted' });
    for (const [, callee, name] of text.matchAll(CONST_FIRST)) {
      for (const value of consts.get(name) ?? []) named.push({ rel, callee, value, how: name });
    }
  }
  return named;
}

test('every program a file names at a call site is an absolute path, or exactly claude', () => {
  const named = programNames();
  const bare = named.filter(n => n.value !== BY_NAME && !isAbsolute(n.value));
  assert.deepEqual(bare.map(n => `${n.rel}: ${n.callee}(${n.how === 'quoted' ? JSON.stringify(n.value) : `${n.how} = ${JSON.stringify(n.value)}`}, …)`), [],
    'name the program by its absolute path (the PATH starts with folders this user can write)');
  // The scan sees the call sites it is for: the three of board 6deb4fa8, by constant
  // now, the two claude launches, and ones named in place.
  const has = (rel, value) => named.some(n => n.rel === rel && n.value === value);
  assert.ok(has('server/notify.mjs', '/usr/bin/security'), 'notify.mjs\'s Keychain read');
  assert.ok(has('server/collectors/crons.mjs', '/bin/launchctl'), 'crons.mjs\'s launchctl list');
  assert.ok(has('server/collectors/crons.mjs', '/usr/bin/plutil'), 'crons.mjs\'s plutil');
  assert.ok(has('server/collectors/usage.mjs', 'claude') && has('server/collectors/plan.mjs', 'claude'), 'the two claude launches');
  assert.ok(has('server/collectors/health.mjs', '/bin/ps') && has('server/collectors/health.mjs', '/Library/Developer/CommandLineTools/usr/bin/python3'), 'health.mjs\'s ps and python3');
  assert.ok(has('server/lib/vapid-store.mjs', '/usr/bin/security'), 'vapid-store\'s security');
});

// None of them is one of xcrun's /usr/bin shims (board 26f83e22, 12-16): with
// xcrun_nocache=1 a shim skips its cache read but still writes to the per-user cache,
// about 250 bytes on every run, so a shim started on a timer grows it without end.
test('no program a file names at a call site is one of xcrun\'s /usr/bin shims', () => {
  const shims = new Set(xcrunShims().map(name => `/usr/bin/${name}`));
  const named = programNames();
  assert.deepEqual(named.filter(n => shims.has(n.value)).map(n => `${n.rel}: ${n.callee}(${JSON.stringify(n.value)}, …)`), [],
    'name the Command Line Tools\' binary (lib/program-check.mjs PYTHON, lib/claude-env.mjs CLT_BIN)');
  for (const name of ['git', 'python3']) assert.ok(shims.has(`/usr/bin/${name}`), name);
});

test('the scan for bare names catches one, quoted or through a constant', () => {
  const bareQuoted = "const { stdout } = await exec('security', [\n  'find-generic-password'\n]);";
  assert.deepEqual([...bareQuoted.matchAll(QUOTED_FIRST)].map(m => m[3]), ['security']);
  const bareConst = "const TOOL = 'plutil';\nawait exec(TOOL, ['-p', path]);";
  assert.deepEqual([...bareConst.matchAll(STRING_CONST)].map(m => [m[1], m[3]]), [['TOOL', 'plutil']]);
  assert.deepEqual([...bareConst.matchAll(CONST_FIRST)].map(m => m[2]), ['TOOL']);
  assert.ok(!isAbsolute('plutil') && isAbsolute('/usr/bin/plutil'));
});

// NODE_OPTIONS pinned empty (board 8eade32a, after machine-setup's f1b9c37c): a `launchctl
// setenv NODE_OPTIONS` (a preload `--require`, say) reaches every job launchd starts after
// it, and launchd applies the plist's own values over the domain's, so an empty one here
// keeps it from node. The installed copy (machine-setup) pins it the same way.
test('the launchd template sets xcrun_nocache=1 for the server itself and pins NODE_OPTIONS empty, beside HOME and PATH', async () => {
  const { stdout } = await promisify(nodeExecFile)('/usr/bin/plutil', ['-convert', 'json', '-o', '-', join(REPO, 'deploy', 'control-room.plist.example')], { env: {} });
  const job = JSON.parse(stdout);
  const env = job.EnvironmentVariables;
  assert.deepEqual(Object.keys(env).sort(), ['HOME', 'NODE_OPTIONS', 'PATH', 'xcrun_nocache']);
  assert.equal(env.xcrun_nocache, '1');
  assert.equal(env.NODE_OPTIONS, '');
  assert.equal(job.ProgramArguments[0], '/opt/homebrew/bin/node', 'the job runs node, so the pin is the one that matters');
});
