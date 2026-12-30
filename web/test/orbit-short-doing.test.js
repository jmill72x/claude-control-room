// A shorter Doing (src/lib/orbit/short-doing.js, src/orbit/ShortDoing.js, useShortDoing.js;
// docs/readme/a-shorter-doing.md): which cards stand in sight, in which group, and what never folds. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { arrive, comeOut, createAway, groupOf, GROUPS, headOf, keptOf, lineWords, readShown, settle, SHORT_FROM, SHORT_ON, shortView, SHOWN_KEY, SOON_DAYS, step, toggled, writeShown } from '../src/lib/orbit/short-doing.js';
import { boardView } from '../src/lib/orbit/board.js';
import { lookOf, movedIds, movedView, QUICK_MS } from '../src/lib/orbit/board-moved.js';
import { NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { localToday } from '../src/lib/due.js';
import { ShortDoing } from '../src/orbit/ShortDoing.js';
import { groupAt, useShortDoing } from '../src/orbit/useShortDoing.js';
import { keepPlace } from '../src/orbit/idNames.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const TODAY = '2031-05-13';
const item = (n, more = {}) => ({ id: `fern-${n}`, lane: 'doing', priority: 'P2', tag: 'Garden', title: `Fern ${n}`, text: `Fern ${n}. Water it.`, ...more });
const many = (n, from = 1) => Array.from({ length: n }, (_, i) => item(from + i));
const ask = (kind = 'decide') => ({ kind, what: 'Moss or slate?', why: 'The tin is bought on Friday.' });
const see = ({ moved = [], kept = [], today = TODAY } = {}) => ({ moved: new Set(moved), kept: new Set(kept), today });
const drawn = (plan, doing) => { const v = shortView(plan, doing); return [...v.groups.map(g => `${g.key}: ${g.items.map(t => t.id.slice(5)).join(' ')}`), `rest: ${v.rest.length}`]; };

test('the three groups, in their order, each card once and in the lane\'s own order, and the rest', () => {
  const doing = [item(1, { due: '2031-05-20' }), item(2, { ask: ask() }), item(3), item(4, { ask: ask('word'), due: '2031-05-14' }), item(5), item(6, { ask: ask('do') }), ...many(8, 20)];
  const plan = settle(doing, see({ moved: ['fern-5', 'fern-2'] }));
  assert.deepEqual(drawn(plan, doing), ['moved: 2 5', 'asks: 4 6', 'dated: 1', 'rest: 9']);
  assert.deepEqual(GROUPS, ['moved', 'asks', 'dated', 'p0', 'opened']);
  assert.deepEqual(GROUPS.map(k => headOf(k)), ['Moved since you last looked here', 'Asks you', 'Due within two weeks', 'P0', 'Opened here']);
  assert.equal(headOf('moved', false), 'Had moved', 'after Seen');
  assert.equal(headOf('asks', false), 'Asks you');
});

test('a date: fourteen days from today, the past as well; a fifteenth, none and a broken one are not near', () => {
  assert.equal(SOON_DAYS, 14);
  const at = due => groupOf(item(1, { due }), see());
  assert.deepEqual([at('2031-05-27'), at('2031-05-13'), at('2031-04-01')], ['dated', 'dated', 'dated']);
  assert.deepEqual([at('2031-05-28'), at(undefined), at(null), at(''), at('soon')], [null, null, null, null, null]);
});

test('what never folds: what asks him, a P0, a card he has open or was sent to', () => {
  const doing = [item(1, { ask: ask() }), item(2, { priority: 'P0' }), item(3), ...many(12, 20)];
  assert.deepEqual(drawn(settle(doing, see({ kept: ['fern-3'] })), doing), ['asks: 1', 'p0: 2', 'opened: 3', 'rest: 12']);
  // A question that is not whole asks nothing (waiting.js).
  assert.equal(groupOf(item(1, { ask: { kind: 'decide', what: ' ' } }), see()), null);
  // An id that is a number is the same card.
  assert.equal(groupOf(item(1, { id: 7 }), see({ kept: ['7'] })), 'opened');
  assert.equal(groupOf(item(1, { id: 7 }), see({ moved: ['7'] })), 'moved');
});

test('eleven cards are drawn whole, twelve are not; nor is a lane with nothing to fold', () => {
  assert.equal(SHORT_FROM, 12);
  assert.equal(settle(many(11), see()), null);
  const twelve = settle(many(12), see({ moved: ['fern-1'] }));
  assert.deepEqual(drawn(twelve, many(12)), ['moved: 1', 'rest: 11']);
  assert.equal(settle(many(12).map(t => ({ ...t, priority: 'P0' })), see()), null);
  assert.equal(SHORT_ON, true);
  assert.equal(settle(many(60), see(), false), null, 'switched off');
});

test('a device with no mark: the groups by question and date alone', () => {
  const doing = [item(1, { ask: ask() }), item(2, { due: TODAY }), ...many(12, 20)];
  assert.deepEqual(drawn(settle(doing, see()), doing), ['asks: 1', 'dated: 2', 'rest: 12']);
});

test('while he is there a card only comes out: none folds, none changes its group', () => {
  const doing = [item(1, { ask: ask() }), item(2, { due: TODAY }), item(3), ...many(12, 20)];
  const plan = settle(doing, see({ moved: ['fern-3'] }));
  // Answered, its date moved away, and Seen: all three stay where they stand.
  const later = doing.map(t => (t.id === 'fern-1' ? { ...t, ask: null } : t.id === 'fern-2' ? { ...t, due: null } : t));
  assert.equal(comeOut(plan, later, see()), plan, 'the same plan, so nothing is drawn anew');
  // The one with a date asks him now: it stays among the dates. A folded one that asks comes out.
  const asks = later.map(t => (['fern-2', 'fern-20'].includes(t.id) ? { ...t, ask: ask() } : t));
  const next = comeOut(plan, asks, see());
  assert.deepEqual(drawn(next, asks), ['moved: 3', 'asks: 1 20', 'dated: 2', 'rest: 11']);
  assert.equal(plan.has('fern-20'), false, 'the plan before is as it was');
  // At eleven cards the lane stays short until he comes again, and one drawn whole does not fold at twelve.
  assert.equal(drawn(plan, doing.slice(0, 11)).at(-1), 'rest: 8');
  assert.equal(comeOut(null, many(40), see()), null);
  // A new visit settles it anew.
  assert.deepEqual(drawn(settle(later, see()), later), ['rest: 15']);
});

test('the line says how many, and what a tap does', () => {
  assert.equal(lineWords({ rest: 44, out: 16 }, false), '44 more in Doing. Show them.');
  assert.equal(lineWords({ rest: 44, out: 16 }, true), 'Below: the other 44 in Doing. Fold them.');
  assert.equal(lineWords({ rest: 1, out: 12 }, false), '1 more in Doing. Show it.');
  assert.equal(lineWords({ rest: 1, out: 12 }, true), 'Below: the other one in Doing. Fold it.');
  assert.equal(lineWords({ rest: 60, out: 0 }, false), '60 in Doing. Show them.');
  assert.equal(lineWords({ rest: 60, out: 0 }, true), 'Below: all 60 in Doing. Fold them.');
  assert.equal(lineWords({ rest: 1, out: 0 }, true), 'Below: the one in Doing. Fold it.');
});

test('shown for the day on this device, and no longer', () => {
  const kept = new Map(), storage = () => ({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) });
  assert.equal(readShown(storage, TODAY), false);
  writeShown(storage, TODAY, true);
  assert.deepEqual([...kept], [[SHOWN_KEY, TODAY]], 'the day, and no word of the board');
  assert.equal(readShown(storage, TODAY), true);
  assert.equal(readShown(storage, '2031-05-14'), false);
  writeShown(storage, TODAY, false);
  assert.equal(kept.size, 0);
  for (const broken of [() => { throw new Error('blocked'); }, () => undefined, () => null]) {
    assert.equal(readShown(broken, TODAY), false);
    assert.doesNotThrow(() => { writeShown(broken, TODAY, true); writeShown(broken, TODAY, false); });
  }
});

// ---- over a visit ----

const at = (doing, over = {}) => ({ doing, see: see(over), whole: false, base: 1, back: null, shown: () => false, ...over });

test('he comes back: settled anew after a long time or for a new look, and not before', () => {
  const doing = [item(1, { ask: ask() }), item(2), ...many(12, 20)];
  const drawnAt = arrive(doing, see({ kept: ['fern-2'] }), { base: 1, shown: () => false });
  assert.deepEqual([[...drawnAt.plan], drawnAt.base, drawnAt.open], [[['fern-1', 'asks'], ['fern-2', 'opened']], 1, false]);
  assert.equal(step(drawnAt, at(doing)), drawnAt, 'nothing changed: the same object');
  assert.equal(step(drawnAt, at(doing, { back: { away: false } })), drawnAt, 'a short time away, the same look');
  assert.equal(step(drawnAt, at(doing, { base: 2 })), drawnAt, 'a new look alone (Seen) folds nothing under his finger');
  for (const over of [{ back: { away: true } }, { back: { away: false }, base: 2 }]) {
    const next = step(drawnAt, at(doing, { ...over, shown: () => true }));
    assert.deepEqual([[...next.plan.keys()], next.base, next.open], [['fern-1'], over.base ?? 1, true]);
  }
});

test('a device\'s first look: the mark that is set just after is that look', () => {
  const doing = many(14), first = arrive(doing, see({ moved: ['fern-3'] }), { base: null, shown: () => false });
  const next = step(first, at(doing, { base: 5, back: { away: false } }));
  assert.deepEqual([next.base, [...next.plan.keys()]], [5, ['fern-3']]);
});

test('while the rest is shown nothing moves out of it, unless a filter hides the groups; a later day brings a date out', () => {
  const doing = [item(1, { ask: ask() }), item(2), item(3, { due: '2031-05-28' }), ...many(12, 20)];
  const folded = arrive(doing, see(), { base: 1, shown: () => false }), shown = { ...folded, open: true };
  const asks = doing.map(t => (t.id === 'fern-2' ? { ...t, ask: ask() } : t));
  assert.equal(step(shown, at(asks)), shown);
  assert.ok(step(shown, at(asks, { whole: true })).plan.has('fern-2'));
  assert.ok(step(folded, at(asks)).plan.has('fern-2'));
  assert.equal(folded.plan.has('fern-3'), false);
  assert.equal(step(folded, at(doing, { today: '2031-05-14' })).plan.get('fern-3'), 'dated', 'the Board stays up past midnight');
});

test('his tap on the line: shown and folded, and what he has open comes out as it folds', () => {
  const doing = many(14), folded = arrive(doing, see(), { base: 1, shown: () => false });
  const shown = toggled(folded, { doing, see: see() });
  assert.deepEqual([shown.open, shown.plan.size, shown.base], [true, 0, 1]);
  const again = toggled(shown, { doing, see: see({ kept: ['fern-9'] }) });
  assert.deepEqual([again.open, [...again.plan]], [false, [['fern-9', 'opened']]]);
});

test('what moved comes from the line of what moved', () => {
  const T = Date.UTC(2031, 4, 13), view = movedView(lookOf([item(1), item(2)], T, T), [item(1), item(2, { priority: 'P1' }), item(3)], NO_ANSWERS, T + 3600e3);
  assert.deepEqual([...movedIds(view)], ['fern-2', 'fern-3']);
  assert.equal(movedIds(null).size, 0);
});

test('how long he was away', () => {
  let now = 1000;
  const a = createAway(QUICK_MS, () => now);
  assert.equal(a.gone(), null, 'it was never put away');
  a.hide(); now += QUICK_MS - 1; assert.deepEqual(a.gone(), { away: false }); assert.equal(a.gone(), null, 'told once');
  a.hide(); now += QUICK_MS; assert.deepEqual(a.gone(), { away: true });
  a.hide(); now -= 2 * QUICK_MS; assert.deepEqual(a.gone(), { away: true }, 'the clock was set back');
});

test('what he has something open in', () => {
  const none = { openId: null, focus: null, edits: [], answers: {} };
  assert.deepEqual([...keptOf(none)], []);
  assert.deepEqual([...keptOf({ openId: 'a', focus: 'b', edits: new Map([['c', {}]]).keys(), answers: { d: 'Moss', e: ' ', f: null } })], ['a', 'b', 'c', 'd']);
});

// ---- as it is drawn ----

test('drawn: every card of the lane is there when nothing is folded, and when the rest is shown', t => {
  const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  t.after(() => { if (was) Object.defineProperty(globalThis, 'localStorage', was); else delete globalThis.localStorage; });
  const doing = [item(1, { ask: ask() }), item(2, { due: TODAY }), ...many(12, 20)];
  const card = c => createElement('article', { key: c.id }, c.title);
  const html = (short, props = {}) => renderToStaticMarkup(createElement(ShortDoing, { short: { toggle() {}, shifted: false, ...short }, doing, card, news: true, ...props }));
  const order = h => [...h.matchAll(/<h4[^>]*>([^<]*)<|<article>Fern (\d+)<|<span>([^<]*)</g)].map(m => m[1] ?? m[2] ?? m[3]).join(' / ');
  const plan = settle(doing, see()), ids = doing.map(c => c.id.slice(5));
  assert.equal(order(html({ plan: null, open: false })), ids.join(' / '));
  assert.equal(order(html({ plan, open: false })), 'Asks you / 1 / Due within two weeks / 2 / 12 more in Doing. Show them.');
  assert.equal(order(html({ plan, open: true })), `Asks you / 1 / Due within two weeks / 2 / Below: the other 12 in Doing. Fold them. / ${ids.slice(2).join(' / ')}`);
  assert.match(html({ plan, open: true }), /aria-expanded="true"/);
  assert.match(html({ plan, open: false, shifted: true }), /aria-expanded="false" aria-disabled="true"/);
  assert.doesNotMatch(html({ plan, open: true }), /<div/, 'one flat list: a card that changes sides is moved, not drawn anew');
  assert.match(html({ plan: settle(doing, see({ moved: ['fern-1'] })), open: false }, { news: false }), />Had moved</);

  // The hook as the Board comes up, over a device's own storage.
  const kept = new Map(), storage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: k => kept.delete(k) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const comesUp = (over = {}) => { let got; renderToStaticMarkup(createElement(() => { got = useShortDoing({ loaded: true, doing, whole: false, moved: new Set(['fern-21']), base: 1, kept: new Set(), ...over }); return null; })); return got; };
  assert.deepEqual([[...comesUp().plan.keys()].includes('fern-21'), comesUp().open], [true, false]);
  assert.equal(comesUp({ whole: true }).plan, null);
  assert.equal(comesUp({ loaded: false }).plan, null);
  comesUp().toggle();
  assert.deepEqual([...kept], [[SHOWN_KEY, localToday()]]);
  assert.equal(comesUp().open, true, 'remembered');
  comesUp().toggle();
  assert.deepEqual([[...kept], comesUp().open], [[], false]);
});

test('his place: the first card in sight, or the next one when that has gone with the change', t => {
  const were = ['document', 'window', 'requestAnimationFrame'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => { for (const [k, d] of were) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  const el = top => ({ top, isConnected: true, getBoundingClientRect() { return this.isConnected ? { top: this.top, height: 40 } : { top: 0, height: 0 }; } });
  const run = change => {
    const cards = [el(-300), el(120), el(200), el(280)], by = [];
    globalThis.document = { scrollingElement: { style: {} }, querySelector: () => null, querySelectorAll: s => (s === '.o-card' ? cards : []) };
    globalThis.window = { innerHeight: 800, scrollBy: o => by.push(o.top) };
    globalThis.requestAnimationFrame = () => 0;
    keepPlace(() => change(cards));
    return by;
  };
  assert.deepEqual(run(c => { c[1].top = 150; c[2].top = 260; }), [30], 'the first one in sight');
  assert.deepEqual(run(c => { c[1].isConnected = false; c[2].top = 140; c[3].top = 220; }), [-60], 'it went: the next one');
  assert.deepEqual(run(c => { for (const x of c) x.isConnected = false; }), [], 'none is left: no scroll by a false amount');
});

test('his place as the lane is settled: every way a card can move, and what is held', t => {
  const were = ['document', 'window', 'requestAnimationFrame', 'Node'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => { for (const [k, d] of were) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  // A page of 40 px rows, from the top: `M:` a heading, `|` the line, `a` a card, `a*` the open one, `a*6` six rows high, `/` where the
  // next lane begins. `from` is the first row on the screen, which shows four. It gives by how many rows the page was scrolled, or null.
  const run = (before, after, { from = 0, group = groupAt } = {}) => {
    let by = null, page;
    const lay = text => { page = new Map(); let row = 0, lane = 'doing'; for (const [, name, open, high] of text.matchAll(/([a-z]|[A-Z]:|[|/])(\*?)(\d*)/g)) { if (name === '/') lane = 'ideas'; else { page.set(name, { row, high: Number(high || 1), lane, open: open !== '' }); row += Number(high || 1); } } };
    const els = new Map(), one = name => els.get(name) ?? els.set(name, make(name)).get(name);
    const make = name => ({
      get isConnected() { return page.has(name); },
      getBoundingClientRect() { const at = page.get(name); return at ? { top: (at.row - from) * 40, height: at.high * 40 } : { top: 0, height: 0 }; },
      compareDocumentPosition(other) { return other.getBoundingClientRect().top > this.getBoundingClientRect().top ? 4 : 2; },
      matches: s => (s === '.o-doing-h' && name.endsWith(':')),
      closest: s => (s === '.o-doing' ? (page.get(name)?.lane === 'doing' ? { querySelectorAll: q => heads(q) } : null) : s === '.o-card-open' && page.get(name)?.open ? {} : null)
    });
    const heads = q => (q === '.o-doing-h, .o-doing-more' ? [...page.keys()].filter(n => /[:|]/.test(n)).map(one) : []);
    lay(before);
    const cards = pick => [...page].filter(([n, at]) => /[a-z]/.test(n) && pick(at)).map(([n]) => one(n));
    globalThis.Node = { DOCUMENT_POSITION_FOLLOWING: 4 };
    globalThis.document = { scrollingElement: { style: {} }, querySelector: () => null, querySelectorAll: s => (s === '.o-card' ? cards(() => true) : s === '.o-card-open' ? cards(at => at.open) : heads(s)) };
    globalThis.window = { innerHeight: 4 * 40, scrollBy: o => { by = o.top / 40; } };
    globalThis.requestAnimationFrame = () => 0;
    keepPlace(() => lay(after), ...(group === null ? [] : [group]));
    return by;
  };
  // [what happens, the page before, the page after, the first row on the screen, by how much it is scrolled]
  for (const [what, before, after, from, want] of [
    // The first card in sight, a, is not open.
    ['it stays, and one above it goes', 'M: z A: a b | c d', 'A: a b | z c d', 3, -2],
    ['it stays, and others come above it', 'A: a b | c d', 'M: c d A: a b |', 1, 3],
    ['to another group above the line: the next that stays is held', 'M: a A: b c P: d | e', 'A: b c P: a d | e', 1, -2],
    ['up to another group, and the one after it in sight is where it was', 'A: b c d P: a e | f', 'M: a A: b c d P: e | f', 5, 1],
    ['down across the line', 'M: a A: b c | d e f g', 'A: b c | d e a f g', 1, -2],
    ['up across the line', 'A: x y | a b c d', 'A: x a y | b c d', 4, null],
    ['folded away', 'M: a A: b c |', 'A: b c |', 1, -2],
    ['the only ones in sight all go elsewhere: no scroll', 'M: a b c d A: e | f', 'A: e | a b c d f', 1, null],
    ['its heading is new, the card with it', 'A: a b c |', 'P: a A: b c |', 1, 1],
    // The lane has no groups before, or none after: a card that was or will be under the line is held.
    ['from under the line to a whole lane', 'A: x y | a b c d', 'x a b y c d', 4, -3],
    ['from a group to a whole lane', 'M: a A: b c | d e', 'b d c e a', 1, null],
    ['from a group to a whole lane, one of the rest in sight', 'M: a | b c d', 'b c a d', 1, -3],
    ['from a whole lane to under the line', 'a b c d', 'A: d | a b c', 0, 3],
    ['from a whole lane to a group', 'a b c d', 'A: d P: a | b c', 0, 4],
    // Another lane, below on a phone: held as ever, whatever goes in Doing, the line and the headings too.
    ['a card of Ideas, and the line goes', 'A: x y | z / a b', 'x y z / a b', 5, -2],
    ['a card of Ideas, and the line goes while the headings stay', 'A: x | z / a b', 'A: x z / a b', 4, -1],
    ['a card of Ideas, and the line comes', 'x y z / a b', 'A: x | z / a b', 3, 1],
    // The card he has open, wherever it goes.
    ['open: to another group', 'M: a* A: b c | d', 'A: b c O: a* | d', 1, 3],
    ['open: down across the line', 'M: a* A: b | c d', 'A: b | c a* d', 1, 3],
    ['open: up across the line', 'A: x | y z w a* b', 'A: x O: a* | y z w b', 5, -3],
    ['open: only its notes in sight', 'A: x | y a*9 b', 'A: x O: a*9 | y b', 6, -1],
    ['open: only its top in sight, below a card that stays', 'A: x P: b c d | e a*9 f', 'A: x P: b c d O: a*9 | e f', 5, -1],
    ['open: out of sight, so the first in sight is held', 'M: a* z A: b c d e | f', 'A: b c d e O: a* | f z', 4, -3],
    ['open: it ends where the screen begins, so it is out of sight', 'M: a* A: b c d e | f', 'A: b c d e O: a* | f', 2, -2],
    ['two open, one in the box above the lanes: the one that fills more of the screen', 'q*3 M: a*9 A: b |', 'q*3 A: b O: a*9 |', 2, 2],
    ['and the other way round', 'q*9 M: a*3 A: b |', 'q*9 A: b O: a*3 |', 7, null],
    ['open in Ideas', 'M: z A: b | c / a*9', 'A: b | z c / a*9', 9, -1]
  ]) assert.equal(run(before, after, { from }), want, what);
  // Who names no groups (names, files, what moved) has it as it always was: the first in sight, wherever it goes.
  assert.equal(run('M: a A: b c P: d | e', 'A: b c P: a d | e', { from: 1, group: null }), 3);
  assert.equal(run('A: x | y a*9 b', 'A: x O: a*9 | y b', { from: 6, group: null }), null);
  assert.deepEqual(['orbit/useBoardMoved.js', 'orbit/paperNames.js', 'orbit/idNames.js', 'orbit/useShortDoing.js'].filter(f => /groupAt|o-doing/.test(src(f))), ['orbit/useShortDoing.js']);
});

test('his place as the lane is settled: what stands behind the pinned tabs is not in sight', t => {
  const were = ['document', 'window', 'requestAnimationFrame'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  t.after(() => { for (const [k, d] of were) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; } });
  const box = (top, height, open) => ({ top, height, isConnected: true, getBoundingClientRect() { return { top: this.top, height: this.height, bottom: this.top + this.height }; }, closest: s => (s === '.o-card-open' && open ? {} : null) });
  // The open card a ends at `ends`, with its buttons as its last 30 px. b and c stand below it. As the lane is settled a goes
  // up by 400 px, and b and c stay where they are. What was scrolled, in px. `tabs`: how far down the pinned tabs reach.
  const run = ({ ends, tabs, rest = true, groups = () => 'one group' }) => {
    const a = box(ends - 340, 340, true), buttons = box(ends - 30, 30, true), others = rest ? [box(90, 100, false), box(200, 100, false)] : [], by = [];
    globalThis.document = {
      scrollingElement: { style: {} },
      querySelector: s => (s === '.o-tabs-stuck' && tabs !== null ? box(0, tabs, false) : null),
      querySelectorAll: s => (s === '.o-card-open' ? [a] : s === '.o-card' ? [a, ...others] : s.startsWith('.o-card-owner') ? [buttons] : [])
    };
    globalThis.window = { innerHeight: 800, scrollBy: o => by.push(o.top) };
    globalThis.requestAnimationFrame = () => 0;
    keepPlace(() => { a.top -= 400; buttons.top -= 400; }, groups);
    return by;
  };
  assert.deepEqual(run({ ends: 40, tabs: 60 }), [], 'all that is left of it is behind the tabs: what he reads below them stays');
  assert.deepEqual(run({ ends: 60, tabs: 60 }), [], 'to the last pixel');
  assert.deepEqual(run({ ends: 40, tabs: 60, rest: false }), [], 'nor its buttons, with nothing else there');
  assert.deepEqual(run({ ends: 65, tabs: 60 }), [-400], 'a part of it shows below them: held, as any open card in sight');
  assert.deepEqual(run({ ends: 40, tabs: null }), [-400], 'no tabs are pinned: that part is in sight');
  // Who names no groups measures from the top of the window, as before.
  assert.deepEqual(run({ ends: 40, tabs: 60, groups: null }), [-400]);
});

test('on the page: settled before the first draw, whole under any filter, and every card still in the view', () => {
  const board = src('orbit/Board.jsx');
  assert.match(board, /whole: filters\.owner !== null \|\| filters\.priority !== null \|\| moved\.only !== null,/);
  assert.match(board, /doing: items\.filter\(t => t\.lane === 'doing'\)/, 'the lane, not what a filter left of it');
  // Open, opened by its address (a link, a notification, Find, Calendar), its Edit text form, a typed answer.
  assert.match(board, /kept: keptOf\(\{ openId, focus: archived \? null : focus, edits: drafts\.drafts\.keys\(\), answers: answers\?\.state\.drafts \?\? \{\} \}\)/);
  assert.match(board, /moved: moved\.ids, base: moved\.base,/);
  const hook = src('orbit/useBoardMoved.js');
  assert.match(hook, /const news = useMemo\(\(\) => movedIds\(next\), \[next\]\);/);
  assert.match(hook, /ids: news, base: mark\?\.base\.at \?\? null,/);
  assert.match(board, /\{focus && \(\n {8}<section aria-labelledby="o-focus"/, 'and the box above the lanes shows it as before');
  assert.match(board, /<ShortDoing short=\{short\} doing=\{view\.doing\}/);
  assert.equal(boardView(many(60)).doing.length, 60);
  assert.equal(boardView(many(60), { priority: 'P2' }).doing.length, 60);
});

test('on the page: the place is kept, taps rest a moment, and what rests is dim', () => {
  const board = src('orbit/Board.jsx'), hook = src('orbit/useShortDoing.js'), lane = src('orbit/ShortDoing.js');
  const css = src('orbit/short-doing.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(hook, /keepPlace\(\(\) => \{ setBack\(null\); setDrawn\(next\); \}, groupAt\)/);
  assert.match(hook, /const next = drawn === null \? null : step\(drawn, \{ doing, see, whole, base, back, shown \}\);/);
  assert.match(hook, /useLayoutEffect\(\(\) => \{\n {4}if \(drawn === null \|\| \(back === null && next === drawn\)\) return undefined;/);
  assert.match(hook, /const toggle = \(\) => \{ writeShown\(storage, today, !open\); setDrawn\(toggled\(drawn, \{ doing, see \}\)\); \};/);
  assert.match(hook, /\n {2}const today = localToday\(\);\n/, 'the day at each draw, not the one it came up on');
  assert.match(hook, /const seen = \(\) => \{ if \(document\.visibilityState === 'visible'\) setBack\(away\.gone\(\)\); else away\.hide\(\); \};\n {4}document\.addEventListener\('visibilitychange', seen\);/);
  assert.match(board, /\{\(shifted \|\| short\.shifted\) && <span className="o-moved-fresh" hidden \/>\}/);
  assert.match(lane, /ref: place\.row, className: 'o-fold-toggle o-doing-more', 'aria-expanded': open, 'aria-disabled': shifted \|\| place\.held \|\| undefined,/);
  assert.match(lane, /if \(!shifted && place\.free\(\)\) toggle\(\);/);
  assert.match(css, /\.o-doing \.o-doing-more\[aria-disabled='true'\],/);
  assert.match(src('orbit/board-moved.css'), /body:has\(\.o-moved-fresh\) \.o-doing button:not\(\.o-doing-more\) \{ opacity: 0\.6; \}/);
  assert.match(css, /\.o-board \.o-doing \.o-doing-more\.o-fold-toggle \{ pointer-events: auto; \}/);
  assert.match(css, /:is\(:has\(\.o-here-moved\), :has\(> \.o-plain-moved\)\) button \{ opacity: 0\.6; \}/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own tokens');
  // The two buttons of the fold on the Overview that rested without a sign of it.
  assert.match(src('orbit/ready.css'), /\.o-ready \.o-btn\[aria-disabled='true'\] \{ opacity: 0\.55; \}/);
  assert.match(src('orbit/unopened.css'), /\.o-unopened\[aria-disabled='true'\] \{ opacity: 0\.6; \}/);
});

test('nothing of it is sent, and only the day is kept', () => {
  for (const f of ['lib/orbit/short-doing.js', 'orbit/useShortDoing.js', 'orbit/ShortDoing.js']) assert.doesNotMatch(src(f), /fetch\(|sendBeacon|\/api\/|console\.|innerHTML/, f);
});
