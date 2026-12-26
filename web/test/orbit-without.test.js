// What went without him today, on the page (src/lib/orbit/without.js, orbit/Without.jsx): the folded
// line, the standing words under it, and where it stands. Every count, id and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withoutView, timeNow, LANDED_SAYS, AT_THE_MAC, STOPPED_SAYS, WITHOUT_POLL_MS, stoppedWords, notStoppedWords, stopOf, saidStands } from '../src/lib/orbit/without.js';
import { DAY_STOPPED, STOPPED } from '../src/lib/orbit/let-in.js';
import { DAY_END_WHY } from '../../server/lib/updates-day.mjs';
import { END_WHY } from '../../server/lib/updates-yes.mjs';
import { ENDED } from '../src/lib/orbit/keep-building.js';
import { UPDATES_ROUTES } from '../../server/lib/updates-routes.mjs';
import { KEEP_ROUTES } from '../../server/lib/keep-building-routes.mjs';
import { WITHOUT_PATH } from '../../server/lib/without-routes.mjs';
import { SWITCH_ROWS } from '../../server/lib/switches.mjs';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(23, 14, 30), MIN = 60e3;
const ID = '0123456789abcdef';
const ok = (n, x = {}) => ({ state: 'ok', n, part: false, ...x });
const UNREAD = { state: 'unread' }, OFF = { state: 'off' };
const answer = (x = {}) => ({ from: at(23, 0), to: NOW, until: at(24, 0), updates: ok(0, { trouble: 0 }), refused: ok(0, { away: 0 }), landed: ok(0), back: ok(0), words: [], ...x });
const lineOf = x => withoutView(answer(x), NOW)?.line ?? null;
const wordOf = w => withoutView(answer({ landed: ok(1), words: [w] }), NOW).words[0];
const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');

test('with nothing to tell there is no line, however many words stand', () => {
  const words = [{ key: 'day', stop: ID, at: at(22, 9), until: null, ended: null, today: 0 }];
  assert.equal(withoutView(answer({ words }), NOW), null);
  for (const none of [null, undefined, [], 'x', {}, { to: NOW }, { until: at(24, 0) }, { ...answer({ landed: ok(1) }), to: undefined }]) assert.equal(withoutView(none, NOW), null, JSON.stringify(none));
});

test('the line: what went by itself, and what landed in a sentence of its own', () => {
  assert.equal(lineOf({ updates: ok(3, { trouble: 0 }), refused: ok(9, { away: 4 }), landed: ok(12) }), 'Without you today: 3 updates went in by themselves and 9 cards refused themselves. 12 changes landed in JarvisOS.');
  assert.equal(lineOf({ updates: ok(1, { trouble: 1 }), refused: ok(1) }), 'Without you today: 1 update went in by itself, 1 update needed a look and 1 card refused itself.');
  assert.equal(lineOf({ updates: ok(0, { trouble: 2 }) }), 'Without you today: 2 updates needed a look.');
  // A landing alone is not said to have gone without him: whose word it was is not known.
  assert.equal(lineOf({ landed: ok(1) }), 'Today: 1 change landed in JarvisOS.');
  assert.doesNotMatch(lineOf({ landed: ok(12) }), /without you/i);
  assert.equal(lineOf({ back: ok(1) }), 'JarvisOS went back to an earlier version.');
  assert.equal(lineOf({ landed: ok(2), back: ok(2) }), 'Today: 2 changes landed in JarvisOS. JarvisOS went back to an earlier version 2 times.');
  assert.equal(lineOf({ refused: ok(5, { part: true }), landed: ok(300, { part: true }), back: ok(1, { part: true }) }), 'Without you today: at least 5 cards refused themselves. At least 300 changes landed in JarvisOS. JarvisOS went back to an earlier version at least 1 time.');
});

test('what could not be read is left out: never a zero, and never a word that all was quiet', () => {
  for (const bad of [UNREAD, OFF, null, undefined, 7, ok('3'), ok(-1), ok(1.5), ok(NaN), { n: 3 }]) {
    assert.equal(withoutView(answer({ updates: bad, refused: bad, landed: bad, back: bad }), NOW), null, JSON.stringify(bad));
    assert.equal(lineOf({ updates: bad, refused: ok(2), landed: bad, back: bad }), 'Without you today: 2 cards refused themselves.');
  }
  assert.equal(lineOf({ updates: { state: 'unread', n: 3, trouble: 3 }, landed: ok(1) }), 'Today: 1 change landed in JarvisOS.');
  for (const trouble of ['x', '2', 1.5, -1, null]) assert.equal(lineOf({ updates: ok(1, { trouble }) }), 'Without you today: 1 update went in by itself.', String(trouble));
  assert.doesNotMatch(lineOf({ landed: ok(1) }), /\b(0|no|none|nothing)\b/i);
});

test('once the server\'s day is over the answer is yesterday\'s, whatever this device\'s own clock says', () => {
  const a = answer({ landed: ok(1) });
  assert.ok(withoutView(a, at(24, 0) - 1));
  assert.equal(withoutView(a, at(24, 0)), null);
  // The server's time: its own at the answer, and how long the page has had it.
  assert.equal(timeNow({ answer: a, receivedAt: 1000, now: 1000 + 5 * MIN }), NOW + 5 * MIN);
  assert.equal(timeNow({ answer: a, receivedAt: 1000, now: 400 }), NOW, 'this device\'s clock was set back');
  for (const none of [null, {}, { to: 'x' }]) assert.equal(timeNow({ answer: none, receivedAt: 0, now: 1 }), null);
  assert.equal(withoutView(a, null)?.line, 'Today: 1 change landed in JarvisOS.');
});

test('each standing word: what it is, since when, how often today, and the id its Stop takes', () => {
  assert.deepEqual(wordOf({ key: 'day', stop: ID, at: at(22, 9, 5), until: null, ended: null, today: 3 }), { key: 'day', name: 'Updates go in by themselves, 7 AM to 11 PM', sub: 'Since Tue, Dec 22, 9:05 AM. 3 updates today.', stop: ID });
  assert.equal(SWITCH_ROWS.find(r => r.id === 'day').name, 'Updates go in by themselves, 7 AM to 11 PM', 'the row\'s own name');
  assert.deepEqual(wordOf({ key: 'night', stop: ID, at: at(22, 21, 40), until: at(23, 7), ended: null, today: 1 }), { key: 'night', name: 'Updates let in until 7 AM', sub: 'Since Tue, Dec 22, 9:40 PM. 1 update today.', stop: ID });
  assert.deepEqual(wordOf({ key: 'keep', stop: ID, at: at(23, 8), until: at(24, 8), ended: null, started: 2 }), { key: 'keep', name: 'Keep building until the reset', sub: 'Since Wed, Dec 23, 8:00 AM. Until Thu, Dec 24, 8:00 AM. 2 agents have started under it.', stop: ID });
  assert.match(wordOf({ key: 'keep', stop: ID, at: at(23, 8), until: at(24, 8), started: 0 }).sub, /No agent has started under it\.$/);
  assert.match(wordOf({ key: 'keep', stop: ID, at: at(23, 8), until: at(24, 8), started: 1 }).sub, /1 agent has started under it\.$/);
  assert.match(wordOf({ key: 'day', stop: ID, at: at(22, 9), today: 0 }).sub, /None today\.$/);
});

test('a count under a word that could not be read is left out', () => {
  assert.equal(wordOf({ key: 'day', stop: ID, at: at(22, 9, 5), today: null }).sub, 'Since Tue, Dec 22, 9:05 AM.');
  assert.equal(wordOf({ key: 'keep', stop: ID, at: at(23, 8), until: null, started: null }).sub, 'Since Wed, Dec 23, 8:00 AM.');
  assert.equal(wordOf({ key: 'cards', limitMs: 15 * MIN, today: null }).sub, AT_THE_MAC);
  assert.equal(wordOf({ key: 'cards', limitMs: 15 * MIN, today: 0, part: true }).sub, AT_THE_MAC, 'none that is sure, of some');
  assert.equal(wordOf({ key: 'cards', limitMs: 15 * MIN, today: 0, part: false }).sub, `None today. ${AT_THE_MAC}`);
});

test('one that is over says since when and why, and has no Stop, whatever came with it', () => {
  const ended = { at: at(23, 13, 12), why: 'trouble' };
  assert.deepEqual(wordOf({ key: 'day', stop: ID, at: at(22, 9), until: null, ended, today: 2 }), { key: 'day', name: 'Updates go in by themselves, 7 AM to 11 PM', sub: `2 updates today. Over since 1:12 PM: ${DAY_STOPPED.trouble}.`, stop: null });
  assert.equal(wordOf({ key: 'night', stop: null, at: at(22, 21), until: at(23, 7), ended: { at: at(23, 7), why: 'time' }, today: 1 }).sub, '1 update today. Over since 7:00 AM: its night is over.');
  assert.equal(wordOf({ key: 'keep', stop: null, at: null, until: null, ended: { at: at(23, 9), why: 'refill' }, started: 1 }).sub, `1 agent has started under it. Over since 9:00 AM: ${ENDED.refill[0].toLowerCase()}${ENDED.refill.slice(1)}.`);
  for (const why of ['new-one', 'toString', null, undefined, 7]) assert.match(wordOf({ key: 'day', ended: { at: at(23, 9), why }, today: 0 }).sub, /Over since 9:00 AM: the Mac gave no reason\.$/, String(why));
});

test('the two limits have no Stop, and say who can change them', () => {
  assert.deepEqual(wordOf({ key: 'cards', limitMs: 15 * MIN, today: 9, part: false, stop: ID }).name, 'A card nobody answers refuses itself after 15 minutes');
  assert.equal(wordOf({ key: 'cards', limitMs: 15 * MIN, today: 9, part: true }).sub, `At least 9 cards today. ${AT_THE_MAC}`);
  assert.equal(wordOf({ key: 'cards', limitMs: 120 * MIN, today: 1 }).name, 'A card nobody answers refuses itself after 2 hours');
  assert.equal(wordOf({ key: 'cards', limitMs: 90 * MIN, today: 1 }).name, 'A card nobody answers refuses itself after 90 minutes');
  assert.equal(wordOf({ key: 'nightcards', limitMs: 2 * MIN, hours: [23, 7], today: 4 }).name, 'From 11 PM to 7 AM, with nobody at JarvisOS, it does after 2 minutes');
  assert.equal(wordOf({ key: 'nightcards', limitMs: 2 * MIN, today: 4 }).name, 'At night, with nobody at JarvisOS, it does after 2 minutes');
  // The page draws a Stop only for the three that have a route for it.
  assert.match(src('Without.jsx'), /const STOPS = \{ day: stopUpdates, night: stopUpdates, keep: keepOff \};/);
  assert.match(src('Without.jsx'), /w\.stop && Object\.hasOwn\(STOPS, w\.key\) &&/);
});

test('a word this page doesn\'t know, or one that is none, is not drawn; an id that is none gives no Stop', () => {
  const v = withoutView(answer({ landed: ok(1), words: [null, 7, {}, { key: 'later', stop: ID }, { key: 'cards' }, { key: 'nightcards', limitMs: 'x' }, { key: 'toString' }] }), NOW);
  assert.deepEqual(v.words, []);
  assert.deepEqual(withoutView(answer({ landed: ok(1), words: 'many' }), NOW).words, []);
  for (const stop of ['x', 7, null, undefined, `${ID}0`, ID.toUpperCase()]) assert.equal(wordOf({ key: 'day', stop, at: at(22, 9), today: 0 }).stop, null, String(stop));
});

test('under the words: what landed, and that nobody\'s word is claimed for it; and when it was counted', () => {
  const v = withoutView(answer({ landed: ok(12) }), NOW);
  assert.deepEqual([v.landed, v.at], [`12 changes landed in JarvisOS today. ${LANDED_SAYS}`, 'Counted at 2:30 PM.']);
  assert.equal(withoutView(answer({ refused: ok(1) }), NOW).landed, null);
});

test('it stands under Needs you, never above a card, and one line takes it away', () => {
  const over = src('Overview.jsx');
  assert.equal((over.match(/<Without /g) ?? []).length, 1);
  const main = over.slice(over.indexOf('<main className="o-wrap o-main">'));
  assert.equal((main.match(/\bwithout\b/g) ?? []).length, 1);
  assert.match(main, /k === 'waiting' \? \[parts\[k\], desks, week, owes, without\]/);
  assert.match(src('Without.jsx'), /<Net kind="strip" fallback=\{null\}><Line /, 'one that fails takes nothing else with it');
});

test('Stop is one tap by the route each word has, with no Face ID, held for a moment after a move; nothing turns one on', () => {
  const jsx = src('Without.jsx');
  assert.match(jsx, /if \(!fresh && place\.free\(\)\) onStop\(w\);/);
  assert.match(jsx, /disabled=\{busy !== null \|\| fresh \|\| place\.held\}/);
  // A row just drawn has not moved, so it has a wait of its own; a word given anew is a new row.
  assert.match(jsx, /const fresh = useHeld\(w\.stop, SETTLE_MS\);/);
  assert.match(jsx, /<Word key=\{`\$\{w\.key\} \$\{w\.stop \?\? ''\}`\}/);
  assert.doesNotMatch(jsx + src('useWithout.js'), /credentials|letUpdatesIn|keepOn\b|setSwitch|method: 'POST'/);
  assert.match(src('letInApi.js'), /export const stopUpdates = id => post\('stop', \{ id \}\);/);
  assert.match(src('keepApi.js'), /export const keepOff = id => call\('\/stop', \{ id \}\);/);
  assert.ok(UPDATES_ROUTES.includes('/api/updates/stop') && KEEP_ROUTES.includes('/api/keep-building/stop'));
  assert.deepEqual(Object.keys(STOPPED_SAYS), ['day', 'night', 'keep']);
  assert.ok(src('useWithout.js').includes(`fetch('${WITHOUT_PATH}',`));
  assert.ok(WITHOUT_POLL_MS >= MIN);
});

test('after a Stop: only what was stopped, true also while the other word for updates stands', () => {
  for (const key of ['day', 'night', 'keep']) {
    assert.equal(stoppedWords(key, { ok: true }), STOPPED_SAYS[key]);
    assert.match(STOPPED_SAYS[key], /^Stopped: /);
    assert.doesNotMatch(STOPPED_SAYS[key], /wait|your tap|usage card/, 'nothing is said of what holds now');
  }
  assert.equal(stoppedWords('day', { ok: true, note: 'Off now, but it was not saved.' }), 'Off now, but it was not saved.');
});

test('the day\'s yes says why it ended in the words of its own line, a drill and a start of the Mac too, and the night\'s in its own', () => {
  const said = (key, why) => wordOf({ key, ended: { at: at(23, 9), why }, today: 0 }).sub;
  // Every reason the server can give for the day (server/lib/updates-day.mjs, DAY_END_WHY).
  assert.deepEqual(Object.keys(DAY_END_WHY).filter(why => /gave no reason/.test(said('day', why))), []);
  assert.deepEqual(Object.keys(END_WHY).filter(why => /gave no reason/.test(said('night', why))), []);
  for (const why of ['drill', 'reboot', 'start']) {
    assert.equal(said('day', why), `None today. Over since 9:00 AM: ${DAY_STOPPED[why]}.`);
    assert.equal(stoppedWords('day', { was: 'stopped', why }), `It had already ended by itself: ${DAY_STOPPED[why]}. To turn it on again, use Switches.`);
    assert.match(said('night', why), /the Mac gave no reason\.$/, 'the night has no such end');
  }
  assert.match(said('day', 'start'), /: JarvisOS stopped/, 'the name keeps its capital');
});

test('a word that had ended by itself before the tap is said to have, with why', () => {
  assert.equal(stoppedWords('day', { ok: true, was: 'stopped', why: 'trouble' }), `It had already ended by itself: ${DAY_STOPPED.trouble}. To turn it on again, use Switches.`);
  assert.match(stoppedWords('night', { was: 'stopped', why: 'trouble' }), new RegExp(`: ${STOPPED.trouble}\\.`));
  assert.match(stoppedWords('keep', { was: 'stopped', why: 'refill' }), new RegExp(`: ${ENDED.refill[0].toLowerCase()}${ENDED.refill.slice(1)}\\.`));
  for (const why of [null, undefined, 'toString', 'new-one', 7]) assert.match(stoppedWords('day', { was: 'stopped', why }), /^It had already ended by itself: the Mac gave no reason\./, String(why));
  const OLD = 'f'.repeat(16);
  const err = Object.assign(new Error('Updates are not being let in now.'), { status: 409 });
  // (The route's own words for it speak of updates as a whole, which the other word may still let in.)
  assert.equal(notStoppedWords({ err, id: ID, now: null }), 'It was already over.');
  assert.equal(notStoppedWords({ err, id: OLD, now: ID }), 'Not stopped: it was turned on again since. Stop is now for the new one.');
  assert.equal(notStoppedWords({ err: Object.assign(new Error('not paired'), { status: 401 }), id: ID, now: ID }), 'Not stopped: not paired');
  assert.equal(notStoppedWords({ err: new TypeError('x'), id: ID, now: ID }), 'Not stopped: JarvisOS did not answer.');
  assert.equal(notStoppedWords({ err: new TypeError('x'), id: ID, now: null }), 'No answer came, but it is off now.');
  assert.equal(notStoppedWords({ err: Object.assign(new Error('not paired'), { status: 401 }), id: ID, now: null }), 'Not stopped: not paired', 'an answer that was a no is told as one');
});

test('what was said of a Stop goes once that word is given anew, and when the line is folded', () => {
  const words = (key, stop) => withoutView(answer({ landed: ok(1), words: [{ key, stop, at: at(22, 9), today: 0, ended: stop ? null : { at: NOW, why: 'owner' } }] }), NOW).words;
  assert.equal(stopOf(words('day', ID), 'day'), ID);
  assert.equal(stopOf(words('day', null), 'day'), null);
  assert.equal(stopOf(words('day', ID), 'night'), null);
  const said = { key: 'day', id: null, text: 'x' };
  assert.ok(saidStands(said, words('day', null)) && saidStands(said, []) && saidStands(said, words('night', ID)));
  assert.ok(!saidStands(said, words('day', ID)), 'on again: "Stopped" is no longer so');
  assert.ok(saidStands({ ...said, id: ID }, words('day', ID)), 'one that was not stopped is still the one it speaks of');
  assert.ok(saidStands({ ...said, id: ID }, words('day', null)), 'stopped, and only the next look shows it');
  assert.ok(!saidStands({ ...said, id: 'f'.repeat(16) }, words('day', ID)));
  const jsx = src('Without.jsx');
  assert.match(jsx, /if \(said !== null && !saidStands\(said, view\.words\)\) setSaid\(null\);/);
  assert.match(jsx, /const fold = \(\) => \{ setSaid\(null\); if \(!open\) load\(\); setOpen\(!open\); \};/, 'and unfolding reads anew');
  assert.match(jsx, /onClick=\{fold\}/);
  // (One that a later look overtook is not on the page, so nothing is said by it.)
  assert.match(src('useWithout.js'), /return mine === turn\.current \? answer : null;/);
  assert.match(jsx, /const read = await load\(\);\n\s*const id = read === null \? w\.stop : stopOf\(/, 'said after a new look');
});
