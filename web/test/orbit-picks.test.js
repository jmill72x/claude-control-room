// Jarvis's picks (src/lib/orbit/picks.js; board a72807fe, NEXT §177), over the real answer desk and a
// pretend server. Every item, id, word and amount is invented, never taken from the board: this
// repo is public. The clock is this file's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pickOf, leadOf, wasRead, goTap, isStep, READ_FIRST, picksList, pickLine, openPicks, growPicks, pausePicks, placeAt, foldRow, sentPick, showNewWords, picksView, pickTap, cardNow, GO, STEP_LINE, NO_PICK_NOW, TYPED_THERE, LEFT_THERE, AGAIN_THERE, CANT_SEND, PICK_HOLD_MS } from '../src/lib/orbit/picks.js';
import { createAnswerDesk, questionsOf, questionText, askChoices, answerFor, QUESTION_CHANGED, QUESTION_HOLD_MS, SENT_BEFORE_CHANGE } from '../src/lib/orbit/answers.js';
import { waitingCards } from '../src/lib/orbit/waiting.js';
import { splitAway } from '../src/lib/orbit/put-off.js';

const NOW = new Date(2026, 9, 21, 15, 0).getTime();
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const q = (n, extra = {}, ask = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Shelf ${n}`, text: 'x', ask: { kind: 'decide', what: `Which wood for shelf ${n}? (a) oak (my pick), (b) pine, (c) none`, why: 'The order closes.', ...ask }, ...extra });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };
const refusal = (status, body) => Object.assign(new Error('refused'), { status, body });

// A page: the board's items, the desk over a pretend server, and the list as Picks.jsx moves it.
async function page(items, { open = true } = {}) {
  const server = { answers: [], sent: [], next: null, wait: null, hidden: {}, putOff: { today: '2026-10-21', hour: 7, days: 30, items: [] }, reminders: {} };
  const timers = [];
  const p = { items, now: NOW, picks: null, server };
  p.desk = createAnswerDesk({
    api: {
      list: async () => ({ answers: server.answers, online: true, hidden: server.hidden, steps: [], putOff: server.putOff }),
      send: async body => {
        server.sent.push(body);
        if (server.wait) await server.wait;
        if (server.next) { const err = server.next; server.next = null; throw err; }
        const id = `m_sent${String(server.sent.length).padStart(4, '0')}`;
        server.answers = [...server.answers.filter(a => a.item !== body.about.item), { id, item: body.about.item, shown: body.about.shown, at: p.now, choice: body.about.choice ?? null, text: body.text || null, state: 'delivered' }];
        return { id };
      }
    },
    clock: () => p.now, setTimer: (fn, ms) => timers.push({ fn, at: p.now + ms })
  });
  p.board = next => { p.items = next; p.desk.setQuestions(questionsOf(next)); if (p.picks) p.picks = growPicks(p.picks, p.list()); };
  p.pass = ms => { p.now += ms; for (const t of timers.splice(0)) { if (t.at <= p.now) t.fn(); else timers.push(t); } };
  p.reminders = () => ({ can: true, items: server.reminders, to: [], notes: {} });
  p.cards = () => waitingCards({ items: splitAway(p.items, p.desk.state, questionText, p.now).here, today: '2026-10-21', roster: { agents: [], tagOwners: {} }, toPushEnv: null, now: p.now });
  p.at = () => ({ answers: p.desk.state, reminders: p.reminders(), now: p.now });
  p.list = () => picksList(p.cards(), p.at());
  p.titles = () => p.list().map(c => c.title);
  p.view = () => picksView(p.picks, p.cards(), p.at());
  p.row = n => p.view().rows.find(r => r.id === ID(n));
  p.open = () => { p.picks = openPicks(p.picks, p.list()); };
  p.tap = async (n, row = p.row(n)) => {
    const tap = pickTap(row, p.cards());
    if (tap === null) return null;
    const went = await p.desk.send(tap.card, tap.how);
    if (went) p.picks = sentPick(p.picks, row.id, went.choice);
    await settle();
    return went ?? undefined;
  };
  p.show = n => { p.picks = showNewWords(p.picks, cardNow(p.cards(), ID(n))); p.desk.hold(ID(n)); p.pass(QUESTION_HOLD_MS); };
  p.board(items);
  await p.desk.load();
  if (open) p.open();
  return p;
}
const printOf = async t => { const { sha256Hex } = await import('../src/lib/orbit/chat.js'); return sha256Hex(questionText(t)); };
const elsewhere = async (t, choice, text = null) => ({ id: 'm_other0001', item: t.id, shown: await printOf(t), at: NOW - 60e3, choice, text, state: 'delivered' });

// ---- what counts as a pick ----

test('a pick is the one choice marked "(my pick)", with all its words, however long', () => {
  assert.deepEqual(pickOf('Which? (a) oak (my pick), (b) pine'), { letter: 'a', text: 'oak', of: 2 });
  assert.deepEqual(pickOf('Which? (a) oak, or (b) pine (My Pick).'), { letter: 'b', text: 'pine', of: 2 });
  assert.deepEqual(pickOf('(a) $31, $4,680 per orchard (my pick); (b) none, and (c) later'), { letter: 'a', text: '$31, $4,680 per orchard', of: 3 });
  const long = `the long shelf ${'and one more board '.repeat(20)}then paint`;
  const what = `Which? (a) ${long} (my pick), or (b) pine`;
  assert.equal(pickOf(what).text, long, 'never cut');
  assert.ok(askChoices(what)[0].label.endsWith('…') && !askChoices(what)[0].label.includes('my pick'), 'the card\'s own button is');
  // Words after the mark are the choice's too, so they stay, the mark with them.
  assert.equal(pickOf('Which? (a) oak, (b) pine (my pick). It can change later.').text, 'pine (my pick). It can change later.');
});

test('none, two, or a mark that can\'t be placed is no pick', () => {
  for (const what of ['Which? (a) oak, (b) pine', 'Which? (a) oak (my pick), (b) pine (my pick)', 'Move the bench? My pick is yes.', 'Move the bench (my pick)?',
    'Which (my pick)? (a) oak, (b) pine', 'Which? (a) oak (my pick) (my pick), (b) pine', 'Which? (a) oak (my pick), (b) pine, my pick if it rains',
    'Which? (a) (my pick), (b) pine', 'Which? (a) oak, (b) pine, (d) ash (my pick)', 'Which? (a) oak (my pick) or (2) elm, (b) pine',
    // Right before the next marker: it may be meant for that one.
    'Which? (a) oak, (my pick) (b) pine', 'Which? (a) oak (my pick) (b) pine', 'Which? (a) oak, (my pick): (b) pine', 'Which? (a) oak (my pick)(b) pine', 'Which? (a) oak (my pick)', '', null, undefined, 7]) assert.equal(pickOf(what), null, String(what));
  // A seventh choice has no button on its card, and is not read as the sixth.
  const seven = 'abcdefg'.split('').map(l => `(${l}) wood ${l}${l === 'g' ? ' (my pick)' : ''}`).join(', ');
  assert.equal(askChoices(seven).length, 6);
  assert.equal(pickOf(seven), null);
});

test('the letter is the one the card\'s button sends, and its words begin that button\'s label', () => {
  for (const what of ['(A) oak or (B) pine (my pick)', 'As in (b) before: (a) oak, (b) pine (my pick), (c) elm', 'x (a) one (my pick), (b) two (a) three', '(a) kept, and\n(b) sold (my pick)\n(c) given']) {
    const pick = pickOf(what);
    const choice = askChoices(what).find(c => c.letter === pick?.letter);
    assert.ok(pick === null || choice.label.startsWith(pick.text.slice(0, 20)), what);
  }
  assert.deepEqual(pickOf('As in (b) before: (a) oak, (b) pine (my pick), (c) elm'), { letter: 'b', text: 'pine', of: 3 });
  assert.equal(pickOf('x (a) one (my pick), (b) two (a) three').text, 'one');
  assert.equal(pickOf('(a) kept (my pick)\n(b) sold').text, 'kept', 'a line of its own ends the choice');
  assert.equal(pickOf('(a) kept (my pick) or (b) sold').text, 'kept');
  assert.equal(pickOf('(a) kept, (my pick), (b) sold').text, 'kept');
});

test('a very long run of spaces or commas costs no more than its length', () => {
  for (const run of [' ', ', ', '( ', ' (my ', '\n']) {
    const pad = run.repeat(60_000);
    const from = performance.now();
    for (const what of [`Which?${pad}(a) oak${pad}x (my pick), (b) pine`, `(a) oak (my pick)${pad}, (b) pine${pad}x`, `(a) oak (my pick), (b) pine${pad}`]) { pickOf(what); leadOf(what); }
    assert.ok(performance.now() - from < 1500, JSON.stringify(run));
  }
});

test('the question\'s own words are what stands before (a), and the whole of it when nothing does', async () => {
  assert.equal(leadOf('Paint it green, both sides? (a) Yes (my pick), or (b) no'), 'Paint it green, both sides?');
  assert.equal(leadOf('As in (b) before: (a) oak, (b) pine (my pick)'), 'As in (b) before:');
  assert.equal(leadOf(' (a) oak (my pick), (b) pine'), ' (a) oak (my pick), (b) pine');
  assert.equal(leadOf('Which one?'), 'Which one?');
  const p = await page([q(1)]);
  assert.equal(p.row(1).lead, 'Which wood for shelf 1?');
  // What it asks may name a step; the pick decides about the button, and he reads both.
  p.board([q(1, {}, { what: 'Restart the pump and empty the barrel? (a) Tonight (my pick), (b) in spring' })]);
  p.show(1);
  assert.deepEqual([p.row(1).lead, p.row(1).act.label], ['Restart the pump and empty the barrel?', GO]);
  p.board([q(1, {}, { what: 'Which wood? (a) oak, (b) pine' })]);
  p.show(1);
  assert.equal(p.row(1).lead, 'Which wood? (a) oak, (b) pine', 'with no pick, all of it');
});

test('a tap before the question and the pick were on the screen shows them; the next one answers, even where the page can\'t tell', () => {
  assert.equal(wasRead({ edges: 4, seen: 4, shown: false }), true);
  for (const seen of [0, 1, 3]) assert.equal(wasRead({ edges: 4, seen, shown: false }), false);
  assert.equal(wasRead({ edges: 0, seen: 0, shown: false }), false, 'nothing watched is nothing seen');
  assert.equal(wasRead({ edges: 4, seen: 0, shown: true }), true);
  assert.match(READ_FIRST, /^Nothing was sent\./);
  // The line stands from the tap that sent nothing to the next one, which sends: not beside "Sending…".
  assert.deepEqual(goTap({ edges: 4, seen: 1, shown: false }), { sends: false, shown: true, said: true });
  assert.deepEqual(goTap({ edges: 4, seen: 1, shown: true }), { sends: true, shown: true, said: false });
  assert.deepEqual(goTap({ edges: 4, seen: 4, shown: false }), { sends: true, shown: false, said: false });
});

test('the list: decisions with one pick, past the first nine, urgent first, whatever place is picked; the rest stay out', async () => {
  const items = [q(1), q(2, { priority: 'P0' }), q(3, { due: '2026-10-22' }), q(4, {}, { what: 'Move it? (a) yes, (b) no' }), q(5, {}, { kind: 'do', what: 'Buy it: (a) oak (my pick), (b) pine' }),
    q(6, {}, { kind: 'word', what: 'C&P it? (a) yes (my pick), or (b) no' }), q(7, { lane: 'done' }), q(8, { id: 'an odd id' }), q(9, {}, { where: 'mini' }), ...Array.from({ length: 12 }, (_, i) => q(20 + i, { priority: 'P3' }))];
  const p = await page(items);
  assert.deepEqual(p.titles().slice(0, 4), ['Shelf 3', 'Shelf 2', 'Shelf 1', 'Shelf 9']);
  assert.equal(p.titles().length, 16);
  assert.equal(p.view().count, '16 decisions');
  assert.deepEqual(picksList(p.cards(), { ...p.at(), answers: { ...p.desk.state, can: false } }), [], 'a device that can\'t answer has no list');
});

test('left out: put off, a reminder still to come, answered on another device; back once the reminder has come', async () => {
  const items = [q(1), q(2), q(3), q(4), q(5)];
  const p = await page(items, { open: false });
  p.server.answers = [await elsewhere(items[0], 'b')];
  p.server.putOff.items = [{ item: ID(2), shown: await printOf(items[1]), until: '2026-10-23', back: NOW + 4e8 / 2, due: '', priority: 'P2' }];
  p.server.reminders = { [ID(3)]: { at: NOW + 3600e3, ref: 'a'.repeat(16) }, [ID(4)]: { at: NOW - 1, ref: 'b'.repeat(16), due: true } };
  await p.desk.load(); await settle();
  assert.deepEqual(p.titles(), ['Shelf 4', 'Shelf 5']);
  p.now += 3601e3;
  assert.deepEqual(p.titles(), ['Shelf 3', 'Shelf 4', 'Shelf 5']);
  // One whose answer he is giving again on its card is his to finish there.
  p.desk.again(ID(1));
  assert.equal(p.titles().includes('Shelf 1'), false);
});

test('the line says how many; for none it only stays while a card below is open, and neither comes nor goes then', () => {
  assert.equal(pickLine(0), 'No decision has a pick from Jarvis now');
  assert.match(read('orbit/Picks.jsx'), /if \(!still\) drawn\.current = here;\s*if \(!drawn\.current\) return null;\s*if \(!here\) return <p /);
  assert.match(read('orbit/Waiting.jsx'), /<PicksLine [^\n]* still=\{\[\.\.\.view\.elsewhere, \.\.\.view\.shown\]\.some\(c => c\.key === state\.open\)\}/, 'and only while that card is drawn');
  assert.equal(pickLine(1), '1 decision has a pick from Jarvis');
  assert.equal(pickLine(21), '21 decisions have a pick from Jarvis');
  assert.equal(pickLine(12, true), 'Back to Jarvis\'s picks · 12 open');
  assert.equal(pickLine(0, true), 'Back to Jarvis\'s picks');
});

// ---- one tap, one answer ----

test('a tap sends that question\'s letter through the card\'s desk, once, and the card has it too', async () => {
  const p = await page([q(1), q(2), q(3)]);
  assert.deepEqual([p.row(2).act.label, p.row(2).say, p.row(2).pick.text], [GO, [], 'oak']);
  assert.equal(p.server.sent.length, 0, 'opening it sends nothing');
  await p.tap(2);
  assert.equal(p.server.sent.length, 1);
  const { about, text } = p.server.sent[0];
  assert.deepEqual([about, text], [{ item: ID(2), shown: await printOf(p.items[1]), choice: 'a' }, '']);
  assert.deepEqual(p.view().rows.map(r => [r.title, r.act?.kind ?? null, r.done]), [['Shelf 1', 'go', false], ['Shelf 2', null, true], ['Shelf 3', 'go', false]], 'each row where it was');
  assert.match(p.row(2).say[0], /^You went with this pick\. Answered 3:00 PM, waiting for Jarvis\.$/);
  assert.equal(p.desk.state.answers[ID(2)].choice, 'a');
  assert.equal(p.view().count, '3 decisions, 1 answered');
  assert.deepEqual(p.titles(), ['Shelf 1', 'Shelf 3'], 'the line counts it no more');
  assert.equal(await p.tap(2), null, 'no second one');
});

test('two taps at once are one answer; while it is on its way the button says so and is off', async () => {
  const p = await page([q(1), q(2)]);
  let go; p.server.wait = new Promise(ok => { go = ok; });
  const row = p.row(1);
  const one = p.tap(1, row), two = p.tap(1, row);
  await settle();
  assert.deepEqual([p.row(1).act.label, p.row(1).off, p.row(2).off], ['Sending…', true, false]);
  go(); await one; await two;
  assert.equal(p.server.sent.length, 1);
});

test('anything that can move a row changes the shape, which holds every button; what moves none does not', async () => {
  const items = [q(1), q(2), q(3)];
  const p = await page(items);
  const seen = [p.view().shape];
  const moved = what => { const s = p.view().shape; assert.notEqual(s, seen.at(-1), what); seen.push(s); };
  p.pass(5000);
  assert.equal(p.view().shape, seen[0], 'time alone');
  p.picks = foldRow(p.picks, ID(1)); moved('unfolded');
  let go; p.server.wait = new Promise(ok => { go = ok; });
  const tap = p.tap(2); await settle(); moved('on its way');
  go(); await tap; moved('answered');
  p.board([...items, q(4)]); moved('a new one');
  p.board([items[1], items[2], q(4)]); moved('one cleared');
  p.server.answers = [...p.server.answers, await elsewhere(items[2], 'b')];
  await p.desk.load(); moved('answered on another device');
  assert.ok(PICK_HOLD_MS >= 500);
});

test('the order holds: a raise, a new urgent one or one gone moves no row', async () => {
  const p = await page([q(1), q(2), q(3)]);
  p.board([q(9, { priority: 'P0' }), q(3, { priority: 'P1' }), q(2)]);
  assert.deepEqual(p.titles(), ['Shelf 9', 'Shelf 3', 'Shelf 2'], 'as the panel has it');
  assert.deepEqual(p.view().rows.map(r => r.title), ['Shelf 1', 'Shelf 2', 'Shelf 3', 'Shelf 9'], 'as he has it');
  assert.deepEqual([p.row(1).act, p.row(1).card, p.row(1).say], [null, false, ['This question is no longer waiting on you.']]);
});

// ---- the words he saw ----

test('reworded under him: the row keeps the words he saw, has no answer button, and takes one only after the new words', async () => {
  const items = [q(1), q(2)];
  const p = await page(items);
  const stale = p.row(1);
  const next = q(1, {}, { what: 'Which wood for shelf 1? (a) none, (b) burn it all (my pick)' });
  p.board([next, items[1]]);
  const row = p.row(1);
  assert.deepEqual([row.pick.text, row.act, row.say, row.ask], ['oak', { kind: 'show', label: 'Show the new words' }, [QUESTION_CHANGED], false]);
  assert.equal(pickTap(stale, p.cards()), null, 'a tap already on its way sends nothing');
  assert.equal(await p.tap(1), null);
  p.show(1);
  assert.deepEqual([p.row(1).pick, p.row(1).unfolded, p.row(1).act.label], [{ letter: 'b', text: 'burn it all', of: 2 }, true, GO]);
  assert.deepEqual(p.view().rows.map(r => r.title), ['Shelf 1', 'Shelf 2'], 'in its place');
  await p.tap(1);
  assert.deepEqual([p.server.sent.length, p.server.sent[0].about.choice, p.server.sent[0].about.shown], [1, 'b', await printOf(next)]);
});

test('a new title or a new why is a new question as well; the desk\'s own word on one counts', async () => {
  for (const next of [q(1, { title: 'Shelf one' }), q(1, {}, { why: 'It fell down.' })]) {
    const p = await page([q(1)]);
    p.board([next]);
    assert.equal(p.row(1).act.kind, 'show');
  }
  // Changed while its card was closed, before the list opened: shown new here as on the card.
  const p = await page([q(1)], { open: false });
  p.board([q(1, { title: 'Shelf one' })]);
  p.open();
  assert.deepEqual([p.row(1).title, p.row(1).act.kind], ['Shelf one', 'show']);
  p.show(1);
  assert.equal(p.row(1).act.kind, 'go');
});

test('the new words have no pick, or are a step to take: said, and no answer button', async () => {
  for (const ask of [{ what: 'Which wood? (a) oak, (b) pine' }, { kind: 'do', what: 'Buy it: (a) oak (my pick), (b) pine' }]) {
    const p = await page([q(1)]);
    p.board([q(1, {}, ask)]);
    p.show(1);
    assert.deepEqual([p.row(1).pick, p.row(1).act, p.row(1).say, p.row(1).card], [null, null, [NO_PICK_NOW], true]);
  }
});

test('the server says it changed, before this page has heard: nothing counts as sent, and the row says which tap was lost', async () => {
  const p = await page([q(1), q(2)]);
  p.server.next = refusal(409, { changed: true });
  assert.equal(await p.tap(1), undefined);
  assert.deepEqual([p.row(1).say, p.row(1).done], [['This question changed. Read it again. Your (a) was not sent.'], false]);
  p.board([q(1, {}, { what: 'Which? (a) elm, (b) ash (my pick)' }), p.items[1]]);
  assert.deepEqual([p.row(1).say, p.row(1).act.kind], [['This question changed. Read it again. Your (a) was not sent.'], 'show']);
  // The new pick has another letter: the lost tap is only named, and the new one can be taken.
  p.show(1);
  assert.deepEqual([p.row(1).say, p.row(1).act], [['This question changed. Read it again. Your (a) was not sent.'], { kind: 'go', label: GO, confirmed: false }]);
  await p.tap(1);
  assert.deepEqual([p.server.sent.length, p.server.sent[1].about.choice, p.row(1).done], [2, 'b', true]);
});

test('taken, and then reworded: the row says his answer went to the earlier words', async () => {
  const p = await page([q(1)]);
  await p.tap(1);
  p.board([q(1, {}, { what: 'Which finish? (a) oil (my pick), (b) wax' })]);
  assert.deepEqual([p.row(1).say, p.row(1).act.kind, p.row(1).done], [[SENT_BEFORE_CHANGE], 'show', false]);
});

test('cleared after his answer went: that is said, and it still counts as answered', async () => {
  const p = await page([q(1), q(2)]);
  await p.tap(1);
  p.board([p.items[1]]);
  assert.deepEqual([p.row(1).say, p.row(1).done, p.row(1).card], [['Your answer was sent, and the question is off your list.'], true, false]);
});

// ---- the other device, and the card ----

test('answered on another device: said in its place, with what it was, and a tap that lost is named', async () => {
  const items = [q(1), q(2)];
  const p = await page(items);
  p.server.answers = [await elsewhere(items[0], 'b')];
  await p.desk.load(); await settle();
  assert.deepEqual([p.row(1).act, p.row(1).done, p.row(1).say], [null, true, ['Your answer was (b). Answered 2:59 PM, waiting for Jarvis.']]);
  // Before this page has read it.
  p.server.next = refusal(409, { answered: true });
  p.server.answers.push({ ...(await elsewhere(items[1], null, 'Neither.')), id: 'm_other0002' });
  await p.tap(2);
  assert.deepEqual(p.row(2).say, ['You answered in your own words. Answered 2:59 PM, waiting for Jarvis.', 'Your (a) was not sent.']);
});

test('words typed on the card, or an answer from it that did not go, never go along with a tap here', async () => {
  const p = await page([q(1), q(2)]);
  p.desk.setDraft(ID(1), 'Not oak, it warps', 'Shelf 1');
  assert.deepEqual([p.row(1).act, p.row(1).say, p.row(1).card], [null, [TYPED_THERE], true]);
  // (b) tapped on the card, and lost: a second try there would send (b).
  p.server.next = new Error('no network');
  await p.desk.send(answerFor(p.items[1]), { choice: 'b' });
  assert.deepEqual([p.row(2).act, p.row(2).say], [null, [LEFT_THERE]]);
  await p.desk.send(answerFor(p.items[1]), { confirmed: true });
  p.desk.again(ID(2));
  assert.deepEqual([p.row(2).act, p.row(2).say], [null, [AGAIN_THERE]]);
});

test('a tap here that did not go says so, and Try again sends the same one, not a second', async () => {
  const p = await page([q(1)]);
  p.server.next = new Error('no network');
  await p.tap(1);
  assert.deepEqual([p.row(1).act, p.row(1).say], [{ kind: 'go', label: 'Try again', confirmed: true }, ['Not sent: the server did not answer.']]);
  await p.tap(1);
  assert.equal(p.server.sent.length, 2);
  assert.equal(p.server.sent[0].clientId, p.server.sent[1].clientId);
  assert.deepEqual(p.server.sent.map(s => s.confirmed), [false, true], 'the server takes a late one only when it says it is a second try');
  assert.deepEqual([p.server.sent[1].about.choice, p.row(1).done], ['a', true]);
  // Refused for good: Go with it again, with the reason.
  const r = await page([q(1)]);
  r.server.next = refusal(400, {});
  await r.tap(1);
  assert.deepEqual([r.row(1).act, r.row(1).say], [{ kind: 'go', label: GO, confirmed: false }, ['Not sent: refused.']]);
});

test('a reminder set meanwhile, hidden characters, or a device that can\'t answer: no button, and why', async () => {
  const p = await page([q(1), q(2), q(3, {}, { why: 'It\u200b closes.' })]);
  p.server.reminders = { [ID(1)]: { at: NOW + 3600e3, ref: 'a'.repeat(16) } };
  assert.deepEqual([p.row(1).act, p.row(1).say], [null, ['You set a reminder for it: Wed, Oct 21, 4:00 PM.']]);
  p.server.hidden = { [ID(2)]: 2 };
  await p.desk.load();
  assert.equal(p.row(2).act, null);
  assert.match(p.row(2).say[0], /2 hidden characters/);
  assert.equal(p.row(3).act, null);
  assert.match(p.row(3).say[0], /hidden characters/);
  const off = picksView(p.picks, p.cards(), { ...p.at(), answers: { ...p.desk.state, can: false } });
  assert.deepEqual(off.rows.map(r => [r.act, r.say[0]]), [[null, CANT_SEND], [null, CANT_SEND], [null, CANT_SEND]]);
});

// ---- the steps he is always asked about ----

test('a pick that names such a step has no button, only its card; one that agrees is judged by what it agrees to', async () => {
  const at = (what) => isStep(what, pickOf(what));
  for (const pick of ['Delete the pond photos', 'Commit it once it is dry', 'C&P the seed list', 'C and P it', 'CNP', 'Restart the pump', 'Install the gutter', 'Uninstall it', 'Buy the oak', 'Pay the gardener', 'Publish the poem',
    'Email the shop', 'Push the barrow', 'Deploy it', 'Redeploy the ducks', 'Unpublish the poem', 'Turn it off', 'Switch them on', 'Turn the garden hose off', 'Update the seed list', 'Change the setting', 'Erase nothing',
    'Land it on the lawn', 'Ship the plums', 'Go live at noon', 'Send the plums', 'Share the recipe', 'Dry them, then share them', 'Get rid of the weeds', 'Clear the attic', 'Purge the shed', 'Reset the clock', 'Reload the feeder',
    'Shut it down', 'Shut the old pump down', 'Shut the pond-pump 2 down', 'Throw the no-good 2 away', 'Grant it', 'Authorize it', 'Authorise it', 'Approve it', 'Invite the shop', 'Revoke it', 'A new credential', 'Stop the pump', 'Order the rake', 'Renew the plot', 'Sign up for plums', 'Cancel the plums', 'Close the gate', 'Rotate the crops', 'Enable the pump', 'Disable it', 'Unsubscribe']) assert.equal(at(`Which? (a) ${pick} (my pick), (b) wait`), true, pick);
  for (const pick of ['Oak', 'Plums before pears', 'Hit the wall, miss the nail', '$31, $4,680 per orchard', 'Reinstate the bench', 'Compost it', 'A payphone', 'The pushchair',
    'Keep them in order', 'The clear varnish', 'A bench close by the pond', 'Both on one share', 'The island', 'A full stop']) assert.equal(at(`Which? (a) ${pick} (my pick), (b) wait`), false, pick);
  assert.equal(at('Delete the pond photos? (a) Yes (my pick), or (b) no'), true);
  assert.equal(at('Paint the gate? (a) Yes (my pick), or (b) no, delete it'), false, 'another choice\'s words are not its');
  assert.equal(at('Delete the pond photos, and which wood? (a) Oak (my pick), (b) Elm'), false, 'the question\'s words count for a bare yes alone');
  const p = await page([q(1, {}, { what: 'Pond photos? (a) Delete all of them (my pick), (b) keep' })]);
  assert.deepEqual([p.row(1).act, p.row(1).say, p.row(1).card, p.row(1).pick.text], [null, [STEP_LINE], true, 'Delete all of them']);
  assert.equal(await p.tap(1), null);
  assert.equal(p.titles().length, 1, 'it counts, and is in the list');
});

// ---- his place ----

test('away and back keeps the rows, what is unfolded and where he was; Close starts anew', async () => {
  const p = await page([q(1), q(2)]);
  p.picks = placeAt(foldRow(p.picks, ID(2)), { id: ID(2), top: -14 });
  await p.tap(1);
  p.picks = pausePicks(p.picks);
  assert.equal(p.view(), null);
  p.board([p.items[1], p.items[0], q(5, { priority: 'P0' })]);
  assert.equal(p.picks.rows.length, 2, 'nothing joins while it is away');
  p.open();
  assert.deepEqual([p.view().rows.map(r => r.title), p.row(2).unfolded, p.picks.place, p.row(1).done], [['Shelf 1', 'Shelf 2', 'Shelf 5'], true, { id: ID(2), top: -14 }, true]);
  p.picks = null;
  p.open();
  assert.deepEqual(p.view().rows.map(r => r.title), ['Shelf 5', 'Shelf 2'], 'a new list, without the one he answered');
  assert.deepEqual([pausePicks(null), pausePicks(undefined), placeAt(null, null), sentPick(null, 'x', 'a')], [null, null, null, null]);
  assert.equal(growPicks(p.picks, p.list()), p.picks, 'nothing new, the same state');
});

// ---- the page's wiring, read from the source ----

const read = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');

test('the screen: every button waits for the hold, a pick not yet seen is shown and not sent, nothing answers all', () => {
  const jsx = read('orbit/Picks.jsx');
  assert.match(jsx, /if \(was\.shape !== shape\) setWas\(\{ shape, on: true \}\);/, 'in the draw that moves the rows');
  assert.match(jsx, /useState\(\{ shape, on: true \}\)/, 'as it opens too');
  assert.match(jsx, /useHeld\(`\$\{moves\} \$\{view\.shape\} \$\{named\}`\)/);
  assert.match(jsx, /disabled=\{held \|\| row\.off\} onClick=\{go\}/);
  assert.match(jsx, /disabled=\{held\} onClick=\{\(\) => onShow\(row\)\}/);
  assert.match(jsx, /disabled=\{held\} onClick=\{\(\) => onCard\(row\.id\)\}/);
  assert.match(jsx, /const tap = goTap\(\{ edges: edgesOf\(\)\.length, seen: seen\.current\.size, shown \}\);\s*setTapped\(tap\);\s*return onGo\(row, tap\.sends \? null : words\.current\);/);
  assert.match(jsx, /\{said && act\?\.kind === 'go' && <p [^>]*>\{READ_FIRST\}<\/p>\}/);
  assert.equal((jsx.match(/<span className="o-pick-edge" \/>/g) ?? []).length, 4, 'both ends of the question and of the pick');
  assert.match(jsx, /<Linked text=\{row\.unfolded \? row\.what : row\.lead\} [^\n]*\n\s*<span className="o-pick-edge" \/>\s*<\/div>\s*\{row\.pick && \(/, 'the question over the pick, in every row');
  assert.match(jsx, /if \(unread\) \{\s*setMoves\(n => n \+ 1\);\s*rowEl\(row\.id\)\.scrollIntoView\(\{ block: 'start' \}\);\s*unread\.focus[^\n]*\s*return;\s*\}\s*const tap = pickTap\(row, cards\);\s*if \(tap === null\) return;/);
  assert.equal((jsx.match(/answers\.send\(/g) ?? []).length, 1);
  assert.match(jsx, /key=\{`\$\{row\.id\} \$\{row\.question\}`\}/, 'new words are unread words');
  assert.match(jsx, /const late = act => \(\) => \{ if \(performance\.now\(\) - opened\.current >= PICK_HOLD_MS\) act\(\); \};/, 'a double tap on the line does not open and close it');
  assert.deepEqual([...jsx.slice(jsx.indexOf('o-run-foot')).matchAll(/onClick=\{([^}]*)\}/g)].map(m => m[1]), ['late(onClose)'], 'nor any button at the bottom');
  assert.match(jsx, /<ShowIt onShow=\{onApprovals\} \/>/, '(Show it waits by itself: orbit-short-needs.test.js)');
  assert.match(jsx, /onClick=\{late\(onClose\)\}>Close/);
  assert.match(jsx, /aria-modal="true"/);
  assert.match(jsx, /\{STILL_ASKS\}/);
  assert.doesNotMatch(jsx, /fetch\(|localStorage|sessionStorage|dangerouslySetInnerHTML|type="checkbox"|forEach\([^)]*send|autoFocus/);
  const lib = read('lib/orbit/picks.js');
  assert.doesNotMatch(lib, /fetch\(|\.send\(/);
});

test('the way in and out: under the approval card, one line; a card\'s buttons are held as he comes to it, and whatever else opens the panel puts the list away', () => {
  const panel = read('orbit/Waiting.jsx'), app = read('orbit/OrbitApp.jsx');
  assert.ok(panel.indexOf('<PicksLine ') > panel.indexOf('<HomeCard key') && panel.indexOf('<PicksLine ') < panel.indexOf('view.places.map'), 'it never moves Allow or Deny');
  assert.match(panel, /\{card && !covered && <HomeCard/);
  assert.match(panel, /const toPickCard = id => \{\s*answers\.hold\(id\);/);
  assert.match(panel, /picks: \{ \.\.\.pausePicks\(s\.picks\), card: id \}/);
  assert.match(panel, /onClose=\{\(\) => setState\(s => \(\{ \.\.\.s, picks: null \}\)\)\}/);
  const runs = app.match(/run: closeRun\(s\.run\)/g).length;
  assert.equal(app.match(/run: closeRun\(s\.run\), picks: pausePicks\(s\.picks\)/g)?.length, runs);
});

test('the styles: a pick is never clamped, cut or boxed, and only the page\'s own colours, light and dark', () => {
  const css = read('orbit/picks.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /line-clamp|text-overflow|overflow: (?:hidden|auto|scroll)|max-height|nowrap/);
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  assert.match(css, /prefers-reduced-motion/);
});
