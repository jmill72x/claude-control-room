// Asks of kind `word` (board c7492856): what waits for the owner's own words in the chat. The
// store's checks (`kind`, `asked`, and the item's `next`), that no route takes an answer for
// one, and what each reader of an ask's kind says of it. Throwaway stores in a temp folder,
// never the live board; every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTodoStore, InvalidBoardError, ASKED_AHEAD_MS } from '../todos.mjs';
import { createAnswers, asksOwner, needsWord, choiceOffered, questionPrint, QUESTION_CHANGED } from '../lib/answers.mjs';
import { createPutOff } from '../lib/put-off.mjs';
import { createSentStore } from '../lib/sent-store.mjs';
import { boardHits } from '../lib/proactive.mjs';
import { checkHit, proactiveText } from '../lib/proactive-text.mjs';
import { morningWords } from '../lib/morning-words.mjs';
import { questionText } from '../lib/answers.mjs';
import { questionText as pageQuestion } from '../../web/src/lib/orbit/answers.js';

const dir = () => mkdtempSync(join(tmpdir(), 'ccr-word-'));
const tmp = () => join(dir(), 'todos.json');
const onDisk = path => JSON.parse(readFileSync(path, 'utf8'));
const MADE = '2026-11-01T12:00:00.000Z';
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const item = (n, ask = {}, extra = {}) => ({
  id: ID(n), text: 'The new garden page.', title: `Garden page ${n}`, lane: 'idea', tag: 'Home', priority: 'P2', createdAt: MADE,
  ask: ask && { what: 'C&P the garden page.', why: 'Then it goes live.', kind: 'word', ...ask }, ...extra
});
const refusedWith = (what, list, path = tmp()) => assert.rejects(() => createTodoStore(path).save(list, { by: 'token' }), err => {
  assert.ok(err instanceof InvalidBoardError);
  assert.match(err.message, what);
  return true;
});

// ---- the store ----

test('a word ask is kept as sent, with when he was asked or without', async () => {
  const path = tmp();
  const list = [
    item(1, { asked: '2026-11-03T10:28:00-05:00' }), item(2, { asked: '2026-11-03T15:28:00.120Z' }), item(3),
    item(4, { asked: null, where: 'here', time: '16:00' }, { due: '2026-11-09' }), item(5, { kind: 'decide', asked: '' })
  ];
  assert.deepEqual(await createTodoStore(path).write(list), list);
  assert.deepEqual(onDisk(path), list);
});

test('`asked` goes only with kind word, and is an instant with its offset, not in the future', async () => {
  for (const kind of ['decide', 'do']) await refusedWith(/^item "[^"]+": ask\.asked goes only with kind "word"/, [item(1, { kind, asked: '2026-11-03T10:28:00-05:00' })]);
  for (const asked of ['2026-11-03', '2026-11-03T10:28:00', '10:28', 'now', 7, true, { at: 1 }, '2026-02-30T10:28:00Z']) {
    await refusedWith(/ask\.asked must be an ISO 8601 date and time with its offset/, [item(1, { asked })]);
  }
  const at = ms => new Date(Date.now() + ms).toISOString();
  await refusedWith(/ask\.asked is in the future: it is when he was asked/, [item(1, { asked: at(ASKED_AHEAD_MS + 5000) })]);
  assert.equal(ASKED_AHEAD_MS, 60_000);
  const near = [item(1, { asked: at(ASKED_AHEAD_MS - 20_000) })];
  assert.deepEqual(await createTodoStore(tmp()).save(near, { by: 'token' }).then(r => r.todos), near);
});

test('one already on the board is no refusal for the next save, whatever the clock says now', async () => {
  const path = tmp();
  const ahead = [item(1, { asked: new Date(Date.now() + 3600e3).toISOString() })];
  writeFileSync(path, JSON.stringify(ahead));
  await createTodoStore(path).save([...ahead, item(2, null)], { by: 'open' });
  assert.equal(onDisk(path).length, 2);
});

test('any other kind and any other field are still refused', async () => {
  await refusedWith(/ask\.kind must be "decide", "do" or "word"/, [item(1, { kind: 'Word' })]);
  await refusedWith(/ask\.when is not a field ask takes \(what, why, kind, time, where, asked\)/, [item(1, { when: 'soon' })]);
});

test('`next` is 1, 2 or 3 on one open item each, and null takes it off', async () => {
  const path = tmp(), store = createTodoStore(path);
  const list = [1, 2, 3].map(n => item(n, null, { next: n, ask: undefined })).map(t => { const { ask: _a, ...rest } = t; return rest; });
  assert.deepEqual((await store.save(list, { by: 'token' })).todos, list);
  for (const next of [0, 4, '1', 1.5, true, '', [1]]) await refusedWith(/next must be 1, 2 or 3, or null for none/, [item(1, null, { next })]);
  await refusedWith(/^next 2 is on items "[^"]+01" and "[^"]+03": each number goes on one item/, [item(1, null, { next: 2 }), item(2, null, { next: 1 }), item(3, null, { next: 2 })]);
  const off = (await store.save(list.map(t => (t.next === 2 ? { ...t, next: null } : t)), { by: 'token' })).todos;
  assert.deepEqual(off.map(t => Object.hasOwn(t, 'next')), [true, false, true], 'gone, not null');
});

test('a Done tap never fails for `next`: it comes off, and frees its number', async () => {
  const path = tmp(), store = createTodoStore(path);
  const list = [item(1, null, { next: 1 }), item(2, null, { priority: 'P1' })];
  await store.save(list, { by: 'device' });
  const tapped = [{ ...list[0], lane: 'done' }, list[1]];
  const done = (await store.save(tapped, { by: 'device' })).todos;
  assert.equal(done[0].lane, 'done');
  assert.equal(Object.hasOwn(done[0], 'next'), false);
  // The page's next save, made before it had read that answer: still with the old number.
  const again = (await store.save([tapped[0], { ...list[1], next: 1 }], { by: 'device' })).todos;
  assert.deepEqual(again.map(t => t.next), [undefined, 1]);
});

test('`next` on an item marked for agents can be set, changed and cleared without the token', async () => {
  const path = tmp(), store = createTodoStore(path);
  const marked = item(1, null, { bundle: true, owner: 'builder', due: '2026-12-30' });
  await store.save([marked], { by: 'token' });
  for (const next of [1, 3, null]) await store.save([{ ...marked, next }], { by: 'device' });
  assert.equal(Object.hasOwn(onDisk(path)[0], 'next'), false);
  await store.save([{ ...marked, next: 2 }], { by: 'token' });
  await store.save([{ ...marked, next: 2, lane: 'done' }], { by: 'device' });
  assert.equal(onDisk(path)[0].lane, 'done');
  assert.equal(Object.hasOwn(onDisk(path)[0], 'next'), false);
});

// ---- no answer, by any route ----

const NOW = Date.parse('2026-11-05T15:00:00.000Z');
const answersOver = (board, sent = []) => createAnswers({ store: { newest: () => sent, subscribe: () => () => {} }, board: async () => ({ todos: board }), archived: async () => [], online: () => true, now: () => NOW });

test('no choice, word or Not now is taken for one, by the rules the routes use', async () => {
  const t = item(1, { asked: '2026-11-03T10:28:00-05:00' });
  assert.equal(asksOwner(t), false);
  assert.equal(needsWord(t), true);
  assert.equal(needsWord({ ...t, lane: 'done' }), false);
  for (const c of ['yes', 'no', 'a', 'b', 'done', 'steps']) assert.equal(choiceOffered(item(1, { what: 'Pick: (a) one or (b) two' }), c), false, c);
  const answers = answersOver([t]);
  for (const choice of [null, 'yes', 'no', 'a', 'done', 'steps']) {
    const r = await answers.take({ item: t.id, shown: questionPrint(t), choice });
    assert.equal(r.ok, false, String(choice));
    assert.deepEqual([r.status, r.body.error], [409, QUESTION_CHANGED]);
  }
  const off = createPutOff({ store: createSentStore(join(dir(), 'put-off.json')), board: async () => ({ todos: [t] }), now: () => NOW, log: () => {} });
  await off.load();
  const r = await off.set({ item: t.id, shown: questionPrint(t), until: '2026-11-07' });
  assert.deepEqual([r.status, r.body.error], [409, QUESTION_CHANGED]);
  assert.equal(off.holds(t, NOW), false);
});

test('an answer to a question that then became a word ask: something else is asked now, never "asks nothing"; its hidden characters are counted', async () => {
  const was = item(1, { kind: 'decide' }), t = item(1, { what: 'C&P the\u00a0garden\u200b page.' });
  const sent = [{ id: 'm_answer01', seq: 1, from: 'jeff', kind: 'chat', at: NOW - 3600e3, text: 'Yes, do it.', state: 'delivered', meta: { about: { item: was.id, shown: questionPrint(was), choice: null, replaces: null } } }];
  assert.deepEqual((await answersOver([was], sent).list()).outcomes.list.map(o => o.status), ['waiting']);
  const now = await answersOver([t], sent).list();
  assert.deepEqual(now.outcomes.list.map(o => o.status), ['new']);
  assert.deepEqual(now.answers, []);
  assert.ok(now.hidden[t.id] > 0);
});

test('a question put off, then turned into a word ask, waits again', async () => {
  const was = item(1, { kind: 'decide', why: '' });
  let board = [was];
  const off = createPutOff({ store: createSentStore(join(dir(), 'put-off.json')), board: async () => ({ todos: board }), now: () => NOW, log: () => {} });
  await off.load();
  await off.set({ item: was.id, shown: questionPrint(was), until: '2026-11-07' });
  assert.equal(off.holds(was, NOW), true, 'the test puts it off');
  board = [item(1, { why: '' })];
  assert.equal(off.holds(board[0], NOW), false);
});

test('ask-print says that such an item takes no answer', () => {
  const path = tmp();
  writeFileSync(path, JSON.stringify([item(1)]));
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('../../bin/ask-print', import.meta.url)), ID(1), '--file', path], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /waits for his own words in the chat \(kind "word"\): its card takes no answer/);
});

test('the page and the server hash the same question for one', () => assert.equal(pageQuestion(item(1)), questionText(item(1))));

// ---- the lead's own check, and the words he hears ----

test('the proactive check counts it as an ask of its own kind, and asking him again restarts no stale clock', () => {
  const DAY = 86400e3, t = item(1, { asked: '2026-11-03T10:28:00-05:00' }, { priority: 'P1' });
  const first = boardHits({ todos: [t], now: NOW - 8 * DAY });
  const later = boardHits({ todos: [{ ...t, next: 1, ask: { ...t.ask, asked: '2026-11-05T09:00:00-05:00' } }], seen: first.seen, now: NOW });
  assert.deepEqual(later.hits.map(h => [h.rule, h.kind ?? null, h.days]), [['stale', null, 8], ['ask', 'word', 8]]);
  assert.equal(checkHit(later.hits[1]).kind, 'word');
  assert.match(proactiveText(later.hits, { now: NOW }), /1 ask waiting 3\+ days: \S+ \(P1, word, 8 d\)/);
});

test('Listen says what waits for his word first and by itself, and never that nothing waits beside it', () => {
  const now = new Date(2026, 10, 5, 8, 0).getTime();
  const words = todos => morningWords({ todos, feed: null, now, waits: { approvals: [], sessions: [] } }).text;
  const one = words([item(1)]);
  assert.match(one, /\. 1 thing is waiting for your word in the chat: Garden page 1\. Nothing else on the board is waiting on you\./);
  const both = words([item(1, { asked: '2026-11-05T07:30:00-05:00' }), item(2, { asked: '2026-11-04T07:30:00-05:00' }), item(3, { kind: 'do' }, { priority: 'P0' })]);
  assert.match(both, /2 things are waiting for your word in the chat\. First, Garden page 2\. Then, Garden page 1\. On the board, 1 thing needs you today: Garden page 3\./, 'the longest asked first');
  assert.match(words([item(1), item(2, { kind: 'do' }, { due: '2026-11-08' })]), /Nothing else on the board needs you today\./);
  assert.match(words([]), /Nothing on the board is waiting on you\./);
  assert.match(words(Array.from({ length: 7 }, (_, i) => item(i + 1))), /7 things are waiting for your word in the chat\..* And 2 more for your word\./);
});
