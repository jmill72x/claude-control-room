// The day's approval cards by who asked and for what (lib/orbit/card-asks.js; README "The day's
// cards, by who and what"): the line under Before bed and the time in Used it all?'s days. Every
// name and number is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asksLine, stoodLine, FAMILY_WORDS, ENDS, ASKERS_SAID } from '../src/lib/orbit/card-asks.js';
import { beforeBedView, bedNight } from '../src/lib/orbit/before-bed.js';
import { cleanFilled, filledView } from '../src/lib/orbit/filled.js';
import { FAMILIES } from '../../server/lib/card-family.mjs';
import { ENDS as SERVER_ENDS } from '../../server/lib/card-count.mjs';

const NIGHT = { night: '2030-01-05', morning: '2030-01-06', late: false };
const row = (who, family, more) => ({ ...(['lead', 'run', 'unknown'].includes(who) ? { who } : { who: 'run', name: who }), family, allowed: 0, denied: 0, ranOut: 0, elsewhere: 0, closed: 0, minutes: 0, ...more });
const cardsOf = rows => rows.reduce((n, r) => n + ENDS.reduce((m, k) => m + r[k], 0), 0);
const days = (rows, counts = { unknown: cardsOf(rows) }) => ({ days: [{ day: '2030-01-04', counts: { land: 40 } }, { day: '2030-01-05', counts, asks: rows }] });
const line = (rows, bed = NIGHT) => asksLine(days(rows), bed, 'Chief');

test('the line: who asked and for what, the most first, then the taps, the rest and the time', () => {
  assert.equal(line([
    row('lead', 'land', { allowed: 3, minutes: 10 }), row('lead', 'restart', { allowed: 2, minutes: 5 }),
    row('Reviewer', 'git-read', { allowed: 6, ranOut: 2, minutes: 50 }), row('Builder', 'read', { allowed: 4, denied: 1, ranOut: 1 })
  ]), '19 cards today. Reviewer asked for 8 (reading git), Builder for 6 (reading files) and Chief for 5 (3 landings, 2 restarts). You allowed 15 and denied 1. 3 ran out. Runs stood 1 h 5 min in all.');
  assert.equal(line([row('lead', 'agent', { allowed: 1 })]), '1 card today. Chief asked for 1 (agent start). You allowed 1.');
  assert.equal(line([row('lead', 'agent', { denied: 2, minutes: 1 })], { ...NIGHT, late: true }), '2 cards yesterday. Chief asked for 2 (starting agents). You denied 2. Runs stood 1 min in all.');
  assert.equal(line([row('Builder', 'tests', { ranOut: 1 }), row('Builder', 'write', { elsewhere: 1 }), row('Builder', 'script', { closed: 1 })]), '3 cards today. Builder asked for 3 (1 test run, 1 file write, 1 script run). 1 ran out, 1 was answered elsewhere and 1 closed unanswered.');
  // Past three kinds of step the rest is a number; past four askers the rest is one too.
  assert.equal(line([row('Builder', 'tests', { allowed: 1 }), row('Builder', 'write', { allowed: 3 }), row('Builder', 'script', { allowed: 2 }), row('Builder', 'other', { allowed: 1 })]), '7 cards today. Builder asked for 7 (3 file writes, 2 script runs, 2 more). You allowed 7.');
  assert.equal(ASKERS_SAID, 4);
  const five = ['Ada', 'Ben', 'Cal', 'Dot', 'Eve'].map((n, i) => row(n, 'read', { allowed: 5 - i }));
  assert.equal(line(five), '15 cards today. Ada asked for 5 (reading files), Ben for 4 (reading files), Cal for 3 (reading files) and others for 3. You allowed 15.');
  assert.match(line(five.slice(0, 4)), /, Cal for 3 \(reading files\) and Dot for 2 \(reading files\)\./);
});

test('who asked is said as not known, never left out and never given to somebody', () => {
  assert.equal(line([row('Builder', 'read', { allowed: 2 }), row('unknown', 'git-read', { allowed: 3 }), row('unknown', 'read', { allowed: 1 })]), '6 cards today. Builder asked for 2 (reading files). Who asked for 4 more isn\'t known (3 git reads, 1 file read). You allowed 6.');
  assert.equal(line([row('Builder', 'read', { allowed: 1 }), row('unknown', 'git-read', { allowed: 1 })]), '2 cards today. Builder asked for 1 (file read). Who asked for one more isn\'t known (git read). You allowed 2.');
  assert.equal(line([row('unknown', 'git-read', { allowed: 3 })]), '3 cards today. Who asked isn\'t known (reading git). You allowed 3.');
  assert.equal(line([row('run', 'read', { allowed: 2 })]), '2 cards today. Agents not on the list asked for 2 (reading files). You allowed 2.');
  // A name that is none is never shown.
  assert.equal(line([{ ...row('Builder', 'read', { allowed: 2 }), name: '<b>x</b>' }]), '2 cards today. Agents not on the list asked for 2 (reading files). You allowed 2.');
});

test('no figures for the whole day: null, and the count by kind speaks as before', () => {
  const good = [row('lead', 'read', { allowed: 2 })];
  assert.ok(asksLine(days(good), NIGHT, 'Chief'));
  // The day the figures began, and one that has more of them than cards.
  assert.equal(asksLine(days(good, { reads: 3 }), NIGHT, 'Chief'), null);
  assert.equal(asksLine(days(good, { reads: 1 }), NIGHT, 'Chief'), null);
  assert.equal(asksLine(days(good), { ...NIGHT, night: '2030-01-06' }, 'Chief'), null);
  for (const none of [undefined, null, 'x', {}, { days: 'x' }, { days: [null] }, { days: [{ day: '2030-01-05', counts: { reads: 2 } }] }, { days: [{ day: '2030-01-05', asks: good }] }, days([]), days('x', { reads: 1 }), days([null], { reads: 1 }), days([{ ...good[0], allowed: '2' }], { reads: 2 }), days([{ ...good[0], minutes: -1 }], { reads: 2 }), days([{ ...good[0], who: 'KITEWORD' }], { reads: 2 })]) {
    assert.equal(asksLine(none, NIGHT, 'Chief'), null, JSON.stringify(none));
    assert.equal(stoodLine(none, '2030-01-05'), null, JSON.stringify(none));
  }
  // A family this page doesn't know yet is an other step: no word of the server's is shown.
  assert.equal(line([row('lead', 'KITEWORD', { allowed: 2 }), row('lead', 'toString', { allowed: 1 })]), '3 cards today. Chief asked for 3 (other steps). You allowed 3.');
  // The same lists as the server's.
  assert.deepEqual(Object.keys(FAMILY_WORDS), [...FAMILIES]);
  assert.deepEqual(ENDS, SERVER_ENDS);
});

test('Before bed says it under its rows and never comes up for it alone', () => {
  const now = new Date(2030, 0, 5, 21).getTime();
  const page = (cardCount, push = 'off') => beforeBedView({
    bed: bedNight(now), now, back: now - 3600e3, payload: { approvalWaits: [], cardCount }, payloadAt: now, board: { loaded: true, readAt: now, todos: [] }, answers: { can: true },
    answer: { generatedAt: now, builds: { night: {}, limits: { session: 10, sessionBar: 75 } } }, roster: { agents: [{ name: 'Chief' }] }, mine: { pair: 'yes', push, device: 'iPhone' }
  });
  const rows = [row('lead', 'read', { allowed: 2 })];
  assert.equal(page(days(rows)).count, '2 cards today. Chief asked for 2 (reading files). You allowed 2.');
  assert.equal(page(days(rows)).line, 'Before bed: this iPhone gets no notifications.');
  assert.equal(page(days(rows, { reads: 3 })).count, '3 cards today: 3 that only read.');
  assert.equal(page(days(rows), 'on'), null);
});

test('Used it all?: a day says how long runs stood on cards, the same time, and only when there is some', () => {
  const rows = [row('lead', 'read', { allowed: 2, minutes: 40 }), row('Builder', 'read', { ranOut: 2, minutes: 30 })];
  assert.equal(stoodLine(days(rows), '2030-01-05'), 'Runs stood 1 h 10 min on 4 cards.');
  assert.equal(stoodLine(days([row('lead', 'read', { allowed: 1, minutes: 3 })]), '2030-01-05'), 'Runs stood 3 min on 1 card.');
  assert.equal(stoodLine(days([row('lead', 'read', { allowed: 1 })]), '2030-01-05'), null);
  const now = new Date(2030, 0, 5, 21).getTime();
  const filled = cleanFilled({ builds: 2, history: true, days: ['2030-01-05', '2030-01-04'].map(day => ({ day, sessions: [40], unread: 0, idle: null })) });
  const view = filledView(filled, '2030-01-05', now, day => stoodLine(days(rows), day));
  assert.deepEqual(view.rows.map(r => r.cards), ['Runs stood 1 h 10 min on 4 cards.', null]);
  assert.ok(!view.line.includes('cards'), 'the folded line stays as it was');
  assert.deepEqual(filledView(filled, '2030-01-05', now).rows.map(r => r.cards), [null, null]);
  const src = readFileSync(new URL('../src/orbit/Filled.jsx', import.meta.url), 'utf8');
  assert.match(src, /filledView\(useFilled\(\), day, now, d => stoodLine\(cardCount, d\)\)/);
  assert.match(src, /\{r\.cards && <span>\{r\.cards\}<\/span>\}/);
  assert.match(readFileSync(new URL('../src/orbit/Overview.jsx', import.meta.url), 'utf8'), /<Morning [^>]*cardCount=\{payload\?\.cardCount\} \/>/);
});
