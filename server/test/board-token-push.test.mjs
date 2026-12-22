// The board write token's removal, pushed to the owner's phone (lib/board-token-push.mjs;
// board a56680f6, Ultron's 12-17 M1): one push a spell, three halves each sent once, fixed
// words, retries, the day's cap, and the wiring in server.mjs. Every sender here is a fake:
// nothing reaches ntfy, Discord, a device or the live dashboard.
import './helpers/no-live-port.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { guardLivePort } from './helpers/no-live-port.mjs';
import {
  createBoardOffPush, boardOffCappedLine, boardPushCappedLine, carriedHalves, BOARD_OFF_WHATS, BOARD_OFF_WORDS, BOARD_OFF_NTFY_TITLE, BOARD_OFF_PRIORITY,
  BOARD_OFF_DAILY, BOARD_OFF_RETRY_MS, BOARD_OFF_TRIES, BOARD_CHANGED_WHATS, BOARD_CHANGED_WORDS, BOARD_CHANGED_NTFY_TITLE, BOARD_PUSH,
  BOARD_OFF_RESUMED_LINE, boardOffSpentLine, BOARD_PUSH_ENDS, BOARD_PUSH_HALF_ENDS
} from '../lib/board-token-push.mjs';
import { BOARD_TOKEN_CHANGES, MARKER_VERSION, createBoardAuth, defaultBoardMarkerPath, readBoardMarker, readBoardToken, writeBoardMarker } from '../lib/board-token.mjs';
import { NTFY, isNtfyTitle, ntfyNote } from '../lib/ntfy-note.mjs';
import { publish, lookupTopic, getTopic, readTopic, NTFY_TIMEOUT_MS, TOPIC_NOT_FOUND_EXIT, TOPIC_ARGS, TOPIC_TIMEOUT_MS } from '../notify.mjs';

const MIN = 60e3;
const HOUR = 60 * MIN;

// A push with fake halves: each records its calls (and how many arguments it was given)
// and answers what the test set. `devicesFn` is handed over with ready() by the test.
// Each call's arguments are kept: a half is given its spell's kind and nothing else.
function harness({ ntfy = () => ({ sent: true, reason: null }), feed = () => ({ sent: true }), devices = () => ({ tried: 2, reached: 2 }), ...opts } = {}) {
  const clock = { t: 1_000_000 };
  const calls = { ntfy: [], feed: [], devices: [] };
  const logs = [];
  const p = createBoardOffPush({
    ntfy: (...args) => { calls.ntfy.push(args); return ntfy(calls.ntfy.length, ...args); },
    feed: (...args) => { calls.feed.push(args); return feed(calls.feed.length, ...args); },
    clock: () => clock.t,
    log: l => logs.push(l),
    ...opts
  });
  const devicesFn = (...args) => { calls.devices.push(args); return devices(calls.devices.length, ...args); };
  const counts = () => [calls.ntfy.length, calls.devices.length, calls.feed.length];
  return { p, clock, calls, logs, devicesFn, counts };
}

test('the words: fixed, ntfy\'s a known title, nothing an instruction to run or a link', () => {
  assert.deepEqual(BOARD_OFF_WHATS, ['token-off', 'token-off-down']);
  for (const what of BOARD_OFF_WHATS) assert.ok(BOARD_TOKEN_CHANGES.includes(what), what);
  assert.equal(BOARD_OFF_WORDS, 'Board write token removed: board writes are open to any program on this machine until a token file is put back. Details are in JarvisOS.');
  assert.equal(BOARD_OFF_NTFY_TITLE, NTFY.boardTokenOff);
  assert.equal(NTFY.boardTokenOff, 'Board write token removed');
  assert.equal(isNtfyTitle(BOARD_OFF_NTFY_TITLE), true);
  assert.equal(ntfyNote(BOARD_OFF_NTFY_TITLE), 'Board write token removed: details are in JarvisOS.');
  assert.equal(BOARD_OFF_PRIORITY, 'high');
  assert.ok(!/[/~`$]|https?:|\brun\b/i.test(BOARD_OFF_WORDS), 'no path, link or command');
  assert.equal(BOARD_OFF_DAILY, 6);
  assert.equal(BOARD_OFF_RETRY_MS, 15 * MIN);
  assert.equal(BOARD_OFF_TRIES, 5);
  assert.equal(boardOffCappedLine(6), 'board: a removal of the write token was not pushed to the phone: 6 went in the last 24 hours');
});

test('ntfy carries the fixed title\'s words alone, at high priority (notify.mjs, publish)', async () => {
  const sent = [];
  const r = await publish({ topic: 'a-test-topic', ntfyTitle: BOARD_OFF_NTFY_TITLE, priority: BOARD_OFF_PRIORITY, fetchImpl: async (url, init) => { sent.push({ url, init }); return { ok: true, status: 200 }; } });
  assert.deepEqual(r, { sent: true, reason: null });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].init.body, 'Board write token removed: details are in JarvisOS.');
  assert.deepEqual(sent[0].init.headers, { Title: 'JarvisOS', Priority: 'high' });
});

test('a removal: each half once, with no argument of the caller\'s, then one log line; the next spell pushes again', async () => {
  const h = harness();
  await h.p.ready(h.devicesFn);
  assert.deepEqual(await h.p.note('token-off'), { status: 'owed' });
  // The note starts its own pass: no timer or caller needed for the first try.
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.deepEqual(h.counts(), [1, 1, 1]);
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1]);
  assert.deepEqual([...h.calls.ntfy, ...h.calls.devices, ...h.calls.feed], [['off'], ['off'], ['off']], 'nothing of the caller\'s reaches a half: the kind alone');
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
  assert.equal(h.p.owed(), false);
  // Later passes send nothing more.
  h.clock.t += HOUR;
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1]);
  // board-token.mjs tells the next spell only after a token was on again: a push again.
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'owed' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [2, 2, 2]);
  assert.equal(h.logs.length, 2);
});

test('only the two removal words and the two change words push; every other word, and anything not a word, is ignored', async () => {
  const h = harness();
  await h.p.ready(h.devicesFn);
  for (const what of ['token-broken', 'marker-failed', 'write-refused', 'Token-off', 'token-off ', 'off', 'changed', 'constructor', '__proto__', 'toString', ['token-off'], { toString: () => 'token-off' }, { toString: () => 'token-changed' }, undefined, null, 7]) {
    assert.deepEqual(await h.p.note(what), { status: 'ignored' }, String(what));
  }
  await h.p.pass();
  assert.deepEqual(h.counts(), [0, 0, 0]);
  assert.deepEqual(h.logs, []);
});

test('the devices\' half waits for ready(): ntfy and #pepper go at once; with the chat\'s push off there is nothing to try', async () => {
  const h = harness();
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'owed' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 0, 1]);
  assert.equal(h.p.owed(), true);
  assert.deepEqual(h.logs, []);
  // Still owed: another removal word joins it, and nothing is sent twice.
  assert.deepEqual(await h.p.note('token-off'), { status: 'joined' });
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 0, 1]);
  await h.p.ready(h.devicesFn);
  assert.deepEqual(h.counts(), [1, 1, 1]);
  assert.equal(h.p.owed(), false);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
  // The chat off (or its push): ready(null), and the devices' half is done untried.
  const off = harness();
  await off.p.note('token-off');
  await off.p.ready(null);
  assert.deepEqual(off.counts(), [1, 0, 1]);
  assert.deepEqual(off.logs, ["board: the write token's removal was pushed: ntfy sent, push off, #pepper sent"]);
  // Anything but a function is the same as null.
  const odd = harness();
  await odd.p.ready('yes');
  await odd.p.note('token-off');
  await odd.p.pass();
  assert.equal(odd.logs[0], "board: the write token's removal was pushed: ntfy sent, push off, #pepper sent");
});

test('a half that failed is tried again 15 minutes on, alone; one that went is never sent again', async () => {
  const h = harness({ ntfy: n => (n < 3 ? { sent: false, reason: 'HTTP 500' } : { sent: true, reason: null }) });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1]);
  assert.equal(h.p.owed(), true);
  h.clock.t += BOARD_OFF_RETRY_MS - 1;
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1], 'not before its time');
  h.clock.t += 1;
  await h.p.pass();
  assert.deepEqual(h.counts(), [2, 1, 1]);
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.deepEqual(h.counts(), [3, 1, 1]);
  assert.equal(h.p.owed(), false);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
});

test('each half has its tries: after the last, given up, and the line says which half went nowhere', async () => {
  const h = harness({ ntfy: () => ({ sent: false, reason: 'request failed' }), feed: () => { throw new Error('poster missing'); }, devices: () => ({ tried: 2, reached: 0 }) });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  for (let i = 0; i < 10; i++) {
    await h.p.pass();
    h.clock.t += BOARD_OFF_RETRY_MS;
  }
  assert.deepEqual(h.counts(), [BOARD_OFF_TRIES, BOARD_OFF_TRIES, BOARD_OFF_TRIES]);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy not sent, 0 of 2 devices, #pepper not sent"]);
  assert.equal(h.p.owed(), false);
  // With its own count of tries: two in all.
  const two = harness({ ntfy: () => ({ sent: false }), tries: 2 });
  await two.p.ready(null);
  await two.p.note('token-off');
  for (let i = 0; i < 5; i++) { await two.p.pass(); two.clock.t += BOARD_OFF_RETRY_MS; }
  assert.equal(two.calls.ntfy.length, 2);
});

test('nothing to try is done at once: no ntfy topic, no paired device; #pepper\'s "may have posted" is done, said as its own (T2)', async () => {
  const h = harness({ ntfy: () => ({ sent: false, reason: 'no topic configured' }), feed: () => ({ sent: false, maybe: true }), devices: () => ({ tried: 0, reached: 0 }) });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  await h.p.pass();
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1], 'not tried again: a retry could post it twice');
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy not set up, 0 of 0 devices, #pepper sent (answer not seen)"]);
  assert.equal(h.p.owed(), false);
});

test('the devices\' half: one device reached is the phone reached; none reached, a throw or a shapeless answer is tried again', async () => {
  for (const [answer, done] of [
    [() => ({ tried: 3, reached: 1 }), true],
    [() => ({ tried: 1, reached: 0 }), false],
    [() => { throw new Error('queue'); }, false],
    [() => Promise.reject(new Error('queue')), false],
    [() => ({ tried: 1 }), false],
    [() => null, true]
  ]) {
    const h = harness({ devices: answer });
    await h.p.ready(h.devicesFn);
    await h.p.note('token-off');
    await h.p.pass();
    assert.equal(h.p.owed(), !done, String(answer));
    h.clock.t += BOARD_OFF_RETRY_MS;
    await h.p.pass();
    assert.equal(h.calls.devices.length, done ? 1 : 2, String(answer));
  }
  const thrown = harness({ devices: () => { throw new Error('queue'); }, tries: 1 });
  await thrown.p.ready(thrown.devicesFn);
  await thrown.p.note('token-off');
  await thrown.p.pass();
  assert.deepEqual(thrown.logs, ["board: the write token's removal was pushed: ntfy sent, devices failed, #pepper sent"]);
});

test('a half that throws, or an answer of no shape, is a failed try, never a sent one', async () => {
  const h = harness({ ntfy: () => { throw new Error('boom'); }, feed: () => undefined });
  await h.p.ready(null);
  await h.p.note('token-off');
  await h.p.pass();
  assert.equal(h.p.owed(), true);
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.deepEqual(h.counts(), [2, 0, 2]);
  // ntfy's answer with no `sent` at all, or one that is not `true`, is not sent either.
  for (const answer of [undefined, {}, { sent: 'yes' }, { sent: 1 }]) {
    const s = harness({ ntfy: () => answer, tries: 1 });
    await s.p.ready(null);
    await s.p.note('token-off');
    await s.p.pass();
    assert.equal(s.logs[0], "board: the write token's removal was pushed: ntfy not sent, push off, #pepper sent", JSON.stringify(answer));
  }
});

test('at most six spells a day: the seventh is logged and not pushed; a day on, pushes again', async () => {
  const h = harness();
  await h.p.ready(h.devicesFn);
  for (let i = 0; i < BOARD_OFF_DAILY; i++) {
    assert.deepEqual(await h.p.note('token-off'), { status: 'owed' }, String(i));
    await h.p.pass();
    h.clock.t += MIN;
  }
  assert.deepEqual(await h.p.note('token-off'), { status: 'capped' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [6, 6, 6]);
  assert.equal(h.logs.at(-1), boardOffCappedLine(BOARD_OFF_DAILY));
  // The first went 24 h ago less the six minutes since: one more minute short of a day.
  h.clock.t = 1_000_000 + 24 * HOUR - 1;
  assert.deepEqual(await h.p.note('token-off'), { status: 'capped' });
  h.clock.t = 1_000_000 + 24 * HOUR;
  assert.deepEqual(await h.p.note('token-off'), { status: 'owed' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [7, 7, 7]);
  // A clock stepped back: the ones ahead of it no longer count.
  const back = harness();
  await back.p.ready(null);
  for (let i = 0; i < BOARD_OFF_DAILY; i++) { await back.p.note('token-off'); await back.p.pass(); back.clock.t += MIN; }
  back.clock.t -= HOUR;
  assert.deepEqual(await back.p.note('token-off'), { status: 'owed' });
  // Its own day's cap: one.
  const one = harness({ daily: 1 });
  await one.p.ready(null);
  assert.deepEqual(await one.p.note('token-off'), { status: 'owed' });
  await one.p.pass();
  assert.deepEqual(await one.p.note('token-off'), { status: 'capped' });
});

test('notes and passes never overlap: a half still in flight is not started twice', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const h = harness({ ntfy: async () => { await gate; return { sent: true }; } });
  await h.p.ready(null);
  const noted = h.p.note('token-off');
  const passes = [h.p.pass(), h.p.pass(), h.p.pass()];
  await new Promise(r => setImmediate(r));
  assert.equal(h.calls.ntfy.length, 1);
  release();
  await noted;
  await Promise.all(passes);
  await h.p.pass();
  assert.equal(h.calls.ntfy.length, 1);
  assert.equal(h.logs.length, 1);
});

// server.mjs starts collectors and `claude -p` and can't run in a test.
const code = src => src.split('\n').filter(line => !line.trim().startsWith('//')).join('\n');

test('server.mjs: a removal goes to the phone from the token\'s own listener, ntfy and #pepper at once, the devices once the chat\'s push is set up', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  assert.match(src, /import \{ createBoardOffPush, BOARD_PUSH, BOARD_OFF_PRIORITY \} from '\.\/lib\/board-token-push\.mjs';/);
  // The topic through lookupTopic, which throws on a failed Keychain read (L5); the words
  // and title by kind; the marker kept through boardAuth (L2, L3).
  assert.match(src, /const boardOffPush = createBoardOffPush\(\{\s*ntfy: async kind => publish\(\{ topic: await lookupTopic\(\), ntfyTitle: BOARD_PUSH\[kind\]\.ntfyTitle, priority: BOARD_OFF_PRIORITY \}\),\s*feed: kind => sendFeedAlertOnce\(\{ title: 'JarvisOS', message: BOARD_PUSH\[kind\]\.words, logKey: `board-token-\$\{kind\}` \}\),\s*save: record => boardAuth\.keepOff\(record\),\s*settled: record => boardAuth\.dropOff\(record\)\s*\}\);/);
  assert.match(src, /import \{ getTopic, lookupTopic, publish,/);
  assert.match(src, /import \{[^}]*\bsendFeedAlertOnce\b[^}]*\} from '\.\/notify\.mjs';/);
  const made = src.indexOf('const boardOffPush = createBoardOffPush(');
  const auth = src.indexOf('const boardAuth = createBoardAuth(');
  assert.ok(made > 0 && made < auth, 'made before the token\'s first read, which can tell a removal at once');
  // Heard on every change, before the events (which may not exist yet), never through them.
  assert.equal(src.match(/boardOffPush\.note\(/g).length, 1);
  assert.ok(src.slice(auth, src.indexOf('await boardAuth.status();')).includes('boardOffPush.note(what).catch(() => {});'));
  // The devices' half: the chat's push service, set inside the chat's block, by kind.
  const setLine = "boardOffDevices = kind => (kind === 'changed' ? push.boardTokenChanged() : push.boardTokenOff());";
  assert.ok(src.includes(`\n  ${setLine}`));
  assert.ok(src.indexOf('let boardOffDevices = null;') < src.indexOf(setLine));
  // Handed over after that block, whether or not the chat is on (top level, not indented),
  // and a pass each minute for the retries.
  const ready = src.indexOf('\nboardOffPush.ready(boardOffDevices).catch(() => {});');
  assert.ok(ready > src.indexOf(setLine));
  assert.ok(ready > src.indexOf('if (chatSettings.on && socketsReady) {'));
  assert.match(src, /\nsetInterval\(\(\) => \{ boardOffPush\.pass\(\)\.catch\(\(\) => \{\}\); \}, 60 \* 1000\)\.unref\(\);/);
  assert.equal(src.match(/boardOffPush\.ready\(/g).length, 1);
});

test('chat-push: the removal\'s and the change\'s pushes take their words from board-token-push.mjs and nothing else', async () => {
  const src = code(await readFile(new URL('../lib/chat-push.mjs', import.meta.url), 'utf8'));
  assert.match(src, /import \{ BOARD_OFF_WORDS, BOARD_CHANGED_WORDS \} from '\.\/board-token-push\.mjs';/);
  assert.match(src, /if \(kind === 'token-off'\) return \{ web_push: 8030, notification: \{ title: 'JarvisOS', body: BOARD_OFF_WORDS, navigate: `\$\{site\}\/#overview` \} \};/);
  assert.match(src, /if \(kind === 'token-changed'\) return \{ web_push: 8030, notification: \{ title: 'JarvisOS', body: BOARD_CHANGED_WORDS, navigate: `\$\{site\}\/#overview` \} \};/);
  assert.match(src, /enqueue\(target, kind\) \?\? \{ outcome: 'dropped' \}/);
  assert.match(src, /const boardTokenOff = \(\) => boardToken\('token-off', 'removal'\);/);
  assert.match(src, /const boardTokenChanged = \(\) => boardToken\('token-changed', 'change'\);/);
});

// ---- the change (board 53607d86, Ultron's 12-17 L6) ----

test('a change: its own fixed words and ntfy title, each half once with the kind "changed", its own line', async () => {
  assert.deepEqual(BOARD_CHANGED_WHATS, ['token-changed', 'token-written-down']);
  for (const what of BOARD_CHANGED_WHATS) assert.ok(BOARD_TOKEN_CHANGES.includes(what), what);
  assert.equal(BOARD_CHANGED_WORDS, 'Board write token changed: its file was replaced or written, and whoever wrote it can write the board. Details are in JarvisOS.');
  assert.ok(!/[/~`$]|https?:|\brun\b/i.test(BOARD_CHANGED_WORDS), 'no path, link or command');
  assert.equal(BOARD_CHANGED_NTFY_TITLE, NTFY.boardTokenChanged);
  assert.equal(NTFY.boardTokenChanged, 'Board write token changed');
  assert.equal(ntfyNote(BOARD_CHANGED_NTFY_TITLE), 'Board write token changed: details are in JarvisOS.');
  assert.deepEqual(BOARD_PUSH, { off: { words: BOARD_OFF_WORDS, ntfyTitle: BOARD_OFF_NTFY_TITLE }, changed: { words: BOARD_CHANGED_WORDS, ntfyTitle: BOARD_CHANGED_NTFY_TITLE } });
  assert.ok(Object.isFrozen(BOARD_PUSH) && Object.isFrozen(BOARD_PUSH.off) && Object.isFrozen(BOARD_PUSH.changed));
  for (const what of BOARD_CHANGED_WHATS) {
    const h = harness();
    await h.p.ready(h.devicesFn);
    assert.deepEqual(await h.p.note(what), { status: 'owed' }, what);
    await h.p.pass();
    assert.deepEqual([...h.calls.ntfy, ...h.calls.devices, ...h.calls.feed], [['changed'], ['changed'], ['changed']], what);
    assert.deepEqual(h.logs, ["board: the write token's change was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
    assert.equal(h.p.owed('changed'), false);
    assert.equal(h.p.owed(), false);
  }
});

test('a change and a removal are spells of their own: neither joins nor caps the other', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const h = harness({ feed: async () => { await gate; return { sent: true }; } });
  await h.p.ready(h.devicesFn);
  assert.deepEqual(await h.p.note('token-changed'), { status: 'owed' });
  assert.deepEqual(await h.p.note('token-off'), { status: 'owed' });
  assert.deepEqual(await h.p.note('token-written-down'), { status: 'joined' });
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'joined' });
  assert.equal(h.p.owed('off'), true);
  assert.equal(h.p.owed('changed'), true);
  release();
  await h.p.pass();
  assert.deepEqual(h.logs.sort(), ["board: the write token's change was pushed: ntfy sent, 2 of 2 devices, #pepper sent", "board: the write token's removal was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
  // Each kind its own day: six changes leave a removal free.
  const c = harness({ daily: 2 });
  await c.p.ready(null);
  for (let i = 0; i < 2; i++) { assert.equal((await c.p.note('token-changed')).status, 'owed'); await c.p.pass(); }
  assert.deepEqual(await c.p.note('token-changed'), { status: 'capped' });
  assert.equal(c.logs.at(-1), 'board: a change of the write token was not pushed to the phone: 2 went in the last 24 hours');
  assert.equal(boardPushCappedLine('changed', 2), 'board: a change of the write token was not pushed to the phone: 2 went in the last 24 hours');
  assert.deepEqual(await c.p.note('token-off'), { status: 'owed' });
});

// ---- the halves at the same time (Ultron's 12-17 L4) ----

test('a pass tries every due half at the same time: a hung ntfy post holds up neither the devices nor #pepper', async () => {
  let release;
  const gate = new Promise(r => { release = r; });
  const h = harness({ ntfy: async () => { await gate; return { sent: true }; } });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  assert.deepEqual(h.counts(), [1, 1, 1], 'all three started while ntfy hangs');
  assert.equal(h.p.owed(), true);
  release();
  await h.p.pass();
  assert.equal(h.p.owed(), false);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy sent, 2 of 2 devices, #pepper sent"]);
});

test('ntfy\'s post gives up after its timeout: a request with no answer is "request failed" (notify.mjs, publish)', async () => {
  assert.equal(NTFY_TIMEOUT_MS, 20e3);
  let signal;
  const started = Date.now();
  const r = await publish({
    topic: 'a-test-topic', ntfyTitle: BOARD_OFF_NTFY_TITLE, timeoutMs: 50,
    fetchImpl: (url, init) => { signal = init.signal; return new Promise((_, reject) => { init.signal.addEventListener('abort', () => reject(init.signal.reason)); }); }
  });
  assert.deepEqual(r, { sent: false, reason: 'request failed' });
  assert.ok(signal instanceof AbortSignal && signal.aborted);
  assert.ok(Date.now() - started < 5e3);
  // The default: every post carries a signal, not yet aborted when it is sent.
  let seen;
  await publish({ topic: 'a-test-topic', fetchImpl: async (url, init) => { seen = init.signal; return { ok: true, status: 200 }; } });
  assert.ok(seen instanceof AbortSignal && !seen.aborted);
});

// ---- a failed Keychain lookup (Ultron's 12-17 L5) ----

test('lookupTopic: none is null, a failed lookup throws with fixed words; getTopic reads both as null', async () => {
  const exitWith = code => async () => { throw Object.assign(new Error('security said something with the topic in it'), { code }); };
  assert.equal(TOPIC_NOT_FOUND_EXIT, 44);
  // (Exit 44 is "none" only with the keychain file there to read: faked here, B2 below.)
  const there = async () => true;
  assert.equal(await lookupTopic({ run: exitWith(44), readable: there }), null);
  assert.equal(await lookupTopic({ run: async () => '  a-topic\n' }), 'a-topic');
  assert.equal(await lookupTopic({ run: async () => '\n' }), null);
  for (const code of [1, 36, 51, 'ENOENT', 'EACCES', undefined]) {
    await assert.rejects(lookupTopic({ run: exitWith(code) }), err => err.code === 'ETOPIC' && err.message === 'the ntfy topic could not be read from the Keychain', String(code));
    assert.equal(await getTopic({ run: exitWith(code) }), null, String(code));
  }
  assert.equal(await getTopic({ run: exitWith(44), readable: there }), null);
  assert.equal(await getTopic({ run: async () => 'a-topic' }), 'a-topic');
  // Both name the login Keychain's file, last.
  const seen = [];
  await lookupTopic({ run: async (file, args) => { seen.push([file, args]); return 'x'; }, keychain: '/k/login.keychain-db' });
  assert.deepEqual(seen, [['/usr/bin/security', [...TOPIC_ARGS, '/k/login.keychain-db']]]);
});

test('B2: exit 44 is "no topic" only when the keychain file is a regular file this process can read; otherwise ETOPIC', async () => {
  const exit44 = async () => { throw Object.assign(new Error('x'), { code: 44 }); };
  const d = mkdtempSync(join(tmpdir(), 'ccr-topic-kc-'));
  const kc = join(d, 'login.keychain-db');
  writeFileSync(kc, '');
  // The real check, over a real file and a missing one.
  assert.equal(await lookupTopic({ run: exit44, keychain: kc }), null);
  const failed = err => err.code === 'ETOPIC' && err.message === 'the ntfy topic could not be read from the Keychain';
  await assert.rejects(lookupTopic({ run: exit44, keychain: join(d, 'gone.keychain-db') }), failed);
  // The check is asked about the file the lookup named, and only after an exit 44.
  const asked = [];
  await assert.rejects(lookupTopic({ run: exit44, keychain: '/k/login.keychain-db', readable: async p => { asked.push(p); return false; } }), failed);
  await assert.rejects(lookupTopic({ run: exit44, readable: async () => { throw new Error('x'); } }), failed);
  assert.equal(await lookupTopic({ run: async () => 'a-topic', readable: async p => { asked.push(p); return false; } }), 'a-topic');
  await assert.rejects(lookupTopic({ run: async () => { throw Object.assign(new Error('x'), { code: 36 }); }, readable: async p => { asked.push(p); return true; } }), failed);
  assert.deepEqual(asked, ['/k/login.keychain-db']);
  // The push's ntfy half: a missing keychain is a failed try, tried again, not "not set up".
  const h = harness({ ntfy: async () => publish({ topic: await lookupTopic({ run: exit44, readable: async () => false }) }) });
  await h.p.ready(null);
  await h.p.note('token-off');
  await h.p.pass();
  assert.equal(h.p.owed(), true);
  assert.deepEqual(h.logs, []);
  // getTopic, for the other alerts, reads it as none, as before.
  assert.equal(await getTopic({ run: exit44, readable: async () => false }), null);
});

test('B3: the lookup runs with a 20 s limit ended by SIGKILL; one past its limit throws ETOPIC', async () => {
  assert.equal(TOPIC_TIMEOUT_MS, 20 * 1000);
  const seen = [];
  assert.equal(await readTopic('/usr/bin/security', ['x'], { exec: async (...args) => { seen.push(args); return { stdout: 'out' }; } }), 'out');
  assert.deepEqual(seen, [['/usr/bin/security', ['x'], { timeout: TOPIC_TIMEOUT_MS, killSignal: 'SIGKILL' }]]);
  // The server's lookup takes readTopic with its own limit, and the default exec is
  // lib/child-process.mjs's.
  const src = code(await readFile(new URL('../notify.mjs', import.meta.url), 'utf8'));
  assert.match(src, /export async function lookupTopic\(\{ run = readTopic, keychain = LOGIN_KEYCHAIN, readable = keychainReadable \} = \{\}\)/);
  assert.match(src, /export const readTopic = async \(file, args, \{ exec: run = exec, timeoutMs = TOPIC_TIMEOUT_MS \} = \{\}\) => \(await run\(file, args, \{ timeout: timeoutMs, killSignal: 'SIGKILL' \}\)\)\.stdout;/);
  assert.match(src, /import \{ execFile \} from '\.\/lib\/child-process\.mjs';/);
  assert.match(src, /const exec = promisify\(execFile\);/);
  // A real program past a short limit: ended, and a failed lookup.
  const started = Date.now();
  await assert.rejects(lookupTopic({ run: () => readTopic('/bin/sleep', ['30'], { timeoutMs: 200 }) }), err => err.code === 'ETOPIC');
  assert.ok(Date.now() - started < 10_000, 'ended at its limit, not when the program finished');
});

test('a failed lookup is a failed try of the ntfy half, tried again; no topic is nothing to try', async () => {
  // As server.mjs wires it: the topic through lookupTopic, then publish.
  let lookups = 0;
  const posts = [];
  const answers = [Object.assign(new Error('x'), { code: 36 }), Object.assign(new Error('x'), { code: 36 }), null];
  const h = harness({
    ntfy: async () => publish({
      topic: await lookupTopic({ run: async () => { const a = answers[lookups++]; if (a instanceof Error) throw a; return 'a-topic'; } }),
      ntfyTitle: BOARD_OFF_NTFY_TITLE, priority: BOARD_OFF_PRIORITY,
      fetchImpl: async url => { posts.push(url); return { ok: true, status: 200 }; }
    })
  });
  await h.p.ready(null);
  await h.p.note('token-off');
  await h.p.pass();
  assert.equal(h.p.owed(), true, 'a failed lookup is not "no topic"');
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.equal(lookups, 3);
  assert.deepEqual(posts, ['https://ntfy.sh/a-topic']);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy sent, push off, #pepper sent"]);
  // No topic (exit 44): done at once, as before.
  const none = harness({ ntfy: async () => publish({ topic: await lookupTopic({ run: async () => { throw Object.assign(new Error('x'), { code: 44 }); }, readable: async () => true }) }) });
  await none.p.ready(null);
  await none.p.note('token-off');
  await none.p.pass();
  assert.equal(none.p.owed(), false);
  assert.deepEqual(none.logs, ["board: the write token's removal was pushed: ntfy not set up, push off, #pepper sent"]);
});

// ---- across a restart (Ultron's 12-17 L2 and L3) ----

test('save: a removal\'s halves are kept before each try is made, counted, and again after; a change\'s never', async () => {
  const saved = [];
  const last = [];
  let ntfyAt = -1;
  const h = harness({
    ntfy: n => { ntfyAt = saved.length; return n < 2 ? { sent: false } : { sent: true }; },
    save: r => { saved.push(JSON.parse(JSON.stringify(r))); },
    settled: r => { last.push(JSON.parse(JSON.stringify(r))); }
  });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  await h.p.pass();
  assert.equal(ntfyAt, 1, 'the first try is on the marker before it is made');
  assert.deepEqual(saved, [
    { ntfy: { done: false, tries: 1 }, devices: { done: false, tries: 1 }, feed: { done: false, tries: 1 } },
    { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } }
  ]);
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.deepEqual(saved.at(-1), { ntfy: { done: false, tries: 2 }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } }, 'before the try that settles it');
  // And after it (low 2): what the tries came to, handed to `settled`, not saved, so the
  // marker keeps it and goes in one step (T1).
  assert.equal(saved.length, 3);
  assert.deepEqual(last, [{ ntfy: { done: true, tries: 2, end: 'sent' }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } }]);
  // A change: never saved. A save that throws or rejects never stops the push.
  for (const save of [() => { throw new Error('disk'); }, () => Promise.reject(new Error('disk'))]) {
    const c = harness({ save });
    await c.p.ready(null);
    await c.p.note('token-off');
    await c.p.pass();
    assert.equal(c.p.owed(), false);
  }
  const ch = harness({ save: r => { saved.push(r); } });
  const before = saved.length;
  await ch.p.ready(null);
  await ch.p.note('token-changed');
  await ch.p.pass();
  assert.equal(saved.length, before);
});

test('settled: told once when a removal\'s spell is over, with its last record, and waited for; never for a change; a throw or a rejection never breaks a pass', async () => {
  let n = 0;
  let got;
  let release;
  const h = harness({ settled: r => { n++; got = r; return new Promise(ok => { release = ok; }); }, ntfy: k => (k === 1 ? { sent: false } : { sent: true }) });
  await h.p.ready(null);
  await h.p.note('token-off');
  await h.p.pass();
  assert.equal(n, 0, 'not while a half is owed');
  h.clock.t += BOARD_OFF_RETRY_MS;
  let passed = false;
  const settling = h.p.pass().then(() => { passed = true; });
  for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r));
  assert.equal(n, 1);
  assert.deepEqual(got, { ntfy: { done: true, tries: 2, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } });
  assert.equal(passed, false, 'the pass waits for the marker\'s step');
  release();
  await settling;
  assert.equal(passed, true);
  await h.p.note('token-changed');
  await h.p.pass();
  assert.equal(n, 1);
  for (const settled of [() => { throw new Error('x'); }, () => Promise.reject(new Error('x'))]) {
    const t = harness({ settled });
    await t.p.ready(null);
    await t.p.note('token-off');
    await t.p.pass();
    assert.equal(t.p.owed(), false);
  }
});

test('note takes the spell before it resolves: owed() is true as soon as note returns', () => {
  const h = harness();
  void h.p.note('token-off');
  assert.equal(h.p.owed(), true);
  assert.equal(h.p.owed('changed'), false);
  void h.p.note('token-written-down');
  assert.equal(h.p.owed('changed'), true);
});

test('carriedHalves: only the three halves, each with a boolean and a whole count of tries within the limit', () => {
  const ok = { ntfy: { done: true, tries: 1 }, devices: { done: false, tries: 0 }, feed: { done: false, tries: 5 } };
  assert.deepEqual(carriedHalves(ok), ok);
  assert.deepEqual(carriedHalves({ ...ok, extra: 1, ntfy: { done: true, tries: 1, said: 'x' } }), ok, 'extra fields are dropped');
  for (const bad of [null, undefined, [], 'x', 3, {}, { ...ok, feed: undefined }, { ...ok, feed: null }, { ...ok, feed: { done: 'no', tries: 0 } },
    { ...ok, feed: { done: false, tries: 6 } }, { ...ok, feed: { done: false, tries: -1 } }, { ...ok, feed: { done: false, tries: 1.5 } }, { ...ok, feed: { done: false, tries: '1' } }, { ...ok, feed: { done: false } }]) {
    assert.equal(carriedHalves(bad), null, JSON.stringify(bad));
  }
  assert.equal(carriedHalves({ ...ok, feed: { done: false, tries: 6 } }, 6) !== null, true, 'its own limit');
});

test('resume: a half done before a restart is not sent again; one owed goes with the tries it had; the spell is not counted against the day', async () => {
  const h = harness({ daily: 1 });
  await h.p.ready(h.devicesFn);
  assert.equal(h.p.resume({ ntfy: { done: true, tries: 1 }, devices: { done: false, tries: 1 }, feed: { done: false, tries: 4 } }), true);
  assert.deepEqual(h.logs, [BOARD_OFF_RESUMED_LINE]);
  assert.equal(h.p.owed(), true);
  assert.deepEqual(await h.p.note('token-off'), { status: 'joined' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [0, 1, 1]);
  assert.deepEqual(h.logs.at(-1), "board: the write token's removal was pushed: ntfy settled before a restart, 2 of 2 devices, #pepper sent");
  // Not counted: the day's one spell is still free.
  assert.deepEqual(await h.p.note('token-off'), { status: 'owed' });
  // The tries carried: a half at its last try gets one more, then is given up.
  const last = harness({ feed: () => ({ sent: false }) });
  await last.p.ready(null);
  last.p.resume({ ntfy: { done: true, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: false, tries: BOARD_OFF_TRIES - 1 } });
  await last.p.pass();
  assert.equal(last.calls.feed.length, 1);
  assert.equal(last.p.owed(), false);
  assert.equal(last.logs.at(-1), "board: the write token's removal was pushed: ntfy settled before a restart, devices settled before a restart, #pepper not sent");
  // One half's tries all used, another still owed: the spent half is given up untried and
  // said as cut off (not "settled", and not "not sent": its last try's answer was never
  // kept; low 2), the other goes.
  const part = harness({ ntfy: () => ({ sent: false }) });
  await part.p.ready(null);
  assert.equal(part.p.resume({ ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: true, tries: 1 }, feed: { done: false, tries: 2 } }), true);
  await part.p.pass();
  assert.deepEqual(part.counts(), [0, 0, 1]);
  assert.equal(part.logs.at(-1), "board: the write token's removal was pushed: ntfy last try cut off by a stop (whether it went is not known), devices settled before a restart, #pepper sent");
  const partDevices = harness({ devices: () => { throw new Error('x'); } });
  await partDevices.p.ready(partDevices.devicesFn);
  partDevices.p.resume({ ntfy: { done: false, tries: 0 }, devices: { done: false, tries: BOARD_OFF_TRIES }, feed: { done: true, tries: 1 } });
  await partDevices.p.pass();
  assert.deepEqual(partDevices.counts(), [1, 0, 0]);
  assert.equal(partDevices.logs.at(-1), "board: the write token's removal was pushed: ntfy sent, devices last try cut off by a stop (whether it went is not known), #pepper settled before a restart");
  // Nothing left to try (B1): not taken, nothing logged and nothing settled; the removal
  // the start then tells is a new spell, below.
  let settled = 0;
  const used = harness({ settled: () => { settled++; } });
  await used.p.ready(null);
  for (const spent of [
    { ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: false, tries: BOARD_OFF_TRIES }, feed: { done: false, tries: BOARD_OFF_TRIES } },
    { ntfy: { done: true, tries: 1 }, devices: { done: true, tries: 2 }, feed: { done: false, tries: BOARD_OFF_TRIES } },
    { ntfy: { done: true, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } }
  ]) {
    assert.equal(used.p.resume(spent), false, JSON.stringify(spent));
    await used.p.pass();
    assert.deepEqual(used.counts(), [0, 0, 0]);
    assert.equal(used.p.owed(), false);
    assert.deepEqual(used.logs, []);
  }
  assert.equal(settled, 0);
  // A record not ours, or a removal already owed: not taken.
  const no = harness();
  assert.equal(no.p.resume({ ntfy: 'sent' }), false);
  assert.equal(no.p.resume(null), false);
  assert.equal(no.p.owed(), false);
  void no.p.note('token-off');
  assert.equal(no.p.resume({ ntfy: { done: false, tries: 0 }, devices: { done: false, tries: 0 }, feed: { done: false, tries: 0 } }), false);
});

test('B1: a removal told anew after a spent record is pushed whole once, marked `again`; told anew after an `again` one, it is not pushed', async () => {
  const SPENT = { ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } };
  const saved = [];
  const h = harness({ ntfy: () => ({ sent: false }), save: async r => { saved.push(r); } });
  await h.p.ready(h.devicesFn);
  assert.equal(h.p.resume(SPENT), false);
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'owed' });
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1], 'pushed whole');
  assert.equal(h.p.owed(), true);
  assert.ok(saved.length > 0 && saved.every(r => r.again === true), 'the marker says it was pushed anew');
  assert.deepEqual(saved.at(-1), { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' }, again: true });
  assert.ok(!h.logs.includes(BOARD_OFF_RESUMED_LINE));
  // Taken back mid-way after a restart, it stays marked.
  const back = [];
  const k = harness({ ntfy: () => ({ sent: false }), save: async r => { back.push(r); } });
  await k.p.ready(null);
  assert.equal(k.p.resume(saved.at(-1)), true);
  await k.p.pass();
  assert.ok(back.length > 0 && back.every(r => r.again === true));
  // An `again` record with nothing left: told, not pushed, said so; the next removal is pushed as usual.
  const s = harness();
  await s.p.ready(s.devicesFn);
  assert.equal(s.p.resume({ ...SPENT, again: true }), false);
  assert.deepEqual(await s.p.note('token-off-down'), { status: 'spent' });
  await s.p.pass();
  assert.deepEqual(s.counts(), [0, 0, 0]);
  assert.equal(s.p.owed(), false);
  // SPENT holds no `end` (as a marker written before it existed): the done halves say so.
  assert.deepEqual(s.logs, ['board: a removal of the write token was not pushed again: its tries were used up before a restart, twice. How its last push ended: ntfy last try cut off by a stop (whether it went is not known); devices settled (whether it was sent is not recorded); #pepper settled (whether it was sent is not recorded)']);
  assert.deepEqual(await s.p.note('token-off'), { status: 'owed' });
  await s.p.pass();
  assert.deepEqual(s.counts(), [1, 1, 1]);
  // A change heard in between does not take the removal's renewal.
  const c = harness();
  await c.p.ready(null);
  c.p.resume({ ...SPENT, again: true });
  assert.deepEqual(await c.p.note('token-written-down'), { status: 'owed' });
  assert.deepEqual(await c.p.note('token-off-down'), { status: 'spent' });
  // The renewal counts against the day like any new spell.
  const d = harness({ daily: 0 });
  await d.p.ready(null);
  d.p.resume(SPENT);
  assert.deepEqual(await d.p.note('token-off-down'), { status: 'capped' });
  assert.equal(d.p.owed(), false);
});

// ---- Ultron's 12-17 lows on B1-B5 (board 419102e4) ----

test('low 1: a later removal that joins a spell marked `again` takes the mark off, saved at once; a join without the mark saves nothing', async () => {
  const SPENT = { ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } };
  const saved = [];
  const h = harness({ ntfy: () => ({ sent: false }), save: async r => { saved.push(JSON.parse(JSON.stringify(r))); } });
  await h.p.ready(h.devicesFn);
  assert.equal(h.p.resume(SPENT), false);
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'owed' });
  await h.p.pass();
  assert.equal(saved.at(-1).again, true);
  const before = saved.length;
  // board-token.mjs tells a removal only after a look saw the token on: this is a later one.
  assert.deepEqual(await h.p.note('token-off'), { status: 'joined' });
  assert.equal(saved.length, before + 1, 'saved at once, not at the next try 15 minutes on');
  assert.deepEqual(saved.at(-1), { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } });
  // A second join: nothing more to save. Later saves stay without the mark.
  assert.deepEqual(await h.p.note('token-off'), { status: 'joined' });
  assert.equal(saved.length, before + 1);
  h.clock.t += BOARD_OFF_RETRY_MS;
  await h.p.pass();
  assert.ok(saved.length > before + 1 && saved.slice(before).every(r => !('again' in r)));
  // A spell taken back from a marker marked `again`, then joined: the same.
  const back = [];
  const k = harness({ ntfy: () => ({ sent: false }), save: async r => { back.push(r); } });
  await k.p.ready(null);
  assert.equal(k.p.resume({ ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' }, again: true }), true);
  await k.p.pass();
  assert.equal(back.at(-1).again, true);
  await k.p.note('token-off');
  assert.ok(!('again' in back.at(-1)));
  // A removal joining a spell never marked, and a change joining a change: no save.
  const plain = [];
  const p = harness({ ntfy: () => ({ sent: false }), save: async r => { plain.push(r); } });
  await p.p.ready(null);
  await p.p.note('token-off');
  await p.p.note('token-changed');
  await p.p.pass();
  const n = plain.length;
  assert.deepEqual(await p.p.note('token-off'), { status: 'joined' });
  assert.deepEqual(await p.p.note('token-written-down'), { status: 'joined' });
  assert.equal(plain.length, n);
});

test('low 2: each done half keeps how it ended on the marker: sent, nothing to try, or given up', async () => {
  assert.deepEqual(BOARD_PUSH_ENDS, ['sent', 'none', 'gave-up', 'cut-off', 'maybe', 'kept']);
  assert.deepEqual(BOARD_PUSH_HALF_ENDS, { ntfy: ['sent', 'none', 'gave-up', 'cut-off'], devices: ['sent', 'none', 'gave-up', 'cut-off'], feed: ['sent', 'maybe', 'kept', 'none', 'gave-up', 'cut-off'] });
  // Each record the marker is handed: saved while owed, and the last one with its removal (T1).
  const rec = async (opts, devices) => {
    const saved = [];
    const keep = async r => { saved.push(JSON.parse(JSON.stringify(r))); };
    const h = harness({ ...opts, save: keep, settled: keep });
    await h.p.ready(devices === undefined ? h.devicesFn : devices);
    await h.p.note('token-off');
    await h.p.pass();
    for (let i = 1; i < BOARD_OFF_TRIES && h.p.owed(); i++) { h.clock.t += BOARD_OFF_RETRY_MS; await h.p.pass(); }
    return saved;
  };
  // Sent: ntfy and #pepper took it, one device did. Kept after the pass that settles it.
  let s = await rec({ devices: () => ({ tried: 2, reached: 1 }) });
  assert.equal(s.length, 2);
  assert.deepEqual(s.at(-1), { ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } });
  // #pepper's poster failed after the request was out: 'maybe', never 'sent' (T2).
  s = await rec({ feed: () => ({ sent: false, maybe: true }) });
  assert.deepEqual(s.at(-1).feed, { done: true, tries: 1, end: 'maybe' });
  // The poster kept it in the feed, Discord being switched off: 'kept', never 'sent' (30c7d80c).
  s = await rec({ feed: () => ({ sent: false, skipped: true, kept: true }) });
  assert.deepEqual(s.at(-1).feed, { done: true, tries: 1, end: 'kept' });
  // Only a plain true: anything else is a failed try.
  for (const kept of ['yes', 1, undefined]) assert.deepEqual((await rec({ feed: () => ({ sent: false, skipped: true, kept }) })).at(-1).feed.end, 'gave-up', String(kept));
  // Both at once: a sure send wins.
  s = await rec({ feed: () => ({ sent: true, maybe: true }) });
  assert.equal(s.at(-1).feed.end, 'sent');
  // Nothing to try: no ntfy topic, no device to push to (none paired, or the push off).
  s = await rec({ ntfy: () => ({ sent: false, reason: 'no topic configured' }), devices: () => ({ tried: 0, reached: 0 }) });
  assert.deepEqual([s.at(-1).ntfy.end, s.at(-1).devices.end], ['none', 'none']);
  s = await rec({}, null);
  assert.equal(s.at(-1).devices.end, 'none');
  // Given up: every try failed (a throw is a failed try too). A half not done has no end.
  s = await rec({ ntfy: () => { throw new Error('x'); }, devices: () => ({ tried: 1, reached: 0 }), feed: () => ({ sent: false }) });
  assert.deepEqual(s[0], { ntfy: { done: false, tries: 1 }, devices: { done: false, tries: 1 }, feed: { done: false, tries: 1 } });
  for (const name of ['ntfy', 'devices', 'feed']) {
    assert.deepEqual(s.at(-2)[name], { done: false, tries: BOARD_OFF_TRIES }, 'before the last try');
    assert.deepEqual(s.at(-1)[name], { done: true, tries: BOARD_OFF_TRIES, end: 'gave-up' }, 'after it');
  }
  // A half given up while another is still owed is saved as given up then.
  const owed = [];
  const o = harness({ ntfy: () => ({ sent: false }), feed: () => ({ sent: false }), save: async r => { owed.push(JSON.parse(JSON.stringify(r))); } });
  await o.p.ready(null);
  assert.equal(o.p.resume({ ntfy: { done: false, tries: 0 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: false, tries: BOARD_OFF_TRIES - 1 } }), true);
  await o.p.pass();
  assert.equal(o.p.owed(), true);
  assert.deepEqual(owed.at(-1), { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: BOARD_OFF_TRIES, end: 'gave-up' } });
});

test('30c7d80c: a #pepper post kept in the feed is one try, one Feed post, and stays done across a restart; the phone\'s halves go on', async () => {
  const saved = [];
  const kept = () => ({ sent: false, skipped: true, kept: true });
  const h = harness({ ntfy: () => ({ sent: false }), feed: kept, devices: () => ({ tried: 1, reached: 0 }), save: async r => { saved.push(JSON.parse(JSON.stringify(r))); } });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  for (let i = 0; i < 2; i++) { await h.p.pass(); h.clock.t += BOARD_OFF_RETRY_MS; }
  assert.deepEqual(h.counts(), [2, 2, 1], 'the feed once, ntfy and the devices again');
  assert.equal(h.p.owed(), true, 'a kept post never ends the push: the phone has not been told');
  // The restart: the marker's record is taken, and the feed is not posted to again.
  const next = harness({ feed: kept });
  assert.equal(next.p.resume(saved.at(-1)), true);
  await next.p.ready(next.devicesFn);
  await next.p.pass();
  assert.deepEqual(next.counts(), [1, 1, 0]);
  assert.equal(next.p.owed(), false);
  assert.ok(next.logs.some(l => l.includes('#pepper kept in the Feed (Discord is switched off) before a restart')), next.logs.join('\n'));
  // Over, with its end kept, and spent: each says it in its own words.
  assert.match(boardOffSpentLine({ ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'kept' } }), /; #pepper kept in the Feed \(Discord is switched off\)$/);
  // #pepper's alone.
  const done = end => ({ done: true, tries: 1, end });
  assert.equal(carriedHalves({ ntfy: done('kept'), devices: done('sent'), feed: done('sent') }), null);
  assert.equal(carriedHalves({ ntfy: done('sent'), devices: done('kept'), feed: done('sent') }), null);
});

test('low 2: carriedHalves takes an `end` only on a done half, and only one of its half\'s own ends (T2: `maybe` is #pepper\'s alone)', () => {
  const ok = { ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 5, end: 'gave-up' }, feed: { done: false, tries: 2 } };
  assert.deepEqual(carriedHalves(ok), ok);
  for (const end of BOARD_PUSH_HALF_ENDS.ntfy) assert.equal(carriedHalves({ ...ok, ntfy: { done: true, tries: 1, end } }).ntfy.end, end);
  for (const end of BOARD_PUSH_HALF_ENDS.devices) assert.equal(carriedHalves({ ...ok, devices: { done: true, tries: 1, end } }).devices.end, end);
  for (const end of BOARD_PUSH_HALF_ENDS.feed) assert.equal(carriedHalves({ ...ok, feed: { done: true, tries: 1, end } }).feed.end, end);
  assert.equal(carriedHalves({ ...ok, ntfy: { done: true, tries: 1, end: 'maybe' } }), null, 'ntfy has no maybe');
  assert.equal(carriedHalves({ ...ok, devices: { done: true, tries: 1, end: 'maybe' } }), null, 'nor the devices');
  assert.equal(carriedHalves({ ...ok, feed: { done: false, tries: 1, end: 'maybe' } }), null, 'only on a done half');
  for (const end of ['Maybe', 'may', 'answer not seen', { toString: () => 'maybe' }, ['maybe']]) {
    assert.equal(carriedHalves({ ...ok, feed: { done: true, tries: 1, end } }), null, JSON.stringify(end));
  }
  assert.deepEqual(carriedHalves({ ...ok, ntfy: { done: true, tries: 1 } }).ntfy, { done: true, tries: 1 }, 'a marker from before `end`: still ours');
  for (const end of ['Sent', 'gave up', '', null, 1, true, ['sent'], { toString: () => 'sent' }, 'constructor']) {
    assert.equal(carriedHalves({ ...ok, ntfy: { done: true, tries: 1, end } }), null, JSON.stringify(end));
  }
  assert.equal(carriedHalves({ ...ok, feed: { done: false, tries: 2, end: 'sent' } }), null, 'a half not done has none');
});

test('low 2: the spent line says how each half of the last push ended', async () => {
  const LEAD = 'board: a removal of the write token was not pushed again: its tries were used up before a restart, twice. How its last push ended: ';
  assert.equal(boardOffSpentLine({ ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 2, end: 'sent' }, feed: { done: true, tries: 1, end: 'sent' } }),
    `${LEAD}ntfy sent; devices reached; #pepper sent`);
  assert.equal(boardOffSpentLine({ ntfy: { done: true, tries: 1, end: 'none' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 5, end: 'gave-up' } }),
    `${LEAD}ntfy not set up; no device to push to; #pepper not sent (tries used up)`);
  // A half not done had its last try cut off before its answer was kept: not known.
  assert.equal(boardOffSpentLine({ ntfy: { done: false, tries: 5 }, devices: { done: true, tries: 5, end: 'cut-off' }, feed: { done: true, tries: 1 } }),
    `${LEAD}ntfy last try cut off by a stop (whether it went is not known); devices last try cut off by a stop (whether it went is not known); #pepper settled (whether it was sent is not recorded)`);
  // As the push logs it, from a marker marked `again` with nothing left.
  const h = harness();
  await h.p.ready(null);
  h.p.resume({ ntfy: { done: true, tries: 3, end: 'sent' }, devices: { done: true, tries: 5, end: 'gave-up' }, feed: { done: false, tries: BOARD_OFF_TRIES }, again: true });
  assert.deepEqual(await h.p.note('token-off-down'), { status: 'spent' });
  assert.deepEqual(h.logs, [`${LEAD}ntfy sent; devices not reached (tries used up); #pepper last try cut off by a stop (whether it went is not known)`]);
  assert.deepEqual(h.counts(), [0, 0, 0]);
});

test('low 2: a spell taken back says how each half done before the restart ended, when the marker kept it', async () => {
  const h = harness();
  await h.p.ready(null);
  assert.equal(h.p.resume({ ntfy: { done: true, tries: 5, end: 'gave-up' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: false, tries: 1 } }), true);
  await h.p.pass();
  assert.equal(h.logs.at(-1), "board: the write token's removal was pushed: ntfy not sent (tries used up) before a restart, no device to push to before a restart, #pepper sent");
  assert.deepEqual(h.counts(), [0, 0, 1]);
});

test('low 2: a record with every half over and each end kept is a push that was over: taken, one line, nothing sent, nothing renewed', async () => {
  const OVER = { ntfy: { done: true, tries: 2, end: 'sent' }, devices: { done: true, tries: 5, end: 'gave-up' }, feed: { done: true, tries: 1, end: 'cut-off' } };
  for (const rec of [OVER, { ...OVER, again: true }]) {
    let settled = 0;
    const h = harness({ settled: () => { settled++; } });
    await h.p.ready(h.devicesFn);
    assert.equal(h.p.resume(rec), true, JSON.stringify(rec));
    assert.deepEqual(h.logs, ["board: a removal's push of the write token was over when the last run stopped, before its marker went (ntfy sent, devices not reached (tries used up), #pepper last try cut off by a stop (whether it went is not known)): nothing is sent again"]);
    assert.equal(h.p.owed(), false);
    await h.p.pass();
    assert.deepEqual(h.counts(), [0, 0, 0]);
    assert.equal(settled, 0, 'the start\'s own look removes the marker: nothing is owed');
    // Nothing renewed: the next removal is a plain new spell, not `again`, not spent.
    const saved = [];
    const k = harness({ ntfy: () => ({ sent: false }), save: async r => { saved.push(r); } });
    await k.p.ready(null);
    k.p.resume(rec);
    assert.deepEqual(await k.p.note('token-off'), { status: 'owed' });
    await k.p.pass();
    assert.ok(saved.length > 0 && saved.every(r => !('again' in r)));
  }
  // One half done with its end not kept (a marker from before `end`): B1 as before.
  const b = harness();
  assert.equal(b.p.resume({ ...OVER, feed: { done: true, tries: 1 } }), false);
  assert.deepEqual(b.logs, []);
  // T2: #pepper's `maybe` is an end kept: over, said in its own words.
  const m = harness();
  assert.equal(m.p.resume({ ...OVER, feed: { done: true, tries: 1, end: 'maybe' } }), true);
  assert.deepEqual(m.logs, ["board: a removal's push of the write token was over when the last run stopped, before its marker went (ntfy sent, devices not reached (tries used up), #pepper sent (answer not seen)): nothing is sent again"]);
  // A marker from before T2, whose #pepper `maybe` was kept as 'sent', reads as it did;
  // one from before `end` with every half done still takes the B1 path, pushed whole anew.
  const old = harness();
  assert.equal(old.p.resume({ ...OVER, feed: { done: true, tries: 1, end: 'sent' } }), true);
  assert.match(old.logs[0], /, #pepper sent\): nothing is sent again$/);
  const pre = harness();
  await pre.p.ready(null);
  assert.equal(pre.p.resume({ ntfy: { done: true, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } }), false);
  assert.deepEqual(await pre.p.note('token-off-down'), { status: 'owed' });
  await pre.p.pass();
  assert.deepEqual(pre.counts(), [1, 0, 1]);
});

test('T2: the resumed and the spent lines say #pepper\'s `maybe` in its own words', async () => {
  const h = harness();
  await h.p.ready(null);
  assert.equal(h.p.resume({ ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'maybe' } }), true);
  await h.p.pass();
  assert.equal(h.logs.at(-1), "board: the write token's removal was pushed: ntfy sent, no device to push to before a restart, #pepper sent (answer not seen) before a restart");
  assert.equal(h.calls.feed.length, 0, 'not posted again');
  assert.match(boardOffSpentLine({ ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'maybe' } }), /; #pepper sent \(answer not seen\)$/);
});

test('T1: the pass that settles a removal ends with its marker gone: a stop after it, before any other look, leaves no marker that says the push was over', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  // The token's reads: from `hang` on, a read never answers, as in a run stopped right
  // after the settling pass (before board d89ab36f the marker went only at a look after it).
  let hang = false;
  const a = serverRun(d, { read: p => (hang ? new Promise(() => {}) : readBoardToken(p)) });
  tokenIn(a.path);
  assert.equal(await a.auth.status(), 'on');
  await a.ready();
  rmSync(a.path);
  assert.equal(await a.auth.status(), 'off');
  hang = true;
  await a.push.pass();
  assert.equal(a.push.owed(), false);
  assert.ok(a.lines.includes("board: the write token's removal was pushed: ntfy sent, push off, #pepper sent"), a.lines.join('\n'));
  assert.equal(existsSync(a.marker), false, 'gone with the settling pass, with no look after it');
  assert.deepEqual(readdirSync(d), [], 'no temp file is left');
  // The next start (the file still gone): no marker, so no "over" line and nothing sent.
  const b = serverRun(d);
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual([b.told, b.calls], [[], { ntfy: 0, feed: 0, devices: 0 }]);
  assert.ok(!b.lines.some(l => l.includes('was over when the last run stopped')), b.lines.join('\n'));
  rmSync(d, { recursive: true });
});

test('T1: a removal heard while the settled push\'s marker step waits keeps the marker for its own push', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  const ticks = async () => { for (let i = 0; i < 20; i++) await new Promise(r => setImmediate(r)); };
  // ntfy: the first try fails, the second (which settles the first removal) waits for the
  // test, the third (the later removal's) fails, so that push stays owed.
  let n = 0;
  let sendSecond;
  let readGate = null;
  const a = serverRun(d, {
    clock: () => clock.t,
    ntfy: () => { n++; return n === 2 ? new Promise(ok => { sendSecond = () => ok({ sent: true }); }) : { sent: false }; },
    read: p => (readGate ? readGate.then(() => readBoardToken(p)) : readBoardToken(p))
  });
  // The same token each time it is put back, so no change is told (and pushed) beside it.
  const tok = randomBytes(32).toString('base64url');
  const putBack = () => { writeFileSync(a.path, tok); chmodSync(a.path, 0o600); };
  putBack();
  await a.auth.status();
  await a.ready();
  rmSync(a.path);
  await a.auth.status();
  await a.quiet();
  assert.equal(a.push.owed(), true);
  // The token is put back and seen; the push's next try is in flight.
  putBack();
  assert.equal(await a.auth.status(), 'on');
  clock.t += BOARD_OFF_RETRY_MS;
  const settling = a.push.pass();
  await ticks();
  assert.equal(n, 2);
  // It is removed again; the look that will see that waits on its read.
  rmSync(a.path);
  let openRead;
  readGate = new Promise(ok => { openRead = ok; });
  const off = a.auth.status();
  // The try lands: the first removal's push is over, and its marker step queues behind that look.
  sendSecond();
  await ticks();
  assert.equal(a.push.owed(), false);
  readGate = null;
  openRead();
  assert.equal(await off, 'off');
  await settling;
  await a.quiet();
  assert.deepEqual(a.told, ['token-off', 'token-off']);
  // The later removal is a spell of its own, owed, and its marker is kept and holds it.
  assert.equal(a.push.owed(), true);
  assert.equal(n, 3);
  assert.equal(existsSync(a.marker), true, 'the settled push\'s step left the marker to the later removal');
  assert.deepEqual((await readBoardMarker(a.marker)).push, { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } });
  rmSync(d, { recursive: true });
});

test('low 2: a start that finds the marker of a push that was over removes it and tells and sends nothing', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const path = join(d, 'board-token');
  const marker = defaultBoardMarkerPath(path);
  // What a run saves after the pass that settles a push sent at once (above), and leaves
  // when it stops before the look that removes the marker.
  writeFileSync(marker, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: { ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } } }));
  chmodSync(marker, 0o600);
  const b = serverRun(d);
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual(b.told, []);
  assert.deepEqual(b.calls, { ntfy: 0, feed: 0, devices: 0 });
  assert.ok(b.lines.includes("board: a removal's push of the write token was over when the last run stopped, before its marker went (ntfy sent, no device to push to, #pepper sent): nothing is sent again"), b.lines.join('\n'));
  assert.equal(existsSync(marker), false);
  rmSync(d, { recursive: true });
});

test('low 2: the largest marker the push can write still fits its limit', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const m = join(d, 'board-token.was-on');
  const push = { ntfy: { done: true, tries: BOARD_OFF_TRIES, end: 'gave-up' }, devices: { done: true, tries: BOARD_OFF_TRIES, end: 'gave-up' }, feed: { done: true, tries: BOARD_OFF_TRIES, end: 'gave-up' }, again: true };
  await writeBoardMarker(m, { ino: -Number.MAX_VALUE, mtimeMs: -Number.MAX_VALUE, ctimeMs: -Number.MAX_VALUE }, push);
  assert.deepEqual((await readBoardMarker(m)).push, push);
  rmSync(d, { recursive: true });
});

// The two modules together, wired as server.mjs wires them, over a real token file and its
// marker in a temp folder: each "run" is a new createBoardAuth and createBoardOffPush.
function serverRun(d, { ntfy = () => ({ sent: true }), feed = () => ({ sent: true }), devices = null, clock, read } = {}) {
  const path = join(d, 'board-token');
  const lines = [];
  const told = [];
  const calls = { ntfy: 0, feed: 0, devices: 0 };
  let auth = null;
  const push = createBoardOffPush({
    ntfy: async kind => { calls.ntfy++; return ntfy(kind); },
    feed: async kind => { calls.feed++; return feed(kind); },
    clock, log: l => lines.push(l),
    save: record => auth.keepOff(record),
    settled: record => auth.dropOff(record)
  });
  auth = createBoardAuth({
    path, marker: defaultBoardMarkerPath(path), home: d, log: l => lines.push(l), ...(read ? { read } : {}),
    onChange: what => { told.push(what); push.note(what).catch(() => {}); },
    holdOff: () => push.owed('off'),
    onOffOwed: record => push.resume(record)
  });
  const ready = () => push.ready(devices === null ? null : async kind => { calls.devices++; return devices(kind); });
  const quiet = async () => { for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); await push.pass(); for (let i = 0; i < 10; i++) await new Promise(r => setImmediate(r)); };
  return { auth, push, lines, told, calls, ready, quiet, path, marker: defaultBoardMarkerPath(path) };
}
const tokenIn = path => { writeFileSync(path, randomBytes(32).toString('base64url')); chmodSync(path, 0o600); };

test('L3: a removal\'s marker stays until its push is over, holding what each half did, then goes at the look that follows', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  const a = serverRun(d, { ntfy: () => ({ sent: false }), clock: () => clock.t });
  tokenIn(a.path);
  assert.equal(await a.auth.status(), 'on');
  await a.ready();
  rmSync(a.path);
  assert.equal(await a.auth.status(), 'off');
  await a.quiet();
  assert.deepEqual(a.told, ['token-off']);
  assert.equal(existsSync(a.marker), true, 'kept while ntfy is owed');
  const held = await readBoardMarker(a.marker);
  assert.deepEqual(held.push, { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } });
  assert.ok(held.file !== null, 'the gone file\'s facts stay too');
  assert.equal(statSync(a.marker).mode & 0o777, 0o600);
  // Its tries used up: given up, the spell over, and the marker gone.
  for (let i = 1; i < BOARD_OFF_TRIES; i++) { clock.t += BOARD_OFF_RETRY_MS; await a.quiet(); }
  assert.equal(a.calls.ntfy, BOARD_OFF_TRIES);
  assert.equal(a.push.owed(), false);
  assert.equal(existsSync(a.marker), false);
  assert.deepEqual(readdirSync(d), [], 'no temp file is left');
  // The next start: nothing to tell, nothing to push.
  const b = serverRun(d, { clock: () => clock.t });
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual([b.told, b.calls], [[], { ntfy: 0, feed: 0, devices: 0 }]);
});

test('L3: a push that settles at once removes its marker in the next look, as before', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const a = serverRun(d);
  tokenIn(a.path);
  await a.auth.status();
  await a.ready();
  rmSync(a.path);
  await a.auth.status();
  await a.quiet();
  assert.equal(a.push.owed(), false);
  assert.equal(existsSync(a.marker), false);
  assert.deepEqual(a.calls, { ntfy: 1, feed: 1, devices: 0 });
});

test('L3: a restart before the push is over goes on with it: the halves that went are not sent again, and nothing is told twice', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  const a = serverRun(d, { ntfy: () => ({ sent: false }), clock: () => clock.t });
  tokenIn(a.path);
  await a.auth.status();
  await a.ready();
  rmSync(a.path);
  await a.auth.status();
  await a.quiet();
  assert.deepEqual(a.calls, { ntfy: 1, feed: 1, devices: 0 });
  // The server stops (nothing of `a` runs again) and starts: ntfy works now.
  const b = serverRun(d, { clock: () => clock.t, devices: () => ({ tried: 1, reached: 1 }) });
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual(b.told, [], 'the last run told the removal; no "token-off-down"');
  assert.ok(b.lines.includes(BOARD_OFF_RESUMED_LINE));
  assert.ok(!b.lines.some(l => l.includes('was removed while this server was down')));
  assert.deepEqual(b.calls, { ntfy: 1, feed: 0, devices: 0 }, 'only ntfy was owed; the devices\' half was done (push off) in the last run');
  assert.ok(b.lines.includes("board: the write token's removal was pushed: ntfy sent, no device to push to before a restart, #pepper sent before a restart"));
  assert.equal(existsSync(b.marker), false);
});

test('L2: a server that restarts over and over sends each owed half at most BOARD_OFF_TRIES times in all, then lets the marker go', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  const first = serverRun(d, { feed: () => ({ sent: false }), clock: () => clock.t });
  tokenIn(first.path);
  await first.auth.status();
  await first.ready();
  rmSync(first.path);
  await first.auth.status();
  await first.quiet();
  let feeds = first.calls.feed;
  let starts = 0;
  while (existsSync(first.marker) && starts < 20) {
    starts++;
    const again = serverRun(d, { feed: () => ({ sent: false }), clock: () => clock.t });
    await again.auth.status();
    await again.ready();
    await again.quiet();
    feeds += again.calls.feed;
    assert.equal(again.calls.ntfy, 0, `start ${starts}: ntfy went in the first run`);
    assert.deepEqual(again.told, [], `start ${starts}`);
  }
  assert.equal(feeds, BOARD_OFF_TRIES);
  assert.equal(starts, BOARD_OFF_TRIES - 1);
  assert.equal(existsSync(first.marker), false);
});

test('a token put back before the push is over: the marker is the new file\'s, with no push in it, and is never removed for the old spell', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  let ntfyOk = false;
  const a = serverRun(d, { ntfy: () => ({ sent: ntfyOk }), clock: () => clock.t });
  tokenIn(a.path);
  await a.auth.status();
  await a.ready();
  rmSync(a.path);
  await a.auth.status();
  await a.quiet();
  assert.ok((await readBoardMarker(a.marker)).push !== null);
  tokenIn(a.path);
  assert.equal(await a.auth.status(), 'on');
  const m = await readBoardMarker(a.marker);
  assert.equal(m.push, null);
  assert.equal(m.file.ino, statSync(a.path).ino);
  // The old spell ends: keepOff writes nothing with the token on, and neither does its
  // last step (dropOff), so the marker stays the new file's.
  assert.equal(await a.auth.keepOff({ ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 1 } }), false);
  ntfyOk = true;
  clock.t += BOARD_OFF_RETRY_MS;
  await a.quiet();
  assert.equal(a.push.owed(), false);
  assert.equal(existsSync(a.marker), true);
  assert.equal((await readBoardMarker(a.marker)).push, null);
  // A start then: the token is on and is the marked file, so nothing is told.
  const b = serverRun(d, { clock: () => clock.t });
  assert.equal(await b.auth.status(), 'on');
  await b.ready();
  await b.quiet();
  assert.deepEqual(b.told, []);
});

test('L1: an unusable file put back while down ends the past removal\'s push: removed again while down, that removal is told and pushed whole', async () => {
  // Owed (ntfy failing) when the run stops, or over with each end kept (a stop between
  // dropOff's two file calls): either way, without L1 the start after the second removal
  // took the old record back, sending only what was left of it, or nothing.
  const over = { ntfy: { done: true, tries: 1, end: 'sent' }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } };
  for (const how of ['owed', 'over']) {
    const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
    const clock = { t: 1_000_000 };
    const a = serverRun(d, { ntfy: () => ({ sent: false }), clock: () => clock.t });
    tokenIn(a.path);
    await a.auth.status();
    await a.ready();
    rmSync(a.path);
    await a.auth.status();
    await a.quiet();
    if (how === 'over') {
      const held = await readBoardMarker(a.marker);
      writeFileSync(a.marker, JSON.stringify({ v: MARKER_VERSION, ...held.file, push: over }));
      chmodSync(a.marker, 0o600);
    }
    assert.ok((await readBoardMarker(a.marker)).push !== null, how);
    // Down: a file put back that can't be used (readable by others).
    tokenIn(a.path);
    chmodSync(a.path, 0o644);
    const b = serverRun(d, { clock: () => clock.t });
    assert.equal(await b.auth.status(), 'broken');
    await b.ready();
    await b.quiet();
    assert.deepEqual([b.told, b.calls], [['token-broken'], { ntfy: 0, feed: 0, devices: 0 }], how);
    assert.equal((await readBoardMarker(b.marker)).push, null, how);
    // Down again: the file removed.
    rmSync(a.path);
    const c = serverRun(d, { clock: () => clock.t });
    assert.equal(await c.auth.status(), 'off');
    await c.ready();
    await c.quiet();
    assert.deepEqual(c.told, ['token-off-down'], how);
    assert.deepEqual(c.calls, { ntfy: 1, feed: 1, devices: 0 }, `${how}: pushed whole`);
    assert.ok(!c.lines.includes(BOARD_OFF_RESUMED_LINE), how);
    assert.ok(!c.lines.some(l => l.includes('was over when the last run stopped')), how);
    assert.equal(existsSync(c.marker), false, how);
  }
});

test('L1-a: an unusable file put back while the push is owed, in the same run, ends it on the marker: removed while down, that removal is pushed whole', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const clock = { t: 1_000_000 };
  const a = serverRun(d, { ntfy: () => ({ sent: false }), clock: () => clock.t });
  tokenIn(a.path);
  await a.auth.status();
  await a.ready();
  rmSync(a.path);
  await a.auth.status();
  await a.quiet();
  assert.equal(a.push.owed(), true);
  assert.ok((await readBoardMarker(a.marker)).push !== null);
  tokenIn(a.path);
  chmodSync(a.path, 0o644);
  assert.equal(await a.auth.status(), 'broken');
  assert.equal((await readBoardMarker(a.marker)).push, null);
  // The owed push's next try saves nothing while the file is there.
  clock.t += BOARD_OFF_RETRY_MS;
  await a.quiet();
  assert.equal((await readBoardMarker(a.marker)).push, null);
  // A stop, and the file removed while down.
  rmSync(a.path);
  const c = serverRun(d, { clock: () => clock.t });
  assert.equal(await c.auth.status(), 'off');
  await c.ready();
  await c.quiet();
  assert.deepEqual(c.told, ['token-off-down']);
  assert.deepEqual(c.calls, { ntfy: 1, feed: 1, devices: 0 }, 'pushed whole');
  assert.ok(!c.lines.includes(BOARD_OFF_RESUMED_LINE));
  assert.equal(existsSync(c.marker), false);
});

test('a marker holding a push the reader won\'t take: the start tells "token-off-down" as for any removal, and pushes it whole', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const path = join(d, 'board-token');
  writeFileSync(defaultBoardMarkerPath(path), JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: { ntfy: 'sent' } }));
  chmodSync(defaultBoardMarkerPath(path), 0o600);
  const b = serverRun(d);
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual(b.told, ['token-off-down']);
  assert.deepEqual(b.calls, { ntfy: 1, feed: 1, devices: 0 });
  assert.equal(existsSync(b.marker), false);
});

test('B1: a start that finds a marker with nothing left to try tells the removal anew and pushes it whole; a second such start tells it without a push', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const path = join(d, 'board-token');
  const marker = defaultBoardMarkerPath(path);
  const SPENT = { ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: true, tries: 1 }, feed: { done: true, tries: 2 } };
  // As a run leaves it when it stops between its last tries and the look that removes the marker.
  writeFileSync(marker, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: SPENT }));
  chmodSync(marker, 0o600);
  const clock = { t: 1_000_000 };
  const b = serverRun(d, { ntfy: () => ({ sent: false }), clock: () => clock.t });
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.deepEqual(b.told, ['token-off-down'], 'told anew: the lead hears it');
  assert.ok(b.lines.some(l => l.includes('was removed while this server was down')));
  assert.ok(!b.lines.includes(BOARD_OFF_RESUMED_LINE));
  assert.ok(!b.lines.some(l => l.includes('was pushed')), 'no line says a push went that may not have');
  assert.deepEqual(b.calls, { ntfy: 1, feed: 1, devices: 0 }, 'pushed whole');
  const held = await readBoardMarker(marker);
  assert.deepEqual(held.push, { ntfy: { done: false, tries: 1 }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' }, again: true });
  // That run stops the same way, its ntfy tries used: the next start tells it, pushes nothing, and lets the marker go.
  writeFileSync(marker, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: { ...held.push, ntfy: { done: false, tries: BOARD_OFF_TRIES } } }));
  const c = serverRun(d, { clock: () => clock.t });
  assert.equal(await c.auth.status(), 'off');
  await c.ready();
  await c.quiet();
  assert.deepEqual(c.told, ['token-off-down']);
  assert.ok(c.lines.includes('board: a removal of the write token was not pushed again: its tries were used up before a restart, twice. How its last push ended: ntfy last try cut off by a stop (whether it went is not known); no device to push to; #pepper sent'), c.lines.join('\n'));
  assert.deepEqual(c.calls, { ntfy: 0, feed: 0, devices: 0 });
  assert.equal(existsSync(marker), false);
  // And the start after: nothing.
  const e = serverRun(d, { clock: () => clock.t });
  assert.equal(await e.auth.status(), 'off');
  await e.quiet();
  assert.deepEqual([e.told, e.calls], [[], { ntfy: 0, feed: 0, devices: 0 }]);
});

test('low 1: a removal pushed anew, then the token put back and removed again: the marker loses `again`, so a start that finds that push spent pushes the later removal anew', async () => {
  const d = mkdtempSync(join(tmpdir(), 'ccr-offpush-'));
  const path = join(d, 'board-token');
  const marker = defaultBoardMarkerPath(path);
  writeFileSync(marker, JSON.stringify({ v: MARKER_VERSION, ino: 1, mtimeMs: 2, ctimeMs: 3, push: { ntfy: { done: false, tries: BOARD_OFF_TRIES }, devices: { done: true, tries: 1, end: 'none' }, feed: { done: true, tries: 1, end: 'sent' } } }));
  chmodSync(marker, 0o600);
  const clock = { t: 1_000_000 };
  // Each ntfy try sees the marker as saved just before it: the last one is what a run that
  // stops right after its last try leaves.
  let lastSeen = null;
  const b = serverRun(d, { ntfy: () => { lastSeen = readFileSync(marker, 'utf8'); return { sent: false }; }, clock: () => clock.t });
  assert.equal(await b.auth.status(), 'off');
  await b.ready();
  await b.quiet();
  assert.equal((await readBoardMarker(marker)).push.again, true, 'pushed anew');
  // The owner puts a token back, and removes it again while ntfy is still owed.
  tokenIn(path);
  assert.equal(await b.auth.status(), 'on');
  rmSync(path);
  assert.equal(await b.auth.status(), 'off');
  await b.quiet();
  assert.deepEqual(b.told, ['token-off-down', 'token-off']);
  assert.equal(b.push.owed(), true, 'joined');
  // The join's save is not waited for by anyone: a look, queued behind it, is.
  assert.equal(await b.auth.status(), 'off');
  const held = await readBoardMarker(marker);
  assert.ok(held.push !== null && !('again' in held.push), JSON.stringify(held.push));
  for (let i = 1; i < BOARD_OFF_TRIES; i++) { clock.t += BOARD_OFF_RETRY_MS; await b.quiet(); }
  assert.equal(b.calls.ntfy, BOARD_OFF_TRIES);
  assert.ok(!JSON.parse(lastSeen).push.again);
  // The run stopped right after its last try started.
  writeFileSync(marker, lastSeen);
  chmodSync(marker, 0o600);
  const c = serverRun(d, { clock: () => clock.t });
  assert.equal(await c.auth.status(), 'off');
  await c.ready();
  await c.quiet();
  assert.deepEqual(c.told, ['token-off-down']);
  assert.ok(!c.lines.some(l => l.includes('was not pushed again')), c.lines.join('\n'));
  assert.deepEqual(c.calls, { ntfy: 1, feed: 1, devices: 0 }, 'the later removal pushed anew, whole');
  rmSync(d, { recursive: true });
});

test('low 4: server.mjs hands each word to the phone\'s push first, and to each listener on its own', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  const push = src.indexOf('try { boardOffPush.note(what).catch(() => {}); } catch {');
  const bundles = src.indexOf('try { bundles?.noteToken(what).catch(() => {}); } catch {');
  assert.ok(push > 0 && bundles > push, 'the push first, each in its own try');
  assert.equal(src.match(/bundles\?\.noteToken\(/g).length, 1);
});

test('server.mjs: the token\'s auth holds the marker for the push and hands an owed one back', async () => {
  const src = code(await readFile(new URL('../server.mjs', import.meta.url), 'utf8'));
  assert.match(src, /holdOff: \(\) => boardOffPush\.owed\('off'\),\s*onOffOwed: record => boardOffPush\.resume\(record\)/);
  assert.equal(src.match(/boardOffPush\.resume\(/g).length, 1);
  assert.equal(src.match(/boardAuth\.keepOff\(/g).length, 1);
});

guardLivePort(test, assert);
