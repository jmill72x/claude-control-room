// An old board never reads as an empty list (src/lib/orbit/list-age.js, waiting.js; NEXT §166).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { listAge, ageState, sureCount, unsureEmpty, asOfLine } from '../src/lib/orbit/list-age.js';
import { waitingCards, waitingView } from '../src/lib/orbit/waiting.js';
import { runView, startRun } from '../src/lib/orbit/question-run.js';
import { OLD_MS, BACK_MS } from '../src/lib/orbit/awake.js';

const NOW = new Date(2026, 11, 22, 15, 0).getTime();
const MIN = 60e3;
const ROSTER = { agents: [{ key: 'lead', name: 'Inventlead', role: 'Lead' }] };
const PUSH = { status: 'ok', data: { configured: true, repos: [] }, error: null };
// `board`, `dash`: how long ago each was last read; `back`: how long ago the page came back.
const age = ({ board = 0, dash = 0, back = 9e6, known = true } = {}) => listAge({ boardAt: NOW - board, dashAt: known ? NOW - dash : null, since: NOW - back, now: NOW });
const cardsOf = (items = [], over = {}) => waitingCards({ items, today: '2026-12-22', roster: ROSTER, toPushEnv: PUSH, now: NOW, ...over });
const ask = { id: 'a', lane: 'idea', text: 'Water the ferns.', ask: { kind: 'do', what: 'Water them.' } };
const alert = { key: 'cron:x', kind: 'cron', text: 'The invented job failed' };
const tile = (view, id) => view.tiles.find(t => t.id === id).n;
const OLD = 18 * MIN;

test('a good read, and a caller that asks for no age: nothing is changed', () => {
  for (const a of [null, age(), age({ board: OLD_MS, dash: OLD_MS })]) {
    const v = waitingView(cardsOf(), { age: a });
    assert.deepEqual([v.count, v.asOf, v.empty, v.unsure, tile(v, 'due'), tile(v, 'alerts')], [0, null, 'Your list is empty.', false, 0, 0]);
  }
});

test('an old board: no zero and no "empty", but that it is not known and since when', () => {
  const v = waitingView(cardsOf(), { age: age({ board: OLD }) });
  assert.deepEqual([v.count, v.empty, v.unsure, v.asOf], [null, 'Your list isn\'t known: the board was last read 2:42 PM.', true, null]);
  assert.deepEqual(['due', 'decide', 'push', 'alerts'].map(id => tile(v, id)), [null, null, 0, 0], 'the tiles from the read that is good keep their zero');
  const old = [age({ dash: OLD }), age({ board: OLD, dash: OLD + MIN })].map(a => waitingView(cardsOf(), { age: a }));
  assert.deepEqual(old.map(o => o.empty), ['Your list isn\'t known: the alerts were last read 2:42 PM.', 'Your list isn\'t known: the board and the alerts were last read 2:41 PM.']);
  assert.deepEqual(['due', 'decide', 'push', 'alerts'].map(id => tile(old[0], id)), [0, 0, null, null]);
  assert.match(unsureEmpty(age({ board: 25 * 60 * MIN }), null), /last read 2:00 PM yesterday\.$/);
});

test('cards of an old list stay, with their count, under the time they are from', () => {
  const v = waitingView(cardsOf([ask]), { age: age({ board: OLD }) });
  assert.deepEqual([v.count, v.asOf, v.shown.length, v.empty, tile(v, 'decide'), tile(v, 'due')], [1, 'This list is as of 2:42 PM, when the board was last read.', 1, null, 1, null]);
  assert.equal(waitingView(cardsOf([], { alerts: [alert] }), { age: age({ board: OLD, dash: OLD }) }).asOf, 'This list is as of 2:42 PM, when the board and the alerts were last read.');
  assert.equal(asOfLine(age({ board: OLD, back: 0 })), null, 'not while it is being read again');
});

test('a picked tile or place answers for its own read', () => {
  const a = age({ board: OLD });
  const empty = filter => { const v = waitingView(cardsOf([], { alerts: filter === 'push' ? [alert] : [] }), { filter, age: a }); return [v.empty, v.unsure]; };
  const unknown = ['Not known: the board was last read 2:42 PM.', true];
  for (const f of ['due', 'decide', 'word', 'place:mini']) assert.deepEqual(empty(f), unknown, f);
  assert.deepEqual(empty('alerts'), ['No alert is raised, and no session is waiting on you.', false]);
  assert.deepEqual(empty('push'), ['Nothing is staged to commit, and nothing is waiting to be pushed.', false]);
  assert.deepEqual(empty('posts'), ['No post draft is waiting on you.', false], 'the drafts have a read of their own');
  assert.equal(waitingView(cardsOf(), { filter: 'alerts', age: age({ dash: OLD }) }).empty, 'Not known: the alerts were last read 2:42 PM.');
});

test('a page just back says it is checking, and an answer that never came is being checked', () => {
  const back = age({ board: OLD, dash: OLD, back: BACK_MS - 1 });
  const v = waitingView(cardsOf(), { age: back });
  assert.deepEqual([v.count, v.empty, v.unsure, v.asOf], [null, 'Checking your list…', true, null]);
  assert.equal(waitingView(cardsOf(), { filter: 'due', age: back }).empty, 'Checking…');
  assert.equal(waitingView(cardsOf([ask]), { age: back }).count, 1, 'a count of cards that are there stays');
  // The board is read, the dashboard's answer is not here yet: only the board is claimed.
  const first = waitingView(cardsOf([], { toPushEnv: undefined }), { age: age({ known: false }) });
  assert.deepEqual([first.count, first.empty, first.unsure, tile(first, 'alerts'), tile(first, 'due')], [null, 'Nothing on the board is on your list.', false, null, 0]);
  const both = waitingView(cardsOf([], { toPushEnv: undefined }), { age: age({ known: false, board: OLD }) });
  assert.equal(both.empty, 'Your list isn\'t known: the board was last read 2:42 PM.');
  assert.equal(ageState(age({ known: false }), 'alerts'), 'checking');
  assert.deepEqual([sureCount(0, null, null), sureCount(2, back, null)], [0, 2]);
});

test('the end of Answer one at a time does not say "nothing" from an old board either', () => {
  const answers = { can: true, online: true, held: {}, drafts: {}, notes: {}, away: null, trace: {} };
  const run = { ...startRun(null, []), open: true, current: null };
  const end = unsure => runView(run, cardsOf(), { open: [], answers, now: NOW, unsure }).still;
  assert.equal(end(null), 'Nothing is open now.');
  assert.equal(end(unsureEmpty(age({ board: OLD }), 'decide')), 'Not known: the board was last read 2:42 PM.');
});

test('the panel hands both reads over and draws a dash, the line and no tick', () => {
  const jsx = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.match(readFileSync(new URL('../src/lib/orbit/needs.js', import.meta.url), 'utf8'), /const age = loading \? null : listAge\(\{ boardAt: board\.readAt, dashAt: payloadAt, since, now \}\);/);
  assert.match(jsx, /\{loading \|\| number === null \? '—' : number\}/);
  assert.match(jsx, /\{view\.asOf && <p className="o-wait-asof">\{view\.asOf\}<\/p>\}/);
  assert.match(jsx, /\{!view\.unsure && !desk\?\.unread && <svg className="o-wempty-ok"/);
  assert.match(jsx, /unsure: unsureEmpty\(age, 'decide'\) \?\? \(whole \? null : NO_ASKS_HERE\) \}\)/);
});
