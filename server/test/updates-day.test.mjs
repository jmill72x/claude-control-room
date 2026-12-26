// The yes behind "Updates go in by themselves, 7 AM to 11 PM" (lib/updates-day.mjs;
// docs/readme/updates-go-in-by-themselves-by-day.md): what it is, its hours, everything that ends
// it, and that only its row in Switches gives one, with Face ID. Each file here is in a scratch
// folder; every id, device and host is invented; nothing listens but a scratch server on a free
// port. What the loop does with it is test/heal-day.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir, chmod, symlink, link, mkdir, unlink, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { authenticator, enrol, HOST, PAGE } from './helpers/passkey.mjs';
import { createChatRoutes } from '../lib/chat-routes.mjs';
import { createStepUp } from '../lib/stepup.mjs';
import { createUpdatesDay, dayOf, dayTurn, inDayHours, startKind, DAY_FILE, DAY_VERSION, DAY_FROM_HOUR, DAY_UNTIL_HOUR, DAY_ROW, DAY_END_WHY, DAY_START_WHY, DAY_WORDS } from '../lib/updates-day.mjs';
import { createUpdatesYes, readYesFile, goingOf, endOf, END_WHY, YES_FILE, YES_MAX_BYTES, CLOCK_BACK_MS } from '../lib/updates-yes.mjs';
import { createUpdatesRoutes } from '../lib/updates-routes.mjs';
import { createSwitches, rowOf, SWITCH_ROWS, OWN_ROWS, SWITCHES_FILE } from '../lib/switches.mjs';
import { createSwitchRoutes } from '../lib/switches-routes.mjs';
import { DISCORD_SWITCH_NAME } from '../lib/discord-switch.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY_MS = 24 * HOUR;
const NOON = new Date(2026, 11, 23, 12, 10).getTime(); // local
const PHONE = 'phone-0001';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

async function setup(t, { at = NOON } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'updates-day-'));
  t.after(async () => { await chmod(dir, 0o700).catch(() => {}); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  const env = { dir, path: join(dir, DAY_FILE), clock: { t: at }, may: true, give: null, logs: [], changes: [], n: 0 };
  env.make = () => createUpdatesDay({
    path: env.path, now: () => env.clock.t, log: l => env.logs.push(l), newId: () => String(++env.n).padStart(16, '0'),
    approver: id => { if (env.may === 'throws') throw new Error('x'); return id === PHONE ? env.may : false; },
    mayGive: () => { if (env.give === 'throws') throw new Error('x'); return env.give; },
    onChange: y => { env.changes.push(y.ended === null ? 'given' : y.ended.why); }
  });
  env.day = env.make();
  env.day.load();
  env.given = async () => { const r = await env.day.grant({ device: PHONE }); assert.equal(r.ok, true, JSON.stringify(r)); return r.yes; };
  env.file = async () => JSON.parse(await readFile(env.path, 'utf8'));
  return env;
}
const flush = () => new Promise(r => setTimeout(r, 5));

// ---- its hours ----

test('its hours: 7 AM up to 11 PM, to the millisecond, and when they next turn', () => {
  assert.deepEqual([DAY_FROM_HOUR, DAY_UNTIL_HOUR], [7, 23]);
  const at = (h, m = 0, s = 0, ms = 0, d = 23) => new Date(2026, 11, d, h, m, s, ms).getTime();
  for (const [t, on] of [[at(6, 59, 59, 999), false], [at(7), true], [at(12), true], [at(22, 59, 59, 999), true], [at(23), false], [at(23, 30), false], [at(0), false], [at(3), false]]) assert.equal(inDayHours(t), on, new Date(t).toString());
  assert.deepEqual(dayTurn(at(6, 59)), { on: false, next: at(7), from: at(0) });
  assert.deepEqual(dayTurn(at(7)), { on: true, next: at(23), from: at(0) });
  assert.deepEqual(dayTurn(at(22, 59)), { on: true, next: at(23), from: at(0) });
  assert.deepEqual(dayTurn(at(23)), { on: false, next: at(7, 0, 0, 0, 24), from: at(0) });
  assert.deepEqual(dayTurn(at(0, 0, 0, 0, 24)), { on: false, next: at(7, 0, 0, 0, 24), from: at(0, 0, 0, 0, 24) });
});

test('the hours are this Mac\'s own, in two time zones, and on the days the clocks change', () => {
  const was = process.env.TZ;
  try {
    for (const [zone, utc, on, next] of [
      ['America/New_York', '2031-06-11T10:59:59Z', false, '2031-06-11T11:00:00Z'], ['America/New_York', '2031-06-11T11:00:00Z', true, '2031-06-12T03:00:00Z'],
      ['America/New_York', '2031-06-12T02:59:59Z', true, '2031-06-12T03:00:00Z'], ['America/New_York', '2031-06-12T03:00:00Z', false, '2031-06-12T11:00:00Z'],
      ['Asia/Tokyo', '2031-06-10T21:59:59Z', false, '2031-06-10T22:00:00Z'], ['Asia/Tokyo', '2031-06-10T22:00:00Z', true, '2031-06-11T14:00:00Z'],
      ['Asia/Tokyo', '2031-06-11T13:59:59Z', true, '2031-06-11T14:00:00Z'], ['Asia/Tokyo', '2031-06-11T14:00:00Z', false, '2031-06-11T22:00:00Z'],
      // Back an hour on 2 November (1 AM comes twice): 7 AM is 12:00Z that day, and the day is 25 hours long.
      ['America/New_York', '2031-11-02T05:30:00Z', false, '2031-11-02T12:00:00Z'], ['America/New_York', '2031-11-02T06:30:00Z', false, '2031-11-02T12:00:00Z'],
      ['America/New_York', '2031-11-02T11:59:59Z', false, '2031-11-02T12:00:00Z'], ['America/New_York', '2031-11-02T12:00:00Z', true, '2031-11-03T04:00:00Z'],
      ['America/New_York', '2031-11-02T02:59:59Z', true, '2031-11-02T03:00:00Z'], ['America/New_York', '2031-11-02T03:00:00Z', false, '2031-11-02T12:00:00Z'],
      // On an hour on 9 March (2 AM never comes): 7 AM is 11:00Z that day.
      ['America/New_York', '2031-03-09T06:59:59Z', false, '2031-03-09T11:00:00Z'], ['America/New_York', '2031-03-09T10:59:59Z', false, '2031-03-09T11:00:00Z'],
      ['America/New_York', '2031-03-09T11:00:00Z', true, '2031-03-10T03:00:00Z'], ['America/New_York', '2031-03-10T02:59:59Z', true, '2031-03-10T03:00:00Z'],
      ['America/New_York', '2031-03-10T03:00:00Z', false, '2031-03-10T11:00:00Z']
    ]) {
      process.env.TZ = zone;
      const t = Date.parse(utc);
      assert.equal(inDayHours(t), on, `${zone} ${utc}`);
      assert.deepEqual([dayTurn(t).on, new Date(dayTurn(t).next).toISOString()], [on, new Date(Date.parse(next)).toISOString()], `${zone} ${utc}`);
    }
    // The day's beginning, for "went in today", on the 25-hour day.
    process.env.TZ = 'America/New_York';
    assert.equal(new Date(dayTurn(Date.parse('2031-11-02T20:00:00Z')).from).toISOString(), '2031-11-02T04:00:00.000Z');
    assert.equal(new Date(dayTurn(Date.parse('2031-11-02T20:00:00Z') + DAY_MS).from).toISOString(), '2031-11-03T05:00:00.000Z');
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

// ---- what one is, and what ends it ----

test('with no file it is off; given, it is on in its hours and rests outside them, on disk as this user\'s alone', async t => {
  const env = await setup(t);
  assert.deepEqual([env.day.look(), env.day.current(), env.day.row.read()], ['off', null, { value: 'off', at: null }]);
  const y = await env.given();
  assert.deepEqual(y, { v: 2, id: '0000000000000001', device: PHONE, at: NOON, ended: null, going: null });
  assert.deepEqual(await env.file(), y);
  assert.equal((await stat(env.path)).mode & 0o777, 0o600);
  assert.deepEqual(await readdir(env.dir), [DAY_FILE], 'and nothing beside it');
  assert.deepEqual([env.day.look(), env.day.row.read()], ['on', { value: 'on', at: NOON }]);
  await flush();
  assert.deepEqual(env.changes, ['given']);
  // Its hours, day after day, with nothing renewing it.
  for (const [d, h, m, want] of [[23, 22, 59, 'on'], [23, 23, 0, 'rest'], [24, 6, 59, 'rest'], [24, 7, 0, 'on'], [24, 23, 0, 'rest'], [30, 12, 0, 'on']]) {
    env.clock.t = new Date(2026, 11, d, h, m).getTime();
    assert.equal(env.day.look(), want, `${d} ${h}:${m}`);
    assert.equal(env.day.row.read().value, 'on', 'the row says on at night too: it stands');
  }
  assert.deepEqual(await env.file(), y, 'the file never changed');
  // Given twice: refused, and the first stands.
  const twice = await env.day.grant({ device: PHONE });
  assert.deepEqual([twice.ok, twice.status, twice.error], [false, 409, DAY_WORDS.on]);
  // The next process finds it, and finds an ended one ended.
  const next = env.make();
  assert.deepEqual(next.load(), y);
  assert.equal(next.look(), 'on');
  await env.day.end('trouble');
  const after = env.make();
  assert.equal(after.load().ended.why, 'trouble');
  assert.deepEqual([after.look(), after.row.read().value], ['off', 'off']);
});

test('it can be given at night, and counts from 7', async t => {
  const env = await setup(t, { at: new Date(2026, 11, 23, 23, 40).getTime() });
  await env.given();
  assert.deepEqual([env.day.look(), env.day.row.read().value], ['rest', 'on']);
  env.clock.t = new Date(2026, 11, 24, 7, 0).getTime();
  assert.equal(env.day.look(), 'on');
});

test('none is given while the loop says no, to a device with no id, or when it cannot be saved', async t => {
  const env = await setup(t);
  for (const [give, code] of [['trouble', 'trouble'], ['going', 'going'], ['unready', 'unready'], ['anything', 'unready'], [undefined, 'unready'], ['throws', 'unready']]) {
    env.give = give;
    const r = await env.day.grant({ device: PHONE });
    assert.deepEqual([r.ok, r.status, r.code, r.error], [false, 409, code, DAY_WORDS[code]], String(give));
  }
  // The default, with no loop wired at all, is no.
  const bare = createUpdatesDay({ path: env.path, now: () => env.clock.t, log: () => {} });
  assert.equal((await bare.grant({ device: PHONE })).code, 'unready');
  env.give = null;
  for (const device of [undefined, null, '', 'a b', 'a/b', 'x'.repeat(65), 7, {}]) {
    const r = await env.day.grant({ device });
    assert.deepEqual([r.ok, r.status, r.code], [false, 400, 'device'], String(device));
  }
  await chmod(env.dir, 0o500);
  const r = await env.day.grant({ device: PHONE });
  assert.deepEqual([r.ok, r.status, r.code], [false, 507, 'unsaved']);
  await chmod(env.dir, 0o700);
  assert.deepEqual([env.day.look(), await readdir(env.dir)], ['off', []]);
  // Written, but not what this server would take when it reads it back (here: as another user
  // would see it): nothing changed, and the file is not left behind.
  const other = createUpdatesDay({ path: env.path, now: () => env.clock.t, log: l => env.logs.push(l), approver: () => true, mayGive: () => null, uid: process.getuid() + 1, onChange: () => env.changes.push('given') });
  other.load();
  const o = await other.grant({ device: PHONE });
  assert.deepEqual([o.ok, o.status, o.code, other.look(), other.current(), await readdir(env.dir)], [false, 507, 'unsaved', 'off', null, []]);
  assert.match(env.logs.at(-1), /^updates: the day's yes did not read back \(/);
  // The row takes its two values and no other: anything else neither gives one nor ends one.
  const y = await env.given();
  for (const value of ['On', 'yes', '', null, undefined, true, 'hold']) {
    const s = await env.day.row.set(value, { device: PHONE });
    assert.deepEqual([s.ok, s.status], [false, 400], String(value));
  }
  assert.deepEqual([env.day.look(), env.day.current().id, (await env.file()).ended], ['on', y.id, null]);
  await flush();
  assert.deepEqual(env.changes, ['given']);
  for (const w of Object.values(DAY_WORDS)) assert.doesNotMatch(w, /restart/i, w);
});

test('a file that is unreadable, odd or not this server\'s is off, and never on by itself', async t => {
  const env = await setup(t);
  const good = { v: 2, id: '0123456789abcdef', device: PHONE, at: NOON - HOUR, ended: null, going: null };
  assert.deepEqual(dayOf(good), good);
  assert.equal(DAY_VERSION, 2);
  // The witness (lib/updates-yes.mjs, goingOf): none, or exactly an update's ref and time and whether it was taken.
  const going = { ref: 'f'.repeat(16), at: NOON - MIN, taken: false };
  assert.deepEqual(dayOf({ ...good, going }), { ...good, going });
  assert.deepEqual(dayOf({ ...good, going: { ...going, taken: true } }).going, { ...going, taken: true });
  assert.deepEqual([goingOf(null), goingOf(going), goingOf(undefined)], [null, going, undefined]);
  // One from before there was a witness is a yes with none (and the first start ends it: test/heal-day.test.mjs).
  const { going: none, ...old } = good;
  assert.deepEqual([none, dayOf({ ...old, v: 1 })], [null, good]);
  const bad = {
    'not JSON': '{', empty: '', 'a list': [], 'null': null, 'true': true, 'the word on': '"on"',
    'no version': { ...good, v: undefined }, 'another version': { ...good, v: 3 }, 'a field more': { ...good, x: 1 }, 'the night\'s shape': { ...good, until: NOON + HOUR },
    'no ended': { v: 2, id: good.id, device: PHONE, at: NOON, going: null }, 'a value for on': { ...good, on: true },
    'no witness field': old, 'the version before with a witness': { ...good, v: 1 }, 'the version before with a field more': { ...old, v: 1, x: 1 }, 'a version before that': { ...old, v: 0 },
    'a witness that is true': { ...good, going: true }, 'an empty witness': { ...good, going: {} }, 'a witness as a list': { ...good, going: [going.ref, going.at, false] },
    'a witness with an odd ref': { ...good, going: { ...going, ref: 'x' } }, 'a witness with no time': { ...good, going: { ...going, at: 0 } }, 'a witness with a time that is text': { ...good, going: { ...going, at: String(NOON) } },
    'a witness taken as a word': { ...good, going: { ...going, taken: 'no' } }, 'a witness with a field more': { ...good, going: { ...going, yes: good.id } }, 'a witness with a field less': { ...good, going: { ref: going.ref, at: going.at } },
    'a time that is text': { ...good, at: String(NOON) }, 'no time': { ...good, at: null }, 'a time of nought': { ...good, at: 0 },
    'an odd id': { ...good, id: 'x' }, 'an odd device': { ...good, device: 'a/b' },
    'an odd end': { ...good, ended: true }, 'an end for no known reason': { ...good, ended: { at: NOON, why: 'toString' } }, 'the night\'s own end': { ...good, ended: { at: NOON, why: 'time' } }, 'ended before it began': { ...good, ended: { at: good.at - 1, why: 'owner' } },
    'too long': `${JSON.stringify(good)}${' '.repeat(YES_MAX_BYTES)}`
  };
  for (const [what, v] of Object.entries(bad)) {
    await writeFile(env.path, typeof v === 'string' ? v : JSON.stringify(v), { mode: 0o600 });
    const y = env.make();
    assert.equal(y.load(), null, what);
    assert.deepEqual([y.look(), y.row.read().value], ['off', 'off'], what);
  }
  assert.ok(env.logs.some(l => /updates-by-day\.json is there but counts for nothing \(not what this server writes there\), so updates wait for a tap by day too/.test(l)));
  // One from "later" (the clock went back since): over.
  await writeFile(env.path, JSON.stringify({ ...good, at: NOON + DAY_MS }), { mode: 0o600 });
  const y = env.make();
  y.load();
  assert.equal(y.look(), 'off');
  assert.equal(y.current().ended.why, 'clock');
  assert.equal('time' in DAY_END_WHY, false);
  // The night's reasons but its own end, three for a start that no update explains, and one for
  // an update that came back and did not stay up at first (Ultron's low 1 of the second review).
  assert.deepEqual(Object.keys(DAY_END_WHY).sort(), [...Object.keys(END_WHY).filter(k => k !== 'time'), ...DAY_START_WHY, 'unsteady'].sort());
  for (const [k, w] of Object.entries(DAY_END_WHY)) { assert.doesNotMatch(w, /restart/i, k); if (k !== 'trouble' && k !== 'unsteady' && !DAY_START_WHY.includes(k)) assert.equal(w, END_WHY[k], k); }
  assert.equal(DAY_END_WHY.unsteady, 'an update came back, and the server then stopped and started once more before that update was checked');
  assert.equal('unsteady' in END_WHY, false, 'the night\'s yes has no such word');
  assert.equal(END_WHY.trouble, 'an update needed a look, or the server stopped and started again with no update under way', 'the night\'s word for both is as it was');
});

test('the witness beside the day\'s yes: written and read back; one that cannot be written says so; an end during the write stays an end', async t => {
  const env = await setup(t);
  const y = await env.given();
  const going = { ref: 'f'.repeat(16), at: NOON + MIN, taken: false };
  assert.equal(await env.day.mark(going), true);
  assert.deepEqual([(await env.file()).going, env.day.current().going, env.day.look()], [going, going, 'on']);
  assert.deepEqual(env.make().load().going, going, 'the next process reads it with the yes');
  assert.equal(await env.day.mark(null), true);
  assert.deepEqual([(await env.file()).going, env.day.current().going], [null, null]);
  await chmod(env.dir, 0o500);
  assert.equal(await env.day.mark(going), false);
  await chmod(env.dir, 0o700);
  assert.deepEqual([env.day.current().going, (await env.file()).going, env.logs.filter(l => /the update under way could not be noted beside the day's yes \(EACCES\)/.test(l)).length], [null, null, 1]);
  const m = env.day.mark(going);
  await Promise.resolve(); await Promise.resolve();
  const e = env.day.end('trouble');
  await m; await e;
  assert.deepEqual([env.day.look(), env.day.current().ended.why, (await env.file()).ended.why, env.day.current().id], ['off', 'trouble', 'trouble', y.id]);
});

test('what a start that no update explains was: a planned drill\'s return, the Mac starting, or neither', () => {
  const yes = { at: NOON };
  assert.equal(startKind({ gate: { held: true, id: 'a'.repeat(16) }, bootAt: NOON - DAY_MS, yes }), 'drill', 'this server waited out a marker of its own');
  assert.equal(startKind({ gate: { held: true }, bootAt: NOON + MIN, yes }), 'drill', 'a drill first, whatever the Mac did');
  for (const gate of [null, undefined, { held: false, found: 'none' }, { held: false, found: 'spent', id: 'a'.repeat(16) }, { held: 'true' }, { held: 1 }, [], 'held']) {
    assert.equal(startKind({ gate, bootAt: NOON + MIN, yes }), 'reboot', `the Mac started after the yes was given: ${JSON.stringify(gate)}`);
    assert.equal(startKind({ gate, bootAt: NOON, yes }), 'start', 'not after it');
    assert.equal(startKind({ gate, bootAt: NOON - HOUR, yes }), 'start', 'the Mac has been up since before the yes: the server alone stopped');
  }
  for (const bootAt of [null, NaN, Infinity, 'x']) assert.equal(startKind({ bootAt, yes }), 'start', `can't be told: ${bootAt}`);
  for (const y of [null, {}, { at: 'x' }, []]) assert.equal(startKind({ bootAt: NOON + MIN, yes: y }), 'start', JSON.stringify(y));
  assert.ok(DAY_START_WHY.includes(startKind()), 'and asked with nothing it still answers');
  assert.ok(DAY_START_WHY.includes(startKind({ yes })), 'the Mac\'s own time since it started is read when none is given');
});

test('a link, a second name, a file others may write, another user\'s, a folder: off', async t => {
  const env = await setup(t);
  const text = JSON.stringify({ v: 1, id: '0123456789abcdef', device: PHONE, at: NOON - HOUR, ended: null });
  const other = join(env.dir, 'other.json');
  const look = () => { const y = env.make(); y.load(); return [y.look(), readYesFile(env.path, { parse: dayOf }).state]; };
  await writeFile(env.path, text, { mode: 0o600 });
  assert.deepEqual(look(), ['on', 'read']);
  assert.equal(readYesFile(env.path, { uid: process.getuid() + 1, parse: dayOf }).state, 'odd');
  const foreign = createUpdatesDay({ path: env.path, uid: process.getuid() + 1, now: () => env.clock.t, log: () => {}, approver: () => true });
  assert.deepEqual([foreign.load(), foreign.look()], [null, 'off']);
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

test('while it stands, in its hours or at night, the file gone, replaced, ended or spoilt ends it for good', async t => {
  const env = await setup(t);
  const cases = {
    gone: () => unlink(env.path),
    'another yes': async y => writeFile(env.path, JSON.stringify({ ...y, id: 'ffffffffffffffff' })),
    'another device': async y => writeFile(env.path, JSON.stringify({ ...y, device: 'other-0001' })),
    'given at another time': async y => writeFile(env.path, JSON.stringify({ ...y, at: y.at + 1 })),
    ended: async y => writeFile(env.path, JSON.stringify({ ...y, ended: { at: y.at, why: 'owner' } })),
    spoilt: () => writeFile(env.path, '?')
  };
  for (const hour of [12, 23]) {
    for (const [what, spoil] of Object.entries(cases)) {
      env.clock.t = new Date(2026, 11, 23, hour, 10).getTime();
      const y = await env.given();
      await spoil(y);
      assert.equal(env.day.look(), 'off', `${what} at ${hour}`);
      assert.equal(env.day.current().ended.why, 'file', what);
      await env.day.end('file');
      await writeFile(env.path, JSON.stringify(y));
      env.clock.t += 9 * HOUR;
      assert.equal(env.day.look(), 'off', `${what}: put back, it stays over`);
      env.clock.t -= 9 * HOUR;
    }
  }
});

test('a clock set back ends it, however little at a time; one put right by a few minutes does not', async t => {
  const env = await setup(t);
  await env.given();
  env.clock.t = NOON + 3 * HOUR;
  assert.equal(env.day.look(), 'on');
  env.clock.t -= CLOCK_BACK_MS;
  assert.equal(env.day.look(), 'on', 'five minutes');
  env.clock.t -= 1;
  assert.equal(env.day.look(), 'off', 'and one more step counts from the latest time seen');
  assert.equal(env.day.current().ended.why, 'clock');
  env.clock.t = NOON + 4 * HOUR;
  assert.equal(env.day.look(), 'off', 'put right again, it stays over');
  // Back before it was given, in one step.
  await env.day.end('clock');
  await env.given();
  env.clock.t -= 1;
  assert.equal(env.day.look(), 'off');
  // A later yes is not held to the times of the one before.
  await env.day.end('clock');
  env.clock.t = NOON;
  await env.given();
  assert.equal(env.day.look(), 'on');
});

test('the device that gave it: revoked or no approver ends it, at night too; not known yet only waits', async t => {
  const env = await setup(t);
  await env.given();
  env.may = null;
  assert.equal(env.day.look(), 'wait');
  env.clock.t = new Date(2026, 11, 23, 23, 30).getTime();
  assert.equal(env.day.look(), 'rest', 'and at night it rests whoever may approve');
  env.clock.t = NOON + DAY_MS;
  env.may = true;
  assert.equal(env.day.look(), 'on');
  for (const [i, [v, hour]] of [[false, 12], [undefined, 12], ['yes', 12], ['throws', 12], [false, 2]].entries()) {
    env.clock.t = new Date(2026, 11, 25 + i, hour, 0).getTime();
    env.may = v;
    assert.equal(env.day.look(), 'off', String(v));
    assert.equal(env.day.current().ended.why, 'device');
    env.may = true;
    assert.equal(env.day.look(), 'off', 'it does not come back');
    await env.day.end('device');
    await env.given();
  }
});

test('his own tap: one that is on is turned off; one that trouble stopped is left off; anything else is none', async t => {
  const env = await setup(t);
  assert.deepEqual(await env.day.stop({ id: '0000000000000001' }), { ok: false, status: 409, code: 'none', error: DAY_WORDS.none });
  const y = await env.given();
  for (const id of ['ffffffffffffffff', undefined, null, 'x', 7]) assert.equal((await env.day.stop({ id })).ok, false, String(id));
  assert.equal(env.day.look(), 'on');
  assert.deepEqual(await env.day.stop({ id: y.id }), { ok: true, was: 'on' });
  assert.deepEqual([(await env.file()).ended.why, env.day.look()], ['owner', 'off']);
  assert.equal((await env.day.stop({ id: y.id })).code, 'none', 'off by his tap already');
  // Stopped by trouble: Leave off makes it his own, on disk, and it does not turn anything on.
  const z = await env.given();
  env.clock.t += HOUR;
  await env.day.end('trouble');
  const when = (await env.file()).ended.at;
  assert.deepEqual(await env.day.stop({ id: z.id }), { ok: true, was: 'stopped' });
  assert.deepEqual([(await env.file()).ended, env.day.look(), env.day.row.read().value], [{ at: when, why: 'owner' }, 'off', 'off']);
  await flush();
  assert.deepEqual(env.changes, ['given', 'owner', 'given', 'trouble']);
  for (const why of Object.keys(DAY_END_WHY)) {
    await env.given();
    await env.day.end(why);
    await env.day.end('owner');
    assert.equal(env.day.current().ended.why, why, 'the first end is the end');
  }
});

test('an end that cannot be written takes the file away; one that can do neither is off here and tried again', async t => {
  const env = await setup(t);
  const y = await env.given();
  await chmod(env.dir, 0o500);
  assert.deepEqual(await env.day.stop({ id: y.id }), { ok: true, was: 'on', note: DAY_WORDS.offUnsaved });
  assert.deepEqual([env.day.look(), env.day.row.read().value], ['off', 'off']);
  assert.equal((await env.file()).ended, null, 'the disk still says on');
  await chmod(env.dir, 0o700);
  assert.equal(env.day.look(), 'off');
  await env.day.grant({ device: 'a b' }); // behind the write in the queue
  assert.equal((await env.file()).ended.why, 'owner', 'the next look wrote it');
});

// ---- its row in Switches: the one way to give it ----

test('the row is the day\'s own: nothing in switches.json, in the defaults or in the row\'s absence turns it on', async t => {
  const env = await setup(t);
  assert.deepEqual([DAY_ROW, { ...OWN_ROWS }], ['day', { day: 'off', start: 'off' }]);
  assert.ok(SWITCH_ROWS.includes(rowOf(DAY_ROW)));
  assert.deepEqual({ ...rowOf(DAY_ROW) }, { id: 'day', name: 'Updates go in by themselves, 7 AM to 11 PM', values: rowOf(DAY_ROW).values });
  const files = { path: join(env.dir, SWITCHES_FILE), discordPath: join(env.dir, DISCORD_SWITCH_NAME) };
  const defaults = { night: 'hold', repush: 'off', story: 'on', coming: 'on', front: 'off', release: 'off', waited: 'on' };
  const make = (extra = {}) => createSwitches({ ...files, defaults, now: () => env.clock.t, log: l => env.logs.push(l), ...extra });
  // A file somebody made by hand, saying on in every way it could.
  for (const text of [{ v: 1, set: { day: { value: 'on' } } }, { v: 1, set: { day: { value: 'on', at: NOON, by: 'A phone' } } }, { v: 1, set: { day: { value: 'on' }, night: { value: 'always' } } }, { day: 'on' }, { v: 1, set: { day: 'on' } }]) {
    await writeFile(files.path, JSON.stringify(text), { mode: 0o600 });
    for (const sw of [make(), make({ own: { day: env.day.row } }), make({ own: { day: env.day.row }, available: { day: () => true } }), make({ defaults: { ...defaults, day: 'on' } })]) {
      assert.equal(sw.get('day'), 'off', JSON.stringify(text));
      assert.equal(sw.read().rows.day.value, 'off');
    }
  }
  await unlink(files.path).catch(() => {});
  // With no handler it is off and can't be turned on.
  const none = make();
  assert.deepEqual(none.read().rows.day, { value: 'off', from: 'own', at: null, by: null, odd: null, can: false });
  const r = await none.set('day', 'on', { from: 'off', by: 'A phone', device: PHONE });
  assert.equal(r.ok, false);
  assert.equal(env.day.look(), 'off');
  // With it: on writes the day's own file and nothing in the switches' own.
  const sw = make({ own: { day: env.day.row }, available: { day: () => true } });
  assert.equal(sw.read().rows.day.can, true);
  const on = await sw.set('day', 'on', { from: 'off', by: 'A phone', device: PHONE });
  assert.deepEqual([on.ok, on.changed, on.was, on.value], [true, true, 'off', 'on']);
  assert.deepEqual([env.day.look(), env.day.current().device, sw.get('day')], ['on', PHONE, 'on']);
  assert.deepEqual((await readdir(env.dir)).sort(), [DAY_FILE], 'no switches.json was made for it');
  assert.deepEqual(sw.read().rows.day, { value: 'on', from: 'own', at: NOON, by: null, odd: null, can: true });
  // Another row's save leaves it out of the file.
  assert.equal((await sw.set('night', 'always', { from: 'hold', by: 'A phone', device: PHONE })).ok, true);
  assert.deepEqual(Object.keys(JSON.parse(await readFile(files.path, 'utf8')).set), ['night']);
  // Off through the row: his own end.
  const off = await sw.set('day', 'off', { from: 'on', by: 'A phone', device: PHONE });
  assert.deepEqual([off.ok, off.was, off.value, env.day.current().ended.why, sw.get('day')], [true, 'on', 'off', 'owner', 'off']);
  // A change made over an older picture is refused, as for every row.
  assert.equal((await sw.set('day', 'off', { from: 'on', by: 'A phone', device: PHONE })).ok, false);
  // The loop's no comes through in its own words.
  env.give = 'trouble';
  const no = await sw.set('day', 'on', { from: 'off', by: 'A phone', device: PHONE });
  assert.deepEqual([no.ok, no.status, no.error], [false, 409, DAY_WORDS.trouble]);
  assert.equal(env.day.look(), 'off');
  // The store believes the row, not the answer: a handler that says yes while the row still reads
  // off changed nothing, and so did one that says nothing plain, or throws.
  let reads = 'off';
  for (const [what, answer] of [['says yes, reads off', async () => ({ ok: true, at: NOON })], ['says nothing', async () => { reads = 'on'; }], ['says maybe', async () => { reads = 'on'; return { ok: 'yes' }; }], ['throws', async () => { reads = 'on'; throw new Error('x'); }]]) {
    reads = 'off';
    const odd = make({ own: { day: { read: () => ({ value: reads, at: null }), set: answer } }, available: { day: () => true } });
    const r2 = await odd.set('day', 'on', { from: 'off', by: 'A phone', device: PHONE });
    assert.deepEqual([r2.ok, r2.status], [false, 507], what);
  }
});

// The routes, as the server has them: the Switches' and the updates' own, over one day's yes.
async function served(t) {
  const env = await makeChatEnv();
  const dir = await mkdtemp(join(tmpdir(), 'updates-day-routes-'));
  t.after(async () => { await env.close(); await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); });
  env.clock.t = NOON;
  env.give = null;
  env.stepUp = createStepUp({ path: join(env.dir, 'passkeys.json'), now: env.now });
  await env.stepUp.load();
  env.logs = []; env.feed = []; env.made = [];
  const approver = id => env.devices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);
  env.dayPath = join(dir, DAY_FILE);
  env.day = createUpdatesDay({ path: env.dayPath, now: env.now, log: l => env.logs.push(l), approver, mayGive: () => env.give });
  env.day.load();
  env.yes = createUpdatesYes({ path: join(dir, YES_FILE), now: env.now, log: l => env.logs.push(l), approver });
  env.yes.load();
  env.switches = createSwitches({ path: join(dir, SWITCHES_FILE), discordPath: join(dir, DISCORD_SWITCH_NAME), defaults: { night: 'hold', repush: 'off', story: 'on', coming: 'on', front: 'off', release: 'off', waited: 'on' }, now: env.now, log: l => env.logs.push(l), available: { day: () => env.give !== 'unready' }, own: { day: env.day.row } });
  const switches = createSwitchRoutes({ switches: env.switches, stepUp: env.stepUp, devices: env.devices, ready: async () => ({ backup: true, counted: true }), tell: l => env.feed.push(l), event: async fields => { env.made.push(fields); return { status: 'made' }; }, log: l => env.logs.push(l) });
  const updates = createUpdatesRoutes({ yes: env.yes, day: env.day, offer: () => endOf(env.now()), stepUp: env.stepUp, devices: env.devices, feed: l => env.feed.push(l), log: l => env.logs.push(l) });
  env.routes = createChatRoutes({ store: env.store, devices: env.devices, socket: env.socket, config: { allowedHosts: [HOST], chat: { login: 'owner@example.test' } }, now: env.now, log: () => {}, pingMs: 60e3, switches, updates });
  env.extra.push(async (req, res) => { await env.routes.handler(req, res); return true; });
  const LOGIN = { 'tailscale-user-login': 'owner@example.test' };
  env.post = (path, dev, body = {}, headers = {}) => env.call({ method: 'POST', path, headers: { ...PAGE, ...LOGIN, 'user-agent': IPHONE, cookie: dev?.cookie ?? '', ...headers }, body });
  env.view = async dev => (await env.call({ method: 'GET', path: '/api/switches', headers: { host: HOST, ...LOGIN, 'user-agent': IPHONE, cookie: dev?.cookie ?? '' } })).json.rows.find(r => r.id === 'day');
  env.device = async (name = 'iPhone', { approver: may = true, faceId = true } = {}) => {
    const d = await env.pair(name);
    if (may) await env.devices.setApprover(d.id, true);
    return { ...d, name, auth: faceId ? await enrol(env.stepUp, env.devices, { id: d.id, name }) : authenticator() };
  };
  env.flip = async (dev, change, { answerFor = change, sendAs = change } = {}) => {
    const c = await env.post('/api/switches/challenge', dev, answerFor);
    if (c.status !== 200) return c;
    return env.post('/api/switches/set', dev, { ...sendAs, ...dev.auth.get({ challenge: c.json.publicKey.challenge }) });
  };
  return env;
}
const ON = { row: 'day', value: 'on', from: 'off' }, OFF = { row: 'day', value: 'off', from: 'on' };

test('Face ID on an approver device turns the row on; one tap from any paired device turns it off', async t => {
  const env = await served(t);
  const phone = await env.device('Kitchen iPhone');
  assert.deepEqual(await env.view(phone), { id: 'day', value: 'off', from: 'own', at: null, by: null, odd: false, can: true });
  const r = await env.flip(phone, ON);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.rows.find(x => x.id === 'day'), { id: 'day', value: 'on', from: 'own', at: NOON, by: null, odd: false, can: true });
  assert.deepEqual([env.day.look(), env.day.current().device], ['on', phone.id], 'the device is the login\'s, never the request\'s');
  await flush();
  assert.equal(env.feed.length, 1);
  assert.match(env.feed[0], /^Switched with Face ID on Kitchen iPhone, .*\. Updates go in by themselves, 7 AM to 11 PM: on \(it was: off\)\.$/);
  assert.deepEqual(env.made.map(e => [e.id, e.was, e.value]), [['day', 'off', 'on']]);
  // Off from a device that may approve nothing and has no passkey, by the line's own tap.
  const plain = await env.device('Old iPad', { approver: false, faceId: false });
  const id = env.day.current().id;
  assert.equal((await env.post('/api/updates/stop', plain, { id: 'ffffffffffffffff' })).status, 409);
  assert.equal((await env.post('/api/updates/stop', plain, { id: 'x' })).status, 400);
  assert.equal(env.day.look(), 'on');
  const off = await env.post('/api/updates/stop', plain, { id });
  assert.deepEqual([off.status, off.json], [200, { ok: true }]);
  assert.deepEqual([env.day.look(), env.day.current().ended.why], ['off', 'owner']);
  await flush();
  assert.equal(env.feed[1], 'Updates wait for a tap again, by day too: turned off on Old iPad.');
  assert.equal((await env.post('/api/updates/stop', plain, { id })).status, 409, 'once');
  // And on again, and off by the row.
  assert.equal((await env.flip(phone, ON)).status, 200);
  assert.notEqual(env.day.current().id, id, 'a new yes each time');
  assert.equal((await env.flip(phone, OFF)).status, 200);
  assert.deepEqual([env.day.look(), env.day.current().ended.why], ['off', 'owner']);
  for (const l of env.feed) assert.doesNotMatch(l, /restart/i, l);
});

test('Turn off names its yes: with the night\'s on too, each is turned off by its own id and the other stands', async t => {
  const env = await served(t);
  const phone = await env.device('Kitchen iPhone');
  env.clock.t = NOON + 6 * HOUR; // the evening, where both count
  assert.equal((await env.flip(phone, ON)).status, 200);
  const night = await env.yes.grant({ device: phone.id, until: endOf(env.now()) });
  assert.equal(night.ok, true, JSON.stringify(night));
  const day = env.day.current();
  assert.notEqual(night.yes.id, day.id);
  const a = await env.post('/api/updates/stop', phone, { id: night.yes.id });
  assert.deepEqual([a.status, a.json], [200, { ok: true }]);
  assert.deepEqual([env.yes.current().ended?.why, env.day.look(), env.day.current().ended], ['owner', 'on', null], 'the night\'s is off, the day\'s stands');
  const again = await env.yes.grant({ device: phone.id, until: endOf(env.now()) });
  assert.equal(again.ok, true, JSON.stringify(again));
  const b = await env.post('/api/updates/stop', phone, { id: day.id });
  assert.deepEqual([b.status, b.json], [200, { ok: true }]);
  assert.deepEqual([env.day.look(), env.day.current().ended.why, env.yes.look(), env.yes.current().ended], ['off', 'owner', 'on', null], 'and the other way round');
  await flush();
  assert.deepEqual(env.feed.slice(1), [
    'Letting updates in until 7:00 AM was turned off on Kitchen iPhone. By day, from 7 AM to 11 PM, they still go in by themselves.',
    'Updates no longer go in by themselves by day: turned off on Kitchen iPhone. Until 7:00 AM they still do, as they were let in for the night.'
  ], 'each says what the other still does');
  // With the other over as well, they wait for a tap.
  assert.equal((await env.post('/api/updates/stop', phone, { id: env.yes.current().id })).status, 200);
  await flush();
  assert.equal(env.feed.at(-1), 'Updates wait for a tap again: turned off on Kitchen iPhone.');
  assert.equal((await env.flip(phone, ON)).status, 200);
  assert.equal((await env.post('/api/updates/stop', phone, { id: env.day.current().id })).status, 200);
  await flush();
  assert.equal(env.feed.at(-1), 'Updates wait for a tap again, by day too: turned off on Kitchen iPhone.');
});

test('nobody else turns it on: no cookie, no approver mark, no passkey, no Face ID answer, a Shortcut key, another origin, another login, an answer for another change', async t => {
  const env = await served(t);
  const phone = await env.device('Kitchen iPhone');
  const answer = async (dev, change = ON) => { const c = await env.post('/api/switches/challenge', dev, change); assert.equal(c.status, 200, JSON.stringify(c.json)); return dev.auth.get({ challenge: c.json.publicKey.challenge }); };
  const still = what => assert.deepEqual([env.day.look(), env.day.current()], ['off', null], what);
  // No cookie.
  assert.ok([401, 403].includes((await env.post('/api/switches/set', null, { ...ON, ...(await answer(phone)) })).status));
  still('no cookie');
  // The set with no Face ID answer at all, or a made-up one.
  assert.ok((await env.post('/api/switches/set', phone, ON)).status >= 400);
  assert.ok((await env.post('/api/switches/set', phone, { ...ON, ...authenticator().get({ challenge: 'AAAA' }) })).status >= 400);
  still('no answer');
  // A paired device that is no approver, answering with a passkey nobody enrolled.
  const reader = await env.device('Old iPad', { approver: false, faceId: false });
  assert.equal((await env.post('/api/switches/challenge', reader, ON)).status, 403);
  assert.ok((await env.post('/api/switches/set', reader, { ...ON, ...reader.auth.get({ challenge: 'AAAA' }) })).status >= 400);
  still('no approver mark');
  // An approver with no passkey enrolled (the Mac mini's own browser, an agent holding a cookie).
  const mini = await env.device('Mac mini', { faceId: false });
  assert.ok((await env.post('/api/switches/challenge', mini, ON)).status >= 400);
  assert.ok((await env.post('/api/switches/set', mini, { ...ON, ...mini.auth.get({ challenge: 'AAAA' }) })).status >= 400);
  still('no passkey');
  // A Shortcut key, another origin, another login: each with a real answer.
  for (const [what, headers] of [['a Shortcut key', { authorization: 'Bearer some-shortcut-key' }], ['another origin', { origin: 'https://elsewhere.example.test' }], ['another login', { 'tailscale-user-login': 'other@example.test' }], ['no login', { 'tailscale-user-login': '' }]]) {
    const a = await answer(phone);
    const r = await env.post('/api/switches/set', phone, { ...ON, ...a }, headers);
    assert.ok(r.status >= 400, `${what}: ${r.status}`);
    still(what);
  }
  // An answer given for another change of another row, or of this row the other way.
  for (const other of [{ row: 'night', value: 'always', from: 'hold' }, { row: 'repush', value: 'on', from: 'off' }]) {
    const r = await env.post('/api/switches/set', phone, { ...ON, ...(await answer(phone, other)) });
    assert.ok(r.status >= 400, JSON.stringify(other));
    still(JSON.stringify(other));
  }
  // An answer used once is no answer twice.
  const a = await answer(phone);
  assert.equal((await env.post('/api/switches/set', phone, { ...ON, ...a })).status, 200);
  await env.day.stop({ id: env.day.current().id });
  assert.ok((await env.post('/api/switches/set', phone, { ...ON, ...a })).status >= 400);
  assert.equal(env.day.look(), 'off');
  // Revoked, or no approver any more, while Face ID was up.
  const b = await answer(phone);
  await env.devices.setApprover(phone.id, false);
  assert.ok((await env.post('/api/switches/set', phone, { ...ON, ...b })).status >= 400);
  assert.equal(env.day.look(), 'off');
  // The night's route gives the night's yes only: it never makes a day's.
  await env.devices.setApprover(phone.id, true);
  const until = endOf(env.now());
  assert.ok((await env.post('/api/updates/allow', phone, { until, day: true, row: 'day', value: 'on' })).status >= 400);
  assert.equal(env.day.look(), 'off');
  assert.ok(!(await readdir(join(env.dayPath, '..'))).includes(YES_FILE));
});

test('while the last update needs a look, or the loop can\'t act, the row says so and gives none', async t => {
  const env = await served(t);
  const phone = await env.device('Kitchen iPhone');
  env.give = 'trouble';
  const r = await env.flip(phone, ON);
  assert.deepEqual([r.status, r.json.error], [409, DAY_WORDS.trouble]);
  env.give = 'going';
  assert.deepEqual([(await env.flip(phone, ON)).json.error], [DAY_WORDS.going]);
  env.give = 'unready';
  assert.equal((await env.view(phone)).can, false);
  assert.ok((await env.flip(phone, ON)).status >= 400);
  assert.deepEqual([env.day.look(), env.day.current()], ['off', null]);
});

test('Leave off: after trouble, any paired device takes the line away, and nothing is turned on', async t => {
  const env = await served(t);
  const phone = await env.device('Kitchen iPhone');
  assert.equal((await env.flip(phone, ON)).status, 200);
  const id = env.day.current().id;
  await env.day.end('trouble');
  await flush();
  const said = env.feed.length;
  const plain = await env.device('Old iPad', { approver: false, faceId: false });
  const r = await env.post('/api/updates/stop', plain, { id });
  assert.deepEqual([r.status, r.json], [200, { ok: true, was: 'stopped', why: 'trouble' }], 'a page that still showed it on can say so');
  assert.deepEqual([env.day.look(), env.day.current().ended.why], ['off', 'owner']);
  await flush();
  assert.equal(env.feed.length, said, 'nothing was on, so the Feed has nothing to say');
  assert.ok(env.logs.some(l => /left the day's off/.test(l)));
});

// ---- the day's two holds, as the server asks them ----

// An answer inside its Undo is test/chat-choices.test.mjs's (`view().tap`) and test/ready.test.mjs's
// (`undoRuns`); what is attached is here.
test('a photo, a file or a voice note that is attached counts from its upload until its message is sent, or it is dropped an hour on', async t => {
  const env = await makeChatEnv();
  t.after(() => env.close());
  const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
  assert.equal(env.routes.uploadsWaiting(), 0);
  const phone = await env.pair('phone');
  const up = async () => { const r = await env.call({ method: 'POST', path: '/api/chat/attachments?name=p.jpg', headers: { cookie: phone.cookie, 'content-type': 'image/jpeg' }, body: JPEG }); assert.equal(r.status, 200, r.text); return r.json.id; };
  const first = await up();
  assert.equal(env.routes.uploadsWaiting(), 1, 'held from the upload on');
  await up();
  assert.equal(env.routes.uploadsWaiting(), 2);
  const sent = await env.call({ method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie }, body: { clientId: 'c1', text: '', attachmentIds: [first] } });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(env.routes.uploadsWaiting(), 1, 'the sent one no longer');
  env.clock.t += 61 * MIN;
  assert.equal(await env.routes.sweepUploads(), 1);
  assert.equal(env.routes.uploadsWaiting(), 0, 'one he never sent holds an update for an hour at most');
});

// ---- how server.mjs wires it ----

test('server.mjs: one day\'s yes, beside the sockets; only its row gives it; the loop, the row, the routes and the holds are the ones here', async () => {
  const read = f => readFile(new URL(f, import.meta.url), 'utf8');
  const src = await read('../server.mjs');
  const code = src.replace(/^\s*\/\/.*$/gm, '');
  assert.equal(code.split('createUpdatesDay(').length, 2, 'made once');
  // It counts only while its device is a paired approver that still has its passkey (Ultron's low 6
  // of 12-25); until the chat is up neither is known, which holds everything and ends nothing.
  assert.ok(code.includes("const updatesDay = createUpdatesDay({ path: join(homedir(), '.local', 'state', 'jarvis-os', DAY_FILE), approver: id => restartHooks.approver(id) && restartHooks.passkey(id), mayGive: () => restartLoop.dayMay(), onChange: () => restartLoop.yesChanged() });\nupdatesDay.load();"));
  assert.ok(code.includes('  restartHooks.approver = id => chatDevices.list().some(d => d.id === id && !d.revokedAt && d.approver === true);\n  restartHooks.passkey = id => stepUp.has(id);\n'));
  assert.ok(code.includes('  day: updatesDay,\n  dayHold: () => restartHooks.dayHold(),\n  startWas: () => startKind({ gate: drillGate, yes: updatesDay.current() }),\n'), 'the loop has it, asks its holds, and is told what an unexplained start was');
  assert.ok(code.includes("passkey: () => null, dayHold: () => 'not-known', timedHold: () => 'not-known', approver: () => null };"), 'until the chat is up, the holds are not known, which holds');
  assert.ok(code.includes('restartHooks.dayHold = () => dayHoldOf({ files: () => chat.uploadsWaiting() !== 0, undo: () => chatChoices.view().tap !== null || readyList?.undoRuns() === true });'));
  // The row can be turned off whenever it is on, also while an update is being checked (his low 4).
  assert.ok(code.includes("defaults: { ...switchDefaults, coming: 'on' }, own: { day: updatesDay.row, start: startSwitch.row }, available: { day: () => updatesDay.row.read().value === 'on' || restartLoop.dayMay() !== 'unready', coming: "), 'its row in Switches');
  assert.ok(!/switchDefaults[^\n]*\bday\b/.test(code.split('\n').find(l => l.startsWith('const switchDefaults')) ?? ''), 'config gives the row no default');
  assert.ok(code.includes('createUpdatesRoutes({ yes: updatesYes, offer: () => restartLoop.letInUntil(), stepUp, devices: chatDevices, day: updatesDay,'), 'the line\'s Turn off');
  // Every use of it in server.mjs is one of those: nothing else there calls it, and nothing reads
  // config or the environment for it.
  // (The fourth is what went without him today, which only reads it: test/without.test.mjs.)
  assert.ok(code.includes('createWithout({ ledger: healLedger, day: updatesDay, '), 'what went without him reads it');
  assert.deepEqual(code.match(/updatesDay\b[.\w]*/g).sort(), ['updatesDay', 'updatesDay', 'updatesDay', 'updatesDay', 'updatesDay.load', 'updatesDay.row', 'updatesDay.row.read', 'updatesDay.current'].sort());
  assert.ok(!/config[\w.?]*\.(day|updatesDay|updatesByDay|byDay)\b/.test(code));
  assert.ok(!/process\.env\.[A-Z_]*(DAY|UPDATES)/.test(code));
  // In lib: only this module names the file, only the row calls grant, and only switches.mjs calls the row's set.
  const dirUrl = new URL('../lib/', import.meta.url);
  for (const f of (await readdir(dirUrl)).filter(n => n.endsWith('.mjs'))) {
    const text = (await readFile(new URL(f, dirUrl), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
    if (f !== 'updates-day.mjs') {
      assert.ok(!text.includes('updates-by-day.json'), `${f} names the file`);
      assert.ok(!/\bday\??\.grant\b|updatesDay/.test(text), `${f} gives one`);
      assert.ok(!/createUpdatesDay|writeWhole\([^)]*DAY/.test(text), `${f} makes one`);
    }
    if (f !== 'switches.mjs') assert.ok(!/own\[[^\]]+\]\.set\(|\.row\.set\(/.test(text), `${f} sets the row`);
  }
  const day = (await read('../lib/updates-day.mjs')).replace(/^\s*\/\/.*$/gm, '');
  assert.equal(day.split('grant(').length, 3, 'its definition and the row\'s one call');
  assert.ok(day.includes("if (value === 'on') { const r = await grant({ device });"), 'the row hands on the device it was given, no more');
  assert.ok(!/process\.env|config/.test(day), 'no variable and no config');
  // Nothing that comes in on a socket reaches it.
  for (const f of ['ingest.mjs', 'events.mjs', 'socket-router.mjs', 'chat-socket.mjs'].filter(Boolean)) {
    const text = await read(`../lib/${f}`).catch(() => '');
    assert.ok(!/updates-day|DAY_ROW|dayMay/.test(text), f);
  }
});
