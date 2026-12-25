// "Let updates in until 7 AM" on the page (src/lib/orbit/let-in.js, the card in loops.js;
// NEXT §196). Every commit line and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nightLine, letInOffer, inside, hourOf, letInDone, STOPPED, LET_IN_META } from '../src/lib/orbit/let-in.js';
import { healCards } from '../src/lib/orbit/loops.js';
import { END_WHY } from '../../server/lib/updates-yes.mjs';

const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(23, 22, 30), SEVEN = at(24, 7, 0), MORNING = at(24, 7, 40);
const night = (x = {}) => ({ id: '0123456789abcdef', on: true, at: at(23, 22, 10), until: SEVEN, ended: null, went: [], updates: [], merges: null, ...x });
const over = (why, when = SEVEN, x = {}) => night({ on: false, ended: { at: when, why }, ...x });
const ONE = [{ at: at(23, 23, 42), to: 'b2b2b2b' }], TWO = [...ONE, { at: at(24, 1, 10), to: 'c3c3c3c' }];
const card = (x = {}) => healCards({ proposals: [{ id: 'b'.repeat(32), name: 'JarvisOS', class: 'restart-due', tier: 'T2', merges: 1, files: 1, from: 'a1a1a1a', to: 'b2b2b2b', updates: ['An invented fix'], putInAt: NOW, actions: ['restart-control-room'], state: 'waiting', announcedAt: null, pushWait: 'night', canAct: true, canDecline: true, ...x }] }, NOW)[0];

test('while it is on: that it is, until when, and what went in so far; always with its way off', () => {
  assert.deepEqual(nightLine(night(), NOW), { title: 'Updates go in by themselves until 7 AM', sub: 'JarvisOS updates itself at quiet moments, with no tap. It stops at the first trouble.', stop: '0123456789abcdef', bad: false });
  assert.deepEqual(nightLine(night({ went: ONE, updates: ['An invented fix'], merges: 1 }), at(23, 23, 50)), { title: 'Updated at 11:42 PM', sub: 'In it: “An invented fix”. More may go in by themselves until 7 AM.', stop: '0123456789abcdef', bad: false });
  // One it called off because Jarvis could not be told of it first: said here, for the card is gone till the next look.
  const waits = 'an invented reason';
  assert.equal(nightLine(night({ waits }), NOW).sub, 'The last try was called off: an invented reason. It tries again about every ten minutes.');
  assert.equal(nightLine(night({ waits, went: ONE, updates: ['An invented fix'], merges: 1 }), at(23, 23, 50)).sub, 'In it: “An invented fix”. The last try was called off: an invented reason. It tries again about every ten minutes.');
  for (const odd of [null, undefined, '', 7]) assert.equal(nightLine(night({ waits: odd }), NOW).sub, nightLine(night(), NOW).sub);
  assert.doesNotMatch(JSON.stringify(nightLine(over('time', SEVEN, { waits }), MORNING)), /invented reason/, 'over: nothing is tried any more');
});

test('the morning: what went in and when, in one line', () => {
  assert.deepEqual(nightLine(over('time', SEVEN, { went: TWO, updates: ['A second one', 'An invented fix'], merges: 4 }), MORNING), { title: 'Overnight: updated at 11:42 PM and 1:10 AM', sub: 'In it: “A second one”, “An invented fix”, and 2 more changes.', stop: null, bad: false });
  assert.equal(nightLine(over('time', SEVEN, { went: [...TWO, ...TWO] }), MORNING).title, 'Overnight: updated 4 times, the last at 1:10 AM');
  assert.equal(nightLine(over('time', SEVEN, { went: ONE }), MORNING).sub, '', 'nothing made up when the commits could not be read');
  assert.equal(nightLine(over('time'), MORNING).title, 'No update went in overnight');
});

test('ended early: since when and why; one he turned off with nothing in it says nothing', () => {
  assert.deepEqual(nightLine(over('trouble', at(24, 1, 12), { went: ONE }), at(24, 1, 20)), { title: 'Updated at 11:42 PM', sub: 'Since 1:12 AM they wait for your tap again: an update had trouble, or JarvisOS did not stay up.', stop: null, bad: true });
  assert.deepEqual(nightLine(over('trouble', at(24, 1, 12)), MORNING), { title: 'Updates wait for your tap again', sub: 'Since 1:12 AM: an update had trouble, or JarvisOS did not stay up.', stop: null, bad: true });
  assert.equal(nightLine(over('owner', at(24, 1, 12)), MORNING), null);
  assert.match(nightLine(over('owner', at(24, 1, 12), { went: ONE }), MORNING).sub, /it was turned off/);
  assert.match(nightLine(over('toString', at(24, 1, 12)), MORNING).sub, /the Mac gave no reason/);
  assert.deepEqual(Object.keys(STOPPED), Object.keys(END_WHY).filter(k => k !== 'time'), 'every reason the server has');
});

test('a page that lost the server never goes on saying it is on; anything odd is no line', () => {
  assert.equal(nightLine(night(), SEVEN).stop, null);
  assert.equal(nightLine(night(), MORNING).title, 'No update went in overnight');
  for (const v of [null, undefined, 'x', {}, { id: 7, until: SEVEN }, { id: 'x' }]) assert.equal(nightLine(v, NOW), null);
  assert.equal(nightLine(night({ on: 'yes' }), NOW).stop, null);
  assert.equal(nightLine(night({ went: [null, { at: 'x' }] }), NOW).title, 'Updates go in by themselves until 7 AM');
  assert.equal(inside([7, ' ', null], 3), null);
  assert.equal(hourOf(at(24, 7, 30)), '7:30 AM');
});

test('the card: a second button only when the server offers one, also while the update is held', () => {
  assert.equal(card().heal.letIn, null);
  const c = card({ letIn: SEVEN, canAct: false, blocked: 'an approval card is open' });
  assert.deepEqual([c.heal.letIn.until, c.heal.letIn.label], [SEVEN, 'Let updates in until 7 AM']);
  assert.equal(c.heal.letIn.note, 'Until 7 AM, with one Face ID: this and later updates go in by themselves at quiet moments. It stops at the first trouble.');
  assert.equal(c.restart, true);
  assert.equal(card({ letIn: SEVEN, state: 'restarting' }).heal.letIn, null);
  for (const v of [null, 'x', NOW, NOW - 1, true]) assert.equal(letInOffer({ letIn: v }, NOW), null, String(v));
  assert.equal(letInDone(SEVEN), 'Allowed until 7 AM. Jarvis is told, and the line at the top of this page turns it off.');
});

test('while it is on the card waits for nobody, and says what it waits for', () => {
  const c = card({ timed: true, pushWait: 'timed' });
  assert.deepEqual([c.restart, c.meta], [false, `T2 · ${LET_IN_META}`]);
  assert.equal(c.what, 'This goes in by itself at a quiet moment, with no tap. Update now puts it in at once.');
  assert.equal(card({ timed: true, timedWaits: 'a fire drill is under way or announced' }).what, 'This goes in by itself at a quiet moment, with no tap. It waits for now: a fire drill is under way or announced. Update now puts it in at once.');
  assert.equal(card({ timed: true, timedWaits: 'Jarvis is not connected, so he would not hear of the update' }).what, 'This goes in by itself at a quiet moment, with no tap. It waits for now: Jarvis is not connected, so he would not hear of the update. Update now puts it in at once.');
  // Its button is off: nothing sends him to it.
  assert.equal(card({ timed: true, canAct: false, blocked: 'an approval card is open', timedWaits: 'an approval card is open' }).what, 'This goes in by itself at a quiet moment, with no tap. It waits for now: an approval card is open.');
  assert.match(card().what, /^Tap Update now when it suits you/);
});

test('Face ID to allow, none to turn off; the request names the end the card showed', () => {
  const api = readFileSync(new URL('../src/orbit/letInApi.js', import.meta.url), 'utf8');
  assert.match(api, /post\('challenge', \{ until \}\)[\s\S]*navigator\.credentials\.get\([\s\S]*post\('allow', \{ until, \.\.\.assertion\(cred\) \}\)/);
  assert.match(api, /stopUpdates = id => post\('stop', \{ id \}\);/);
  const jsx = readFileSync(new URL('../src/orbit/LetIn.jsx', import.meta.url), 'utf8');
  assert.equal(jsx.split('letUpdatesIn(').length, 2, 'only the button\'s tap');
  assert.match(jsx, /onClick=\{tap\}/);
});
