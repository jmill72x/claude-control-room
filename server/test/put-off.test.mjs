// Not now on a Needs you card (lib/put-off.mjs, lib/put-off-routes.mjs, the `putOff` of GET
// /api/answers; board f4d73848), and who must not count or nag about what is put off. Every
// item, id and name is invented; the board is a list here, the file is in a temp folder, and
// nothing touches :8322. Times are local, so the tests hold in any time zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPutOff, lastDay, dayNumber, dayOf, localDay, backAt, dueOf, MAX_DAYS, BACK_HOUR, P0_STAYS, DUE_STAYS } from '../lib/put-off.mjs';
import { createPutOffRoutes, PUT_OFF_PATH } from '../lib/put-off-routes.mjs';
import { createAnswers, questionPrint, QUESTION_CHANGED, ANSWERS_PATH } from '../lib/answers.mjs';
import { createAnswersRoutes } from '../lib/answers-routes.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { boardHits, createProactive } from '../lib/proactive.mjs';
import { RULES } from '../lib/proactive-text.mjs';
import { morningWords } from '../lib/morning-words.mjs';
import { pageConfig } from '../routes.mjs';
import * as page from '../../web/src/lib/orbit/put-off.js';
import { questionText as pageQuestion } from '../../web/src/lib/orbit/answers.js';
import { makeChatEnv } from './helpers/chat-env.mjs';

const A = '0a1b2c3d-1111-4222-8333-444455556666';
const B = '0a1b2c3d-1111-4222-8333-777788889999';
const at = (d, h = 9, m = 0) => new Date(2026, 4, d, h, m).getTime(); // May 2026; the 6th is a Wednesday
const day = d => dayOf(dayNumber('2026-05-01') + d - 1);
const item = (over = {}) => ({ id: A, lane: 'idea', text: 'Move the spare shelf.', title: 'Move the shelf', priority: 'P2', ask: { kind: 'do', what: 'Move the shelf to the shed.', why: 'It blocks the door.' }, ...over });
const other = (over = {}) => ({ id: B, lane: 'idea', text: 'Pick the paint.', title: 'Pick the paint', priority: 'P1', ask: { kind: 'decide', what: 'Blue paint?' }, ...over });

async function make(t, { todos = [item(), other()], now = at(6) } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'put-off-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'data', 'put-off.json');
  const b = { todos, fails: false }, clock = { t: now }, said = [];
  const open = async () => {
    const p = createPutOff({ store: createSentStore(path), board: async () => { if (b.fails) throw new Error('private words'); return { todos: b.todos }; }, now: () => clock.t, log: l => said.push(l) });
    await p.load();
    return p;
  };
  const p = await open();
  const off = (what, until, by) => p.set({ item: what.id, shown: questionPrint(what), until }, by);
  const back = what => p.set({ item: what.id, until: null });
  const items = async () => (await p.list()).items.map(i => i.item);
  const file = async () => JSON.parse(await readFile(path, 'utf8'));
  return { p, b, clock, path, said, open, off, back, items, file };
}

// ---- the days ----

test('a question put off is out until 07:00 local time on its day, and not a moment later', async t => {
  const { p, clock, off, items } = await make(t);
  assert.equal(p.holds(item()), false);
  const r = await off(item(), day(9), 'Inventphone');
  assert.deepEqual([r.ok, r.status], [true, 200]);
  assert.deepEqual(r.body.putOff, { today: '2026-05-06', hour: 7, days: 30, items: [{ item: A, shown: questionPrint(item()), until: '2026-05-09', back: at(9, 7), due: '', priority: 'P2' }] });
  assert.deepEqual([p.holds(item()), p.holds(other())], [true, false]);
  for (const when of [at(6, 23, 59), at(7, 0), at(9, 0), at(9, 6, 59)]) { clock.t = when; assert.equal(p.holds(item()), true, new Date(when).toString()); }
  clock.t = at(9, 7);
  assert.equal(p.holds(item()), false);
  assert.deepEqual(await items(), []);
});

test('the clock change: 07:00 on the day itself on either side of it, and no day is counted twice', () => {
  // In a child with a zone that has one: this process keeps its own.
  const src = `import { backAt, lastDay, localDay } from ${JSON.stringify(new URL('../lib/put-off.mjs', import.meta.url).href)};
    const h = d => new Date(backAt(d)).getHours();
    console.log(JSON.stringify([h('2026-03-08'), h('2026-11-01'), h('2026-11-02'), backAt('2026-03-08') - backAt('2026-03-07'), backAt('2026-11-01') - backAt('2026-10-31'),
      lastDay({}, '2026-10-20').last, lastDay({}, '2026-02-20').last, localDay(Date.parse('2026-11-01T04:30:00Z')), localDay(Date.parse('2026-11-01T03:30:00Z'))]));`;
  return new Promise((resolve, reject) => execFile(process.execPath, ['--input-type=module', '-e', src], { env: { ...process.env, TZ: 'America/New_York' } }, (err, out) => {
    if (err) return reject(err);
    assert.deepEqual(JSON.parse(out), [7, 7, 7, 23 * 3600e3, 25 * 3600e3, '2026-11-19', '2026-03-22', '2026-11-01', '2026-10-31']);
    resolve();
  }));
});

test('which day it may be is this machine\'s to say: a page behind midnight is told, never obeyed', async t => {
  const { off, clock, items } = await make(t, { now: at(6, 23, 59) });
  // "Tomorrow" as a page read it at 23:59, tapped a minute later.
  clock.t = at(7, 0, 1);
  const late = await off(item(), day(7));
  assert.deepEqual([late.status, late.body.error, late.body.putOff.today], [409, 'That day has begun. Pick a later one.', '2026-05-07']);
  assert.equal((await off(item(), day(6))).status, 409);
  assert.deepEqual(await items(), []);
  assert.equal((await off(item(), day(8))).status, 200);
});

test('30 days at most, and never past the due date', async t => {
  const { off, b, items } = await make(t);
  assert.equal(MAX_DAYS, 30);
  assert.deepEqual([(await off(item(), '2026-06-06')).body.error, (await off(item(), '2026-06-05')).status], ['A question can be put off for 30 days at most.', 200]);
  const due = item({ due: day(9) });
  b.todos = [due];
  assert.deepEqual([(await off(due, day(10))).status, (await off(due, day(10))).body.error], [409, 'It is due 2026-05-09, so it can\'t be put off past that.']);
  assert.equal((await off(due, day(9))).status, 200);
  assert.deepEqual(await items(), [A]);
  // Due before the hour it would come back: the due day is too late.
  const early = item({ due: day(9), ask: { ...item().ask, time: '06:30' } });
  b.todos = [early];
  assert.deepEqual([lastDay(early, day(6)).last, lastDay({ ...early, ask: { ...early.ask, time: '07:00' } }, day(6)).last], [day(8), day(9)]);
  assert.equal((await off(early, day(9))).status, 409);
  assert.equal((await off(early, day(8))).status, 200);
});

test('a P0, and one due today or overdue, stay: refused, and never hidden', async t => {
  const { off, b, p } = await make(t);
  for (const [t2, why] of [[item({ priority: 'P0' }), P0_STAYS], [item({ due: day(6) }), DUE_STAYS], [item({ due: day(1) }), DUE_STAYS], [item({ due: day(7), ask: { ...item().ask, time: '06:00' } }), DUE_STAYS]]) {
    b.todos = [t2];
    const r = await off(t2, day(7));
    assert.deepEqual([r.status, r.body.error], [409, why]);
    assert.equal(p.holds(t2), false);
  }
  b.todos = [item({ due: day(7) })];
  assert.equal((await off(b.todos[0], day(7))).status, 200, 'due tomorrow: back at seven that morning');
});

test('the page offers no day the server refuses, and none less', async t => {
  const { p, b, clock } = await make(t);
  assert.equal(page.BACK_HOUR, BACK_HOUR);
  const times = [undefined, '06:59', '07:00'];
  for (const [d, h] of [[6, 9], [8, 23], [31, 1]]) {
    clock.t = at(d, h);
    for (const priority of ['P0', 'P2', undefined]) for (const due of [undefined, day(d - 1), day(d), day(d + 1), day(d + 5), day(d + 30), day(d + 60)]) for (const time of times) {
      const it = item({ priority, due, ask: { ...item().ask, ...(time ? { time } : {}) } });
      b.todos = [it];
      const mine = lastDay(it, localDay(clock.t));
      assert.equal(page.lastDay(it, localDay(clock.t), MAX_DAYS), mine.last ?? null);
      assert.equal(page.dueOf(it), dueOf(it));
      const choices = page.dayChoices(it, page.cleanAway((await p.list())));
      for (const c of choices?.quick ?? []) assert.equal((await p.set({ item: A, shown: questionPrint(it), until: c.until })).status, 200, c.until);
      if (choices) {
        const said = page.cleanAway((await p.list()));
        assert.equal(page.isAway(said, it, questionPrint(it), clock.t), true, 'and the page takes it out as the server does');
        assert.deepEqual(page.splitAway([it], { can: true, away: said, prints: {} }, pageQuestion, clock.t).here, []);
        await p.set({ item: A, until: null });
      }
    }
  }
});

test('a higher priority brings it back at once, for good, on the server and on the page; a lower one does not', async t => {
  const { off, b, p, items, clock } = await make(t);
  const all = [undefined, 'P3', 'P2', 'P1', 'P0'];
  for (const [i, from] of all.slice(0, 4).entries()) for (const [k, to] of all.entries()) {
    const was = item({ priority: from }), now = item({ priority: to });
    b.todos = [was];
    assert.equal((await off(was, day(9))).status, 200);
    const said = page.cleanAway(await p.list());
    const name = `${from} to ${to}`;
    assert.equal(p.holds(now), k <= i, name);
    assert.equal(page.isAway(said, now, questionPrint(now), clock.t), k <= i, `${name}, on the page`);
    b.todos = [now];
    assert.deepEqual(await items(), k <= i ? [A] : [], name);
    b.todos = [was];
    assert.deepEqual(await items(), k <= i ? [A] : [], `${name}, and back again`);
    await p.set({ item: A, until: null });
  }
});

// ---- the question ----

test('reworded, a P0, or a new due date: back at once, on every read, and it stays back', async t => {
  const { off, b, p, items, file } = await make(t);
  const changes = {
    reworded: item({ ask: { ...item().ask, what: 'Move the shelf to the attic.' } }), why: item({ ask: { ...item().ask, why: 'x' } }), retitled: item({ title: 'Move it' }), kind: item({ ask: { ...item().ask, kind: 'decide' } }),
    p0: item({ priority: 'P0' }), dated: item({ due: day(20) }), datedSoon: item({ due: day(7) })
  };
  for (const [name, now] of Object.entries(changes)) {
    b.todos = [item()];
    assert.equal((await off(item(), day(9))).status, 200);
    assert.equal(p.holds(now), false, `${name}: at the read itself, before any clean-up`);
    b.todos = [now];
    assert.deepEqual(await items(), [], name);
    assert.deepEqual(await file(), {}, name);
    b.todos = [item()];
    assert.deepEqual(await items(), [], `${name}: turned back, it does not vanish again`);
  }
  // What is not the question changes nothing: its lane, its owner, the note under its title.
  b.todos = [item()];
  await off(item(), day(9));
  b.todos = [item({ lane: 'doing', owner: 'quill', tag: 'Home', text: 'Move the spare shelf. Added later.' })];
  assert.deepEqual(await items(), [A]);
  // A date it had already: kept while it is the same, back when it or its time moves.
  const due = item({ due: day(20) });
  for (const now of [item({ due: day(21) }), item({ due: day(20), ask: { ...due.ask, time: '10:00' } })]) {
    b.todos = [due];
    assert.equal((await off(due, day(9))).status, 200);
    assert.deepEqual(await items(), [A]);
    b.todos = [now];
    assert.deepEqual(await items(), []);
  }
  // The date taken off is no reason to be back.
  b.todos = [due];
  await off(due, day(9));
  b.todos = [item()];
  assert.deepEqual(await items(), [A]);
  assert.deepEqual([dueOf(due), dueOf(item()), dueOf(item({ due: 'soon' }))], [day(20), '', '']);
});

test('a tap is for the words the card showed: reworded, finished, cleared or missing is refused, and nothing is kept', async t => {
  const { off, p, b, file } = await make(t);
  for (const todos of [[item({ title: 'Other' })], [item({ lane: 'done' })], [item({ ask: null })], []]) {
    b.todos = todos;
    const r = await off(item(), day(9));
    assert.deepEqual([r.status, r.body], [409, { error: QUESTION_CHANGED, changed: true }]);
  }
  await assert.rejects(file(), { code: 'ENOENT' });
  b.todos = [item()];
  for (const body of [null, [], {}, { item: A }, { item: 'x', shown: questionPrint(item()), until: day(9) }, { item: A, shown: 'abc', until: day(9) }, { item: A, shown: questionPrint(item()), until: '2026-02-30' },
    { item: A, shown: questionPrint(item()), until: day(9), more: 1 }, { item: A, shown: questionPrint(item()), until: 7 }]) {
    assert.equal((await p.set(body)).status, 400, JSON.stringify(body));
  }
});

test('entries of finished, removed and changed items leave the file, and one whose board can\'t be read stays', async t => {
  const { off, b, items, file, p } = await make(t);
  await off(item(), day(9));
  await off(other(), day(20));
  assert.deepEqual(Object.keys(await file()), [A, B]);
  b.todos = [item({ lane: 'done' }), other()];
  assert.deepEqual(await items(), [B]);
  assert.deepEqual(Object.keys(await file()), [B]);
  b.fails = true;
  await assert.rejects(p.list());
  assert.deepEqual(Object.keys(await file()), [B]);
  b.fails = false;
  b.todos = null;
  await assert.rejects(p.list());
  b.todos = [];
  assert.deepEqual(await items(), []);
  assert.deepEqual(await file(), {});
});

test('Bring back: at once, twice is no fault, and on one that is not there', async t => {
  const { off, back, items, p } = await make(t);
  await off(item(), day(9));
  const r = await back(item());
  assert.deepEqual([r.status, r.body.putOff.items], [200, []]);
  assert.equal(p.holds(item()), false);
  assert.equal((await back(item())).status, 200);
  assert.deepEqual(await items(), []);
});

// ---- the file ----

test('the file: his alone, found again after a restart, and a damaged one or a damaged entry hides nothing', async t => {
  const { off, open, path, said } = await make(t);
  await off(item(), day(9), 'Inventphone');
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  assert.equal((await open()).holds(item(), at(8)), true, 'a restart keeps it');
  const good = JSON.parse(await readFile(path, 'utf8'))[A];
  assert.deepEqual(good, { shown: questionPrint(item()), until: day(9), due: '', priority: 'P2', at: at(6), device: 'Inventphone' });
  for (const text of ['', '{', '[]', 'null', '7', '"x"', '{"a":']) {
    await writeFile(path, text);
    assert.equal((await open()).holds(item()), false, text);
  }
  const bad = [null, 7, {}, { ...good, shown: 'x' }, { ...good, shown: undefined }, { ...good, until: '2026-13-40' }, { ...good, until: null }, { ...good, due: 7 }, { ...good, at: 'x' }, { ...good, priority: undefined }, { ...good, priority: 'P9' }];
  for (const e of bad) {
    said.length = 0;
    await writeFile(path, JSON.stringify({ [A]: e, [B]: { ...good, shown: questionPrint(other()), priority: 'P1' } }));
    const p = await open();
    assert.deepEqual([p.holds(item()), p.holds(other())], [false, true], JSON.stringify(e));
    assert.deepEqual(said, ['put off: 1 of 2 entries in the file could not be read, so those questions show']);
  }
  await writeFile(path, JSON.stringify({ [A]: { ...good, until: '9999-01-01' } }));
  assert.equal((await open()).holds(item()), false, 'further off than the rule allows');
  await rm(path);
  await mkdir(path);
  assert.equal((await open()).holds(item()), false, 'a folder under its name');
});

test('a write that fails changes nothing, and says so', async t => {
  const b = { todos: [item()] };
  let broken = false;
  const said = [];
  const p = createPutOff({ store: { read: async () => ({}), write: async () => { if (broken) throw Object.assign(new Error('x'), { code: 'ENOSPC' }); } }, board: async () => b, now: () => at(6), log: l => said.push(l) });
  await p.load();
  broken = true;
  await assert.rejects(p.set({ item: A, shown: questionPrint(item()), until: day(9) }), { code: 'ENOSPC' });
  assert.equal(p.holds(item()), false);
  broken = false;
  assert.equal((await p.set({ item: A, shown: questionPrint(item()), until: day(9) })).status, 200);
  broken = true;
  await assert.rejects(p.set({ item: A, until: null }), { code: 'ENOSPC' });
  assert.equal(p.holds(item()), true, 'still put off, as the file has it');
  // A clean-up that can't be written still hides nothing it should not.
  b.todos = [item({ title: 'Other' })];
  assert.deepEqual((await p.list()).items, []);
  assert.deepEqual(said, ['put off: the file could not be written (ENOSPC)']);
});

// ---- the routes ----

async function served(t, { login = null } = {}) {
  const e = await makeChatEnv({ start: at(6) });
  t.after(() => e.close());
  const b = { todos: [item(), other()] }, said = [];
  const answers = createAnswers({ store: e.store, board: async () => b });
  const putOff = createPutOff({ store: createSentStore(join(e.dir, 'put-off.json')), board: async () => b, now: e.now, log: l => said.push(l) });
  await putOff.load();
  const routes = [createAnswersRoutes({ answers: () => answers, putOff, devices: e.devices, login }), createPutOffRoutes({ putOff, devices: e.devices, login, log: l => said.push(l) })];
  e.extra.push(async (req, res) => { const r = routes.find(x => x.owns(new URL(req.url, 'http://x').pathname)); if (!r) return false; await r.handler(req, res); return true; });
  const phone = await e.pair('Inventphone'), pad = await e.pair('Inventpad');
  const tap = (body, { cookie = phone.cookie, headers = {} } = {}) => e.call({ method: 'POST', path: PUT_OFF_PATH, headers: { ...(cookie ? { cookie } : {}), ...headers }, body });
  const list = (cookie = phone.cookie, headers = {}) => e.call({ path: ANSWERS_PATH, headers: { ...(cookie ? { cookie } : {}), ...headers } });
  return { e, b, said, phone, pad, tap, list };
}
const off = (what, until) => ({ item: what.id, shown: questionPrint(what), until });

test('two devices: one puts it off, the other reads it, brings it back or moves it', async t => {
  const { tap, list, pad, said, e } = await served(t);
  assert.equal((await tap(off(item(), day(9)))).status, 200);
  assert.deepEqual((await list(pad.cookie)).json.putOff.items.map(i => [i.item, i.until]), [[A, day(9)]]);
  assert.equal((await tap(off(item(), day(12)), { cookie: pad.cookie })).status, 200);
  assert.deepEqual((await list()).json.putOff.items.map(i => i.until), [day(12)]);
  assert.equal((await tap({ item: A, until: null }, { cookie: pad.cookie })).status, 200);
  assert.deepEqual((await list()).json.putOff.items, []);
  // At the same moment: one after the other, and both are there.
  await Promise.all([tap(off(item(), day(9))), tap(off(other(), day(10)), { cookie: pad.cookie })]);
  assert.deepEqual((await list()).json.putOff.items.map(i => i.item).sort(), [A, B].sort());
  assert.deepEqual(said.slice(0, 3), ['put off: a question put off until 2026-05-09 by Inventphone', 'put off: a question put off until 2026-05-12 by Inventpad', 'put off: a question brought back by Inventpad']);
  assert.equal(e.store.size, 0, 'the lead is sent nothing');
});

test('a paired device only, the owner\'s login, the page\'s own origin, JSON, and no key: nothing is kept otherwise', async t => {
  const { e, tap, list, phone, pad } = await served(t, { login: 'owner@example.test' });
  const owner = { 'tailscale-user-login': 'Owner@Example.test' };
  const body = off(item(), day(9));
  assert.equal((await tap(body, { cookie: null, headers: owner })).status, 401);
  assert.equal((await tap(body, { cookie: 'jos_device=forged', headers: owner })).status, 401);
  assert.equal((await tap(body)).status, 403, 'a paired cookie without the login');
  assert.equal((await tap(body, { headers: { ...owner, origin: 'http://other.example.test' } })).status, 403);
  assert.equal((await tap(body, { headers: { ...owner, authorization: 'Bearer jos_invented' } })).status, 403);
  assert.equal((await tap(body, { headers: { ...owner, 'content-type': 'text/plain' } })).status, 415);
  assert.equal((await tap({ ...body, more: 'x'.repeat(2000) }, { headers: owner })).status, 413);
  for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await e.call({ method, path: PUT_OFF_PATH, headers: { cookie: phone.cookie, ...owner } })).status, 405);
  assert.equal((await e.call({ path: PUT_OFF_PATH })).status, 403);
  await e.devices.revoke(pad.id, 'test');
  assert.equal((await tap(body, { cookie: pad.cookie, headers: owner })).status, 401);
  assert.deepEqual((await list(phone.cookie, owner)).json.putOff.items, []);
  assert.equal((await list(null, owner)).status, 401);
  assert.equal((await tap(body, { headers: { ...owner, origin: `http://127.0.0.1:${e.port}` } })).status, 200);
});

test('a failure is said in fixed words, with no word of the board', async t => {
  const said = [];
  const e = await makeChatEnv();
  t.after(() => e.close());
  const phone = await e.pair('Inventphone');
  const routes = createPutOffRoutes({ putOff: { set: async () => { throw Object.assign(new Error('private words'), { code: 'EIO' }); } }, devices: e.devices, log: l => said.push(l) });
  e.extra.push(async (req, res) => { if (!routes.owns(new URL(req.url, 'http://x').pathname)) return false; await routes.handler(req, res); return true; });
  const r = await e.call({ method: 'POST', path: PUT_OFF_PATH, headers: { cookie: phone.cookie }, body: {} });
  assert.deepEqual([r.status, r.json, said], [500, { error: 'this could not be saved on the Mac, so nothing was put off or brought back' }, ['put off: a tap failed (EIO)']]);
});

// ---- who counts asks ----

test('Listen: a question put off is neither named nor counted, and an empty list says how many are', () => {
  const PANELS = { crons: { status: 'ok', data: [] }, health: { status: 'ok', data: { services: [] } }, toPush: { status: 'ok', data: { repos: [] } } };
  const say = (todos, putOff) => morningWords({ todos, putOff, feed: { status: 'ok', pinned: {} }, alerts: { alerts: [], acked: [] }, waits: { approvals: [], sessions: [] }, heals: [], drafts: { status: 'off' }, panels: PANELS, now: at(6) }).text;
  const only = id => x => x.id === id;
  assert.match(say([item(), other()], null), /2 things are waiting on you\. First, Pick the paint\. Then, Move the shelf\./);
  const one = say([item(), other()], only(A));
  assert.match(one, /1 thing is waiting on you: Pick the paint\./);
  assert.ok(!/shelf|put off/.test(one));
  assert.match(say([item()], only(A)), / Nothing on the board is waiting on you but the one you put off\./);
  assert.match(say([item(), other()], () => true), / Nothing on the board is waiting on you but the 2 you put off\./);
  assert.match(say([item()], () => false), /1 thing is waiting on you: Move the shelf/);
  assert.match(say([{ id: B, lane: 'idea', text: 'No ask here.' }], () => true), / Nothing on the board is waiting on you\./);
});

test('the proactive check: no word of a question put off, not on the morning it is back either, and its due date still counts', () => {
  const DAY = 24 * 3600e3;
  const T0 = at(6);
  const todos = [item({ priority: 'P1' }), other()];
  const keys = r => r.hits.map(h => h.key).sort();
  const seen = boardHits({ todos, now: T0 }).seen;
  const long = T0 + (Math.max(RULES.askDays, RULES.staleDays.P1) + 1) * DAY;
  assert.deepEqual(keys(boardHits({ todos, seen, now: long })), [`ask:${A}`, `ask:${B}`, `stale:${A}`, `stale:${B}`]);
  const held = boardHits({ todos, seen, now: long, putOff: t => t.id === A });
  assert.deepEqual(keys(held), [`ask:${B}`, `stale:${B}`]);
  assert.deepEqual(keys(boardHits({ todos, seen: held.seen, now: long + 60e3 })), [`ask:${B}`, `stale:${B}`], 'back: the days start again');
  assert.ok(keys(boardHits({ todos, seen: held.seen, now: long + RULES.askDays * DAY })).includes(`ask:${A}`));
  assert.deepEqual(keys(boardHits({ todos: [item({ due: '2026-05-01' })], now: T0, putOff: () => true })), [`due:${A}`]);
});

test('the proactive check asks at each pass, so a question put off between two passes is told no more', async () => {
  const clock = { t: at(6) };
  let kept = {};
  const away = new Set();
  const p = createProactive({
    settings: { on: true, state: 'on' }, readBoard: async () => JSON.stringify([item(), other()]),
    putOff: t => away.has(t.id), store: { read: async () => kept, write: async v => { kept = JSON.parse(JSON.stringify(v)); } },
    events: () => ({ proactive: async () => ({ status: 'made' }) }), clock: () => clock.t, log: () => {}
  });
  assert.equal((await p.pass()).hits, 0);
  clock.t = at(6 + RULES.askDays, 12);
  assert.equal((await p.pass()).hits, 2);
  away.add(A);
  clock.t += 5 * 60e3;
  assert.equal((await p.pass()).hits, 1);
});

test('server.mjs: read before it listens, wired to Listen, the proactive check and the answers\' read, and never in the dashboard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  // Swept before it is read: what a cut-short write left holds his list too, and nothing else removes it.
  assert.match(src, /\nconst putOffFile = createSentStore\(join\(HERE, 'data', 'put-off\.json'\)\);\nconst stalePutOffTemps = await putOffFile\.sweep\(\);\nif \(stalePutOffTemps > 0\) console\.log\(`put off: removed \$\{stalePutOffTemps\} temp file[^\n]*\);\nconst putOff = createPutOff\(\{ store: putOffFile, board: \(\) => todos\.readState\(\) \}\);\nawait putOff\.load\(\);\n/);
  assert.match(src, /reads: \{\n {4}todos: \(\) => todos\.read\(\),\n {4}putOff: \(\) => putOff\.holds,/);
  assert.match(src, /createProactive\(\{[^]*?\n {2}putOff: putOff\.holds,/);
  assert.match(src, /createAnswersRoutes\(\{\n {2}answers: \(\) => cardAnswers,\n {2}putOff,/);
  assert.match(src, /const putOffRoutes = createPutOffRoutes\(\{ putOff, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\);/);
  const routed = src.indexOf("if (putOffRoutes.owns(new URL(req.url, 'http://localhost').pathname)) return putOffRoutes.handler(req, res);");
  assert.ok(routed > 0 && routed < src.indexOf("if (req.url.startsWith('/api/')) return api(req, res);"));
  const open = (await readFile(new URL('../routes.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/putOff|put-off/.test(open) && !/putOff/.test(JSON.stringify(pageConfig({ putOff: 1 }, null))));
  // Nothing but a board question has a way in: no approval, alert or failure is named here.
  const lib = (await readFile(fileURLToPath(new URL('../lib/put-off.mjs', import.meta.url)), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/approval|alert|finding|chatStore|append/i.test(lib));
  assert.deepEqual([BACK_HOUR, localDay(at(6, 0, 1)), new Date(backAt(day(9))).getHours()], [7, day(6), 7]);
});
