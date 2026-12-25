// The day's approval cards by kind (lib/card-count.mjs; NEXT §205): a fixed key and a number
// for each day, and nothing else. The file is in a temp folder; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCardCount, dayLine, COUNT_KEYS, COUNT_DAYS, VIEW_DAYS, DAY_MAX, CARD_COUNT_FILE_MAX_BYTES } from '../lib/card-count.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

// Local times, so the days are this machine's whatever its zone.
const at = (d, h = 12) => new Date(2031, 2, d, h).getTime();
const dayOf = d => `2031-03-${String(d).padStart(2, '0')}`;

async function make(t, { now = at(5) } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'card-count-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  await mkdir(join(dir, 'data'));
  const path = join(dir, 'data', 'card-count.json');
  const clock = { t: now };
  const lines = [];
  const world = { diskFails: false };
  const file = createReminderFile(path, { maxBytes: CARD_COUNT_FILE_MAX_BYTES });
  const store = { ...file, write: async v => { if (world.diskFails) throw Object.assign(new Error('full'), { code: 'ENOSPC' }); return file.write(v); } };
  const start = async () => { const c = createCardCount({ store, now: () => clock.t, log: l => lines.push(l) }); await c.load(); return c; };
  return { dir, path, clock, lines, world, start, c: await start(), file: async () => JSON.parse(await readFile(path, 'utf8')) };
}

test('the keys are fixed, and a day\'s line is its total and its keys in their order', () => {
  assert.deepEqual(COUNT_KEYS, ['land', 'agent', 'changes', 'reads', 'unknown']);
  assert.ok(Object.isFrozen(COUNT_KEYS));
  assert.deepEqual([COUNT_DAYS, VIEW_DAYS, DAY_MAX], [60, 7, 9999]);
  assert.equal(dayLine('2031-03-05', { unknown: 3, land: 9, agent: 5 }), 'card-count: 2031-03-05: 17 cards: land 9, agent 5, unknown 3');
  assert.equal(dayLine('2031-03-05', { reads: 1 }), 'card-count: 2031-03-05: 1 card: reads 1');
  assert.equal(dayLine('2031-03-05', { changes: 2, reads: 0 }), 'card-count: 2031-03-05: 2 cards: changes 2');
});

test('a card is counted under the day it ends on, and the file holds keys and numbers only', async t => {
  const m = await make(t);
  assert.deepEqual(m.c.view(), { days: [] });
  for (const key of ['agent', 'land', 'agent', 'unknown', 'changes', 'reads']) await m.c.note(key);
  assert.deepEqual(m.c.view(), { days: [{ day: dayOf(5), counts: { agent: 2, land: 1, unknown: 1, changes: 1, reads: 1 } }] });
  assert.deepEqual(await m.file(), { v: 1, logged: null, days: { [dayOf(5)]: { agent: 2, land: 1, unknown: 1, changes: 1, reads: 1 } } });
  // A key that is not on the list counts as one that can't be told: no word reaches the file.
  for (const key of ['rm -rf /srv', 'named', 'toString', '', null, undefined, 7, {}]) await m.c.note(key);
  assert.deepEqual(m.c.view().days[0].counts, { agent: 2, land: 1, unknown: 9, changes: 1, reads: 1 });
  assert.equal(/rm -rf|named|toString/.test(await readFile(m.path, 'utf8')), false);
  // It is counted at once, before the file is written; the view is a copy.
  const wait = m.c.note('land');
  assert.equal(m.c.view().days[0].counts.land, 2);
  await wait;
  m.c.view().days[0].counts.land = 99;
  assert.equal(m.c.view().days[0].counts.land, 2);
  assert.equal((await readFile(m.path, 'utf8')).length < 400, true);
});

test('a day that is over gets one log line, at the first count of a later day; a restart keeps the count', async t => {
  const m = await make(t);
  await m.c.note('agent');
  await m.c.note('land');
  assert.deepEqual(m.lines, []);
  // The last minute of the day and the first of the next are two days.
  m.clock.t = new Date(2031, 2, 5, 23, 59).getTime();
  await m.c.note('agent');
  m.clock.t = new Date(2031, 2, 6, 0, 1).getTime();
  await m.c.note('unknown');
  assert.deepEqual(m.lines, [`card-count: ${dayOf(5)}: 3 cards: land 1, agent 2`]);
  await m.c.note('unknown');
  assert.equal(m.lines.length, 1, 'once');
  // After a restart the count goes on, and the day already logged is not logged again.
  const again = await m.start();
  assert.deepEqual(again.view().days, [{ day: dayOf(5), counts: { agent: 2, land: 1 } }, { day: dayOf(6), counts: { unknown: 2 } }]);
  m.clock.t = at(8);
  await again.note('reads');
  assert.deepEqual(m.lines, [`card-count: ${dayOf(5)}: 3 cards: land 1, agent 2`, `card-count: ${dayOf(6)}: 2 cards: unknown 2`]);
  assert.equal((await m.file()).logged, dayOf(6));
  // A day with no card logs nothing, and is not in the view.
  assert.deepEqual(again.view().days.map(d => d.day), [dayOf(5), dayOf(6), dayOf(8)]);
});

test('a page gets the last seven days that have a count; sixty are kept; a key stops at its most', async t => {
  const m = await make(t, { now: new Date(2031, 0, 1, 12).getTime() });
  for (let d = 0; d < COUNT_DAYS + 5; d++) { m.clock.t = new Date(2031, 0, 1 + d, 12).getTime(); await m.c.note('agent'); }
  const kept = Object.keys((await m.file()).days);
  assert.equal(kept.length, COUNT_DAYS);
  assert.equal(kept[0], '2031-01-06');
  const view = m.c.view().days;
  assert.equal(view.length, VIEW_DAYS);
  assert.equal(view.at(-1).day, kept.at(-1));
  assert.deepEqual(view.map(d => d.day), kept.slice(-VIEW_DAYS));
  // A file with a key at its most: one more card leaves it there.
  const day = view.at(-1).day;
  await writeFile(m.path, JSON.stringify({ v: 1, logged: null, days: { [day]: { land: DAY_MAX } } }));
  const full = await m.start();
  await full.note('land');
  assert.equal(full.view().days[0].counts.land, DAY_MAX);
});

test('a file that can\'t be read as written is set aside; one that can\'t be written is said once', async t => {
  const bad = [
    { v: 2, logged: null, days: {} }, { v: 1, logged: 'yesterday', days: {} }, { v: 1, logged: null, days: [] },
    { v: 1, logged: null, days: { 'some day': { land: 1 } } }, { v: 1, logged: null, days: { '2031-03-05': { landed: 1 } } },
    { v: 1, logged: null, days: { '2031-03-05': { land: 0 } } }, { v: 1, logged: null, days: { '2031-03-05': { land: 1.5 } } },
    { v: 1, logged: null, days: { '2031-03-05': { land: DAY_MAX + 1 } } }, { v: 1, logged: null, days: { '2031-03-05': { land: 'A WORD' } } }, { v: 1, logged: null, days: { '2031-03-05': ['land'] } },
    { v: 1, logged: null, days: { '2031-03-05': [] } }, { v: 1, logged: null, days: { '2031-03-05': null } }, { v: 1, logged: null, days: { '2031-03-05': 5 } },
    // A day still to come (it is the 5th): counted or logged, no day this server wrote.
    { v: 1, logged: '2031-03-06', days: { '2031-03-05': { land: 1 } } }, { v: 1, logged: null, days: { '2031-03-05': { land: 1 }, '2031-03-06': { land: 1 } } }, { v: 1, logged: '9999-12-31', days: {} },
    // A file that is there and holds no count at all: no JSON, or an empty object.
    'not json', {}
  ];
  // Today's own count, and yesterday's line, are none of these.
  const good = await make(t);
  await writeFile(good.path, JSON.stringify({ v: 1, logged: dayOf(4), days: { [dayOf(4)]: { land: 2 }, [dayOf(5)]: { agent: 1 } } }));
  assert.deepEqual([(await good.start()).view().days.length, good.lines], [2, []]);
  for (const [i, raw] of bad.entries()) {
    const m = await make(t);
    await writeFile(m.path, typeof raw === 'string' ? raw : JSON.stringify(raw));
    const c = await m.start();
    assert.deepEqual(c.view(), { days: [] }, `bad ${i}`);
    assert.deepEqual(m.lines, ['card-count: the count\'s file could not be read as written; it is set aside and the count starts again'], `bad ${i}`);
    assert.ok((await readdir(join(m.dir, 'data'))).includes('card-count.json.damaged'), `bad ${i}`);
  }
  const m = await make(t);
  assert.deepEqual(m.lines, [], 'no file yet is no damage');
  m.world.diskFails = true;
  await m.c.note('agent');
  await m.c.note('agent');
  assert.deepEqual(m.lines, ['card-count: the count\'s file could not be written (ENOSPC); it is kept in memory until it can be']);
  assert.equal(m.c.view().days[0].counts.agent, 2);
  m.world.diskFails = false;
  await m.c.note('agent');
  assert.deepEqual((await m.file()).days[dayOf(5)], { agent: 3 });
  m.world.diskFails = true;
  await m.c.note('agent');
  assert.equal(m.lines.length, 2, 'said again after a write that worked');
});

const ask = async cardCount => {
  const lines = [];
  const h = createHandler({ cache: createCache(), todos: { read: async () => [] }, config: { present: true }, log: l => lines.push(l), ...(cardCount ? { cardCount } : {}) });
  const get = async () => { let body = ''; await h({ method: 'GET', url: '/api/dashboard', headers: { host: '127.0.0.1' } }, { writeHead() {}, end(t) { body = String(t); } }); return JSON.parse(body); };
  return { get, lines };
};

test('the dashboard carries the count as numbers, and goes on without one that fails', async () => {
  const v = { days: [{ day: '2031-03-05', counts: { agent: 2 } }], more: 'left out' };
  assert.deepEqual((await (await ask(() => v)).get()).cardCount, { days: v.days });
  assert.ok(!('cardCount' in await (await ask(null)).get()));
  for (const wrong of [null, 'x', 7, {}, { days: 'none' }]) assert.ok(!('cardCount' in await (await ask(() => wrong)).get()), JSON.stringify(wrong));
  const bad = await ask(() => { throw new Error('x'); });
  assert.ok(!('cardCount' in await bad.get()));
  assert.ok(!('cardCount' in await bad.get()));
  assert.deepEqual(bad.lines.filter(l => l.startsWith('card-count')), ['card-count: the view failed (Error); the dashboard goes on without it']);
});

guardLivePort(test, assert);
