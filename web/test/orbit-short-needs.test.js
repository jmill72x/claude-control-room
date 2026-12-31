// Needs you opens on three (src/lib/orbit/short-needs.js, src/orbit/ShortNeeds.js, useShortNeeds.js;
// docs/readme/needs-you-opens-on-three.md): which cards a phone starts on, what never folds, and the line under
// them. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement, useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { waitingCards, waitingView, WAIT_SHOWN } from '../src/lib/orbit/waiting.js';
import { placeFilter, restLine, settleStart, WHOLE } from '../src/lib/orbit/places.js';
import { alike, ARRIVE_MS, arrive, cameOver, choose, inOrder, modeOf, mustOf, NEEDS_KEY, NEEDS_SHOWN, readShown, SHORT_ON, shortView, step, writeShown } from '../src/lib/orbit/short-needs.js';
import { RestLine } from '../src/orbit/ShortNeeds.js';
import { ShowIt } from '../src/orbit/ShowIt.js';
import { hold, onCard, slotAt, toWhole, useElseRest, useShortNeeds, useTurnRest } from '../src/orbit/useShortNeeds.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const TODAY = '2031-05-13', NOW = new Date(2031, 4, 13, 15, 0).getTime();
const ROSTER = { agents: [{ key: 'juniper', name: 'Juniper Vale' }], tagOwners: { Garden: 'juniper' } };
const env = repos => ({ data: { configured: true, repos }, status: 'ok' });
const made = n => new Date(Date.UTC(2031, 0, 1 + n)).toISOString();
const item = (id, where = 'here', more = {}, ask = {}) => ({ id, text: `Fern ${id}.`, lane: 'idea', tag: 'Garden', priority: 'P2', createdAt: made(50), ask: { what: 'Moss or slate?', kind: 'decide', where, ...ask }, ...more });
const many = (n, where, from = 0) => Array.from({ length: n }, (_, i) => item(`${where}${i}`, where, { createdAt: made(from + i) }));
const cardsOf = (items, more = {}) => waitingCards({ items, today: TODAY, roster: ROSTER, toPushEnv: env([]), now: NOW, ...more });
const alert = { text: 'The pump is not running', kind: 'service', key: 'service:launchd:Pump', since: NOW - 600e3 };

// The panel of a phone, as Waiting.jsx makes it: `was` what stood there before, null as he comes.
function panel(cards, { was = null, start = 'here', shown = false, open = null, unsent = [], typed = [], answered = [], all = false, pressed = false } = {}) {
  const filter = start === 'here' ? placeFilter('here') : null;
  const viewOf = more => waitingView(cards, { filter, all, unsent, start: true, ...more });
  const full = viewOf(), list = viewOf({ all: true }).shown;
  const see = { list, above: full.elsewhere.length, must: mustOf({ open, unsent, typed }), answered: new Set(answered), full, pressed };
  const drawn = was === null ? arrive(modeOf({ start, filter }), see, () => shown) : step(was, see);
  return { drawn, full, view: shortView(drawn, full, list, viewOf({ filter: null, all: true }).shown) };
}
const ids = view => view.shown.map(c => c.itemId ?? c.key);
const above = view => view.elsewhere.map(c => c.itemId ?? c.key);

test('thirty asks: three cards, a date within a week first and then the oldest, and one line that counts the rest by place', () => {
  const items = [...many(20, 'here', 10), item('soon', 'here', { due: '2031-05-18' }), item('far', 'here', { due: '2031-05-21' }), ...many(4, 'web'), ...many(3, 'mini'), item('pi0', 'pi')];
  assert.equal(items.length, 30);
  const { view, full } = panel(cardsOf(items));
  assert.deepEqual(ids(view), ['soon', 'here0', 'here1']);
  assert.equal(view.rest, '19 more to answer here, 4 on a website, 3 at the mini, 1 at the Pi. Show more.');
  assert.deepEqual([view.start, view.more, view.fewer, view.total, view.empty], [null, 0, false, 30, null]);
  assert.deepEqual([full.shown.length, full.rest], [WAIT_SHOWN, undefined]);
  assert.deepEqual([NEEDS_SHOWN, SHORT_ON], [3, true]);
});

test('Show more draws the very list of before, and so does a day on which he has tapped it', () => {
  const cards = cardsOf([...many(12, 'here'), ...many(3, 'mini')]);
  const first = panel(cards);
  const tapped = panel(cards, { was: { ...first.drawn, open: true } });
  assert.equal(tapped.view, tapped.full);
  assert.equal(tapped.view.start.line, '3 wait at the mini.');
  const later = panel(cards, { shown: true });
  assert.equal(later.view, later.full);
});

test('what may not be out of sight is not: over three when there are more, and then nothing beside them', () => {
  const ok = { who: 'Juniper Vale', run: null, tool: 'Bash', since: NOW - 60e3, cardSince: NOW - 60e3, row: null, chat: true };
  const rest = many(9, 'here');
  const each = {
    p0: [item('p0', 'here', { priority: 'P0' })], today: [item('today', 'here', { due: TODAY })], late: [item('late', 'here', { due: '2031-05-02' })], word: [item('word', 'here', {}, { kind: 'word' })]
  };
  for (const [id, one] of Object.entries(each)) {
    // The newest and the last on the board, and still the first card.
    assert.deepEqual(ids(panel(cardsOf([...rest, ...one])).view), [id, 'here0', 'here1'], id);
    const elsewhere = panel(cardsOf([...rest, { ...one[0], ask: { ...one[0].ask, where: 'mini' } }])).view;
    assert.deepEqual([above(elsewhere), ids(elsewhere)], [[id], ['here0', 'here1']], `${id}, of another place`);
  }
  const reminded = panel(cardsOf([...rest, item('bell', 'here')], { reminded: new Map([['bell', { at: NOW - 60e3 }]]) })).view;
  assert.equal(ids(reminded)[0], 'bell', 'a reminder that has come');
  const five = Array.from({ length: 5 }, (_, i) => item(`top${i}`, 'here', { priority: 'P0' }));
  assert.deepEqual(ids(panel(cardsOf([...rest, ...five])).view), ['top0', 'top1', 'top2', 'top3', 'top4']);
  // An approval card, an alert and a repair have no place: they stand above, and count among the three.
  const cards = { ...cardsOf(rest, { alerts: [alert], approvalWaits: [ok] }), heals: [{ key: 'heal:x', group: 'heals' }] };
  const busy = panel(cards).view;
  assert.deepEqual([busy.elsewhere.length, ids(busy)], [3, []]);
  assert.equal(busy.rest, '9 more to answer here. Show more.');
  assert.deepEqual(ids(panel(cardsOf(rest), { unsent: ['here7'] }).view), ['here7', 'here0', 'here1'], 'an answer that did not go');
  assert.deepEqual(ids(panel(cardsOf(rest), { open: 'item:here8' }).view), ['here8', 'here0', 'here1'], 'the card he has open');
  assert.deepEqual(ids(panel(cardsOf(rest), { typed: ['here6'] }).view), ['here6', 'here0', 'here1'], 'words of his in its box');
});

test('nothing that is in sight today by rule is missing in the short start, whatever the board holds', () => {
  const whens = [undefined, '2031-05-01', TODAY, '2031-05-15', '2031-08-01'];
  let n = 0;
  const items = ['here', 'mini', 'web', null].flatMap(where => ['P0', 'P1', 'P3'].flatMap(priority => whens.map(due => item(`k${n += 1}`, where, { priority, due, createdAt: n % 3 ? made(n) : null }, n % 7 ? {} : { kind: 'word' }))));
  const busy = cardsOf([...many(12, 'here'), ...items], { alerts: [alert] });
  // (Of the whole list the first nine may none of them fold, and then it is as it was.)
  const calm = cardsOf([...many(12, 'here'), ...items.filter(t => t.priority !== 'P0' && t.ask.kind !== 'word' && !(t.due <= TODAY))]);
  for (const [start, cards] of [['here', busy], [WHOLE, calm], ['here', calm]]) {
    const { view, full } = panel(cards, { start, unsent: ['k5'] });
    assert.ok(view.rest, `${start}: ${ids(full)}`);
    const drawn = new Set([...view.elsewhere, ...view.shown].map(c => c.key));
    const ruled = mustOf({ open: null, unsent: ['k5'], typed: [] });
    for (const c of [...full.elsewhere, ...full.shown]) if (ruled(c)) assert.ok(drawn.has(c.key), `${start}: ${c.key}`);
    const counted = [...view.rest.matchAll(/\d+/g)].reduce((sum, [d]) => sum + Number(d), 0);
    assert.equal(counted + drawn.size, view.total, `${start}: every card is drawn or counted, once`);
  }
});

test('fewer than four, or nothing to fold: the start as it was, to the letter', () => {
  for (const items of [many(3, 'here'), [...many(2, 'here'), item('p0', 'mini', { priority: 'P0' })], [...many(3, 'here'), ...many(20, 'mini')], [item('a', 'here'), ...many(9, 'web')]]) {
    const { view, full, drawn } = panel(cardsOf(items));
    assert.equal(view, full);
    assert.equal(drawn.plan, null);
  }
  const four = panel(cardsOf(many(4, 'here'))).view;
  assert.deepEqual([four.shown.length, four.rest], [3, '1 more to answer here. Show more.']);
});

test('only the start of a phone or a tablet: a Mac, a pick, a tile, Show all and a device it can\'t tell are as they were', () => {
  const here = placeFilter('here');
  assert.equal(modeOf({ start: 'here', filter: here }), 'here');
  assert.equal(modeOf({ start: WHOLE, filter: null }), WHOLE);
  for (const state of [{ start: 'mini', filter: placeFilter('mini') }, { start: null, filter: here }, { start: null, filter: null }, { start: null, filter: 'due' }, { filter: null }, { start: 'here', filter: null }]) assert.equal(modeOf(state), null, JSON.stringify(state));
});

test('a phone with nothing to answer here starts on the whole list, as short; a Mac\'s start ends as before', () => {
  const s0 = { filter: null, open: null, all: false, start: 'here' };
  const cards = cardsOf([...many(6, 'mini', 20), ...many(3, 'web', 3), item('soon', 'pi', { due: '2031-05-15' })]);
  const places = waitingView(cards).places;
  const s1 = settleStart(s0, places);
  assert.deepEqual(s1, { ...s0, start: WHOLE });
  assert.equal(settleStart(s1, waitingView(cardsOf(many(2, 'here'))).places), s1, 'one that comes in later takes the list away from nobody');
  assert.equal(settleStart({ ...s0, start: 'mini' }, []).start, null);
  const { view, full } = panel(cards, { start: WHOLE });
  assert.deepEqual([full.shown.length, full.start], [WAIT_SHOWN, null]);
  assert.deepEqual(ids(view), ['soon', 'web0', 'web1']);
  assert.equal(view.rest, '6 more at the mini, 1 on a website. Show more.');
});

test('the order: what can\'t wait, a date in the next seven days, the oldest item, one he has answered, then a draft and a repo', () => {
  const items = [item('new', 'here', { createdAt: made(90), priority: 'P1' }), item('old', 'here', { createdAt: made(2), priority: 'P3' }), item('unknown', 'here', { createdAt: null }), item('done', 'here', { createdAt: made(1) }),
    item('late', 'here', { due: '2031-05-19', createdAt: made(3) }), item('early', 'here', { due: '2031-05-15' }), item('p0', 'here', { priority: 'P0', createdAt: made(99) })];
  const cards = { ...cardsOf(items, { toPushEnv: env([{ name: 'fernery', state: 'ok', upstream: true, ahead: 1, branch: 'main' }]) }), posts: [{ key: 'post:1', group: 'posts', itemId: null }] };
  const list = waitingView(cards, { all: true }).shown;
  const see = { must: mustOf({ open: null, unsent: [], typed: [] }), answered: new Set(['done']) };
  assert.deepEqual(inOrder(list, see).map(c => c.itemId ?? c.key), ['p0', 'early', 'late', 'unknown', 'old', 'new', 'done', 'post:1', 'repo:fernery']);
});

test('a question he dropped takes no place and is in no count; one that stands there stays until it goes', () => {
  const cards = cardsOf(many(6, 'here'));
  const drop = { ...cards, decide: cards.decide.map(c => (c.itemId === 'here0' ? { ...c, dropped: true } : c)) };
  const { view } = panel(drop);
  assert.deepEqual([ids(view), view.rest], [['here1', 'here2', 'here3'], '2 more to answer here. Show more.']);
  const stays = panel(drop, { was: panel(cards).drawn }).view;
  assert.deepEqual([ids(stays), stays.rest], [['here0', 'here1', 'here2'], '3 more to answer here. Show more.']);
});

test('while he is there: no card goes or changes places, a new one that can\'t wait comes last, and a place left free is filled at the end', () => {
  const items = many(8, 'here');
  const first = panel(cardsOf(items)).drawn;
  assert.deepEqual(first.plan, ['item:here0', 'item:here1', 'item:here2']);
  assert.equal(panel(cardsOf(items), { was: first }).drawn, first, 'nothing new: the same object, so no second draw');
  // A date near by now on a folded card, and one that is answered.
  const dated = items.map(t => (t.id === 'here6' ? { ...t, due: '2031-05-16' } : t));
  assert.equal(panel(cardsOf(dated), { was: first, answered: ['here0'] }).drawn, first);
  const urgent = panel(cardsOf([...items, item('p0', 'here', { priority: 'P0' })]), { was: first });
  assert.deepEqual(ids(urgent.view), ['here0', 'here1', 'here2', 'p0']);
  const gone = panel(cardsOf(items.filter(t => t.id !== 'here1')), { was: first });
  assert.deepEqual(ids(gone.view), ['here0', 'here2', 'here3']);
  // A start that was whole as he came stays whole when a fourth comes in, and the shown list is left alone.
  const whole = panel(cardsOf(many(3, 'here'))).drawn;
  assert.equal(panel(cardsOf(items), { was: whole }).drawn, whole);
  const open = { ...first, open: true };
  assert.equal(panel(cardsOf(items.slice(4)), { was: open }).drawn, open);
  assert.deepEqual(choose(['item:gone'], { list: [], above: 0, must: () => false, answered: new Set() }), []);
  assert.deepEqual([alike(first, { ...first, plan: [...first.plan] }), alike(first, { ...first, plan: first.plan.slice(1) }), alike(first, open), alike(first, { ...first, mode: WHOLE }), alike(open, { ...open, plan: null }), alike(first, { ...first, plan: null })], [true, false, false, false, true, false]);
});

test('the last folded card goes while he is there: the cards stay in their order, with no line over them, until he comes again', () => {
  // By priority the list has them the other way round: that is the start as it was.
  const three = [item('low', 'here', { createdAt: made(1), priority: 'P3' }), item('mid', 'here', { createdAt: made(2), priority: 'P2' }), item('high', 'here', { createdAt: made(3), priority: 'P1' })];
  const four = cardsOf([...three, item('last', 'here', { createdAt: made(4) })]), left = cardsOf(three);
  const first = panel(four);
  assert.deepEqual([ids(first.view), first.view.rest], [['low', 'mid', 'high'], '1 more to answer here. Show more.']);
  const few = panel(left, { was: first.drawn });
  assert.deepEqual(ids(few.full), ['high', 'mid', 'low']);
  assert.ok(few.full.start, 'and it has a line over the list');
  assert.equal(few.drawn, first.drawn);
  assert.deepEqual([ids(few.view), few.view.start, few.view.rest, few.view.none], [['low', 'mid', 'high'], null, '', true]);
  const again = panel(left);
  assert.equal(again.view, again.full, 'the next time he comes: the start as it was');
  // What waits elsewhere is still said, and the tap shows it: the start as it was would draw the same three.
  const web = panel(cardsOf([...three, ...many(4, 'web')]), { was: first.drawn }).view;
  assert.deepEqual([ids(web), web.rest, web.none], [['low', 'mid', 'high'], '4 more on a website. Show more.', true]);
  assert.equal(first.view.none, false);
  const jsx = src('orbit/Waiting.jsx');
  assert.match(jsx, /<RestLine words=\{view\.rest\} short=\{\{ \.\.\.short, show: view\.none \? showAll : short\.show, /);
  // And one that comes in after that is in its line again.
  assert.equal(panel(cardsOf([...three, item('new', 'here')]), { was: few.drawn }).view.rest, '1 more to answer here. Show more.');
});

test('the line: what can be answered here first, then the most, with "more" said once', () => {
  const at = (n, place) => Array.from({ length: n }, () => ({ place, group: 'decide' }));
  const of = (n, group) => Array.from({ length: n }, () => ({ group }));
  assert.equal(restLine([...at(5, 'web'), ...at(17, 'here'), ...at(1, 'pi'), ...at(6, 'mini')]), '17 more to answer here, 6 at the mini, 5 on a website, 1 at the Pi. Show more.');
  assert.equal(restLine([...at(1, 'here'), ...at(4, 'none'), ...of(2, 'posts'), ...of(1, 'push')]), '1 more to answer here, 4 with no place set, 2 drafts, 1 repo to push. Show more.');
  assert.equal(restLine(of(1, 'posts')), '1 more draft. Show more.');
  assert.equal(restLine([...of(2, 'push'), ...of(1, 'posts')]), '2 more repos to push, 1 draft. Show more.');
});

test('the day it was shown is all that is kept, on this device, and a storage that throws is no fault', () => {
  const kept = new Map(), storage = () => ({ getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  assert.equal(readShown(storage, TODAY), false);
  writeShown(storage, TODAY);
  assert.deepEqual([...kept], [[NEEDS_KEY, TODAY]]);
  assert.deepEqual([readShown(storage, TODAY), readShown(storage, '2031-05-14')], [true, false]);
  const bad = () => { throw new Error('blocked'); };
  writeShown(bad, TODAY);
  assert.deepEqual([readShown(bad, TODAY), readShown(() => undefined, TODAY)], [false, false]);
  for (const f of ['lib/orbit/short-needs.js', 'orbit/useShortNeeds.js', 'orbit/ShortNeeds.js']) assert.doesNotMatch(src(f), /fetch\(|sendBeacon|\/api\/|console\.|innerHTML|userAgent/, f);
});

test('the line is one button with its words, dim and deaf while cards move', () => {
  const html = short => renderToStaticMarkup(createElement(RestLine, { words: '9 more to answer here. Show more.', short }));
  assert.match(html({ show() {}, shifted: false }), /^<button type="button" class="o-fold-toggle o-needs-more" aria-expanded="false"><svg [^>]*aria-hidden="true"[^>]*>.*<\/svg><span>9 more to answer here\. Show more\.<\/span><\/button>$/);
  assert.match(html({ show() {}, shifted: true }), /aria-disabled="true"/);
  assert.match(src('orbit/ShortNeeds.js'), /onClick: \(\) => \{ if \(!shifted && place\.free\(\)\) show\(\); \}/);
  const css = src('orbit/short-needs.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.o-wait \.o-needs-more\.o-fold-toggle \{ pointer-events: auto; \}/);
  assert.match(css, /\.o-wait \.o-needs-more\[aria-disabled='true'\] \{ opacity: 0\.6; \}/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own tokens');
});

test('where a card stands: its number in its list, and an open one is held wherever it goes', () => {
  const children = [], parentElement = { children };
  const make = open => { const c = { parentElement, matches: () => open }; children.push(c); return { closest: s => (s === '.o-wait .o-wcard' ? c : null) }; };
  const marks = [make(false), make(false), make(true)];
  assert.deepEqual(marks.map(slotAt), [0, 1, 'open']);
  assert.equal(slotAt({ closest: () => null }), null);
});

test('a dropped card alone never makes the line: with nothing left to count, the start is as before', () => {
  const cards = cardsOf(many(4, 'here'));
  const drop = { ...cards, decide: cards.decide.map(c => (c.itemId === 'here3' ? { ...c, dropped: true } : c)) };
  const { view, full, drawn } = panel(drop);
  assert.equal(drawn.plan, null);
  assert.equal(view, full);
  assert.deepEqual([ids(view), view.rest], [['here0', 'here1', 'here2', 'here3'], undefined]);
  // Dropped while he is there: the line goes with its last card.
  const later = panel(drop, { was: panel(cards).drawn });
  assert.deepEqual([ids(later.view), later.view.rest], [['here0', 'here1', 'here2', 'here3'], '']);
});

test('a phone with nothing to answer here: a new approval goes first, an alert last, and neither under his finger', () => {
  const ok = (who, ago) => ({ who, run: null, tool: 'Bash', since: NOW - ago, cardSince: NOW - ago, row: null, chat: true });
  const items = many(8, 'mini'), at = more => cardsOf(items, more);
  const was = panel(at({}), { start: WHOLE }).drawn;
  const three = ['item:mini0', 'item:mini1', 'item:mini2'];
  assert.deepEqual(was.plan, three);
  const one = at({ approvalWaits: [ok('Juniper Vale', 60e3)] });
  const first = panel(one, { was, start: WHOLE });
  const okKey = first.full.shown[0].key;
  assert.equal(first.full.shown[0].approval, true, 'where the start as it was has it');
  assert.deepEqual(first.drawn.plan, [okKey, ...three]);
  assert.equal(panel(one, { was: first.drawn, start: WHOLE }).drawn, first.drawn, 'and it stays there');
  assert.deepEqual([first.drawn.top, first.view.top, cameOver(was, first.drawn)], [[okKey], 1, 1], 'in a row of its own');
  // A second one goes over the first, so nothing that stands there has to move.
  const both = panel(at({ approvalWaits: [ok('Juniper Vale', 60e3), ok('Tansy Reed', 5e3)] }), { was: first.drawn, start: WHOLE }).drawn.plan;
  assert.deepEqual([both.length, both[1], both.slice(2)], [5, okKey, three]);
  const second = panel(at({ approvalWaits: [ok('Juniper Vale', 60e3), ok('Tansy Reed', 5e3)] }), { was: first.drawn, start: WHOLE });
  assert.deepEqual([second.drawn.top, second.view.top, cameOver(first.drawn, second.drawn)], [both.slice(0, 2), 2, 1]);
  const over = panel(at({ approvalWaits: [ok('Tansy Reed', 5e3)] }), { was: second.drawn, start: WHOLE });
  assert.deepEqual([over.drawn.top, over.view.top, cameOver(second.drawn, over.drawn)], [[both[0]], 1, 0], 'answered: it goes');
  assert.deepEqual([panel(one, { start: WHOLE }).drawn.top, panel(one, { start: WHOLE }).drawn.plan[0]], [[], okKey], 'as he comes it is the first of the list');
  const held = panel(one, { was, start: WHOLE, pressed: true }).drawn;
  assert.deepEqual([held.top, cameOver(was, held)], [[], 0]);
  assert.deepEqual(held.plan, [...three, okKey], 'his finger is on a card: in sight, and after the others');
  assert.equal(panel(one, { was: held, start: WHOLE }).drawn, held, 'and none changes places after that');
  assert.deepEqual(panel(at({ alerts: [alert] }), { was, start: WHOLE }).drawn.plan.slice(0, 3), three, 'an alert comes in last');
  const card = { closest: s => (s === '.o-wait .o-wcards:not(.o-wcards-else) .o-wcard' ? {} : null) };
  assert.deepEqual([onCard(card), onCard({ closest: () => null }), onCard(null)], [true, false, false]);
});

test('the approval card over the list is as it was: the hold is the list\'s and what is under it, and no scroll moves its buttons', () => {
  const jsx = src('orbit/Waiting.jsx'), hook = src('orbit/useShortNeeds.js');
  // The page's own hold knows nothing of these cards.
  assert.match(jsx, /const still = useHeld\(card \? [^\n]*, SETTLE_MS, \{ first: false \}\);/);
  assert.equal(jsx.match(/short\.shifted/g).length, 2, 'the list, and the line under it');
  assert.match(jsx, /className="o-panel o-wait" ref=\{panel\} data-list-still=\{short\.shifted \|\| rests \|\| turned \? '' : undefined\} data-else-still=\{rests \? '' : undefined\} data-over-still=\{short\.over \|\| turned \? '' : undefined\}>/);
  assert.ok(jsx.indexOf('<HomeCard') < jsx.indexOf('className="o-wcards"'), 'it stands over the list');
  assert.doesNotMatch(src('orbit/HomeCard.jsx') + src('orbit/Chat.jsx'), /list-still|short-needs|useShortNeeds/);
  // Every rule of the hold starts at the list's cards or after the panel.
  const css = src('orbit/short-needs.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = css.split('{')[0 + css.split('{').findIndex(p => p.includes('data-list-still'))].split('}').at(-1).split(/,\n/).map(r => r.trim());
  assert.equal(rules.length, 7);
  for (const r of rules.slice(0, 4)) assert.match(r, /^\.o-wait\[data-list-still\] (> \.o-wcards:not\(\.o-wcards-else\) |~ \* )/, r);
  // After a scroll what stands over the list rests too; no rule ever names the approval card's buttons.
  assert.deepEqual(rules.slice(4).map(r => r.replace(/ :is\(button, a, .*/, '')), ['.o-wait[data-else-still] > .o-wcards-else .o-wcard:not([data-approval])', '.o-wait[data-over-still] > :is(button, a)', '.o-wait[data-over-still] > :not(.o-wait-ok, dialog.o-run, .o-wcards:not(.o-wcards-else))']);
  assert.match(jsx, /<div className=\{`o-wcard [^\n]*`\} data-approval=\{card\.approval === true \? '' : undefined\}>/);
  assert.doesNotMatch(readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8'), /list-still/);
  assert.match(hook, /finger\.current = e\.target/);
  assert.match(hook, /\{ came: anew \? 0 : cameOver\(drawn, next\), finger: finger\.current \}/);
  assert.match(hook, /finger: finger\.current \}\)\) flushSync\(\(\) => setOvers\(n => n \+ 1\)\); \}\);/);
  assert.match(jsx, /\{view\.top > 0 && <div className="o-wcards o-wcards-top">\{view\.shown\.slice\(0, view\.top\)\.map\(draw\)\}<\/div>\}/);
  assert.match(css, /\.o-wcards\.o-wcards-top \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  assert.match(hook, /LIFTS = \['pointerup', 'pointercancel'\]/);
});

test('one that comes, goes or changes places under "Urgent elsewhere" rests the list from that very draw; his own pick of a place does not', () => {
  // What the hook says in the last of these draws, each { filter, keys }.
  const after = (...draws) => {
    let said = null;
    const Probe = () => { const [n, setN] = useState(0); said = useElseRest(draws[n].filter, draws[n].keys); if (n < draws.length - 1) setN(n + 1); return null; };
    renderToStaticMarkup(createElement(Probe));
    return said;
  };
  const here = keys => ({ filter: placeFilter('here'), keys }), whole = { filter: null, keys: '' };
  assert.equal(after(here('a')), false, 'as it comes up');
  assert.equal(after(here('a'), here('a')), false);
  for (const [was, now] of [['', 'a'], ['a', 'b\na'], ['b\na', 'a'], ['a', ''], ['a\nb', 'b\na']]) assert.equal(after(here(was), here(now)), true, `${was} to ${now}`);
  assert.equal(after(here('a'), here('b\na'), here('b\na')), true, 'and it goes on');
  assert.equal(after(here(null), here('a')), false, 'the board was not read yet');
  assert.equal(after(whole, here('a')), false, 'the start as it is settled, or a place he picks');
  assert.equal(after(here('a'), whole), false);
  assert.equal(after(here('a'), whole, here('b')), false);
  // The panel gives it the cards that are drawn there, an approval's among them.
  const jsx = src('orbit/Waiting.jsx');
  assert.match(jsx, /const rests = useElseRest\(state\.filter, loading \? null : view\.elsewhere\.map\(c => c\.key\)\.join\('\\n'\)\);/);
  const ok = { who: 'Juniper Vale', run: null, tool: 'Bash', since: NOW - 60e3, cardSince: NOW - 60e3, row: null, chat: true };
  const items = many(5, 'here'), keysOf = (list, more) => panel(cardsOf(list, more)).view.elsewhere.map(c => c.key).join('\n');
  const none = keysOf(items);
  assert.equal(none, '');
  const all = [keysOf(items, { approvalWaits: [ok] }), keysOf(items, { alerts: [alert] }), keysOf([...items, item('fire', 'mini', { priority: 'P0' })])];
  assert.equal(new Set([none, ...all]).size, 4);
  for (const keys of all) assert.equal(after(here(none), here(keys)), true);
  // No approval card is ever in the list that rests then: with a place drawn it stands over it.
  assert.ok(panel(cardsOf(items, { approvalWaits: [ok] })).view.elsewhere[0].approval);
});

// What the rule in the page's own style says of a tap: the selectors of the rules that take it, by the mark they hang on.
const deaf = (css, mark) => css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').filter(r => r.includes('pointer-events: none')).flatMap(r => r.split('{')[0].split(/,\n/)).map(s => s.trim()).filter(s => s.includes(mark));

test('what stands over the panel rests with what stands over the list, since the same scroll moved it', () => {
  const above = deaf(src('orbit/short-needs.css'), '~ .o-wait[data-over-still]');
  assert.deepEqual(above, [
    '.o-main > :is(button, a):has(~ .o-wait[data-over-still])',
    '.o-main > :has(~ .o-wait[data-over-still]) :is(button, a, summary, label, input, textarea, select):not(dialog *)'
  ], 'a dialog opened from there lies over the page and has not moved');
  // It is what comes before the panel on the page, and no approval card is there: those are the panel's own.
  const page = src('orbit/Overview.jsx'), main = page.slice(page.indexOf('<main className="o-wrap o-main">'));
  assert.ok(main.length > 100);
  for (const el of ['<SteppingOut', '<BeforeBed', '<NightLine', '<DayLine', '<KeepLine', '<Since']) assert.ok(main.indexOf(el) > 0 && main.indexOf(el) < main.indexOf('homeSections('), el);
  assert.doesNotMatch(page, /HomeCard|RefusedCards|ReleaseCard/);
});

test('a second change ends no rest over the list: the two are counted apart, each for its whole time after its own last move', () => {
  const hook = src('orbit/useShortNeeds.js');
  assert.match(hook, /const \[moves, setMoves\] = useState\(0\), \[overs, setOvers\] = useState\(0\);/);
  assert.match(hook, /const shifted = useHeld\(moves, SETTLE_MS, \{ first: false \}\), over = useHeld\(overs, SETTLE_MS, \{ first: false \}\);\n {2}return \{ view: shortView\(drawn, full, list, every\), show, shifted, over \};/);
  // Nothing but a move of what stands over the list touches its count, and nothing takes from either.
  assert.deepEqual(hook.match(/set(Moves|Overs)\([^)]*\)/g), ['setMoves(n => n + 1)', 'setOvers(n => n + 1)', 'setMoves(n => n + 1)']);
});

test('the start\'s place is empty and the page goes to the whole list: that rests from its very first draw, his own pick does not', () => {
  const after = (...draws) => {
    let said = null;
    const Probe = () => { const [n, setN] = useState(0); said = useTurnRest(draws[n]); if (n < draws.length - 1) setN(n + 1); return null; };
    renderToStaticMarkup(createElement(Probe));
    return said;
  };
  assert.deepEqual([after(0), after(0, 0), after(0, 1), after(0, 1, 1), after(1)], [false, false, true, true, false], 'not as the panel comes up');
  // The very change that settleStart makes when the last card of the place goes, on a phone and on a Mac.
  for (const [start, other] of [['here', 'mini'], ['mini', 'here']]) {
    const was = { start, filter: placeFilter(start), all: false }, places = list => waitingView(cardsOf(list)).places;
    assert.equal(toWhole(was, settleStart(was, places([...many(1, start), ...many(2, other)]))), false, 'one is left');
    assert.equal(toWhole(was, settleStart(was, places(many(2, other)))), true, start);
    const fresh = { start, filter: null, all: false };
    for (const list of [many(2, other), many(2, start)]) assert.equal(toWhole(fresh, settleStart(fresh, places(list))), false, 'as the page comes up');
  }
  // Only there is it counted, in the same step as the change; the line under the cards waits as well.
  const jsx = src('orbit/Waiting.jsx');
  assert.equal(jsx.match(/setTurns\(/g).length, 1);
  assert.match(jsx, /const turned = useTurnRest\(turns\);\n {2}useLayoutEffect\(\(\) => \{[^}]*if \(toWhole\(state, next\)\) setTurns\(n => n \+ 1\);\n {4}setState\(s => settleStart\(s, view\.places\)\);/);
  assert.match(jsx, /<RestLine words=\{view\.rest\} short=\{\{ \.\.\.short, show: view\.none \? showAll : short\.show, shifted: short\.shifted \|\| turned \}\} \/>/);
});

test('Show it, in the line about an approval card, takes no tap from its very first draw, whatever the page knows of the card', () => {
  const html = renderToStaticMarkup(createElement(ShowIt, { onShow: () => {} }));
  assert.equal(html, '<button type="button" class="o-btn o-btn-accent" disabled="">Show it</button>');
  const code = src('orbit/ShowIt.js');
  assert.match(code, /import \{ SETTLE_MS \} from '\.\.\/lib\/orbit\/home-card\.js';/, 'the second an approval card itself takes');
  assert.match(code, /const held = useHeld\('line', SETTLE_MS\);/, 'once for each time the line comes, not for each card');
  for (const f of ['orbit/QuestionRun.jsx', 'orbit/Picks.jsx']) {
    // Another key when its card has gone: a line that comes again is drawn, and waits, anew.
    assert.match(src(f), /<div key=\{room\.current\.gone \? 'gone' : 'line'\} [^\n]*>\n\s*<span>\{room\.current\.text\}<\/span>\n\s*<ShowIt onShow=\{onApprovals\} \/>/, f);
    assert.doesNotMatch(src(f), />Show it</, f);
  }
});

test('nothing comes in under Show it in Answer one at a time: the word of a new message stands over that line', () => {
  const jsx = src('orbit/QuestionRun.jsx'), foot = jsx.slice(jsx.indexOf('<div className="o-run-foot">'));
  const at = s => { const i = foot.indexOf(s); assert.ok(i > 0, s); return i; };
  assert.ok(at('className="o-run-fresh"') < at('<ShowIt') && at('<ShowIt') < at('<div className="o-run-go">'));
  assert.equal(jsx.match(/o-run-fresh/g).length, 1);
  // And nothing else between the card's line and the bottom buttons.
  assert.doesNotMatch(foot.slice(at('<ShowIt'), at('<div className="o-run-go">')), /<p|\{fresh/);
  assert.match(src('orbit/question-run.css'), /\.o-run-foot \{ flex: none;/);
});

test('the first line of the panel is as high when it begins to count an approval as when nothing waits', () => {
  const css = src('orbit/your-word.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = name => Object.fromEntries(css.split('}').map(r => r.split('{')).find(([s]) => s.trim() === name)[1].split(';').map(d => d.split(/:(.*)/s).map(x => x?.trim())).filter(d => d[0]));
  const base = rule('.o-wordline'), none = { ...base, ...rule('.o-wordline-none') };
  const px = v => { assert.match(v, /^\d+px/); return parseFloat(v); };
  // Its height with so many lines of words, and the room that is left for the words beside them.
  const size = (r, lines) => [Math.max(px(r['min-height']), 2 * px(r.border) + 2 * px(r.padding) + lines * px(r['line-height'])), px(r.border) + px(r.padding.split(' ')[1])];
  for (const lines of [1, 2, 3]) assert.deepEqual(size(none, lines), size(base, lines), `${lines} lines`);
});

test('a rest never reaches Answer one at a time or the picks: Show it waits by itself, and so only once', () => {
  for (const f of ['orbit/QuestionRun.jsx', 'orbit/Picks.jsx']) {
    assert.match(src(f), /<dialog ref=\{dialog\} className="o-run[ "]/, f);
    assert.match(src(f), /className=\{`o-run-ok\$\{/, f);
  }
  const css = src('orbit/orbit.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/[^{}]*\[data-still\][^{}]*\{[^}]*\}/g).map(r => r.trim()), ['[data-still] :is(button, a, summary, label, input, textarea, select):not(dialog.o-run *) { pointer-events: none; }']);
  // The dialogs stand in the panel in front of its lists, so what is held "after the list" is never in one.
  const jsx = src('orbit/Waiting.jsx');
  for (const at of ['<QuestionRun', '<PicksScreen']) assert.ok(jsx.indexOf(at) > 0 && jsx.indexOf(at) < jsx.indexOf('className="o-wcards'), at);
});

// The page as rows from top to bottom, each { h, kind }, for hold(): `scroll` is how far down he is.
function rows(list, { scroll = 0, height = 800, tabs = 0 } = {}) {
  const page = { y: scroll };
  const topOf = row => list.slice(0, list.indexOf(row)).reduce((sum, r) => sum + r.h, 0) - page.y;
  const el = row => (row.el ??= {
    isConnected: true, style: {}, row, closest: () => null,
    getBoundingClientRect: () => { const top = topOf(row); return { top, bottom: top + row.h, height: row.h }; },
    compareDocumentPosition: other => (list.indexOf(other.row) < list.indexOf(row) ? 2 : 4)
  });
  const TOP = '.o-wcards-top', LIST = '.o-wcards:not(.o-wcards-else, .o-wcards-top)';
  const of = (...kinds) => list.filter(r => kinds.includes(r.kind)).map(el);
  // A box of cards: its first one's place, and what is in it.
  const boxOf = kind => { const get = () => el(list.find(r => r.kind === kind)); return { get children() { return of(kind); }, getBoundingClientRect: () => get().getBoundingClientRect(), compareDocumentPosition: other => get().compareDocumentPosition(other) }; };
  const box = { getBoundingClientRect: () => { const all = list.filter(r => r.kind !== 'page'), top = topOf(all[0]); return { top, bottom: topOf(all.at(-1)) + all.at(-1).h }; },
    querySelector: s => boxOf(s === TOP || (s !== LIST && list.some(r => r.kind === 'top')) ? 'top' : 'card'), querySelectorAll: s => { const kinds = { '.o-wait-ok': 'ok', '.o-refused': 'refused', '.o-release': 'release', '.o-wcards-else': 'else' }; return of(...s.split(', ').map(k => kinds[k])); } };
  const kept = Object.fromEntries(['window', 'document', 'Node', 'requestAnimationFrame'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  const put = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  put('window', { innerHeight: height, get scrollY() { return page.y; }, scrollBy: ({ top }) => { page.y = Math.max(0, page.y + top); } });
  put('document', { documentElement: { style: {} }, querySelector: s => (s === '.o-tabs-stuck' && tabs > 0 ? { getBoundingClientRect: () => ({ bottom: tabs }) } : null), querySelectorAll: s => (s === '.o-wcard:not(dialog *)' ? of('else', 'card') : []) });
  put('Node', { DOCUMENT_POSITION_PRECEDING: 2 });
  put('requestAnimationFrame', () => 0);
  const done = () => { for (const [k, d] of Object.entries(kept)) if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; };
  return { page, box, at: row => topOf(row), el, done };
}

test('an approval comes in over the cards: they stay where they are on the screen, and it is in sight', () => {
  // `scroll`: how far down he is; `by`: how far the page goes; `moved`: how far the cards go.
  const cases = [
    { name: 'at the top of the page', scroll: 0, by: 100, moved: 0 },
    { name: 'a little further down', scroll: 250, by: 100, moved: 0 },
    { name: 'the list starts right under the tabs, so a scroll would put it behind them', scroll: 280, tabs: 40, by: 0, moved: 100 },
    { name: 'the cards are under the screen, so nothing he sees moves', scroll: 0, height: 390, by: 0, moved: 100 },
    { name: 'a part of it would show without the scroll', scroll: 460, by: 0, moved: 100 },
    { name: 'the start of the list is off the screen, so it shows in neither way', scroll: 675, by: 100, moved: 0 },
    { name: 'his finger is on something over the list', scroll: 0, finger: 'tile', by: 0, moved: 100 },
    { name: 'his finger is on something under it', scroll: 0, finger: 'under', by: 100, moved: 0 },
    ...['ok', 'else', 'refused', 'release'].map(kind => ({ name: `a card over the list is on the screen: ${kind}`, over: kind, scroll: 0, by: 0, moved: 100 }))
  ];
  for (const { name, scroll, tabs, height, finger, over = 'tile', by, moved } of cases) {
    const tile = { h: 400, kind: over }, a = { h: 100, kind: 'card' }, b = { h: 100, kind: 'card' }, c = { h: 100, kind: 'card' }, under = { h: 900, kind: 'page' };
    const list = [tile, a, b, c, under], p = rows(list, { scroll, tabs, height });
    try {
      const ok = { h: 100, kind: 'top' }, was = p.at(c), hadSeen = Math.max(tabs ?? 0, 0);
      const said = hold(p.box, () => { list.splice(1, 0, ok); }, { came: 1, finger: finger === undefined ? null : p.el(finger === 'tile' ? tile : under) });
      assert.equal(p.page.y - scroll, by, name);
      assert.equal(p.at(c) - was, moved, name);
      assert.equal(said, by !== 0, `${name}: what stands over the list rests only when it moved`);
      if (400 - scroll >= hadSeen && !height) assert.ok(p.at(ok) >= hadSeen, `${name}: the approval is in sight`);
    } finally { p.done(); }
  }
  // Without one the top of the panel in sight means no scroll, as before.
  const list = [{ h: 400, kind: 'tile' }, { h: 100, kind: 'card' }], p = rows(list);
  try { assert.equal(hold(p.box, () => { list.splice(1, 0, { h: 100, kind: 'card' }); }), false); assert.equal(p.page.y, 0); } finally { p.done(); }
});

test('the page never scrolls to hold a card of the list while a card over the list is on the screen', () => {
  for (const [kind, by] of [['else', 0], ['ok', 0], ['refused', 0], ['release', 0], ['tile', 60]]) {
    // Its top is above the screen; a line over the list grows as the cards are settled.
    const line = { h: 40, kind: 'tile' }, list = [{ h: 200, kind: 'tile' }, { h: 200, kind }, line, { h: 100, kind: 'card' }, { h: 900, kind: 'page' }];
    const p = rows(list, { scroll: 250 }), over = list[1], was = p.at(over);
    try {
      const said = hold(p.box, () => { line.h = 100; });
      assert.deepEqual([p.page.y - 250, was - p.at(over), said], [by, by, by !== 0], kind);
    } finally { p.done(); }
  }
  // A line that comes in over them moves them too: then the first of them is what stays, and the others rest.
  const start = { h: 0, kind: 'tile' }, both = [{ h: 200, kind: 'tile' }, start, { h: 200, kind: 'else' }, { h: 100, kind: 'card' }, { h: 900, kind: 'page' }];
  for (const [scroll, by, said] of [[250, 60, false], [0, 0, true]]) {
    start.h = 0;
    const p = rows(both, { scroll });
    try { assert.deepEqual([hold(p.box, () => { start.h = 60; }), p.page.y - scroll], [said, by], `from ${scroll}`); } finally { p.done(); }
  }
  // One that is off the screen is no reason.
  const line = { h: 40, kind: 'tile' }, list = [{ h: 200, kind: 'else' }, line, { h: 100, kind: 'card' }, { h: 900, kind: 'page' }], p = rows(list, { scroll: 210 });
  try { assert.equal(hold(p.box, () => { line.h = 100; }), true); assert.equal(p.page.y, 270); } finally { p.done(); }
});

// The hook as the server's side of React draws it: the first draw is short already.
test('on the page: short in the very first draw, and tied in where the start is drawn', () => {
  const cards = cardsOf(many(12, 'here')), full = waitingView(cards, { filter: placeFilter('here'), start: true }), list = waitingView(cards, { filter: placeFilter('here'), start: true, all: true }).shown;
  const seen = [];
  const Probe = ({ loaded, state }) => { seen.push(useShortNeeds({ loaded, state, full, list, every: list, must: () => false, answered: new Set(), panel: { current: null } }).view); return null; };
  const draw = (loaded, state) => { seen.length = 0; renderToStaticMarkup(createElement(Probe, { loaded, state })); return seen.at(-1); };
  assert.equal(draw(true, { start: 'here', filter: placeFilter('here') }).shown.length, 3);
  assert.equal(draw(true, { start: 'mini', filter: placeFilter('mini') }), full);
  assert.equal(draw(false, { start: 'here', filter: placeFilter('here') }), full);

  const jsx = src('orbit/Waiting.jsx'), hook = src('orbit/useShortNeeds.js');
  assert.match(jsx, /const viewOf = more => waitingView\(cards, \{ filter: state\.filter, all: state\.all, unsent, age, start: Boolean\(state\.start\), \.\.\.more \}\);\n {2}const full = viewOf\(\);/);
  assert.match(jsx, /const phone = !loading && modeOf\(state\) !== null;/);
  assert.match(jsx, /must: mustOf\(\{ open: state\.open, unsent, typed: keptDrafts\(answers\?\.state, \[\]\)\.map\(k => k\.item\) \}\)/);
  assert.match(jsx, /every: phone \? viewOf\(\{ filter: null, all: true \}\)\.shown : \[\]/);
  assert.match(jsx, /\{view\.rest && <RestLine words=\{view\.rest\} short=/);
  assert.ok(jsx.indexOf('view.shown.slice(view.top ?? 0).map(draw)') < jsx.indexOf('<RestLine'), 'under the cards');
  assert.match(jsx, /!view\.start && view\.rest === undefined && \(/);
  assert.match(hook, /const mode = SHORT_ON && loaded \? modeOf\(state\) : null;/);
  assert.match(hook, /const anew = back \|\| fresh\.current;\n {4}const next = anew \? arrive\(mode, see, shown\) : step\(drawn, \{ \.\.\.see, pressed: onCard\(finger\.current\) \}\);/);
  assert.match(hook, /createAway\(QUICK_MS\)/);
  assert.match(hook, /else if \(away\.gone\(\)\?\.away\) \{ begin\(\); setBack\(true\); \}/);
  assert.equal(ARRIVE_MS, 1500);
});
