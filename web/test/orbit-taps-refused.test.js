// Taps that aren't taken (src/lib/orbit/taps-refused.js): the line under Heads up. The counts, times and
// devices are invented, and the times are local dates, so the tests hold in any time zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tapsRow, CARD_REASONS, FACE_REASONS } from '../src/lib/orbit/taps-refused.js';
import { headsUpView } from '../src/lib/orbit/headsup.js';

const SECRET = 'a word nobody may read';
const at = (d, h, min, s = 0) => new Date(2031, 2, d, h, min, s).getTime();
const NOW = at(5, 18, 30);
const run = (more = {}) => ({ kind: 'iphone', why: 'minute', n: 7, first: at(5, 14, 2), last: at(5, 14, 9), told: at(5, 14, 5), heard: null, ...more });
const said = r => { const v = tapsRow([r], NOW); return `${v.name} ${v.line}`; };

test('the line: how many, from what, between when, why, and whether Jarvis was told', () => {
  assert.deepEqual(tapsRow([run()], NOW), {
    key: 'taps', rule: 'taps', itemId: null, stale: false, mark: '!', tone: 'bad',
    name: '7 taps from the iPhone', line: 'were refused between 2:02 and 2:09 PM: too many answers in a minute', state: 'Jarvis was told at 2:05 PM'
  });
  assert.equal(said(run({ kind: 'ipad', why: 'face-late' })), '7 Face ID steps from the iPad were refused between 2:02 and 2:09 PM: the Face ID check had run out');
  assert.equal(said(run({ kind: 'mac', why: 'over' })), '7 taps from the Mac were refused between 2:02 and 2:09 PM: the card was over, or could not be answered in JarvisOS');
  assert.equal(said(run({ kind: 'other', why: 'gone' })), '7 taps from a device were refused between 2:02 and 2:09 PM: the server did not have that card any more');
  assert.deepEqual([Object.keys(CARD_REASONS).length, Object.keys(FACE_REASONS).length], [10, 5]);
});

test('the times: one minute, across noon, another day, and across midnight', () => {
  assert.match(said(run({ first: at(5, 14, 9, 1), last: at(5, 14, 9, 40) })), /refused at 2:09 PM: /);
  assert.match(said(run({ first: at(5, 11, 58), last: at(5, 12, 3) })), /between 11:58 AM and 12:03 PM: /);
  assert.match(said(run({ first: at(4, 20, 40), last: at(4, 20, 44), told: at(4, 20, 42) })), /between Mar 4, 8:40 and 8:44 PM: /);
  assert.equal(tapsRow([run({ first: at(4, 20, 40), last: at(4, 20, 44), told: at(4, 20, 42) })], NOW).state, 'Jarvis was told at Mar 4, 8:42 PM');
  assert.match(said(run({ first: at(4, 23, 57), last: at(5, 0, 4) })), /between Mar 4, 11:57 PM and 12:04 AM: /);
  assert.match(said(run({ first: at(3, 23, 57), last: at(4, 0, 4) })), /between Mar 3, 11:57 PM and Mar 4, 12:04 AM: /);
});

test('one that Jarvis was not told of says so, or when he heard of the same reason', () => {
  assert.equal(tapsRow([run({ told: null })], NOW).state, 'Jarvis is not told');
  assert.equal(tapsRow([run({ told: null, heard: at(5, 13, 50) })], NOW).state, 'Jarvis was told of this reason at 1:50 PM');
});

test('several runs are one line: the first of them, and how many others', () => {
  assert.match(tapsRow([run(), run({ kind: 'ipad' })], NOW).line, /in a minute · and 1 other run$/);
  assert.match(tapsRow([run(), run({ kind: 'ipad' }), run({ why: 'gone' })], NOW).line, / · and 2 other runs$/);
});

test('anything that is no run is left out, and no word can come in with one', () => {
  for (const bad of [null, undefined, SECRET, {}, [], [null], [run({ why: SECRET })], [run({ why: 'toString' })], [run({ kind: SECRET })], [run({ kind: '__proto__' })], [run({ n: 0 })], [run({ n: '7' })], [run({ n: 7.5 })], [run({ first: null })], [run({ last: SECRET })], [run({ first: at(5, 15, 0) })]]) assert.equal(tapsRow(bad, NOW), null, JSON.stringify(bad));
  assert.equal(tapsRow([run({ why: SECRET }), run()], NOW).name, '7 taps from the iPhone');
  assert.ok(!JSON.stringify(tapsRow([run({ text: SECRET, card: SECRET, name: SECRET })], NOW)).includes(SECRET));
});

test('under Heads up: first of all, counted with the others, and alone when the check is off', () => {
  const broke = { part: 'message', n: 1, first: NOW, last: NOW, built: NOW - 3600e3, on: ['ipad'], told: NOW, owed: false };
  const on = { status: 'on', hits: [{ id: 'h1', rule: 'session', pct: 80, toldAt: NOW, heldAt: null }], checkedAt: NOW - 120e3 };
  const v = headsUpView({ ...on, broke: [broke], taps: [run()] }, { now: NOW });
  assert.deepEqual([v.rows.map(r => r.rule), v.sub], [['taps', 'broke', 'session'], '3 heads-ups · checked 2 min ago']);
  assert.deepEqual(headsUpView({ ...on, taps: [run()] }, { now: NOW }).rows.map(r => r.rule), ['taps', 'session']);
  for (const status of ['off', 'unset', 'killed']) {
    const alone = headsUpView({ status, taps: [run()] }, { now: NOW });
    assert.deepEqual([alone.rows.length, alone.sub, alone.note], [1, '1 heads-up', null], status);
    assert.equal(headsUpView({ status, broke: [broke], taps: [run()] }, { now: NOW }).sub, '2 heads-ups');
  }
  assert.equal(headsUpView({ status: 'off', taps: [] }, { now: NOW }), null);
  assert.equal(headsUpView(null, { now: NOW }), null);
});
