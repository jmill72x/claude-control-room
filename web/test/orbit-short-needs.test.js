// Needs you opens on three (src/lib/orbit/short-needs.js, src/orbit/ShortNeeds.js, useShortNeeds.js;
// docs/readme/needs-you-opens-on-three.md): which cards a phone starts on, what never folds, and the line under
// them. Every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { waitingCards, waitingView, WAIT_SHOWN } from '../src/lib/orbit/waiting.js';
import { placeFilter, restLine, settleStart, WHOLE } from '../src/lib/orbit/places.js';
import { alike, ARRIVE_MS, arrive, choose, inOrder, modeOf, mustOf, NEEDS_KEY, NEEDS_SHOWN, readShown, SHORT_ON, shortView, step, writeShown } from '../src/lib/orbit/short-needs.js';
import { RestLine } from '../src/orbit/ShortNeeds.js';
import { onCard, slotAt, useShortNeeds } from '../src/orbit/useShortNeeds.js';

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
  // The cards run out: nothing is folded any more, so it is the start as it was.
  const few = panel(cardsOf(items.slice(0, 3)), { was: first });
  assert.equal(few.view, few.full);
  // A start that was whole as he came stays whole when a fourth comes in, and the shown list is left alone.
  const whole = panel(cardsOf(many(3, 'here'))).drawn;
  assert.equal(panel(cardsOf(items), { was: whole }).drawn, whole);
  const open = { ...first, open: true };
  assert.equal(panel(cardsOf(items.slice(4)), { was: open }).drawn, open);
  assert.deepEqual(choose(['item:gone'], { list: [], above: 0, must: () => false, answered: new Set() }), []);
  assert.deepEqual([alike(first, { ...first, plan: [...first.plan] }), alike(first, { ...first, plan: first.plan.slice(1) }), alike(first, open), alike(first, { ...first, mode: WHOLE }), alike(open, { ...open, plan: null }), alike(first, { ...first, plan: null })], [true, false, false, false, true, false]);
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
  assert.equal(later.view, later.full);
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
  // A second one goes after the first, so that one is not moved.
  const both = panel(at({ approvalWaits: [ok('Juniper Vale', 60e3), ok('Tansy Reed', 5e3)] }), { was: first.drawn, start: WHOLE }).drawn.plan;
  assert.deepEqual([both.length, both[0], both.slice(2)], [5, okKey, three]);
  const held = panel(one, { was, start: WHOLE, pressed: true }).drawn;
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
  assert.equal(jsx.match(/short\.shifted/g).length, 1);
  assert.match(jsx, /className="o-panel o-wait" ref=\{panel\} data-list-still=\{short\.shifted \? '' : undefined\}>/);
  assert.ok(jsx.indexOf('<HomeCard') < jsx.indexOf('className="o-wcards"'), 'it stands over the list');
  assert.doesNotMatch(src('orbit/HomeCard.jsx') + src('orbit/Chat.jsx'), /list-still|short-needs|useShortNeeds/);
  // Every rule of the hold starts at the list's cards or after the panel.
  const css = src('orbit/short-needs.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = css.split('{')[0 + css.split('{').findIndex(p => p.includes('data-list-still'))].split('}').at(-1).split(/,\n/).map(r => r.trim());
  assert.equal(rules.length, 4);
  for (const r of rules) assert.match(r, /^\.o-wait\[data-list-still\] (> \.o-wcards:not\(\.o-wcards-else\) |~ \* )/, r);
  assert.doesNotMatch(readFileSync(new URL('../src/orbit/orbit.css', import.meta.url), 'utf8'), /list-still/);
  assert.match(hook, /const ok = panel\.querySelector\('\.o-wait-ok'\)\?\.getBoundingClientRect\(\);\n {2}if \(ok && ok\.bottom > 0 && ok\.top < window\.innerHeight\) \{ change\(\); return; \}\n {2}if \(at\.bottom > 0\) \{ keepPlace/);
  assert.match(hook, /pressed\.current = onCard\(e\.target\)/);
  assert.match(hook, /LIFTS = \['pointerup', 'pointercancel'\]/);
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
  assert.match(jsx, /\{view\.rest && <RestLine words=\{view\.rest\} short=\{short\} \/>\}/);
  assert.ok(jsx.indexOf('view.shown.map(draw)') < jsx.indexOf('<RestLine'), 'under the cards');
  assert.match(jsx, /!view\.start && !view\.rest && \(/);
  assert.match(hook, /const mode = SHORT_ON && loaded \? modeOf\(state\) : null;/);
  assert.match(hook, /const next = back \|\| fresh\.current \? arrive\(mode, see, shown\) : step\(drawn, \{ \.\.\.see, pressed: pressed\.current \}\);/);
  assert.match(hook, /createAway\(QUICK_MS\)/);
  assert.match(hook, /else if \(away\.gone\(\)\?\.away\) \{ begin\(\); setBack\(true\); \}/);
  assert.equal(ARRIVE_MS, 1500);
});
