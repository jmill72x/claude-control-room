// A night card doesn't wait (docs/next/2026-12-25-a-night-card-does-not-wait.md), the page's half: what a card with the
// shorter time says, the line about those that refused themselves with nobody here, and what
// Before bed and Stepping out say of the night. Every name, id and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { permissionView, refusesLine, expiredLine } from '../src/lib/orbit/chat.js';
import { cardLines } from '../src/lib/orbit/card-line.js';
import { NO_CARD, applyStatus } from '../src/lib/orbit/home-card.js';
import { ASK_AGAIN_NOTE, readNightCard, readOlder, readRefused, refusedView, hourWords } from '../src/lib/orbit/refused.js';
import { beforeBedView, bedNight } from '../src/lib/orbit/before-bed.js';
import { outView } from '../src/lib/orbit/stepping-out.js';
import { standView } from '../src/lib/orbit/stand.js';

const MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2031, 5, 11, 2, 38).getTime(), SHORT = T0 + 2 * MIN, LONG = T0 + 15 * MIN;
const LEAD = 'Inventlead';
const card = (extra = {}) => ({
  requestId: 'ozbmq', tool: 'Bash', description: 'Count', inputPreview: '{"command":"count-things"}', fields: [['command', 'count-things']], exact: null, state: 'open',
  canAllow: true, denyOnly: [], openedAt: T0, relayedAt: T0, expiresAt: SHORT - MIN, refusesAt: SHORT, away: true, ...extra
});
const ordinary = extra => card({ expiresAt: LONG - MIN, refusesAt: LONG, away: undefined, ...extra });
const LINE = { v: 1, kind: 'reads', who: 'lead', lead: LEAD };

test('a night card says why its time is short, and the time it has; any other says what it said', () => {
  assert.equal(refusesLine(card(), T0), 'Nobody was using JarvisOS when this came. Refuses itself at 2:40 AM. You can answer it here until 2:39 AM.');
  assert.equal(refusesLine(ordinary(), T0), 'Refuses itself at 2:53 AM. You can answer it here until 2:52 AM.');
  // Put back to the ordinary time by the server: the words follow.
  assert.equal(refusesLine(ordinary({ away: false }), T0), refusesLine(ordinary(), T0));
  for (const away of ['yes', 1, null]) assert.doesNotMatch(refusesLine(card({ away }), T0), /Nobody/);
  const lines = (p) => cardLines({ ...p, line: LINE }, T0);
  assert.match(lines(card()).leave, /^Nobody was using JarvisOS when this came\. Refuses itself at 2:40 AM and nothing in it runs\./);
  assert.match(lines(ordinary()).leave, /^Refuses itself at 2:53 AM and nothing in it runs\./);
  const may = { approver: true, approvals: { mode: 'on', denyOnlyUntil: null } };
  assert.equal(permissionView(card(), SHORT - MIN - 1, may).canAllow, true);
  const over = permissionView(card(), SHORT - MIN, may);
  assert.notEqual(over.canAllow, true);
  assert.match(expiredLine(over, SHORT - MIN), /^Too late to answer here\. It refuses itself at 2:40 AM/);
});

const line = (extra = {}) => ({ id: 'ozbmq', relayedAt: T0, refusedAt: SHORT, minutes: 2, tool: 'Bash', run: null, tapped: null, as: 'sure', away: true, ...extra });
const title = (...l) => refusedView(readRefused(l), T0 + 6 * HOUR).title;
const nth = (n, extra) => line({ id: `ozbm${n}`, relayedAt: T0 + n * HOUR, refusedAt: SHORT + n * HOUR, ...extra });

test('the morning\'s line: between when and when, and why; only while it is true of every card in it', () => {
  assert.equal(title(line()), 'A card refused itself at 2:40 AM, because nobody was using JarvisOS. Nothing in it ran.');
  assert.equal(title(line({ as: 'unless' })), 'A card refused itself at 2:40 AM, because nobody was using JarvisOS. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.equal(title(line(), nth(1), nth(2)), '3 cards refused themselves between 2:40 AM and 4:40 AM, because nobody was using JarvisOS. Nothing in them ran.');
  assert.equal(title(line(), nth(1, { as: 'unless' })), '2 cards refused themselves between 2:40 AM and 3:40 AM, because nobody was using JarvisOS. Nothing in them ran, unless you had already answered one in the Claude app or at the Mac mini.');
  assert.equal(title(line(), line({ id: 'ozbmz', refusedAt: SHORT + 1 })), '2 cards refused themselves at 2:40 AM, because nobody was using JarvisOS. Nothing in them ran.');
  for (const away of [undefined, false, 'true']) assert.equal(title(line(), nth(1, { away })), '2 cards refused themselves, the last at 3:40 AM. Nothing in them ran.');
  assert.equal(title(line(), nth(1, { as: 'restart' })), '2 cards ended without your answer, the last at 3:40 AM.');
  assert.equal(title(line({ tapped: 'allow' })), 'Your Allow came too late: the card had refused itself at 2:40 AM. Nothing in it ran.');
  assert.equal(title(line({ as: 'other' })), 'Jarvis\'s channel refused a card at 2:40 AM, and didn\'t say why. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.');
  assert.deepEqual(refusedView(readRefused([line({ run: 'Quill' })]), T0 + HOUR).rows.map(r => r.text), ['Bash, for Quill. Asked at 2:38 AM, and nobody answered in 2 minutes.']);
});

const OLDER = { count: 12, first: SHORT - HOUR, last: SHORT - 2 * MIN, key: '0123456789abcdef', away: true, plain: true, sure: true };
test('more cards than the line lists: the count, the first and the last time are those of all of them', () => {
  const now = T0 + 6 * HOUR, list = readRefused([line(), nth(1), nth(2)]);
  const v = (older = {}, l = list) => refusedView(l, now, readOlder({ ...OLDER, ...older }));
  assert.equal(v().title, '15 cards refused themselves between 1:40 AM and 4:40 AM, because nobody was using JarvisOS. Nothing in them ran.');
  assert.equal(v().rows.length, 4);
  assert.equal(v().rows.at(-1).text, 'And 12 before those, the first at 1:40 AM. They are counted here, not listed.');
  assert.deepEqual([v().cards.length, v().older], [3, { key: OLDER.key, last: OLDER.last }], 'what a tap answers for');
  assert.equal(v({ sure: false }).title, '15 cards refused themselves between 1:40 AM and 4:40 AM, because nobody was using JarvisOS. Nothing in them ran, unless you had already answered one in the Claude app or at the Mac mini.');
  assert.equal(v({ away: false }).title, '15 cards refused themselves, the last at 4:40 AM. Nothing in them ran.');
  assert.equal(v({ plain: false }).title, '15 cards ended without your answer, the last at 4:40 AM.');
  assert.equal(v({}, list.slice(0, 1)).title, '13 cards refused themselves between 1:40 AM and 2:40 AM, because nobody was using JarvisOS. Nothing in them ran.');
  assert.equal(refusedView([], now, readOlder(OLDER)), null);
  assert.deepEqual(readOlder(OLDER), OLDER);
  for (const bad of [undefined, null, {}, 7, { ...OLDER, count: 0 }, { ...OLDER, count: 1.5 }, { ...OLDER, first: null }, { ...OLDER, key: 4 }]) assert.equal(readOlder(bad), null);
  assert.deepEqual(applyStatus(NO_CARD, { refused: [line()], refusedOlder: OLDER }, T0).refusedOlder, OLDER);
  assert.equal(standView({ needs: null, chip: null, roster: null, payload: null, answer: null, fresh: null, card: null, refused: list, older: OLDER, now: T0 }).ended, '15 cards refused themselves.');
});

test('Ask me again says what it can\'t reach, and only where there is something', () => {
  const many = (n, extra) => readRefused(Array.from({ length: n }, (_, i) => line({ id: `c${i}`, refusedAt: SHORT + i * MIN, ...extra })));
  const note = (l, older = null) => refusedView(l, T0 + 6 * HOUR, older).note;
  const more = `${ASK_AGAIN_NOTE} Jarvis gets the ids of the 10 newest only. Of the older ones he learns how many there were and since when, not which.`;
  assert.equal(note(many(10)), ASK_AGAIN_NOTE);
  assert.equal(note(many(11)), more);
  assert.equal(note(many(11, { away: false })), ASK_AGAIN_NOTE, 'as before, without the shorter limit');
  assert.equal(note(many(50, { away: false }), readOlder({ ...OLDER, away: false })), more);
});

const NIGHT = { limitMs: 2 * MIN, from: 23, until: 7 };
test('the night\'s shorter wait is read from the status, or is none', () => {
  assert.deepEqual(readNightCard(NIGHT), { minutes: 2, from: 23, until: 7 });
  for (const bad of [undefined, null, {}, 'x', { ...NIGHT, limitMs: 0 }, { ...NIGHT, limitMs: '2' }, { ...NIGHT, from: 24 }, { ...NIGHT, until: -1 }, { ...NIGHT, until: 6.5 }]) assert.equal(readNightCard(bad), null);
  assert.deepEqual([0, 7, 11, 12, 23].map(hourWords), ['12 AM', '7 AM', '11 AM', '12 PM', '11 PM']);
  assert.equal(applyStatus(NO_CARD, { cardLimit: 15 * MIN, nightCard: NIGHT }, T0).nightCard.minutes, 2);
  assert.equal(applyStatus(NO_CARD, { cardLimit: 15 * MIN }, T0).nightCard, null);
});

const evening = new Date(2031, 5, 11, 21, 0).getTime();
const reads = home => ({ now: evening, payload: { approvalWaits: [], needsYou: [], loops: null }, payloadAt: evening, home, board: { loaded: true, readAt: evening, todos: [] }, answers: { can: true, items: [] }, roster: { agents: [{ key: 'lead', name: LEAD }], tagOwners: {} }, mine: { pair: 'yes', push: 'on', device: 'iPhone' },
  answer: { generatedAt: evening, builds: { hold: null, limits: { session: 40, week: 20, sessionBar: 75, weekBar: 90 }, heading: null, night: { reminders: 'hold', from: evening + HOUR, until: evening + 10 * HOUR } } } });
const on = { ...NO_CARD, cardLimit: 15 * MIN, nightCard: readNightCard(NIGHT) }, off = { ...NO_CARD, cardLimit: 15 * MIN };

test('Before bed says it once, under its rows; it never brings the line up, and without the rule there is nothing', () => {
  const bed = (home, push = 'off') => beforeBedView({ ...reads(home), mine: { pair: 'yes', push, device: 'iPhone' }, bed: bedNight(evening), back: evening - HOUR });
  assert.equal(bed(on).night, 'From 11 PM to 7 AM, while nobody uses JarvisOS, an approval card refuses itself after 2 minutes, and the work goes on without it.');
  assert.equal(bed(on, 'on'), null);
  assert.deepEqual({ ...bed(on), night: undefined }, { ...bed(off), night: undefined });
  assert.ok(!('night' in bed(off)) && !('night' in bed(null)));
  assert.match(readFileSync(new URL('../src/orbit/BeforeBed.jsx', import.meta.url), 'utf8'), /at: \[view\.count, view\.night\]\.filter\(Boolean\)\.join\(' '\) \|\| null/);
});

test('Stepping out gives both times, and only the one without the rule', () => {
  const said = home => outView({ ...reads(home), since: evening - HOUR, opened: evening, needs: 0 }).line;
  const first = 'Before you go: nothing found that would stop the work. An approval card can still come up: one you don\'t answer in 15 minutes refuses itself, and the work goes on without it.';
  assert.equal(said(off), first);
  assert.equal(said(on), `${first} From 11 PM to 7 AM, while nobody uses JarvisOS, it does so after 2 minutes.`);
});
