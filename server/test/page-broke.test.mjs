// The page says when it broke (lib/page-broke-text.mjs, page-broke.mjs, page-broke-routes.mjs, `pageBroke` in
// events.mjs, `broke` in proactive-routes.mjs; docs/readme/the-page-says-when-it-broke.md). Devices, builds, words
// and times are invented, the files are in a temp folder, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brokeText, builtAt, checkBroke, CLASSES, HOWS, NUMBERED, NUMBER_MAX, NUMS_MAX, PARTS } from '../lib/page-broke-text.mjs';
import { createPageBroke, ENTRIES_MAX, KEEP_MS, OWED_MS, PAGE_BROKE_FILE_MAX_BYTES, PAGE_BROKE_ON, SHOW_MS } from '../lib/page-broke.mjs';
import { createPageBrokeRoutes, PAGE_BROKE_PATH, REPORTS_HOURLY } from '../lib/page-broke-routes.mjs';
import { createProactiveRoutes, PROACTIVE_PATH } from '../lib/proactive-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { KIND_COOKIE } from '../lib/proven.mjs';
import { createEvents, isReservedSource, BROKE_DAILY, BROKE_HOURLY, BROKE_LEDGER, DAILY_TOTAL, DEVICE_SOURCE } from '../lib/events.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { pageConfig } from '../routes.mjs';
import * as page from '../../web/src/lib/orbit/broke.js';
import * as net from '../../web/src/lib/orbit/net.js';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = new Date(2031, 2, 5, 11).getTime(); // 5 March 2031, local
const buildAt = (at, tail = '0a1b2c3d') => `${at.toString(36)}-${tail}`;
const BUILD = buildAt(T0 - 4 * HOUR);
const SECRET = 'a word nobody may read';
const REPORT = Object.freeze({ part: 'message', how: 'drawing', build: BUILD, error: 'TypeError', n: 7 });

// The counts over a real file, a real event ledger and a real chat store, with one clock. `start()` is a restart.
async function world(t, { enabled = true } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'page-broke-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const w = { dir, path: join(dir, 'data', 'page-broke.json'), clock: { t: T0 }, logs: [], fails: false, chatFails: false, kill: join(dir, 'events-off'), ledger: join(dir, 'events.json') };
  w.store = createChatStore({ dir: join(dir, 'chat'), now: () => w.clock.t });
  await w.store.load();
  const shown = new Proxy(w.store, { get(o, k) { if (k === 'append' && w.chatFails) return async () => { throw new Error('disk'); }; const v = o[k]; return typeof v === 'function' ? v.bind(o) : v; } });
  w.newEvents = (more = {}) => createEvents({ store: shown, ledgerPath: w.ledger, killSwitchPath: w.kill, clock: () => w.clock.t, log: () => {}, setTimer: () => 0, ...more });
  w.events = w.newEvents();
  await w.events.load();
  w.lines = () => w.store.list({ after: 0, limit: 200 }).filter(x => x.kind === 'event').map(x => x.text);
  w.start = async () => {
    const file = createReminderFile(w.path, { maxBytes: PAGE_BROKE_FILE_MAX_BYTES });
    const store = { ...file, write: async v => { if (w.fails) throw Object.assign(new Error('/private/words'), { code: 'ENOSPC' }); return file.write(v); } };
    const b = createPageBroke({ store, tell: e => w.events.pageBroke(e), now: () => w.clock.t, log: l => w.logs.push(l), enabled });
    await b.load();
    return b;
  };
  w.file = async () => JSON.parse(await readFile(w.path, 'utf8'));
  return w;
}

// ---- what a report can hold ----

test('no field of a report can hold a text: every value is on a list, a number or a build\'s id', () => {
  assert.deepEqual(checkBroke(REPORT, T0), REPORT);
  assert.deepEqual(checkBroke({ part: 'post', how: 'drawing', build: BUILD, error: 'Error' }, T0), { part: 'post', how: 'drawing', build: BUILD, error: 'Error', n: null });
  const values = [SECRET, '', 'constructor', '__proto__', '<b>', 'https://x.example/a', '/Users/someone', null, undefined, {}, [], ['TypeError'], true, NaN, 0, -1, 1.5, '7', NUMBER_MAX + 1, 1e300];
  for (const field of Object.keys(REPORT)) for (const v of values) assert.equal(checkBroke({ ...REPORT, [field]: v }, T0), null, `${field}: ${JSON.stringify(v)}`);
  // The same without a number, and with a script, whose rules are others.
  const { n: _n, ...bare } = REPORT;
  for (const v of values) {
    assert.equal(checkBroke({ ...bare, part: v }, T0), null, `part: ${JSON.stringify(v)}`);
    assert.equal(checkBroke({ ...bare, part: 'script', how: v }, T0), null, `how: ${JSON.stringify(v)}`);
  }
  // One more field, whatever it is called, refuses the whole of it; so does one too few.
  for (const extra of ['message', 'stack', 'url', 'title', 'text', 'device', 'at']) assert.equal(checkBroke({ ...REPORT, [extra]: SECRET }, T0), null, extra);
  for (const field of ['part', 'how', 'build', 'error']) { const { [field]: _, ...less } = REPORT; assert.equal(checkBroke(less, T0), null, field); }
  for (const body of [null, undefined, SECRET, 7, [], [REPORT]]) assert.equal(checkBroke(body, T0), null);
});

test('a build\'s id is a time and eight hex digits, and no word fits in it', () => {
  assert.equal(builtAt(BUILD, T0), T0 - 4 * HOUR);
  assert.equal(builtAt(buildAt(T0 + 5 * MIN), T0), T0 + 5 * MIN, 'a clock a little off');
  for (const id of [buildAt(T0 + HOUR), buildAt(Date.UTC(2026, 10, 1)), 'password-0a1b2c3d', 'zzzzzzzz-0a1b2c3d', `${BUILD}0`, BUILD.toUpperCase(), BUILD.replace('0a1b2c3d', 'opengate'), `${BUILD}\n`, ` ${BUILD}`, BUILD.slice(0, 8), '']) assert.equal(builtAt(id, T0), null, JSON.stringify(id));
});

test('a number only for a message, an error\'s kind only for a script, and nothing of an approval card', () => {
  const of = more => checkBroke({ part: 'message', how: 'drawing', build: BUILD, error: 'Error', ...more }, T0);
  for (const part of Object.keys(PARTS)) assert.equal(of({ part, n: 7, how: part === 'script' ? 'error' : 'drawing' }) !== null, NUMBERED.includes(part), part);
  assert.equal(of({ how: 'error' }), null);
  assert.equal(of({ part: 'page', how: 'promise' }), null);
  assert.equal(of({ part: 'script' }), null);
  assert.notEqual(of({ part: 'script', how: 'promise' }), null);
  for (const part of ['approvalcard', 'ask']) {
    assert.notEqual(of({ part }), null);
    assert.equal(of({ part, error: 'TypeError' }), null);
    assert.equal(of({ part, n: 7 }), null);
  }
  for (const part of ['approval', 'approvaltext', 'approvalline']) assert.equal(of({ part }), null, 'the page says approvalcard for each');
});

test('the lists are the page\'s own, word for word', () => {
  const parts = Object.fromEntries(Object.keys(net.KINDS).map(k => [page.partOf(k), net.KINDS[page.partOf(k)]]));
  assert.deepEqual({ ...PARTS }, parts);
  assert.deepEqual([...CLASSES], [...net.CLASSES]);
  assert.deepEqual([...HOWS], [...page.HOWS]);
  assert.deepEqual([...NUMBERED], [...page.NUMBERED]);
  assert.equal(NUMBER_MAX, page.NUMBER_MAX);
  // Whatever the page makes, this server takes.
  for (const kind of Object.keys(net.KINDS)) assert.notEqual(checkBroke(page.reportOf({ kind, how: kind === 'script' ? 'error' : 'drawing', build: BUILD, error: new TypeError(SECRET), n: 7 }), T0), null, kind);
});

// ---- the counts and the one event ----

test('one event an hour for a part and a build, with the count; another part or build has its own', async t => {
  const w = await world(t);
  const b = await w.start();
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: true });
  w.clock.t += 10 * MIN;
  assert.deepEqual(await b.report({ ...REPORT, error: 'RangeError' }, 'ipad'), { told: true }, 'he has it already');
  assert.equal(w.lines().length, 1);
  await b.report({ ...REPORT, part: 'brief' }, 'iphone');
  await b.report({ ...REPORT, build: buildAt(T0 - HOUR) }, 'iphone');
  assert.equal(w.lines().length, 3);
  w.clock.t = T0 + HOUR - 1;
  await b.report(REPORT, 'iphone');
  assert.equal(w.lines().length, 3);
  w.clock.t = T0 + HOUR;
  assert.deepEqual(await b.report({ ...REPORT, n: 9 }, 'iphone'), { told: true });
  assert.equal(w.lines().length, 4);
  assert.match(w.lines()[0], /^The page broke: a message in Chat couldn't be drawn on the owner's iPhone, once since Mar 5 at 11:00, in the page built Mar 5 at 07:00 \(TypeError\)\. In the chat's store it is message 7\. The page reported it by itself/);
  assert.match(w.lines()[3], /on the owner's iPhone and iPad, 4 times since Mar 5 at 11:00, .* \(TypeError, RangeError\)\. In the chat's store they are messages 7 and 9\. .* It approves nothing\.$/);
  assert.ok(!w.lines().join().includes(BUILD.slice(9)), 'the build\'s id itself is not said');
});

test('a message the event did not name is not told of, and one update names it when the hour is up', async t => {
  const w = await world(t);
  let b = await w.start();
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: true });
  for (const n of [8, 9]) assert.deepEqual(await b.report({ ...REPORT, n }, 'iphone'), { told: false }, 'he was told of message 7 alone');
  assert.deepEqual(await b.report(REPORT, 'ipad'), { told: true }, 'and of that one he was');
  assert.deepEqual([b.view()[0].told, b.view()[0].owed], [T0, true]);
  w.clock.t = T0 + HOUR - 1;
  await b.pass();
  assert.equal(w.lines().length, 1, 'one an hour');
  b = await w.start();
  await b.pass();
  assert.equal(w.lines().length, 1, 'after a restart too');
  w.clock.t = T0 + HOUR;
  await b.pass(); await b.pass();
  assert.equal(w.lines().length, 2);
  assert.match(w.lines()[1], /iPhone and iPad, 4 times since .* they are messages 8, 9 and 7\./);
  for (const n of [7, 8, 9]) assert.deepEqual(await b.report({ ...REPORT, n }, 'iphone'), { told: true });
  assert.equal(b.view()[0].owed, false);
  w.clock.t += 3 * HOUR;
  await b.pass();
  assert.equal(w.lines().length, 2, 'nothing new, nothing more');
  await writeFile(w.kill, '');
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: false }, 'broken again, and he has not heard of that');
});

test('a part without a number is told of by its kind: no second event in the hour, and none after it', async t => {
  const w = await world(t);
  const b = await w.start();
  const post = { part: 'post', how: 'drawing', build: BUILD, error: 'Error' };
  assert.deepEqual([await b.report(post, 'iphone'), await b.report(post, 'ipad')], [{ told: true }, { told: true }]);
  assert.equal(b.view()[0].owed, false);
  w.clock.t += HOUR;
  await b.pass();
  assert.equal(w.lines().length, 1);
});

test('two reports at once are one event, and both are answered told', async t => {
  const w = await world(t);
  const b = await w.start();
  assert.deepEqual(await Promise.all([b.report(REPORT, 'iphone'), b.report(REPORT, 'ipad')]), [{ told: true }, { told: true }]);
  assert.equal(w.lines().length, 1);
  assert.equal((await w.file()).parts[0].n, 2);
});

test('the event is data from this server, by its type and source, and is delivered while it is fresh', async t => {
  const w = await world(t);
  await (await w.start()).report(REPORT, 'iphone');
  const [ev] = w.store.list({ after: 0, limit: 200 }).filter(x => x.kind === 'event');
  assert.notEqual(ev.from, 'jeff');
  const line = toInbound(ev, { eventOk: x => w.events.deliverable(x) });
  assert.deepEqual([line.type, line.source, line.event], ['event', DEVICE_SOURCE, 'heads-up']);
  assert.equal(isReservedSource(BROKE_LEDGER), true, 'no other program can post under it');
});

test('words the lead reads are the lists\' own: an entry with anything else in it is no event', async t => {
  const w = await world(t);
  const entry = { part: 'message', build: BUILD, n: 1, first: T0, last: T0, on: { iphone: 1 }, how: { drawing: 1 }, as: { TypeError: 1 }, nums: [7], told: null, said: [], owed: true };
  assert.notEqual(brokeText(entry, T0), null);
  for (const bad of [{ part: SECRET }, { build: SECRET }, { on: { [SECRET]: 1 } }, { on: {} }, { as: { [SECRET]: 1 } }, { how: { [SECRET]: 1 } }, { nums: [SECRET] }, { nums: SECRET }, { n: SECRET }, { first: SECRET }, { on: { iphone: SECRET } }, { on: { iphone: 0 } }, { as: { TypeError: -1 } }]) {
    assert.equal(brokeText({ ...entry, ...bad }, T0), null, JSON.stringify(bad));
    assert.deepEqual(await w.events.pageBroke({ ...entry, ...bad }), { status: 'refused' });
  }
  assert.equal(brokeText(null, T0), null);
  assert.deepEqual(w.lines(), []);
  const many = Array.from({ length: NUMS_MAX }, (_, i) => i + 1);
  assert.match(brokeText({ ...entry, n: 40, nums: many }, T0), /store the last of them are messages 1, 2, .* and 12\./);
  assert.match(brokeText({ ...entry, n: 40, nums: many.slice(1) }, T0), /store they are messages 2, /);
  const card = brokeText({ ...entry, part: 'approvalcard', as: { Error: 1 }, nums: [] }, T0);
  assert.match(card, /^The page broke: an approval card couldn't be drawn on the owner's iPhone, once since Mar 5 at 11:00, in the page built Mar 5 at 07:00\. The page/);
  assert.match(brokeText({ ...entry, part: 'script', how: { error: 1, promise: 1 }, nums: [], on: { other: 2 }, n: 2 }, T0), /^The page broke: a script of the page failed on the owner's device, 2 times since .* \(an error nobody caught; a promise nobody caught; TypeError\)\./);
});

test('one that could not be told is answered so, owed, and told by the minute\'s pass; after two hours it is let go', async t => {
  const w = await world(t);
  let b = await w.start();
  await writeFile(w.kill, '');
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: false });
  assert.deepEqual([b.view()[0].told, b.view()[0].owed], [null, true]);
  await b.pass();
  assert.deepEqual(w.lines(), []);
  b = await w.start();
  await rm(w.kill);
  w.clock.t += 5 * MIN;
  await b.pass(); await b.pass();
  assert.equal(w.lines().length, 1, 'after a restart too, and once');
  assert.deepEqual([b.view()[0].told, b.view()[0].owed], [T0 + 5 * MIN, false]);
  assert.deepEqual([(await w.file()).parts[0].told, (await w.file()).parts[0].owed], [T0 + 5 * MIN, false], 'and the file knows it');
  w.chatFails = true;
  assert.deepEqual(await b.report({ ...REPORT, part: 'choices' }, 'iphone'), { told: false }, 'a store that is full');
  w.clock.t += OWED_MS;
  w.chatFails = false;
  await b.pass();
  assert.equal(w.lines().length, 1, 'old news: Heads up has it');
  // A maker that throws is one that was not told, and the page is answered all the same.
  const c = createPageBroke({ store: { write: async () => {} }, tell: async () => { throw new Error(SECRET); }, now: () => T0 });
  assert.deepEqual(await c.report(REPORT, 'iphone'), { told: false });
});

test('the caps are its own: six events an hour and twenty a day, and nobody else\'s place is used', async t => {
  const w = await world(t);
  const b = await w.start();
  const build = i => buildAt(T0 - DAY + i * 1000);
  let told = 0;
  for (let i = 0; i < BROKE_HOURLY + 3; i++) if ((await b.report({ ...REPORT, build: build(i) }, 'iphone')).told) told++;
  assert.equal(told, BROKE_HOURLY);
  for (let h = 1; h < 10; h++) { w.clock.t = T0 + h * HOUR; for (let i = 0; i < BROKE_HOURLY; i++) if ((await b.report({ ...REPORT, build: build(100 * h + i) }, 'iphone')).told) told++; }
  assert.equal(told, BROKE_DAILY);
  const others = w.newEvents({ sources: new Map(Array.from({ length: DAILY_TOTAL }, (_, i) => [`fern-${i}`, {}])) });
  await others.load();
  let made = 0;
  for (let i = 0; i < DAILY_TOTAL; i++) if ((await others.post({ source: `fern-${i}`, count: 1 })).status === 'made') made++;
  assert.equal(made, DAILY_TOTAL);
});

test('a clock put back mutes nothing for longer than an hour', async t => {
  const w = await world(t);
  const b = await w.start();
  w.clock.t = T0 + 5 * DAY;
  await b.report({ ...REPORT, build: BUILD }, 'iphone');
  w.clock.t = T0;
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: true });
  assert.equal(w.lines().length, 2);
});

// ---- what is kept ----

test('counts and nothing else are kept, for 14 days, in a file of the owner\'s', async t => {
  const w = await world(t);
  let b = await w.start();
  await b.report(REPORT, 'iphone');
  await b.report({ ...REPORT, n: 8 }, undefined);
  assert.deepEqual(await w.file(), { v: 1, parts: [{ part: 'message', build: BUILD, first: T0, last: T0, n: 2, on: { iphone: 1, other: 1 }, how: { drawing: 2 }, as: { TypeError: 2 }, nums: [7, 8], told: T0, said: [7], owed: true }] });
  assert.equal((await stat(w.path)).mode & 0o777, 0o600);
  for (let n = 20; n < 30; n++) await b.report({ ...REPORT, n }, SECRET);
  assert.deepEqual((await w.file()).parts[0].nums, [7, 8, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]);
  await b.report({ ...REPORT, n: 30 }, 'iphone');
  assert.equal((await w.file()).parts[0].nums[0], 8);
  assert.equal(NUMS_MAX, 12);
  assert.ok(!(await readFile(w.path, 'utf8')).includes(SECRET), 'a kind of device it does not know is "other"');
  b = await w.start();
  w.clock.t = T0 + KEEP_MS - 1;
  await b.report({ ...REPORT, part: 'post', n: undefined, build: BUILD }, 'mac');
  assert.equal((await w.file()).parts.length, 1, 'n: undefined is a field, so that was no report');
  await b.report({ part: 'post', how: 'drawing', build: BUILD, error: 'Error' }, 'mac');
  assert.equal((await w.file()).parts.length, 2);
  w.clock.t += 1;
  await b.report({ part: 'post', how: 'drawing', build: BUILD, error: 'Error' }, 'mac');
  assert.deepEqual((await w.file()).parts.map(p => p.part), ['post']);
  assert.equal(KEEP_MS, 14 * DAY);
});

test('at most so many are kept, and a file full of them can be read again', async t => {
  const w = await world(t);
  const b = createPageBroke({ store: createReminderFile(w.path, { maxBytes: PAGE_BROKE_FILE_MAX_BYTES }), now: () => T0 });
  for (let i = 0; i < ENTRIES_MAX + 5; i++) for (const n of i > ENTRIES_MAX ? Array.from({ length: NUMS_MAX }, (_, k) => 9_999_900 + k) : [7]) await b.report({ ...REPORT, build: buildAt(T0 - DAY + i * 1000), n }, 'iphone');
  const { parts } = await w.file();
  assert.equal(parts.length, ENTRIES_MAX);
  assert.equal(parts[0].build, buildAt(T0 - DAY + 5000), 'the oldest went');
  assert.ok((await stat(w.path)).size < PAGE_BROKE_FILE_MAX_BYTES / 2);
  assert.equal((await w.start()).view().length, ENTRIES_MAX);
  assert.deepEqual(w.logs, []);
});

test('a file that can\'t be written is said once and kept in memory; one that can\'t be read is set aside', async t => {
  const w = await world(t);
  let b = await w.start();
  assert.deepEqual([b.view(), w.logs], [null, []], 'no file yet is nothing wrong');
  w.fails = true;
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: true });
  await b.report(REPORT, 'iphone');
  assert.deepEqual(w.logs, ['page broke: the file could not be written (ENOSPC); it is kept in memory until it can be']);
  assert.equal(b.view()[0].n, 2);
  w.fails = false;
  await b.report(REPORT, 'iphone');
  const good = (await w.file()).parts[0];
  for (const bad of ['{', { v: 2, parts: [] }, { v: 1 }, ...[{ part: SECRET }, { build: SECRET }, { n: 0 }, { on: { [SECRET]: 1 } }, { as: {} }, { how: { x: 1 } }, { nums: [SECRET] }, { nums: Array.from({ length: NUMS_MAX + 1 }, (_, i) => i + 1) }, { said: [SECRET] }, { said: null }, { told: SECRET }, { owed: 1 }, { note: SECRET }, { first: null }].map(more => ({ v: 1, parts: [{ ...good, ...more }] }))]) {
    w.logs.length = 0;
    await writeFile(w.path, typeof bad === 'string' ? bad : JSON.stringify(bad));
    b = await w.start();
    assert.equal(b.view(), null, JSON.stringify(bad));
    assert.equal(w.logs.length, 1);
    assert.ok((await readdir(join(w.dir, 'data'))).includes('page-broke.json.damaged'));
  }
});

test('a file from before the named numbers were kept is read, and no number in it counts as told', async t => {
  const w = await world(t);
  await (await w.start()).report(REPORT, 'iphone');
  const { said, ...old } = (await w.file()).parts[0];
  assert.deepEqual(said, [7]);
  await writeFile(w.path, JSON.stringify({ v: 1, parts: [old] }));
  const b = await w.start();
  assert.deepEqual([b.view().length, w.logs], [1, []]);
  assert.deepEqual(await b.report(REPORT, 'iphone'), { told: false });
});

test('for Heads up: the last to break first, a day long, with no id of a build and no number', async t => {
  const w = await world(t);
  const b = await w.start();
  await b.report(REPORT, 'iphone');
  w.clock.t += MIN;
  await b.report({ part: 'feed', how: 'drawing', build: BUILD, error: 'Error' }, 'ipad');
  assert.deepEqual(b.view(), [
    { part: 'feed', built: T0 - 4 * HOUR, n: 1, first: T0 + MIN, last: T0 + MIN, on: ['ipad'], told: T0 + MIN, owed: false },
    { part: 'message', built: T0 - 4 * HOUR, n: 1, first: T0, last: T0, on: ['iphone'], told: T0, owed: false }
  ]);
  assert.match(page.brokeRow(b.view(), w.clock.t).line, /and 1 other$/, 'the page reads it');
  assert.equal(SHOW_MS, DAY);
  w.clock.t = T0 + SHOW_MS;
  assert.deepEqual(b.view().map(p => p.part), ['feed']);
  w.clock.t += MIN;
  assert.equal(b.view(), null);
});

// ---- the route ----

async function routes(t, { enabled = true } = {}) {
  const e = await makeChatEnv(); t.after(() => e.close());
  const w = await world(t, { enabled });
  const broke = await w.start();
  const logs = [];
  const r = createPageBrokeRoutes({ broke, devices: e.devices, login: 'owner@example.test', now: () => w.clock.t, log: l => logs.push(l) });
  const heads = createProactiveRoutes({ view: () => ({ status: 'off' }), broke: broke.view, devices: e.devices });
  e.extra.push(async (req, res) => { for (const x of [r, heads]) if (x.owns(req.url)) { await x.handler(req, res); return true; } return false; });
  const phone = await e.pair('Fern phone'), tablet = await e.pair('Moss tablet');
  const as = (d, on) => ({ cookie: on === null ? d.cookie : `${d.cookie}; ${KIND_COOKIE}=${on}`, 'tailscale-user-login': 'owner@example.test' });
  const post = (headers, body = REPORT, method = 'POST') => e.call({ method, path: PAGE_BROKE_PATH, headers, body });
  return { e, w, broke, logs, phone, tablet, as, post, me: as(phone, 'iphone') };
}

test('the route: a paired device of his alone, no Shortcut key, and a report not on the lists refused whole', async t => {
  const { e, w, broke, logs, me, post } = await routes(t);
  for (const [headers, status] of [[{ ...me, cookie: `${KIND_COOKIE}=iphone` }, 401], [{ ...me, 'tailscale-user-login': 'x@example.test' }, 403], [{ ...me, origin: 'https://evil.example' }, 403], [{ ...me, 'Content-Type': 'text/plain' }, 415], [{ ...me, authorization: 'Bearer x' }, 403]]) assert.equal((await post(headers)).status, status);
  assert.equal((await post(me, REPORT, 'PUT')).status, 405);
  for (const body of [{ ...REPORT, part: 'shed' }, { ...REPORT, message: SECRET }, { ...REPORT, error: 'DeployNow' }, []]) {
    const r = await post(me, body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.ok(!r.text.includes(SECRET));
  }
  assert.equal((await post(me, { ...REPORT, part: 'x'.repeat(300) })).status, 413);
  assert.deepEqual([broke.view(), w.lines()], [null, []], 'none of them left a thing');
  w.clock.t += HOUR;
  const ok = await post(me);
  assert.deepEqual([ok.status, ok.json, ok.headers['cache-control']], [200, { told: true }, 'no-store']);
  assert.deepEqual(broke.view()[0].on, ['iphone']);
  assert.deepEqual(logs, []);
  const bad = createPageBrokeRoutes({ broke: { on: true, report: async () => { throw new Error(SECRET); } }, devices: e.devices, log: l => logs.push(l) });
  e.extra.unshift(async (req, res) => { await bad.handler(req, res); return true; });
  const failed = await post(me);
  assert.deepEqual([failed.status, failed.json, logs], [500, { error: 'internal error' }, ['page broke: a report could not be taken (Error)']]);
});

test('seven in an hour: the seventh is refused and not counted, and the other device has its own six', async t => {
  const { w, broke, me, as, tablet, post } = await routes(t);
  assert.equal(REPORTS_HOURLY, 6);
  for (let i = 0; i < REPORTS_HOURLY; i++) assert.equal((await post(me, { ...REPORT, n: i + 1 })).status, 200);
  assert.equal((await post(me)).status, 429);
  assert.equal(broke.view()[0].n, 6);
  assert.equal((await post(as(tablet, 'ipad'))).status, 200);
  assert.deepEqual([broke.view()[0].n, broke.view()[0].on], [7, ['iphone', 'ipad']]);
  assert.equal(w.lines().length, 1);
  w.clock.t += HOUR;
  assert.equal((await post(me)).status, 200);
});

test('a page that does not say what it is on is counted as a device, and its name is never used', async t => {
  const { w, phone, as, post, broke } = await routes(t);
  assert.equal((await post(as(phone, null))).status, 200);
  assert.equal((await post(as(phone, 'watch'))).status, 200);
  assert.deepEqual(broke.view()[0].on, ['other']);
  assert.match(w.lines()[0], /on the owner's device, once/);
  assert.ok(!`${w.lines()}${await readFile(w.path, 'utf8')}`.includes('Fern'));
});

test('Heads up has it, and only while there is some; off, nothing is taken, told or shown', async t => {
  const on = await routes(t);
  const read = r => r.e.call({ path: PROACTIVE_PATH, headers: r.me });
  assert.deepEqual((await read(on)).json, { status: 'off' }, 'as from a server without it');
  await on.post(on.me);
  assert.deepEqual((await read(on)).json, { status: 'off', broke: JSON.parse(JSON.stringify(on.broke.view())) });
  const off = await routes(t, { enabled: false });
  assert.equal((await off.post(off.me)).status, 404, 'the page then asks no more');
  assert.equal(await off.broke.report(REPORT, 'iphone'), null);
  await off.broke.pass();
  assert.deepEqual([off.broke.view(), off.w.lines(), (await read(off)).json], [null, [], { status: 'off' }]);
  await assert.rejects(stat(off.w.path));
  assert.equal(PAGE_BROKE_ON, true);
});

// ---- the wiring ----

test('server.mjs: read before it listens, told through the events, looked at each minute, not in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('await pageBrokeFile.sweep();') < at('await pageBroke.load();') && at('await pageBroke.load();') < at('server.listen(PORT'));
  assert.match(src, /const pageBroke = createPageBroke\(\{ store: pageBrokeFile, tell: async entry => \(events \? events\.pageBroke\(entry\) : \{ status: 'off' \}\) \}\);/);
  assert.match(src, /const pageBrokeRoutes = createPageBrokeRoutes\(\{ broke: pageBroke, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  assert.match(src, /if \(chatSettings\.on\) setInterval\(\(\) => \{ pageBroke\.pass\(\)\.catch\(.*PAGE_BROKE_PASS_MS\)\.unref\(\);/);
  assert.match(src, /if \(pageBrokeRoutes\.owns\(new URL\(req\.url, 'http:\/\/localhost'\)\.pathname\)\) return pageBrokeRoutes\.handler\(req, res\);/);
  assert.match(src, /\n {2}broke: pageBroke\.view,\n/);
  assert.equal([...src.matchAll(/\bpageBroke\b/g)].length, 6, 'and nowhere else');
  assert.equal(JSON.stringify(pageConfig({ broke: SECRET, pageBroke: SECRET })).includes(SECRET), false);
});

guardLivePort(test, assert);
