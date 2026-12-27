// The second ping about one thing (board 30c7d80c): with Discord switched off, an alert's
// device copy is left out when the devices already have it from a push of its own, and never
// on a doubt. lib/alert-covered.mjs, lib/approvals-mode-note.mjs, notify.mjs's `covered`,
// the notifier's limit warnings, the approvals notice, and server.mjs's wiring. Every
// session, card and figure is invented, and every push is a fake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitsCovered, HINT_BEFORE_MS, HINT_AFTER_MS } from '../lib/alert-covered.mjs';
import { modeNow, readModeNote, modeUnchanged, listsHash, tellApprovalsMode } from '../lib/approvals-mode-note.mjs';
import { sendAlert, sendAlertOrThrow, entryAlert } from '../notify.mjs';
import { runNotifier, entrySender } from '../collectors/notifier.mjs';
import { createChatEventHandler, chatEventLine } from '../lib/chat-events.mjs';
import { NTFY } from '../lib/ntfy-note.mjs';
import { realPanel } from './helpers/real-panel.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createNeedsYouStore, needsYouAlerts } from '../lib/needs-you.mjs';
import { pushableFrom } from '../lib/push-alerts.mjs';

const T0 = 1_800_000_000_000;
const POSTED = { sent: true, reason: null };
const KEPT = { sent: false, skipped: true, kept: true, reason: null };
const FAILED = { sent: false, reason: 'discord-post exited 3' };
const DELIVERED = { delivered: true, push: 'on', tried: 2, reached: 2 };

// ---- which waits are covered ----

// A world of one session waiting on one Bash card that the devices have, each part of it
// open to change. `at` names the session's thread; null is its own.
const card = (requestId, extra = {}) => ({ requestId, tool: 'Bash', relayedAt: T0, allow: true, threads: [{ sessionId: 's1', agent: null }], ...extra });
const wait = (extra = {}) => ({ sessionId: 's1', asks: [{ agent: null, tool: 'Bash' }], hint: null, since: T0 + 6e3, ...extra });
const world = ({ waits = { 'needs-you:one': wait() }, cards = [card('aaaaa')], reachedSince = () => true, ...parts } = {}) => waitsCovered({
  waitThread: key => waits[key] ?? null,
  openCards: () => cards,
  canAllow: p => p.allow,
  threadsOf: id => cards.find(c => c.requestId === id)?.threads ?? null,
  reachedSince, ...parts
});
const ONE = { keys: ['needs-you:one'] };
const TWO = { keys: ['needs-you:one', 'needs-you:two'] };

test('a card with the night\'s shorter limit needs no push to cover its wait: it ends by itself', () => {
  assert.equal(world({ short: p => p.requestId === 'aaaaa', reachedSince: () => false })(ONE), true);
  assert.equal(world({ short: () => false, reachedSince: () => false })(ONE), false);
});

test('a wait is covered by its own open card once the push for it reached the devices', () => {
  assert.equal(world()(ONE), true);
  const since = [];
  world({ reachedSince: at => { since.push(at); return true; } })(ONE);
  assert.deepEqual(since, [T0], 'asked from the time the card was relayed');
});

test('any doubt about a wait is not covered', () => {
  const no = {
    'the push never reached every device': { reachedSince: () => false },
    'only a plain true': { reachedSince: () => 'yes' },
    'no card open': { cards: [] },
    'the card is Deny only': { cards: [card('aaaaa', { allow: false })] },
    'the card is for another tool': { cards: [card('aaaaa', { tool: 'Write' })] },
    "the card is another session's": { cards: [card('aaaaa', { threads: [{ sessionId: 's2', agent: null }] })] },
    "the card is a subagent's, the ask the session's own": { cards: [card('aaaaa', { threads: [{ sessionId: 's1', agent: 'x' }] })] },
    'no pass has judged the card yet': { cards: [card('aaaaa', { threads: null })] },
    'the card has no time': { cards: [card('aaaaa', { relayedAt: undefined })] },
    'a question, an idle session or a wait that ended': { waits: {} },
    'asks that are not a list': { waits: { 'needs-you:one': wait({ asks: null }) } },
    'an ask that is nothing': { waits: { 'needs-you:one': wait({ asks: [null] }) } },
    'two asks and one card': { waits: { 'needs-you:one': wait({ asks: [{ agent: null, tool: 'Bash' }, { agent: null, tool: 'Bash' }] }) } },
    'a second ask with no card': { waits: { 'needs-you:one': wait({ asks: [{ agent: null, tool: 'Bash' }, { agent: 'x', tool: 'Write' }] }) } }
  };
  for (const [why, w] of Object.entries(no)) assert.equal(world(w)(ONE), false, why);
  for (const part of ['waitThread', 'openCards', 'canAllow', 'threadsOf', 'reachedSince']) assert.equal(world({ [part]: () => { throw new Error('x'); } })(ONE), false, `${part} throws`);
  assert.equal(world({ openCards: () => null })(ONE), false);
});

test('every session and every ask needs a card of its own', () => {
  const waits = { 'needs-you:one': wait(), 'needs-you:two': wait({ sessionId: 's2' }) };
  assert.equal(world({ waits })(TWO), false, 'the second session has none');
  const mine = card('bbbbb', { threads: [{ sessionId: 's2', agent: null }] });
  assert.equal(world({ waits, cards: [card('aaaaa'), mine] })(TWO), true);
  // One card whose threads name both sessions stands for one of them.
  assert.equal(world({ waits, cards: [card('aaaaa', { threads: [{ sessionId: 's1', agent: null }, { sessionId: 's2', agent: null }] })] })(TWO), false);
  const two = { 'needs-you:one': wait({ asks: [{ agent: null, tool: 'Bash' }, { agent: 'x', tool: 'Write' }] }) };
  assert.equal(world({ waits: two, cards: [card('aaaaa'), card('bbbbb', { tool: 'Write', threads: [{ sessionId: 's1', agent: 'x' }] })] })(ONE), true);
});

test('only an alert of waits alone: no keys, another kind of alert or a mix is not', () => {
  for (const entry of [null, undefined, {}, { keys: [] }, { keys: 'needs-you:one' }, { keys: ['cron:x'] }, { keys: ['needs-you:one', 'cron:x'] }, { keys: [7] }]) assert.equal(world()(entry), false, JSON.stringify(entry));
  // By the key itself, whatever the waits would answer for it.
  assert.equal(world({ waitThread: () => wait() })({ keys: ['cron:x'] }), false);
});

test('a wait whose hooks named no tool: its label, and a card relayed as it opened', () => {
  const hinted = (extra = {}) => ({ 'needs-you:one': wait({ asks: [], hint: 'Bash', since: T0, ...extra }) });
  const at = relayedAt => ({ waits: hinted(), cards: [card('aaaaa', { relayedAt })] });
  assert.equal(world(at(T0 - 6e3))(ONE), true);
  assert.equal(world(at(T0 - HINT_BEFORE_MS))(ONE), true);
  assert.equal(world(at(T0 - HINT_BEFORE_MS - 1))(ONE), false, 'relayed long before: another prompt');
  assert.equal(world(at(T0 + HINT_AFTER_MS))(ONE), true);
  assert.equal(world(at(T0 + HINT_AFTER_MS + 1))(ONE), false, 'relayed after the wait began: another prompt');
  assert.equal(world({ waits: hinted({ hint: 'Write' }), cards: [card('aaaaa')] })(ONE), false, 'another label');
  assert.equal(world({ waits: hinted({ hint: null }), cards: [card('aaaaa')] })(ONE), false, 'no label');
  assert.equal(world({ waits: hinted({ since: undefined }), cards: [card('aaaaa')] })(ONE), false, 'no start');
});

test('with the real waits store and chat store: the live hooks\' wait, which names no tool, is covered by the card it opened with', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'alert-covered-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  let clock = T0;
  const store = createChatStore({ dir, now: () => clock });
  await store.load();
  const opened = await store.openPermission({ requestId: 'aaaaa', tool: 'Bash', description: 'x', inputPreview: '{}', relayedAt: clock });
  assert.ok(opened);
  clock += 6e3;
  const waits = createNeedsYouStore({ whoFor: () => 'Inventlead', hintFor: () => 'Bash' });
  waits.record({ event: 'Notification', sessionId: 's1', kind: 'permission', at: clock }, clock);
  const rule = (reachedSince = at => at <= T0) => waitsCovered({ waitThread: key => waits.permissionThread(key, clock), openCards: () => store.openPermissions(), canAllow: () => true, threadsOf: () => [{ sessionId: 's1', agent: null }], reachedSince });
  const entry = () => pushableFrom(needsYouAlerts(waits.view(clock), clock)).find(e => e.ntfyTitle === NTFY.waiting);
  clock += 5 * 60e3;
  assert.equal(entry().keys.length, 1);
  assert.equal(rule()(entry()), true);
  assert.equal(rule(() => false)(entry()), false);
  // A question has no card, whatever is open.
  waits.record({ event: 'Notification', sessionId: 's2', kind: 'question', at: clock }, clock);
  clock += 6 * 60e3;
  assert.equal(rule()(entry()), false);
});

// ---- sendAlert ----

async function alertWith({ off = true, discord = KEPT, covered, ntfySent = false, leg = DELIVERED } = {}) {
  const legCalls = [], log = [], ran = [];
  const result = await sendAlert({
    topic: 't', title: 'JarvisOS', message: 'm', ntfyTitle: NTFY.waiting, covered,
    ntfy: async () => { ran.push('ntfy'); return ntfySent ? { sent: true, reason: null } : { sent: false, reason: 'no topic configured' }; },
    discord: async () => { ran.push('discord'); return discord; },
    switchedOff: () => off, devices: async a => { legCalls.push(a); return leg; }, logError: () => {}, log: l => log.push(l), notSent: new Set()
  });
  return { result, legCalls, log, ran };
}

test('covered, with Discord off: no device copy, counted as sent, said in one line; ntfy and the Feed still get it', async () => {
  for (const covered of [true, () => true]) for (const discord of [KEPT, FAILED]) {
    const r = await alertWith({ covered, discord });
    assert.deepEqual(r.legCalls, []);
    assert.equal(r.result.sent, true, 'or the notifier would send it again every five minutes');
    assert.equal(r.result.covered, true);
    assert.equal(r.result.devices, undefined);
    assert.deepEqual(r.ran, ['ntfy', 'discord']);
    assert.equal(r.log.length, 1);
    assert.match(r.log[0], /device copy was left out/);
  }
  const seen = [];
  await alertWith({ covered: via => { seen.push(via); return true; } });
  assert.deepEqual(seen, [{ discord: KEPT }]);
});

test('anything but a plain true sends the device copy', async () => {
  for (const covered of [undefined, null, false, 'yes', 1, {}, () => false, () => 1, () => undefined, async () => true, () => { throw new Error('x'); }]) {
    const r = await alertWith({ covered });
    assert.equal(r.legCalls.length, 1, String(covered));
    assert.equal(r.result.covered, undefined);
    assert.deepEqual(r.log, []);
  }
  assert.equal((await alertWith({ covered: false, leg: { ...DELIVERED, delivered: false, reached: 0 } })).result.sent, false, 'and counts as it did');
});

test('with Discord on, covered changes nothing and is not even asked', async () => {
  for (const discord of [POSTED, FAILED]) {
    const r = await alertWith({ off: false, discord, covered: () => assert.fail('asked') });
    const plain = await alertWith({ off: false, discord });
    assert.deepEqual(r, plain);
    assert.deepEqual(await alertWith({ off: false, discord, covered: true }), plain);
    assert.equal(r.result.sent, discord.sent);
  }
  // An alert that must reach someone is still tried again when it reached nobody.
  await assert.rejects(sendAlertOrThrow({ topic: null, title: 'x', message: 'm', ntfy: async () => ({ sent: false }), discord: async () => FAILED, switchedOff: () => false, covered: true, logError: () => {} }), { code: 'ENOTSENT' });
});

test("entryAlert: covered by the entry's own push, or by the server's rule, which gets the entry", async () => {
  const ask = async (entry, covered) => {
    let got = null;
    await entryAlert({ topic: null, covered, send: async a => { got = a.covered(); return { sent: true }; }, logError: () => {} })({ title: 'JarvisOS', message: 'm', keys: ['k'], ...entry });
    return got;
  };
  assert.equal(await ask({}), false);
  assert.equal(await ask({ covered: true }), true);
  assert.equal(await ask({ covered: 'yes' }), false);
  assert.equal(await ask({}, e => e.keys[0] === 'k'), true);
  assert.equal(await ask({}, () => 'yes'), false);
});

// ---- limit warnings, through the notifier ----

const at = (...parts) => new Date(...parts).getTime();
const RESET = at(2026, 10, 17, 17, 30);
const usage = pct => ({ crons: { status: 'ok', data: [] }, ingestCrons: { status: 'ok', data: [] }, usage: { status: 'ok', data: { limits: realPanel([{ label: 'Current session', pct, resetsAt: new Date(RESET).toISOString() }]) } } });

// Two passes at 80% with the switch as given: how often the limit's own push and the
// alert's device copy went.
async function limitRuns({ off, own, leg = DELIVERED, passes = 2 }) {
  const store = {};
  const pushes = [], copies = [], posts = [];
  const send = entrySender({
    log: () => {},
    devices: async (message, opts) => { pushes.push([message, opts]); const r = own(pushes.length); if (r instanceof Error) throw r; return r; },
    alert: entryAlert({ topic: null, logError: () => {}, send: a => sendAlert({ ...a, log: () => {}, ntfy: async () => ({ sent: false, reason: 'no topic configured' }), discord: async () => { posts.push(a.message); return off ? KEPT : POSTED; }, switchedOff: () => off, devices: async x => { copies.push(x); return leg; } }) })
  });
  for (let i = 0; i < passes; i++) {
    await runNotifier({ snapshot: usage(80), config: { warnThreshold: 85, limitWarnings: { sessionPush: 'all' } }, now: at(2026, 10, 17, 14, 5 * i), send, log: () => {}, readSent: async () => ({ ...store }), writeSent: async next => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, next); } });
  }
  return { pushes: pushes.length, copies: copies.length, posts: posts.length };
}

test('a limit warning that reached every device rings once with Discord off, and is not sent again', async () => {
  assert.deepEqual(await limitRuns({ off: true, own: () => ({ tried: 2, reached: 2, missed: [] }) }), { pushes: 1, copies: 0, posts: 1 });
});

test("a limit warning's own push that failed, missed a device or had none to try: the device copy goes", async () => {
  const cases = {
    'reached none': () => ({ tried: 2, reached: 0, missed: ['a1', 'b2'] }),
    'missed one': () => ({ tried: 2, reached: 1, missed: ['b2'] }),
    'nothing to try': () => ({ tried: 0, reached: 0, missed: [] }),
    'threw': () => new Error('x'),
    'junk': () => null
  };
  for (const [why, own] of Object.entries(cases)) {
    const r = await limitRuns({ off: true, own, passes: 1 });
    assert.deepEqual([r.pushes, r.copies], [1, 1], why);
  }
  // Neither landed: not told, so the next pass tries both again.
  const none = await limitRuns({ off: true, own: () => ({ tried: 1, reached: 0, missed: ['a1'] }), leg: { delivered: false, push: 'on', tried: 1, reached: 0 } });
  assert.deepEqual([none.pushes, none.copies, none.posts], [2, 2, 2]);
});

test('with Discord on, a limit warning goes as before: its push and one post', async () => {
  for (const own of [() => ({ tried: 2, reached: 2, missed: [] }), () => ({ tried: 2, reached: 0, missed: ['a1', 'b2'] })]) {
    assert.deepEqual(await limitRuns({ off: false, own, passes: 1 }), { pushes: 1, copies: 0, posts: 1 });
  }
});

test('waiting sessions, through the notifier: covered rings nobody again and is told once; not covered rings', async () => {
  const run = async (covered, off = true) => {
    const store = {};
    let copies = 0, posts = 0;
    const send = entrySender({ log: () => {}, devices: null, alert: entryAlert({ topic: null, covered: () => covered, logError: () => {}, send: a => sendAlert({ ...a, log: () => {}, ntfy: async () => ({ sent: false }), discord: async () => { posts++; return off ? KEPT : POSTED; }, switchedOff: () => off, devices: async () => { copies++; return DELIVERED; } }) }) });
    for (let i = 0; i < 3; i++) {
      const now = T0 + 6 * 60e3 + i * 5 * 60e3;
      await runNotifier({ snapshot: { crons: { status: 'ok', data: [] }, ingestCrons: { status: 'ok', data: [] }, usage: { status: 'ok', data: { limits: realPanel([]) } }, needsYou: { status: 'ok', data: [{ who: 'Inventlead', kind: 'permission', since: T0, key: 'needs-you:one' }] } }, config: {}, now, send, log: () => {}, readSent: async () => ({ ...store }), writeSent: async next => { for (const k of Object.keys(store)) delete store[k]; Object.assign(store, next); } });
    }
    return [copies, posts];
  };
  assert.deepEqual(await run(true), [0, 1]);
  assert.deepEqual(await run(false), [1, 1]);
  assert.deepEqual(await run(true, false), [0, 1]);
});

// ---- the approvals notice at a start ----

const GATE = { configured: 'on', serverMode: () => 'on', rules: 'parity', hidden: 'allow' };
const LISTS = { bash: 'exact', bashCommands: ['git status'], writeFolders: ['/invented/a', '/invented/b'], writeProtected: [], patterns: ['invented'] };

test('the notice is unchanged only when the last one said exactly the same', () => {
  const now = modeNow(GATE, LISTS);
  assert.deepEqual(now, { mode: 'on', server: 'on', rules: 'parity', hidden: 'allow', lists: 'parity' });
  const note = readModeNote(JSON.stringify({ mode: 'on', told: now }));
  assert.deepEqual(note, { mode: 'on', told: now });
  assert.equal(modeUnchanged(note.told, now), true);
  for (const change of [{ configured: 'deny' }, { serverMode: () => 'off' }, { rules: 'guarded' }, { hidden: 'deny' }]) assert.equal(modeUnchanged(note.told, modeNow({ ...GATE, ...change }, LISTS)), false, JSON.stringify(Object.keys(change)));
  // From before `told`, torn, missing, or short of a field: a change.
  for (const raw of [null, '', '{', 'null', '[]', '7', JSON.stringify({ mode: 'on' }), JSON.stringify({ mode: 'on', told: null }), JSON.stringify({ mode: 'on', told: { mode: 'on', server: 'on', rules: 'parity' } }), JSON.stringify({ mode: 'on', told: { mode: 'on', server: 'on', rules: 'parity', lists: 'parity' } }), JSON.stringify({ mode: 'on', told: 'on' })]) {
    assert.equal(readModeNote(raw).told, null, String(raw));
    assert.equal(modeUnchanged(readModeNote(raw).told, now), false, String(raw));
  }
  assert.equal(readModeNote(JSON.stringify({ mode: 'on' })).mode, 'on', 'the last mode is still read');
  // From before `lists`: the rest of what was told is kept, and it is still a change.
  const { lists, ...old } = now;
  assert.equal(lists, 'parity');
  for (const told of [old, { ...old, lists: null }, { ...old, lists: 7 }]) {
    assert.deepEqual(readModeNote(JSON.stringify({ mode: 'on', told })).told, { ...old, lists: null });
    assert.equal(modeUnchanged(readModeNote(JSON.stringify({ mode: 'on', told })).told, now), false);
  }
});

// One start after another over one file, with the notice's sends answered by the test.
const starts = (file = null) => {
  const told = [];
  const start = async ({ gate = GATE, settings = LISTS, sent = true } = {}) => {
    const n = told.length;
    await tellApprovalsMode({ approvals: { serverMode: () => gate.configured ?? 'on', ...gate }, settings, read: async () => { if (file === null) throw new Error('none'); return file; }, write: async text => { file = text; }, tell: async e => { told.push(e); return { sent }; } });
    return told.slice(n);
  };
  return { start, file: () => JSON.parse(file) };
};

test('L1: approvals switched off with a notice that reached nobody are told again until one is sent, then no more', async () => {
  const s = starts();
  const off = { configured: 'off', serverMode: () => 'off', rules: 'parity', hidden: 'allow' };
  assert.equal((await s.start()).length, 1);
  assert.deepEqual((await s.start({ gate: off, sent: false })).map(e => [e.mode, e.previous, e.unchanged]), [['off', 'on', false]]);
  assert.equal(s.file().mode, 'off');
  assert.equal(s.file().told.mode, 'on', 'what someone was last told');
  const again = await s.start({ gate: off });
  assert.deepEqual(again.map(e => [e.mode, e.previous, e.unchanged]), [['off', 'on', false]]);
  assert.equal(chatEventLine(again[0]), 'chat approvals are off at this start (were on)');
  assert.deepEqual(await s.start({ gate: off }), [], 'told once: off says nothing more');
  assert.deepEqual(await starts().start({ gate: off }), [], 'never on: nothing to say');
});

test('a note from before `lists` still says who was last told what: approvals off that reached nobody are told again, and no change of the lists is claimed', async () => {
  const off = { configured: 'off', serverMode: () => 'off', rules: 'parity', hidden: 'allow' };
  const old = { mode: 'on', server: 'on', rules: 'parity', hidden: 'allow' };
  const s = starts(JSON.stringify({ mode: 'off', told: old }));
  assert.deepEqual((await s.start({ gate: off, sent: false })).map(e => [e.mode, e.previous, e.unchanged]), [['off', 'on', false]]);
  assert.deepEqual((await s.start({ gate: off })).map(e => [e.mode, e.previous, e.unchanged]), [['off', 'on', false]]);
  assert.deepEqual(await s.start({ gate: off }), []);
  const guarded = starts(JSON.stringify({ mode: 'on', told: { ...old, rules: 'guarded', hidden: 'deny' } }));
  const gate = { ...GATE, rules: 'guarded', hidden: 'deny' };
  assert.deepEqual((await guarded.start({ gate })).map(e => [e.unchanged, e.lists]), [[false, false]], 'a change, but nobody knows of the lists');
  assert.deepEqual((await guarded.start({ gate })).map(e => [e.unchanged, e.lists]), [[true, false]]);
});

test('L3: under the guarded rules a changed allowlist is a change, and the line says so; in parity it is not applied and says nothing', async () => {
  const guarded = { ...GATE, rules: 'guarded', hidden: 'deny' };
  const same = { ...LISTS, writeFolders: [...LISTS.writeFolders].reverse() };
  const s = starts();
  assert.deepEqual((await s.start({ gate: guarded })).map(e => [e.unchanged, e.lists]), [[false, false]], 'the first notice: nothing to compare with');
  assert.deepEqual((await s.start({ gate: guarded, settings: same })).map(e => [e.unchanged, e.lists]), [[true, false]], 'the order is no change');
  const wider = [{ bash: 'deny' }, { bashCommands: ['git status', 'git log'] }, { writeFolders: ['/invented/a', '/invented/b', '/invented/c'] }, { writeProtected: ['/invented/a/x'] }, { patterns: [] }];
  for (const change of wider) {
    const t = starts();
    await t.start({ gate: guarded });
    const [e] = await t.start({ gate: guarded, settings: { ...LISTS, ...change }, sent: false });
    assert.deepEqual([e.unchanged, e.lists], [false, true], JSON.stringify(change));
    assert.match(chatEventLine(e), /^chat approvals are on \(Deny and Allow once\) at this start; the page's own allowlist \(.*\) changed since the last notice$/);
    assert.equal((await t.start({ gate: guarded, settings: { ...LISTS, ...change } }))[0].unchanged, false, 'one that reached nobody is told again');
    assert.equal((await t.start({ gate: guarded, settings: { ...LISTS, ...change } }))[0].unchanged, true);
  }
  assert.ok(!JSON.stringify(s.file()).includes('invented'), 'a hash, never the folders');
  const p = starts();
  await p.start();
  assert.deepEqual((await p.start({ settings: { bash: 'deny' } })).map(e => [e.unchanged, e.lists]), [[true, false]]);
  assert.equal(listsHash('guarded', null), listsHash('guarded', {}));
  // The words of two lists never run together into the same hash.
  assert.notEqual(listsHash('guarded', { bashCommands: ['a'], writeFolders: [] }), listsHash('guarded', { bashCommands: [], writeFolders: ['a'] }));
});

test('the notice never rejects, whatever fails', async () => {
  const logs = [];
  const parts = { approvals: GATE, settings: LISTS, read: async () => null, write: async () => {}, tell: async () => ({ sent: true }), log: l => logs.push(l) };
  await tellApprovalsMode({ ...parts, write: async () => { throw Object.assign(new Error('/a/secret/path'), { code: 'EACCES' }); } });
  await tellApprovalsMode({ ...parts, tell: () => { throw new Error('x'); } });
  assert.deepEqual(logs, ['chat: could not note the approvals mode (EACCES)', 'chat: could not note the approvals mode (Error)']);
});

test('an unchanged notice stays in the Feed; a changed one, or one the Feed does not have, goes to the devices', async () => {
  const run = async ({ unchanged, off = true, discord = off ? KEPT : POSTED }) => {
    let copies = 0;
    const log = [];
    const handler = createChatEventHandler({ log: l => log.push(l), logError: () => {}, send: (message, { covered = null } = {}) => sendAlert({ topic: null, title: 'JarvisOS', message, covered, log: () => {}, logError: () => {}, ntfy: async () => ({ sent: false }), discord: async () => discord, switchedOff: () => off, devices: async () => { copies++; return DELIVERED; } }) });
    const r = await handler({ kind: 'approvals-mode', unchanged, mode: 'on', previous: 'on', rules: 'parity', hidden: 'allow' });
    assert.equal(log.length, 1, 'one log line either way');
    return [copies, r.sent];
  };
  assert.deepEqual(await run({ unchanged: true }), [0, true]);
  assert.deepEqual(await run({ unchanged: false }), [1, true]);
  assert.deepEqual(await run({ unchanged: undefined }), [1, true]);
  assert.deepEqual(await run({ unchanged: 'yes' }), [1, true]);
  assert.deepEqual(await run({ unchanged: true, discord: FAILED }), [1, true], 'kept nowhere: the devices get it');
  assert.deepEqual(await run({ unchanged: true, off: false }), [0, true]);
  assert.deepEqual(await run({ unchanged: false, off: false }), [0, true]);
  assert.deepEqual(await run({ unchanged: false, off: false, discord: FAILED }), [0, false], 'reached nobody: the next start tells it as news');
  const errors = [];
  const broken = createChatEventHandler({ log: () => {}, logError: (...a) => errors.push(a.join(' ')), send: async () => { throw new Error('x'); } });
  assert.deepEqual(await broken({ kind: 'approvals-mode', mode: 'on' }), { sent: false });
  assert.equal(errors.length, 1);
});

test('no other chat event carries `covered`: each still reaches the devices', async () => {
  const seen = [];
  const handler = createChatEventHandler({ log: () => {}, logError: () => {}, send: async (...a) => { seen.push(a.length); return { sent: true }; } });
  await handler({ kind: 'approvals-kill', unchanged: true });
  await handler({ kind: 'paired', device: 'A phone', unchanged: true });
  assert.deepEqual(seen, [1, 1]);
});

// ---- server.mjs ----

test('server.mjs: the rule is set once the push service is there, and the notice goes after it, remembered only when sent', async () => {
  const src = (await readFile(new URL('../server.mjs', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.equal(src.match(/\balertCovered = /g).length, 2, 'null until the chat is on, then set once');
  assert.match(src, /\n {2}alertCovered = waitsCovered\(\{ waitThread: key => needsYou\.permissionThread\(key, Date\.now\(\)\), openCards: \(\) => chatStore\.openPermissions\(\), canAllow: p => approvals\.view\(p\)\.canAllow, threadsOf: id => answeredElsewhere\?\.threadsOf\(id\) \?\? null, reachedSince: at => push\.approvalReached\(at\), short: p => push\.isShort\(p\) \}\);\n/);
  assert.match(src, /send: async \(message, \{ covered = null \} = \{\}\) => sendAlert\(\{ [^\n]*ntfyTitle: CHAT_NTFY_TITLE, covered \}\),/);
  // Not awaited (Ultron's 12-21 L2): a poster that hangs must not hold the sockets shut.
  const notice = src.indexOf('\n  void tellApprovalsMode({\n    approvals, settings: approvalSettings, tell: chatEvents,\n');
  assert.ok(notice > src.indexOf('\n  alertCopyPush = (ntfyTitle, opts)'), 'after the devices can be reached');
  assert.equal(src.match(/tellApprovalsMode\(/g).length, 1, 'one notice');
  assert.match(src, /write: text => writeFile\(modePath, text, \{ mode: 0o600 \}\)/);
});
