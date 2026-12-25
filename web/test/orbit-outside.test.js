// "Outside the setup" ("single pane" build 53): src/lib/orbit/outside.js, and what the row of desks
// and a desk do with it. Every project, agent and word here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { NO_OUTSIDE, applyOutside, applyOutsideFailure, outsideOn, chipWords, draftsLine, lineButton, OUTSIDE_AT } from '../src/lib/orbit/outside.js';
import { NO_POSTS, applyPosts, applyPostsFailure } from '../src/lib/orbit/review-queue.js';
import { FILES_MAX, LINES_MAX, TEXT_MAX } from '../../server/lib/outside.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const code = f => src(f).replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
const NOW = new Date(2026, 4, 20, 10, 0).getTime(); // a Wednesday
const HOUR = 3600e3;
const ROSTER = { agents: [{ key: 'fern', name: 'Fern Meadow' }, { key: 'moss', name: 'Moss' }], tagOwners: { Garden: 'fern', Pond: 'fern', Shed: 'moss' } };
const row = (more = {}) => ({ area: 'Garden', owner: 'fern', at: NOW - HOUR, state: 'ok', lines: [{ text: 'Twelve beds are dug.', to: null }], ...more });
const got = (...rows) => applyOutside(NO_OUTSIDE, { status: 'ok', rows });
const posts = (ids, more = {}) => applyPosts(NO_POSTS, { status: 'ok', owner: 'moss', reviewUrl: 'https://review.example.com', drafts: ids.map(id => ({ id, text: 'A draft.' })), ...more });
const on = (key, outside, p = NO_POSTS) => outsideOn(key, { outside, posts: p, now: NOW });
const words = (key, outside, p) => chipWords(on(key, outside, p));

test('a project\'s first line stands under its own chip, and how many more there are', () => {
  const o = got(row({ lines: [{ text: 'Twelve beds are dug.' }, { text: 'Rain on Friday.' }] }), row({ area: 'Shed', owner: 'moss', lines: [{ text: 'The roof is on.' }] }), row({ area: 'Pond', lines: [{ text: 'Three frogs.' }] }));
  assert.deepEqual(words('fern', o), { text: 'Twelve beds are dug.', silent: false, note: '2 more on its desk' });
  assert.deepEqual(words('moss', o), { text: 'The roof is on.', silent: false, note: null });
  assert.equal(words('reed', o), null);
  assert.deepEqual(on('fern', o).map(g => g.area), ['Garden', 'Pond']);
});

test('older than it said it is good for: as of when, in grey; so is everything after a read that failed', () => {
  const at = new Date(2026, 4, 19, 9, 0).getTime();
  assert.equal(words('fern', got(row({ state: 'old', at }))).note, 'as of Tue 9:00 AM');
  assert.equal(words('fern', got(row({ state: 'old', at, lines: [{ text: 'A.' }, { text: 'B.' }] }))).note, 'as of Tue 9:00 AM · 1 more on its desk');
  const failed = applyOutsideFailure(got(row({ at: NOW - HOUR })), { name: 'TimeoutError' });
  assert.equal(words('fern', failed).note, 'as of 9:00 AM');
  assert.equal(words('fern', applyOutside(failed, { rows: [row()] })).note, null, 'and a good read ends it');
});

test('14 days without a word: one line, with no words of theirs, and never before words that are there', () => {
  const silent = row({ state: 'silent', at: new Date(2026, 4, 3, 9).getTime(), lines: [{ text: 'Old words.' }] });
  assert.deepEqual(words('fern', got(silent)), { text: 'No word from Garden since May 3.', silent: true, note: null });
  assert.deepEqual(words('fern', got(silent, row({ area: 'Pond', lines: [{ text: 'Three frogs.' }] }))), { text: 'Three frogs.', silent: false, note: '1 more on its desk' });
});

test('a refusal takes the lines away; any other failure keeps them', () => {
  const o = got(row());
  for (const status of [401, 403, 404]) assert.deepEqual(applyOutsideFailure(o, { status }), NO_OUTSIDE);
  for (const err of [{ status: 500 }, null, new Error('x')]) assert.equal(applyOutsideFailure(o, err).rows.length, 1);
  for (const body of [null, {}, { rows: 'x' }]) assert.deepEqual(applyOutside(o, body), { ...o, failed: true });
  assert.deepEqual(applyOutside(o, { status: 'refused', rows: [] }), { failed: false, rows: [] });
});

test('the answer is checked again: a row or a line that is not one is left out', () => {
  const bad = [null, 'x', row({ area: 7 }), row({ area: ' ' }), row({ owner: null }), row({ at: 'x' }), row({ lines: [] }), row({ lines: [{ text: 'z'.repeat(TEXT_MAX + 1) }] }), row({ lines: [{ text: 7 }] }), row({ lines: [{ text: '  ' }] }), row({ lines: 'x' })];
  assert.deepEqual(got(...bad).rows, []);
  assert.equal(got(row({ lines: Array(9).fill({ text: 'A.' }) })).rows[0].lines.length, LINES_MAX);
  assert.equal(got(row({ lines: [{ text: 'A.', to: 'https://x.example.com' }] })).rows[0].lines[0].to, null);
  assert.ok(FILES_MAX >= 1);
});

// ---- the drafts, while their project has written nothing ----

test('with no file the page still says what it knows: the drafts that wait', () => {
  const none = got();
  assert.deepEqual(words('moss', none, posts(['2026-05-27', '2026-06-03'])), { text: '2 posts wait on your review, through Wed, Jun 3.', silent: false, note: null });
  assert.equal(draftsLine(posts(['2026-05-27']), '2026-05-20'), '1 post waits on your review, for Wed, May 27.');
  assert.equal(draftsLine(posts(['2026-05-20']), '2026-05-20'), '1 post waits on your review, for Wed, May 20.');
  assert.equal(draftsLine(posts(['2026-05-13', 'an-idea']), '2026-05-20'), '2 posts wait on your review.');
  assert.equal(draftsLine(posts(['2026-02-31']), '2026-02-01'), '1 post waits on your review.');
  assert.equal(words('fern', none, posts(['2026-05-27'])), null, 'on its owner\'s chip alone');
  assert.equal(words('moss', got(row({ area: 'Shed', owner: 'moss' })), posts(['2026-05-27'])).text, 'Twelve beds are dug.', 'its own words come first');
  const silent = got(row({ area: 'Shed', owner: 'moss', state: 'silent', at: NOW - 15 * 24 * HOUR }));
  assert.deepEqual(words('moss', silent, posts(['2026-05-27'])), { text: '1 post waits on your review, for Wed, May 27.', silent: false, note: '1 more on its desk' });
});

test('and says nothing of the drafts when there are none or they are not known', () => {
  for (const p of [NO_POSTS, posts([]), applyPosts(NO_POSTS, { status: 'off' }), applyPostsFailure(posts(['2026-05-27']), null), null, undefined]) assert.equal(words('moss', got(), p), null);
});

// ---- the two buttons ----

test('a line\'s button is this page\'s own: the review page at its known address, or a message begun', () => {
  const p = posts(['2026-05-27']);
  const at = (to, more = {}) => lineButton({ text: 'Say https://evil.example.com', to }, { area: 'Garden', owner: 'fern', posts: p, roster: ROSTER, ...more });
  assert.deepEqual(at('posts'), { kind: 'link', words: 'Open the drafts', href: 'https://review.example.com/' });
  assert.deepEqual(at('chat'), { kind: 'chat', words: 'Tell Fern', put: 'For Fern, about Garden: ' });
  assert.equal(at(null), null);
  for (const reviewUrl of [null, 'http://review.example.com', 'javascript:alert(1)']) assert.equal(at('posts', { posts: { ...p, reviewUrl } }), null);
  assert.equal(at('posts', { posts: null }), null);
});

// ---- as drawn ----

test('their words are text and nothing else: no markup, no link, no Markdown, and never in the message box', () => {
  const jsx = code('orbit/Outside.jsx');
  assert.doesNotMatch(jsx, /dangerouslySetInnerHTML|innerHTML|Markdown|Linked|Named|fetch\(|\.send\(/);
  assert.match(jsx, /<p className=\{g\.silent \? 'o-says-old' : undefined\} dir="auto">\{line\.text\}<\/p>/);
  assert.match(jsx, /<p className=\{says\.silent \? 'o-says-old' : undefined\} dir="auto">\{says\.text\}<\/p>/);
  assert.match(jsx, /if \(outBox\.put\(put\)\) \{ proven\('outside'\); toChat\(\); \} else setFull\(true\);/);
  assert.equal((jsx.match(/\btext\b/g) ?? []).length, 2, 'drawn in those two places alone');
  // Safari makes no call link of a number in them.
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /<meta name="format-detection" content="telephone=no" \/>/);
  // Under the chip, not in it: the chip is a link.
  assert.match(code('orbit/Desks.jsx'), /<\/a>\s*<ChipSays groups=\{d\.says\} \/>\s*<\/li>/);
});

test('one place on the Overview, and one word takes it out', () => {
  assert.equal(OUTSIDE_AT, 'chips');
  const jsx = code('orbit/Desks.jsx');
  assert.match(jsx, /const says = key => \(OUTSIDE_AT === 'chips' \? outsideOn\(key, \{ outside, posts, now \}\) : \[\]\);/);
  assert.match(code('orbit/Overview.jsx'), /<Desks key="desks" [^\n]* posts=\{posts\} now=\{now\} \/>/);
  assert.doesNotMatch(code('orbit/OrbitApp.jsx'), /outside/i);
});

test('on a desk they stand under the cards, so that new words move no button of a card', () => {
  const jsx = code('orbit/Desk.jsx');
  assert.ok(jsx.indexOf('<OutsidePart ') > jsx.indexOf('<Waiting needs='));
  assert.match(jsx, /<OutsidePart groups=\{outsideOn\(view\.key, \{ outside, posts: null, now \}\)\} owner=\{view\.key\} posts=\{posts\} roster=\{roster\} \/>/);
});

test('read when it shows, once a minute in view, and on a way back; nothing of it is kept on the device', () => {
  const hook = code('orbit/useOutside.js');
  assert.match(hook, /setInterval\(look, OUTSIDE_POLL_MS\)/);
  assert.match(hook, /if \(document\.visibilityState === 'visible'\) load\(\);/);
  assert.match(hook, /clearInterval\(timer\);/);
  for (const f of ['orbit/useOutside.js', 'orbit/outsideApi.js', 'orbit/Outside.jsx', 'lib/orbit/outside.js']) assert.doesNotMatch(code(f), /localStorage|sessionStorage|console\./, f);
  assert.match(code('orbit/outsideApi.js'), /fetch\('\/api\/outside', \{ cache: 'no-store'/);
  assert.doesNotMatch(code('orbit/outside.css'), /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own colours');
});
