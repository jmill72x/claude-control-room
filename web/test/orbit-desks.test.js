// Desks ("single pane" build 37; NEXT §194): one screen for each project. src/lib/orbit/desks.js
// and needs.js, and what the components do with them. Every item, area and name here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { needsOf } from '../src/lib/orbit/needs.js';
import {
  REST_NAME, COMING_DAYS, DONE_MAX, DONE_SHOWN, RUNS_SHOWN, NO_DESK, NOTHING, NOTHING_ON_BOARD, NO_ASKS_HERE, pushGaps, leftDesk,
  desksOf, deskOfItem, deskOfCard, deskCards, deskCount, deskRow, waitWords, comingUp, doneThisWeek, jobRows, deskView, deskAsk, chipId,
  SAID_NOTHING, SAID_BEFORE_MS, SAID_AFTER_MS, SAID_MAX_DUE, LATE_AFTER_MS, saidNothing, lateToday
} from '../src/lib/orbit/desks.js';
import { parseRoute, routeHash, deskHash, REST } from '../src/lib/orbit/page.js';
import { waitingView } from '../src/lib/orbit/waiting.js';
import { approvalLine, runList, runView, startRun } from '../src/lib/orbit/question-run.js';
import { firstSentence } from '../src/lib/orbit/board.js';
import { applyPosts, NO_POSTS } from '../src/lib/orbit/review-queue.js';
import { swipeTab } from '../src/lib/orbit/nav.js';
import { NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { cleanAway } from '../src/lib/orbit/put-off.js';
import { AGENT_KEY } from '../../server/lib/roster.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const NOW = new Date(2026, 4, 20, 10, 0).getTime(); // a Wednesday
const day = n => { const d = new Date(2026, 4, 20 + n); return `2026-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ROSTER = {
  agents: [{ key: 'lead', name: 'Lead' }, { key: 'fern', name: 'Fern' }, { key: 'moss', name: 'Moss' }, { key: 'reed', name: 'Reed' }],
  tagOwners: { Kite: 'fern', Pond: 'fern', Orchard: 'moss', Attic: 'gone' }
};
const JOBS = {
  'test.kite-watch': { name: 'Kite watch', owner: 'fern' }, 'test.orchard': { name: 'Orchard round', owner: 'moss' },
  'test.spare': { name: 'Spare job', owner: null }, 'test.left': { name: 'Left job', owner: 'gone' }, 'test.reed': { name: 'Reed count', owner: 'reed' }
};
let n = 0;
const item = (tag, more = {}) => { n += 1; return { id: `item-${n}`, title: `Item ${n}`, text: `Words of item ${n}.`, lane: 'idea', priority: 'P2', tag, ...more }; };
const ask = (tag, more = {}) => item(tag, { ask: { kind: 'decide', what: `Pick one for ${n + 1}.` }, ...more });
const repo = (name, owner) => ({ name, owner, state: 'ok', upstream: true, staged: 2, ahead: 0, branch: 'main' });
const push = (repos = []) => ({ status: 'ok', data: { configured: true, repos } });
const alertOf = (key, kind = 'cron') => ({ key, kind, title: `Alert ${key}`, detail: 'It failed.', since: NOW - 60e3 });
const payloadOf = (more = {}) => ({ alerts: [], acked: [], needsYou: [], approvalWaits: [], toPush: push(), config: { status: 'ok', data: { roster: ROSTER, jobs: JOBS } }, crons: { status: 'ok', data: [] }, ...more });
const boardOf = (todos, more = {}) => ({ todos, loaded: true, readAt: NOW, error: null, ...more });
const NONE_POSTS = applyPosts(NO_POSTS, { status: 'off' });
const world = ({ todos = [], payload = payloadOf(), posts = NONE_POSTS, home = null, board = boardOf(todos), payloadAt = NOW, ...more } = {}) => ({
  needs: needsOf({ board, payload, payloadAt, since: 0, roster: ROSTER, now: NOW, home, posts, ...more }), payload, posts, board, roster: ROSTER
});
const row = w => deskRow({ needs: w.needs, roster: w.roster, jobs: w.payload?.config?.data?.jobs ?? {}, posts: w.posts, toPush: w.payload?.toPush });
const chips = w => row(w).map(d => (d.words ? `${d.name} · ${d.words}` : d.name));
const page = (w, key) => deskView({ key, ...w, now: NOW });
const total = w => waitingView(w.needs.cards, { age: w.needs.age }).count;
const cardsIn = cards => Object.values(cards).filter(Array.isArray).flat().filter(c => c && typeof c === 'object' && c.key);

// ---- one count ----

test('every card is on exactly one desk, and the desks add up to the number over Needs you', () => {
  // A hundred boards of every kind of card, by a fixed walk through the choices.
  let seed = 7;
  const pick = list => { seed = (seed * 1103515245 + 12345) % 2147483648; return list[seed % list.length]; };
  const tags = ['Kite', 'Pond', 'Orchard', 'Attic', 'Nobody', '', undefined, 'constructor'];
  for (let round = 0; round < 100; round++) {
    const todos = Array.from({ length: pick([0, 1, 6, 25]) }, () => pick([ask, ask, item])(pick(tags), {
      lane: pick(['idea', 'doing', 'done']), priority: pick(['P0', 'P1', undefined]), ...(pick([true, false]) ? { due: day(pick([-3, 0, 2, 9, 40])) } : {}), ...(pick([0, 0, 1]) ? { owner: pick(['reed', 'gone', 'moss']) } : {})
    }));
    const w = world({
      todos,
      payload: payloadOf({
        alerts: [pick(['cron:launchd:test.kite-watch', 'cron:launchd:test.spare', 'cron:launchd:test.nowhere', 'service:api:web'])].map(k => alertOf(k, k.split(':')[0])),
        needsYou: pick([[], [{ sessionId: 's1', kind: 'question', since: NOW - 9e5, project: 'kite' }]]),
        toPush: push([repo('kite-app', 'fern'), repo('bare', null), repo('old', 'gone')].slice(0, pick([0, 1, 3]))),
        loops: { status: 'on', proposals: pick([[], [{ id: 'h1', name: 'Orchard round', actions: ['rerun-job'], canAct: true }, { id: 'h2', name: 'Spare job', actions: [], canAct: true }]]) }
      }),
      posts: pick([NONE_POSTS, applyPosts(NO_POSTS, { status: 'ok', owner: pick(['reed', 'gone']), reviewUrl: null, drafts: [{ id: day(2), text: 'A draft.' }], unreadable: 1 })])
    });
    // As if a list no one here has heard of were added to Needs you.
    w.needs.cards.later = [{ key: 'later:1', owner: null }, { key: 'later:2', owner: { key: 'fern', name: 'Fern' } }];
    const parts = desksOf(ROSTER).map(d => deskCards(w.needs.cards, d.key, { roster: ROSTER, jobs: JOBS, posts: w.posts }));
    assert.equal(parts.reduce((sum, p) => sum + waitingView(p, { age: w.needs.age }).count, 0), total(w), 'the numbers');
    assert.deepEqual(parts.flatMap(cardsIn).map(c => c.key).sort(), cardsIn(w.needs.cards).map(c => c.key).sort(), 'the cards');
    // And the row says the same as the page it opens.
    for (const chip of row(w)) assert.deepEqual([waitingView(page(w, chip.key).cards, { age: w.needs.age }).count, page(w, chip.key).count], [chip.n, chip.n]);
    assert.equal(row(w).reduce((sum, d) => sum + d.n, 0), total(w), 'no desk with something for him is left out of the row');
  }
});

test('what has no owner is on the last desk, never nowhere', () => {
  const todos = [ask('Nobody'), ask(''), ask(undefined), ask('Attic'), ask('Kite', { owner: 'gone' }), ask('constructor')];
  const w = world({ todos, payload: payloadOf({ alerts: [alertOf('service:api:web', 'service'), alertOf('cron:launchd:test.left'), alertOf('cron:launchd:__proto__')], approvalWaits: [] }) });
  assert.deepEqual(chips(w), ['Everything else · 9 for you', 'Kite and Pond · nothing for you', 'Orchard · nothing for you']);
  assert.equal(page(w, REST).name, REST_NAME);
  for (const t of todos) assert.equal(deskOfItem(t, ROSTER), REST);
  // No agent's key can be the last desk's.
  assert.equal(AGENT_KEY.test(REST), false);
});

test('a card is on its owner\'s desk: a board item, a repo, a draft, and a job\'s alert and missed run', () => {
  const w = world({
    todos: [ask('Pond'), ask('Orchard', { owner: 'reed' })],
    payload: payloadOf({ alerts: [alertOf('cron:launchd:test.orchard')], toPush: push([repo('kite-app', 'fern')]), loops: { status: 'on', proposals: [{ id: 'h1', name: 'Kite watch', actions: ['rerun-job'], canAct: true }] } }),
    posts: applyPosts(NO_POSTS, { status: 'ok', owner: 'reed', reviewUrl: null, drafts: [{ id: day(1), text: 'A draft.' }] })
  });
  assert.deepEqual(chips(w), ['Kite and Pond · 3 for you', 'Orchard · 1 for you', 'Reed · 2 for you'], 'an agent with no area has a desk while something waits there');
  const where = key => deskOfCard({ key, owner: null }, { roster: ROSTER, jobs: JOBS });
  assert.deepEqual([where('alert:cron:launchd:test.orchard'), where('alert:service:api:orchard'), where('wait:needs-you:1')], ['moss', REST, REST]);
  // Two jobs of one name: whose run was missed is not known.
  const twins = { a: { name: 'Round', owner: 'fern' }, b: { name: 'Round', owner: 'moss' } };
  assert.equal(deskOfCard({ key: 'heal:1', owner: null, heal: { name: 'Round' } }, { roster: ROSTER, jobs: twins }), REST);
});

test('the open approval card is one, on the last desk alone', () => {
  const cards = { posts: [], postsNotes: [], postsUnsure: false, word: [], due: [], decide: [], push: [], pushKnown: true, pushNotes: [], alerts: [], ackedCount: 2, heals: [], openCard: 1, stillOpen: true };
  for (const d of desksOf(ROSTER)) {
    const part = deskCards(cards, d.key, { roster: ROSTER, jobs: JOBS, posts: NONE_POSTS });
    assert.deepEqual([part.openCard, part.stillOpen, part.ackedCount], d.key === REST ? [1, true, 2] : [0, false, 0], d.key);
  }
});

// ---- the row ----

test('the row: the desks with something first, in the roster\'s order, and quiet ones say so', () => {
  assert.deepEqual(chips(world({ todos: [ask('Orchard'), ask('Orchard')] })), ['Orchard · 2 for you', 'Kite and Pond · nothing for you']);
  assert.deepEqual(chips(world({})), ['Kite and Pond · nothing for you', 'Orchard · nothing for you'], 'no last desk and none with no area while they hold nothing');
  assert.deepEqual(row(world({ todos: [ask('Kite')] }))[0], { key: 'fern', name: 'Kite and Pond', n: 1, words: '1 for you', href: '#desk/fern', id: chipId('fern') });
});

test('no row before the board and config are read, and none on a config that names no area', () => {
  assert.deepEqual(row(world({ board: boardOf([], { loaded: false, readAt: null }) })), []);
  const w = world({ todos: [ask('Kite')] });
  assert.deepEqual(row({ ...w, roster: { agents: [], tagOwners: {} } }), []);
  assert.deepEqual(row({ ...w, roster: { agents: ROSTER.agents, tagOwners: {} } }), []);
});

test('"nothing for you" is said only when it is known', () => {
  const kite = w => row(w).find(d => d.key === 'fern').words;
  assert.equal(kite(world({})), 'nothing for you');
  assert.equal(kite(world({ board: boardOf([], { readAt: NOW - 3600e3 }) })), null, 'an old board');
  assert.equal(kite(world({ payloadAt: NOW - 3600e3 })), null, 'old alerts');
  assert.equal(kite(world({ payload: payloadOf({ toPush: { status: 'unavailable', error: 'no git', data: null } }) })), null, 'the repos not read');
  assert.equal(kite(world({ payload: payloadOf({ toPush: { status: 'ok', data: { configured: false, repos: [] } } }) })), 'nothing for you', 'repos never set up are no gap');
  assert.equal(kite(world({ posts: NO_POSTS })), null, 'the drafts are still being read');
  assert.equal(kite(world({ posts: { ...NO_POSTS, failed: true } })), null, 'and not read at all, whoever\'s they are');
  // Once their owner is known, only that desk is not known.
  const lost = world({ posts: { ...applyPosts(NO_POSTS, { status: 'ok', owner: 'moss', drafts: [] }), failed: true } });
  assert.deepEqual(chips(lost), ['Kite and Pond · nothing for you', 'Orchard']);
  // A number above nothing stands as it is.
  assert.equal(kite(world({ todos: [ask('Kite')], board: boardOf([ask('Kite')], { readAt: NOW - 3600e3 }) })), '1 for you');
  assert.deepEqual([waitWords(null), waitWords(0), waitWords(1), waitWords(12)], [null, 'nothing for you', '1 for you', '12 for you']);
  assert.equal(deskCount({ due: [], decide: [], push: [], pushKnown: true, postsUnsure: true }, {}), null);
});

test('a desk\'s own number is its chip\'s, a dash where the chip gives none, and the page says why', () => {
  const failed = world({ posts: { ...NO_POSTS, failed: true } });
  for (const { key } of desksOf(ROSTER)) {
    const v = page(failed, key);
    assert.deepEqual([v.count, v.unread], [null, true], key);
    assert.match(v.cards.postsNotes.join(' '), /check the drafts/, `${key}: whoever's the drafts are, each desk that may have one says so`);
  }
  // A number above nothing stands, read or not.
  assert.equal(page(world({ todos: [ask('Kite')], posts: { ...NO_POSTS, failed: true } }), 'fern').count, 1);
  // With the owner known, only on that desk.
  const lost = world({ posts: { ...applyPosts(NO_POSTS, { status: 'ok', owner: 'moss', drafts: [] }), failed: true } });
  assert.deepEqual(desksOf(ROSTER).filter(d => page(lost, d.key).cards.postsNotes.length > 0).map(d => d.key), ['moss']);
  assert.deepEqual([page(lost, 'moss').count, page(lost, 'fern').count], [null, 0]);
  assert.match(src('orbit/Waiting.jsx'), /const notes = \[\.\.\.\(desk \? desk\.pushGaps : state\.filter === 'push' \? cards\.pushNotes : \[\]\), \.\.\.view\.notes\];/, 'and why the repos are not known');
});

test('one repo that was not read, or a list of them from an earlier check: its desk alone never says nothing', () => {
  const lost = (name, owner) => ({ name, owner, state: 'error', why: 'timed out after 10 s', checkedAt: NOW });
  const quiet = (name, owner) => ({ ...repo(name, owner), staged: 0 });
  const of = (repos, more = {}) => world({ payload: payloadOf({ toPush: { ...push(repos), ...more } }) });
  const one = of([lost('kite-app', 'fern'), quiet('orchard-app', 'moss')]);
  assert.deepEqual(chips(one), ['Kite and Pond', 'Orchard · nothing for you']);
  assert.deepEqual([page(one, 'fern').count, page(one, 'fern').unread, page(one, 'fern').pushGaps], [null, true, ['Not read: kite-app (timed out after 10 s).']]);
  assert.deepEqual([page(one, 'moss').count, page(one, 'moss').unread, page(one, 'moss').pushGaps], [0, false, []]);
  // The list from before a check that failed: each desk with a repo on it.
  const old = of([quiet('orchard-app', 'moss')], { status: 'stale', error: 'the collector stopped' });
  assert.deepEqual(chips(old), ['Kite and Pond · nothing for you', 'Orchard']);
  assert.deepEqual(page(old, 'moss').pushGaps, ['What is to push here is from an earlier check: the collector stopped.']);
  const both = of([lost('orchard-app', 'moss')], { status: 'stale' });
  assert.deepEqual(page(both, 'moss').pushGaps, ['What is to push here is from an earlier check: the last one failed.', 'Not read: orchard-app (timed out after 10 s).']);
  // A repo of nobody's, or of an owner who is gone, is the last desk's.
  for (const owner of [null, 'gone']) assert.deepEqual(desksOf(ROSTER).filter(d => page(of([lost('bare', owner)]), d.key).unread).map(d => d.key), [REST]);
  // A number above nothing stands, and the page still says what it lacks.
  const some = of([repo('kite-app', 'fern'), lost('kite-site', 'fern')]);
  assert.deepEqual([chips(some)[0], page(some, 'fern').pushGaps.length], ['Kite and Pond · 1 for you', 1]);
  // No list at all: every desk, each with the reason. A branch with no upstream is no gap.
  const none = world({ payload: payloadOf({ toPush: { status: 'unavailable', error: 'no git', data: null } }) });
  for (const { key } of desksOf(ROSTER)) assert.match(page(none, key).pushGaps.join(' '), /no git/, key);
  assert.deepEqual(pushGaps(push([{ ...quiet('kite-app', 'fern'), upstream: false }]), 'fern', ROSTER), []);
  assert.deepEqual(pushGaps({ status: 'ok', data: { configured: false, repos: [] } }, 'fern', ROSTER), []);
  // Drawn: no tick and not the plain "nothing" beside a gap.
  assert.match(src('orbit/Waiting.jsx'), /desk\.unread \? NOTHING_ON_BOARD : NOTHING/);
});

test('an open approval card is said on every desk that does not hold it, loading or not', () => {
  const panel = src('orbit/Waiting.jsx'), desk = src('orbit/Desk.jsx');
  // The rule the panel draws by, over real cards.
  const line = (w, key) => { const v = page(w, key); return approvalLine(w.needs.cards) !== null && approvalLine({ ...v.cards, stillOpen: false }) === null; };
  assert.match(panel, /const elsewhere = desk !== null && approvals !== null && approvalLine\(\{ \.\.\.cards, stillOpen: false \}\) === null;/);
  const w = world({ todos: [ask('Kite')] });
  assert.deepEqual(desksOf(ROSTER).map(d => line(w, d.key)), [false, false, false, false, false], 'none waits');
  w.needs.cards.openCard = 1;
  assert.deepEqual(desksOf(ROSTER).map(d => line(w, d.key)), [true, true, true, true, false], 'the last desk has the card itself');
  // One the chat still holds and no page shows: the last desk has no card for it either.
  Object.assign(w.needs.cards, { openCard: 0, stillOpen: true });
  assert.deepEqual(desksOf(ROSTER).map(d => line(w, d.key)), [true, true, true, true, true]);
  // A prompt that waits with no card here is on the last desk's list.
  Object.assign(w.needs.cards, { stillOpen: false, alerts: [{ key: 'wait:approval:1', approval: true, owner: null }] });
  assert.deepEqual(desksOf(ROSTER).map(d => line(w, d.key)), [true, true, true, true, false]);
  // Drawn over the list, and not a second time under a run or the picks, which have it at the bottom.
  assert.match(panel, /\{elsewhere && !covered && <ApprovalLine text=\{approvals\} onShow=\{desk\.onApprovals\} \/>\}/);
  assert.ok(panel.indexOf('<ApprovalLine ') < panel.indexOf('{loading ? <p'));
  // Loading, a board that can't be read, and an address of no desk: the same line, where nothing under it moves.
  assert.match(desk, /if \(view\.state !== 'ok'\) \{[\s\S]*?<\/section>\s*<ApprovalLine text=\{approvalLine\(needs\.cards\)\} onShow=\{desk\.toApprovals\} \/>\s*<\/main>/);
  const jsx = src('orbit/ApprovalLine.jsx');
  assert.match(jsx, /if \(text === null\) return null;/);
  assert.match(jsx, /role="alert"[\s\S]*onClick=\{onShow\}>Show it<\/button>/);
});

test('a run on a desk speaks for that desk: a question that moved is still open, and the end names the desk', () => {
  const panel = src('orbit/Waiting.jsx');
  const id = k => `0a1b2c3d-1111-4222-8333-${String(k).padStart(12, '0')}`; // only such an id takes an answer
  const t = ask('Kite', { id: id(1) }), other = ask('Orchard', { id: id(2) });
  const answers = { ...NO_ANSWERS, can: true };
  const show = (todos, run) => {
    const w = world({ todos }), v = page(w, 'fern');
    const list = runList(v.cards, { answers, now: NOW });
    return { list, view: runView(run ?? startRun(null, list.open), w.needs.cards, { ...list, answers, now: NOW, unsure: NO_ASKS_HERE }) };
  };
  const first = show([t, other]);
  assert.equal(first.view.id, t.id);
  const run = startRun(null, first.list.open);
  assert.equal(show([{ ...t, tag: 'Orchard' }, other], run).view.phase, 'ask', 'it went to another desk, and takes his answer still');
  assert.match(show([{ ...t, lane: 'done' }, other], run).view.gone, /no longer waiting on you/);
  const end = show([{ ...t, lane: 'done' }, other], { ...run, current: null }).view;
  assert.deepEqual([end.phase, end.still], ['end', 'Nothing is open on this desk now.']);
  assert.match(panel, /runView\(state\.run \?\? null, needs\.cards, \{ [^\n]*unsureEmpty\(age, 'decide'\) \?\? \(whole \? null : NO_ASKS_HERE\)/);
  assert.match(panel, /picksView\(state\.picks \?\? null, needs\.cards, /);
  assert.match(panel, /<PicksScreen [^\n]* cards=\{every\} /);
  assert.match(panel, /if \(!\[\.\.\.cards\.due, \.\.\.cards\.decide\]\.some\(c => c\.itemId === id\)\) \{ onOpenItem\(id\); return; \}/, 'whose card is not on this desk now opens on the board');
});

test('back on the Overview nothing of a desk is open, and only a way back goes to its chip', () => {
  const left = leftDesk({ filter: 'place:here', open: 'item:1', all: true, run: { open: true, current: null, back: true, skipped: ['a'] }, picks: { open: true, rows: [1] } });
  assert.deepEqual(left, { filter: 'place:here', open: null, all: false, run: { open: false, current: null, back: false, skipped: ['a'] }, picks: { open: false, rows: [1] } });
  assert.deepEqual(leftDesk({ filter: null, open: null, all: false }), { filter: null, open: null, all: false, run: undefined, picks: null });
  const use = src('orbit/useDesk.js'), desk = src('orbit/Desk.jsx'), app = src('orbit/OrbitApp.jsx');
  assert.match(use, /const wanted = to\.current \?\? \(window\.history\.state\?\.\[SEEN\] === true \? 'chip' : null\);/);
  assert.match(use, /if \(wanted === 'chip'\) showPlace\(document\.getElementById\(chipId\(from\)\), 'center'\);/);
  assert.ok(use.indexOf('replaceState(') > use.indexOf("const wanted = "), 'an entry is marked after it was looked at');
  assert.match(use, /if \(home && at === null && window\.history\.state\?\.\[SEEN\] !== true\) window\.history\.replaceState\(\{ \.\.\.window\.history\.state, \[SEEN\]: true \}, ''\);/, 'and keeps what another part of the page wrote there');
  assert.match(desk, /<a className="o-desk-back" href="#overview" onClick=\{onBack\}>/);
  assert.equal((desk.match(/<Back onBack=\{desk\.onBack\} \/>/g) ?? []).length, 2);
  // Show it takes the Overview's own tile, run and picks away, so the card can't be under or behind one.
  assert.match(app, /useDesk\(\{[^\n]*\n\s*clear: \(\) => setWaiting\(s => \(\{ \.\.\.s, start: null, filter: null, open: null, all: false, run: closeRun\(s\.run\), picks: pausePicks\(s\.picks\) \}\)\) \}\);/);
});

test('a desk is called by its areas, and by its agent with none', () => {
  const names = tags => desksOf({ agents: [{ key: 'fern', name: 'Fern' }], tagOwners: Object.fromEntries(tags.map(t => [t, 'fern'])) })[0].name;
  assert.deepEqual([names([]), names(['Kite']), names(['Kite', 'Pond']), names(['Kite', 'Pond', 'Attic']), names(['Kite', 'Pond', 'Attic', 'Shed'])],
    ['Fern', 'Kite', 'Kite and Pond', 'Kite, Pond and Attic', 'Kite, Pond and 2 more']);
  assert.deepEqual(desksOf(null).map(d => d.key), [REST]);
});

// ---- the address ----

test('a desk has an address of its own, on the Overview\'s tab, and any other text after it is no desk', () => {
  assert.deepEqual(parseRoute('#desk/fern'), { tab: 'overview', item: null, desk: 'fern' });
  assert.deepEqual(parseRoute(deskHash(REST)), { tab: 'overview', item: null, desk: REST });
  for (const h of ['#desk', '#desk/', '#desk/Fern', '#desk/../x', '#desk/a/b', `#desk/${'a'.repeat(41)}`, '#desk/%20', '#desk/_other']) assert.deepEqual(parseRoute(h), { tab: 'overview', item: null, desk: '' }, h);
  for (const h of ['#overview', '', '#desks', '#desktop/x', '#nope']) assert.equal('desk' in parseRoute(h), false, h);
  for (const { key } of ROSTER.agents) assert.equal(parseRoute(deskHash(key)).desk, key);
  assert.equal(routeHash(parseRoute('#desk/fern')), '#overview', 'the tab\'s own address is the Overview');
  assert.equal(swipeTab({ tab: parseRoute('#desk/fern').tab, startX: 200, dx: -160, dy: 0, ms: 200, width: 390 }), 'board');
});

test('an old address says so, a page still loading does not, and an empty desk is good news', () => {
  const w = world({ todos: [ask('Kite')] });
  for (const key of ['', 'gone', 'nobody']) assert.equal(page(w, key).state, 'none', key);
  assert.equal(page({ ...w, payload: null }, 'fern').state, 'loading');
  assert.equal(page({ ...w, payload: { config: { status: 'unavailable', data: null } } }, 'gone').state, 'loading');
  assert.equal(page({ ...w, board: boardOf([], { loaded: false }) }, 'fern').state, 'loading');
  const quiet = page(w, 'moss');
  assert.deepEqual([quiet.state, quiet.name, quiet.unread, cardsIn(quiet.cards)], ['ok', 'Orchard', false, []]);
  assert.match(NO_DESK, /^There is no desk at this address\./);
  assert.match(NOTHING, /^Nothing here is waiting on you\.$/);
  assert.match(NOTHING_ON_BOARD, /on the board/);
});

// ---- the page ----

test('Coming up: this desk\'s dates for 14 days, its drafts and its jobs\' next runs, the soonest first', () => {
  const todos = [
    item('Kite', { due: day(3), title: 'In three days' }), ask('Pond', { due: day(0), title: 'Today at four', ask: { kind: 'do', what: 'Go.', time: '16:00' } }), item('Kite', { due: day(0), title: 'Today' }),
    item('Kite', { due: day(-2), title: 'Late' }), item('Kite', { due: day(COMING_DAYS), title: 'The last day' }), item('Kite', { due: day(COMING_DAYS + 1), title: 'Too far' }),
    item('Kite', { due: day(1), lane: 'done', title: 'Finished' }), item('Orchard', { due: day(1), title: 'Another desk\'s' }), item('Kite', { title: 'No date' })
  ];
  const crons = [{ label: 'test.kite-watch', nextRunAt: NOW + 2 * 3600e3 }, { label: 'test.orchard', nextRunAt: NOW + 3600e3 }, { label: 'test.spare', nextRunAt: NOW + 3600e3 }];
  const posts = applyPosts(NO_POSTS, { status: 'ok', owner: 'fern', reviewUrl: null, drafts: [{ id: day(1), text: 'First words. More.' }, { id: 'undated', text: 'x' }] });
  const at = (key, more = {}) => comingUp({ key, todos, posts, crons, jobs: JOBS, roster: ROSTER, now: NOW, ...more });
  assert.deepEqual(at('fern').map(r => [r.when, r.title, r.waits, r.late]), [
    ['Overdue Mon 05-18', 'Late', false, true], ['Today', 'Today', false, false], ['Today 12:00 PM', 'Kite watch', false, false], ['Today 4 PM', 'Today at four', true, false],
    ['Tomorrow', 'Post draft: First words', true, false], ['Sat 05-23', 'In three days', false, false], ['Wed 06-03', 'The last day', false, false]
  ]);
  assert.equal(at('fern', { away: [todos[1].id] }).find(r => r.title === 'Today at four').waits, false, 'put off, it is dated still and waits no more');
  assert.deepEqual(at('moss').map(r => r.title), ['Orchard round', 'Another desk\'s']);
  assert.deepEqual(at(REST).map(r => r.title), ['Spare job']);
  // A draft of nobody's, or of an owner who is gone, is dated on the last desk, where its card is.
  for (const owner of [null, 'gone']) {
    const lone = applyPosts(NO_POSTS, { status: 'ok', owner, reviewUrl: null, drafts: [{ id: day(1), text: 'Nobody\'s words.' }] });
    assert.deepEqual(at(REST, { posts: lone }).map(r => r.title), ['Spare job', 'Post draft: Nobody\'s words']);
    assert.ok(!at('fern', { posts: lone }).some(r => r.kind === 'post'));
  }
});

test('no date is ever behind Show all: only the jobs\' runs are cut', () => {
  const jobs = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`test.r${i}`, { name: `Run ${i}`, owner: 'fern' }]));
  const crons = Object.keys(jobs).map((label, i) => ({ label, nextRunAt: NOW + (i + 1) * 60e3 }));
  const todos = Array.from({ length: 12 }, () => item('Kite', { due: day(5) }));
  const v = page(world({ todos, payload: payloadOf({ crons: { status: 'ok', data: crons }, config: { status: 'ok', data: { roster: ROSTER, jobs } } }) }), 'fern');
  assert.equal(v.coming.length, 21);
  assert.deepEqual([v.comingFirst.filter(r => r.kind === 'item').length, v.comingFirst.filter(r => r.kind === 'job').length], [12, RUNS_SHOWN]);
});

test('Done this week: the newest first, seven days, and only the first sentence of its text', () => {
  const at = h => new Date(NOW - h * 3600e3).toISOString();
  const long = `${'Word '.repeat(60)}end.`;
  const todos = [
    item('Kite', { lane: 'done', doneAt: at(50), title: 'What was asked', text: 'The kite flies now. It was built in three rounds, and here is each of them.' }),
    item('Pond', { lane: 'done', doneAt: at(1), text: 'Filled.\nThen a list of notes.' }), item('Kite', { lane: 'done', doneAt: at(24 * 7 + 1), text: 'Too long ago.' }),
    item('Kite', { lane: 'done', text: 'No time.' }), item('Orchard', { lane: 'done', doneAt: at(2), text: 'Another desk\'s.' }), item('Kite', { lane: 'idea', doneAt: at(2), text: 'Open again.' }),
    item('Kite', { lane: 'done', doneAt: at(60), text: long }), item('Kite', { lane: 'done', doneAt: at(70), text: '', title: 'Only a title' })
  ];
  const rows = doneThisWeek({ key: 'fern', todos, roster: ROSTER, now: NOW });
  assert.deepEqual(rows.map(r => r.text), ['Filled', 'The kite flies now', firstSentence(long, DONE_MAX), 'Only a title']);
  assert.ok(rows[2].text.length <= DONE_MAX + 1);
  assert.ok(rows.every(r => !/three rounds|notes/.test(JSON.stringify(r))), 'the rest of the text goes nowhere');
  const v = page(world({ todos: Array.from({ length: 20 }, () => item('Kite', { lane: 'done', doneAt: at(3) })) }), 'fern');
  assert.deepEqual([v.done.length, v.doneFirst.length], [20, DONE_SHOWN]);
});

test('its jobs with their last verdict, the failed first, and every job is on one desk', () => {
  const last = NOW - 3600e3;
  const crons = [
    { label: 'test.kite-watch', state: 'ok', lastRunAt: last }, { label: 'test.k2', state: 'failed', lastRunAt: last }, { label: 'test.k3', state: 'failed', lastRunAt: last, ack: { until: 1 } },
    { label: 'test.k4', state: 'never' }, { label: 'test.k5', state: 'quiet', lastRunAt: last }, { label: 'test.k6' }, { label: 'other.thing', state: 'ok', lastRunAt: last }
  ];
  const jobs = { ...JOBS, ...Object.fromEntries(['k2', 'k3', 'k4', 'k5', 'k6', 'k7'].map(k => [`test.${k}`, { name: k, owner: 'fern' }])) };
  const rows = key => jobRows({ key, crons, jobs, roster: ROSTER, now: NOW });
  assert.deepEqual(rows('fern').map(r => [r.name, r.words, r.tone]), [
    ['k2', 'failed 9:00 AM', 'bad'], ['k3', 'failed 9:00 AM, acknowledged', 'idle'], ['k4', 'has not run yet', 'idle'], ['k5', 'ran 9:00 AM, its log is old', 'idle'],
    ['k6', 'no reading of it now', 'idle'], ['k7', 'not scheduled on the Mac mini now', 'idle'], ['Kite watch', 'ran OK 9:00 AM', 'ok']
  ]);
  // One that is running now after a failed run, and one that has been going for two hours.
  const said = over => { const [r] = jobRows({ key: 'fern', crons: [{ label: 'test.k2', lastRunAt: last, ...over }], jobs, roster: ROSTER, now: NOW }).filter(x => x.name === 'k2'); return [r.words, r.tone]; };
  assert.deepEqual(said({ state: 'quiet', held: true }), ['running now; the run before it failed', 'idle']);
  assert.deepEqual(said({ state: 'failed', stillRunning: true }), ['still running after 2 h; the run before it failed', 'bad']);
  assert.deepEqual(said({ state: 'failed', stillRunning: true, ack: { until: 1 } }), ['still running after 2 h; the run before it failed, acknowledged', 'idle']);
  assert.deepEqual(jobRows({ key: 'moss', crons: [{ label: 'a', state: 'ok', lastRunAt: last }, { label: 'z', state: 'failed', lastRunAt: last }], jobs: { a: { name: 'A', owner: 'moss' }, z: { name: 'Z', owner: 'moss' } }, roster: ROSTER, now: NOW }).map(r => r.name), ['Z', 'A'], 'by its verdict before its name');
  assert.deepEqual(rows(REST).map(r => r.name), ['Left job', 'Spare job', 'thing'], 'no owner, an owner gone from the roster, and one config has no name for');
  assert.equal(desksOf(ROSTER).flatMap(d => rows(d.key)).length, Object.keys(jobs).length + 1);
  // The jobs could not be read at all: said, and none is called fine.
  const v = page(world({ payload: payloadOf({ crons: { status: 'unavailable', error: 'no launchctl', data: null } }) }), 'fern');
  assert.match(v.jobsNote, /^Scheduled jobs: Unavailable: no launchctl\.$/);
  assert.deepEqual(v.jobs.map(j => j.tone), ['idle']);
});

// ---- a job that says nothing (build 42) ----

const HOUR = 3600e3;
// A job on a calendar, due once a day at 9, for the week `dueAt` covers.
const daily = (more = {}) => ({ label: 'test.kite-watch', state: 'ok', lastRunAt: NOW - HOUR, dueAt: [6, 5, 4, 3, 2, 1, 0].map(d => NOW - HOUR - d * 24 * HOUR), ...more });
const post = (agent, at) => ({ id: `p-${agent}-${at}`, agent, at, text: 'Words of a post.' });
const feedOf = (posts, more = {}) => ({ status: 'ok', posts, pinned: { brief: null, digest: null }, agents: ROSTER.agents.map(a => ({ key: a.key })), skipped: 0, unreadable: 0, dropped: 0, readAt: NOW, ...more });
const kite = (cron, feed) => jobRows({ key: 'fern', crons: [cron], jobs: JOBS, roster: ROSTER, now: NOW, feed }).find(r => r.name === 'Kite watch').words;

test('a job that ran well while its desk posted nothing says so, and only when that is known', () => {
  const old = post('fern', NOW - 30 * HOUR);
  assert.equal(SAID_NOTHING, 'posted nothing');
  assert.equal(kite(daily(), feedOf([old])), 'ran OK 9:00 AM, posted nothing');
  // An agent with no post at all in a Feed read whole.
  assert.equal(kite(daily(), feedOf([])), 'ran OK 9:00 AM, posted nothing');
  // Another desk's post at that minute is not this one's.
  assert.equal(kite(daily(), feedOf([old, post('moss', NOW - HOUR)])), 'ran OK 9:00 AM, posted nothing');
  // Its own post around the run: from an hour before the log last moved to ten minutes after.
  for (const at of [NOW - HOUR, NOW - HOUR - SAID_BEFORE_MS, NOW - HOUR + SAID_AFTER_MS]) assert.equal(kite(daily(), feedOf([old, post('fern', at)])), 'ran OK 9:00 AM', String(at - NOW));
  for (const at of [NOW - HOUR - SAID_BEFORE_MS - 1, NOW - HOUR + SAID_AFTER_MS + 1]) assert.equal(kite(daily(), feedOf([old, post('fern', at)])), 'ran OK 9:00 AM, posted nothing', String(at - NOW));
  // A pinned brief is a post too.
  assert.equal(kite(daily(), feedOf([old], { pinned: { brief: post('fern', NOW - HOUR), digest: null } })), 'ran OK 9:00 AM');
  assert.equal(kite(daily(), feedOf([old], { pinned: { brief: null, digest: post('fern', NOW - HOUR) } })), 'ran OK 9:00 AM');
  // Not known, so not said: no Feed yet, one that is off or was refused, one that does not list
  // this agent, one that left posts out or skipped a line it could not read (it may have been
  // this run's post), and one read before the run was over.
  const unknown = [null, undefined, feedOf([old], { status: 'off' }), feedOf([old], { status: 'missing' }), { status: 'ok' }, feedOf([old], { agents: [{ key: 'moss' }] }), feedOf([old], { agents: null }),
    feedOf([old], { dropped: 1 }), feedOf([old], { unreadable: 1 }), feedOf([old], { skipped: 1 }), feedOf([old], { readAt: NOW - HOUR + SAID_AFTER_MS - 1 }), feedOf([old], { readAt: undefined }), feedOf([old], { posts: null })];
  for (const [i, f] of unknown.entries()) assert.equal(kite(daily(), f), 'ran OK 9:00 AM', `unknown ${i}`);
  assert.equal(kite(daily(), feedOf([old], { readAt: NOW - HOUR + SAID_AFTER_MS })), 'ran OK 9:00 AM, posted nothing');
  // What the Feed holds of the agent starts after the run: an older post may be gone from it.
  assert.equal(kite(daily(), feedOf([post('fern', NOW - 20 * 60e3)])), 'ran OK 9:00 AM');
  // A post that is no post is not one, and is not what the Feed holds of the agent either.
  assert.equal(kite(daily(), feedOf([old, null, 'x', { agent: 'fern', at: 'soon' }, { agent: 5, at: NOW - HOUR }])), 'ran OK 9:00 AM, posted nothing');
  assert.equal(kite(daily(), feedOf([{ agent: 'fern', at: 'soon' }])), 'ran OK 9:00 AM, posted nothing');
  assert.deepEqual([SAID_BEFORE_MS, SAID_AFTER_MS], [60 * 60e3, 10 * 60e3]);
});

test('a long run that posted early did post: its posts count from the time it was due', () => {
  const old = post('fern', NOW - 30 * HOUR);
  // Due at 7, its log last moved at 9: a post five minutes into the run is two hours old by then.
  const long = (more = {}) => daily({ dueAt: [6, 5, 4, 3, 2, 1, 0].map(d => NOW - 3 * HOUR - d * 24 * HOUR), ...more });
  assert.equal(kite(long(), feedOf([old])), 'ran OK 9:00 AM, posted nothing');
  for (const at of [NOW - 3 * HOUR, NOW - 3 * HOUR + 5 * 60e3, NOW - 2 * HOUR - 1]) assert.equal(kite(long(), feedOf([old, post('fern', at)])), 'ran OK 9:00 AM', String(at - NOW));
  assert.equal(kite(long(), feedOf([old, post('fern', NOW - 3 * HOUR - 1)])), 'ran OK 9:00 AM, posted nothing', 'a post of before it was due is no post of this run');
  // What the Feed holds of the agent must then reach back past that time, not past the hour.
  assert.equal(kite(long(), feedOf([post('fern', NOW - 3 * HOUR + 1)])), 'ran OK 9:00 AM');
  assert.equal(kite(daily(), feedOf([post('fern', NOW - 2 * HOUR - 1)])), 'ran OK 9:00 AM, posted nothing', 'a run on its time keeps the hour');
  // A time it is due after the log last moved is no start of this run, in whatever order the times come.
  assert.equal(kite(long({ dueAt: [NOW - 10 * 60e3, NOW - 27 * HOUR, NOW - 3 * HOUR] }), feedOf([old, post('fern', NOW - 2.5 * HOUR)])), 'ran OK 9:00 AM');
  assert.equal(kite(long({ dueAt: [NOW - 10 * 60e3, NOW - 3 * HOUR, NOW - 27 * HOUR] }), feedOf([old, post('fern', NOW - 3 * HOUR - 1)])), 'ran OK 9:00 AM, posted nothing');
  // With no time it was due before that, the hour is all there is.
  assert.equal(kite(long({ dueAt: [NOW - 10 * 60e3] }), feedOf([post('fern', NOW - 2 * HOUR - 1)])), 'ran OK 9:00 AM, posted nothing');
  assert.equal(kite(long({ dueAt: [NOW - 10 * 60e3] }), feedOf([old, post('fern', NOW - 2 * HOUR)])), 'ran OK 9:00 AM');
});

test('only a calendar job due at most twice a day is called silent, and never one of the last desk', () => {
  const feed = feedOf([post('fern', NOW - 30 * HOUR), post('lead', NOW - 30 * HOUR)]);
  // A watcher on an interval has no due times; one due every hour has too many.
  assert.equal(kite(daily({ dueAt: [] }), feed), 'ran OK 9:00 AM');
  assert.equal(kite(daily({ dueAt: undefined }), feed), 'ran OK 9:00 AM');
  const times = n => Array.from({ length: n }, (_, i) => NOW - HOUR - i * 12 * HOUR);
  assert.equal(SAID_MAX_DUE, 14);
  assert.equal(kite(daily({ dueAt: times(14) }), feed), 'ran OK 9:00 AM, posted nothing');
  assert.equal(kite(daily({ dueAt: times(15) }), feed), 'ran OK 9:00 AM');
  assert.equal(kite(daily({ dueAt: [...times(14), null, 'x', NaN] }), feed), 'ran OK 9:00 AM, posted nothing', 'only times are counted');
  // A run whose time is not known.
  assert.equal(kite(daily({ lastRunAt: undefined }), feed), 'ran OK');
  assert.equal(kite(daily({ lastRunAt: null }), feedOf([])), 'ran OK');
  // Only of a run that went well: the other verdicts keep their words.
  assert.equal(kite(daily({ state: 'failed' }), feed), 'failed 9:00 AM');
  assert.equal(kite(daily({ state: 'quiet' }), feed), 'ran 9:00 AM, its log is old');
  assert.equal(kite(daily({ state: 'never' }), feed), 'has not run yet');
  // The last desk's jobs are nobody's: the Feed has no agent to look for.
  const rest = jobRows({ key: REST, crons: [daily({ label: 'test.spare' })], jobs: JOBS, roster: ROSTER, now: NOW, feed: feedOf([], { agents: [{ key: REST }] }) });
  assert.equal(rest.find(r => r.name === 'Spare job').words, 'ran OK 9:00 AM');
  assert.equal(saidNothing(feed, 'fern', daily()), true);
  assert.equal(saidNothing(feed, 'fern', null), false);
});

test('a job that was due today and has no run since says so, half an hour after its time', () => {
  const yesterday = NOW - 25 * HOUR; // 9:00 AM the day before
  const feed = feedOf([post('fern', NOW - 60 * HOUR)]);
  assert.equal(LATE_AFTER_MS, 30 * 60e3);
  assert.equal(kite(daily({ lastRunAt: yesterday }), feed), 'no run yet today, due 9:00 AM; last ran OK Tue 9:00 AM');
  assert.equal(jobRows({ key: 'fern', crons: [daily({ lastRunAt: yesterday })], jobs: JOBS, roster: ROSTER, now: NOW }).find(r => r.name === 'Kite watch').tone, 'idle');
  // It ran at its time, or within the lane's own grace before it.
  assert.equal(kite(daily({ lastRunAt: NOW - HOUR - 60e3 }), null), 'ran OK 8:59 AM');
  assert.equal(lateToday(daily({ lastRunAt: NOW - HOUR - 60e3 - 1 }), NOW), NOW - HOUR);
  // Not yet: its time was under half an hour ago, or is still to come.
  const at = min => daily({ lastRunAt: yesterday, dueAt: [NOW - 24 * HOUR - min * 60e3, NOW - min * 60e3] });
  assert.equal(lateToday(at(29), NOW), null);
  assert.equal(lateToday(at(30), NOW), NOW - 30 * 60e3);
  assert.equal(lateToday(at(-5), NOW), null);
  assert.equal(kite(at(29), feed), 'ran OK Tue 9:00 AM, posted nothing', 'yesterday\'s run is then the one spoken of');
  // Yesterday's time is not today's, and midnight is where today starts.
  const midnight = new Date(NOW).setHours(0, 0, 0, 0);
  assert.equal(lateToday(daily({ lastRunAt: NOW - 49 * HOUR, dueAt: [midnight - 1] }), NOW), null);
  assert.equal(lateToday(daily({ lastRunAt: NOW - 49 * HOUR, dueAt: [midnight] }), NOW), midnight);
  // Twice today: the newest of its times that is old enough.
  assert.equal(lateToday(daily({ lastRunAt: yesterday, dueAt: [NOW - 3 * HOUR, NOW - 2 * HOUR, NOW - 60e3] }), NOW), NOW - 2 * HOUR);
  assert.equal(lateToday(daily({ lastRunAt: NOW - 150 * 60e3, dueAt: [NOW - 2 * HOUR, NOW - 3 * HOUR] }), NOW), NOW - 2 * HOUR, 'in any order');
  // No run time known, an acknowledged job and a failed one are the lane's other verdicts.
  assert.equal(lateToday(daily({ lastRunAt: undefined }), NOW), null);
  assert.equal(lateToday(daily({ lastRunAt: yesterday, ack: { until: 1 } }), NOW), null);
  assert.equal(kite(daily({ lastRunAt: yesterday, state: 'failed' }), feed), 'failed Tue 9:00 AM');
  assert.equal(kite(daily({ lastRunAt: yesterday, state: 'quiet' }), feed), 'ran Tue 9:00 AM, its log is old');
  assert.equal(kite(daily({ lastRunAt: yesterday, state: undefined }), feed), 'no reading of it now');
  assert.equal(lateToday(null, NOW), null);
  assert.equal(lateToday({ dueAt: 'x' }, NOW), null);
});

test('a desk reads the Feed itself, when it opens and on a way back, and keeps what it knew on a failure', () => {
  const jsx = src('orbit/Desk.jsx').replace(/^\s*\/\/.*$/gm, '');
  assert.match(jsx, /const feed = useDeskFeed\(\);\s*const view = deskView\(\{ key: desk\.at, needs, payload, board, roster, posts, now, feed \}\);/);
  const hook = jsx.slice(jsx.indexOf('function useDeskFeed'), jsx.indexOf('export function Desk('));
  assert.match(hook, /getFeed\(\)\.then\(body => \{ if \(!over && body !== null && typeof body === 'object'\) setFeed\(\{ \.\.\.body, readAt: Date\.now\(\) \}\); \}, \(\) => \{\}\)/);
  assert.match(hook, /if \(document\.visibilityState === 'visible'\) read\(\);/);
  assert.match(hook, /read\(\);\s*document\.addEventListener\('visibilitychange', back\);\s*return \(\) => \{ over = true; document\.removeEventListener\('visibilitychange', back\); \};\s*\}, \[\]\);/);
  assert.doesNotMatch(hook, /setInterval|setTimeout/, 'no timer: the lines under Its jobs never move while he reads');
  // The view hands it to the one place that words a job.
  const w = world({ payload: payloadOf({ crons: { status: 'ok', data: [daily()] } }) });
  const view = feed => deskView({ key: 'fern', needs: needsOf({ payload: w.payload, board: w.board, roster: ROSTER, posts: NONE_POSTS, now: NOW }), payload: w.payload, board: w.board, roster: ROSTER, posts: NONE_POSTS, now: NOW, feed });
  assert.equal(view(feedOf([])).jobs.find(j => j.name === 'Kite watch').words, 'ran OK 9:00 AM, posted nothing');
  assert.equal(view(undefined).jobs.find(j => j.name === 'Kite watch').words, 'ran OK 9:00 AM');
});

test('an unread item in a list, no crons and an old server\'s config break nothing', () => {
  const w = world({ todos: [null, ask('Kite')], payload: { config: { status: 'ok', data: { roster: ROSTER } } } });
  assert.equal(page(w, 'fern').state, 'ok');
  assert.deepEqual(page(w, 'fern').jobs, []);
});

// ---- the same cards, on two screens ----

test('needs.js is the one place that counts: Needs you, the row and a desk are handed its answer', () => {
  const app = src('orbit/OrbitApp.jsx'), over = src('orbit/Overview.jsx'), panel = src('orbit/Waiting.jsx'), desk = src('orbit/Desk.jsx');
  assert.equal((app.match(/needsOf\(\{/g) ?? []).length, 1);
  assert.match(app, /const needs = isOverview \? tried\('overview', \(\) => needsOf\(/);
  assert.match(over, /<Waiting key="waiting" needs=\{needs\}/);
  assert.match(over, /<Desks key="desks" needs=\{needs\}/);
  assert.match(desk, /<Waiting needs=\{needs\} desk=\{\{ \.\.\.view, /);
  assert.match(panel, /const \{ cards, away \} = desk \?\? needs;/);
  for (const f of readdirSync(new URL('../src/orbit/', import.meta.url)).filter(x => /^(Desk|Desks|Waiting|Overview|useDesk)\.jsx?$/.test(x))) assert.doesNotMatch(src(`orbit/${f}`), /waitingCards\(|splitAway\(|homeCard\(/, `${f} makes no list of its own`);
  // No second copy of a card, an answer box or a send.
  for (const f of ['orbit/Desk.jsx', 'orbit/Desks.jsx', 'orbit/useDesk.js']) assert.doesNotMatch(src(f), /WaitCard|AnswerBox|HomeCard|PermissionCard|fetch\(|useAnswers|useBoard\b|\.answer\(|dangerouslySetInnerHTML/, f);
});

test('both screens read the same hooks: a desk is the Overview\'s own tab, and each read stays on', () => {
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const isOverview = !isBoard && !isChat && !isFeed;/);
  assert.match(app, /const desk = useDesk\(\{ at: isOverview \? route\.desk \?\? null : null,/);
  assert.match(app, /\{desk\.at !== null && <Desk /);
  assert.match(app, /\{isOverview && desk\.at === null && !onStand && <Overview /);
  assert.match(app, /onChanged=\{refresh\} reminders=\{reminders\} findings=\{findings\} answers=\{answers\} home=\{home\} posts=\{posts\} \/>\}\n {6}\{isOverview && desk/);
});

test('on a desk: no tiles, no whole-list lines, no number told, and the approval card only on the last', () => {
  const panel = src('orbit/Waiting.jsx');
  for (const s of ['{whole && <WordLine ', '{whole && <div role="group" aria-label="Show only"', '{whole && reminderGone', '{whole && view.places.length', ' && !covered && whole && <StoryQuestion ', '{whole && <Outcomes ', 'if (whole) tellNeeds(']) assert.ok(panel.includes(s), s);
  assert.match(panel, /const card = desk && !desk\.rest \? null : needs\.card;/);
  // Cards that refused themselves are the last desk's too, and another desk is not kept from saying it is empty by them.
  assert.ok(panel.includes('{!covered && (whole || desk.rest) && home?.state && <RefusedCards '));
  assert.match(panel, /const refused = \(whole \|\| desk\.rest\) && home\?\.state\?\.refused\?\.length > 0;/);
  // "Show it" where there is no such card leads to the Overview's, and what was open on the desk is closed there.
  assert.match(panel, /if \(elsewhere\) \{ setState\(close\); desk\.onApprovals\(\); return; \}/);
  const use = src('orbit/useDesk.js');
  assert.match(use, /toApprovals: \(\) => \{ to\.current = 'approval'; clear\(\); go\(\{ tab: 'overview' \}\); \}/);
  assert.match(use, /if \(from === null \|\| !home\) return;/, 'gone to the board, it stays as it was');
  assert.match(use, /\[from\]: leftDesk\(all\[from\] \?\? FRESH\)/, 'back on the Overview, nothing of it is open');
  assert.match(panel, /<PutOffList away=\{away\}/);
  // Words typed for a card that is on another desk are not lost here.
  assert.match(panel, /keptDrafts\(answers\.state, \[\.\.\.every\.due, \.\.\.every\.decide\][^\n]*\)\.filter\(k => whole \|\| desk\.mine\(k\.item\)\)/);
  assert.match(panel, /lostFindings\([^\n]*every\.alerts[^\n]*\.filter\(l => whole \|\| desk\.mineAlert\(l\.key\)\)/);
  const [here, there] = [ask('Kite'), ask('Orchard')];
  const w = world({ todos: [here, there] });
  assert.deepEqual([page(w, 'fern').mine(here.id), page(w, 'fern').mine(there.id), page(w, 'fern').mine('not-there'), page(w, REST).mine('not-there')], [true, false, false, true]);
  assert.deepEqual([page(w, 'moss').mineAlert('cron:launchd:test.orchard'), page(w, 'fern').mineAlert('cron:launchd:test.orchard')], [true, false]);
});

test('what is put off is on its own desk, and leaves both numbers', () => {
  const a = ask('Kite'), b = ask('Kite');
  const answers = { state: { can: true, away: { items: {} }, prints: {}, answers: {}, drafts: {} } };
  const w = world({ todos: [a, b], answers });
  assert.equal(row(w)[0].n, 2);
  // Put off for real: one question fewer on the chip, on the desk and in the total.
  const state = { ...NO_ANSWERS, can: true, away: cleanAway({ today: day(0), hour: 7, days: 30, items: [{ item: a.id, shown: 'a'.repeat(64), until: day(2), back: NOW + 2 * 864e5, due: '', priority: 'P2' }] }), prints: {} };
  const off = world({ todos: [a, b], answers: { state } });
  assert.deepEqual([row(off)[0].n, page(off, 'fern').count, total(off), page(off, 'fern').away.map(x => x.item)], [1, 1, 1, [a.id]]);
  w.needs.away.push({ item: a.id, title: 'x', until: day(2), back: 1 }, { item: 'gone', title: 'y', until: day(2), back: 2 });
  assert.deepEqual([page(w, 'fern').away.map(x => x.item), page(w, 'moss').away, page(w, REST).away.map(x => x.item)], [[a.id], [], ['gone']]);
});

// ---- the row and the page as drawn ----

test('the Overview has one new thing on it, and one line takes it away', () => {
  const over = src('orbit/Overview.jsx');
  assert.equal((over.match(/<Desks /g) ?? []).length, 1);
  assert.match(over, /flatMap\(k => \(k === 'waiting' \? \[parts\[k\], desks, week, owes, without\] : \[parts\[k\]\]\)\)/, 'right under Needs you');
  const jsx = src('orbit/Desks.jsx');
  assert.match(jsx, /if \(row\.length === 0\) return null;/);
  assert.match(jsx, /<a id=\{d\.id\} [^\n]* href=\{d\.href\} onClick=\{\(\) => proven\('desks'\)\}>/, 'a link, and a word that it was used');
  assert.doesNotMatch(jsx, /useState|useEffect/);
  assert.equal(jsx.match(/onClick/g).length, 1);
  const css = src('orbit/desks.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.o-desks-row \{[^}]*overflow-x: auto/, 'one line, that scrolls');
  assert.match(css, /\.o-desk-chip \{[^}]*min-height: 44px/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own colours, light and dark');
});

test('Ask about this desk only fills an empty message box, and Open its board picks the owner', () => {
  assert.equal(deskAsk('Kite and Pond'), 'About the Kite and Pond desk: ');
  const jsx = src('orbit/Desk.jsx');
  assert.match(jsx, /if \(outBox\.put\(deskAsk\(name\)\)\) toChat\(\); else setFull\(true\);/);
  assert.doesNotMatch(jsx, /\.send\(/);
  assert.match(jsx, /filters\.setPriority\(null\); filters\.setOwner\(own \? view\.key : null\);/);
  assert.match(jsx, /const own = view\.open && !view\.rest;/, 'an owner with nothing open has no chip to turn the filter off with');
});

test('the code names no desk: areas, agents and jobs come from config', () => {
  for (const f of ['lib/orbit/desks.js', 'lib/orbit/needs.js', 'orbit/Desk.jsx', 'orbit/Desks.jsx', 'orbit/useDesk.js']) {
    const code = src(f).replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, /localStorage|sessionStorage|console\.|https?:/, f);
  }
  const lib = src('lib/orbit/desks.js').replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/.*$/gm, '');
  assert.doesNotMatch(lib, /tagOwners\[|=== '(?!_rest|done|failed|never|quiet|ok|stale|unavailable|loading|none|job|string|object|late)[a-z]+'/, 'no area or agent written out');
});
