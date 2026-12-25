// What went without him today (lib/without.mjs, lib/without-routes.mjs;
// docs/readme/what-went-without-you.md): the counts, the standing words with the id each one's own
// way off takes, and that a figure which can't be read never comes out as a zero. The updates run
// through the real loop, yeses and ledger of test/helpers/day-world.mjs; every time, commit, id
// and card is invented. Times are local, so the file passes in any zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWithout, createLanded, updatesByYes, dayOfClock, UNREAD, OFF, WITHOUT_ON, LANDED_FRESH_MS } from '../lib/without.mjs';
import { createWithoutRoutes, WITHOUT_PATH } from '../lib/without-routes.mjs';
import { createRefusedCards, KEEP_MS } from '../lib/refused-cards.mjs';
import { createHealLedger } from '../lib/heal-ledger.mjs';
import { createStarts } from '../lib/starts.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { createCheckoutReader, landedArgs, LANDED_MAX } from '../lib/heal-programs.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createUpdatesRoutes } from '../lib/updates-routes.mjs';
import { world, settle, tappedLine, at, NOON, MIN, HOUR, A, B, C } from './helpers/day-world.mjs';

const LIMIT = 15 * MIN;
const boom = () => { throw Object.assign(new Error('x'), { code: 'EIO' }); };
const zero = { state: 'ok', n: 0, part: false };
const noYes = { look: () => 'off', current: () => null };
const none = {
  ledger: { lines: () => [], readable: () => true }, day: noYes, night: noYes, keep: { view: () => ({ on: null, ended: null }) }, cards: () => null,
  landed: async () => zero, back: () => zero
};
const make = (over = {}, now = NOON) => {
  const logs = [];
  const w = createWithout({ ...none, now: () => now, log: l => logs.push(l), ...over });
  return w.make().then(a => ({ ...a, logs }));
};
const scratch = async t => {
  const dir = await mkdtemp(join(tmpdir(), 'without-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return dir;
};
const word = (a, key) => a.words.find(w => w.key === key);

// ---- the day ----

test('today is this Mac\'s own day, from its first moment to the next one\'s', () => {
  for (const t of [at(23, 0), at(23, 12, 10), at(23, 23, 59, 59, 999)]) assert.deepEqual(dayOfClock(t), { from: at(23, 0), until: at(24, 0) });
  assert.deepEqual(dayOfClock(at(24, 0)), { from: at(24, 0), until: at(25, 0) });
  assert.equal(dayOfClock(new Date(2026, 11, 31, 20).getTime()).until, new Date(2027, 0, 1).getTime());
});

test('a day with nothing: every count a zero that was read, and no word', async () => {
  const a = await make({ cards: () => ({ refusedCount: () => ({ state: 'ok', n: 0, away: 0, part: false }), cardLimit: null, awayLimit: null }) });
  assert.deepEqual(a, { from: at(23, 0), to: NOON, until: at(24, 0), updates: { ...zero, trouble: 0 }, refused: { ...zero, away: 0 }, landed: zero, back: zero, words: [], logs: [] });
});

// ---- the updates, over the real loop ----

test('an update that went in by the day\'s yes counts once, under that yes, with the id its Stop takes', async t => {
  const w = await world(t);
  const { p, y } = await w.ready(B);
  await p.looks();
  assert.deepEqual(w.runs, [B]);
  const next = await w.start();
  await settle();
  assert.equal(next.outcomes().at(-1)[0], 'healed');
  const a = await make({ ledger: next.ledger, day: next.day, night: next.yes }, w.clock.t);
  assert.deepEqual(a.updates, { state: 'ok', n: 1, trouble: 0, part: false });
  assert.deepEqual(a.words, [{ key: 'day', stop: y.id, at: y.at, until: null, ended: null, today: 1 }]);
  // The id is the one the route takes: that yes is off after it, and only it.
  assert.equal((await next.day.stop({ id: word(a, 'day').stop })).ok, true);
  const after = await make({ ledger: next.ledger, day: next.day, night: next.yes }, w.clock.t);
  assert.deepEqual([word(after, 'day').stop, word(after, 'day').ended.why, word(after, 'day').today], [null, 'owner', 1]);
  // Tomorrow it is no more: he turned it off, and nothing went in under it.
  const later = at(24, 9);
  assert.deepEqual((await make({ ledger: next.ledger, day: next.day, night: next.yes }, later)).words, []);
});

test('a yes that ended in trouble: the update needed a look, went in under nothing, and there is no Stop', async t => {
  const w = await world(t);
  const { p, y } = await w.ready(B);
  await p.looks();
  w.head = C; // it comes back on another commit
  const next = await w.start();
  await settle();
  assert.equal(next.outcomes().at(-1)[0], 'escalated');
  const a = await make({ ledger: next.ledger, day: next.day, night: next.yes }, w.clock.t);
  assert.deepEqual(a.updates, { state: 'ok', n: 0, trouble: 1, part: false });
  assert.deepEqual([word(a, 'day').stop, word(a, 'day').ended.why, word(a, 'day').today, word(a, 'day').at], [null, 'trouble', 0, y.at]);
});

const line = (outcome, when, ref, x = {}) => ({ ...tappedLine({ clock: { t: when } }, B), outcome, ref, ...x });
test('a tapped update, one called off, one under way and another loop\'s line are no update that went in by itself', () => {
  const D0 = at(23, 0), D1 = at(24, 0) - 1;
  const lines = [
    line('verifying', at(23, 8), 'tap'), line('healed', at(23, 8, 1), 'tap'),
    line('verifying', at(23, 9), 'off', { yes: 'y1' }), line('cleared', at(23, 9, 1), 'off'),
    line('verifying', at(23, 10), 'going', { yes: 'y1' }),
    line('verifying', at(23, 10), 'other', { yes: 'y1', class: 'missed-run' }), line('healed', at(23, 10), 'other', { class: 'missed-run' }),
    line('healed', at(23, 11), 'alone'), line('healed', at(23, 11), undefined)
  ];
  assert.deepEqual(updatesByYes(lines, D0, D1), { n: 0, trouble: 0, by: new Map() });
  const two = [...lines, line('verifying', at(23, 12), 'a', { yes: 'y1' }), line('healed', at(23, 12, 1), 'a'), line('verifying', at(23, 13), 'b', { yes: 'y2' }), line('healed', at(23, 13, 1), 'b'), line('verifying', at(23, 14), 'c', { yes: 'y1' }), line('healed', at(23, 14, 1), 'c'), line('verifying', at(23, 15), 'd', { yes: 'y2' }), line('escalated', at(23, 15, 5), 'd')];
  assert.deepEqual(updatesByYes(two, D0, D1), { n: 3, trouble: 1, by: new Map([['y1', 2], ['y2', 1]]) });
});

test('midnight: an update counts on the day it came up, to the moment', () => {
  const pair = (began, ended, ref) => [line('verifying', began, ref, { yes: 'y1' }), line('healed', ended, ref)];
  const lines = [...pair(at(22, 23, 58), at(22, 23, 59, 59, 999), 'a'), ...pair(at(22, 23, 59), at(23, 0), 'b'), ...pair(at(23, 23, 59), at(24, 0), 'c')];
  const on = t => { const { from, until } = dayOfClock(t); return updatesByYes(lines, from, until - 1).n; };
  assert.deepEqual([on(at(22, 12)), on(at(23, 12)), on(at(24, 12))], [1, 1, 1]);
});

test('the night\'s yes: its end while it stands; the next day it is there only when it was used after midnight', async () => {
  const id = 'a'.repeat(16), given = at(22, 21), until = at(23, 7);
  const yes = ended => ({ look: () => (ended ? 'off' : 'on'), current: () => ({ id, at: given, until, ended }) });
  const lines = [line('verifying', at(23, 1), 'n', { yes: id }), line('healed', at(23, 1, 2), 'n')];
  const ledger = { lines: () => lines, readable: () => true };
  const over = { at: until, why: 'time' };
  assert.deepEqual((await make({ ledger, night: yes(null) }, at(23, 2))).words, [{ key: 'night', stop: id, at: given, until, ended: null, today: 1 }]);
  assert.deepEqual((await make({ ledger, night: yes(over) }, at(23, 9))).words, [{ key: 'night', stop: null, at: given, until, ended: over, today: 1 }]);
  assert.deepEqual((await make({ night: yes(over) }, at(23, 9))).words, [], 'over, and nothing went in');
  assert.deepEqual((await make({ night: yes({ at: at(23, 3), why: 'device' }) }, at(23, 9))).words[0].ended, { at: at(23, 3), why: 'device' }, 'stopped by something today');
  assert.deepEqual((await make({ night: yes({ at: at(22, 23), why: 'device' }) }, at(23, 9))).words, [], 'stopped yesterday');
  assert.deepEqual((await make({ night: yes({ at: at(23, 3), why: 'owner' }) }, at(23, 9))).words, [], 'he stopped it himself, unused');
  // Two yeses, each with its own count.
  const two = await make({ ledger, night: yes(null), day: { look: () => 'on', current: () => ({ id: 'b'.repeat(16), at: given, ended: null }) } }, at(23, 9));
  assert.deepEqual([two.updates.n, two.words.map(w => [w.key, w.today])], [1, [['day', 0], ['night', 1]]]);
});

test('a yes is looked at before it is shown, so one whose time is over has no Stop', async () => {
  let ended = null;
  const day = { look: () => { ended = { at: NOON, why: 'device' }; return 'off'; }, current: () => ({ id: 'b'.repeat(16), at: at(22, 9), ended }) };
  assert.deepEqual((await make({ day })).words, [{ key: 'day', stop: null, at: at(22, 9), until: null, ended: { at: NOON, why: 'device' }, today: 0 }]);
  // Outside its hours, or while who may approve isn't known, it stands.
  for (const state of ['rest', 'wait', 'on']) assert.equal((await make({ day: { look: () => state, current: () => ({ id: 'b'.repeat(16), at: at(22, 9), ended: null }) } })).words[0].stop, 'b'.repeat(16), state);
});

test('Keep building: its id and end while it is on; why, on the day it ended; one JarvisOS did not write is no word of his', async () => {
  const on = { id: 'c'.repeat(16), at: at(23, 8), until: at(24, 8), started: 2, limits: [] };
  const keep = v => ({ keep: { view: () => ({ on: null, ended: null, ...v }) } });
  assert.deepEqual((await make(keep({ on }))).words, [{ key: 'keep', stop: on.id, at: on.at, until: on.until, ended: null, started: 2 }]);
  assert.equal((await make(keep({ on: { ...on, started: undefined } }))).words[0].started, null, 'not counted yet is no zero');
  assert.deepEqual((await make(keep({ ended: { id: 'x', at: at(23, 9), why: 'refill', started: 1 } }))).words, [{ key: 'keep', stop: null, at: null, until: null, ended: { at: at(23, 9), why: 'refill' }, started: 1 }]);
  assert.deepEqual((await make(keep({ ended: { id: 'x', at: at(22, 9), why: 'refill', started: 1 } }))).words, []);
  assert.deepEqual((await make(keep({ ended: { id: 'x', at: at(23, 9), why: 'foreign', started: null } }))).words, []);
});

// ---- the cards ----

const refusal = (id, when, x = {}) => ({ id, relayedAt: when - LIMIT, refusedAt: when, limitMs: LIMIT, unanswered: true, restored: false, ...x });
async function cardsOf(t, clock, dir) {
  const path = join(dir ?? await scratch(t), 'refused-cards.json');
  const c = createRefusedCards({ path, now: () => clock.t });
  await c.load();
  return Object.assign(c, { path });
}
test('the cards that refused themselves today, his answer to their line or none, and those of the shorter limit', async t => {
  const clock = { t: at(23, 12) };
  const c = await cardsOf(t, clock);
  const D0 = at(23, 0);
  assert.deepEqual(c.count(D0, clock.t), { state: 'ok', n: 0, away: 0, part: false });
  for (const [id, when, opt] of [['before', D0 - 1], ['first', D0, { away: true }], ['noon', at(23, 11)], ['late', at(23, 13)]]) { await c.add(refusal(id, when), opt).saved; c.settle(id, when - LIMIT, 'sure'); }
  assert.deepEqual(c.count(D0, clock.t), { state: 'ok', n: 2, away: 1, part: false });
  await c.finish(c.open([{ id: 'noon', relayedAt: at(23, 11) - LIMIT }]), 'leave', 'phone');
  assert.equal(c.count(D0, clock.t).n, 2, 'a line he has put away still happened');
  // One he may have answered at the Mac mini is not counted, and makes it "at least", until the transcripts tell.
  await c.add(refusal('maybe', at(23, 11, 30)), { away: true }).saved;
  assert.deepEqual(c.count(D0, clock.t), { state: 'ok', n: 2, away: 1, part: true });
  assert.deepEqual(c.count(at(23, 11, 15), clock.t), UNREAD, 'alone it is no figure');
  c.settle('maybe', at(23, 11, 30) - LIMIT, 'sure');
  assert.deepEqual(c.count(D0, clock.t), { state: 'ok', n: 3, away: 2, part: false });
  c.settle('maybe', at(23, 11, 30) - LIMIT, 'open');
  // One whose call turned out open was not refused after all.
  c.settle('noon', at(23, 11) - LIMIT, 'open');
  assert.equal(c.count(D0, clock.t).n, 1);
  // One the channel could not vouch for is not counted, and makes it "at least"; alone it is no zero.
  await c.add(refusal('restored', at(23, 10), { restored: true })).saved;
  c.settle('restored', at(23, 10) - LIMIT, 'sure');
  assert.deepEqual(c.count(D0, clock.t), { state: 'ok', n: 1, away: 1, part: true });
  assert.deepEqual(c.count(at(23, 9), clock.t), UNREAD);
  // The day the clocks go back is an hour longer than a finished record is kept.
  assert.equal(c.count(D0 - KEEP_MS, D0 + 1).part, true);
  await c.flush();
});

test('a file of cards that can\'t be read is no zero, that day and after another start; none at all is one', async t => {
  const clock = { t: at(23, 12) };
  const dir = await scratch(t);
  await writeFile(join(dir, 'refused-cards.json'), '{ "version": 1, "cards": [', { mode: 0o600 });
  const c = await cardsOf(t, clock, dir);
  assert.deepEqual(c.count(at(23, 0), clock.t), UNREAD);
  await c.add(refusal('new', clock.t)).saved;
  c.settle('new', clock.t - LIMIT, 'sure');
  await c.flush();
  assert.deepEqual(c.count(at(23, 0), clock.t), UNREAD, 'one more is not the whole day');
  const again = await cardsOf(t, clock, dir);
  assert.deepEqual(again.count(at(23, 0), clock.t), UNREAD, 'the file says so itself');
  clock.t = at(24, 12);
  assert.deepEqual(again.count(at(24, 0), clock.t), { state: 'ok', n: 0, away: 0, part: false }, 'the next day is whole');
  clock.t = at(26, 12);
  await again.add(refusal('later', clock.t)).saved;
  assert.ok(!('lost' in JSON.parse(await readFile(again.path, 'utf8'))), 'and it is forgotten in the end');
});

test('the two limits, as words with no Stop; off with the chat, and no figure where the cards can\'t be read', async () => {
  const store = (count, x = {}) => ({ refusedCount: count, cardLimit: LIMIT, awayLimit: 2 * MIN, ...x });
  const asked = [];
  const a = await make({ cards: () => store((...r) => { asked.push(r); return { state: 'ok', n: 5, away: 3, part: true }; }) });
  assert.deepEqual(asked, [[at(23, 0), NOON]]);
  assert.deepEqual(a.words, [{ key: 'cards', limitMs: LIMIT, today: 5, part: true }, { key: 'nightcards', limitMs: 2 * MIN, hours: [23, 7], today: 3, part: true }]);
  const bad = await make({ cards: () => store(boom) });
  assert.deepEqual([bad.refused, bad.words.map(w => w.today), bad.logs], [UNREAD, [null, null], ['without: could not read the cards (EIO)']]);
  assert.deepEqual((await make({ cards: () => store(() => zero, { cardLimit: null, awayLimit: null }) })).words, []);
  const off = await make();
  assert.deepEqual([off.refused, off.words], [OFF, []]);
});

test('the chat\'s store hands the count and both limits over', async t => {
  const dir = await scratch(t);
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => NOON, log: () => {} });
  await store.load();
  assert.deepEqual(store.refusedCount(at(23, 0), NOON), { state: 'ok', n: 0, away: 0, part: false });
  assert.deepEqual([store.cardLimit, store.awayLimit], [null, null]);
});

// ---- what landed ----

test('a landing by hand is a landing, under no word: the times of origin/main\'s commits, in this day', async () => {
  const D0 = at(23, 0);
  let args = null;
  const git = createCheckoutReader({ gitRead: 'g', repo: '/r', run: async (_, __, o) => { args = o.args; return `${[NOON + MIN, NOON, at(23, 9), D0, D0 - 1000].map(t => t / 1000).join('\n')}\n`; } });
  const a = await make({ landed: createLanded({ git, now: () => NOON }) });
  assert.deepEqual(args, ['log', '--first-parent', '--format=%ct', `--max-count=${LANDED_MAX}`, 'refs/remotes/origin/main', '--']);
  assert.deepEqual(args, landedArgs());
  assert.deepEqual([a.landed, a.updates.n, a.words], [{ state: 'ok', n: 3, part: false }, 0, []]);
});

test('more landings than are read are "at least"; anything but a list of times is not counted', async () => {
  const D0 = at(23, 0);
  const reader = out => createCheckoutReader({ gitRead: 'g', repo: '/r', run: async () => out });
  const many = (n, last) => [...Array.from({ length: n - 1 }, () => NOON / 1000), last / 1000].join('\n');
  assert.deepEqual(await createLanded({ git: reader(many(LANDED_MAX, D0)), now: () => NOON })(D0, NOON), { state: 'ok', n: LANDED_MAX, part: true });
  assert.deepEqual(await createLanded({ git: reader(many(LANDED_MAX, D0 - 1000)), now: () => NOON })(D0, NOON), { state: 'ok', n: LANDED_MAX - 1, part: false });
  assert.deepEqual(await createLanded({ git: reader(many(3, D0)), now: () => NOON })(D0, NOON), { state: 'ok', n: 3, part: false });
  for (const odd of ['', '\n', 'fatal: x', `${NOON / 1000}\n[git-read: output cut]`, `${NOON / 1000} a title`]) {
    const logs = [];
    assert.deepEqual(await createLanded({ git: reader(odd), now: () => NOON, log: l => logs.push(l) })(D0, NOON), UNREAD, odd);
    assert.deepEqual(logs, ['without: what landed could not be read (not-times)']);
  }
});

test('git is asked once a minute at most, one read at a time, and a read that failed is said once', async () => {
  const D0 = at(23, 0);
  const clock = { t: NOON }, logs = [];
  let asked = 0, fail = false;
  const landed = createLanded({ git: { landed: async () => { asked++; await settle(); if (fail) boom(); return { times: [NOON], whole: true }; } }, now: () => clock.t, log: l => logs.push(l) });
  assert.deepEqual((await Promise.all([landed(D0, clock.t), landed(D0, clock.t)])).map(r => r.n), [1, 1]);
  assert.equal(asked, 1);
  clock.t += LANDED_FRESH_MS - 1;
  await landed(D0, clock.t);
  assert.equal(asked, 1);
  fail = true;
  clock.t += 1;
  assert.deepEqual([await landed(D0, clock.t), asked], [UNREAD, 2]);
  clock.t += LANDED_FRESH_MS;
  assert.deepEqual([await landed(D0, clock.t), asked, logs.length], [UNREAD, 3, 1]);
  fail = false;
  clock.t -= HOUR; // the clock was set back
  assert.deepEqual([(await landed(D0, clock.t + 2 * HOUR)).n, asked], [1, 4]);
  assert.deepEqual(await createLanded({ git: null })(D0, NOON), OFF);
});

// ---- taken back ----

test('an update taken back today counts, also once a newer one is in; what can\'t be told is no zero', async t => {
  const dir = await scratch(t);
  const path = join(dir, 'starts.json');
  const run = async list => {
    await writeFile(path, JSON.stringify({ starts: list.slice(0, -1).map(([when, commit]) => ({ at: when, commit })) }));
    const s = createStarts({ on: true, store: createSentStore(path), startedAt: list.at(-1)[0], log: () => {} });
    assert.deepEqual(s.wentBack(at(23, 0)), UNREAD, 'before this start is noted');
    await s.note(list.at(-1)[1]);
    return s.wentBack(at(23, 0));
  };
  assert.deepEqual(await run([[at(22, 9), A], [at(23, 9), B]]), zero);
  assert.deepEqual(await run([[at(22, 9), A], [at(23, 9), B], [at(23, 10), A]]), { ...zero, n: 1 });
  assert.deepEqual(await run([[at(22, 9), A], [at(23, 9), B], [at(23, 10), A], [at(23, 11), C]]), { ...zero, n: 1 });
  assert.deepEqual(await run([[at(21, 9), A], [at(22, 9), B], [at(22, 10), A], [at(23, 9), A]]), zero, 'yesterday\'s is not today\'s');
  assert.deepEqual(await run([[at(22, 9), A], [at(22, 10), B], [at(23, 0), A]]), { ...zero, n: 1 }, 'the day\'s first moment is in it');
  assert.deepEqual(await run([[at(22, 9), A], [at(23, 9), null]]), UNREAD);
  assert.deepEqual(await run([[at(23, 9), A]]), UNREAD, 'nothing before it to compare with');
  assert.deepEqual(await run([[at(22, 9), A], [at(23, 9), B], [at(23, 10), A], [at(23, 11), null]]), { state: 'ok', n: 1, part: true });
  assert.deepEqual(createStarts({ on: false, store: null, startedAt: NOON }).wentBack(0), OFF);
});

// ---- what can't be read ----

test('a ledger that could not be read: no figure for the updates, nor under a yes', async t => {
  const dir = await scratch(t);
  await mkdir(join(dir, 'data'));
  const path = join(dir, 'data', 'heals.json');
  const ledger = createHealLedger({ path, now: () => NOON });
  assert.equal(ledger.readable(), false, 'not before it was read');
  await ledger.load();
  assert.equal(ledger.readable(), true, 'no file yet: nothing done');
  await writeFile(path, '{ damaged');
  await assert.rejects(ledger.load());
  assert.equal(ledger.readable(), false);
  const day = { look: () => 'on', current: () => ({ id: 'b'.repeat(16), at: at(22, 9), ended: null }) };
  const a = await make({ ledger, day });
  assert.deepEqual([a.updates, word(a, 'day').today, word(a, 'day').stop], [UNREAD, null, 'b'.repeat(16)]);
  await writeFile(path, JSON.stringify([]));
  await ledger.load();
  assert.equal(ledger.readable(), true);
  await chmod(path, 0o600);
});

test('one part that fails costs itself alone, and the log says so once', async () => {
  const good = { on: { id: 'c'.repeat(16), at: at(23, 8), until: at(24, 8), started: 0 }, ended: null };
  const logs = [];
  const w = createWithout({ ...none, ledger: { readable: () => true, lines: boom }, day: { look: boom, current: () => null }, night: { look: () => 'on', current: boom }, keep: { view: () => good }, cards: boom, landed: async () => boom(), back: boom, now: () => NOON, log: l => logs.push(l) });
  const a = await w.make();
  assert.deepEqual([a.updates, a.refused, a.landed, a.back, a.words.map(x => x.key)], [UNREAD, OFF, UNREAD, UNREAD, ['keep']]);
  await w.make();
  assert.deepEqual(logs, ['without: could not read the day\'s yes (EIO), the night\'s yes (EIO), the chat (EIO), the ledger (EIO), what landed (EIO), the starts (EIO)']);
  const b = await make({ keep: { view: boom } });
  assert.deepEqual([b.words, b.logs], [[], ['without: could not read keep building (EIO)']]);
});

// ---- the route ----

const devices = { authenticate: cookie => (cookie === 'ok' ? { id: 'd1' } : null) };
async function call({ method = 'GET', headers = {}, make: made = async () => ({ words: [] }), login = null, on } = {}) {
  const lines = [];
  const routes = createWithoutRoutes({ without: { make: made }, devices, login, ...(on === undefined ? {} : { on }), log: (...a) => lines.push(a.join(' ')) });
  const res = { headersSent: false, writeHead(status, h) { this.status = status; this.headers = h; this.headersSent = true; return this; }, end(b) { this.body = b; } };
  await routes.handler({ method, url: WITHOUT_PATH, headers: { cookie: 'ok', ...headers } }, res);
  return { status: res.status, json: JSON.parse(res.body), store: new Headers(res.headers).get('cache-control'), lines };
}

test('only a paired device reads it, as the owner when a login is set, and nothing is written by it', async () => {
  const ok = await call();
  assert.deepEqual([ok.status, ok.json, ok.store], [200, { words: [] }, 'no-store']);
  assert.equal((await call({ headers: { cookie: 'no' } })).status, 401);
  assert.equal((await call({ login: 'me@example.test' })).status, 403);
  assert.equal((await call({ login: 'me@example.test', headers: { 'tailscale-user-login': 'me@example.test' } })).status, 200);
  for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await call({ method })).status, 405);
  const failed = await call({ make: boom });
  assert.deepEqual([failed.status, failed.json, failed.lines], [500, { error: 'internal error' }, ['without: the answer could not be made EIO']]);
});

test('one constant takes it off: then the route says what a server without it says, and reads nothing', async () => {
  assert.equal(WITHOUT_ON, true);
  let made = 0;
  assert.equal((await call({ on: false, make: async () => { made++; return {}; } })).status, 404);
  assert.equal(made, 0);
  assert.match(await readFile(new URL('../lib/without-routes.mjs', import.meta.url), 'utf8'), /on = WITHOUT_ON,/);
});

test('it reads and no more: no call that gives, ends or writes, and Stop is the routes that were there', async () => {
  const bare = async f => (await readFile(new URL(`../lib/${f}`, import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  for (const f of ['without.mjs', 'without-routes.mjs']) assert.doesNotMatch(await bare(f), /\bgrant\b|\.stop\(|\.end\(['"]|\.set\(['"]|\.append\(|writeFile|\.write\(|spawn|execFile|guardWrite|readBody/, f);
  const updates = createUpdatesRoutes({ yes: noYes, stepUp: null, devices: null });
  assert.ok(updates.owns('/api/updates/stop') && !updates.owns(WITHOUT_PATH));
});

test('server.mjs: the same guard as the Feed, every read this server\'s own, and nothing of it in /api/dashboard', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).replace(/^\s*\/\/.*$/gm, '');
  assert.match(src, /createWithout\(\{ ledger: healLedger, day: updatesDay, night: updatesYes, keep: keepBuilding, cards: \(\) => chatStoreForFind, landed, back: starts\.wentBack \}\)/);
  assert.match(src, /createWithoutRoutes\(\{ without, devices: chatDevicesForFeed, login: chatSettings\.on \? chatSettings\.login : null \}\)/);
  assert.match(src, /const landed = createLanded\(\{ git: toPushSettings\.gitRead \? createCheckoutReader\(\{ gitRead: toPushSettings\.gitRead, repo: join\(HERE, '\.\.'\) \}\) : null \}\);/);
  assert.match(src, /if \(withoutRoutes\.owns\(new URL\(req\.url, 'http:\/\/localhost'\)\.pathname\)\) return withoutRoutes\.handler\(req, res\);\n/);
  assert.ok(src.indexOf('withoutRoutes.owns') < src.indexOf("if (req.url.startsWith('/api/')) return api("));
  assert.equal(src.match(/\bwithout\b/g).length, 4, 'its two imports, made once, and read by its route alone');
  assert.doesNotMatch(await readFile(new URL('../routes.mjs', import.meta.url), 'utf8'), /without\.mjs|wentBack|refusedCount/);
});
