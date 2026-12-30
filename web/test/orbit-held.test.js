// A message the server keeps back until Jarvis's turn ends (server lib/busy-hold.mjs), on the page: its
// line, its tick, and which reply answers it. Every message here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyState, duringWords, waitsTurn, mergeFresh, tickFor, DURING_WORDS, HELD_WORDS } from '../src/lib/orbit/chat.js';
import { streamUrl } from '../src/orbit/chatApi.js';

const T0 = new Date(2026, 11, 30, 9, 5).getTime();
const msg = (seq, from, text, extra = {}) => ({ seq, id: `m_${seq}abcdef`, at: T0 + seq * 1000, from, kind: 'chat', text, replyTo: null, attachments: [], editedAt: null, state: from === 'jeff' ? 'queued' : null, ...extra });
const turn = { running: true, since: T0, lastStepAt: T0 + 60e3, steps: 3 };
const now = T0 + 60e3;

test('a held message says so under its bubble, and no more once it has gone', () => {
  const m = msg(5, 'jeff', 'hello');
  const held = { state: 'online', turn, held: [m.id] };
  const words = (x, s, list = [x]) => duringWords(x, tickFor(x, list, waitsTurn(x, s)), s, now);
  assert.equal(HELD_WORDS, 'Jarvis is in the middle of a step. He reads this when it ends. To reach him now, start a message with stop.');
  assert.equal(words(m, held), HELD_WORDS);
  assert.equal(words(m, { ...held, state: 'waiting on you' }), HELD_WORDS);
  assert.equal(words(m, { ...held, state: 'offline' }), null, 'then the line on top says what is wrong');
  assert.equal(words(m, { state: 'online', turn }), null, 'gone, not yet delivered');
  assert.equal(words({ ...m, state: 'delivered' }, held), DURING_WORDS, 'the tick is there: not held, whatever an older status says');
  assert.equal(words({ ...m, state: 'delivered' }, { state: 'online', turn: { ...turn, running: false } }), null);
  assert.equal(words(msg(6, 'jeff', 'and this'), held), null, 'another one');
  assert.equal(words({ ...m, failed: true }, held), null);
  assert.equal(words(msg(5, 'jarvis', 'his own'), held), null);
  for (const s of [null, undefined, {}, { held: 'all' }, { held: null }]) assert.equal(waitsTurn(m, s), false);
  assert.equal(waitsTurn({}, { held: [undefined] }) && words({}, { held: [undefined] }) !== null, false, 'one still being sent has no id');
});

test('what Jarvis wrote before he read it is no answer to it', () => {
  const m = msg(5, 'jeff', 'hello');
  const before = msg(6, 'jarvis', 'about something else');
  assert.equal(tickFor(m, [m, before], true), 'queued');
  const read = { ...m, state: 'delivered', readAfter: 6 };
  assert.equal(tickFor(read, [read, before]), 'delivered');
  assert.equal(tickFor(read, [read, before, msg(7, 'jarvis', 'yes')]), 'answered');
  const plain = { ...m, state: 'delivered' };
  assert.equal(tickFor(plain, [plain, before]), 'answered', 'one that never waited, as before');
});

test('the page keeps what the server says of it, live and after a stale copy', () => {
  const m = msg(5, 'jeff', 'hello');
  const [read] = applyState([m], { id: m.id, state: 'delivered', readAfter: 6 });
  assert.deepEqual([read.state, read.readAfter], ['delivered', 6]);
  assert.equal('readAfter' in applyState([m], { id: m.id, state: 'delivered' })[0], false);
  const [kept] = mergeFresh([read], [m]);
  assert.deepEqual([kept.state, kept.readAfter], ['delivered', 6]);
  // As it is handed over, before its tick (Ultron's L2): no moment with two ticks for what he wrote before.
  const before = msg(6, 'jarvis', 'about something else');
  const list = applyState([m, before], { id: m.id, state: 'queued', readAfter: 6 });
  assert.equal(tickFor(list[0], list), 'queued');
  assert.equal(tickFor(list[0], mergeFresh(list, [m, before])), 'queued');
  assert.equal(mergeFresh(list, [m, before])[0].readAfter, 6, 'nor by a copy fetched before that');
  assert.equal(mergeFresh([m], [{ ...m, readAfter: 6 }])[0].readAfter, 6);
  assert.equal(applyState([m], { id: m.id, state: 'queued' })[0], m, 'nothing new, nothing drawn again');
});

test('the stream says that this page knows of the wait, first and after a sleep', () => {
  assert.equal(streamUrl(), '/api/chat/stream?holds=1');
  assert.equal(streamUrl(0), '/api/chat/stream?holds=1');
  assert.equal(streamUrl(41), '/api/chat/stream?holds=1&after=41');
});

test('Chat.jsx: a held one is not counted as stuck, and both ticks and the line know of it', async () => {
  const src = await readFile(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.ok(src.includes('noteQueued(queuedRef.current, messages.filter(m => !waitsTurn(m, chat.status)), now, watching)'));
  assert.ok(src.includes('duringWords(row.message, tickFor(row.message, messages, waitsTurn(row.message, chat.status)), chat.status, now)'));
  assert.ok(src.includes('const tick = tickFor(m, list, waitsTurn(m, chat.status));'));
  assert.doesNotMatch(src, /tickFor\([^()]*\)/, 'no tick is asked for without it');
});
