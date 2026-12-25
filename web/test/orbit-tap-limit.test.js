// What a card says of a tap the server turned away for a time (NEXT §209; lib/orbit/chat.js,
// tapWait and tapErrorLine): past the answers it takes in a minute or an hour, or locked out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { tapWait, tapErrorLine, permissionView, failedTap } from '../src/lib/orbit/chat.js';
import { createHomeCard, homeCard } from '../src/lib/orbit/home-card.js';
import { clock } from '../src/lib/orbit/page.js';

const NOW = new Date(2026, 5, 3, 14, 0, 0).getTime();
const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const refusal = (body, status = 429) => Object.assign(new Error(body?.error ?? 'x'), { status, body });
const card = { requestId: 'aaaaa', tool: 'Bash', description: 'd', inputPreview: '{"command":"ls"}', state: 'open', relayedAt: NOW, expiresAt: NOW + 6e5, canAllow: true, denyOnly: [] };
const at = (body, now = NOW, status = 429) => {
  const err = refusal(body, status);
  const p = { ...permissionView(card, NOW), failed: failedTap('allow', err) };
  return tapErrorLine(p, body.error, tapWait(err, NOW).wait, now);
};
const SERVER = 'at most 20 answers in a minute from one device: this tap was not taken';

test('a tap past the minute\'s limit: what happened, and in how many seconds to try again; then that he can answer', () => {
  const m = retryAfter => ({ error: SERVER, limit: 'minute', retryAfter });
  assert.equal(at(m(42)), 'Too many answers in a minute, so this tap was not taken. Try again in 42 seconds.');
  assert.equal(at(m(42), NOW + 41_999), 'Too many answers in a minute, so this tap was not taken. Try again in 42 seconds.', 'it does not count down');
  assert.equal(at(m(42), NOW + 42_000), 'Too many answers in a minute, so this tap was not taken. You can answer now.');
  assert.match(at(m(1)), /Try again in 1 second\.$/);
  assert.match(at(m(60)), /Try again in 60 seconds\.$/);
});

test('the hour\'s limit names a time of day, the first whole minute that is not too soon', () => {
  const h = retryAfter => ({ error: 'x', limit: 'hour', retryAfter });
  assert.equal(at(h(3540)), 'Too many answers in an hour, so this tap was not taken. Try again at 2:59 PM, or answer on another device or at the Mac mini.');
  assert.equal(at(h(3541)), 'Too many answers in an hour, so this tap was not taken. Try again at 3:00 PM, or answer on another device or at the Mac mini.');
  assert.match(at(h(90)), /Try again in 90 seconds, or answer on another device or at the Mac mini\.$/);
  assert.match(at(h(91)), /at 2:02 PM, or answer on another device or at the Mac mini\.$/);
  assert.equal(at(h(3540), NOW + 3540e3), 'Too many answers in an hour, so this tap was not taken. You can answer now.');
  assert.doesNotMatch(at({ error: 'x', limit: 'minute', retryAfter: 60 }), /another device/, 'the minute is over sooner than he could change devices');
});

test('a lockout keeps the server\'s words and gains the time it ends', () => {
  const words = 'this device is locked out of approvals for a while after too many refused taps';
  const l = { error: words, limit: 'lockout', retryAfter: 540 };
  assert.equal(at(l), `Couldn't answer: ${words}. It ends at ${clock(NOW + 540e3)}.`);
  assert.equal(at(l, NOW + 540e3), 'The lockout is over. Try again.');
  assert.equal(at({ error: words }), `Couldn't answer: ${words}`, 'a server that gives no time');
});

test('any other refusal, and a 429 that is not understood, reads as before', () => {
  for (const body of [null, {}, { limit: 'minute' }, { limit: 'minute', retryAfter: 0 }, { limit: 'minute', retryAfter: '9' }, { limit: 'day', retryAfter: 9 }, { limit: 'toString', retryAfter: 9 }]) assert.deepEqual(tapWait(refusal(body), NOW), {}, JSON.stringify(body));
  assert.deepEqual(tapWait(refusal({ limit: 'minute', retryAfter: 9 }, 409), NOW), {});
  assert.deepEqual(tapWait(undefined, NOW), {});
  assert.equal(at({ error: 'the request changed; reload' }, NOW, 409), 'Couldn\'t answer: the request changed; reload');
});

test('the Overview\'s card hands the wait on, stays open, and takes the next tap', async () => {
  let answers = 0;
  const api = { pairStatus: async () => ({ state: 'paired' }), chatStatus: async () => ({ openPermission: card, openPermissions: 1, approvals: { mode: 'on' }, device: { id: 'd', name: 'A phone', approver: true } }), answerPermission: async () => { answers++; if (answers === 1) throw refusal({ error: SERVER, limit: 'minute', retryAfter: 9 }); return { state: 'allowed', answeredAt: NOW }; } };
  const ctl = createHomeCard({ api, hash: async () => 'h', clock: () => NOW, setTimer: () => 1, clearTimer: () => {} });
  ctl.start();
  for (let i = 0; i < 5; i++) await new Promise(r => setImmediate(r));
  const said = await ctl.verdict('aaaaa', 'allow', 'copy');
  assert.deepEqual(said, { ok: false, error: SERVER, wait: { limit: 'minute', until: NOW + 9000, seconds: 9 } });
  const p = homeCard(ctl.state(), NOW).p;
  assert.deepEqual([p.view, p.canAllow, p.failed], ['open', true, { tap: 'allow', unsure: false }]);
  assert.match(tapErrorLine(p, said.error, said.wait, NOW), /Try again in 9 seconds\.$/);
  assert.equal((await ctl.verdict('aaaaa', 'allow', 'copy')).ok, true);
});

test('the wait never holds the buttons, and both places pass it to the card', () => {
  const chat = src('Chat.jsx');
  assert.match(chat, /const off = hold \|\| fresh \|\| place\.held \|\| sending !== null;/);
  assert.match(chat, /if \(!r\.ok\) setRefused\(r\);/);
  assert.match(src('useChat.js'), /return \{ ok: false, error: String\(err\?\.message \?\? err\), \.\.\.tapWait\(err\) \};/);
});
