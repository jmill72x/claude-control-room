// What moved on the Board (src/lib/orbit/board-moved.js, orbit/BoardMoved.jsx, orbit/useBoardMoved.js).
// Every item, id and word is invented. The drawn page (the line coming and going over his finger, the
// real storage, two tabs) is checked by a real browser before a landing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import {
  CLEARED, DONE_KEPT, MOVED_KEY, NEW_QUESTION, QUICK_MS, WAITS_WORD, addedIn, addedParts, comeTo, comparable, has, leaveWith, lookOf, markNow, markText,
  BACK_IN_DONE, handAt, movedView, ownOf, ownSaved, ownStart, parseMark, print, sinceLook, withOwn, withoutOwn
} from '../src/lib/orbit/board-moved.js';
import { ASKS_YOU } from '../src/lib/orbit/ask-here.js';
import { NO_ANSWERS, questionText } from '../src/lib/orbit/answers.js';
import { boardView, cardDetail, newestDone, DONE_SHOWN, IDEAS_SHOWN } from '../src/lib/orbit/board.js';
import { foldText } from '../src/lib/orbit/plain-words.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const code = f => src(f).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
test('the screen begins below the pinned tabs, by their height as drawn', () => {
  const hook = code('orbit/useBoardMoved.js');
  assert.match(hook, /contains\('o-tabs-stuck'\) \? Math\.ceil\(tabs\.offsetHeight\) : 0;/);
  assert.match(hook, /rootMargin: `\$\{-bar\}px 0px 0px 0px`/);
  assert.match(hook, /new ResizeObserver\(start\)[\s\S]*?size\.observe\(tabs, \{ box: 'border-box' \}\)/);
});
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T = new Date(2031, 4, 13, 14, 10).getTime(); // a Tuesday, 2:10 PM
const ID = n => `c0ffee${String(n).padStart(2, '0')}-1111-4222-8333-000000000001`;
const item = (n, more = {}) => ({ id: ID(n), lane: 'idea', priority: 'P2', tag: 'Garden', title: `Fern ${n}`, text: `Fern ${n}. Water it in the evening.`, createdAt: '2031-01-01T00:00:00.000Z', ...more });
const ask = (what = 'Moss or slate?', kind = 'decide') => ({ kind, what, why: 'The tin is bought on Friday.', where: 'here' });
const can = { ...NO_ANSWERS, can: true };
const at = (todos, when = T) => lookOf(todos, when, when);
// What the line and the cards say of `after` against a look at `before`.
const moved = (before, after, desk = can, now = T + 3 * HOUR) => movedView(at(before), after, desk, now);
const line = (...a) => moved(...a)?.line ?? null;
const tags = (...a) => [...(moved(...a)?.items.values() ?? [])].map(m => m.tags.join(', '));

test('the line: each card is counted once, and the ones that wait on him beside that', () => {
  const before = [1, 2, 3, 4, 5, 6, 7, 8].map(n => item(n));
  const after = [
    ...before.slice(0, 1),
    item(2, { lane: 'done', text: 'Fern 2. It stands by the door now.', doneAt: '2031-05-13T20:00:00Z' }),
    item(3, { text: 'Fern 3. Water it in the evening. It has a new leaf.' }), item(4, { text: 'Fern 4. Water it in the evening. Fed on Monday.', ask: ask() }),
    item(5, { priority: 'P1' }), item(6, { text: 'Fern 6. Water it at noon.' }), item(7, { lane: 'doing' }), item(8, { ask: ask('That it is cut back.', 'word') }),
    item(9), item(10, { ask: ask('Repot it?') })
  ];
  const v = moved(before, after);
  assert.equal(v.line, 'Since 2:10 PM: 2 new, 1 finished, 2 with new notes, 3 changed, 2 ask you now, 1 waits on your word.');
  assert.deepEqual([...v.items].map(([id, m]) => `${Number(id.slice(6, 8))}: ${m.tags.join(', ')}`), ['2: moved to Done', '3: new notes', '4: new notes, asks you now', '5: now P1', '6: reworded', '7: moved to Doing',
    '8: waits on your word', '9: new', '10: new, asks you now']);
  assert.equal(line(before, [...before, item(9, { ask: ask() })]), 'Since 2:10 PM: 1 new, 1 asks you now.');
  assert.equal(line(before, [...before.slice(1), item(1, { ask: ask() })]), 'Since 2:10 PM: 1 asks you now.', 'that alone is no other change');
});

test('nothing to say is no line, never that nothing moved', () => {
  const list = [item(1), item(2, { ask: ask() }), item(3, { lane: 'done' })];
  assert.equal(moved(list, structuredClone(list)), null);
  assert.equal(moved([], []), null);
  // What it does not follow: the area, the due date, when it was finished, the marker for agents.
  assert.equal(moved(list, list.map(t => ({ ...t, tag: 'Shed', due: '2031-06-01', doneAt: '2031-05-13T20:00:00Z', bundle: true }))), null);
  assert.ok(!/nothing (?:has )?(?:moved|changed|new)/i.test(code('lib/orbit/board-moved.js') + code('orbit/BoardMoved.jsx') + code('orbit/useBoardMoved.js')));
});

test('what each card says', () => {
  const one = (a, b, desk) => tags([item(1, a)], [item(1, b)], desk);
  assert.deepEqual(one({}, { priority: undefined }), ['no priority now']);
  assert.deepEqual(one({ priority: 'P0' }, { priority: 'P3' }), ['now P3']);
  assert.deepEqual(one({ lane: 'doing' }, { lane: 'idea' }), ['moved to Ideas']);
  assert.deepEqual(one({ lane: 'done' }, { lane: 'doing' }), ['opened again']);
  assert.deepEqual(one({}, { title: 'Fern one' }), ['reworded'], 'a new title');
  assert.deepEqual(one({}, { title: 'Fern one', text: 'Fern one. Water it.' }), ['reworded'], 'said once');
  assert.deepEqual(one({}, { lane: 'doing', priority: 'P1', text: 'Fern 1. Water it in the evening. Done twice.' }), ['moved to Doing, now P1, new notes']);
  // Finished: that is what he wants to know, and new notes stay with it.
  assert.deepEqual(one({}, { lane: 'done', priority: 'P1', text: 'Fern 1. All new words.' }), ['moved to Done']);
  assert.deepEqual(one({}, { lane: 'done', text: 'Fern 1. Water it in the evening. It grew.' }), ['moved to Done, new notes']);
  assert.equal(line([item(1)], [item(1, { lane: 'done', text: 'Fern 1. Water it in the evening. It grew.' })]), 'Since 2:10 PM: 1 finished.', 'counted as finished, once');
  assert.deepEqual(tags([], [item(1, { lane: 'done' })]), ['new, and done']);
  assert.equal(line([], [item(1, { lane: 'done' })]), 'Since 2:10 PM: 1 finished.');
  // Notes put on an item that was finished already.
  assert.deepEqual(one({ lane: 'done' }, { lane: 'done', text: 'Fern 1. Water it in the evening. A word more.' }), ['new notes']);
  // Cut short is no addition, and neither is one in front.
  assert.deepEqual(one({}, { text: 'Fern 1. Water it.' }), ['reworded']);
  assert.deepEqual(one({}, { text: 'News. Fern 1. Water it in the evening.' }), ['reworded']);
});

test('"asks you now" is build 56\'s word: only what he may answer here, has not answered and has not put off', () => {
  const plain = item(1), asks = item(1, { ask: ask() });
  assert.deepEqual(tags([plain], [asks]), [`${ASKS_YOU} now`]);
  assert.deepEqual(tags([item(1, { ask: ask('Moss?') })], [asks]), [`${ASKS_YOU} now`], 'another question');
  assert.equal(moved([asks], [structuredClone(asks)]), null, 'one that asked before is no news');
  assert.deepEqual(tags([asks], [plain]), [CLEARED]);
  assert.deepEqual(tags([asks], [{ ...asks, lane: 'done' }]), ['moved to Done'], 'a finished one asks nothing, and that is no more news');
  assert.deepEqual(tags([plain], [{ ...asks, lane: 'done' }]), ['moved to Done'], 'nor one that got a question on its way there');
  // Put off on another device since, or answered there: he has dealt with it.
  const away = { ...can, away: { today: '2031-05-13', days: 30, items: { [ID(1)]: { shown: 'a'.repeat(64), until: '2031-05-15', back: T + 2 * DAY, due: '', priority: 'P2' } } } };
  assert.equal(moved([plain], [asks], away), null);
  assert.deepEqual(tags([item(1, { priority: 'P1' })], [asks], away), ['now P2'], 'what else changed of it is still said');
  assert.deepEqual(tags([plain], [asks], away, T + 3 * DAY), [`${ASKS_YOU} now`], 'and once its morning came it asks');
  // A device that may not answer, or the answers not read yet: a new question, and no more is said.
  for (const desk of [NO_ANSWERS, { ...NO_ANSWERS, can: false }]) {
    assert.deepEqual(tags([plain], [asks], desk), [NEW_QUESTION]);
    assert.equal(line([plain], [asks], desk), 'Since 2:10 PM: 1 changed.');
    assert.deepEqual(tags([plain], [item(1, { ask: ask('Say so.', 'word') })], desk), [NEW_QUESTION]);
  }
  assert.deepEqual(tags([plain], [item(1, { ask: ask('Say so.', 'word') })]), [WAITS_WORD]);
  // An id the answer box does not take has no box: it does not say that it asks him.
  assert.deepEqual(tags([{ ...plain, id: 'an odd id' }], [{ ...asks, id: 'an odd id' }]), [NEW_QUESTION]);
});

test('an item he has answered on another device does not ask him', () => {
  const asks = item(1, { ask: ask('(a) moss or (b) slate?') }), other = item(1, { ask: ask('Or (a) lime, (b) slate?') });
  const sha = t => createHash('sha256').update(questionText(t)).digest('hex');
  const print64 = sha(asks);
  const desk = { ...can, prints: { [questionText(asks)]: print64, [questionText(other)]: sha(other) }, answers: { [ID(1)]: { id: 'm_other001', item: ID(1), shown: print64, at: T, choice: 'a', text: null, state: 'delivered', device: 'A tablet', again: false, reply: null } } };
  assert.equal(moved([item(1)], [asks], desk), null);
  // Reworded after his answer: it asks again.
  assert.deepEqual(tags([item(1)], [other], desk), [`${ASKS_YOU} now`]);
});

test('finished and archived, or taken off: said, with no card for it; a done one that left is not', () => {
  const before = [item(1), item(2, { lane: 'done' }), item(3)];
  const v = moved(before, [item(3)]);
  assert.equal(v.line, 'Since 2:10 PM: 1 gone from the board.');
  assert.equal(v.items.size, 0);
  assert.equal(moved(before, [item(1), item(3)]), null);
});

test('of the done items the newest hundred are compared; the older ones are known to have been there', () => {
  const done = Array.from({ length: DONE_KEPT + 20 }, (_, i) => ({ ...item(1), id: `9000000000000-${i}`, lane: 'done', doneAt: new Date(T - i * HOUR).toISOString() }));
  const look = at(done);
  assert.equal([...look.rows.values()].filter(r => r.length > 0).length, DONE_KEPT);
  assert.equal(look.rows.size, done.length);
  const say = (i, more) => movedView(look, done.map((t, k) => (k === i ? { ...t, ...more } : t)), can, T + HOUR);
  assert.deepEqual(say(5, { text: 'Other words.' }).items.get('9000000000000-5').tags, ['reworded']);
  assert.equal(say(DONE_KEPT + 5, { text: 'Other words.' }), null);
  assert.deepEqual(say(DONE_KEPT + 5, { lane: 'idea' }).items.get(`9000000000000-${DONE_KEPT + 5}`).tags, ['opened again']);
  // As others leave, older ones come into the newest hundred: they are no news.
  assert.equal(movedView(look, done.slice(15), can, T + HOUR), null);
  assert.deepEqual(newestDone([item(1), null, { id: 'a', lane: 'done' }, { id: 'b', lane: 'done', doneAt: '2031-01-01T00:00:00Z' }, { id: 'c', lane: 'done' }], 2).map(t => t.id), ['b', 'c'], 'the order of the Done lane');
});

test('a hidden character or another kind of space is no change he could see, and hides none', () => {
  const zero = String.fromCharCode(0x200b), soft = String.fromCharCode(0xad), bidi = String.fromCharCode(0x202e), bom = String.fromCharCode(0xfeff), hard = String.fromCharCode(0xa0);
  const t = item(1, { ask: ask() });
  for (const text of [`Fern 1.${zero} Water it in the evening.`, `Fern 1. Water it in the ev${soft}ening.`, `Fern 1. Water it in the evening.${bidi}${bidi}`, `F${bom}ern 1. Water${hard}it in the evening.\n\n`, 'Fern 1.\nWater it  in the evening.'])
    assert.equal(moved([t], [{ ...t, text }]), null, JSON.stringify(text));
  assert.equal(moved([t], [{ ...t, title: `Fern${zero} 1`, ask: { ...t.ask, what: `Moss${soft} or slate?` } }]), null);
  // With one in the words he had, what was added is still found, at its place in the text as it is.
  const text = `Fern 1.${zero}${zero} Water it\n\nin the evening.${soft} Fed on Monday.`;
  const v = moved([t], [{ ...t, text }]);
  assert.deepEqual(v.items.get(ID(1)).tags, ['new notes']);
  const detail = cardDetail({ ...t, text });
  assert.equal(detail.slice(addedIn({ ...t, text }, detail, v.items.get(ID(1)).from)), 'Fed on Monday.');
});

test('the words that were added are marked, in the part of the card they stand in', () => {
  const found = (before, after) => {
    const t = item(1, { ...after }), m = moved([item(1, { ...before })], [t]).items.get(ID(1));
    const detail = cardDetail(t), fold = foldText(detail, false, false), place = addedParts(addedIn(t, detail, m.from), detail, fold);
    return [place.first === null ? null : fold.first.slice(place.first), place.notes === null ? null : fold.notes.slice(place.notes)];
  };
  const w = 'Fern 1. Nothing for you to do. ';
  assert.deepEqual(found({}, { text: 'Fern 1. Water it in the evening. It has a new leaf. And two buds.' }), ['It has a new leaf. And two buds.', null]);
  assert.deepEqual(found({ text: `${w}Working notes: cut back.` }, { text: `${w}Working notes: cut back. Then fed.` }), [null, 'Then fed.']);
  assert.deepEqual(found({ text: w }, { text: `${w}Working notes: cut back.` }), [null, 'cut back.'], 'the notes themselves are new');
  assert.deepEqual(found({ text: 'Fern 1.' }, { text: `${w}Working notes: cut back.` }), ['Nothing for you to do.', 'cut back.']);
  assert.deepEqual(found({ text: 'Fern 1' }, { text: 'Fern 1: it leans.' }), ['it leans.', null], 'the title it opens with is not in the card\'s words');
  assert.deepEqual(found({ text: '' }, { text: 'It leans.' }), ['It leans.', null]);
  assert.deepEqual(found({ text: 'It leans' }, { text: 'It leans\ud83c\udf3f. More.' }), ['leans\ud83c\udf3f. More.', null], 'from the start of the word it was put to');
  assert.deepEqual(found({ text: 'Fern 1. Put in $5' }, { text: 'Fern 1. Put in $500 by noon.' }), ['$500 by noon.', null], 'never half a number');
  assert.deepEqual(found({ text: 'Fern 1. See c0ffee' }, { text: 'Fern 1. See c0ffee02.' }), ['c0ffee02.', null], 'nor half an id');
  assert.deepEqual(found({ text: `${w}Working notes: cut` }, { text: `${w}Working notes: cut-back twice.` }), [null, 'cut-back twice.']);
  assert.equal(addedIn(item(1), 'x', null), null);
  assert.equal(addedIn(item(1), cardDetail(item(1)), 4000), null, 'the text got shorter meanwhile');
  assert.deepEqual(addedParts(null, 'x', { first: 'x', notes: null }), { first: null, notes: null });
});

test('a device\'s first look sets a mark and says nothing', () => {
  assert.equal(comeTo(null, T), null);
  const mark = markNow(at([item(1)]));
  assert.equal(movedView(mark.base, [item(1)], can, T), null);
  assert.equal(line([item(1)], [item(1), item(2)], can, T + MIN), 'Since 2:10 PM: 1 new.');
});

test('quick looks belong together: the line stays over all of them, and goes ten minutes after the last', () => {
  let mark = markNow(at([item(1)]));
  // Three hours later there is news. He looks for a minute.
  const five = T + 3 * HOUR, now5 = [item(1), item(2)];
  mark = comeTo(mark, five);
  assert.ok(movedView(mark.base, now5, can, five));
  mark = leaveWith(mark, at(now5, five + MIN), five + MIN);
  // Twice more, minutes apart, and more news between: all of it is still said, from the first look on.
  const more = [...now5, item(3)];
  for (const m of [3, 9]) {
    mark = comeTo(mark, five + m * MIN);
    assert.equal(movedView(mark.base, more, can, five + m * MIN).line, 'Since 2:10 PM: 2 new.', `${m} minutes`);
    mark = leaveWith(mark, at(more, five + (m + 1) * MIN), five + (m + 1) * MIN);
  }
  // Just under ten minutes after he left, and ten.
  assert.equal(comeTo(mark, five + 10 * MIN + QUICK_MS - 1).base.at, T);
  mark = comeTo(mark, five + 10 * MIN + QUICK_MS);
  assert.equal(mark.base.at, five + 10 * MIN);
  assert.equal(movedView(mark.base, more, can, five + 20 * MIN), null);
  assert.equal(movedView(mark.base, [...more, item(4)], can, five + 20 * MIN).line, 'Since 5:20 PM: 1 new.');
});

test('two tabs: the newer look stays, and an older list is not held against a newer one', () => {
  const mark = leaveWith(markNow(at([item(1)])), at([item(1), item(2)], T + HOUR), T + HOUR);
  // The other tab was touched last before that, or has a board from before it.
  assert.equal(leaveWith(mark, at([item(1)], T + HOUR - MIN), T + 2 * HOUR), mark);
  assert.equal(leaveWith(mark, lookOf([item(1)], T + HOUR - MIN, T + 2 * HOUR), T + 2 * HOUR), mark, 'touched before, though its board is newer');
  assert.equal(leaveWith(mark, lookOf([item(1)], T + 2 * HOUR, T), T + 2 * HOUR), mark);
  assert.equal(leaveWith(mark, lookOf([], T + 2 * HOUR, T + HOUR), T + 2 * HOUR).last.at, T + 2 * HOUR);
  assert.equal(leaveWith(mark, at([], T + 2 * HOUR), T + 2 * HOUR).base, mark.base, 'a look that ends moves no base');
  const come = comeTo(mark, T + 3 * HOUR);
  assert.deepEqual([null, T, T + HOUR - 1, T + HOUR, T + 3 * HOUR].map(read => comparable(come, read, T + 3 * HOUR)), [false, false, false, true, true]);
  assert.equal(comparable(null, T, T), false);
});

test('a clock set back: the comparison holds, no wrong time is said, and the next look puts it right', () => {
  const mark = markNow(at([item(1)], T + DAY));
  assert.ok(comparable(mark, T, T));
  assert.equal(movedView(mark.base, [item(1), item(2)], can, T).line, 'Since your last look: 1 new.');
  assert.equal(sinceLook(T + MIN, T), 'Since 2:11 PM', 'a wobble is no step back');
  const left = leaveWith(mark, at([item(1), item(2)], T + MIN), T + MIN);
  assert.equal(left.last.at, T + MIN);
  assert.equal(comeTo(left, T + 30 * MIN).base.at, T + MIN);
  const ahead = { base: at([], T), last: at([], T + DAY) };
  assert.equal(comeTo(ahead, T + 1).base.at, T + DAY, 'a last look ahead of the clock is no look of a moment ago');
});

test('since when: the time, the day after most of one, the date after most of a week', () => {
  assert.equal(sinceLook(T, T + 3 * HOUR), 'Since 2:10 PM');
  assert.equal(sinceLook(T, T + 2 * DAY), 'Since Tuesday 2:10 PM');
  assert.equal(sinceLook(T, T + 8 * DAY), 'Since Tue, May 13, 2:10 PM');
  assert.equal(sinceLook(T, T + 300 * DAY), 'Since Tue, May 13, 2031, 2:10 PM');
});

test('what he changes himself is no news to him; what others changed of the same item stays so', () => {
  const a = item(1), base = at([a, item(2)]);
  // Jarvis put it to P1 and added a note; then he moves it to Done here.
  const theirs = { ...a, priority: 'P1', text: `${a.text} Fed on Monday.` };
  const his = { ...theirs, lane: 'done' };
  const own = withOwn(base, theirs, his);
  assert.deepEqual(movedView(own, [his, item(2)], can, T + HOUR).items.get(ID(1)).tags, ['new notes']);
  assert.deepEqual(movedView(base, [his, item(2)], can, T + HOUR).items.get(ID(1)).tags, ['moved to Done', 'new notes']);
  // His own words in the place of theirs. Edit text writes a detail over one that grew only at his say, with
  // what was added before him (orbit-board.test.js, "Edit text while others write"), so none of it is news.
  const words = { ...theirs, text: 'Fern 1. Mine.' };
  assert.deepEqual(movedView(withOwn(base, theirs, words), [words, item(2)], can, T + HOUR).items.get(ID(1)).tags, ['now P1']);
  // One he adds, one he changes that was new, one he opens again.
  assert.equal(movedView(withOwn(base, null, item(3)), [a, item(2), item(3)], can, T + HOUR), null);
  assert.equal(movedView(withOwn(base, item(3), item(3, { priority: 'P1' })), [a, item(2), item(3, { priority: 'P1' })], can, T + HOUR), null);
  // A new title alone: the notes behind it are theirs still, and he may not have seen them.
  const titled = { ...theirs, title: 'Fern one', text: `Fern one. Water it in the evening. Fed on Monday.` };
  const t2 = movedView(withOwn(base, theirs, titled), [titled, item(2)], can, T + HOUR).items.get(ID(1));
  assert.deepEqual(t2.tags, ['now P1', 'new notes']);
  assert.equal(titled.text.slice(addedIn(titled, titled.text, t2.from)), 'Fed on Monday.');
  // Not saved: as it was before, also for one the base did not have.
  assert.deepEqual(movedView(withoutOwn(own, ownStart(base, his), his), [theirs, item(2)], can, T + HOUR).items.get(ID(1)).tags, ['now P1', 'new notes']);
  const added = withOwn(base, null, item(3));
  assert.deepEqual([has(added, item(3)), has(withoutOwn(added, ownStart(base, item(3)), item(3)), item(3)), has(base, item(3))], [true, false, false]);
  // One he brings back from the archive, until the base has it.
  assert.equal(movedView(base, [a, item(2), item(4, { lane: 'done' })], can, T + HOUR, new Set([ID(4)])), null);
});

test('his change to an item that is new to him: he has met the item, and its question is still said', () => {
  const base = at([item(1)]), asks = item(3, { ask: ask() });
  const p1 = { ...asks, priority: 'P1' }, due = { ...p1, due: '2031-06-01' };
  const once = withOwn(base, asks, p1);
  assert.deepEqual(movedView(once, [item(1), p1], can, T + HOUR).items.get(ID(3)).tags, [`${ASKS_YOU} now`]);
  assert.deepEqual(movedView(withOwn(once, p1, due), [item(1), due], can, T + HOUR).items.get(ID(3)).tags, [`${ASKS_YOU} now`], 'nor does a second change take it');
  assert.equal(movedView(withOwn(base, null, asks), [item(1), asks], can, T + HOUR), null, 'one he added himself');
});

test('two quick changes to one item: one that is not saved takes back itself and no more', () => {
  const a = item(1), base = at([a]), p1 = { ...a, priority: 'P1' }, both = { ...p1, lane: 'doing' };
  const first = { before: a, after: p1 }, second = { before: p1, after: both };
  const now = withOwn(withOwn(base, a, p1), p1, both);
  const own = ownStart(base, a);
  const says = (b, t) => movedView(b, [t], can, T + HOUR)?.items.get(ID(1)).tags ?? null;
  // Both fail, one after the other: the base is what it was.
  const left = withoutOwn(now, { ...own, changes: [second] }, a);
  assert.equal(markText(markNow(withoutOwn(left, { ...own, changes: [] }, a))), markText(markNow(base)));
  assert.equal(says(withoutOwn(left, own, a), a), null);
  assert.equal(says(left, { ...a, lane: 'doing' }), null, 'the second stands as long as it may be saved');
  // The first is saved, the second fails.
  assert.equal(says(withoutOwn(now, ownSaved(own, now, first), a), p1), null);
  // Seen, here or in another tab, set another base meanwhile.
  assert.deepEqual([ownOf(own, now), ownOf(own, at([a], T + MIN))], [true, false]);
});

test('news he had no sight of: his hand keeps the looks together, and his last look stays from before it', () => {
  const had = at([item(1)], T + HOUR), hand = T + 2 * HOUR;
  const mark = handAt(leaveWith(markNow(at([])), had, hand), hand, hand);
  assert.deepEqual([mark.last, mark.hand], [had, hand]);
  assert.equal(comeTo(mark, hand + QUICK_MS - 1), mark, 'a hop to Chat');
  const next = comeTo(mark, hand + QUICK_MS);
  assert.equal(movedView(next.base, [item(1), item(2)], can, hand + QUICK_MS).line, 'Since 3:10 PM: 1 new.');
  assert.equal(next.hand, undefined);
  assert.equal(handAt(mark, hand - 1, hand), mark);
  assert.equal(handAt({ ...mark, hand: hand + DAY }, hand, hand).hand, hand, 'a clock set back');
  assert.equal(parseMark(markText(mark), hand).hand, hand);
});

test('one from the archive is back in Done, and finished none', () => {
  const back = item(9, { lane: 'done', doneAt: '2031-03-01T10:00:00Z', restoredAt: '2031-05-13T19:00:00Z' });
  assert.deepEqual(tags([], [back]), [BACK_IN_DONE]);
  assert.equal(line([], [back]), 'Since 2:10 PM: 1 changed.');
  assert.deepEqual(tags([], [{ ...back, doneAt: '2031-05-13T19:30:00Z' }]), ['new, and done'], 'finished anew after that');
  assert.deepEqual(tags([], [{ ...back, restoredAt: 'x' }]), ['new, and done']);
});

test('the mark: hashes and lengths, whole or not at all', () => {
  const words = ['Marigold', 'Trowel', 'Compost', 'lantern'];
  const secret = { id: 'plant-the-marigold', lane: 'doing', priority: 'P1', title: 'Marigold', text: 'Marigold. The Trowel is by the Compost.', tag: 'Garden', ask: { kind: 'decide', what: 'By lantern light?', why: 'It is dark.' } };
  const text = markText(markNow(at([secret, { ...secret, id: 7, lane: 'done' }])));
  for (const w of [...words, 'Garden', 'plant', 'doing', 'done', 'P1', 'decide', 'dark']) assert.ok(!text.toLowerCase().includes(w.toLowerCase()), w);
  const v = JSON.parse(text);
  assert.deepEqual(Object.keys(v), ['v', 'base', 'last']);
  assert.deepEqual(Object.keys(v.base), ['at', 'read', 'rows']);
  for (const row of v.base.rows) for (const [i, x] of row.entries()) assert.ok(i === 5 ? x === secret.text.length : /^[0-9a-z]{1,11}$/.test(x), `${i} ${x}`);
  const back = parseMark(text, T);
  assert.equal(markText(back), text);
  assert.equal(movedView(back.base, [secret, { ...secret, id: 7, lane: 'done' }], can, T), null);
  assert.equal(at([{ ...item(1), id: 7 }, { ...item(1), id: '7' }]).rows.size, 2, 'an id that is a number and the same one in letters are two');
  // Damaged in any place: no mark.
  const bad = f => { const c = JSON.parse(text); f(c); return JSON.stringify(c); };
  const broken = [null, undefined, '', '{', 'null', '7', '[]', '{}', text.slice(0, -4), bad(c => { c.v = 2; }), bad(c => { delete c.last; }), bad(c => { c.base = null; }), bad(c => { c.base.at = 'x'; }), bad(c => { c.last.read = null; }),
    bad(c => { c.base.rows = {}; }), bad(c => { c.base.rows[0] = 'x'; }), bad(c => { c.base.rows[0] = []; }), bad(c => { c.base.rows[0].pop(); }), bad(c => { c.base.rows[0][5] = -1; }), bad(c => { c.base.rows[0][5] = '9'; }), bad(c => { c.base.rows[1][2] = 'A B'; }), bad(c => { c.last.rows[0][0] = 7; })];
  for (const [i, b] of broken.entries()) assert.equal(parseMark(b, T), null, String(i));
  // Times no look can have had; a clock put back by a day or two is none of those.
  for (const v of [0, -1, 1e20, T * 1000, T + 8 * DAY, Date.UTC(2024, 5, 1)]) for (const [look, key] of [['base', 'at'], ['base', 'read'], ['last', 'at'], ['last', 'read']]) assert.equal(parseMark(bad(c => { c[look][key] = v; }), T), null, `${look} ${key} ${v}`);
  for (const v of [null, 'x', 1e20]) assert.equal(parseMark(bad(c => { c.hand = v; }), T), null, `hand ${v}`);
  assert.ok(parseMark(text, T - 2 * DAY));
  // A last read ahead of the clock does not hold the mark where it is.
  const stuck = { base: at([]), last: lookOf([], T, T + 2 * DAY) };
  assert.equal(leaveWith(stuck, at([item(1)], T + HOUR), T + HOUR).last.at, T + HOUR);
});

test('the hash tells texts apart', () => {
  const all = new Set();
  for (let i = 0; i < 20_000; i++) all.add(print(`Fern ${i}`));
  assert.equal(all.size, 20_000);
  assert.notEqual(print('ab'), print('ba'));
  assert.match(print('x'.repeat(1e5)), /^[0-9a-z]{1,11}$/);
});

test('eight hundred items, long texts: well within a tap, and small enough to keep', async t => {
  const words = 'The fern by the shed wants water in the evening and shade at noon. ';
  const list = Array.from({ length: 800 }, (_, i) => ({ ...item(1), id: `${String(i).padStart(8, '0')}-1111-4222-8333-000000000001`, title: `Fern ${i}`, text: `Fern ${i}. ${words.repeat(20 + (i % 40))}`, lane: i % 4 === 0 ? 'done' : 'idea', ...(i % 9 === 0 ? { ask: ask(`Repot ${i}?`) } : {}) }));
  const fresh = () => structuredClone(list).map((x, i) => (i % 5 === 0 ? { ...x, text: `${x.text}Fed again.` } : x)); // as after a read: new objects, nothing hashed yet
  let best = { look: Infinity, view: Infinity, read: Infinity, write: Infinity };
  const base = at(list), text = markText(markNow(base));
  // A phone is some five times slower than the machine that runs this, and 100 ms is felt. The best of eight
  // runs, and on a busy machine of up to sixty with a pause between them: a run can only be slower than the
  // work itself, so more of them pass nothing that is really over the limit.
  const LIMIT = 60, slow = () => Object.values(best).some(ms => ms >= LIMIT);
  let runs = 0;
  for (; runs < 8 || (runs < 60 && slow()); runs++) {
    if (runs >= 8) await new Promise(done => setTimeout(done, 100));
    const a = fresh(), b = fresh();
    const t0 = performance.now(); lookOf(a, T, T);
    const t1 = performance.now(); const v = movedView(base, b, can, T + HOUR);
    const t2 = performance.now(); assert.ok(parseMark(text, T));
    const t3 = performance.now(); markText({ base, last: base });
    const t4 = performance.now();
    assert.equal(v.items.size, 140); // (20 of the done ones are older than the hundred)
    best = { look: Math.min(best.look, t1 - t0), view: Math.min(best.view, t2 - t1), read: Math.min(best.read, t3 - t2), write: Math.min(best.write, t4 - t3) };
  }
  t.diagnostic(`800 items, ${Math.round(list.reduce((n, x) => n + x.text.length, 0) / 1000)} thousand characters: ${Object.entries(best).map(([k, ms]) => `${k} ${ms.toFixed(1)} ms`).join(', ')}, the best of ${runs}; the mark ${Math.round(text.length / 1024)} KB`);
  assert.ok(text.length < 250 * 1024, `${text.length} characters of storage`);
  for (const [k, ms] of Object.entries(best)) assert.ok(ms < LIMIT, `${k} ${ms}, the best of ${runs}`);
});

test('the board\'s filter: those cards alone, all of them, and with the other filters', () => {
  const ideas = Array.from({ length: IDEAS_SHOWN + 4 }, (_, i) => item(i + 1, { priority: i % 2 ? 'P1' : 'P2' }));
  const done = Array.from({ length: DONE_SHOWN + 3 }, (_, i) => item(i + 40, { lane: 'done', doneAt: new Date(T - i * HOUR).toISOString() }));
  const all = [...ideas, ...done, item(70, { lane: 'doing' })];
  const only = new Set([...ideas.slice(0, IDEAS_SHOWN + 1), ...done.slice(0, DONE_SHOWN + 2)].map(t => t.id));
  const v = boardView(all, { only });
  assert.deepEqual([v.doing.length, v.ideas.shown.length, v.ideas.more, v.done.shown.length, v.done.older], [0, IDEAS_SHOWN + 1, false, DONE_SHOWN + 2, 0]);
  assert.deepEqual(v.showing, { open: IDEAS_SHOWN + 1, total: ideas.length + 1, filtered: true });
  assert.ok(boardView(all, { only, priority: 'P1' }).ideas.shown.every(t => t.priority === 'P1' && only.has(t.id)));
  assert.equal(boardView(all, { only: new Set() }).showing.open, 0);
  assert.deepEqual(boardView(all), boardView(all, { only: null }));
});

// ---- on the page ----

test('on the page: the mark goes to this device\'s storage and nowhere else', () => {
  assert.equal(MOVED_KEY, 'jos.board.moved');
  for (const f of ['lib/orbit/board-moved.js', 'orbit/useBoardMoved.js', 'orbit/BoardMoved.jsx']) assert.ok(!/fetch\(|XMLHttpRequest|sendBeacon|WebSocket|console\.|\/api\/|innerHTML|title=\{/.test(code(f)), f);
  assert.ok(!/localStorage/.test(code('lib/orbit/board-moved.js') + code('orbit/BoardMoved.jsx')));
  assert.deepEqual(code('orbit/useBoardMoved.js').match(/localStorage\.\w+\([^)]*\)+/g), ['localStorage.getItem(MOVED_KEY)', 'localStorage.setItem(MOVED_KEY, markText(mark))']);
  const others = readdirSync(new URL('../src/orbit/', import.meta.url)).filter(f => /\.jsx?$/.test(f) && f !== 'useBoardMoved.js' && src(`orbit/${f}`).includes('MOVED_KEY'));
  assert.deepEqual(others, []);
});

test('on the page: the line above everything on the Board, the place kept, the taps held, the count on its one button', () => {
  const board = src('orbit/Board.jsx'), line1 = src('orbit/BoardMoved.jsx'), hook = src('orbit/useBoardMoved.js'), css = src('orbit/board-moved.css');
  assert.match(board, /<main className="o-wrap o-main o-board">\n {6}\{board\.loaded && <BoardMoved /);
  assert.match(hook, /keepPlace\(\(\) => setDrawn\(\{ loaded: true, view: next \}\)\)/);
  assert.match(src('orbit/idNames.js'), /export function keepPlace\(change, groupOf = null\)/);
  assert.match(css, /body:has\(\.o-moved-fresh\) :is\(\.o-board, \.o-boardband\) :is\(button, a, input, textarea, select, label, \[role="button"\]\) \{ pointer-events: none; \}/);
  assert.equal(line1.match(/tally\.tapped\('moved'\)/g).length, 1);
  assert.match(line1, /isTrusted\) tally\.tapped\('moved'\); proven\('moved'\); onShow\(\); \}\)\}>Show them</);
  // Any change of an item from this page is told, and taken back when it was not saved.
  assert.equal(board.match(/board\.save\(/g).length, 2);
  assert.equal(board.match(/moved\.own\(/g).length, 2);
  assert.equal(board.match(/^ +saved\(ok\);/gm).length, 2);
  // Words shown without what stands before them say so.
  assert.match(board, /\{added > 0 && CUT\}<mark className="o-moved-new">/);
  assert.match(src('orbit/PlainWords.jsx'), /\{at\.notes > 0 && CUT\}<WithNew text=\{fresh\}/);
  // A card he has open, or a form of his, is in the list too.
  assert.match(board, /moved\.show\(\[\.\.\.\(openId === null \? \[\] : \[openId\]\), \.\.\.drafts\.drafts\.keys\(\)\]\)/);
  assert.equal(board.match(/board=\{archiveBoard\}/g).length, 2);
});

test('the stylesheet: only tokens the dark page remaps, and class names nothing else on the page has', () => {
  const css = src('orbit/board-moved.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(css));
  const mine = new Set([...css.matchAll(/\.(o-moved[a-z-]*)/g)].map(m => m[1]));
  assert.deepEqual([...mine].sort(), ['o-moved', 'o-moved-btns', 'o-moved-fresh', 'o-moved-h', 'o-moved-line', 'o-moved-new', 'o-moved-tag']);
  for (const f of readdirSync(new URL('../src/orbit/', import.meta.url))) {
    if (['board-moved.css', 'BoardMoved.jsx', 'PlainWords.jsx', 'Board.jsx'].includes(f)) continue;
    assert.ok(!/[."' ]o-moved\b/.test(src(`orbit/${f}`)), f);
  }
});
