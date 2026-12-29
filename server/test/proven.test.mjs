// Used on this device (lib/proven.mjs, proven-routes.mjs, the hook in routes.mjs's readBody, `used` in
// tried-routes.mjs; docs/readme/used-on-this-device.md). Devices, words and times are invented, the file is in
// a temp folder, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProven, kindOf, KIND_COOKIE, NO_END, PAGE_THINGS, PROVEN_FILE_MAX_BYTES, PROVEN_ON, SERVER_THINGS } from '../lib/proven.mjs';
import { createProvenRoutes, PROVEN_PATH, SENDS_HOURLY } from '../lib/proven-routes.mjs';
import { createTriedRoutes, TRIED_PATH } from '../lib/tried-routes.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createReadyRoutes } from '../lib/ready-routes.mjs';
import { createRemindersRoutes } from '../lib/reminders-routes.mjs';
import { createTellWhenRoutes } from '../lib/tell-when-routes.mjs';
import { createPapersRoutes } from '../lib/papers-routes.mjs';
import { BODY_READ, json, pageConfig, readBody } from '../routes.mjs';
import { TRY_ROWS } from '../lib/tried-text.mjs';
import { makeChatEnv, call } from './helpers/chat-env.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const T0 = new Date(2031, 2, 5, 11).getTime(); // 5 March 2031, local
const DAY = 24 * 3600e3;
const only = (on, day = '2031-03-05') => ({ [on]: { first: day, last: day } });

async function make(t, { devices = null, login = null, ...more } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'proven-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const m = { path: join(dir, 'data', 'proven.json'), dir, clock: { t: T0 }, logs: [], fails: false, writes: 0 };
  m.start = async () => {
    const file = createReminderFile(m.path, { maxBytes: PROVEN_FILE_MAX_BYTES });
    const store = { ...file, write: async v => { m.writes++; if (m.fails) throw Object.assign(new Error('/private/words'), { code: 'ENOSPC' }); return file.write(v); } };
    const p = createProven({ store, devices, login, now: () => m.clock.t, log: l => m.logs.push(l), ...more });
    await p.load();
    return p;
  };
  m.file = async () => JSON.parse(await readFile(m.path, 'utf8'));
  return m;
}

// The real chat routes with the watch before them, as server.mjs has it.
async function env(t, { opts = {}, routes = {} } = {}) {
  const e = await makeChatEnv({ routes });
  t.after(() => e.close());
  const m = await make(t, { devices: e.devices, ...opts });
  const proven = await m.start();
  e.extra.push(async (req, res) => { proven.watch(req, res); return false; });
  const pair = async name => (await e.pair(name)).cookie;
  const mount = r => e.extra.push(async (req, res) => (r.owns(new URL(req.url, 'http://x').pathname) ? (await r.handler(req, res), true) : false));
  const things = async () => { await proven.idle(); return proven.view().things; };
  return { e, m, proven, pair, mount, things };
}
const from = (cookie, on) => ({ cookie: on === null ? cookie : `${cookie}; ${KIND_COOKIE}=${on}` });

// ---- the table ----

test('the table: names alone, every row of Try it once in it or said to have no end, and no approval', async () => {
  const all = [...SERVER_THINGS, ...PAGE_THINGS];
  assert.equal(new Set(all).size, all.length);
  for (const n of all) assert.match(n, /^[a-z]{3,8}$/);
  for (const { id } of TRY_ROWS) assert.notEqual(all.includes(id), NO_END.includes(id), `${id}: in the table, or in NO_END with the reason`);
  // No address in it is an approval's, a restart's, a switch's or anything else behind Face ID.
  const src = await readFile(new URL('../lib/proven.mjs', import.meta.url), 'utf8');
  const paths = [...src.matchAll(/'(?:GET|POST) (\/api\/[^']*)'/g)].map(m => m[1]);
  assert.deepEqual(paths.sort(), ['/api/chat/choice', '/api/chat/messages', '/api/device-check/report', '/api/papers/', '/api/ready', '/api/reminders', '/api/tell-when']);
});

// ---- what is kept ----

test('a name, a kind of device, the first day and the last: the same end twice in a day changes nothing', async t => {
  const m = await make(t);
  const p = await m.start();
  assert.deepEqual(p.view(), { today: '2031-03-05', things: {} });
  p.note(['find'], 'iphone');
  await p.idle();
  assert.deepEqual(await m.file(), { v: 1, things: { find: only('iphone') } }, 'nothing else is in the file');
  assert.equal((await stat(m.path)).mode & 0o777, 0o600);
  m.clock.t += 3600e3;
  p.note(['find'], 'iphone');
  await p.idle();
  assert.equal(m.writes, 1, 'no second write that day');
  m.clock.t += 2 * DAY;
  p.note(['find'], 'iphone');
  p.note(['find'], 'ipad');
  await p.idle();
  assert.equal(m.writes, 2, 'one write for what came together');
  assert.deepEqual(p.view(), { today: '2031-03-07', things: { find: { iphone: { first: '2031-03-05', last: '2031-03-07' }, ipad: { first: '2031-03-07', last: '2031-03-07' } } } });
  // After a restart, the same.
  assert.deepEqual((await m.start()).view(), p.view());
  // A clock that was wrong, put right.
  m.clock.t = T0 - 3 * DAY;
  p.note(['find'], 'iphone');
  assert.deepEqual(p.view().things.find.iphone, { first: '2031-03-02', last: '2031-03-02' });
  // Not in the table, not a kind of device: nothing.
  const before = p.view();
  p.note(['deploy', 'constructor', '__proto__', 'speak'], 'iphone');
  for (const on of ['watch', 'other', null, undefined, 'constructor']) p.note(['bell'], on);
  assert.deepEqual(p.view(), before);
});

test('days are the local calendar\'s, across a clock change', async t => {
  const m = await make(t);
  const p = await m.start();
  for (const [at, day] of [[new Date(2031, 2, 8, 23, 59, 59), '2031-03-08'], [new Date(2031, 2, 9, 0, 0, 1), '2031-03-09'], [new Date(2031, 2, 9, 23, 30), '2031-03-09'], [new Date(2031, 2, 10, 0, 30), '2031-03-10']]) {
    m.clock.t = at.getTime();
    p.note(['bell'], 'ipad');
    assert.equal(p.view().things.bell.ipad.last, day);
    assert.equal(p.view().today, day);
  }
  assert.equal(p.view().things.bell.ipad.first, '2031-03-08');
});

test('a file that can\'t be written is said once and tried again; one that can\'t be read is kept beside', async t => {
  const m = await make(t);
  let p = await m.start();
  m.fails = true;
  p.note(['find'], 'iphone'); await p.idle();
  p.note(['find'], 'iphone'); await p.idle();
  assert.equal(m.writes, 2, 'tried again with the next use, the same day too');
  assert.deepEqual(m.logs, ['used on this device: the file could not be written (ENOSPC); it is kept in memory until it can be']);
  assert.deepEqual(p.view().things, { find: only('iphone') });
  m.fails = false;
  p.note(['find'], 'iphone'); await p.idle();
  assert.deepEqual((await m.file()).things, { find: only('iphone') });
  // A name from a newer server is left out, the rest stays.
  await writeFile(m.path, JSON.stringify({ v: 1, things: { find: only('iphone'), kites: only('ipad') } }));
  p = await m.start();
  assert.deepEqual(p.view().things, { find: only('iphone') });
  for (const bad of ['{', '[]', { v: 2, things: {} }, { v: 1 }, { v: 1, things: { find: { watch: { first: '2031-03-05', last: '2031-03-05' } } } }, { v: 1, things: { find: { iphone: { first: '2031-03-06', last: '2031-03-05' } } } }, { v: 1, things: { find: { iphone: 'x' } } }, { v: 1, things: { find: null } }]) {
    m.logs.length = 0;
    await writeFile(m.path, typeof bad === 'string' ? bad : JSON.stringify(bad));
    assert.deepEqual((await m.start()).view().things, {}, JSON.stringify(bad));
    assert.equal(m.logs.length, 1);
    assert.ok((await readdir(join(m.dir, 'data'))).includes('proven.json.damaged'));
  }
  await rm(m.path, { force: true });
  m.logs.length = 0;
  assert.deepEqual((await m.start()).view().things, {}, 'taken away: it starts again, and nothing is wrong');
  assert.deepEqual(m.logs, []);
});

// ---- the one place that sees an answer go out ----

let n = 0;
test('each end the server sees, by its request: noted once it was answered with a yes, on that kind of device', async t => {
  const { e, pair, mount, things } = await env(t, {
    routes: {
      answers: { take: async a => (a.item === 'gone' ? { ok: false, status: 409, body: { error: 'changed', changed: true } } : { ok: true, about: { item: a.item }, release() {} }) },
      refs: { take: async r => (r.id === 'gone' ? { ok: false, status: 409, body: { error: 'gone' } } : { ok: true, ref: r, copy: 'x' }), sent: async () => {} },
      story: { take: async r => ({ ok: true, ref: r, release() {} }) },
      plain: { take: () => ({ ok: true, plain: { again: null }, release() {} }) },
      choices: { view: () => null, subscribe: () => () => {}, owns: p => p === '/api/chat/choice', handle: async (req, res) => { const b = await readBody(req); return json(res, b.late ? 409 : 200, {}); } },
      deviceChecks: { owns: p => p.startsWith('/api/device-check'), handle: async (req, res) => { const b = await readBody(req); return json(res, b.held ? 429 : 200, {}); } }
    }
  });
  const phone = await pair('Fern phone'), tablet = await pair('Moss tablet');
  const ok = { ok: true, status: 200, body: {} }, no = { ok: false, status: 409, body: { error: 'no' } };
  mount(createRemindersRoutes({ reminders: { set: async b => (b.item === 'gone' ? no : ok), seen: async () => ok, list: async () => [], putAway: async () => ok, take: async () => ok }, devices: e.devices, log: () => {} }));
  mount(createTellWhenRoutes({ tellWhen: { set: async b => (b.ref === 'gone' ? no : ok), list: async () => ({}) }, devices: e.devices, log: () => {} }));
  mount(createReadyRoutes({ ready: { isOn: () => true, view: async () => [], tap: async b => (b.key === 'a'.repeat(16) ? no : ok), undo: async () => ok, plan: async () => ok, undoPlan: async () => ok }, devices: e.devices, now: () => e.clock.t, log: () => {} }));
  mount(createPapersRoutes({ papers: { list: async () => ({ papers: [] }), get: async id => (id === 'gone' ? null : { id }) }, devices: e.devices, log: () => {} }));
  const send = (method, path, body, on = 'iphone') => e.call({ method, path, headers: from(on === 'ipad' ? tablet : phone, on), ...(method === 'GET' ? {} : { body }) });
  const chat = more => ['POST', '/api/chat/messages', { clientId: `c_${++n}`, text: 'Plant them by the fence.', composedAt: e.clock.t, ...more }];
  const item = '0a1b2c3d-1111-4222-8333-000000000001', shown = 'a'.repeat(64);
  const story = { type: 'story', id: 'canoe', shown: 'b'.repeat(16) };
  // Every request that ends nothing, or was refused: each on its own leaves no note.
  const quiet = [
    ['POST', '/api/device-check/report', { held: true }], ['POST', '/api/device-check/push', {}],
    ['POST', '/api/reminders', { item: 'gone', at: T0, zone: 'UTC', was: null }], ['POST', '/api/reminders', { item, at: null, zone: 'UTC', was: T0 }], ['GET', '/api/reminders'],
    ['POST', '/api/tell-when', { kind: 'run', ref: 'x', on: false }], ['POST', '/api/tell-when', { kind: 'run', ref: 'gone', on: true }],
    ['POST', '/api/ready', { do: 'undo', key: 'b'.repeat(16), composedAt: e.clock.t }], ['POST', '/api/ready', { do: 'undo-plan', composedAt: e.clock.t }], ['POST', '/api/ready', { do: 'no', key: 'a'.repeat(16), composedAt: e.clock.t }], ['POST', '/api/ready', { do: 'plan' }], ['GET', '/api/ready'],
    ['POST', '/api/chat/choice', { do: 'undo' }], ['POST', '/api/chat/choice', { do: 'tap', late: true }],
    chat({}), chat({ about: { item: 'gone', shown } }), chat({ about: { item, shown, choice: 'steps' }, text: '' }), chat({ about: { item, shown, choice: 'drop' }, text: '' }),
    chat({ ref: { type: 'item', id: 'gone', shown } }), chat({ ref: { type: 'try', id: 'find', on: 'iphone' } }), chat({ ref: { type: 'story', id: 'canoe', swap: true }, text: '' }),
    chat({ ref: { ...story, shown: 'x' } }), chat({ about: { item, shown }, composedAt: e.clock.t - 3600e3 }),
    ['GET', '/api/papers'], ['GET', '/api/papers/gone'], ['GET', '/api/chat/messages'], ['GET', '/api/none']
  ];
  for (const [method, path, body] of quiet) {
    const r = await send(method, path, body);
    assert.deepEqual(await things(), {}, `${method} ${path} ${JSON.stringify(body)} ${r.status}`);
  }
  const ends = [
    ['check', 'POST', '/api/device-check/report', {}],
    ['remind', 'POST', '/api/reminders', { item, at: T0 + DAY, zone: 'UTC', was: null }],
    ['bell', 'POST', '/api/tell-when', { kind: 'run', ref: 'x', on: true }],
    ['ready', 'POST', '/api/ready', { do: 'plan', composedAt: e.clock.t }],
    ['choice', 'POST', '/api/chat/choice', { do: 'tap' }],
    ['answer', ...chat({ about: { item, shown, choice: 'yes' }, text: '' })],
    ['story', ...chat({ ref: story })],
    ['plain', ...chat({ ref: { type: 'item', id: item, shown }, plain: true, text: '' })],
    ['ask', ...chat({ ref: { type: 'item', id: item, shown } })],
    ['paper', 'GET', '/api/papers/0123456789abcdef']
  ];
  assert.deepEqual(ends.map(x => x[0]).sort(), [...SERVER_THINGS].sort());
  const want = {};
  for (const [name, method, path, body] of ends) {
    const r = await send(method, path, body);
    assert.equal(r.status, 200, `${name} ${r.text}`);
    want[name] = only('iphone');
    assert.deepEqual(await things(), want, name);
  }
  // The other device, one of them.
  await send(...ends[2].slice(1), 'ipad');
  assert.deepEqual((await things()).bell, { ...only('iphone'), ...only('ipad') });
});

test('nothing is noted of a page that says no kind, a device not paired, a Shortcut key, or somebody else', async t => {
  const { e, mount, pair, things } = await env(t, { opts: { login: 'owner@example.test' } });
  // A route that takes everybody, so what holds here is the watch's own check.
  mount({ owns: p => p === '/api/tell-when', handler: async (req, res) => { await readBody(req); json(res, 200, {}); } });
  const cookie = await pair('Fern phone');
  const me = { ...from(cookie, 'iphone'), 'tailscale-user-login': 'owner@example.test' };
  const bell = headers => e.call({ method: 'POST', path: '/api/tell-when', headers, body: { on: true } });
  for (const bad of [{ ...me, ...from(cookie, null) }, { ...me, ...from(cookie, 'watch') }, { ...me, ...from(cookie, 'constructor') }, { ...me, cookie: `${KIND_COOKIE}=iphone` }, { ...me, 'tailscale-user-login': 'x@example.test' }, { ...me, authorization: 'Bearer x' }]) {
    assert.equal((await bell(bad)).status, 200);
    assert.deepEqual(await things(), {}, JSON.stringify(Object.keys(bad)));
  }
  await bell(me);
  assert.deepEqual(await things(), { bell: only('iphone') });
  assert.equal(kindOf({}), null);
  // Paired again: the same kind of device, no second entry and nothing of the pairing.
  await bell({ ...me, ...from(await pair('Fern phone again'), 'iphone') });
  assert.deepEqual(await things(), { bell: only('iphone') });
});

test('an approval card\'s Allow and Deny are answered as ever and never noted, whatever the body says', async t => {
  const answered = [];
  const { e, m, things, pair, proven } = await env(t);
  const cookie = await pair('Fern phone');
  e.extra.push(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (!/^\/api\/(chat\/permission|machine-ask|loops|updates|recover|switches|release|keep-building)/.test(path)) return false;
    answered.push([path, await readBody(req)]);
    json(res, 200, { ok: true });
    return true;
  });
  const body = { behavior: 'allow', shown: 'x', on: true, do: 'yes', at: 1, about: { item: 'x' }, ref: { type: 'item' }, things: ['find'] };
  const paths = ['/api/chat/permission/bcdef', '/api/chat/permission/api/tell-when', '/api/machine-ask/a/confirm', '/api/machine-ask/a/refuse', '/api/loops/x/approve', '/api/updates/allow', '/api/recover', '/api/switches/set', '/api/release/start', '/api/keep-building/on'];
  for (const path of paths) for (const behavior of ['allow', 'deny']) assert.equal((await e.call({ method: 'POST', path, headers: from(cookie, 'iphone'), body: { ...body, behavior } })).status, 200);
  assert.equal(answered.length, paths.length * 2);
  assert.deepEqual(answered[0], [paths[0], body]);
  assert.deepEqual(await things(), {});
  assert.equal(m.writes, 0);
  assert.equal(proven.view().today, '2031-03-05');
});

test('it never fails, delays or changes a request: not with a broken clock, disk, body or answer', async t => {
  const bare = (over = {}) => Object.assign(new EventEmitter(), { method: 'POST', url: '/api/tell-when', headers: {} }, over);
  const m = await make(t, { devices: { authenticate: () => { throw new Error('boom'); } }, now: () => { throw new Error('clock'); } });
  const p = await m.start();
  for (const req of [bare(), bare({ url: undefined }), bare({ url: '' }), bare({ method: undefined }), bare({ url: '/api/tell-when?x=1' }), bare({ headers: undefined }), null, undefined]) {
    const res = Object.assign(new EventEmitter(), { statusCode: 200 });
    assert.equal(p.watch(req, res), undefined);
    assert.doesNotThrow(() => { req?.[BODY_READ]?.({ on: true }); res.emit('finish'); });
    assert.doesNotThrow(() => p.watch(req, {}));
  }
  // The body reaches the route whole when the one who looks at it throws.
  const e = await makeChatEnv(); t.after(() => e.close());
  e.extra.push(async (req, res) => { if (req.url !== '/api/x') return false; req[BODY_READ] = () => { throw new Error('boom'); }; try { json(res, 200, await readBody(req)); } catch (err) { json(res, err.status, { error: err.message }); } return true; });
  assert.deepEqual((await e.call({ method: 'POST', path: '/api/x', body: { a: [1] } })).json, { a: [1] });
  const bad = await e.call({ method: 'POST', path: '/api/x', headers: { 'content-type': 'application/json' }, body: Buffer.from('{no') });
  assert.deepEqual([bad.status, bad.json], [400, { error: 'invalid JSON' }]);
  // The answer is out before the note is made, and the note before the file is written.
  const order = [];
  const q = createProven({ store: { write: async () => { order.push('file'); } }, devices: { authenticate: () => ({ id: 'a' }) }, now: () => { order.push('note'); return T0; } });
  const req = bare({ headers: { cookie: `${KIND_COOKIE}=ipad` } }), res = Object.assign(new EventEmitter(), { statusCode: 200, writeHead: 1, end: 2 });
  q.watch(req, res);
  assert.deepEqual([Object.keys(res).filter(k => !k.startsWith('_')), res.writeHead, res.end, res.listenerCount('finish')], [['statusCode', 'writeHead', 'end'], 1, 2, 1], 'the answer is not wrapped');
  req[BODY_READ]({ on: true });
  assert.deepEqual(order, []);
  res.emit('finish');
  assert.deepEqual(order, ['note']);
  await q.idle();
  assert.deepEqual(order, ['note', 'file']);
  // One that hung up before its answer was out has none.
  const gone = bare({ headers: { cookie: `${KIND_COOKIE}=mac` } }), cut = Object.assign(new EventEmitter(), { statusCode: 200 });
  q.watch(gone, cut); gone[BODY_READ]({ on: true }); cut.emit('close');
  assert.deepEqual(q.view().things.bell, only('ipad'));
  // A request that is not in the table is not touched at all.
  const other = bare({ url: '/api/chat/permission/x' }), untouched = new EventEmitter();
  q.watch(other, untouched);
  assert.deepEqual([other[BODY_READ], untouched.listenerCount('finish')], [undefined, 0]);
});

test('a thousand answers: the watch takes next to no time', async t => {
  const m = await make(t, { devices: { authenticate: () => ({ id: 'a' }) } });
  const p = await m.start();
  const at = process.hrtime.bigint();
  for (let i = 0; i < 1000; i++) {
    const req = { method: 'POST', url: i % 2 ? '/api/tell-when' : '/api/dashboard', headers: { cookie: `${KIND_COOKIE}=iphone` } }, res = Object.assign(new EventEmitter(), { statusCode: 200 });
    p.watch(req, res); req[BODY_READ]?.({ on: true }); res.emit('finish');
  }
  const ms = Number(process.hrtime.bigint() - at) / 1e6;
  assert.ok(ms < 200, `${ms} ms`);
  await p.idle();
  assert.equal(m.writes, 1);
});

// ---- the page's own word ----

test('the route: only names in the page\'s table, from a paired device of his, so many an hour', async t => {
  const e = await makeChatEnv(); t.after(() => e.close());
  const m = await make(t, { devices: e.devices });
  const proven = await m.start();
  const logs = [];
  const r = createProvenRoutes({ proven, devices: e.devices, login: 'owner@example.test', now: () => m.clock.t, log: l => logs.push(l) });
  e.extra.push(async (req, res) => { proven.watch(req, res); if (!r.owns(req.url)) return false; await r.handler(req, res); return true; });
  const phone = await e.pair('Fern phone'), tablet = await e.pair('Moss tablet');
  const me = { ...from(phone.cookie, 'iphone'), 'tailscale-user-login': 'owner@example.test' };
  const post = (headers, body = { things: ['find'] }, method = 'POST') => e.call({ method, path: PROVEN_PATH, headers, body });
  for (const [headers, status] of [[{ ...me, cookie: `${KIND_COOKIE}=iphone` }, 401], [{ ...me, 'tailscale-user-login': 'x@example.test' }, 403], [{ ...me, origin: 'https://evil.example' }, 403], [{ ...me, 'Content-Type': 'text/plain' }, 415], [{ ...me, authorization: 'Bearer x' }, 403]]) assert.equal((await post(headers)).status, status);
  assert.equal((await post(me, { things: ['find'] }, 'PUT')).status, 405);
  for (const body of [{}, [], null, { things: [] }, { things: 'find' }, { things: ['find', 'deploy'] }, { things: ['bell'] }, { things: ['answer'] }, { things: ['permission'] }, { things: ['speak'] }, { things: [{}] }, { things: ['find'], at: 1 }, { things: Array(PAGE_THINGS.length + 1).fill('find') }]) assert.equal((await post(me, body)).status, 400, JSON.stringify(body));
  assert.equal((await post({ ...me, ...from(phone.cookie, null) })).status, 400, 'a page that does not say what it is on');
  assert.equal((await post(me, { things: ['x'.repeat(600)] })).status, 413);
  assert.deepEqual(proven.view().things, {}, 'none of them left a note');
  m.clock.t += 3600e3 + 1;
  const ok = await post(me, { things: ['find', 'stand'] });
  assert.deepEqual([ok.status, ok.json, ok.headers['cache-control']], [200, { ok: true }, 'no-store']);
  assert.deepEqual(proven.view().things, { find: only('iphone'), stand: only('iphone') });
  for (let i = 1; i < SENDS_HOURLY; i++) assert.equal((await post(me)).status, 200);
  assert.equal((await post(me, { things: ['names'] })).status, 429);
  assert.equal(proven.view().things.names, undefined);
  assert.equal((await post({ ...me, ...from(tablet.cookie, 'ipad') }, { things: ['names'] })).status, 200, 'each device for itself');
  m.clock.t += 3600e3;
  assert.equal((await post(me, { things: ['names'] })).status, 200);
  assert.deepEqual(logs, [], 'and the log says nothing of it');
  const broken = createProvenRoutes({ proven: { on: true, note: () => { throw new Error('/private/words'); } }, devices: e.devices, log: l => logs.push(l) });
  e.extra.unshift(async (req, res) => { if (!broken.owns(req.url)) return false; await broken.handler(req, res); return true; });
  const r5 = await post(me);
  assert.deepEqual([r5.status, r5.json, logs], [500, { error: 'internal error' }, ["used on this device: a page's word could not be taken (Error)"]]);
});

test('Try it once\'s read carries it, a tap\'s answer does not; and one constant turns all of it off', async t => {
  assert.equal(PROVEN_ON, true);
  const e = await makeChatEnv(); t.after(() => e.close());
  const { cookie } = await e.pair('Fern phone');
  const get = async (routes, path, more = {}) => {
    const s = createServer((q, res) => routes.handler(q, res)); await new Promise(ok => s.listen(0, '127.0.0.1', ok));
    try { return await call({ port: s.address().port, path, headers: from(cookie, 'iphone'), ...more }); } finally { s.closeAllConnections(); s.close(); }
  };
  const tried = { list: async () => ({ rows: { find: {} } }), set: async () => ({ ok: true, status: 200, body: { rows: {} } }) };
  const m = await make(t, { devices: e.devices });
  const on = await m.start();
  on.note(['find'], 'ipad');
  assert.deepEqual((await get(createTriedRoutes({ tried, used: on.view, devices: e.devices, log: () => {} }), TRIED_PATH)).json, { rows: { find: {} }, used: { today: '2031-03-05', things: { find: only('ipad') } } });
  assert.deepEqual((await get(createTriedRoutes({ tried, used: on.view, devices: e.devices, log: () => {} }), TRIED_PATH, { method: 'POST', body: {} })).json, { rows: {} });
  await on.idle();
  const off = await make(t, { devices: e.devices, enabled: false });
  const p = await off.start();
  p.note(['find'], 'iphone');
  await p.idle();
  const req = { method: 'POST', url: '/api/tell-when', headers: {} }, res = new EventEmitter();
  p.watch(req, res);
  assert.deepEqual([p.view(), req[BODY_READ], res.listenerCount('finish'), off.writes], [null, undefined, 0, 0]);
  assert.deepEqual((await get(createTriedRoutes({ tried, used: p.view, devices: e.devices, log: () => {} }), TRIED_PATH)).json, { rows: { find: {} } }, 'as from a server without it');
  assert.equal((await get(createProvenRoutes({ proven: p, devices: e.devices, log: () => {} }), PROVEN_PATH, { method: 'POST', body: { things: ['find'] } })).status, 404);
});

// ---- the wiring ----

test('server.mjs: a file of its own, the watch before every route and in one place, and never in the dashboard', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at("const provenFile = createReminderFile(join(HERE, 'data', 'proven.json'), { maxBytes: PROVEN_FILE_MAX_BYTES });") < at('await provenFile.sweep();'));
  assert.ok(at('await provenFile.sweep();') < at('await proven.load();') && at('await proven.load();') < at('server.listen(PORT'));
  at('const proven = createProven({ store: provenFile, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });');
  at('const provenRoutes = createProvenRoutes({ proven, devices: chatDevicesForFeed, login: chatSettings.on ? chatSettings.login : null });');
  assert.match(src, /if \(await tokenOnTcp\(req, res\)\) return;\n {2}proven\.watch\(req, res\);\n {2}if \(shortcuts/);
  assert.deepEqual(src.match(/(?<![\w/'])proven\.\w+/g), ['proven.load', 'proven.view', 'proven.watch'], 'once each, and nothing else of it is used');
  assert.ok(at("if (provenRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return provenRoutes.handler(req, res);") < at("if (req.url.startsWith('/api/')) return api(req, res);"));
  assert.ok(!JSON.stringify(pageConfig({ proven: { x: 1 } }, null)).includes('proven'));
  // It tells nobody and closes nothing.
  const lib = (await Promise.all(['proven.mjs', 'proven-routes.mjs'].map(f => readFile(new URL(`../lib/${f}`, import.meta.url), 'utf8')))).join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/events|chat-push|todos|chatStore|\.append\(|setInterval|setTimeout|device\.name/.test(lib));
  const ignore = await readFile(new URL('../../.gitignore', import.meta.url), 'utf8');
  assert.ok(ignore.split('\n').some(l => ['server/data/', 'server/data', '/server/data/', 'data/'].includes(l.trim())));
});

guardLivePort(test, assert);
