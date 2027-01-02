// The fire drill's dark time (lib/drill-gate.mjs, lib/drill-first.mjs; NEXT.md, §191): every way
// a server could stay dark for good, and what stops each. The clocks here are invented, the
// files sit in a temp folder, and the two tests that really wait use a marker of 1.5 seconds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { existsSync, lstatSync, openSync, fstatSync, closeSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkMarker, darkLeft, readMarker, writeMarker, holdDark, markerPath, monoNow, DARK_MS, MAX_DARK_MS, MARKER_MAX_BYTES, SKEW_MS, LOOK_MS, DRILL_MARKER, VERSION } from '../lib/drill-gate.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

guardLivePort(test, assert);
const MIN = 60e3;
const T0 = new Date(2026, 11, 27, 14, 10).getTime(); // local
const M0 = 5_000_000; // the forward clock when the marker was written
const ID = '0123456789abcdef';
const marker = (x = {}) => ({ v: VERSION, id: ID, from: T0, until: T0 + DARK_MS, mono: M0, ...x });
const GATE = fileURLToPath(new URL('../lib/drill-gate.mjs', import.meta.url));

async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'drill-gate-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return { dir, path: join(dir, DRILL_MARKER) };
}
const put = (path, value) => writeFile(path, typeof value === 'string' ? value : JSON.stringify(value), { mode: 0o600 });

// A world with both clocks in hand: `sleep` moves them together, and `during(n)` runs once
// in the nth sleep (a clock set, a file removed, as a person or a fault would).
function world(path, { wall = T0 + 1000, mono = M0 + 1000 } = {}) {
  const w = { wall, mono, sleeps: [], logs: [], hooks: new Map(), removed: 0 };
  w.opts = (x = {}) => ({
    path, wall: () => w.wall, mono: () => w.mono, log: l => w.logs.push(l),
    sleep: ms => { w.sleeps.push(ms); w.wall += ms; w.mono += ms; w.hooks.get(w.sleeps.length)?.(w); },
    ...x
  });
  w.during = (n, fn) => { w.hooks.set(n, fn); return w; };
  return w;
}

test('the constants: eight minutes dark, and no marker is believed past ten', () => {
  assert.equal(DARK_MS, 8 * MIN);
  assert.equal(MAX_DARK_MS, 10 * MIN);
  assert.ok(DARK_MS < MAX_DARK_MS);
  assert.ok(LOOK_MS <= 1000, 'a removed marker ends the dark within a second');
  assert.equal(markerPath('/Users/someone'), '/Users/someone/.local/state/jarvis-os/fire-drill.json');
});

test('a marker is exactly five fields; anything else is none', () => {
  assert.deepEqual(checkMarker(marker()), marker());
  for (const bad of [null, undefined, 'x', 7, [], {}, marker({ v: 2 }), marker({ v: '1' }), marker({ id: 'short' }), marker({ id: ID.toUpperCase() }), marker({ from: '1' }), marker({ from: -1 }), marker({ until: 1.5 }), marker({ mono: null }), marker({ until: Number.MAX_SAFE_INTEGER + 2 }), marker({ extra: 1 }), (({ mono: _mono, ...m }) => m)(marker()), [marker()]]) {
    assert.equal(checkMarker(bad), null, JSON.stringify(bad));
  }
});

test('how long a marker holds: the wall clock and the forward clock, and the shorter wins', () => {
  const m = marker();
  assert.deepEqual(darkLeft(m, T0, M0), { left: DARK_MS, why: null });
  assert.deepEqual(darkLeft(m, T0 + 3 * MIN, M0 + 3 * MIN), { left: 5 * MIN, why: null });
  // Over by the wall clock.
  assert.deepEqual(darkLeft(m, T0 + DARK_MS, M0 + 1), { left: 0, why: 'over' });
  assert.equal(darkLeft(m, T0 + DARK_MS - 1, M0 + DARK_MS - 1).left, 1);
  // The wall clock set back an hour, five minutes in: the forward clock still says five minutes passed.
  assert.deepEqual(darkLeft(m, T0 + 2 * MIN, M0 + 5 * MIN), { left: 3 * MIN, why: null });
  assert.deepEqual(darkLeft(m, T0 + 1, M0 + DARK_MS), { left: 0, why: 'over' }, 'eight minutes by the forward clock end it, whatever the wall says');
  assert.deepEqual(darkLeft(m, T0 - 60 * MIN, M0 + 5 * MIN), { left: 0, why: 'future' }, 'set back past its start: no marker');
  assert.equal(darkLeft(m, T0 - SKEW_MS, M0).why, null);
  assert.equal(darkLeft(m, T0 - SKEW_MS - 1, M0).why, 'future');
  // Set ahead: it ends early.
  assert.deepEqual(darkLeft(m, T0 + 7 * MIN, M0 + 2 * MIN), { left: MIN, why: null });
  // The Mac restarted: its forward clock began again.
  assert.deepEqual(darkLeft(m, T0 + 2 * MIN, 40_000), { left: 0, why: 'restarted' });
  // More than ten minutes is no marker, and so is one that ends before it starts.
  assert.equal(darkLeft(marker({ until: T0 + MAX_DARK_MS }), T0, M0).left, MAX_DARK_MS);
  assert.deepEqual(darkLeft(marker({ until: T0 + MAX_DARK_MS + 1 }), T0, M0), { left: 0, why: 'too-long' });
  assert.deepEqual(darkLeft(marker({ until: T0 + 24 * 60 * MIN }), T0, M0), { left: 0, why: 'too-long' });
  assert.deepEqual(darkLeft(marker({ until: T0 }), T0, M0), { left: 0, why: 'too-long' });
  assert.deepEqual(darkLeft(marker({ until: T0 - 1 }), T0 - 2, M0), { left: 0, why: 'too-long' });
});

test('no clock, however it is set, makes a marker hold for more than ten minutes or past its own length', () => {
  const lengths = [1, MIN, DARK_MS, MAX_DARK_MS];
  const walls = [-24 * 60 * MIN, -MIN, -SKEW_MS, 0, 1, MIN, DARK_MS - 1, DARK_MS, MAX_DARK_MS, 24 * 60 * MIN];
  const monos = [-M0, -1, 0, 1, MIN, DARK_MS - 1, DARK_MS, MAX_DARK_MS + 1, 1e12];
  for (const length of lengths) for (const dw of walls) for (const dm of monos) {
    const { left } = darkLeft(marker({ until: T0 + length }), T0 + dw, M0 + dm);
    assert.ok(left >= 0 && left <= MAX_DARK_MS && left <= length, `${length} ${dw} ${dm}: ${left}`);
    if (dm >= 0) assert.ok(left <= Math.max(0, length - dm), `the forward clock bounds it: ${length} ${dw} ${dm}: ${left}`);
  }
});

test("what is at the marker's place: only a plain file of this user's, short, that reads as a marker", async t => {
  const { dir, path } = await folder(t);
  assert.deepEqual(readMarker(path), { state: 'none' });
  await put(path, marker());
  assert.deepEqual(readMarker(path), { state: 'ok', marker: marker() });
  // Another user's, by the id handed in.
  assert.deepEqual(readMarker(path, { uid: process.getuid() + 1 }), { state: 'odd', why: "another user's file" });
  // One others may write.
  for (const mode of [0o620, 0o602, 0o666]) { await chmod(path, mode); assert.deepEqual(readMarker(path), { state: 'odd', why: 'a file others may write' }, mode.toString(8)); }
  await chmod(path, 0o600);
  // Not JSON, another shape, another version.
  for (const text of ['', '{', 'null', '[]', '"x"', JSON.stringify(marker({ v: 2 })), JSON.stringify({ until: T0 + DARK_MS }), `${JSON.stringify(marker())}x`]) { await put(path, text); assert.deepEqual(readMarker(path), { state: 'odd', why: 'broken' }, text); }
  // Too long, even when its start reads well.
  await put(path, JSON.stringify(marker()) + ' '.repeat(MARKER_MAX_BYTES));
  assert.deepEqual(readMarker(path), { state: 'odd', why: 'too long' });
  await put(path, JSON.stringify(marker()).padEnd(MARKER_MAX_BYTES, ' '));
  assert.equal(readMarker(path).state, 'ok', 'at the limit it still reads');
  // A link, even to a good marker.
  const real = join(dir, 'real.json');
  await put(real, marker());
  await rm(path);
  await symlink(real, path);
  assert.deepEqual(readMarker(path), { state: 'odd', why: 'a link' });
  // A folder.
  await rm(path);
  await mkdir(path);
  assert.deepEqual(readMarker(path), { state: 'odd', why: 'not a file' });
  await rm(path, { recursive: true });
  // A file that can't be opened.
  await put(path, marker());
  await chmod(path, 0o000);
  if (process.getuid() !== 0) assert.deepEqual(readMarker(path), { state: 'odd', why: 'unreadable (EACCES)' });
  await chmod(path, 0o600);
});

test('a FIFO under the name is never waited on', { skip: !existsSync('/usr/bin/mkfifo') }, async t => {
  const { path } = await folder(t);
  execFileSync('/usr/bin/mkfifo', [path]);
  const began = Date.now();
  assert.deepEqual(readMarker(path), { state: 'odd', why: 'not a file' });
  // And one that takes the file's place between the first look and the open: opened without
  // blocking, seen for what it is, never read.
  const fs = { lstatSync: () => ({ isSymbolicLink: () => false, isFile: () => true, uid: process.getuid(), mode: 0o600, size: 10 }), openSync, fstatSync, readSync: () => { throw new Error('read a FIFO'); }, closeSync };
  assert.deepEqual(readMarker(path, { fs }), { state: 'odd', why: 'not a file' });
  assert.ok(Date.now() - began < 1000, 'no wait');
  assert.equal(lstatSync(path).isFIFO(), true);
});

test('the marker is written whole or not at all, for this user alone; what is not a marker is not written', async t => {
  const { dir, path } = await folder(t);
  const prior = process.umask(0o022);
  t.after(() => process.umask(prior));
  assert.deepEqual(writeMarker(path, marker()), marker());
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), marker());
  assert.deepEqual(await readdir(dir), [DRILL_MARKER], 'no temp file left');
  for (const bad of [marker({ until: T0 + MAX_DARK_MS + 1 }), marker({ until: T0 }), marker({ id: 'x' }), { ...marker(), by: 'someone' }, null]) assert.throws(() => writeMarker(path, bad), /not a marker/);
  // A full disk: the write throws, the older file stays as it was, and no temp file is left.
  const full = Object.assign(new Error('no space'), { code: 'ENOSPC' });
  let unlinked = 0;
  assert.throws(() => writeMarker(path, marker({ id: 'f'.repeat(16) }), { fs: { writeFileSync: () => { throw full; }, renameSync: () => { throw new Error('renamed'); }, unlinkSync: () => { unlinked++; } } }), { code: 'ENOSPC' });
  assert.equal(unlinked, 2, 'the temp name is cleared before and after');
  assert.deepEqual(JSON.parse(await readFile(path, 'utf8')), marker());
});

test('dark until the time is up, then the marker goes and the start goes on', async t => {
  const { path } = await folder(t);
  await put(path, marker());
  const w = world(path);
  const r = holdDark(w.opts());
  assert.deepEqual({ held: r.held, id: r.id, from: r.from, until: r.until, ended: r.ended, removed: r.removed }, { held: true, id: ID, from: T0, until: T0 + DARK_MS, ended: 'time', removed: true });
  assert.equal(r.waited, DARK_MS - 1000, 'it had a second behind it when this process looked');
  assert.equal(r.dark, DARK_MS, 'dark from the marker on, that second included');
  assert.equal(w.wall, T0 + DARK_MS);
  assert.equal(r.wokeAt, T0 + DARK_MS);
  assert.ok(w.sleeps.every(ms => ms > 0 && ms <= LOOK_MS), 'in looks of a second at most');
  assert.equal(existsSync(path), false);
  assert.equal(w.logs.length, 2);
  assert.match(w.logs[0], /^drill: dark for 479 s more \(fire drill 0123456789abcdef, until 2026-12-27T/);
  assert.match(w.logs[0], /no port, no socket and nothing sent until then/);
  assert.match(w.logs[1], /^drill: the dark time of drill 0123456789abcdef is over \(its time is up\); marker removed\. Starting now\.$/);
});

test('no marker: nothing waits, nothing is logged', async t => {
  const { path } = await folder(t);
  const w = world(path);
  assert.deepEqual(holdDark(w.opts()), { held: false, found: 'none' });
  assert.deepEqual([w.sleeps.length, w.logs.length], [0, 0]);
  // Nor with no folder at all.
  assert.deepEqual(holdDark(world(join(path, 'nowhere', DRILL_MARKER)).opts()), { held: false, found: 'none' });
});

test('a marker that is too old, too long, from the future or from before a restart of the Mac: ignored, removed, said', async t => {
  const { path } = await folder(t);
  const cases = [
    ['over', marker(), { wall: T0 + DARK_MS + 1, mono: M0 + DARK_MS + 1 }, /its time is over/],
    ['over', marker(), { wall: T0 + 3 * 24 * 60 * MIN, mono: M0 + 3 * 24 * 60 * MIN }, /its time is over/],
    ['too-long', marker({ until: T0 + 60 * MIN }), {}, /more than the 10 minutes/],
    ['future', marker({ from: T0 + 60 * MIN, until: T0 + 68 * MIN }), {}, /starts in the future/],
    ['restarted', marker(), { wall: T0 + 2 * MIN, mono: 30_000 }, /the Mac restarted since/]
  ];
  for (const [why, m, at, words] of cases) {
    await put(path, m);
    const w = world(path, at);
    const r = holdDark(w.opts());
    assert.deepEqual({ held: r.held, found: r.found, why: r.why, removed: r.removed, id: r.id }, { held: false, found: 'spent', why, removed: true, id: ID }, why);
    assert.equal(w.sleeps.length, 0, why);
    assert.equal(existsSync(path), false, why);
    assert.equal(w.logs.length, 1);
    assert.match(w.logs[0], words);
    assert.match(w.logs[0], /removed\. Starting now\.$/);
  }
});

test('a broken marker, a link, a folder, an unreadable file: no drill, and each is said', async t => {
  const { dir, path } = await folder(t);
  await put(path, '{"until": 99999999999999');
  let w = world(path);
  assert.deepEqual(holdDark(w.opts()), { held: false, found: 'odd', why: 'broken', removed: true });
  assert.equal(existsSync(path), false);
  assert.match(w.logs[0], /^drill: what is at the marker's place is no drill \(broken\); removed\. Starting now\.$/);
  // A link is removed itself; what it points at stays.
  const real = join(dir, 'real.json');
  await put(real, marker());
  await symlink(real, path);
  w = world(path);
  assert.deepEqual(holdDark(w.opts()), { held: false, found: 'odd', why: 'a link', removed: true });
  assert.deepEqual([existsSync(real), w.sleeps.length], [true, 0]);
  assert.throws(() => lstatSync(path), { code: 'ENOENT' });
  // A folder can't be removed: left, said, and no drill at this start or any later one.
  await mkdir(path);
  for (let i = 0; i < 2; i++) {
    w = world(path);
    assert.deepEqual(holdDark(w.opts()), { held: false, found: 'odd', why: 'not a file', removed: false });
    assert.match(w.logs[0], /it could not be removed and is ignored at every start\. Starting now\.$/);
    assert.equal(w.sleeps.length, 0);
  }
  await rm(path, { recursive: true });
  // The look itself failing is not dark either.
  w = world(path);
  const r = holdDark(w.opts({ fs: { lstatSync: () => { throw Object.assign(new Error('io'), { code: 'EIO' }); } } }));
  assert.deepEqual(r, { held: false, found: 'odd', why: 'unreadable (EIO)', removed: true });
  w = world(path);
  assert.deepEqual(holdDark(w.opts({ wall: () => { throw new Error('no clock'); } })).held, false);
  await put(path, marker());
  w = world(path);
  assert.deepEqual(holdDark(w.opts({ wall: () => { throw new Error('no clock'); } })), { held: false, found: 'odd', why: 'failed', removed: true });
  assert.match(w.logs[0], /the look at the marker failed \(Error\); not dark\. Starting now\./);
  assert.equal(existsSync(path), false, 'and the marker goes, so it holds nothing later either');
  // A wait that can't be made (the sleep itself throws) is not dark either.
  await put(path, marker());
  w = world(path);
  assert.deepEqual(holdDark(w.opts({ sleep: () => { throw new Error('no sleep'); } })), { held: false, found: 'odd', why: 'failed', removed: true });
  // Even a log and a removal that throw stop nothing.
  await put(path, marker());
  assert.equal(holdDark(w.opts({ wall: () => { throw new Error('no clock'); }, log: () => { throw new Error('no log'); }, remove: () => { throw new Error('no rm'); } })).held, false);
});

test('a clock set back while it is dark stretches nothing; set ahead, it ends early', async t => {
  const { path } = await folder(t);
  await put(path, marker());
  // Set back an hour two minutes in, to before the marker's start.
  let w = world(path).during(120, x => { x.wall -= 60 * MIN; });
  let r = holdDark(w.opts());
  assert.equal(r.ended, 'clock');
  assert.ok(r.waited <= 2 * MIN + LOOK_MS, `ended at the next look: ${r.waited}`);
  // Set back three minutes, and again and again, never past its start: the forward clock ends it on time.
  await put(path, marker());
  w = world(path);
  for (let n = 100; n < 3000; n += 100) w.during(n, x => { x.wall = T0 + 1000; });
  r = holdDark(w.opts());
  assert.equal(r.ended, 'time');
  assert.equal(r.waited, DARK_MS - 1000, 'not a millisecond more than it had left at its first look');
  assert.ok(w.wall < T0 + DARK_MS, 'though the wall clock never reached its end');
  // Set ahead past its end.
  await put(path, marker());
  w = world(path).during(60, x => { x.wall += 30 * MIN; });
  r = holdDark(w.opts());
  assert.equal(r.ended, 'clock');
  assert.ok(r.waited <= MIN + LOOK_MS);
});

test('a kill while it is dark: the next process stays dark until the same end, and a clock set back between the two changes nothing', async t => {
  const { path } = await folder(t);
  await put(path, marker());
  // A killed process does nothing more: it removes no marker and says nothing. Here that is a
  // wait that throws, in a process whose removal does nothing.
  const killed = new Error('killed');
  const dead = { remove: () => {}, log: () => {} };
  // The first process is killed three minutes in.
  const w = world(path).during(180, () => { throw killed; });
  holdDark(w.opts(dead));
  assert.equal(existsSync(path), true, 'the marker is still there for the next process');
  // launchd starts the next one at once.
  let next = world(path, { wall: w.wall, mono: w.mono });
  let r = holdDark(next.opts());
  assert.deepEqual([r.held, r.ended], [true, 'time']);
  assert.equal(next.wall, T0 + DARK_MS, 'the same end');
  assert.equal(r.waited, DARK_MS - 1000 - 180 * 1000);
  // Again, with the wall clock set back five minutes between the kill and the start.
  await put(path, marker());
  next = world(path, { wall: T0 + 1000, mono: M0 + 6 * MIN });
  r = holdDark(next.opts());
  assert.equal(r.waited, 2 * MIN, 'eight minutes after it was written, by the clock that only runs forward');
  // Ten kills in a row, each a little later: the sum never passes the drill's length.
  await put(path, marker());
  let mono = M0, total = 0;
  for (let i = 0; i < 10; i++) {
    const p = world(path, { wall: T0, mono }).during(40, () => { throw killed; });
    holdDark(p.opts(dead));
    total += p.mono - mono;
    mono = p.mono;
  }
  const lastOne = world(path, { wall: T0, mono });
  total += holdDark(lastOne.opts()).waited;
  assert.equal(total, DARK_MS);
});

test('a start under a crash loop: each new process finds the same end, and after it none waits', async t => {
  const { path } = await folder(t);
  await put(path, marker());
  // launchd starts a job that keeps dying again every ten seconds. Each one here dies three
  // seconds into its wait, as a kill would end it: nothing removed, nothing said.
  let waited = 0;
  for (let at = 0; at < 12 * MIN; at += 10e3) {
    let died = false;
    const w = world(path, { wall: T0 + at, mono: M0 + at }).during(3, () => { died = true; throw new Error('killed'); });
    const r = holdDark(w.opts({ log: () => {}, remove: p => { if (!died) execFileSync('/bin/rm', ['-f', p]); } }));
    waited += w.sleeps.reduce((a, b) => a + b, 0);
    assert.equal(r.held, false);
    if (at < DARK_MS - 3000) assert.equal(w.sleeps.length, 3, `still dark at ${at}`);
    if (at >= DARK_MS) assert.equal(w.sleeps.length, 0, `after its end nothing waits (${at})`);
  }
  assert.ok(waited <= DARK_MS && waited > 0);
  assert.equal(existsSync(path), false, 'the first start after its end removed it');
});

test('the marker removed, or changed for another, ends the dark within a look; one that can\'t be removed is ignored afterwards', async t => {
  const { path } = await folder(t);
  await put(path, marker());
  let w = world(path).during(30, () => { execFileSync('/bin/rm', [path]); });
  let r = holdDark(w.opts());
  assert.deepEqual([r.held, r.ended, r.waited], [true, 'gone', 30 * 1000]);
  assert.ok(r.dark >= 30 * 1000 && r.dark < 32 * 1000, 'and that is all the dark there was');
  assert.match(w.logs[1], /is over \(the marker was removed\)/);
  await put(path, marker());
  w = world(path).during(10, () => { execFileSync('/bin/cp', ['/dev/null', path]); });
  assert.equal(holdDark(w.opts()).ended, 'gone');
  await put(path, marker());
  const other = JSON.stringify(marker({ id: 'f'.repeat(16) }));
  const otherFile = `${path}.other`;
  await put(otherFile, other);
  w = world(path).during(10, () => { execFileSync('/bin/cp', [otherFile, path]); });
  r = holdDark(w.opts());
  assert.equal(r.ended, 'gone', 'another drill\'s marker does not carry this wait on');
  assert.ok(r.waited <= 10 * 1000 + LOOK_MS);
  // The disk refuses the removal at the end: said, and at the next start the marker holds nothing.
  await put(path, marker());
  w = world(path);
  r = holdDark(w.opts({ remove: () => { throw Object.assign(new Error('ro'), { code: 'EROFS' }); } }));
  assert.deepEqual([r.held, r.ended, r.removed], [true, 'time', false]);
  assert.match(w.logs[1], /the marker could not be removed, and is ignored from now on\. Starting now\.$/);
  const after = world(path, { wall: w.wall + 5000, mono: w.mono + 5000 });
  const again = holdDark(after.opts({ remove: () => { throw Object.assign(new Error('ro'), { code: 'EROFS' }); } }));
  assert.deepEqual([again.held, again.why, again.removed, after.sleeps.length], [false, 'over', false, 0]);
});

// ---- the real wait, in a process of its own ----

const CHILD = `
import { holdDark } from ${JSON.stringify(GATE)};
const r = holdDark({ path: process.argv[2], log: () => {} });
process.stdout.write('up ' + JSON.stringify({ held: r.held, ended: r.ended ?? null, found: r.found ?? null }) + '\\n');
setTimeout(() => {}, 200);
`;
function child(script, path) {
  const proc = spawn(process.execPath, [script, path], { stdio: ['ignore', 'pipe', 'inherit'] });
  let out = '';
  proc.stdout.on('data', c => { out += c; });
  const done = new Promise(ok => proc.on('exit', (code, signal) => ok({ code, signal, out, at: Date.now() })));
  return { proc, done, out: () => out };
}

test('for real: a process that finds a marker opens nothing until its end, and then goes on', async t => {
  const { dir, path } = await folder(t);
  const script = join(dir, 'child.mjs');
  await writeFile(script, CHILD);
  const from = Date.now();
  writeMarker(path, { v: VERSION, id: ID, from, until: from + 1500, mono: monoNow() });
  const c = child(script, path);
  t.after(() => c.proc.kill('SIGKILL'));
  const r = await c.done;
  assert.equal(r.code, 0);
  assert.equal(r.out, 'up {"held":true,"ended":"time","found":null}\n');
  assert.ok(r.at - from >= 1500, `not before its end: ${r.at - from} ms`);
  assert.ok(r.at - from < 6000, `and soon after it: ${r.at - from} ms`);
  assert.equal(existsSync(path), false);
});

test('for real: a kill while it is dark ends the process at once, and the next one waits out the same end', async t => {
  const { dir, path } = await folder(t);
  const script = join(dir, 'child.mjs');
  await writeFile(script, CHILD);
  const from = Date.now();
  writeMarker(path, { v: VERSION, id: ID, from, until: from + 2500, mono: monoNow() });
  const first = child(script, path);
  t.after(() => first.proc.kill('SIGKILL'));
  await new Promise(ok => { setTimeout(ok, 700); });
  assert.equal(first.out(), '', 'dark: it has said nothing yet');
  first.proc.kill('SIGTERM');
  const killed = await first.done;
  assert.deepEqual([killed.code, killed.signal, killed.out], [null, 'SIGTERM', ''], 'the wait catches no signal: launchd can always end it');
  assert.ok(killed.at - from < 2000, `ended before its time: ${killed.at - from} ms`);
  assert.equal(existsSync(path), true);
  const second = child(script, path);
  t.after(() => second.proc.kill('SIGKILL'));
  const r = await second.done;
  assert.equal(r.out, 'up {"held":true,"ended":"time","found":null}\n');
  assert.ok(r.at - from >= 2500, `the same end, not a new eight minutes: ${r.at - from} ms`);
  assert.ok(r.at - from < 7000, `${r.at - from} ms`);
  assert.equal(existsSync(path), false);
});

// ---- where it stands in the server ----

const read = rel => readFile(new URL(rel, import.meta.url), 'utf8');
const code = src => src.split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n');

test('server.mjs looks at the marker before anything else, and the look loads nothing of the server', async () => {
  const server = code(await read('../server.mjs'));
  const imports = [...server.matchAll(/^import\s[^;]*?from\s+'([^']+)';|^import\s+'([^']+)';/gm)].map(m => m[1] ?? m[2]);
  assert.equal(imports[0], './lib/drill-first.mjs', 'the first import');
  assert.match(server, /^import \{ drillGate \} from '\.\/lib\/drill-first\.mjs';/, 'and the file\'s first statement');
  assert.equal(imports.filter(i => i === './lib/drill-first.mjs').length, 1);
  // The look's own imports run before it: Node's modules only, and the rules' file.
  const first = code(await read('../lib/drill-first.mjs'));
  // Every way a file is loaded: `from '…'`, and a bare `import '…'`.
  const loads = src => [...src.matchAll(/\bfrom\s+['"]([^'"]+)['"]|\bimport\s+['"]([^'"]+)['"]/g)].map(m => m[1] ?? m[2]);
  assert.deepEqual(loads(first), ['./drill-gate.mjs']);
  assert.match(first, /export const drillGate = holdDark\(\{ path: markerPath\(\) \}\);/);
  const gate = code(await read('../lib/drill-gate.mjs'));
  const gateImports = loads(gate);
  assert.ok(gateImports.length >= 3 && gateImports.every(i => i.startsWith('node:')), gateImports.join());
  assert.equal((gate.match(/\bimport\b/g) ?? []).length, gateImports.length, 'and no import of another shape');
  assert.doesNotMatch(gate, /\bawait\b|setTimeout|setInterval|process\.on\(|import\(/, 'nothing in it waits on the event loop, catches a signal or loads more');
  assert.doesNotMatch(first, /\bawait\b|import\(/);
});

test('the drill gets what the first import found, the chat\'s own Face ID and devices, and only its route starts one', async () => {
  const server = code(await read('../server.mjs'));
  assert.match(server, /const drill = createDrill\(\{ store: drillFile, markerPath: drillMarkerPath\(\), gate: drillGate, startedAt: STARTED_AT, checks: drillChecks, tell: fields => events\.drill\(fields\),/);
  assert.match(server, /const drillRoutes = createDrillRoutes\(\{ drill, stepUp, devices: chatDevices,/);
  assert.match(server, /switches: switchRoutes, drill: drillRoutes, updates: updatesRoutes, machineAsks,/);
  assert.match(server, /launchd: \(\) => process\.ppid === 1 && drillOwnLabel !== null && process\.env\.XPC_SERVICE_NAME === drillOwnLabel,/, 'only launchd\'s own job goes dark: nothing else would start it again');
  assert.match(server, /cards: \(\) => Math\.max\(chatStore\.openPermissions\(\)\.length, approvalWaitsNow\(Date\.now\(\)\)\.length\),/);
  assert.match(server, /sending: \(\) => openWrites\.count\(\),/);
  assert.match(server, /busy: \(\) => push\.sendingNow\(\) \|\| process\.getActiveResourcesInfo\(\)/, 'nor while a notification is on its way out');
  assert.match(server, /delivered: seq => chatStore\.deliveredSeq >= seq,/);
  assert.equal([...server.matchAll(/\bdrill\.(\w+)\(/g)].map(m => m[1]).sort().join(), 'busy,busy,load,pass,results', 'server.mjs itself only loads it, lets it look, asks whether one is under way (for a timed update, and for a release) and reads the results (for "Discord: what is left")');
  // Ultron's M1: its return must never be the first start of a landed change.
  assert.match(server, /update: \(\) => restartLoop\.landed\(\),\n    lookUpdate: \(\) => restartLoop\.lookLanded\(\),/);
  // The chat's router hands the drill's paths the same checks as a switch's.
  const routes = code(await read('../lib/chat-routes.mjs'));
  assert.match(routes, /if \(drill\?\.owns\(path\)\) return await drill\.handle\(req, res, path, \{ requireDevice, requireLogin, notifyHosts \}\);/);
  // Nothing but the route calls start: not the events, not a socket, not a Shortcut.
  const lib = new URL('../lib/', import.meta.url);
  const callers = [];
  for (const name of await readdir(lib)) {
    if (!name.endsWith('.mjs')) continue;
    const src = code(await readFile(new URL(name, lib), 'utf8'));
    if (/\bdrill\.start\(/.test(src)) callers.push(name);
    if (!name.startsWith('drill') && name !== 'chat-routes.mjs') assert.doesNotMatch(src, /from '\.\/drill(-routes)?\.mjs'/, `${name} has no business with the drill`);
  }
  assert.deepEqual(callers, ['drill-routes.mjs']);
});
