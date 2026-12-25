// A `claude` run is never cut off (lib/let-finish.mjs, board 20d5f287): one ended while it
// renews the shared sign-in can sign every `claude` on the machine out. The `claude` here is
// a shell script in a folder of the test's own, put first on PATH; no real one ever runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runUsageCli, USAGE_TIMEOUT_MS } from '../collectors/usage.mjs';
import { createLetFinish } from '../lib/let-finish.mjs';

const LIB = fileURLToPath(new URL('../lib/let-finish.mjs', import.meta.url));
// On a busy machine the script may still be on its first line when a short limit is up, so
// nothing here counts on a time: each step waits for what it needs to see (the start line, the
// finished file). The long times below are only how long a broken one is waited for.
const wait = ms => new Promise(done => setTimeout(done, ms));
async function until(check, ms = 20e3) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(20)) if (await check()) return true;
  return false;
}
const lines = async path => (await readFile(path, 'utf8').catch(() => '')).split('\n').length - 1;

// `body` runs after the script has said it started, as run number $n; `first`, before that.
// Any signal it can see is written down.
async function fake(t, body, first = '') {
  const dir = await mkdtemp(join(tmpdir(), 'ccr-fin-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  await writeFile(join(dir, 'claude'), `#!/bin/sh
for s in HUP INT TERM; do trap "echo $s >> '${dir}/signals'" $s; done
${first.replaceAll('DIR', dir)}
n=$(($(cat '${dir}/starts' 2>/dev/null | wc -l) + 1))
echo start >> '${dir}/starts'
${body.replaceAll('DIR', dir)}
`, { mode: 0o700 });
  const starts = () => lines(join(dir, 'starts'));
  return {
    dir,
    env: { PATH: `${dir}:/usr/bin:/bin`, HOME: dir },
    has: name => existsSync(join(dir, name)),
    starts,
    started: n => until(async () => await starts() === n)
  };
}
// Goes on until the test says so, or for a minute, so that a failed test leaves nothing behind.
const upTo = name => `i=0; while [ ! -e 'DIR/${name}' ] && [ $i -lt 1200 ]; do sleep 0.05; i=$((i+1)); done`;
const GO = upTo('go');
const opts = (f, more = {}) => ({ timeout: 30e3, maxBuffer: 1e6, env: f.env, ...more });
// Runs it until one is let start: the last one has written its end, but may not be gone yet.
async function next(run, f) {
  let out = null;
  assert.ok(await until(async () => { try { out = await run('claude', [], opts(f)); return true; } catch { return false; } }));
  return out;
}

test('a run over its limit is a failure, gets no signal, and finishes by itself', async t => {
  const f = await fake(t, `${GO}\necho late\necho done > 'DIR/finished'`);
  await assert.rejects(createLetFinish()('claude', [], opts(f, { timeout: 100 })), /^Error: claude was not done after 0\.1 s; it is left to finish by itself$/);
  assert.ok(await f.started(1));
  assert.equal(f.has('finished'), false, 'still going, on its own');
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await until(() => f.has('finished')), 'it got to its end');
  assert.equal(f.has('signals'), false, 'and was never signalled');
});

test('no second run starts while the first goes on, and one does after it', async t => {
  const f = await fake(t, `${GO}\necho hello`);
  const run = createLetFinish();
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /not done/);
  assert.ok(await f.started(1));
  for (let i = 0; i < 3; i++) await assert.rejects(run('claude', [], opts(f)), /^Error: the last claude is still running after 0 min \(pid \d+\), so no other was started; one more is tried beside it after 30 min$/);
  assert.equal(await f.starts(), 1);
  await writeFile(join(f.dir, 'go'), '');
  assert.equal((await next(run, f)).stdout, 'hello\n', 'its own answer, not the late one');
  assert.equal(await f.starts(), 2);
});

test('one that is slow to get going counts from the moment it was started, not from its first line', async t => {
  const f = await fake(t, 'echo "answer $n"', upTo('open'));
  const run = createLetFinish();
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /left to finish by itself/);
  await assert.rejects(run('claude', [], opts(f)), /still running after 0 min \(pid \d+\), so no other was started/);
  assert.equal(await f.starts(), 0, 'neither had got that far');
  await writeFile(join(f.dir, 'open'), '');
  assert.ok(await f.started(1), 'the first goes on to its end');
  assert.equal((await next(run, f)).stdout, 'answer 2\n', 'and then the next one starts');
  assert.equal(f.has('signals'), false);
});

// The runs with these numbers, by the order they started in, hang until 'go' is there; the others answer.
const TURNS = hung => `case $n in ${hung}) ${GO}; echo done >> 'DIR/finished'; exit 0;; esac\necho "answer $n"`;
const bothFinished = f => until(async () => await lines(join(f.dir, 'finished')) === 2);

test('one that hangs stops the caller for half an hour, not for good: then one runs beside it', async t => {
  const f = await fake(t, TURNS('1|5'));
  let at = 0;
  const run = createLetFinish({ now: () => at });
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /not done/);
  assert.ok(await f.started(1));
  at = 30 * 60e3 - 1;
  await assert.rejects(run('claude', [], opts(f)), /still running after 30 min/);
  at = 30 * 60e3;
  assert.equal((await run('claude', [], opts(f))).stdout, 'answer 2\n');
  at += 5 * 60e3;
  assert.equal((await run('claude', [], opts(f))).stdout, 'answer 3\n', 'and the next one, five minutes later');
  assert.deepEqual((await Promise.allSettled([run('claude', [], opts(f)), run('claude', [], opts(f))])).map(r => r.status), ['fulfilled', 'rejected'], 'never two beside it');
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /not done/);
  await assert.rejects(run('claude', [], opts(f)), /^Error: 2 claude runs have not ended/, 'the first is still counted after others ended');
  assert.ok(await f.started(5));
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await bothFinished(f));
  assert.equal(f.has('signals'), false);
});

test('at most two are left behind, however long: past that it refuses, says what to do, and starts one once one ends', async t => {
  const f = await fake(t, TURNS('1|2'));
  let at = 0;
  const run = createLetFinish({ now: () => at });
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /not done/);
  assert.ok(await f.started(1));
  at = 31 * 60e3;
  await assert.rejects(run('claude', [], opts(f, { timeout: 100 })), /not done/);
  assert.ok(await f.started(2));
  for (const hours of [1, 2, 30 * 24]) {
    at = hours * 3600e3;
    await assert.rejects(run('claude', [], opts(f)), err => new RegExp(`^2 claude runs have not ended \\(pid \\d+ for ${hours * 60} min, pid \\d+ for ${hours * 60 - 31} min\\), so no other starts until one does\\. Restart the JarvisOS server to try again; don't end them, since that can sign every claude out$`).test(err.message) && err.message.length < 300);
  }
  assert.equal(await f.starts(), 2);
  await writeFile(join(f.dir, 'go'), '');
  assert.equal((await next(run, f)).stdout, 'answer 3\n');
  assert.ok(await bothFinished(f));
  assert.equal(f.has('signals'), false);
});

// The files have no name, so their sizes are asked of the run itself, by its own stdout and
// stderr. After each 20,000 bytes to either it waits (20 seconds in all) until both are under
// the limit again; so it needs three emptyings of each to get to its last character.
const SIZE = fd => `$(/usr/bin/stat -f %z <&${fd})`;
const PRINTS = `${GO}
exec 3<&1 4<&2
i=0
for round in 1 2 3; do
  head -c 20000 /dev/zero; head -c 20000 /dev/zero >&2
  while [ ${SIZE(3)} -gt 4096 -o ${SIZE(4)} -gt 4096 ] && [ $i -lt 400 ]; do sleep 0.05; i=$((i+1)); done
done
printf x; printf x >&2
echo "${SIZE(3)} ${SIZE(4)}" > 'DIR/sizes'
echo done > 'DIR/finished'`;
test('a run that prints without end is emptied again and again, on time or left behind, and is an error at its end', async t => {
  const f = await fake(t, PRINTS);
  const run = createLetFinish({ checkMs: 50 });
  // Not always 1: a write goes in pieces (16 KB, then the rest), and one emptied between two
  // keeps the last piece, which is under the limit and so stays.
  const small = async () => {
    const sizes = (await readFile(join(f.dir, 'sizes'), 'utf8')).trim().split(' ').map(Number);
    assert.equal(sizes.length, 2);
    assert.ok(sizes.every(n => n >= 1 && n <= 4096 + 1), `both were kept under the limit, not tens of KB, nor a hole of that size: ${sizes}`);
  };
  await writeFile(join(f.dir, 'go'), '');
  await assert.rejects(run('claude', [], opts(f, { maxBuffer: 4096 })), /printed more than 4096 bytes/);
  await small();
  assert.equal(f.has('signals'), false);
  // Past its limit, the same: the caller has its answer before the first byte, and the file is
  // still watched.
  for (const name of ['go', 'finished', 'sizes']) await rm(join(f.dir, name));
  await assert.rejects(run('claude', [], opts(f, { timeout: 100, maxBuffer: 4096 })), /not done/);
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await until(() => f.has('finished'), 40e3));
  await small();
  assert.equal(f.has('signals'), false);
});

test('two calls at once start one run', async t => {
  const f = await fake(t, 'echo one');
  const run = createLetFinish();
  const [first, second] = await Promise.allSettled([run('claude', [], opts(f)), run('claude', [], opts(f))]);
  assert.equal(first.value.stdout, 'one\n');
  assert.match(second.reason.message, /still running/);
  assert.equal(await f.starts(), 1);
});

test('the /usage poll goes through it: over two minutes is a failed poll, and the next one waits', async t => {
  assert.equal(USAGE_TIMEOUT_MS, 120_000, 'over well before the next poll, five minutes after this one');
  const f = await fake(t, `${GO}\necho done > 'DIR/finished'`);
  await assert.rejects(runUsageCli({ env: f.env, timeoutMs: 100 }), /left to finish by itself/);
  await assert.rejects(runUsageCli({ env: f.env, timeoutMs: 100 }), /so no other was started/);
  assert.ok(await f.started(1));
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await until(() => f.has('finished')));
  assert.equal(f.has('signals'), false);
});

// launchd, at a restart of the server: the server is ended, then whatever is left of its
// process group. The fake must be out of that group, and its output must need no reader.
test('a restart of the server neither waits for a run nor ends it', async t => {
  const f = await fake(t, `${GO}\necho after\necho after >&2\necho done > 'DIR/finished'`);
  await writeFile(join(f.dir, 'server.mjs'), `
import { createLetFinish } from ${JSON.stringify(pathToFileURL(LIB).href)};
createLetFinish()('claude', [], { timeout: 60e3, maxBuffer: 1e6, env: ${JSON.stringify(f.env)} }).catch(() => {});
setInterval(() => {}, 1000);
`);
  const server = spawn(process.execPath, [join(f.dir, 'server.mjs')], { detached: true, stdio: 'ignore' });
  const gone = new Promise(done => server.on('exit', (code, signal) => done(signal)));
  assert.ok(await f.started(1));
  process.kill(-server.pid, 'SIGTERM');
  assert.equal(await gone, 'SIGTERM');
  assert.equal(f.has('finished'), false, 'the server is gone while the run goes on');
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await until(() => f.has('finished')), 'and gets to its end');
  assert.equal(f.has('signals'), false);
});

test('a server with nothing else to do is not kept up by a run left to finish', async t => {
  const f = await fake(t, `${GO}\necho done > 'DIR/finished'`);
  await writeFile(join(f.dir, 'short.mjs'), `
import { createLetFinish } from ${JSON.stringify(pathToFileURL(LIB).href)};
createLetFinish()('claude', [], { timeout: 100, maxBuffer: 1e6, env: ${JSON.stringify(f.env)} }).catch(() => {});
`);
  const short = spawn(process.execPath, [join(f.dir, 'short.mjs')], { stdio: 'ignore' });
  let code = null;
  short.on('exit', c => { code = c; });
  assert.ok(await until(() => code !== null), 'it ended');
  assert.equal(code, 0);
  assert.equal(f.has('finished'), false, 'while the run still went on');
  await writeFile(join(f.dir, 'go'), '');
  assert.ok(await until(() => f.has('finished')));
});

test('it answers as execFile does: the output, a bad exit with its words, a program that is not there', async t => {
  const good = await fake(t, 'printf "%s|" "$@"\necho aside >&2');
  assert.deepEqual(await createLetFinish()('claude', ['-p', 'a b'], opts(good)), { stdout: '-p|a b|' });
  const bad = await fake(t, 'echo half\necho why >&2\nexit 7');
  const run = createLetFinish();
  await assert.rejects(run('claude', ['-p'], opts(bad)), err => err.code === 7 && err.signal === null && err.message === 'Command failed: claude -p (exit 7)\nwhy\n');
  await assert.rejects(run('claude', [], opts(bad)), { code: 7 }, 'and the next run starts');
  assert.equal(await bad.starts(), 2);
  await rm(join(bad.dir, 'claude'));
  const none = { ...opts(bad), env: { PATH: bad.dir } };
  await assert.rejects(run('claude', [], none), { code: 'ENOENT' });
  await assert.rejects(run('claude', [], none), { code: 'ENOENT' }, 'not "still running"');
  await assert.rejects(run('tool', [], none), { code: 'ERR_PROGRAM_NOT_ABSOLUTE' });
});

test('too much output is an error, and the run is still not cut off', async t => {
  const f = await fake(t, "head -c 5000 /dev/zero\necho done > 'DIR/finished'");
  await assert.rejects(createLetFinish()('claude', [], opts(f, { maxBuffer: 4096 })), /printed more than 4096 bytes/);
  assert.ok(f.has('finished'));
});

test('stdin is empty, not a terminal and not left open, and no output file is left behind', async t => {
  const f = await fake(t, "cat\n/bin/ls 'DIR/tmp'\necho end");
  // A temp folder of its own: in the shared one, other runs' files come and go.
  const tmp = join(f.dir, 'tmp');
  await mkdir(tmp);
  const was = process.env.TMPDIR;
  t.after(() => { if (was === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = was; });
  process.env.TMPDIR = tmp;
  assert.equal(tmpdir(), tmp);
  assert.equal((await createLetFinish()('claude', [], opts(f))).stdout, 'end\n', 'nor is there one while it runs');
  assert.deepEqual(await readdir(tmp), []);
});
