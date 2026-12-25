// The yes behind "Let updates in until 7 AM" (lib/updates-yes.mjs; NEXT §196): one night, and off
// at every doubt. Each file here is in a scratch folder; every id is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir, chmod, symlink, link, mkdir, unlink } from 'node:fs/promises';
import { writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUpdatesYes, endOf, offeredAt, yesOf, goingOf, readYesFile, YES_FILE, YES_VERSION, YES_WORDS, YES_MAX_BYTES, END_WHY, OPENS_HOUR, ENDS_HOUR, CLOCK_BACK_MS } from '../lib/updates-yes.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const EVE = new Date(2026, 11, 23, 22, 10).getTime(); // local
const SEVEN = new Date(2026, 11, 24, 7, 0).getTime();
const PHONE = 'phone-0001';

async function setup(t, { at = EVE } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'updates-yes-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const env = { dir, path: join(dir, YES_FILE), clock: { t: at }, may: true, logs: [], changes: [], n: 0 };
  env.make = () => createUpdatesYes({
    path: env.path, now: () => env.clock.t, log: l => env.logs.push(l), newId: () => String(++env.n).padStart(16, '0'),
    approver: id => { if (env.may === 'throws') throw new Error('x'); return id === PHONE ? env.may : false; },
    onChange: y => { env.changes.push(y.ended === null ? 'given' : y.ended.why); }
  });
  env.yes = env.make();
  env.yes.load();
  env.given = async () => { const r = await env.yes.grant({ device: PHONE, until: endOf(env.clock.t) }); assert.equal(r.ok, true, JSON.stringify(r)); return r.yes; };
  env.file = async () => JSON.parse(await readFile(env.path, 'utf8'));
  return env;
}

test('its night: from 5 PM on, always to the next 7 AM, across midnight and a clock change', () => {
  assert.deepEqual([OPENS_HOUR, ENDS_HOUR], [17, 7]);
  assert.equal(endOf(EVE), SEVEN);
  assert.equal(endOf(new Date(2026, 11, 24, 0, 5).getTime()), SEVEN);
  assert.equal(endOf(SEVEN - 1), SEVEN);
  assert.equal(endOf(SEVEN), new Date(2026, 11, 25, 7, 0).getTime());
  assert.equal(new Date(endOf(new Date(2026, 9, 31, 22, 0).getTime())).getHours(), 7);
  assert.equal(new Date(endOf(new Date(2027, 2, 13, 22, 0).getTime())).getHours(), 7);
  for (const [h, m, want] of [[16, 59, false], [17, 0, true], [23, 59, true], [0, 0, true], [6, 59, true], [7, 0, false], [12, 0, false]]) assert.equal(offeredAt(new Date(2026, 11, 23, h, m).getTime()), want, `${h}:${m}`);
});

test('with no file it is off; a grant is on until 7, on disk as this user\'s alone, and once', async t => {
  const env = await setup(t);
  assert.equal(env.yes.look(), 'off');
  assert.equal(env.yes.current(), null);
  const y = await env.given();
  assert.equal(env.yes.look(), 'on');
  assert.deepEqual(await env.file(), { v: 2, id: y.id, device: PHONE, at: EVE, until: SEVEN, ended: null, going: null });
  assert.deepEqual(await readdir(env.dir), [YES_FILE], 'no temp file left');
  const again = await env.yes.grant({ device: PHONE, until: SEVEN });
  assert.deepEqual([again.status, again.error], [409, YES_WORDS.on]);
  env.clock.t = SEVEN - 1;
  assert.equal(env.yes.look(), 'on');
  env.clock.t = SEVEN;
  assert.equal(env.yes.look(), 'off');
  await env.yes.end('time');
  assert.deepEqual((await env.file()).ended, { at: SEVEN, why: 'time' });
  env.clock.t = SEVEN + 20 * HOUR;
  assert.equal(env.yes.look(), 'off', 'the next night it is still off');
  assert.deepEqual(env.changes, ['given', 'time']);
});

test('a grant outside its hours, for another end, or that cannot be saved changes nothing', async t => {
  const env = await setup(t, { at: new Date(2026, 11, 23, 12, 0).getTime() });
  assert.deepEqual([(await env.yes.grant({ device: PHONE, until: SEVEN })).code], ['hours']);
  env.clock.t = EVE;
  for (const until of [SEVEN + 1, SEVEN + 24 * HOUR, undefined, null, String(SEVEN), Infinity]) assert.equal((await env.yes.grant({ device: PHONE, until })).code, 'stale', String(until));
  for (const device of [undefined, '', 'a b', '../x', 7]) assert.equal((await env.yes.grant({ device, until: SEVEN })).ok, false);
  await mkdir(env.path);
  const r = await env.yes.grant({ device: PHONE, until: SEVEN });
  assert.deepEqual([r.status, r.error], [507, YES_WORDS.unsaved]);
  assert.equal(env.yes.look(), 'off');
  assert.deepEqual(env.changes, []);
});

test('the next process finds it on, and finds an ended one ended', async t => {
  const env = await setup(t);
  await env.given();
  let next = env.make();
  next.load();
  assert.equal(next.look(), 'on');
  assert.equal((await next.stop({ id: 'ffffffffffffffff' })).status, 409, 'another yes than the one shown');
  assert.equal(next.look(), 'on');
  assert.deepEqual(await next.stop({ id: next.current().id }), { ok: true });
  assert.equal(next.look(), 'off');
  assert.equal((await next.stop({ id: next.current().id })).code, 'none');
  assert.equal(env.yes.look(), 'off', 'and the first process, should it still be there, finds that too');
  next = env.make();
  assert.equal(next.load().ended.why, 'owner');
  assert.equal(next.look(), 'off');
});

test('a file that is unreadable, odd or from another night is off, and never on again by itself', async t => {
  const env = await setup(t);
  const good = { v: 2, id: '0123456789abcdef', device: PHONE, at: EVE, until: SEVEN, ended: null, going: null };
  assert.deepEqual(yesOf(good), good);
  // The witness (12-25): none, or exactly an update's ref and time and whether a start took it.
  // A file from before there was one (v 1, without the field) is a yes with none.
  const going = { ref: 'f'.repeat(16), at: EVE + MIN, taken: false };
  assert.deepEqual([yesOf({ ...good, going }), yesOf({ ...good, going: { ...going, taken: true } }).going], [{ ...good, going }, { ...going, taken: true }]);
  const { going: none, ...old } = good;
  assert.deepEqual([none, yesOf({ ...old, v: 1 }), YES_VERSION], [null, good, 2]);
  assert.deepEqual([goingOf(null), goingOf(going), goingOf(undefined), goingOf({ ...going, x: 1 })], [null, going, undefined, undefined]);
  const DAY = 24 * HOUR;
  const bad = {
    'not JSON': '{', empty: '', 'a list': [], 'null': null,
    'no version': { ...good, v: undefined }, 'another version': { ...good, v: 3 }, 'a field more': { ...good, x: 1 },
    'no ended': { v: 2, id: good.id, device: PHONE, at: EVE, until: SEVEN, going: null },
    'no witness field': old, 'the version before with a witness': { ...good, v: 1 }, 'the version before with a field more': { ...old, v: 1, x: 1 }, 'a version before that': { ...old, v: 0 },
    'a witness that is true': { ...good, going: true }, 'an empty witness': { ...good, going: {} }, 'a witness with an odd ref': { ...good, going: { ...going, ref: 'x' } },
    'a witness with no time': { ...good, going: { ...going, at: 0 } }, 'a witness taken as a word': { ...good, going: { ...going, taken: 'no' } },
    'a witness with a field more': { ...good, going: { ...going, yes: good.id } }, 'a witness with a field less': { ...good, going: { ref: going.ref, at: going.at } },
    'a longer end': { ...good, until: SEVEN + DAY }, 'an end off by a minute': { ...good, until: SEVEN + MIN }, 'no end': { ...good, until: null },
    'given at noon': { ...good, at: new Date(2026, 11, 23, 12, 0).getTime() }, 'a time that is text': { ...good, at: String(EVE) },
    'an odd id': { ...good, id: 'x' }, 'an odd device': { ...good, device: 'a/b' },
    'an odd end': { ...good, ended: true }, 'an end for no known reason': { ...good, ended: { at: EVE, why: 'toString' } }, 'ended before it began': { ...good, ended: { at: EVE - 1, why: 'time' } },
    'too long': `${JSON.stringify(good)}${' '.repeat(YES_MAX_BYTES)}`
  };
  for (const [what, v] of Object.entries(bad)) {
    await writeFile(env.path, typeof v === 'string' ? v : JSON.stringify(v), { mode: 0o600 });
    const y = env.make();
    assert.equal(y.load(), null, what);
    assert.equal(y.look(), 'off', what);
  }
  assert.ok(env.logs.some(l => /counts for nothing \(not what this server writes there\), so updates wait for a tap/.test(l)));
  // Yesterday's, whole and never closed: over by its own time.
  await writeFile(env.path, JSON.stringify({ ...good, at: EVE - DAY, until: SEVEN - DAY }), { mode: 0o600 });
  let y = env.make();
  y.load();
  assert.equal(y.look(), 'off');
  assert.equal(y.current().ended.why, 'time');
  await y.end('time');
  // Tomorrow's (the clock went back since).
  await writeFile(env.path, JSON.stringify({ ...good, at: EVE + DAY, until: SEVEN + DAY }), { mode: 0o600 });
  y = env.make();
  y.load();
  assert.equal(y.look(), 'off');
  assert.equal(y.current().ended.why, 'clock');
});

test('a clock set back ends it, however little at a time; one put right by a few minutes does not', async t => {
  const env = await setup(t);
  await env.given();
  env.clock.t = SEVEN - 10 * MIN;
  assert.equal(env.yes.look(), 'on');
  env.clock.t -= CLOCK_BACK_MS;
  assert.equal(env.yes.look(), 'on', 'five minutes');
  env.clock.t -= 1;
  assert.equal(env.yes.look(), 'off', 'and one more step counts from the latest time seen');
  assert.equal(env.yes.current().ended.why, 'clock');
  env.clock.t = SEVEN - 5 * MIN;
  assert.equal(env.yes.look(), 'off', 'put right again, it stays over');
  // A later yes is not held to the times of the one before.
  await env.yes.end('clock');
  env.clock.t = EVE;
  await env.given();
  assert.equal(env.yes.look(), 'on');
});

test('a link, a second name, a file others may write, a folder: off', async t => {
  const env = await setup(t);
  const text = JSON.stringify({ v: 1, id: '0123456789abcdef', device: PHONE, at: EVE, until: SEVEN, ended: null });
  const other = join(env.dir, 'other.json');
  const look = () => { const y = env.make(); y.load(); return [y.look(), readYesFile(env.path).state]; };
  await writeFile(env.path, text, { mode: 0o600 });
  assert.deepEqual(look(), ['on', 'read']);
  assert.equal(readYesFile(env.path, { uid: process.getuid() + 1 }).state, 'odd');
  await link(env.path, other);
  assert.deepEqual(look(), ['off', 'odd']);
  await unlink(env.path);
  await symlink(other, env.path);
  assert.deepEqual(look(), ['off', 'odd']);
  await unlink(env.path);
  await writeFile(env.path, text, { mode: 0o600 });
  await chmod(env.path, 0o620);
  assert.deepEqual(look(), ['off', 'odd']);
  await unlink(env.path);
  await mkdir(env.path);
  assert.deepEqual(look(), ['off', 'odd']);
});

// The witness is written while the server runs, and the rename of that write runs beside the
// looks. A look that opened the file a moment before its replacement saw a file with no name
// left, which read as odd and ended the yes; found 12-25 by a test that failed one run in four.
test('a file replaced between the open and the look at it is read again, not taken for a spoilt one; and only a few times', async t => {
  const env = await setup(t);
  const y = await env.given();
  const text = await readFile(env.path, 'utf8');
  let n = 0;
  const swap = times => () => { if (n++ >= times) return; writeFileSync(`${env.path}.new`, text, { mode: 0o600 }); renameSync(`${env.path}.new`, env.path); };
  assert.deepEqual([readYesFile(env.path, { afterOpen: swap(1) }).state, n], ['read', 2], 'once: read again');
  n = 0;
  assert.deepEqual([readYesFile(env.path, { afterOpen: swap(3) }).yes.id, n], [y.id, 4]);
  n = 0;
  assert.deepEqual([readYesFile(env.path, { afterOpen: swap(9) }), n], [{ state: 'odd', why: 'replaced while it was read', yes: null }, 4], 'never for ever');
  // Taken away, and nothing put there: gone, as before.
  assert.equal(readYesFile(env.path, { afterOpen: () => { try { unlinkSync(env.path); } catch { /* gone */ } } }).state, 'none');
  assert.equal(env.yes.look(), 'off');
  assert.equal(env.yes.current().ended.why, 'file');
});

test('the witness: written beside the yes and read back; one that cannot be written says so; an end that comes in during the write stays an end', async t => {
  const env = await setup(t);
  t.after(() => chmod(env.dir, 0o700).catch(() => {}));
  const y = await env.given();
  const going = { ref: 'f'.repeat(16), at: EVE + MIN, taken: false };
  assert.equal(await env.yes.mark(going), true);
  assert.deepEqual([(await env.file()).going, env.yes.current().going, env.yes.look()], [going, going, 'on']);
  // The next process reads it with the yes.
  const next = env.make();
  assert.deepEqual(next.load().going, going);
  assert.equal(await env.yes.mark({ ...going, taken: true }), true);
  assert.equal((await env.file()).going.taken, true);
  assert.equal(await env.yes.mark(null), true);
  assert.deepEqual([(await env.file()).going, env.yes.current().going], [null, null]);
  // What is no witness is refused, and nothing is written.
  const before = await readFile(env.path, 'utf8');
  for (const bad of [undefined, {}, [], 'x', { ...going, ref: 'x' }, { ...going, at: 0 }, { ...going, taken: 1 }, { ...going, more: 1 }]) assert.equal(await env.yes.mark(bad), false, JSON.stringify(bad));
  assert.equal(await readFile(env.path, 'utf8'), before);
  // A folder that takes no file: false, said once in the log, and what this process goes by is unchanged.
  await chmod(env.dir, 0o500);
  assert.equal(await env.yes.mark(going), false);
  await chmod(env.dir, 0o700);
  assert.deepEqual([env.yes.current().going, (await env.file()).going, env.logs.filter(l => /the update under way could not be noted beside the yes \(EACCES\)/.test(l)).length], [null, null, 1]);
  assert.equal(env.yes.look(), 'on', 'whoever asked ends it (lib/heal-restart.mjs)');
  // An end that comes in while the witness is being written stays: the yes is not back on.
  const m = env.yes.mark(going);
  await Promise.resolve(); await Promise.resolve();
  const e = env.yes.end('owner');
  assert.deepEqual([await m, await e], [true, true]);
  assert.deepEqual([env.yes.look(), env.yes.current().ended.why, (await env.file()).ended.why, env.yes.current().id], ['off', 'owner', 'owner', y.id]);
  // And with no yes on there is nothing to write it beside.
  const ended = await readFile(env.path, 'utf8');
  assert.equal(await env.yes.mark(going), true);
  assert.equal(await readFile(env.path, 'utf8'), ended);
});

test('while it is on, the file gone, replaced, ended or spoilt ends it for good', async t => {
  const env = await setup(t);
  const cases = {
    gone: () => unlink(env.path),
    'another yes': async y => writeFile(env.path, JSON.stringify({ ...y, id: 'ffffffffffffffff' })),
    'another device': async y => writeFile(env.path, JSON.stringify({ ...y, device: 'other-0001' })),
    'given at another time': async y => writeFile(env.path, JSON.stringify({ ...y, at: y.at + 1 })),
    ended: async y => writeFile(env.path, JSON.stringify({ ...y, ended: { at: y.at, why: 'owner' } })),
    spoilt: () => writeFile(env.path, '?')
  };
  for (const [what, spoil] of Object.entries(cases)) {
    const y = await env.given();
    await spoil(y);
    assert.equal(env.yes.look(), 'off', what);
    assert.equal(env.yes.current().ended.why, 'file', what);
    await env.yes.end('file');
    await writeFile(env.path, JSON.stringify(y));
    assert.equal(env.yes.look(), 'off', `${what}: put back, it stays over`);
  }
});

test('the device that gave it: revoked or no approver ends it; not known yet only waits', async t => {
  const env = await setup(t);
  await env.given();
  env.may = null;
  assert.equal(env.yes.look(), 'wait');
  env.may = true;
  assert.equal(env.yes.look(), 'on');
  for (const v of [false, undefined, 'yes', 'throws']) {
    env.may = v;
    assert.equal(env.yes.look(), 'off', String(v));
    assert.equal(env.yes.current().ended.why, 'device');
    env.may = true;
    assert.equal(env.yes.look(), 'off', 'it does not come back');
    await env.yes.end('device');
    await env.given();
  }
});

test('an end that cannot be written takes the file away; one that can do neither is off here and tried again', async t => {
  const env = await setup(t);
  const y = await env.given();
  // A folder that takes no new name: neither the write nor the removal works.
  await chmod(env.dir, 0o500);
  const r = await env.yes.stop({ id: y.id });
  assert.deepEqual(r, { ok: true, note: YES_WORDS.offUnsaved });
  assert.equal(env.yes.look(), 'off');
  assert.equal((await env.file()).ended, null, 'the disk still says on');
  await chmod(env.dir, 0o700);
  assert.equal(env.yes.look(), 'off');
  await env.yes.stop({ id: y.id });
  await env.yes.grant({ device: 'a b', until: SEVEN }); // behind the write in the queue
  assert.equal((await env.file()).ended.why, 'owner', 'the next look wrote it');
});

test('every way one ends has words, and what is given and ended is told once each', async t => {
  const env = await setup(t);
  for (const why of Object.keys(END_WHY)) {
    await env.given();
    await env.yes.end(why);
    await env.yes.end('owner');
    env.yes.look();
  }
  assert.deepEqual(env.changes, Object.keys(END_WHY).flatMap(w => ['given', w]));
});
