// The board write token's removal, pushed to the owner's phone (lib/board-token-push.mjs;
// board a56680f6, Ultron's 12-17 M1): one push a spell, three halves each sent once, fixed
// words, retries, the day's cap, and the wiring in server.mjs. Every sender here is a fake:
// nothing reaches ntfy, Discord, a device or the live dashboard.
import './helpers/no-live-port.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { guardLivePort } from './helpers/no-live-port.mjs';
import {
  createBoardOffPush, boardOffCappedLine, BOARD_OFF_WHATS, BOARD_OFF_WORDS, BOARD_OFF_NTFY_TITLE, BOARD_OFF_PRIORITY,
  BOARD_OFF_DAILY, BOARD_OFF_RETRY_MS, BOARD_OFF_TRIES
} from '../lib/board-token-push.mjs';
import { BOARD_TOKEN_CHANGES } from '../lib/board-token.mjs';
import { NTFY, isNtfyTitle, ntfyNote } from '../lib/ntfy-note.mjs';
import { publish } from '../notify.mjs';

const MIN = 60e3;
const HOUR = 60 * MIN;

// A push with fake halves: each records its calls (and how many arguments it was given)
// and answers what the test set. `devicesFn` is handed over with ready() by the test.
function harness({ ntfy = () => ({ sent: true, reason: null }), feed = () => ({ sent: true }), devices = () => ({ tried: 2, reached: 2 }), ...opts } = {}) {
  const clock = { t: 1_000_000 };
  const calls = { ntfy: [], feed: [], devices: [] };
  const logs = [];
  const p = createBoardOffPush({
    ntfy: (...args) => { calls.ntfy.push(args.length); return ntfy(calls.ntfy.length); },
    feed: (...args) => { calls.feed.push(args.length); return feed(calls.feed.length); },
    clock: () => clock.t,
    log: l => logs.push(l),
    ...opts
  });
  const devicesFn = (...args) => { calls.devices.push(args.length); return devices(calls.devices.length); };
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
  assert.deepEqual([...h.calls.ntfy, ...h.calls.devices, ...h.calls.feed], [0, 0, 0], 'nothing of the caller\'s reaches a half');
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

test('only the two removal words push; every other word, and anything not a word, is ignored', async () => {
  const h = harness();
  await h.p.ready(h.devicesFn);
  for (const what of ['token-changed', 'token-broken', 'token-written-down', 'marker-failed', 'write-refused', 'Token-off', 'token-off ', ['token-off'], { toString: () => 'token-off' }, undefined, null, 7]) {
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

test('nothing to try is done at once: no ntfy topic, no paired device; #pepper\'s "may have posted" counts as sent', async () => {
  const h = harness({ ntfy: () => ({ sent: false, reason: 'no topic configured' }), feed: () => ({ sent: false, maybe: true }), devices: () => ({ tried: 0, reached: 0 }) });
  await h.p.ready(h.devicesFn);
  await h.p.note('token-off');
  await h.p.pass();
  assert.deepEqual(h.counts(), [1, 1, 1]);
  assert.deepEqual(h.logs, ["board: the write token's removal was pushed: ntfy not set up, 0 of 0 devices, #pepper sent"]);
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
  assert.match(src, /import \{ createBoardOffPush, BOARD_OFF_WORDS, BOARD_OFF_NTFY_TITLE, BOARD_OFF_PRIORITY \} from '\.\/lib\/board-token-push\.mjs';/);
  assert.match(src, /const boardOffPush = createBoardOffPush\(\{\s*ntfy: async \(\) => publish\(\{ topic: await getTopic\(\), ntfyTitle: BOARD_OFF_NTFY_TITLE, priority: BOARD_OFF_PRIORITY \}\),\s*feed: \(\) => sendFeedAlert\(\{ title: 'JarvisOS', message: BOARD_OFF_WORDS, logKey: 'board-token-off' \}\)\s*\}\);/);
  const made = src.indexOf('const boardOffPush = createBoardOffPush(');
  const auth = src.indexOf('const boardAuth = createBoardAuth(');
  assert.ok(made > 0 && made < auth, 'made before the token\'s first read, which can tell a removal at once');
  // Heard on every change, before the events (which may not exist yet), never through them.
  assert.equal(src.match(/boardOffPush\.note\(/g).length, 1);
  assert.ok(src.slice(auth, src.indexOf('await boardAuth.status();')).includes('boardOffPush.note(what).catch(() => {});'));
  // The devices' half: the chat's push service, set inside the chat's block.
  assert.match(src, /\n {2}boardOffDevices = \(\) => push\.boardTokenOff\(\);/);
  assert.ok(src.indexOf('let boardOffDevices = null;') < src.indexOf('boardOffDevices = () => push.boardTokenOff();'));
  // Handed over after that block, whether or not the chat is on (top level, not indented),
  // and a pass each minute for the retries.
  const ready = src.indexOf('\nboardOffPush.ready(boardOffDevices).catch(() => {});');
  assert.ok(ready > src.indexOf('boardOffDevices = () => push.boardTokenOff();'));
  assert.ok(ready > src.indexOf('if (chatSettings.on && socketsReady) {'));
  assert.match(src, /\nsetInterval\(\(\) => \{ boardOffPush\.pass\(\)\.catch\(\(\) => \{\}\); \}, 60 \* 1000\)\.unref\(\);/);
  assert.equal(src.match(/boardOffPush\.ready\(/g).length, 1);
});

test('chat-push: the removal\'s push takes its words from board-token-push.mjs and nothing else', async () => {
  const src = code(await readFile(new URL('../lib/chat-push.mjs', import.meta.url), 'utf8'));
  assert.match(src, /import \{ BOARD_OFF_WORDS \} from '\.\/board-token-push\.mjs';/);
  assert.match(src, /if \(kind === 'token-off'\) return \{ web_push: 8030, notification: \{ title: 'JarvisOS', body: BOARD_OFF_WORDS, navigate: `\$\{site\}\/#overview` \} \};/);
  assert.match(src, /enqueue\(target, 'token-off'\) \?\? \{ outcome: 'dropped' \}/);
});

guardLivePort(test, assert);
