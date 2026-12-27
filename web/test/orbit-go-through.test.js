// "Go through them" (src/lib/orbit/go-through.js, GoThrough.jsx, useGoThrough.js): the button in a message, and
// Jarvis's pick first in "Answer one at a time". Over the real answer desk and a pretend server. Every
// item, id, word and amount is invented, never taken from the board. The clock is this file's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { throughList, throughLabel, pickFirst, namesAStep, pickLast, freshLine, TYPED_HERE, LEFT_HERE } from '../src/lib/orbit/go-through.js';
import { PLACES, placeOf } from '../src/lib/orbit/go-there.js';
import { PLACES as WHERE } from '../src/lib/orbit/places.js';
import { runView, startRun, moveOn, sentFrom, lookBack } from '../src/lib/orbit/question-run.js';
import { choicesOf } from '../src/lib/orbit/choice-rule.js';
import { openPicks, picksView, pickTap, GO } from '../src/lib/orbit/picks.js';
import { createAnswerDesk, questionsOf, questionText, answerView, QUESTION_HOLD_MS } from '../src/lib/orbit/answers.js';
import { needsOf } from '../src/lib/orbit/needs.js';

const NOW = new Date(2026, 9, 21, 15, 0).getTime();
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const WHAT = 'Which wood for the shelf? (a) oak, (b) pine (my pick), or (c) none';
const q = (n, ask = {}, extra = {}) => ({ id: ID(n), lane: 'idea', tag: 'Home', priority: 'P2', title: `Shelf ${n}`, text: 'x', ask: { kind: 'decide', what: WHAT, why: 'The wall is bare.', where: 'here', ...ask }, ...extra });
const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(ok => setImmediate(ok)); };

// The page: the board, the desk, the cards as useGoThrough.js works them out, and the run over one place.
async function page(items, place = 'here') {
  const server = { answers: [], sent: [], next: null, hidden: {} };
  const timers = [];
  const p = { items, now: NOW, run: null, server, reminders: {} };
  p.desk = createAnswerDesk({
    api: {
      list: async () => ({ answers: server.answers, online: true, hidden: server.hidden, steps: [], putOff: { today: '2026-10-21', hour: 7, days: 30, items: [] } }),
      send: async body => {
        server.sent.push(body);
        if (server.next) { const err = server.next; server.next = null; throw err; }
        const id = `m_sent${String(server.sent.length).padStart(4, '0')}`;
        server.answers = [...server.answers.filter(a => a.item !== body.about.item), { id, item: body.about.item, shown: body.about.shown, at: p.now, choice: body.about.choice ?? null, text: body.text || null, state: 'delivered' }];
        return { id };
      }
    },
    clock: () => p.now, setTimer: (fn, ms) => timers.push({ fn, at: p.now + ms })
  });
  p.board = next => { p.items = next; p.desk.setQuestions(questionsOf(next)); };
  p.pass = ms => { p.now += ms; for (const t of timers.splice(0)) { if (t.at <= p.now) t.fn(); else timers.push(t); } };
  p.rem = () => ({ can: true, items: p.reminders, to: [], notes: {} });
  p.cards = () => needsOf({ board: { todos: p.items, loaded: true, error: null, readAt: p.now }, answers: { state: p.desk.state }, reminders: { state: p.rem() }, roster: { agents: [], tagOwners: {} }, since: { failed: [], findings: [] }, now: p.now }).cards;
  p.list = () => throughList(p.cards(), place, { answers: p.desk.state, now: p.now });
  p.view = () => runView(p.run, p.cards(), { ...p.list(), answers: p.desk.state, now: p.now });
  p.pick = () => pickFirst(p.view().card, { answers: p.desk.state, reminders: p.rem(), now: p.now });
  p.start = () => { p.run = startRun(null, p.list().open); p.settled(); };
  p.settled = () => { const { id } = p.view(); if (id) p.desk.hold(id); p.pass(QUESTION_HOLD_MS); };
  p.skip = () => { p.run = moveOn(p.run, p.list().open, p.view().question, p.view().asked); };
  p.send = async tap => {
    const went = await p.desk.send(tap.card, tap.how);
    if (went) p.run = sentFrom(p.run, p.list().open, tap.card.item, tap.card.question, went.choice);
    await settle();
    return went ?? null;
  };
  p.board(items);
  await p.desk.load();
  return p;
}

// ---- the button ----

test('four words, a place each, and the page\'s own words with the count', () => {
  const runs = PLACES.filter(p => p.run !== undefined);
  assert.deepEqual(runs.map(p => [p.word, p.run]), [['questions', 'here'], ['mini', 'mini'], ['web', 'web'], ['pi', 'pi']]);
  for (const r of runs) assert.ok(WHERE.some(w => w.id === r.run), r.run);
  assert.deepEqual(placeOf('open:questions'), { word: 'questions', run: 'here' });
  assert.deepEqual(runs.map(r => throughLabel(r.run, 9)), ['Open: 9 questions you can answer here', 'Open: 9 things waiting at the mini', 'Open: 9 things waiting on a website', 'Open: 9 things waiting at the Pi']);
  assert.deepEqual(runs.map(r => throughLabel(r.run, null)), ['Open: questions you can answer here', 'Open: things waiting at the mini', 'Open: things waiting on a website', 'Open: things waiting at the Pi'], 'before the board is read');
  for (const n of [0, 1]) for (const r of runs) assert.equal(throughLabel(r.run, n), 'Open: Needs you');
});

test('the number on the button is the run\'s own, whatever changes', async () => {
  const p = await page([q(1), q(2, { what: 'Keep the old rake?' }), q(3, { where: 'mini' }), q(4, { kind: 'word', what: 'Say when.' }), q(5, { where: undefined }), q(6)]);
  assert.equal(p.list().open.length, 3, 'not another place\'s, none with no place, and no ask that waits for his word');
  p.start();
  assert.equal(p.view().where, 'Answer here · 1 of 3');
  assert.equal(p.view().after, '2 more after this');
  await p.send(p.pick().tap);
  assert.equal(p.list().open.length, 2);
  assert.equal(p.view().where, 'Answer here · 2 of 3');
  assert.equal(p.view().after, '1 more after this');
  p.skip();
  assert.equal(p.view().after, 'The last one');
  p.run = lookBack(p.run);
  assert.equal(p.view().after, null, 'a look at the last answer is no place in the row');
  p.skip(); p.skip();
  assert.equal(p.view().after, null);
  const hook = src('useGoThrough.js');
  assert.equal(hook.match(/throughList\(/g).length, 2, 'the button\'s and the run\'s');
  assert.match(hook, /const listOf = place => \([^\n]* throughList\(needs\.cards, place, \{ answers, now: minute \}\)\);/);
  assert.match(hook, /listNow: \(\) => throughList\(needs\.cards, at\.place, \{ answers, now: minute \}\)/);
  assert.match(hook, /label: place => throughLabel\(place, listOf\(place\)\?\.open\.length \?\? null\)/);
});

test('with fewer than two it opens Needs you, at the place when its one waits there', () => {
  assert.match(src('useGoThrough.js'), /if \(list === null \|\| list\.open\.length < RUN_MIN\) \{ onNeeds\(list\?\.open\.length > 0 \? placeFilter\(place\) : null\); return; \}/);
});

// ---- the pick ----

test('the pick first, whole, and the other choices under it', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const pick = p.pick();
  assert.deepEqual({ ...pick, tap: null }, { letter: 'b', text: 'pine', of: 3, lead: 'Which wood for the shelf?', rest: [{ letter: 'a', text: 'oak' }, { letter: 'c', text: 'none' }], label: GO, off: false, line: 'One tap sends (b) to Jarvis, for this question alone.', tap: null, alone: true });
  const rest = pickLast(p.view().card, pick);
  assert.deepEqual(answerView(p.desk.state, rest.answer, p.now).choices.map(c => c.letter), ['a', 'c'], 'each letter has one button');
  assert.equal(p.view().card.answer.choices.length, 3, 'the card itself is as it was');
});

test('Go with it sends what the picks screen sends, once, for that question alone', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const card = p.view().card, cards = p.cards();
  const row = picksView(openPicks(null, [card]), cards, { answers: p.desk.state, reminders: p.rem(), now: p.now }).rows[0];
  assert.deepEqual(p.pick().tap, pickTap(row, cards));
  assert.deepEqual(p.pick().tap.how, { choice: 'b' });
  const { tap } = p.pick();
  const both = await Promise.all([p.send(tap), p.send(tap)]);
  assert.equal(both.filter(Boolean).length, 1);
  assert.equal(p.server.sent.length, 1);
  assert.deepEqual([p.server.sent[0].about.item, p.server.sent[0].about.choice, p.server.sent[0].text ?? ''], [ID(1), 'b', '']);
  assert.equal(p.view().id, ID(2));
  assert.equal(p.view().sent.line, 'Sent (b)');
});

test('no tap in a question\'s first moment', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  await p.send(p.pick().tap);
  p.desk.hold(ID(2));
  assert.equal(p.pick().off, true);
  assert.equal(await p.send({ card: p.view().card.answer, how: { choice: 'b' } }), null, 'the desk refuses it too');
  assert.equal(p.server.sent.length, 1);
  p.pass(QUESTION_HOLD_MS);
  assert.equal(p.pick().off, false);
});

test('a question that changed while it was shown is not answered with the old one\'s letter', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const old = p.pick().tap;
  p.board([q(1, { what: 'Which wood for the bench? (a) ash, (b) elm (my pick)' }), q(2)]);
  assert.equal(p.pick(), null, 'no Go with it until he has the new words');
  assert.equal(await p.send(old), null);
  assert.equal(p.server.sent.length, 0);
  p.settled();
  assert.deepEqual([p.pick().text, p.pick().lead], ['elm', 'Which wood for the bench?']);
  assert.notEqual(p.pick().tap.card.question, old.card.question);
  const o = await page([q(1), q(2)]);
  o.start();
  o.board([q(1, { what: 'Which wood for the bench? (a) ash (my pick), (b) elm' }), q(2)]);
  o.settled();
  await o.send(o.pick().tap);
  assert.deepEqual(o.server.sent.map(s => s.about.choice), ['a'], 'the new words, and their own letter');
});

test('no Go with it for a pick whose letter is no longer among the choices, or for none', async () => {
  for (const what of ['Which wood? Pine (my pick)', 'Which wood? (a) oak, (c) pine (my pick)', 'Which wood? (a) oak (my pick), (b) pine (my pick)', 'Which wood? (a) oak, (b) pine', 'Keep the rake?']) {
    const p = await page([q(1, { what }), q(2)]);
    p.start();
    assert.equal(p.pick(), null, what);
  }
  const p = await page([q(1, { kind: 'do', what: 'Water it. (a) now, (b) later (my pick)' }), q(2, { kind: 'word' }), q(3)]);
  assert.equal(p.list().open.length, 2, 'an ask for his word is never in it');
  for (p.start(); p.view().phase !== 'end'; p.skip()) assert.equal(p.pick() === null, p.view().id === ID(1), 'a step to take has none');
  const cut = await page([q(1), q(2)]);
  cut.start();
  const { tap } = cut.pick();
  assert.equal(await cut.send({ card: { ...tap.card, choices: tap.card.choices.filter(c => c.letter !== 'b') }, how: tap.how }), null, 'the desk sends no letter the card does not have');
  assert.equal(pickFirst(null, { answers: cut.desk.state, now: NOW }), null);
});

test('none for hidden characters, a reminder still to come, or a second answer', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  const { card } = p.view(), at = more => pickFirst(card, { answers: p.desk.state, reminders: p.rem(), now: p.now, ...more });
  assert.notEqual(at(), null);
  assert.equal(at({ answers: { ...p.desk.state, hidden: { [ID(1)]: 2 } } }), null, 'hidden characters');
  assert.equal(at({ answers: { ...p.desk.state, can: false } }), null, 'a device that can\'t send');
  const entry = { id: 'r_1', at: NOW + 3600e3, due: false };
  assert.equal(at({ reminders: { ...p.rem(), items: { [ID(1)]: entry } } }), null, 'a reminder still to come');
  assert.notEqual(at({ reminders: { ...p.rem(), items: { [ID(1)]: { ...entry, due: true } } } }), null, 'and one that has come');
  await p.send(p.pick().tap);
  p.settled();
  p.run = lookBack(p.run);
  p.settled();
  assert.equal(p.view().back, true);
  assert.equal(p.pick(), null, 'answered');
  p.desk.again(ID(1));
  p.pass(QUESTION_HOLD_MS);
  assert.equal(p.pick(), null, 'Answer again shows every choice, as on the card');
  assert.equal(answerView(p.desk.state, p.view().card.answer, p.now).choices.length, 3);
});

test('words typed below, or another answer that did not go: the button is off, says so, and every choice is below', async () => {
  const p = await page([q(1), q(2)]);
  p.start();
  p.desk.setDraft(ID(1), 'Cherry, if there is any', 'Shelf 1');
  let pick = p.pick();
  assert.deepEqual([pick.off, pick.tap, pick.alone, pick.line, pick.label], [true, null, false, TYPED_HERE, GO]);
  p.desk.setDraft(ID(1), '', 'Shelf 1');
  assert.equal(p.pick().off, false);
  p.server.next = Object.assign(new Error('refused'), { status: 503, body: {} });
  await p.send({ card: p.view().card.answer, how: { choice: 'a' } });
  pick = p.pick();
  assert.deepEqual([pick.off, pick.tap, pick.alone, pick.line], [true, null, false, LEFT_HERE]);
  // The pick's own try that failed: the same button tries that one again.
  const o = await page([q(1), q(2)]);
  o.start();
  o.server.next = Object.assign(new Error('refused'), { status: 503, body: {} });
  await o.send(o.pick().tap);
  assert.equal(o.view().id, ID(1), 'he stays');
  pick = o.pick();
  assert.equal(pick.off, false);
  assert.deepEqual(pick.tap.how, { confirmed: true });
  assert.notEqual(pick.label, GO);
  assert.notEqual(pick.line, 'One tap sends (b) to Jarvis, for this question alone.');
  await o.send(pick.tap);
  assert.deepEqual(o.server.sent.map(s => s.about.choice), ['b', 'b']);
});

// The buttons the box draws, in their order, as QuestionRun.jsx hands them over.
const buttons = p => { const { card } = p.view(), pick = p.pick(); return answerView(p.desk.state, (pick ? pickLast(card, pick) : card).answer, p.now).choices.map(c => c.letter); };

test('after a send that did not go no other choice has moved: the pick comes back as the last button, and a second tap there sends the same letter', async () => {
  for (const [what, mine, others] of [
    ['Which? (a) oak (my pick), (b) pine, or (c) none', 'a', ['b', 'c']],
    ['Which? (a) oak, (b) pine (my pick), or (c) none', 'b', ['a', 'c']],
    ['Which? (a) oak, (b) pine, or (c) none (my pick)', 'c', ['a', 'b']]
  ]) for (const [at, letter] of others.entries()) for (const status of [503, 409, 400]) {
    const p = await page([q(1, { what }), q(2)]);
    p.start();
    assert.deepEqual(buttons(p), others);
    p.server.next = Object.assign(new Error('refused'), { status, body: status === 409 ? { stale: true, composedAt: p.now } : {} });
    await p.send({ card: p.view().card.answer, how: { choice: buttons(p)[at] } });
    assert.equal(p.view().id, ID(1));
    assert.deepEqual(buttons(p), [...others, mine], `pick (${mine}), (${letter}) failed with ${status}`);
    assert.equal(buttons(p)[at], letter);
    // Typed words bring it back the same way, and Discard takes it out again.
    p.desk.discard(ID(1));
    assert.deepEqual(buttons(p), others);
    p.desk.setDraft(ID(1), 'Cherry');
    assert.deepEqual(buttons(p), [...others, mine]);
  }
});

test('a message of his that came in behind the run is one quiet line; his own, events and what was there are not', () => {
  const m = (seq, over = {}) => ({ seq, from: 'jarvis', kind: 'chat', text: 'x', ...over });
  assert.equal(freshLine([m(1), m(2)], 2), null);
  assert.equal(freshLine([m(1), m(2), m(3)], 2), '1 new message from Jarvis in Chat');
  assert.equal(freshLine([m(3), m(4)], 2), '2 new messages from Jarvis in Chat');
  assert.equal(freshLine([m(3, { from: 'jeff' }), m(4, { kind: 'event' }), null], 2), null);
  assert.equal(freshLine([], 0), null);
  const hook = src('useGoThrough.js');
  assert.match(hook, /since: lastSeq\(messages\) \}\);/);
  assert.match(src('GoThrough.jsx'), /fresh=\{freshLine\(through\.messages, at\.since\)\}/);
  assert.match(src('GoThrough.jsx'), /onPlace=\{to => setAt\(a => \(a === null \? a : \{ \.\.\.a, place: to\.id, run:/, 'the next place keeps the count');
  assert.match(src('QuestionRun.jsx'), /\{fresh && <p className="o-run-fresh" role="status">\{fresh\}<\/p>\}\s*<div className="o-run-go">/, 'in the foot, where no answer button moves');
});

// ---- never a Go with it ----

const STEPS = {
  commit: ['commit it', 'Commit the notes', 'C&P now', 'c and p', 'CNP', 'merge it', 'land it tonight'],
  push: ['push it', 'pushing both', 'auto-push it'],
  release: ['release it', 'cut the release', 'deploy it', 'publish the page', 'ship it', 'go live', 'roll it out now, roll out'],
  restart: ['restart it', 're-start it', 'Reboot the box', 'reload the page', 'reset it', 'shut the box down', 'power off'],
  deletion: ['delete it', 'de**le**te it', 'remove both', 'erase the list', 'wipe it', 'trash it', 'destroy it', 'purge it', 'prune them', 'get rid of it', 'throw the old one away', 'overwrite it', 'clear it out, clear out'],
  telling: ['post it', 'repost the list', 'Email the shop', 'e-mail both', 'send it'],
  install: ['install it', 'uninstall both', 'update the box', 'upgrade it'],
  settings: ['change the setting', 'open settings', 'use the other account', 'turn the guard off', 'turn off the guard', 'switch it on', 'disable it', 'enable it'],
  access: ['give it access', 'give it permission', 'permit it', 'allow it', 'disallow it', 'a new password', 'a new passcode', 'make a token'],
  spending: ['spend it', 'buy two', 'pay for it', 'pre-paid', 'purchase it', 'P\u00dcRCHASE it', 'order one', 'subscribe', 'renew it', 'the one that costs less', 'the lower price', 'a small fee', '$5 more', '\u20ac 12', '30 dollars', '5 USD']
};

test('a commit, a push, a release, a restart, a deletion or spending is never a Go with it: in the pick, the question, the title or after the choices', async () => {
  for (const [step, phrases] of Object.entries(STEPS)) for (const s of phrases) {
    const p = await page([
      q(1, { what: `Which one? (a) wait, (b) ${s} (my pick)` }), q(2, { what: `Shall Jarvis ${s}? (a) yes (my pick), (b) no` }),
      q(3, { what: 'Shall he? (a) yes (my pick), (b) no' }, { title: `Now: ${s}` }), q(6, { what: 'Shall he? (a) yes (my pick), (b) no', why: `The shelf can wait. Later, ${s}` }), q(7, { what: `Which? (a) oak (my pick), (b) pine — either way, ${s}` }), q(4, { what: `Shall he? (a) yes (my pick), (b) no. With yes he will ${s}` }), q(5)
    ]);
    const went = {};
    for (p.start(); p.view().phase !== 'end'; p.skip()) went[p.view().id] = p.pick()?.tap ?? null;
    assert.deepEqual(Object.keys(went).length, 7, 'they are all in the run, with their own buttons');
    for (const n of [1, 2, 3, 4, 6, 7]) assert.equal(went[ID(n)], null, `${step}: "${s}" in ${['the pick', 'the question', 'the title', 'the words after', '', 'why it matters', 'the words behind a dash'][n - 1]}`);
    assert.notEqual(went[ID(5)], null, 'and one that names none has it');
    // Nor does the rule for the answer buttons in Chat take such a list.
    assert.equal(choicesOf(`Shall Jarvis ${s.replace(/\*/g, '')}?\n\n(a) Yes\n(b) No`).length, 0, `the choice rule: ${s}`);
  }
});

test('everyday words are no step', () => {
  for (const s of ['oak', 'in order of size', 'the border by the island', 'start with the beds', 'the first load', 'a drop-down list', 'more feedback', 'a clear label', 'both, tonight']) assert.equal(namesAStep({ title: 'Shelf', lead: 'Which one?', why: s, pick: { text: s }, what: `(a) x, (b) ${s}` }), false, s);
});

// ---- the page ----

const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const src = f => read(f).replace(/^\s*(?:\/\/|\{\/\*).*$/gm, '');

test('the button waits its own moment, asked again at the tap, and starts anew with each question', () => {
  const run = src('QuestionRun.jsx');
  assert.match(run, /const \{ row, held, free \} = useSettled\(`\$\{pick\.letter\} \$\{pick\.lead\} \$\{pick\.text\} \$\{named\}`\);/);
  assert.match(run, /<div className="o-first" ref=\{row\}>/);
  assert.match(run, /disabled=\{held \|\| pick\.off\} onClick=\{\(\) => \{ if \(free\(\) && pick\.tap\) onGo\(pick\.tap\); \}\}/);
  assert.match(run, /<First key=\{card\.answer\.question\} pick=\{pick\}/);
  assert.match(run, /const pick = phase === 'ask' \? pickFirst\(card, \{ answers: answers\.state, reminders, now \}\) : null;/);
  assert.match(run, /const alone = pick === null \? null : pick\.alone;\s*useLayoutEffect\(\(\) => \{ if \(id !== null\) hold\(id\); \}, \[alone, id, hold\]\);/, 'the buttons wait when the pick\'s letter comes or goes');
  assert.match(run, /\{pick && why\}\s*\{pick && <First /, 'why it matters is above the pick');
  assert.match(run, /\{phase === 'end' \? leave : 'Enough for now'\}<\/button>/);
});

test('the run is over the Chat, on the page\'s one desk, and is closed by whatever takes him elsewhere', () => {
  const app = src('OrbitApp.jsx');
  assert.match(app, /useGoThrough\(\{ on: isChat, messages: chat\.messages, board, answers: answers\.state,/);
  assert.match(app, /<SheetNet onClose=\{\(\) => \{[^\n]*through\.close\(\); \}\}>\s*<GoThrough through=\{through\} answers=\{onItem\}/);
  const hook = src('useGoThrough.js');
  assert.match(hook, /const close = \(\) => \{ if \(at === null\) return; holdTaps\(\);/, 'an approval card may lie under the finger');
  assert.match(hook, /const gone = up && \(!on \|\| needs === null\);/);
  assert.match(hook, /return \{ at: gone \? null : at, needs, messages, listNow: \(\) =>/, 'nothing is worked out for a run that is over, nor outside a net');
  assert.match(src('GoThrough.jsx'), /if \(at === null\) return null;\s*const list = through\.listNow\(\);/);
  assert.match(hook, /window\.addEventListener\('hashchange', end\);/);
  assert.match(hook, /if \(\/\^open-\/\.test\(String\(e\.data\?\.type\)\)\) end\(\);/);
  assert.match(hook, /window\.scrollBy\(\{ top: was\.button\.getBoundingClientRect\(\)\.top - was\.top, behavior: 'instant' \}\);\s*was\.button\.focus\(\{ preventScroll: true \}\);/);
  for (const f of ['useGoThrough.js', 'GoThrough.jsx']) assert.doesNotMatch(src(f), /fetch\(|answersApi|chatApi|localStorage|sessionStorage|\.send\(/, f);
  assert.match(src('GoThrough.jsx'), /onApprovals=\{\(\) => \{ close\(\); onApprovals\(\); \}\}/);
  assert.match(src('GoThere.jsx'), /onClick=\{e => \{ holdTaps\(\); through\.open\(place\.run, e\.currentTarget\); \}\}>\{through\.label\(place\.run\)\}<\/button>/);
  assert.match(src('Waiting.jsx'), /<QuestionRun [^\n]* reminders=\{reminders\?\.state \?\? null\}/, 'Needs you has the pick first too');
  assert.doesNotMatch(read('go-through.css').replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-fA-F]{3,8}\b|rgba?\(/, 'only the page\'s own colours');
});
