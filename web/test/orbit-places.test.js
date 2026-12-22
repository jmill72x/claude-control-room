// Needs you by place (src/lib/orbit/places.js and waiting.js; board 44267fad). Every item
// is invented; dates are plain local dates, so the tests hold in any time zone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { waitingCards, waitingView, WAIT_SHOWN } from '../src/lib/orbit/waiting.js';
import { placeOf, placeLine, placeFilter, pickedPlace, NO_PLACE } from '../src/lib/orbit/places.js';

const TODAY = '2026-10-21';
const NOW = new Date(2026, 9, 21, 15, 0).getTime();
const ROSTER = { agents: [{ key: 'juniper', name: 'Juniper Vale' }], tagOwners: { Planning: 'juniper' } };
const env = repos => ({ data: { configured: true, repos }, status: 'ok' });
const item = (id, where, extra = {}, ask = {}) => ({ id, text: `Item ${id}.`, lane: 'idea', tag: 'Planning', priority: 'P2', ask: { what: 'Pick one.', kind: 'do', ...(where === undefined ? {} : { where }), ...ask }, ...extra });
const cardsOf = (items, more = {}) => waitingCards({ items, today: TODAY, roster: ROSTER, toPushEnv: env([]), now: NOW, ...more });
const ids = cards => cards.map(c => c.itemId);
const at = (cards, id, extra = {}) => waitingView(cards, { filter: placeFilter(id), ...extra });
const alert = { text: 'Tunnel is not running', kind: 'service', key: 'service:launchd:Tunnel', since: NOW - 600e3 };

test("an ask's place is the one it names; none, or a word this page doesn't know, is Place not set, never a guess", () => {
  for (const id of ['here', 'mini', 'pi', 'web']) assert.equal(placeOf({ where: id }), id);
  for (const ask of [{}, { where: '' }, { where: null }, { where: 'office' }, { where: 7 }, null, undefined]) assert.equal(placeOf(ask), NO_PLACE);
  assert.equal(placeOf({ what: 'Sit at the Mac mini and run the update on the Pi.' }), NO_PLACE);
  assert.deepEqual(['here', 'mini', 'pi', 'web', NO_PLACE].map(placeLine), ['Answer here', 'At the mini', 'At the Pi', 'On a website', null]);
  for (const f of [null, 'due', 'mini', 'place:', 'place:office']) assert.equal(pickedPlace(f), null);
  assert.equal(pickedPlace('place:pi').id, 'pi');
});

test('no ask names a place: no row, and the panel is as it was', () => {
  const view = waitingView(cardsOf([item('a'), item('b', undefined, { due: TODAY })]));
  assert.deepEqual(view.places, []);
  assert.deepEqual([view.elsewhere, view.place, ids(view.shown)], [[], null, ['b', 'a']]);
});

test('each place with its count, a zero too; the ones with none are counted beside them, and together they are every ask', () => {
  const items = [item('a', 'mini'), item('b', 'mini', { due: '2026-10-24' }), item('c', 'web'), item('d'), item('e', 'office'), item('f', 'here'), item('g', 'mini', { lane: 'done' })];
  const cards = cardsOf(items, { alerts: [alert] });
  const view = waitingView(cards);
  assert.deepEqual(view.places, [
    { id: 'here', label: 'Answer here', n: 1, filter: 'place:here' },
    { id: 'mini', label: 'At the mini', n: 2, filter: 'place:mini' },
    { id: 'pi', label: 'At the Pi', n: 0, filter: 'place:pi' },
    { id: 'web', label: 'On a website', n: 1, filter: 'place:web' },
    { id: 'none', label: 'Place not set', n: 2, filter: 'place:none' }
  ]);
  assert.equal(view.places.reduce((n, p) => n + p.n, 0), cards.due.length + cards.decide.length);
  assert.deepEqual(ids(at(cards, 'none').shown), ['d', 'e'], 'the ones with no place can be listed too');
  assert.deepEqual(waitingView(cardsOf([item('a', 'mini')])).places.map(p => p.id), ['here', 'mini', 'pi', 'web'], 'no group for none when there are none');
});

test('a picked place shows every ask for it, past nine, in the same order as before', () => {
  const items = [
    ...Array.from({ length: 12 }, (_, i) => item(`m${i}`, 'mini', { priority: 'P3' })),
    item('top', 'mini', { priority: 'P1' }), item('soon', 'mini', { due: '2026-10-23' }), item('late', 'mini', { due: '2026-10-20' }),
    item('w', 'web')
  ];
  const cards = cardsOf(items);
  const view = at(cards, 'mini');
  assert.deepEqual(ids(view.shown), ['late', 'soon', 'top', ...Array.from({ length: 12 }, (_, i) => `m${i}`)]);
  assert.deepEqual([view.more, view.fewer, view.empty], [0, false, null]);
  assert.equal(view.showing, 'Showing 15 at the mini. Tap "At the mini" again for all 16.');
  assert.deepEqual([at(cards, 'mini', { all: true }).fewer, view.place.label], [false, 'At the mini']);
});

test('nothing urgent goes out of sight for a picked place: a P0, due today, overdue, an alert, a session waiting', () => {
  const items = [
    item('m', 'mini'), item('m0', 'mini', { priority: 'P0' }),
    item('p0', 'web', { priority: 'P0' }), item('today', 'pi', { due: TODAY }), item('late', undefined, { due: '2026-10-19' }),
    item('tomorrow', 'pi', { due: '2026-10-22' }), item('p1', 'here', { priority: 'P1' })
  ];
  const wait = { who: 'Juniper Vale', kind: 'question', since: NOW - 60e3, key: 'needs-you:abcdefabcdef' };
  const view = at(cardsOf(items, { alerts: [alert], needsYou: [wait] }), 'mini');
  assert.deepEqual(ids(view.shown), ['m0', 'm']);
  assert.deepEqual(view.elsewhere.map(c => c.itemId ?? c.group), ['p0', 'late', 'today', 'alerts', 'alerts'], 'and not the ones that can wait');
  assert.equal(view.showing, 'Showing 2 at the mini, and 5 urgent elsewhere. Tap "At the mini" again for all 9.');
  const pi = at(cardsOf([item('p0', 'web', { priority: 'P0' }), item('m', 'mini')]), 'pi');
  assert.deepEqual([ids(pi.elsewhere), pi.empty], [['p0'], 'Nothing is waiting at the Pi.']);
  const heals = { ...cardsOf([item('m', 'mini')]), heals: [{ key: 'heal:x', group: 'heals' }], posts: [{ key: 'post:x', group: 'posts' }] };
  assert.deepEqual(at(heals, 'mini').elsewhere.map(c => c.group), ['heals'], 'a heal card expires in 2 hours');
  assert.deepEqual(waitingView(heals).elsewhere, [], 'and with no place picked there is no second list');
});

test('Show all never holds an urgent item: past the first nine, the urgent ones still show', () => {
  const soon = Array.from({ length: 11 }, (_, i) => item(`s${i}`, undefined, { due: '2026-10-23' }));
  const cards = cardsOf([...soon, item('p1', 'mini', { priority: 'P1' }), item('p0', 'mini', { priority: 'P0' })]);
  const view = waitingView(cards);
  assert.deepEqual(ids(view.shown), ['p0', ...soon.slice(0, WAIT_SHOWN - 1).map(t => t.id)]);
  assert.equal(view.showing, 'Showing 9 of 13.');
  assert.equal(view.more, 13);
  const all = waitingView(cards, { all: true });
  assert.deepEqual([all.shown.length, all.fewer, all.more], [13, true, 0]);
  const late = cardsOf(Array.from({ length: 11 }, (_, i) => item(`l${i}`, undefined, { due: TODAY })));
  assert.deepEqual([waitingView(late, { filter: 'due' }).shown.length, waitingView(late, { all: true }).fewer], [11, false], 'nothing to fold when all are urgent');
});

test('nor an alert, a session waiting, a second approval wait, a heal card or a draft that is due (board d6cc41df)', () => {
  const soon = Array.from({ length: 11 }, (_, i) => item(`s${i}`, undefined, { due: '2026-10-23' }));
  const wait = { who: 'Juniper Vale', kind: 'question', since: NOW - 60e3, key: 'needs-you:abcdefabcdef' };
  const oks = [{ who: 'Juniper Vale', run: null, tool: 'Bash', since: NOW - 120e3, cardSince: NOW - 120e3, row: null, chat: true }, { who: 'Juniper Vale', run: null, tool: 'Edit', since: NOW - 60e3, cardSince: NOW - 60e3, row: null, chat: true }];
  const cards = cardsOf([...soon, item('p1', 'mini', { priority: 'P1' })], { alerts: [alert], needsYou: [wait], approvalWaits: oks });
  const view = waitingView(cards);
  assert.deepEqual(view.shown.map(c => c.itemId ?? c.chip), ['Waiting', 'Waiting', ...soon.slice(0, WAIT_SHOWN - 2).map(t => t.id), 'Waiting', 'Service down']);
  assert.deepEqual([view.showing, view.more, waitingView(cards, { all: true }).fewer], ['Showing 11 of 16.', 16, true]);
  const many = cardsOf([], { alerts: Array.from({ length: 12 }, (_, i) => ({ ...alert, key: `cron:launchd:com.example.j${i}` })) });
  for (const o of [{}, { filter: 'alerts' }]) assert.deepEqual([waitingView(many, o).shown.length, waitingView(many, o).more], [12, 0]);
  const draft = (id, over = {}) => ({ id, title: id, text: 'x', created: null, editedAt: null, dryRun: false, media: null, hidden: 0, held: false, ...over });
  const posts = { known: true, failed: false, unreadable: 1, more: 0, reviewUrl: null, owner: null,
    drafts: [draft('2026-10-19'), draft(TODAY, { held: true }), draft('2026-10-22'), draft('2026-13-01'), draft('no-date')] };
  const withPosts = cardsOf([item('m', 'mini')], { posts });
  assert.deepEqual(at(withPosts, 'mini').elsewhere.map(c => c.key), ['post:2026-10-19', `post:${TODAY}`], 'with a place picked, only the drafts that are due');
  const late = Array.from({ length: 10 }, (_, i) => draft(`2026-09-${10 + i}`));
  const heals = { ...cardsOf([], { posts: { ...posts, drafts: late } }), heals: [], due: [] };
  assert.equal(waitingView(heals).shown.filter(c => c.group === 'posts').length, 10, 'and none of them waits behind Show all');
});

test('a failure\'s card has the place a question gets once its answer did not go, whatever became of its own send', () => {
  const p0s = Array.from({ length: 12 }, (_, i) => item(`p${i}`, 'mini', { priority: 'P0' }));
  const cards = cardsOf([...p0s, item('q', 'pi')], { alerts: [{ key: 'cron:launchd:com.example.backup', kind: 'cron', severity: 'red', text: 'Nightly backup failed', since: NOW - 60e3 }] });
  const all = waitingView(cards, { all: true }).shown;
  const failure = all.find(c => c.alert), rest = waitingView(cards).shown;
  assert.ok(all.indexOf(failure) >= WAIT_SHOWN);
  assert.ok(rest.includes(failure), 'after the first nine, and never behind Show all');
  assert.deepEqual([ids(rest).includes('q'), ids(waitingView(cards, { unsent: ['q'] }).shown).includes('q')], [false, true]);
  assert.ok(at(cards, 'mini').elsewhere.includes(failure), 'nor behind a picked place');
});

test('approvals first, then the P0s, then the usual order: no number of alerts puts one down the page', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ ...alert, key: `service:launchd:S${i}` }));
  const ok = since => ({ who: 'Juniper Vale', run: null, tool: 'Bash', since, cardSince: since, row: null, chat: true });
  const question = { who: 'Juniper Vale', kind: 'question', since: NOW - 60e3, key: 'needs-you:abcdefabcdef' };
  const items = [item('p1', 'mini', { priority: 'P1' }), item('p0', 'mini', { priority: 'P0' }), item('soon', 'pi', { due: '2026-10-23' }), item('p0due', 'web', { priority: 'P0', due: '2026-10-26' })];
  const cards = { ...cardsOf(items, { alerts: many, needsYou: [question], approvalWaits: [ok(NOW - 60e3), ok(NOW - 120e3)] }), heals: [{ key: 'heal:x', group: 'heals' }] };
  const view = waitingView(cards);
  assert.deepEqual(view.shown.slice(0, 8).map(c => c.itemId ?? c.key), [`wait:ok:${NOW - 120e3}:Juniper Vale::Bash`, `wait:ok:${NOW - 60e3}:Juniper Vale::Bash`, 'p0due', 'p0', 'heal:x', 'soon', `wait:${question.key}`, 'alert:service:launchd:S0']);
  assert.deepEqual([view.shown.length, view.showing], [37, 'Showing 37 of 38.'], 'the P1 is the one that waits');
  assert.deepEqual(at(cards, 'pi').elsewhere.slice(0, 5).map(c => c.itemId ?? c.group), ['alerts', 'alerts', 'p0due', 'p0', 'heals'], 'and above a picked place');
  // A server that sends no list of approvals: the hooks' waits say which is one.
  const old = waitingView(cardsOf([], { alerts: [alert], needsYou: [question, { ...question, key: 'needs-you:000000000000', kind: 'permission' }] }));
  assert.equal(old.shown[0].key, 'wait:needs-you:000000000000');
});

test('a card says its place, a card with none says nothing, and the answer box does not depend on it', () => {
  const [a, b] = cardsOf([item('a', 'web'), item('b')]).decide;
  assert.deepEqual([a.place, a.placeLine, a.urgent], ['web', 'On a website', false]);
  assert.deepEqual([b.place, b.placeLine], [NO_PLACE, null], 'a card with none says nothing; the group does');
  assert.equal(a.answer, null, 'an odd id has no box, place or not');
  const boxed = cardsOf([item('0a1b2c3d-1111-4222-8333-000000000001', 'mini', {}, { kind: 'decide' })]).decide[0];
  assert.equal(boxed.answer.yesNo, true, 'the answer box is on the card whatever its place');
});

test('the picked place stays in memory: the page saves, sends and links nothing about it', () => {
  const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
  const code = ['lib/orbit/places.js', 'lib/orbit/waiting.js', 'orbit/Waiting.jsx'].map(read).join('\n');
  assert.doesNotMatch(code, /localStorage|sessionStorage|indexedDB|document\.cookie|location\.|history\.|geolocation|\bfetch\(|sendBeacon/);
  const app = read('orbit/OrbitApp.jsx');
  assert.match(app, /const \[waiting, setWaiting\] = useState\(\{ filter: null, open: null, all: false \}\);/, 'plain state, gone on a reload');
  assert.deepEqual(app.match(/\bwaiting\b(?=[.}])/g)?.length ?? 0, 1, 'handed to the panel and read nowhere else');
});

test('the panel draws the row, the short list above and the place on a card', () => {
  const jsx = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.match(jsx, /\{view\.places\.length > 0 && \(/);
  assert.match(jsx, /aria-pressed=\{state\.filter === p\.filter\}/);
  assert.match(jsx, /onClick=\{\(\) => pick\(p\.filter\)\}/);
  assert.ok(jsx.indexOf('view.elsewhere.map(draw)') > 0 && jsx.indexOf('view.elsewhere.map(draw)') < jsx.indexOf('view.shown.map(draw)'), 'the urgent ones come first');
  assert.ok(jsx.indexOf('<HomeCard') < jsx.indexOf('view.places.map'), 'the approval card stays above it all');
  assert.match(jsx, /\{card\.placeLine && card\.place !== placed && /);
});
