// What gets opened (lib/used.mjs, lib/used-routes.mjs; NEXT §201): a fixed name and a number for
// each day, and nothing else. The file is in a temp folder; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createUsed, cleanCounts, dayLine, USED_NAMES, USED_DAYS, SEND_MAX, DAY_MAX, USED_FILE_MAX_BYTES } from '../lib/used.mjs';
import { createUsedRoutes, USED_PATH } from '../lib/used-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { pageConfig } from '../routes.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

// Local times, so the days are this machine's whatever its zone.
const at = (d, h = 12) => new Date(2031, 2, d, h).getTime();
const dayOf = d => `2031-03-${String(d).padStart(2, '0')}`;

async function make(t, { now = at(5) } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'used-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  await mkdir(join(dir, 'data'));
  const path = join(dir, 'data', 'used.json');
  const clock = { t: now };
  const lines = [];
  const world = { diskFails: false };
  const file = createReminderFile(path, { maxBytes: USED_FILE_MAX_BYTES });
  const store = { ...file, write: async v => { if (world.diskFails) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return file.write(v); } };
  const start = async () => { const u = createUsed({ store, now: () => clock.t, log: l => lines.push(l) }); await u.load(); return u; };
  return { dir, path, clock, lines, world, start, u: await start(), file: async () => JSON.parse(await readFile(path, 'utf8')) };
}

test('the list of names is fixed, and a send is names from it with whole numbers, or nothing', () => {
  assert.deepEqual(USED_NAMES, ['overview', 'chat', 'feed', 'files', 'board', 'desk', 'needs', 'desks', 'morning', 'agents', 'usage', 'schedule', 'loops', 'headsup', 'tryonce', 'switches',
    'boardanswer', 'sheetanswer', 'story', 'find', 'picks', 'onebyone', 'listen', 'bell', 'paper', 'moved',
    'beforebed', 'steppingout', 'since', 'without', 'outside', 'onthedesk', 'takemethere', 'chatanswer', 'askjarvis', 'askagain', 'notnow', 'dropit', 'stillopen', 'chatrun', 'calendar', 'week', 'needsmore']);
  assert.ok(Object.isFrozen(USED_NAMES));
  assert.deepEqual([USED_DAYS, SEND_MAX, DAY_MAX], [60, 500, 99_999]);
  assert.deepEqual(cleanCounts({ chat: 2, overview: 1 }), { chat: 2, overview: 1 });
  assert.deepEqual(cleanCounts({ chat: SEND_MAX }), { chat: SEND_MAX });
  assert.deepEqual(cleanCounts(Object.fromEntries(USED_NAMES.map(n => [n, 1]))), Object.fromEntries(USED_NAMES.map(n => [n, 1])));
  // One bad name or number refuses the whole send: nothing of it is counted.
  const bad = [null, undefined, 'chat', 5, [], [['chat', 1]], {}, { chat: 0 }, { chat: -1 }, { chat: 1.5 }, { chat: '2' }, { chat: SEND_MAX + 1 }, { chat: NaN }, { chat: null }, { chat: true },
    { chat: 1, 'Tulips by the shed': 1 }, { 'desk/fern': 1 }, { Chat: 1 }, { chat: 1, __proto__x: 1 }, { toString: 1 }, { constructor: 1 }];
  for (const [i, b] of bad.entries()) assert.equal(cleanCounts(b), null, `bad ${i}`);
});

test('counts add up under the day they arrive on, and the file holds names and numbers only', async t => {
  const m = await make(t);
  assert.deepEqual(m.u.view(), { names: [...USED_NAMES], days: [] });
  assert.equal(await m.u.add({ chat: 2, overview: 1 }), true);
  assert.equal(await m.u.add({ chat: 3, desk: 1 }), true);
  assert.deepEqual(m.u.view().days, [{ day: dayOf(5), counts: { chat: 5, overview: 1, desk: 1 } }]);
  assert.deepEqual(await m.file(), { v: 1, logged: null, days: { [dayOf(5)]: { chat: 5, overview: 1, desk: 1 } } });
  // A send that is not one counts nothing and writes nothing.
  const before = await readFile(m.path, 'utf8');
  assert.equal(await m.u.add({ chat: 1, nope: 1 }), false);
  assert.equal(await m.u.add(null), false);
  assert.equal(await readFile(m.path, 'utf8'), before);
  // The next day is its own; the view is a copy.
  m.clock.t = at(6, 0);
  await m.u.add({ feed: 4 });
  assert.deepEqual(m.u.view().days, [{ day: dayOf(5), counts: { chat: 5, overview: 1, desk: 1 } }, { day: dayOf(6), counts: { feed: 4 } }]);
  m.u.view().days[0].counts.chat = 99;
  m.u.view().names.push('x');
  assert.equal(m.u.view().days[0].counts.chat, 5);
  assert.equal(m.u.view().names.length, USED_NAMES.length);
  // The day is this machine's own, to the last half hour of it and the first of the next.
  m.clock.t = at(6, 23) + 30 * 60e3;
  await m.u.add({ feed: 1 });
  m.clock.t = at(7, 0) + 30 * 60e3;
  await m.u.add({ board: 1 });
  assert.deepEqual(m.u.view().days.slice(1), [{ day: dayOf(6), counts: { feed: 5 } }, { day: dayOf(7), counts: { board: 1 } }]);
  m.clock.t = at(6, 0);
  // Sends add up, to any number.
  for (let i = 0; i < 3; i++) await m.u.add({ feed: SEND_MAX });
  assert.equal(m.u.view().days[1].counts.feed, 5 + 3 * SEND_MAX);
  assert.deepEqual(await readdir(join(m.dir, 'data')), ['used.json']);
});

test('a name in a day never counts past its limit', async t => {
  const m = await make(t);
  await writeFile(m.path, JSON.stringify({ v: 1, logged: null, days: { [dayOf(5)]: { chat: DAY_MAX - 1 } } }));
  const u = await m.start();
  await u.add({ chat: 5 });
  assert.equal(u.view().days[0].counts.chat, DAY_MAX);
});

test('a day that is over gets one line in the log, names and numbers, at the next day\'s first count', async t => {
  const m = await make(t);
  await m.u.add({ chat: 2, overview: 7, tryonce: 1 });
  assert.deepEqual(m.lines, []);
  m.clock.t = at(6);
  await m.u.add({ chat: 1 });
  assert.deepEqual(m.lines, [`used: ${dayOf(5)}: overview 7, chat 2, tryonce 1`]);
  await m.u.add({ chat: 1 });
  assert.equal(m.lines.length, 1, 'once');
  // Across a restart too, and days with no count are skipped.
  const u = await m.start();
  await u.add({ feed: 1 });
  assert.equal(m.lines.length, 1);
  m.clock.t = at(9);
  await u.add({ board: 1 });
  assert.deepEqual(m.lines.slice(1), [`used: ${dayOf(6)}: chat 2, feed 1`]);
  assert.equal((await m.file()).logged, dayOf(6));
  assert.equal(dayLine('2031-03-05', { chat: 2, overview: 0, nope: 3 }), 'used: 2031-03-05: chat 2');
  // A clock set back logs nothing twice and nothing early.
  m.clock.t = at(8);
  await u.add({ board: 1 });
  assert.equal(m.lines.length, 2);
  assert.deepEqual(u.view().days.map(d => d.day), [dayOf(5), dayOf(6), dayOf(8), dayOf(9)]);
});

test('sixty days are kept, and an older one leaves with the next write', async t => {
  const m = await make(t, { now: new Date(2031, 0, 1, 12).getTime() });
  for (let d = 0; d < USED_DAYS + 3; d++) {
    m.clock.t = new Date(2031, 0, 1 + d, 12).getTime();
    await m.u.add({ overview: 1 });
  }
  const days = m.u.view().days.map(d => d.day);
  assert.equal(days.length, USED_DAYS);
  assert.equal(days[0], '2031-01-04');
  assert.equal(days.at(-1), '2031-03-04');
  assert.equal(Object.keys((await m.file()).days).length, USED_DAYS);
  // The fullest file, as it is really written, fits with room to spare, and is read again whole.
  const full = Object.fromEntries(USED_NAMES.map(n => [n, DAY_MAX]));
  await writeFile(m.path, JSON.stringify({ v: 1, logged: days.at(-1), days: Object.fromEntries(days.map(d => [d, full])) }));
  const u = await m.start();
  await u.add({ overview: 1 });
  const { size } = await stat(m.path);
  assert.ok(size > Buffer.byteLength(JSON.stringify(await m.file())), 'written indented');
  assert.ok(size * 1.5 < USED_FILE_MAX_BYTES, String(size));
  const again = await m.start();
  assert.deepEqual(again.view().days, days.map(day => ({ day, counts: full })));
});

test('a restart keeps the count; a file that can\'t be written is said once and counted in memory', async t => {
  const m = await make(t);
  await m.u.add({ chat: 2 });
  const u = await m.start();
  assert.deepEqual(u.view().days, [{ day: dayOf(5), counts: { chat: 2 } }]);
  m.world.diskFails = true;
  assert.equal(await u.add({ chat: 1 }), true);
  assert.equal(await u.add({ chat: 1 }), true);
  assert.deepEqual(m.lines, ['used: the count\'s file could not be written (ENOSPC); it is kept in memory until it can be']);
  assert.equal(u.view().days[0].counts.chat, 4);
  assert.equal((await m.file()).days[dayOf(5)].chat, 2);
  m.world.diskFails = false;
  await u.add({ chat: 1 });
  assert.equal((await m.file()).days[dayOf(5)].chat, 5);
  m.world.diskFails = true;
  await u.add({ chat: 1 });
  assert.equal(m.lines.length, 2, 'said again after a write that worked');
});

test('a file that is not as written is set aside, and the count starts again', async t => {
  const bad = [
    '{"v":1,"logged":null,"days":{"2031-03-05":{"chat":2,"Tulips by the shed":"1"}}}', '{"v":2,"logged":null,"days":{}}', '{"v":1,"logged":"soon","days":{}}', '{"v":1,"logged":null,"days":[]}',
    '{"v":1,"logged":null,"days":{"today":{"chat":1}}}', '{"v":1,"logged":null,"days":{"2031-03-05":{"chat":0}}}', '{"v":1,"logged":null,"days":{"2031-03-05":{"chat":"2"}}}',
    '{"v":1,"logged":null,"days":{"2031-03-05":[]}}', `{"v":1,"logged":null,"days":{"2031-03-05":{"chat":${DAY_MAX + 1}}}}`, '{"v":1,"days":{}}', 'not json', '[]'
  ];
  for (const [i, text] of bad.entries()) {
    const m = await make(t);
    await writeFile(m.path, text);
    const u = await m.start();
    assert.deepEqual(u.view().days, [], `bad ${i}`);
    assert.deepEqual(m.lines, ['used: the count\'s file could not be read as written; it is set aside and the count starts again'], `bad ${i}`);
    assert.deepEqual((await readdir(join(m.dir, 'data'))).sort(), ['used.json.damaged'], `bad ${i}`);
    assert.equal(await readFile(`${m.path}.damaged`, 'utf8'), text);
    await u.add({ chat: 1 });
    assert.deepEqual(await m.file(), { v: 1, logged: null, days: { [dayOf(5)]: { chat: 1 } } });
  }
  // No file at all is a first start: quiet.
  const m = await make(t);
  assert.deepEqual(m.lines, []);
  // A file whose days are out of order reads in order.
  await writeFile(m.path, JSON.stringify({ v: 1, logged: dayOf(3), days: { [dayOf(4)]: { chat: 1 }, [dayOf(3)]: { feed: 1 } } }));
  const u = await m.start();
  assert.deepEqual(u.view().days.map(d => d.day), [dayOf(3), dayOf(4)]);
  await u.add({ chat: 1 });
  assert.deepEqual(m.lines, [`used: ${dayOf(4)}: chat 1`], 'the day already logged is not logged again');
});

test('a name this server does not know, from a newer one, is skipped: the rest of the count stays', async t => {
  const m = await make(t);
  await writeFile(m.path, JSON.stringify({ v: 1, logged: null, days: { [dayOf(3)]: { sundial: 4 }, [dayOf(4)]: { chat: 2, sundial: 3, 'Tulips by the shed': 1 } } }));
  const u = await m.start();
  assert.deepEqual(u.view().days, [{ day: dayOf(4), counts: { chat: 2 } }]);
  assert.deepEqual(m.lines, []);
  assert.deepEqual(await readdir(join(m.dir, 'data')), ['used.json'], 'and nothing is set aside');
  await u.add({ chat: 1 });
  assert.deepEqual((await m.file()).days, { [dayOf(4)]: { chat: 2 }, [dayOf(5)]: { chat: 1 } });
  assert.deepEqual(m.lines, [`used: ${dayOf(4)}: chat 2`], 'nor does its line name it');
});

test('sends at once are each counted', async t => {
  const m = await make(t);
  await Promise.all(Array.from({ length: 20 }, () => m.u.add({ chat: 1, board: 2 })));
  assert.deepEqual(m.u.view().days, [{ day: dayOf(5), counts: { chat: 20, board: 40 } }]);
  assert.deepEqual((await m.file()).days[dayOf(5)], { chat: 20, board: 40 });
});

// ---- the route ----

async function env(t, { devices = true, login = 'owner@example.com', used = null, log = () => {} } = {}) {
  const e = await makeChatEnv();
  const got = [];
  const stand = used ?? { add: async c => { const ok = cleanCounts(c) !== null; if (ok) got.push(c); return ok; }, view: () => ({ names: ['chat'], days: [{ day: '2031-03-05', counts: { chat: 2 } }] }) };
  const routes = createUsedRoutes({ used: stand, devices: devices ? e.devices : null, login, log });
  e.extra.push(async (req, res) => (routes.owns(new URL(req.url, 'http://x').pathname) ? (await routes.handler(req, res), true) : false));
  t.after(() => e.close());
  return Object.assign(e, { got });
}
const SERVE = { 'x-forwarded-for': '100.64.0.9', 'x-forwarded-host': 'mini.example-tailnet.ts.net', 'x-forwarded-proto': 'https' };
const OWNER = { ...SERVE, 'tailscale-user-login': 'owner@example.com', 'sec-fetch-site': 'same-origin' };

test('the route: a paired device\'s page sends its counts and reads the days; nobody else does either', async t => {
  const e = await env(t);
  const { cookie } = await e.pair('Test phone');
  const me = { ...OWNER, cookie };
  const post = (headers, body = { counts: { chat: 2 } }) => e.call({ method: 'POST', path: USED_PATH, headers, body });
  const ok = await post(me);
  assert.deepEqual([ok.status, ok.json, ok.headers['cache-control']], [200, { ok: true }, 'no-store']);
  assert.deepEqual(e.got, [{ chat: 2 }]);
  const read = await e.call({ path: USED_PATH, headers: me });
  assert.deepEqual([read.status, read.json, read.headers['cache-control']], [200, { names: ['chat'], days: [{ day: '2031-03-05', counts: { chat: 2 } }] }, 'no-store']);
  // Not paired, not the owner, a Shortcut key, another site, not JSON.
  const refused = [[{ ...OWNER }, 401], [{ ...OWNER, cookie: 'cr_device=forged' }, 401], [{ ...me, 'tailscale-user-login': 'someone@example.com' }, 403], [{ ...SERVE, 'sec-fetch-site': 'same-origin', cookie }, 403],
    [{ ...me, authorization: 'Bearer x' }, 403], [{ ...me, 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' }, 403], [{ ...me, 'Content-Type': 'text/plain' }, 415]];
  for (const [headers, status] of refused) {
    const no = await post(headers);
    assert.deepEqual([no.status, no.json.ok, no.headers['cache-control']], [status, undefined, 'no-store'], JSON.stringify(headers));
  }
  for (const [headers, status] of refused.slice(0, 4)) assert.deepEqual([(await e.call({ path: USED_PATH, headers })).status, (await e.call({ path: USED_PATH, headers })).json.days], [status, undefined]);
  assert.deepEqual(e.got, [{ chat: 2 }], 'none of them was counted');
  // A body that is not a send: 400, and nothing counted.
  for (const body of [{}, { counts: {} }, { counts: { chat: 0 } }, { counts: { 'Tulips by the shed': 1 } }, { counts: { chat: 1 }, device: 'x' }, { count: { chat: 1 } }, [], 'x', null]) {
    const no = await post(me, body);
    assert.deepEqual([no.status, no.json], [400, { error: 'counts must be a number for each known name' }], JSON.stringify(body));
  }
  assert.equal((await post(me, { counts: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`name-${i}`, 1])) })).status, 413, 'a body too long to be one');
  assert.equal(e.got.length, 1);
  for (const method of ['PUT', 'DELETE', 'PATCH']) assert.equal((await e.call({ method, path: USED_PATH, headers: me, body: {} })).status, 405, method);
  const routes = createUsedRoutes({ used: {} });
  assert.deepEqual(['/api/used', '/api/usedx', '/api/used/chat'].map(routes.owns), [true, false, false]);
  const off = await env(t, { devices: false, login: null });
  for (const headers of [{}, SERVE]) assert.equal((await off.call({ path: USED_PATH, headers })).status, 401);
});

test('the route: the names it takes are the ones it says, and all of them fit in one send', async t => {
  const m = await make(t);
  const e = await env(t, { used: m.u });
  const { cookie } = await e.pair('Test phone');
  const me = { ...OWNER, cookie };
  const { names } = (await e.call({ path: USED_PATH, headers: me })).json;
  assert.deepEqual(names, USED_NAMES);
  // The page's own question gets the names alone; one that reads the count, or an older page, gets the days too.
  await m.u.add({ chat: 2 });
  const asked = await e.call({ path: `${USED_PATH}?names`, headers: me });
  assert.deepEqual([asked.status, asked.json, asked.headers['cache-control']], [200, { names: USED_NAMES }, 'no-store']);
  assert.deepEqual((await e.call({ path: USED_PATH, headers: me })).json, { names: USED_NAMES, days: [{ day: dayOf(5), counts: { chat: 2 } }] });
  for (const headers of [OWNER, { ...me, 'tailscale-user-login': 'someone@example.com' }]) assert.equal((await e.call({ path: `${USED_PATH}?names`, headers })).json.names, undefined);
  const post = counts => e.call({ method: 'POST', path: USED_PATH, headers: me, body: { counts } });
  assert.equal((await post(Object.fromEntries(names.map(n => [n, SEND_MAX])))).status, 200);
  // An older page, which knows the first names alone, is counted as ever.
  assert.equal((await post({ overview: 1, moved: 1 })).status, 200);
  assert.deepEqual([m.u.view().days[0].counts.overview, m.u.view().days[0].counts.dropit], [SEND_MAX + 1, SEND_MAX]);
});

test('the route: a count that throws is a 500 in fixed words, and no device is ever handed on', async t => {
  const said = [], seen = [];
  const e = await env(t, { login: null, used: { add: async (...a) => { seen.push(a); throw new Error('/private/words boom'); }, view: () => ({}) }, log: (...a) => said.push(a.join(' ')) });
  const { cookie } = await e.pair('Test phone');
  const r = await e.call({ method: 'POST', path: USED_PATH, headers: { cookie, 'sec-fetch-site': 'same-origin' }, body: { counts: { chat: 1 } } });
  assert.deepEqual([r.status, r.json], [500, { error: 'internal error' }]);
  assert.deepEqual(said, ['used: a count could not be taken (Error)']);
  assert.deepEqual(seen, [[{ chat: 1 }]], 'the counts alone: not the device, its name or the time');
});

// ---- the wiring ----

test('server.mjs: a file of its own, loaded once, behind the paired-device rule, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  const code = src.split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.ok(code.includes("const usedFile = createReminderFile(join(HERE, 'data', 'used.json'), { maxBytes: USED_FILE_MAX_BYTES });"));
  assert.ok(code.includes('await usedFile.sweep();'));
  assert.ok(code.includes('const used = createUsed({ store: usedFile });'));
  assert.ok(code.includes('await used.load();'));
  assert.ok(code.includes('const usedRoutes = createUsedRoutes({ used, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });'));
  assert.ok(code.includes("if (usedRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return usedRoutes.handler(req, res);"));
  assert.deepEqual(code.match(/(?<![\w/'])used\.\w+/g), ['used.load'], 'the server itself reads nothing of the count');
  assert.equal(JSON.stringify(pageConfig({ used: { x: 1 } })).includes('used'), false);
});

test('.gitignore keeps its file out of the repo', async () => {
  const ignore = await readFile(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.ok(ignore.split('\n').some(l => ['server/data/', 'server/data', '/server/data/', 'data/'].includes(l.trim())));
});

guardLivePort(test, assert);
