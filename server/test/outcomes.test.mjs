// What came of each answer (lib/answers.mjs, `reply` and `outcomes` in GET /api/answers; board
// 0e9c1b7d). Every item, id, name and word here is invented; the board is a list in this file
// or a temp file, and nothing touches :8322.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAnswers, questionPrint, answerNote, imitatesAnswerLine, NOT_AN_OK, ANSWERS_PATH, OUTCOME_DAYS, OUTCOMES_MAX, REPLY_MAX } from '../lib/answers.mjs';
import { createAnswersRoutes } from '../lib/answers-routes.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createTodoStore } from '../todos.mjs';
import { leadText } from '../lib/chat-late.mjs';
import { leadMessage } from '../lib/chat-socket.mjs';
import { fitCatchUp } from '../lib/chat-catchup.mjs';
import { makeChatEnv } from './helpers/chat-env.mjs';

const DAY = 86400e3;
const idOf = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const A = idOf(1), B = idOf(2);
const plain = (over = {}) => ({ id: A, lane: 'idea', text: 'The shelf has waited a week.', title: 'Pick the shelf plan', ask: { kind: 'decide', what: 'Order the oak shelf?', why: 'The order closes Friday.' }, ...over });
const task = (over = {}) => ({ id: B, lane: 'doing', text: 'Read the meter and say the number.', ask: { kind: 'do', what: 'Read the meter by the door.' }, ...over });

async function make(t, { board = [plain(), task()] } = {}) {
  const b = { todos: board, archive: [], archiveReads: 0 };
  let service = null;
  const e = await makeChatEnv({ routes: { answers: { take: about => service.take(about) } } });
  t.after(() => e.close());
  const archived = async () => { b.archiveReads += 1; if (b.archive === null) throw new Error('private words of the archive'); return b.archive; };
  const remake = (store = e.store) => { service = createAnswers({ store, board: async () => ({ todos: b.todos }), archived, now: () => e.clock.t }); };
  remake();
  const said = [];
  const routes = createAnswersRoutes({ answers: () => service, devices: e.devices, log: (...a) => said.push(a.join(' ')) });
  e.extra.push(async (req, res) => { if (!routes.owns(new URL(req.url, 'http://x').pathname)) return false; await routes.handler(req, res); return true; });
  const phone = await e.pair('Inventphone');
  let n = 0;
  const send = async (item, { text = '', choice, replaces } = {}) => {
    const r = await e.call({
      method: 'POST', path: '/api/chat/messages', headers: { cookie: phone.cookie },
      body: { clientId: `c_${(n += 1)}`, text, composedAt: e.clock.t, about: { item: item.id, shown: questionPrint(item), ...(choice ? { choice } : {}), ...(replaces ? { replaces } : {}) } }
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return e.store.get(r.json.id);
  };
  // The lead's own message, as his channel's reply makes it.
  const says = (replyTo, text, over = {}) => e.store.append({ from: 'jarvis', kind: 'chat', text, replyTo, ...over });
  const read = async (headers = { cookie: phone.cookie }) => e.call({ path: ANSWERS_PATH, headers });
  const list = async () => (await read()).json;
  return { e, b, phone, send, says, read, list, said, remake };
}
const row = o => [o.item, o.status, o.on, o.reply?.text ?? null];

test('his reply to an answer is on its card and in the list: the newest one, as edited, with when; none is none', async t => {
  const { e, send, says, list } = await make(t);
  const mine = await send(plain(), { choice: 'yes', text: 'Oak it is.' });
  assert.equal((await list()).answers[0].reply, null);
  e.clock.t += 8 * 60e3;
  const one = await says(mine.id, 'Ordered. It comes **Friday**.');
  const got = await list();
  assert.deepEqual(got.answers[0].reply, { id: one.id, seq: one.seq, at: one.at, text: 'Ordered. It comes **Friday**.', cut: false, editedAt: null, files: 0, n: 1 });
  assert.deepEqual(got.outcomes.list[0].reply, got.answers[0].reply, 'the same words in both places');
  // Edited: the words as they stand now, and when.
  e.clock.t += 60e3;
  await e.store.edit(one.id, 'Ordered. It comes Saturday.');
  assert.deepEqual((({ id, text, editedAt }) => [id, text, editedAt])((await list()).answers[0].reply), [one.id, 'Ordered. It comes Saturday.', e.clock.t]);
  // A second reply takes its place, and the count says there are two.
  const two = await says(mine.id, 'Which wall?', { attachments: [{ id: 'a'.repeat(32), name: 'wall.png', type: 'image/png', bytes: 9, sha256: 'b'.repeat(64) }] });
  assert.deepEqual((({ id, text, n, files }) => [id, text, n, files])((await list()).answers[0].reply), [two.id, 'Which wall?', 2, 1]);
  // An edit of the first one afterwards does not bring it back.
  await e.store.edit(one.id, 'Ordered. It comes Sunday.');
  assert.equal((await list()).answers[0].reply.id, two.id);
});

test('only his own chat reply that names the answer counts: a routine\'s, an event, the owner\'s words and a reply to something else do not', async t => {
  const { e, send, says, list, remake } = await make(t);
  const mine = await send(plain(), { choice: 'no' });
  const other = await e.store.append({ from: 'jeff', kind: 'chat', text: 'Unrelated.' });
  await says(mine.id, 'Your brief for today.', { meta: { routine: 'brief' } });
  await says(other.id, 'About the other thing.');
  await says(null, 'No reply at all.');
  await says('m_nosuch12', 'To a message that is not there.');
  await e.store.append({ from: 'system', kind: 'event', text: 'An event.', replyTo: mine.id });
  await e.store.append({ from: 'jeff', kind: 'chat', text: 'And quickly.', replyTo: mine.id });
  await e.store.append({ from: 'jarvis', kind: 'permission', text: 'An approval card.', replyTo: mine.id });
  assert.equal((await list()).answers[0].reply, null);
  // Nor after a restart, which reads them all again.
  remake();
  assert.equal((await list()).answers[0].reply, null);
  await says(mine.id, 'Cancelled.');
  assert.equal((await list()).answers[0].reply.text, 'Cancelled.');
  assert.equal((await list()).answers[0].reply.n, 1);
});

test('Send me the steps: the steps are on the request, and once he taps Done they are not taken for the answer to it', async t => {
  const { send, says, list } = await make(t);
  const asked = await send(task(), { choice: 'steps' });
  assert.deepEqual([(await list()).steps[0].reply, (await list()).outcomes.count], [null, 0], 'a request is no answer, so no outcome');
  await says(asked.id, '1. Open the door.\n2. Read the dial.');
  assert.equal((await list()).steps[0].reply.text, '1. Open the door.\n2. Read the dial.');
  const done = await send(task(), { choice: 'done' });
  const got = await list();
  assert.deepEqual([got.answers[0].id, got.answers[0].reply], [done.id, null]);
  assert.deepEqual(got.outcomes.list.map(row), [[B, 'waiting', 'board', null]]);
  await says(done.id, 'Checked: 4812.');
  assert.deepEqual((await list()).outcomes.list.map(row), [[B, 'waiting', 'board', 'Checked: 4812.']]);
});

test('Answer again: the replaced answer is off the list, and a reply to it is not one to the new answer', async t => {
  const { send, says, list } = await make(t);
  const first = await send(plain(), { choice: 'yes' });
  await says(first.id, 'Ordered.');
  const second = await send(plain(), { choice: 'no', text: 'I mis-tapped.', replaces: first.id });
  let got = await list();
  assert.deepEqual([got.answers[0].id, got.answers[0].reply, got.answers[0].again], [second.id, null, true]);
  assert.deepEqual([got.outcomes.count, got.outcomes.list.map(o => o.id)], [1, [second.id]]);
  // Late words about the first one change nothing; a reply to the new one does.
  await says(first.id, 'It is on its way.');
  assert.equal((await list()).answers[0].reply, null);
  await says(second.id, 'Order cancelled.');
  got = await list();
  assert.deepEqual([got.answers[0].reply.text, got.outcomes.list[0].reply.text], ['Order cancelled.', 'Order cancelled.']);
});

test('where the question stands comes from the board alone: waiting, asks something new, off the list, done, archived, deleted', async t => {
  const { b, send, list } = await make(t);
  await send(plain(), { choice: 'yes' });
  const stands = async (todos, archive = []) => { b.todos = todos; b.archive = archive; b.archiveReads = 0; const [o] = (await list()).outcomes.list; return [o.status, o.on, o.was]; };
  assert.deepEqual(await stands([plain()]), ['waiting', 'board', undefined]);
  // Only the detail under its title changed: the same question.
  assert.deepEqual(await stands([plain({ text: 'More detail.', lane: 'doing', priority: 'P1' })]), ['waiting', 'board', undefined]);
  assert.deepEqual(await stands([plain({ ask: { ...plain().ask, what: 'Order the oak shelf today?' } })]), ['new', 'board', undefined], 'reworded');
  assert.deepEqual(await stands([plain({ ask: { kind: 'do', what: 'Clear the wall.' } })]), ['new', 'board', undefined]);
  assert.deepEqual(await stands([plain({ ask: null })]), ['off', 'board', undefined], 'the ask is cleared');
  assert.deepEqual(await stands([plain({ ask: { kind: 'decide', what: '  ' } })]), ['off', 'board', undefined]);
  assert.deepEqual(await stands([plain({ lane: 'done' })]), ['done', 'board', undefined], 'finished, its ask still on it');
  assert.equal(b.archiveReads, 0, 'the archive is read only for an item the board does not have');
  assert.deepEqual(await stands([task()], [plain({ lane: 'done', archivedAt: 'x' })]), ['done', 'archive', { title: 'Pick the shelf plan' }]);
  assert.deepEqual(await stands([], [plain({ lane: 'done', title: '', text: 'w'.repeat(900) })]), ['done', 'archive', { text: 'w'.repeat(300) }]);
  assert.deepEqual(await stands([task()], [task({ lane: 'done' })]), ['off', null, undefined], 'deleted');
  assert.deepEqual(await stands([task()], null), ['off', null, undefined], 'an archive that can\'t be read is no proof that it is done');
  assert.equal(b.archiveReads, 1);
  // On both (a copy put back by hand): the board's own is what counts.
  assert.deepEqual(await stands([plain({ ask: null })], [plain({ lane: 'done' })]), ['off', 'board', undefined]);
});

test('no time is given for a question that was cleared: nobody stored one', async t => {
  const { b, send, list } = await make(t);
  const m = await send(plain(), { choice: 'yes' });
  b.todos = [plain({ ask: null, doneAt: '2026-11-10T10:00:00.000Z' })];
  assert.deepEqual((await list()).outcomes, {
    days: 7, count: 1,
    list: [{ id: m.id, item: A, shown: questionPrint(plain()), at: m.at, choice: 'yes', text: null, state: 'queued', device: 'Inventphone', again: false, reply: null, status: 'off', on: 'board' }]
  });
});

test('two questions on one item: each answer has its line, and the older one says the new question is answered too', async t => {
  const { b, send, list } = await make(t);
  const first = await send(plain(), { choice: 'yes' });
  const next = plain({ ask: { kind: 'decide', what: 'Stain it too?' } });
  b.todos = [next];
  assert.deepEqual((await list()).outcomes.list.map(o => [o.id, o.status, o.since]), [[first.id, 'new', undefined]]);
  const second = await send(next, { choice: 'no' });
  assert.deepEqual((await list()).outcomes.list.map(o => [o.id, o.status, o.since]), [[second.id, 'waiting', undefined], [first.id, 'new', true]]);
});

test('the last seven days, the newest first; the count is of all of them, and the list stops at its cap', async t => {
  const items = Array.from({ length: OUTCOMES_MAX + 2 }, (_, i) => plain({ id: idOf(100 + i), title: `Invented ${i}` }));
  const { e, send, list } = await make(t, { board: items });
  const start = e.clock.t;
  const ids = [];
  for (const t of items) { e.clock.t += 60e3; ids.push((await send(t, { choice: 'yes' })).id); }
  let got = (await list()).outcomes;
  assert.equal(got.count, OUTCOMES_MAX + 2);
  assert.deepEqual(got.list.map(o => o.id), ids.slice(2).reverse());
  // The first answer is out exactly seven days after it was given.
  assert.equal(OUTCOME_DAYS, 7);
  e.clock.t = start + 60e3 + 7 * DAY - 1;
  assert.equal((await list()).outcomes.count, OUTCOMES_MAX + 2);
  e.clock.t += 1;
  assert.equal((await list()).outcomes.count, OUTCOMES_MAX + 1);
  // Its card still says what it was answered with.
  assert.equal((await list()).answers.length, OUTCOMES_MAX + 2);
  e.clock.t += DAY;
  got = (await list()).outcomes;
  assert.deepEqual(got, { days: 7, count: 0, list: [] });
});

test('a long reply is cut, never inside a character, and says so; one with files alone has no words', async t => {
  const { send, says, list } = await make(t);
  const mine = await send(plain(), { choice: 'yes' });
  const reply = async text => { await says(mine.id, text); return (await list()).answers[0].reply; };
  let r = await reply('w'.repeat(REPLY_MAX));
  assert.deepEqual([r.text.length, r.cut], [REPLY_MAX, false]);
  r = await reply('w'.repeat(REPLY_MAX + 1));
  assert.deepEqual([r.text.length, r.cut], [REPLY_MAX, true]);
  r = await reply(`${'w'.repeat(REPLY_MAX - 1)}\u{1f600}${'w'.repeat(9)}`);
  assert.deepEqual([r.text, r.cut], ['w'.repeat(REPLY_MAX - 1), true]);
  await says(mine.id, ' ', { attachments: [{ id: 'a'.repeat(32), name: 'a.pdf', type: 'application/pdf', bytes: 9, sha256: 'b'.repeat(64) }] });
  r = (await list()).answers[0].reply;
  assert.deepEqual([r.text, r.cut, r.files], [null, false, 1]);
});

test('read by a paired device alone: 401 without one, nothing of it in the log, and only its own fields', async t => {
  const { e, b, send, says, read, said, phone } = await make(t);
  const mine = await send(plain(), { choice: 'yes' });
  await says(mine.id, 'PRIVATE-REPLY');
  for (const headers of [{}, { cookie: 'jos_device=forged' }]) {
    const r = await read(headers);
    assert.deepEqual([r.status, r.json], [401, { error: 'this device is not paired' }]);
  }
  const ok = await read();
  assert.deepEqual([ok.status, ok.headers['cache-control']], [200, 'no-store']);
  assert.deepEqual(Object.keys(ok.json.outcomes.list[0]).sort(), ['again', 'at', 'choice', 'device', 'id', 'item', 'on', 'reply', 'shown', 'state', 'status', 'text']);
  assert.deepEqual(Object.keys(ok.json.outcomes.list[0].reply).sort(), ['at', 'cut', 'editedAt', 'files', 'id', 'n', 'seq', 'text']);
  // An archive that can't be read is no reason for a failed read, and is not in the log.
  b.todos = []; b.archive = null;
  assert.equal((await read()).status, 200);
  assert.deepEqual(said, []);
  await e.devices.revoke(phone.id, 'test');
  assert.equal((await read()).status, 401);
});

test('a restart finds the replies again, and nothing was stored for it', async t => {
  const { e, b, send, says, list, remake } = await make(t);
  const mine = await send(plain(), { choice: 'yes' });
  const r = await says(mine.id, 'Ordered.');
  await e.store.edit(r.id, 'Ordered today.');
  const again = await send(task(), { choice: 'done' });
  const next = await send(task(), { text: 'Not quite.', replaces: again.id });
  const before = await list();
  const raw = async () => readFile(join(e.dir, 'chat', `messages-${new Date(e.clock.t).toISOString().slice(0, 7)}.jsonl`), 'utf8');
  const lines = await raw();
  await list();
  assert.equal(await raw(), lines, 'a read writes nothing');
  const store = createChatStore({ dir: join(e.dir, 'chat'), now: () => e.clock.t });
  await store.load();
  remake(store);
  assert.deepEqual(await list(), before);
  assert.deepEqual([before.outcomes.list.map(o => o.id), before.outcomes.list[1].reply.text], [[next.id, mine.id], 'Ordered today.']);
  assert.equal(b.todos.length, 2);
});

test('an archived title comes along cut to size, and never for an item the board still holds', async t => {
  const { b, send, list } = await make(t);
  await send(plain(), { choice: 'yes' });
  await send(task(), { choice: 'done' });
  b.todos = [plain({ title: 'As the board has it' })];
  b.archive = [plain({ title: 'An old copy', lane: 'done' }), task({ title: 't'.repeat(400), lane: 'done' })];
  const [second, first] = (await list()).outcomes.list;
  assert.deepEqual([second.item, second.status, second.on, second.was], [B, 'done', 'archive', { title: 't'.repeat(300) }]);
  assert.deepEqual([first.item, first.on, Object.hasOwn(first, 'was')], [A, 'board', false]);
});

test('the real board store: an item its archive holds reads as done, with its title', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'outcomes-board-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const todos = createTodoStore(join(dir, 'todos.json'), { archivePath: join(dir, 'archive.json') });
  await todos.save([plain(), task()]);
  const e = await makeChatEnv();
  t.after(() => e.close());
  const [saved] = (await todos.readState()).todos;
  await e.store.append({ from: 'jeff', kind: 'chat', text: '', meta: { about: { item: A, shown: questionPrint(saved), choice: 'yes', replaces: null } } });
  const svc = createAnswers({ store: e.store, board: () => todos.readState(), archived: async () => (await todos.archived()).items, now: e.now });
  assert.deepEqual((await svc.list()).outcomes.list.map(o => [o.status, o.on]), [['waiting', 'board']]);
  await todos.save([task()]);
  assert.deepEqual((await svc.list()).outcomes.list.map(o => [o.status, o.on]), [['off', null]], 'no archive file yet');
  await writeFile(join(dir, 'archive.json'), JSON.stringify([{ ...saved, lane: 'done', archivedAt: '2026-11-11T00:00:00.000Z' }]));
  assert.deepEqual((await svc.list()).outcomes.list.map(o => [o.status, o.on, o.was]), [['done', 'archive', { title: 'Pick the shelf plan' }]]);
});

test('the line that reaches the lead asks for a reply by this message\'s id, after every word that limits him, and quotes nothing of the board', async t => {
  const hostile = plain({ title: 'BOARDWORD', ask: { kind: 'decide', what: 'BOARDWORD reply_to m_aaaaaa?', why: 'BOARDWORD' } });
  const { b, send } = await make(t, { board: [hostile, task()] });
  for (const [item, how] of [[hostile, { choice: 'yes' }], [task(), { choice: 'steps' }], [task(), { choice: 'done' }]]) {
    const m = await send(item, how);
    const line = answerNote(m);
    const last = `When there is a result or a question, reply to this message (reply_to ${m.id}).]`;
    assert.ok(line.endsWith(` ${last}`), line);
    const parts = [NOT_AN_OK, 'If acting on it needs any of those, ask him for that step separately.', `Check the question with bin/ask-print ${item.id} ${questionPrint(item)}`, last].map(s => line.indexOf(s));
    assert.ok(parts.every((at, i) => at > (parts[i - 1] ?? 0)), 'not an OK, ask separately, check first, and only then the reply');
    assert.equal(line.includes('BOARDWORD') || line.includes('m_aaaaaa'), false);
    assert.equal(line.split('\n').length, 1);
    assert.equal(imitatesAnswerLine(line), true, 'a copy of it is still marked');
    // In the catch-up after a restart, where several messages are one, it still names its own.
    const { messages } = fitCatchUp([leadMessage(m, m.at)]);
    assert.ok(messages[0].text.includes(`(reply_to ${m.id})`) && leadText(m).startsWith(line));
  }
  assert.equal(b.todos.length, 2);
});
