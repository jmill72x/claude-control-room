// An ask's `where` (board 44267fad): where the owner has to be to do it. The store's check,
// that every other writer keeps it, and that it changes nothing an ask already meant (its
// answers' print, the proactive check's clocks and words). Throwaway stores in a temp
// folder, never the live board; every item is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTodoStore, InvalidBoardError, ASK_PLACES } from '../todos.mjs';
import { createHandler } from '../routes.mjs';
import { questionPrint } from '../lib/answers.mjs';
import { boardHits } from '../lib/proactive.mjs';
import { questionText } from '../../web/src/lib/orbit/answers.js';
import { PLACES, NO_PLACE } from '../../web/src/lib/orbit/places.js';
import { withPriority, withDue, applyEdit, editFields } from '../../web/src/lib/orbit/board.js';
import * as mod from '../../mod/hooks/model.js';

const tmp = () => join(mkdtempSync(join(tmpdir(), 'ccr-place-')), 'todos.json');
const onDisk = path => JSON.parse(readFileSync(path, 'utf8'));
const MADE = '2026-11-01T12:00:00.000Z';
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const item = (n, ask, extra = {}) => ({ id: ID(n), text: 'Read the meter by the door.', title: 'Read the meter', lane: 'idea', tag: 'Home', priority: 'P1', createdAt: MADE, ask: { what: 'Read the meter.', kind: 'do', ...ask }, ...extra });

test('each place is stored and returned as sent, and an ask with none still saves', async () => {
  const path = tmp();
  assert.deepEqual(ASK_PLACES, ['here', 'mini', 'pi', 'web']);
  const list = [
    ...ASK_PLACES.map((where, i) => item(i, { where })),
    item(10, {}), item(11, { where: '' }), item(12, { where: null })
  ];
  assert.deepEqual(await createTodoStore(path).write(list), list);
  assert.deepEqual(onDisk(path), list, 'and nothing is added to an ask that names no place');
});

test('any other place is refused by item and by name, over HTTP too, and nothing is written', async () => {
  const path = tmp();
  const store = createTodoStore(path);
  await store.write([item(1, { where: 'mini' })]);
  const before = readFileSync(path, 'utf8');
  for (const where of ['Mini', ' mini', 'office', 'none', 7, false, true, ['mini'], { at: 'mini' }]) {
    await assert.rejects(
      () => store.write([item(1, { where })]),
      err => err instanceof InvalidBoardError && err.message === `item "${ID(1)}": ask.where must be "here", "mini", "pi" or "web", or empty for none`,
      JSON.stringify(where));
  }
  const server = createServer(createHandler({ cache: null, todos: store, config: {} }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/todos`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([item(1, { where: 'office' })]) });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /ask\.where must be/);
  } finally { await new Promise(r => server.close(r)); }
  assert.equal(readFileSync(path, 'utf8'), before);
  await assert.rejects(() => store.write([item(1, { place: 'mini' })]), /ask\.place is not a field ask takes \(what, why, kind, time, where, asked\)/);
});

test("the page's edits and the mod's keep an ask's place, and so does a restore of an older copy", async () => {
  const t = item(1, { where: 'pi', why: 'It is on the shelf.' });
  const edits = {
    'page: priority': withPriority(t, 'P2'),
    'page: due': withDue(t, '2026-12-30'),
    'page: words': applyEdit(t, { ...editFields(t), title: 'Read the other meter' }),
    'page: lane': { ...t, lane: 'doing' },
    'mod: priority': mod.updateItem([t], t.id, mod.cyclePriority)[0],
    'mod: stage': mod.updateItem([t], t.id, mod.advanceStage)[0],
    'mod: due': mod.updateItem([t], t.id, x => mod.withDue(x, '2026-12-30'))[0]
  };
  const path = tmp();
  const store = createTodoStore(path);
  await store.write([t]);
  for (const [name, edited] of Object.entries(edits)) {
    assert.notDeepEqual(edited, t, `${name} changed the item`);
    const [saved] = await store.write([edited]);
    assert.deepEqual(saved.ask, t.ask, name);
  }
  await store.write([item(1, {})]);
  const [copy] = await store.copies();
  await store.restore(copy.file);
  assert.deepEqual(onDisk(path)[0].ask, t.ask);
});

test("the page's places are the server's, plus one for an ask that names none", () => {
  assert.deepEqual(PLACES.map(p => p.id), [...ASK_PLACES, NO_PLACE]);
  assert.equal(ASK_PLACES.includes(NO_PLACE), false, 'no ask can be saved as the group for none');
});

test('a label is not a new question: an answer already given still stands', () => {
  const bare = item(1, {});
  for (const where of ASK_PLACES) {
    assert.equal(questionPrint(item(1, { where })), questionPrint(bare), where);
    assert.equal(questionText(item(1, { where })), questionText(bare), where);
  }
});

test("a label starts no clock again in the proactive check, and its hits don't say the place", () => {
  const DAY = 24 * 3600e3;
  const T0 = new Date(2026, 10, 18, 10).getTime();
  const first = boardHits({ todos: [item(1, {}, { lane: 'doing' })], now: T0 });
  const later = todos => boardHits({ todos, seen: first.seen, now: T0 + 30 * DAY });
  const bare = later([item(1, {}, { lane: 'doing' })]);
  assert.deepEqual(bare.hits.map(h => h.rule).sort(), ['ask', 'stale']);
  const labelled = later([item(1, { where: 'mini' }, { lane: 'doing' })]);
  assert.deepEqual(labelled.hits, bare.hits);
  assert.deepEqual(labelled.seen, bare.seen);
  // The rest of the ask still counts as an edit.
  assert.deepEqual(later([item(1, { where: 'mini', time: '09:00' }, { lane: 'doing' })]).hits.map(h => h.rule), ['ask']);
});

test('a board file from before the field reads and saves as it was', async () => {
  const path = tmp();
  const old = [item(1, {}), item(2, { why: 'It is due.', time: '09:30', kind: 'decide' })];
  writeFileSync(path, JSON.stringify(old));
  const store = createTodoStore(path);
  assert.deepEqual(await store.write(onDisk(path)), old);
});
