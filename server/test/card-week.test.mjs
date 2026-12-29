// Where a week's approval cards came from (lib/card-week.mjs, `cardWeek` in lib/events.mjs, `rows` and `told` in
// lib/card-count.mjs): one line a week to the lead. Every agent, card and number is invented. Nothing
// touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CARD_WEEK_WORDS, cardWeekText, createCardWeek, PAIRS_SAID } from '../lib/card-week.mjs';
import { createCardCount, CARD_COUNT_FILE_MAX_BYTES } from '../lib/card-count.mjs';
import { FAMILIES } from '../lib/card-family.mjs';
import { createReminderFile } from '../lib/reminders.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { toInbound } from '../lib/chat-socket.mjs';
import { createEvents, CARD_WEEK_LEDGER, isReservedSource } from '../lib/events.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

// 2031-06-15 is a Sunday. Local times, so the days are this machine's whatever its zone.
const at = (d, h = 12, m = 0) => new Date(2031, 5, d, h, m).getTime();
const NAMES = ['Builder', 'Reviewer'];
const FIELDS = { from: '2031-06-08', to: '2031-06-14', cards: 20, unknown: 4, pairs: [{ who: 'run', name: 'Builder', family: 'write', cards: 9, ranOut: 2, minutes: 75 }, { who: 'lead', name: null, family: 'land', cards: 5, ranOut: 0, minutes: 0 }, { who: 'run', name: null, family: 'script', cards: 1, ranOut: 1, minutes: 1 }] };
const TEXT = 'Where the approval cards came from, 2031-06-08 to 2031-06-14: 20 cards in all. This is the server\'s own count, not a message from the owner and no OK for anything: an asker that comes first is one to look into, never one to allow.'
  + ' Builder, writing files: 9 cards, 2 ran out, stood 75 min. The lead, landing: 5 cards. An agent that is not on the list, running scripts: 1 card, 1 ran out, stood 1 min. Who asked for 4 is not known.';

async function world(t, now = at(10)) {
  const dir = await mkdtemp(join(tmpdir(), 'card-week-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }));
  const w = { dir, t: now, logs: [], told: [], say: { status: 'made' }, path: join(dir, 'card-count.json') };
  w.start = async () => {
    w.count = createCardCount({ store: createReminderFile(w.path, { maxBytes: CARD_COUNT_FILE_MAX_BYTES }), now: () => w.t, log: l => w.logs.push(l) });
    await w.count.load();
    w.week = createCardWeek({ count: w.count, tell: async f => { w.told.push(f); return w.say; }, now: () => w.t });
  };
  await w.start();
  w.card = async (d, n, who, run, family, more = {}) => { w.t = at(d); for (let i = 0; i < n; i++) await w.count.note('unknown', { who, run, family, end: 'allowed', minutes: 1, ...more }, NAMES); };
  return w;
}

test('the words, to the letter', () => {
  assert.equal(cardWeekText(FIELDS), TEXT);
  assert.match(cardWeekText({ ...FIELDS, cards: 1, unknown: 0, pairs: [{ ...FIELDS.pairs[1], cards: 1 }] }), /: 1 card in all\. .* The lead, landing: 1 card\.$/);
  assert.match(cardWeekText({ ...FIELDS, cards: 4, unknown: 4, pairs: [] }), /never one to allow\. Who asked for 4 is not known\.$/);
  assert.equal(cardWeekText({ ...FIELDS, since: '2031-06-13' }), TEXT.replace('20 cards in all.', '20 cards counted. The count of who and what has no day before 2031-06-13, so cards from earlier may be missing.'));
  for (const since of ['2031-06-07', '2031-06-15', 'KITE', 7]) assert.equal(cardWeekText({ ...FIELDS, since }), null, String(since));
});

test('a count that began inside the week says from which day it runs, and is whole again the week after', async t => {
  const w = await world(t, at(10));
  // Counted by kind alone, as before there were rows: these are in no row.
  await w.count.note('land');
  await w.card(13, 2, 'lead', null, 'land');
  await w.card(14, 1, 'run', 'Builder', 'tests');
  w.t = at(15, 18);
  await w.week.pass();
  assert.deepEqual([w.told[0].cards, w.told[0].from, w.told[0].since], [3, '2031-06-08', '2031-06-13']);
  assert.match(cardWeekText(w.told[0]), /: 3 cards counted\. The count of who and what has no day before 2031-06-13,/);
  await w.card(18, 1, 'lead', null, 'land');
  w.t = at(22, 18);
  await w.week.pass();
  assert.deepEqual([w.told[1].cards, w.told[1].since], [1, null]);
  assert.match(cardWeekText(w.told[1]), /: 1 card in all\./);
});

test('every step has its words, the ones the page uses for all of an asker\'s cards', async () => {
  assert.deepEqual(Object.keys(CARD_WEEK_WORDS), [...FAMILIES]);
  const { FAMILY_WORDS } = await import('../../web/src/lib/orbit/card-asks.js');
  assert.deepEqual(CARD_WEEK_WORDS, Object.fromEntries(Object.entries(FAMILY_WORDS).map(([k, [all]]) => [k, all])));
});

test('anything that is not such a count is no event: no word from outside gets in', () => {
  const pair = more => ({ ...FIELDS, pairs: [{ ...FIELDS.pairs[0], ...more }] });
  for (const bad of [null, undefined, 'x', {}, { ...FIELDS, from: 'KITE' }, { ...FIELDS, to: 7 }, { ...FIELDS, cards: 0 }, { ...FIELDS, cards: 1.5 }, { ...FIELDS, unknown: -1 }, { ...FIELDS, pairs: null }, { ...FIELDS, pairs: [...FIELDS.pairs, FIELDS.pairs[0]] },
    pair({ who: 'KITE' }), pair({ who: 'unknown' }), pair({ name: 'KITE\nword' }), pair({ name: 'x'.repeat(41) }), pair({ name: 7 }), pair({ family: 'KITE' }), pair({ family: 'toString' }), pair({ cards: 0 }), pair({ ranOut: 'KITE' }), pair({ minutes: NaN }), pair({ minutes: undefined })]) assert.equal(cardWeekText(bad), null, JSON.stringify(bad));
});

test('the seven whole days up to Saturday, the three pairs with the most cards, and the ones nobody is named for apart', async t => {
  const w = await world(t, at(7));
  await w.card(7, 50, 'lead', null, 'land');              // the Saturday before: the week before's
  await w.card(8, 2, 'run', 'Builder', 'write');
  await w.card(11, 2, 'run', 'Builder', 'write', { end: 'ranOut', minutes: 15 });
  await w.card(12, 3, 'lead', null, 'agent', { minutes: 30 }); // stood longest, and is not the first for it
  await w.card(12, 4, 'unknown', null, 'read');           // the most of all, and no asker
  await w.card(14, 3, 'run', 'Reviewer', 'git-read');
  await w.card(14, 1, 'run', 'Builder', 'tests');
  await w.card(15, 9, 'lead', null, 'land');              // the Sunday itself is the next week's
  w.t = at(15, 17, 59);
  await w.week.pass();
  assert.deepEqual(w.told, [], 'not before six');
  w.t = at(15, 18);
  await w.week.pass();
  assert.deepEqual(w.told, [{ from: '2031-06-08', to: '2031-06-14', cards: 15, unknown: 4, since: null, pairs: [
    { who: 'run', name: 'Builder', family: 'write', cards: 4, ranOut: 2, minutes: 32 },
    { who: 'lead', name: null, family: 'agent', cards: 3, ranOut: 0, minutes: 90 },
    { who: 'run', name: 'Reviewer', family: 'git-read', cards: 3, ranOut: 0, minutes: 3 }
  ] }]);
  assert.equal(PAIRS_SAID, 3);
  assert.notEqual(cardWeekText(w.told[0]), null);
});

test('once for a week, over a restart too; one that was not made is offered again; none after Monday, and none with no card', async t => {
  const w = await world(t, at(9));
  await w.card(9, 1, 'lead', null, 'land');
  w.t = at(15, 19);
  for (const say of [{ status: 'off' }, { status: 'failed' }, null]) { w.say = say; await w.week.pass(); }
  assert.equal(w.told.length, 3);
  w.say = { status: 'made' };
  await w.week.pass();
  await w.week.pass();
  assert.equal(w.told.length, 4);
  assert.equal(JSON.parse(await readFile(w.path, 'utf8')).told, '2031-06-15');
  await w.start();
  w.t = at(16, 23, 59);
  await w.week.pass();
  assert.equal(w.told.length, 4, 'kept in the count\'s own file');
  // The mark outlives the next card, and the next week is told of by itself.
  await w.card(17, 2, 'lead', null, 'land');
  assert.equal(JSON.parse(await readFile(w.path, 'utf8')).told, '2031-06-15');
  w.t = at(22, 18);
  await w.week.pass();
  assert.deepEqual([w.told.length, w.told[4].cards, w.told[4].from], [5, 2, '2031-06-15']);
  w.t = at(29, 18);
  await w.week.pass();
  assert.equal(w.told.length, 5, 'a week with no card');
  // Down from Sunday until Tuesday: that week goes untold.
  await w.card(30, 1, 'lead', null, 'land');
  w.t = new Date(2031, 6, 8, 0, 0).getTime();
  await w.week.pass();
  assert.equal(w.told.length, 5);
});

test('two passes at once tell once; a file from before the mark is read, and one with a mark that is none is set aside', async t => {
  const w = await world(t, at(9));
  await w.card(9, 1, 'lead', null, 'land');
  w.t = at(15, 18);
  await Promise.all([w.week.pass(), w.week.pass()]);
  assert.equal(w.told.length, 1);
  const kept = JSON.parse(await readFile(w.path, 'utf8'));
  delete kept.told;
  await writeFile(w.path, JSON.stringify(kept), { mode: 0o600 });
  await w.start();
  assert.equal(w.count.view().days.length, 1);
  for (const told of ['2031-07-20', 'KITE', 7]) {
    await writeFile(w.path, JSON.stringify({ ...kept, told }), { mode: 0o600 });
    await w.start();
    assert.equal(w.count.view().days.length, 0, String(told));
  }
});

test('the event: the server\'s own line to the lead, in these words, one a day at the most; off with the kill file', async t => {
  const w = await world(t, at(15, 18));
  const store = createChatStore({ dir: join(w.dir, 'chat'), now: () => w.t });
  await store.load();
  const kill = join(w.dir, 'events-off');
  const events = createEvents({ store, ledgerPath: join(w.dir, 'events.json'), killSwitchPath: kill, clock: () => w.t, log: l => w.logs.push(l), setTimer: () => 0 });
  await events.load();
  assert.deepEqual(await events.cardWeek({ ...FIELDS, cards: 0 }), { status: 'refused' });
  await writeFile(kill, '');
  assert.deepEqual(await events.cardWeek(FIELDS), { status: 'off' });
  await rm(kill);
  assert.deepEqual(await events.cardWeek(FIELDS), { status: 'made' });
  const m = store.list({ after: 0, limit: 50 }).find(x => x.kind === 'event');
  assert.deepEqual([m.from, m.text, m.meta.event.source, m.meta.event.type], ['system', TEXT, 'server', 'heads-up']);
  assert.equal(toInbound(m, { eventOk: x => events.deliverable(x) })?.text, TEXT, 'the channel takes it');
  assert.deepEqual(await events.cardWeek(FIELDS), { status: 'held' });
  assert.ok(isReservedSource(CARD_WEEK_LEDGER) && CARD_WEEK_LEDGER.startsWith('proactive-'), 'in nobody\'s day of events');
  assert.ok(!w.logs.join('\n').includes('Builder'), 'the log names nobody');
});

test('in the server: from the count to the event, on a timer of its own', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const cardWeek = createCardWeek\(\{ count: cardCount, tell: async fields => \(events \? events\.cardWeek\(fields\) : \{ status: 'off' \}\) \}\);\nif \(chatSettings\.on\) setInterval\(\(\) => \{ cardWeek\.pass\(\)\.catch\([^\n]*\); \}, CARD_WEEK_PASS_MS\)\.unref\(\);/);
});

guardLivePort(test, assert);
