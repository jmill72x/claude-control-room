// The post drafts in Needs you (board 73fbf9a2): the page's side of GET /api/review-queue.
// Every draft, name and address here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_POSTS, applyPosts, applyPostsFailure, reviewHref, dateWords, postFacts, postCards, postsView, READ_HERE, HELD_HERE, UNCHECKED_POSTS } from '../src/lib/orbit/review-queue.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';

const TODAY = '2026-10-21'; // a Wednesday
const ROSTER = { agents: [{ key: 'lead', name: 'Lead' }, { key: 'writer', name: 'Wren' }] };
const URL_ = 'https://review.example.com';
const draft = (id, extra = {}) => ({ id, title: `Title of ${id}`, text: 'Invented words.', created: new Date(2026, 9, 2, 9, 0).getTime(), editedAt: null, dryRun: false, media: null, held: false, ...extra });
const body = (drafts, extra = {}) => ({ status: 'ok', reviewUrl: URL_, owner: 'writer', drafts, unreadable: 0, more: 0, ...extra });
const state = (drafts, extra) => applyPosts(NO_POSTS, body(drafts, extra));
const cardsOf = s => postCards(s, { today: TODAY, roster: ROSTER });
const ENV = { data: { configured: true, repos: [] }, status: 'ok', error: null };
const all = (posts, extra = {}) => waitingCards({ items: [], today: TODAY, roster: ROSTER, toPushEnv: ENV, posts, ...extra });

test('a draft is one card: its title, its date, its words in full, and the way to the review page', () => {
  const text = 'First line.\n\n<b>Not bold</b> **nor this**';
  const [c] = cardsOf(state([draft('2026-10-28', { text, media: 'image', editedAt: new Date(2026, 9, 20, 8, 0).getTime() })]));
  assert.equal(c.group, 'posts');
  assert.equal(c.look, 'post');
  assert.equal(c.chip, 'Post');
  assert.equal(c.title, 'Title of 2026-10-28');
  assert.equal(c.sub, 'Dated Wed 10-28');
  assert.equal(c.what, READ_HERE);
  assert.equal(c.owner.name, 'Wren');
  assert.equal(c.itemId, null);
  assert.equal(c.post.text, text, 'the words untouched');
  assert.equal(c.post.href, `${URL_}/review/2026-10-28`);
  assert.equal(c.post.facts, `${text.length} characters · last edited Tue 10-20 · has an image`);
});

test('hidden characters the server counted are said on the card, and the text stays as it came', () => {
  const text = `Plain${String.fromCodePoint(0x200b, 0x202e)} words`;
  const [c] = cardsOf(state([draft('x1', { text, hidden: 2 })]));
  assert.match(c.post.facts, /^13 characters · has 2 hidden characters · /);
  assert.equal(c.post.text, text);
  for (const hidden of [0, undefined, null, -1, 1.5, '2']) assert.ok(!cardsOf(state([draft('x1', { hidden })]))[0].post.facts.includes('hidden'), String(hidden));
});

test("a held draft says so in place of the usual line, and keeps its date and link", () => {
  const [c] = cardsOf(state([draft('2026-10-20', { held: true })]));
  assert.equal(c.what, HELD_HERE);
  assert.equal(c.sub, 'On hold · 1 day past its date');
  assert.equal(c.post.href, `${URL_}/review/2026-10-20`);
  assert.equal(cardsOf(state([{ ...draft('x1'), held: undefined }]))[0].what, HELD_HERE, 'no plain no is held');
});

test('a date id reads as today, ahead (with another year) or days past; any other id has no date', () => {
  assert.equal(dateWords('2026-10-21', TODAY), 'Dated today');
  assert.equal(dateWords('2026-10-22', TODAY), 'Dated Thu 10-22');
  assert.equal(dateWords('2026-10-25', TODAY), 'Dated Sun 10-25');
  assert.equal(dateWords('2027-01-02', TODAY), 'Dated Sat 2027-01-02');
  assert.equal(dateWords('2026-10-20', TODAY), '1 day past its date');
  assert.equal(dateWords('2026-10-03', TODAY), '18 days past its date');
  for (const id of ['phone-test', '2026-02-31', '2026-10-21-b', '', null]) assert.equal(dateWords(id, TODAY), null, String(id));
  assert.equal(cardsOf(state([draft('phone-test')]))[0].sub, null);
});

test('the facts: characters as the review page counts them, when written or last edited, media, a dry run', () => {
  assert.equal(postFacts(draft('a', { text: 'x' })), '1 character · written Fri 10-02');
  assert.equal(postFacts(draft('a', { text: '😀', created: null })), '2 characters');
  assert.equal(postFacts(draft('a', { text: 'xy', hidden: 1 })), '2 characters · has 1 hidden character · written Fri 10-02');
  assert.match(postFacts(draft('a', { media: 'video' })), /has a video$/);
  assert.match(postFacts(draft('a', { media: 'file' })), /has a file$/);
  assert.match(postFacts(draft('a', { dryRun: true })), /a dry run: approving it posts nothing$/);
});

test('no title: the first line of the words, cut at 80', () => {
  const title = text => cardsOf(state([draft('a', { title: null, text })]))[0].title;
  assert.equal(title('\n  The first line.  \nThe second.'), 'The first line.');
  assert.equal([...title('f'.repeat(200))].length, 80);
  assert.equal(title(' \n '), 'A draft with no title');
});

test('the link: plain https and a real id only, else none', () => {
  assert.equal(reviewHref(`${URL_}/`, 'a-1'), `${URL_}/review/a-1`);
  assert.equal(reviewHref(`${URL_}/posts`, 'a-1'), `${URL_}/posts/review/a-1`);
  assert.equal(reviewHref(URL_), `${URL_}/`);
  for (const u of ['javascript:alert(1)', 'http://review.example.com', 'https://a:b@review.example.com', 'https://a@review.example.com', 'https://:b@review.example.com', `${URL_}/?x=1`, `${URL_}/#x`, '/review', null, undefined]) assert.equal(reviewHref(u, 'a-1'), null, String(u));
  for (const id of ['../admin', 'a/b', 'a?b', '', 'a.b', '-a', 'a'.repeat(65), 7]) assert.equal(reviewHref(URL_, id), null, String(id));
});

test('a draft the page can not trust is counted with the unread ones, and they get a card that says so', () => {
  const s = state([draft('good'), draft('../bad'), { id: 'x' }, null], { unreadable: 1, more: 2 });
  assert.equal(s.unreadable, 4);
  const cards = cardsOf(s);
  assert.deepEqual(cards.map(c => c.key), ['post:good', 'post-files']);
  assert.equal(cards[1].title, "4 draft files couldn't be read here, and 2 more drafts not shown here");
  assert.equal(cards[1].post.href, `${URL_}/`);
  assert.equal(cards[1].post.text, null);
  assert.equal(cardsOf(state([], { unreadable: 1 }))[0].title, "1 draft file couldn't be read here");
  assert.equal(cardsOf(state([], { more: 1 }))[0].title, '1 more draft not shown here');
});

test('an owner the roster lacks shows by key, as on every other card; none shows none', () => {
  assert.equal(cardsOf(state([draft('a')], { owner: 'stranger' }))[0].owner.name, 'stranger');
  assert.equal(cardsOf(state([draft('a')], { owner: null }))[0].owner, null);
});

test('off, or a refusal, is no drafts and nothing said; any other failure keeps the last ones and says so', () => {
  const had = state([draft('a')]);
  assert.deepEqual(applyPosts(had, { status: 'off', drafts: [] }).drafts, []);
  for (const status of [401, 403, 404]) {
    const s = applyPostsFailure(had, { status });
    assert.deepEqual([s.known, s.failed, s.drafts], [true, false, []], String(status));
  }
  const failures = [applyPostsFailure(had, { status: 500 }), applyPostsFailure(had, new TypeError('no network')), applyPosts(had, body([], { status: 'missing' })), applyPosts(had, body([], { status: 'refused' })), applyPosts(had, null), applyPosts(had, { status: 'ok' })];
  for (const s of failures) {
    assert.equal(s.failed, true);
    assert.deepEqual(s.drafts.map(d => d.id), ['a'], 'kept');
    const v = postsView(s, { today: TODAY, roster: ROSTER });
    assert.deepEqual([v.cards.length, v.notes, v.unsure], [1, [UNCHECKED_POSTS], true]);
  }
  assert.equal(applyPosts(failures[0], body([])).failed, false, 'the next good answer clears it');
});

test('Needs you counts the drafts, puts them after the heals and before the rest, and has a Posts tile only while they wait', () => {
  const items = [{ id: 'due', text: 'Due.', lane: 'idea', due: '2026-10-22', ask: { what: 'Do it.', why: 'x', kind: 'do' } }];
  const cards = all(state([draft('2026-10-03'), draft('2026-10-28')]), { items });
  const v = waitingView(cards);
  assert.equal(v.total, 3);
  assert.deepEqual(v.shown.map(c => c.key), ['post:2026-10-03', 'post:2026-10-28', cards.due[0].key]);
  assert.deepEqual(v.tiles.filter(t => t.id === 'posts'), [{ id: 'posts', label: 'Posts', n: 2 }]);
  const only = waitingView(cards, { filter: 'posts' });
  assert.deepEqual(only.shown.map(c => c.group), ['posts', 'posts']);
  assert.match(only.showing, /to review/);
  const heal = { key: 'h', group: 'heals' };
  assert.equal(waitingView({ ...cards, heals: [heal] }).shown[0], heal);
  const none = all(state([]));
  assert.equal(waitingView(none).tiles.some(t => t.id === 'posts'), false);
  assert.equal(waitingView(none, { filter: 'posts' }).tiles.some(t => t.id === 'posts'), true, 'the picked tile stays, to be let go');
  assert.equal(waitingView(none, { filter: 'posts' }).empty, 'No post draft is waiting on you.');
});

test('"Nothing is waiting" is said only when the drafts were read, and the failed-read line only where they belong', () => {
  assert.notEqual(waitingView(all(state([]))).empty, null);
  assert.notEqual(waitingView(all(null)).empty, null, 'a page with no drafts at all says it as before');
  assert.equal(waitingView(all(NO_POSTS)).empty, null, 'not before the first answer');
  assert.deepEqual(waitingView(all(NO_POSTS)).notes, []);
  const failed = all(applyPostsFailure(NO_POSTS, { status: 500 }));
  for (const filter of [null, 'posts']) {
    assert.equal(waitingView(failed, { filter }).empty, null);
    assert.deepEqual(waitingView(failed, { filter }).notes, [UNCHECKED_POSTS]);
  }
  assert.deepEqual(waitingView(failed, { filter: 'push' }).notes, []);
  assert.notEqual(waitingView(failed, { filter: 'alerts' }).empty, null);
});

test('the page shows the words as text, links out safely, and has no way to answer a draft', () => {
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  const jsx = read('Waiting.jsx');
  const at = jsx.indexOf('function PostBody(');
  const post = jsx.slice(at, jsx.indexOf('\n}\n', at));
  assert.ok(at > 0);
  assert.match(post, /<div className="o-wpost-text" dir="auto">\{post\.text\}<\/div>/);
  assert.match(post, /href=\{post\.href\} target="_blank" rel="noopener noreferrer"/);
  assert.equal(/dangerouslySetInnerHTML|Markdown|onClick|<button|<form/.test(post), false);
  assert.equal(/dangerouslySetInnerHTML/.test(jsx), false);
  assert.match(jsx, /\{card\.post && <PostBody post=\{card\.post\} \/>\}/);
  const api = read('reviewApi.js');
  assert.equal((api.match(/fetch\(/g) ?? []).length, 1);
  assert.equal(/method:|\b(POST|PUT|PATCH|DELETE)\b/.test(api), false);
  assert.match(read('OrbitApp.jsx'), /const posts = useReviewQueue\(\{ active: isOverview \}\);/);
  assert.match(read('OrbitApp.jsx'), /<Overview (?:(?!\/>)[\s\S])* home=\{home\} posts=\{posts\} \/>/);
  assert.match(read('Overview.jsx'), /<Waiting [^\n]*needs=\{needs\} [^\n]*home=\{home\} \/>/);
  assert.match(readFileSync(new URL('../src/lib/orbit/needs.js', import.meta.url), 'utf8'), /loops: payload\?\.loops, posts, now\n/);
});
