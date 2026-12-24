// The board's write token as Control Room events (lib/events.mjs, `board`; boards
// 3ad5dadb and e5e837ed): a replaced token, a removed file and refused writes, each in
// fixed words, the first at once and later ones counted into one event an hour, six a
// day, toward nobody else's caps; counted but never made while the kill switch is on;
// and no socket source may take a `board` name. Every number is invented; the store and
// the ledger live in a temp folder, and nothing here touches :8322 or a real token file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore } from '../lib/chat-store.mjs';
import {
  createEvents, readEventsConfig, boardText, BOARD_SOURCE, BOARD_EVENTS, BOARD_REASONS, BOARD_GAP_MS, BOARD_DAILY,
  DAILY_TOTAL, PER_SOURCE_HOURLY, EVENT_TTL_MS, IDLE_LEDGER
} from '../lib/events.mjs';
import { BOARD_REFUSALS, BOARD_SOCKET_NO_TOKEN, BOARD_TOKEN_ON_TCP, BOARD_TOKEN_CHANGES } from '../lib/board-token.mjs';
import { toInbound } from '../lib/chat-socket.mjs';

const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const at = (d, h, min = 0) => new Date(2026, 11, d, h, min).getTime(); // December 2026, local
const T0 = at(2, 14, 5);
const ALL = new Set(['cron:launchd', 'service']);
const cronAlert = n => ({ text: 'x', kind: 'cron', key: `cron:launchd:com.example.j${n}`, since: T0, exit: 1 });

async function setup(t, { clockAt = T0 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'board-events-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const clock = { t: clockAt };
  const logs = [];
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  const killSwitchPath = join(dir, 'events-off');
  let refuse = false;
  const shown = new Proxy(store, {
    get(target, k) {
      if (k === 'append' && refuse) return async () => { throw Object.assign(new Error('refused'), { code: 'EFAKE' }); };
      const v = target[k];
      return typeof v === 'function' ? v.bind(target) : v;
    }
  });
  const ledgerPath = join(dir, 'events.json');
  const make = () => createEvents({ store: shown, ledgerPath, killSwitchPath, clock: () => clock.t, log: l => logs.push(l), setTimer: () => 0 });
  const events = make();
  await events.load();
  const eventsOf = () => store.list({ after: 0, limit: 200 }).filter(m => m.kind === 'event');
  return { dir, clock, logs, store, events, make, eventsOf, killSwitchPath, ledgerPath, failAppend: v => { refuse = v; } };
}
const refused = (s, reason = 'none') => s.events.board('write-refused', { reason });

// ---- the words ----

test('the words are fixed: what happened, when, how often, and for refusals how many for each reason', () => {
  assert.equal(boardText('token-changed', { since: T0 }), 'Board write token: the token in its file changed at 14:05. A write that sends an earlier token is refused.');
  assert.equal(boardText('token-changed', { n: 3, since: T0 }), 'Board write token: the token in its file changed 3 times since 14:05. A write that sends an earlier token is refused.');
  assert.equal(boardText('token-off', { since: T0 }), 'Board write token: its file was removed at 14:05. While there is no file, any program on this machine can write the board and acknowledge an alert.');
  assert.equal(boardText('token-off', { n: 2, since: T0 }), 'Board write token: its file was removed 2 times since 14:05. While there is no file, any program on this machine can write the board and acknowledge an alert.');
  assert.equal(boardText('write-refused', { n: 1, since: T0, reasons: { none: 1 } }), 'Board write token: 1 write to the board or the acks refused at 14:05 (1 with no token). The JarvisOS log names each route.');
  assert.equal(boardText('write-refused', { n: 6, since: T0, reasons: { broken: 1, wrong: 2, none: 3 } }),
    "Board write token: 6 writes to the board or the acks refused since 14:05 (3 with no token, 2 with a wrong token, 1 while the token file can't be used). The JarvisOS log names each route.");
  // A token sent to the TCP port has a reason of its own (board 1af20f3c), and with one in
  // the count the event says "requests": that one may have been a read, or a page.
  assert.equal(boardText('write-refused', { n: 1, since: T0, reasons: { port: 1 } }), 'Board write token: 1 request refused at 14:05 (1 with a token sent to the TCP port, which takes none). The JarvisOS log has the details.');
  assert.equal(boardText('write-refused', { n: 5, since: T0, reasons: { none: 1, wrong: 1, broken: 1, port: 2 }, more: true }),
    "Board write token: 5 more requests refused since 14:05 (1 with no token, 1 with a wrong token, 1 while the token file can't be used, 2 with a token sent to the TCP port, which takes none). The JarvisOS log has the details.");
  assert.equal(boardText('write-refused', { n: 1, since: T0, reasons: { none: 1, port: 0 } }), 'Board write token: 1 write to the board or the acks refused at 14:05 (1 with no token). The JarvisOS log names each route.');
  // A count that waited behind an earlier event says "more", so it never reads as that event again.
  assert.equal(boardText('write-refused', { n: 1, since: T0, reasons: { wrong: 1 }, more: true }), 'Board write token: 1 more write to the board or the acks refused at 14:05 (1 with a wrong token). The JarvisOS log names each route.');
  assert.equal(boardText('write-refused', { n: 4, since: T0, reasons: { none: 4 }, more: true }), 'Board write token: 4 more writes to the board or the acks refused since 14:05 (4 with no token). The JarvisOS log names each route.');
  for (const more of [false, undefined, null, 1, 'true']) assert.ok(!boardText('write-refused', { n: 2, since: T0, more }).includes('more'), String(more));
  assert.equal(boardText('token-off', { since: T0, more: true }), boardText('token-off', { since: T0 }), 'a token event has its time, and needs no "more"');
  // A reason it doesn't know, or a count that is not one, is left out; the total stands.
  assert.equal(boardText('write-refused', { n: 2, since: T0, reasons: { none: 0, wrong: '2', other: 5, constructor: 1 } }), 'Board write token: 2 writes to the board or the acks refused since 14:05. The JarvisOS log names each route.');
  for (const [what, opts] of [
    ['other', { since: T0 }], ['constructor', { since: T0 }], [undefined, { since: T0 }], ['token-off', { n: 0, since: T0 }], ['token-off', { n: 1.5, since: T0 }], ['write-refused', { n: '3', since: T0 }],
    ['token-off', {}], ['token-changed', undefined], ['write-refused', { n: 2 }], ['token-off', { since: NaN }], ['token-off', { since: '14:05' }], ['token-off', { since: null }]
  ]) {
    assert.equal(boardText(what, opts), null, `${what} ${JSON.stringify(opts)}`);
  }
});

// Boards be178c63 (Ultron's B-L1, B-L4) and 01c44f6a.
test('the words for a file that can\'t be used, and for one removed or written while the server was down: seen at, never happened at', () => {
  const tail = "Until the file is fixed or removed, every write on the board's socket is refused, with a token or without; only the page on a paired device can write. The JarvisOS log says why.";
  assert.equal(boardText('token-broken', { since: T0 }), `Board write token: its file can't be used, seen at 14:05. ${tail}`);
  assert.equal(boardText('token-broken', { n: 3, since: T0 }), `Board write token: its file can't be used, seen 3 times since 14:05. ${tail}`);
  assert.equal(boardText('token-off-down', { since: T0 }), 'Board write token: its file was removed while JarvisOS was down, seen at 14:05. While there is no file, any program on this machine can write the board and acknowledge an alert.');
  assert.equal(boardText('token-off-down', { n: 2, since: T0 }), 'Board write token: its file was removed while JarvisOS was down, seen 2 times since 14:05. While there is no file, any program on this machine can write the board and acknowledge an alert.');
  assert.equal(boardText('token-written-down', { since: T0 }), 'Board write token: its file was written while JarvisOS was down, seen at 14:05. If the token in it changed, a write that sends the earlier one is refused.');
  assert.equal(boardText('token-written-down', { n: 2, since: T0 }), 'Board write token: its file was written while JarvisOS was down, seen 2 times since 14:05. If the token in it changed, a write that sends the earlier one is refused.');
  // The marker that could not be kept (board d057ed73, Ultron's 12-05 L8).
  assert.equal(boardText('marker-failed', { since: T0 }), "Board write token: the marker beside its file could not be kept, seen at 14:05. The token still guards every write; but if its file is removed or written while JarvisOS is down, the next start will not say so. The JarvisOS log has the error's code.");
  assert.match(boardText('marker-failed', { n: 4, since: T0 }), /could not be kept, seen 4 times since 14:05\. /);
  // The words a write-refused event uses are never these, and none of them takes a reason.
  for (const what of ['token-broken', 'token-off-down', 'token-written-down', 'marker-failed']) {
    assert.equal(boardText(what, { since: T0, reasons: { wrong: 4 }, more: true }), boardText(what, { since: T0 }), what);
    assert.equal(boardText(what, {}), null, what);
  }
});

test('a file that can\'t be used is an event under its own name; the marker\'s two are events under the names of what they are, and share those names\' hour', async t => {
  const s = await setup(t);
  assert.deepEqual(await s.events.board('token-broken'), { status: 'made' });
  const [m] = s.eventsOf();
  assert.equal(m.text, boardText('token-broken', { n: 1, since: T0 }));
  assert.deepEqual(m.meta.event, { v: 1, source: 'board', type: 'board-token-broken', count: 1, keys: [], live: false });
  assert.deepEqual(s.events.ledger.made, [{ source: 'board-token-broken', at: T0 }]);
  // A second within the hour is counted, not told.
  assert.deepEqual(await s.events.board('token-broken'), { status: 'held' });
  // Removed while down: told as board-token-off, in its own words.
  assert.deepEqual(await s.events.board('token-off-down'), { status: 'made' });
  assert.deepEqual(s.eventsOf().map(e => [e.meta.event.type, e.text]).at(-1), ['board-token-off', boardText('token-off-down', { n: 1, since: T0 })]);
  // A removal while running, minutes later, is the same event name: it waits out that name's hour.
  s.clock.t += 5 * MIN;
  assert.deepEqual(await s.events.board('token-off'), { status: 'held' });
  // Written while down: board-token-changed, and a change while running then waits behind it.
  assert.deepEqual(await s.events.board('token-written-down'), { status: 'made' });
  assert.deepEqual(s.eventsOf().map(e => [e.meta.event.type, e.text]).at(-1), ['board-token-changed', boardText('token-written-down', { n: 1, since: T0 + 5 * MIN })]);
  assert.deepEqual(await s.events.board('token-changed'), { status: 'held' });
  // None of them takes a reason.
  for (const what of ['token-broken', 'token-off-down', 'token-written-down', 'marker-failed']) assert.deepEqual(await s.events.board(what, { reason: 'wrong' }), { status: 'refused' }, what);
  assert.equal(s.eventsOf().length, 3);
  // A marker that could not be kept is told under the broken file's name, so it waits out
  // that name's hour, and is then told in its own words.
  assert.deepEqual(await s.events.board('marker-failed'), { status: 'held' });
  const fresh = await setup(t);
  assert.deepEqual(await fresh.events.board('marker-failed'), { status: 'made' });
  const [made] = fresh.eventsOf();
  assert.equal(made.text, boardText('marker-failed', { n: 1, since: T0 }));
  assert.deepEqual(made.meta.event, { v: 1, source: 'board', type: 'board-token-broken', count: 1, keys: [], live: false });
  assert.deepEqual(fresh.events.ledger.made, [{ source: 'board-token-broken', at: T0 }]);
});

test('the names: one source, four event names, and the reasons are the refusals\' own kinds', () => {
  assert.equal(BOARD_SOURCE, 'board');
  assert.deepEqual({ ...BOARD_EVENTS }, {
    'token-changed': 'board-token-changed', 'token-off': 'board-token-off', 'write-refused': 'board-write-refused',
    // Boards be178c63 and 01c44f6a: one new event name, and the marker's two findings under the names of what they are.
    'token-broken': 'board-token-broken', 'token-off-down': 'board-token-off', 'token-written-down': 'board-token-changed',
    // Board d057ed73 (Ultron's 12-05 L8): the marker that could not be kept, under the broken file's name.
    'marker-failed': 'board-token-broken'
  });
  assert.deepEqual([...new Set(Object.values(BOARD_EVENTS))], ['board-token-changed', 'board-token-off', 'board-write-refused', 'board-token-broken'], 'four event names in all');
  assert.deepEqual(Object.keys(BOARD_EVENTS).filter(w => w !== 'write-refused').sort(), [...BOARD_TOKEN_CHANGES].sort(), 'every word the token tells, and no other');
  const kinds = [...Object.values(BOARD_REFUSALS), BOARD_SOCKET_NO_TOKEN, BOARD_TOKEN_ON_TCP].map(r => r.kind);
  assert.deepEqual(Object.keys(BOARD_REASONS).sort(), [...new Set(kinds)].sort());
  assert.deepEqual([BOARD_TOKEN_ON_TCP.kind, kinds.filter(k => k === 'port').length], ['port', 1], 'a token at the port shares its reason with no other refusal');
  assert.deepEqual(Object.keys(BOARD_REFUSALS).sort(), Object.values(BOARD_REFUSALS).map(r => r.kind).sort(), 'each refusal is named by its key');
  // What the token's own check tells is something this source takes.
  for (const what of BOARD_TOKEN_CHANGES) assert.ok(Object.hasOwn(BOARD_EVENTS, what), what);
  assert.equal(BOARD_GAP_MS, HOUR);
  assert.equal(BOARD_DAILY, 6);
});

// ---- one event ----

test('one call is one event: source board, its own type, fixed words, no alert key, deliverable for two hours', async t => {
  const s = await setup(t);
  assert.deepEqual(await s.events.board('token-changed'), { status: 'made' });
  const [m] = s.eventsOf();
  assert.equal(s.eventsOf().length, 1);
  assert.equal(m.from, 'system');
  assert.equal(m.text, 'Board write token: the token in its file changed at 14:05. A write that sends an earlier token is refused.');
  assert.deepEqual(m.meta.event, { v: 1, source: 'board', type: 'board-token-changed', count: 1, keys: [], live: false });
  assert.ok(s.events.deliverable(m));
  const line = toInbound(m, { eventOk: () => true });
  assert.deepEqual([line.type, line.source, line.event, line.text], ['event', 'board', 'board-token-changed', m.text]);
  assert.deepEqual(s.events.ledger.keys, {});
  assert.deepEqual(s.events.ledger.made, [{ source: 'board-token-changed', at: T0 }]);
  s.clock.t = T0 + EVENT_TTL_MS - 1;
  assert.ok(s.events.deliverable(m));
  s.clock.t = T0 + EVENT_TTL_MS;
  assert.ok(!s.events.deliverable(m), 'two hours on it says nothing new');
});

test('anything but the three, a refusal with no known reason, or a token event with one: refused, nothing made or counted', async t => {
  const s = await setup(t);
  for (const [what, opts] of [
    ['other', undefined], ['constructor', undefined], ['board-token-off', undefined], [undefined, undefined], [null, {}],
    ['write-refused', undefined], ['write-refused', {}], ['write-refused', { reason: 'other' }], ['write-refused', { reason: 'constructor' }], ['write-refused', { reason: null }],
    ['token-off', { reason: 'none' }], ['token-changed', { reason: 'wrong' }]
  ]) {
    assert.deepEqual(await s.events.board(what, opts), { status: 'refused' }, `${what} ${JSON.stringify(opts)}`);
  }
  assert.equal(s.eventsOf().length, 0);
  assert.deepEqual(s.events.ledger.made, []);
  // Nothing was counted either: the first real one says 1.
  assert.deepEqual(await refused(s), { status: 'made' });
  assert.equal(s.eventsOf()[0].text, boardText('write-refused', { n: 1, since: T0, reasons: { none: 1 } }));
});

test('a token at the TCP port reaches the lead under its own reason, from the port\'s own refusal', async t => {
  const s = await setup(t);
  assert.deepEqual(await refused(s, BOARD_TOKEN_ON_TCP.kind), { status: 'made' });
  assert.equal(s.eventsOf()[0].text, boardText('write-refused', { n: 1, since: T0, reasons: { port: 1 } }));
  assert.equal(s.eventsOf()[0].meta.event.type, 'board-write-refused');
});

// ---- the rate ----

test('refused writes: the first is told at once, the rest of the hour counted with no file write, then one event with the count', async t => {
  const s = await setup(t);
  assert.deepEqual(await refused(s), { status: 'made' });
  const saved = await stat(s.ledgerPath);
  s.clock.t = T0 + 2 * MIN;
  assert.deepEqual(await refused(s, 'none'), { status: 'held' });
  s.clock.t = T0 + 3 * MIN;
  assert.deepEqual(await refused(s, 'wrong'), { status: 'held' });
  assert.deepEqual(await refused(s, 'none'), { status: 'held' });
  assert.deepEqual(await refused(s, 'broken'), { status: 'held' });
  assert.equal(s.eventsOf().length, 1);
  assert.equal((await stat(s.ledgerPath)).ino, saved.ino, 'a counted refusal rewrote the ledger');
  // A pass inside the hour tells nothing; the last minute of it neither.
  assert.equal(await s.events.release(), 0);
  s.clock.t = T0 + BOARD_GAP_MS - 1;
  await s.events.release();
  assert.equal(s.eventsOf().length, 1);
  // The hour is over: the notifier's next pass tells the four, since the first of them.
  s.clock.t = T0 + BOARD_GAP_MS;
  await s.events.release();
  assert.equal(s.eventsOf().length, 2);
  assert.equal(s.eventsOf()[1].text, "Board write token: 4 more writes to the board or the acks refused since 14:07 (2 with no token, 1 with a wrong token, 1 while the token file can't be used). The JarvisOS log names each route.");
  assert.equal(s.eventsOf()[1].meta.event.type, 'board-write-refused');
  assert.deepEqual(s.events.ledger.made.map(e => e.source), ['board-write-refused', 'board-write-refused']);
  assert.deepEqual(JSON.parse(await readFile(s.ledgerPath, 'utf8')).made.length, 2, 'the pass saved it');
  // Told: nothing waits, so the next pass an hour on makes nothing.
  s.clock.t = T0 + 2 * BOARD_GAP_MS;
  await s.events.release();
  assert.equal(s.eventsOf().length, 2);
  // And a refusal then is told at once again, counting from 1.
  assert.deepEqual(await refused(s, 'wrong'), { status: 'made' });
  assert.equal(s.eventsOf()[2].text, boardText('write-refused', { n: 1, since: T0 + 2 * BOARD_GAP_MS, reasons: { wrong: 1 } }));
});

test('the notifier\'s own pass tells what waited, with no other event to make', async t => {
  const s = await setup(t);
  await refused(s);
  await refused(s);
  s.clock.t = T0 + BOARD_GAP_MS;
  await s.events.fromAlerts([], { observable: ALL });
  assert.deepEqual(s.eventsOf().map(m => m.meta.event.type), ['board-write-refused', 'board-write-refused']);
});

test('each of the three has its own hour', async t => {
  const s = await setup(t);
  assert.equal((await refused(s)).status, 'made');
  assert.equal((await s.events.board('token-changed')).status, 'made');
  assert.equal((await s.events.board('token-off')).status, 'made');
  assert.equal((await s.events.board('token-off')).status, 'held');
  assert.equal((await s.events.board('token-changed')).status, 'held');
  assert.equal((await s.events.board('token-changed')).status, 'held');
  assert.equal(s.eventsOf().length, 3);
  s.clock.t = T0 + BOARD_GAP_MS;
  await s.events.release();
  assert.deepEqual(s.eventsOf().slice(3).map(m => m.text).sort(), [
    boardText('token-changed', { n: 2, since: T0 }),
    boardText('token-off', { n: 1, since: T0 })
  ].sort());
});

test('six of a kind a day: the seventh waits for the first to be a day old, counted meanwhile', async t => {
  const s = await setup(t);
  for (let i = 0; i < BOARD_DAILY; i++) {
    s.clock.t = T0 + i * BOARD_GAP_MS;
    assert.equal((await refused(s)).status, 'made', i);
  }
  s.clock.t = T0 + BOARD_DAILY * BOARD_GAP_MS;
  assert.equal((await refused(s)).status, 'held', 'the hour is over, the day is not');
  assert.equal((await s.events.board('token-off')).status, 'made', 'another kind has its own six');
  s.clock.t = T0 + DAY - 1;
  assert.equal((await refused(s, 'wrong')).status, 'held');
  await s.events.release();
  assert.equal(s.eventsOf().filter(m => m.meta.event.type === 'board-write-refused').length, BOARD_DAILY);
  s.clock.t = T0 + DAY;
  await s.events.release();
  const told = s.eventsOf().filter(m => m.meta.event.type === 'board-write-refused');
  assert.equal(told.length, BOARD_DAILY + 1);
  assert.equal(told.at(-1).text, boardText('write-refused', { n: 2, since: T0 + BOARD_DAILY * BOARD_GAP_MS, reasons: { none: 1, wrong: 1 }, more: true }));
});

test('the hour holds across a restart; a count that was waiting does not', async t => {
  const s = await setup(t);
  await refused(s);
  await refused(s);
  const again = s.make();
  await again.load();
  s.clock.t = T0 + 10 * MIN;
  assert.deepEqual(await again.board('write-refused', { reason: 'none' }), { status: 'held' });
  s.clock.t = T0 + BOARD_GAP_MS;
  await again.release();
  assert.equal(s.eventsOf().at(-1).text, boardText('write-refused', { n: 1, since: T0 + 10 * MIN, reasons: { none: 1 }, more: true }));
  assert.equal(s.eventsOf().at(-1).text, 'Board write token: 1 more write to the board or the acks refused at 14:15 (1 with no token). The JarvisOS log names each route.');
});

// ---- nobody else's caps ----

test('board events count toward neither the day\'s 30 nor a source\'s hour, and the others\' never hold one', async t => {
  const s = await setup(t);
  // A ledger a day of trouble left: 29 job failures and every board event a day allows.
  const made = [
    ...Array.from({ length: DAILY_TOTAL - 1 }, (_, i) => ({ source: i % 2 ? 'launchd' : 'service', at: T0 - 2 * HOUR - i * MIN })),
    ...[...new Set(Object.values(BOARD_EVENTS))].flatMap(source => Array.from({ length: BOARD_DAILY }, (_, i) => ({ source, at: T0 - 2 * HOUR - i * HOUR })))
  ];
  await writeFile(s.ledgerPath, JSON.stringify({ v: 1, made }));
  const events = s.make();
  await events.load();
  assert.equal(events.ledger.made.length, DAILY_TOTAL - 1 + 4 * BOARD_DAILY);
  const out = await events.fromAlerts([cronAlert(1)], { observable: ALL });
  assert.equal(out.made, 1, 'the 30th job failure of the day is still told');
  assert.equal(out.held, 0);
  // And the day's 30 is still a cap for the others: the 31st is held.
  const next = await events.fromAlerts([cronAlert(1), { text: 'x', kind: 'service', key: 'service:launchd:Tunnel', since: T0 }], { observable: ALL });
  assert.deepEqual([next.made, next.held], [0, 1]);
  // The other way: a day's 30 used up holds no board event.
  const full = await setup(t);
  await writeFile(full.ledgerPath, JSON.stringify({ v: 1, made: Array.from({ length: DAILY_TOTAL + 5 }, (_, i) => ({ source: 'launchd', at: T0 - i * MIN })) }));
  const busy = full.make();
  await busy.load();
  assert.deepEqual(await busy.board('token-off'), { status: 'made' });
  assert.deepEqual(await busy.board('write-refused', { reason: 'wrong' }), { status: 'made' });
  assert.ok(PER_SOURCE_HOURLY < DAILY_TOTAL);
  assert.ok(!Object.values(BOARD_EVENTS).includes(IDLE_LEDGER));
});

// ---- told at any hour ----

test('a board event is told at night too: it goes to the lead, not to a phone', async t => {
  const s = await setup(t, { clockAt: at(2, 23, 30) });
  assert.deepEqual(await s.events.board('token-off'), { status: 'made' });
  assert.equal(s.eventsOf().length, 1);
  assert.deepEqual(s.events.ledger.quiet, []);
});

// ---- the kill switch ----

test('the kill switch: nothing made and no file write; the count joins the suppressed line at the next pass', async t => {
  const s = await setup(t);
  await writeFile(s.killSwitchPath, '');
  assert.deepEqual(await refused(s), { status: 'off' });
  assert.deepEqual(await refused(s, 'wrong'), { status: 'off' });
  assert.deepEqual(await s.events.board('token-off'), { status: 'off' });
  assert.equal(s.eventsOf().length, 0);
  await assert.rejects(stat(s.ledgerPath), { code: 'ENOENT' }, 'a call that only counts wrote the ledger');
  s.clock.t = T0 + 5 * MIN;
  await s.events.release();
  const [line] = s.eventsOf();
  assert.equal(s.eventsOf().length, 1);
  assert.equal(line.text, '3 events suppressed since 14:05: events were off');
  assert.equal(line.state, 'off');
  assert.ok(!s.events.deliverable(line));
  assert.deepEqual(s.events.ledger.made, [], 'a suppressed one uses no place in the hour or the day');
  // The switch off again: nothing waits, and the next one is told at once.
  await unlink(s.killSwitchPath);
  s.clock.t = T0 + 6 * MIN;
  await s.events.release();
  assert.equal(s.eventsOf().length, 1);
  assert.deepEqual(await refused(s), { status: 'made' });
  assert.equal(s.eventsOf().at(-1).text, boardText('write-refused', { n: 1, since: T0 + 6 * MIN, reasons: { none: 1 } }));
});

test('counted while the switch was on, told once it is off: the count is not lost', async t => {
  const s = await setup(t);
  await writeFile(s.killSwitchPath, '');
  await refused(s);
  await refused(s);
  await unlink(s.killSwitchPath);
  s.clock.t = T0 + MIN;
  await s.events.release();
  assert.deepEqual(s.eventsOf().map(m => m.text), [boardText('write-refused', { n: 2, since: T0, reasons: { none: 2 } })]);
});

// ---- a store that refuses ----

test('a store that refuses: the call fails, the count stays, and the next pass tells it without failing', async t => {
  const s = await setup(t);
  s.failAppend(true);
  await assert.rejects(refused(s), { code: 'EFAKE' });
  await assert.rejects(refused(s, 'wrong'), { code: 'EFAKE' });
  assert.equal(s.eventsOf().length, 0);
  assert.deepEqual(s.events.ledger.made, []);
  // A pass while the store still refuses: logged, and the pass itself goes on.
  assert.equal(await s.events.release(), 0);
  assert.deepEqual(s.logs, ['events: a board event failed (EFAKE)']);
  s.failAppend(false);
  s.clock.t = T0 + MIN;
  const out = await s.events.fromAlerts([cronAlert(1)], { observable: ALL });
  assert.equal(out.made, 1);
  assert.deepEqual(s.eventsOf().map(m => m.meta.event.type).sort(), ['board-write-refused', 'job-failed']);
  assert.equal(s.eventsOf().find(m => m.meta.event.source === 'board').text, boardText('write-refused', { n: 2, since: T0, reasons: { none: 1, wrong: 1 } }));
});

// ---- the names are the server's own ----

test('no socket source may be named board or board-anything', () => {
  const sources = { board: { title: 'A' }, 'board-token-off': { title: 'B' }, 'board-x': { title: 'C' }, boardx: { title: 'D' }, 'nas-board': { title: 'E' } };
  const r = readEventsConfig({ events: { sources } });
  assert.deepEqual([...r.sources.keys()], ['boardx', 'nas-board']);
  assert.deepEqual(r.problems, ['board', 'board-token-off', 'board-x'].map(n =>
    `events.sources: "${n}" is not a source name (a-z, 0-9 and -, not launchd, service, limit, proactive, proactive-anything, board, board-anything, bundle, bundle-anything, card, card-anything, discord, discord-anything, server, server-anything, device, device-anything or presence)`));
  for (const name of Object.values(BOARD_EVENTS)) assert.ok(name.startsWith('board-'), name);
});
