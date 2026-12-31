// The page after a tap on an approval card (board 383b8656). On 2026-12-22 the Agents box said
// "Jarvis is waiting on your OK (Bash) 17 min. Answer it in Discord or the terminal." two
// minutes after the owner had allowed it. An open card now points to Needs you, an answered one
// says so, and an answer not known to have arrived is never called done. Names are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { liveRows, approvalNote, okWaits, okAnswers, runKinds, kindLine } from '../src/lib/orbit/live.js';
import { alertCards, okCard } from '../src/lib/orbit/waiting.js';
import { nowChip } from '../src/lib/orbit/now.js';
import { loopsView } from '../src/lib/orbit/loops.js';
import { sheetNotes } from '../src/lib/orbit/recover.js';

const MIN = 60e3;
const OPENED = new Date(2026, 11, 22, 11, 26, 38).getTime();
const TAPPED = new Date(2026, 11, 22, 11, 42, 37).getTime();
const NOW = new Date(2026, 11, 22, 11, 44, 10).getTime();
const ROW = '0123456789abcdef';
const roster = { agents: [{ key: 'inventlead', name: 'Inventlead' }, { key: 'inventrun', name: 'Inventrun' }] };
const wait = extra => ({ who: 'Inventlead', run: null, tool: 'Bash', since: OPENED, cardSince: OPENED, row: null, chat: true, ...extra });
const done = extra => ({ who: 'Inventlead', run: null, tool: 'Bash', since: OPENED, at: TAPPED, how: 'allow', row: null, ...extra });
const run = extra => ({ id: ROW, agent: 'inventrun', type: 'inventrun', kind: 'build', session: 'Inventlead', direct: false, task: 'Fix the page', model: 'opus', tokens: 1, start: OPENED - MIN, last: OPENED, ...extra });
// What Live.jsx draws.
const box = payload => {
  const waits = okWaits(payload), answered = okAnswers(payload);
  const rows = liveRows({ live: { runs: payload.runs ?? [], more: 0 }, roster, now: NOW, waits, answered });
  return { rows: rows.map(r => [r.quiet, r.ok, r.answered]), note: approvalNote(waits, NOW, rows, answered) };
};

test('the 11:44 screen: before the tap it points to Needs you, after it says what was answered and that it runs', () => {
  assert.equal(box({ approvalWaits: [wait()] }).note, 'Inventlead is waiting on your OK (Bash) 17 min. Answer it in Needs you.');
  assert.equal(box({ approvalWaits: [wait({ chat: false })] }).note, 'Inventlead is waiting on your OK (Bash) 17 min. Answer it in the Claude app or at the Mac mini.');
  assert.equal(box({ approvalWaits: [], approvalsAnswered: [done()] }).note, 'You allowed Inventlead\'s call (Bash) at 11:42 AM. It is running.');
  assert.equal(box({ approvalWaits: [], approvalsAnswered: [done({ how: 'deny' })] }).note, 'You denied Inventlead\'s call (Bash) at 11:42 AM.');
  assert.equal(box({ approvalWaits: [], approvalsAnswered: [] }).note, null);
  assert.equal(box({ approvalWaits: [] }).note, null, 'a server from before it');
});

test('an open card is said before an answered one, whoever\'s it is', () => {
  const open = wait({ run: 'Inventrun', since: NOW - 2 * MIN });
  assert.equal(box({ approvalWaits: [open], approvalsAnswered: [done()] }).note, 'Inventrun is waiting on your OK (Bash) 2 min. Answer it in Needs you.');
});

test('a run\'s row: allowed, it says that in place of "quiet"; a second card of its own wins', () => {
  const mine = done({ run: 'Inventrun', row: ROW });
  assert.deepEqual(box({ runs: [run()], approvalWaits: [], approvalsAnswered: [mine] }), { rows: [['you allowed it at 11:42 AM', false, true]], note: null });
  assert.deepEqual(box({ runs: [run()], approvalWaits: [], approvalsAnswered: [{ ...mine, how: 'deny' }] }).rows, [['you denied it at 11:42 AM', false, true]]);
  assert.deepEqual(box({ runs: [run()], approvalWaits: [wait({ run: 'Inventrun', row: ROW, since: NOW - MIN })], approvalsAnswered: [mine] }), { rows: [['waiting on your OK 1 min', true, false]], note: null });
  // The run has left the list: the line names it, and claims nothing of whether it runs.
  assert.equal(box({ approvalWaits: [], approvalsAnswered: [mine] }).note, 'You allowed Inventrun\'s call (Bash) at 11:42 AM.');
  // Another run's row is not this one's.
  assert.deepEqual(box({ runs: [run({ id: 'fedcba9876543210' })], approvalWaits: [], approvalsAnswered: [mine] }).rows, [['quiet 17 min', false, false]]);
});

test('an answer on its way asks for nothing anywhere; one not known to have arrived keeps the card and says so', () => {
  const sent = wait({ run: 'Inventrun', row: ROW, chat: false, answer: { at: TAPPED, how: 'allow', state: 'sent' } });
  const live = { runs: [run()], more: 0 };
  assert.deepEqual(box({ runs: [run()], approvalWaits: [sent] }), { rows: [['you allowed it at 11:42 AM', false, true]], note: null });
  assert.equal(box({ approvalWaits: [sent] }).note, 'You allowed Inventrun\'s call (Bash) at 11:42 AM. The answer is on its way.');
  assert.deepEqual(alertCards({ alerts: [], acked: [], needsYou: [], approvalWaits: [sent], now: NOW }).cards, []);
  assert.equal(kindLine(runKinds(live, roster, okWaits({ approvalWaits: [sent] })), NOW), '1 build');
  assert.doesNotMatch(JSON.stringify(nowChip({ health: null, work: null, live, waits: okWaits({ approvalWaits: [sent] }), crons: null, jobs: {}, roster, now: NOW })), /waiting on your OK/);

  const unsure = { ...sent, answer: { ...sent.answer, state: 'unsure' } };
  const words = 'You allowed it at 11:42 AM, but it is not known that the answer reached Inventrun. If the prompt is still there, answer it in the Claude app or at the Mac mini.';
  assert.equal(okCard(unsure, NOW).what, `${words} Waiting 17 min ago.`);
  assert.equal(alertCards({ alerts: [], acked: [], needsYou: [], approvalWaits: [unsure], now: NOW }).cards.length, 1);
  assert.equal(box({ approvalWaits: [unsure] }).note, `Inventrun is waiting on your OK (Bash) 17 min. ${words}`);
  assert.deepEqual(box({ runs: [run()], approvalWaits: [unsure] }).rows, [['waiting on your OK 17 min', true, false]]);
  assert.match(kindLine(runKinds(live, roster, okWaits({ approvalWaits: [unsure] })), NOW), /waiting on your OK 17 min/);
});

test('an answer the page can\'t read is no answer: the card waits', () => {
  for (const answer of [null, 'sent', { state: 'sent' }, { at: 'x', how: 'allow', state: 'sent' }, { at: TAPPED, how: 'toString', state: 'sent' }, { at: TAPPED, how: 'allow', state: 'taken' }]) {
    assert.equal('answer' in okWaits({ approvalWaits: [wait({ answer })] })[0], false, JSON.stringify(answer));
  }
  assert.deepEqual(okAnswers({ approvalsAnswered: [null, done({ at: 'x' }), done({ how: 'constructor' }), 'x'] }), []);
  assert.deepEqual(okAnswers({ approvalsAnswered: [done({ who: '<b>', run: 'a\nb', tool: 7, row: 5 })] }), [{ who: null, run: null, tool: null, since: OPENED, at: TAPPED, how: 'allow', row: null }]);
});

test('Loops: a restart loop with its card out says where the card is, never that it waits on him: he may have allowed that restart on another card', () => {
  const { open } = loopsView({ status: 'on', open: [{ name: 'JarvisOS', class: 'restart-due', classLabel: 'restart due', tier: 'T2', step: 'acting', waiting: true, detectedAt: OPENED }], quiet: [], held: [], recent: [] }, NOW);
  assert.equal(open[0].when, 'its card is in Needs you');
});

test('OrbitApp.jsx: the dashboard is read again as the Overview comes into view, and while an answer is on its way', () => {
  const src = readFileSync(new URL('../src/orbit/OrbitApp.jsx', import.meta.url), 'utf8');
  assert.match(src, /const overviewShown = useVisible\(\) && isOverview;/);
  assert.match(src, /useEffect\(\(\) => \{ if \(overviewShown && readBefore\) refresh\(\); \}, \[overviewShown\]\);/);
  assert.match(src, /const onItsWay = overviewShown && okWaits\(payload\)\.some\(isSent\);/);
  assert.match(src, /const id = setTimeout\(refresh, SENT_POLL_MS\);\n {4}return \(\) => clearTimeout\(id\);\n {2}\}, \[onItsWay, receivedAt, refresh\]\);/);
});

test('a prompt with no card here is said to have none, and Discord is named for it alone, until it is switched off', () => {
  const at = noCard => wait({ chat: false, cardSince: null, noCard });
  assert.equal(box({ approvalWaits: [at('discord')] }).note, 'Inventlead is waiting on your OK (Bash) 17 min. It has no card here. Answer it in Discord, in the Claude app or at the Mac mini.');
  assert.equal(box({ approvalWaits: [at('terminal')] }).note, 'Inventlead is waiting on your OK (Bash) 17 min. It has no card here. Answer it in the Claude app or at the Mac mini.');
  for (const odd of [undefined, true, 'x', { a: 1 }]) {
    assert.equal(box({ approvalWaits: [at(odd)] }).note, 'Inventlead is waiting on your OK (Bash) 17 min. Answer it in the Claude app or at the Mac mini.');
    assert.match(okCard(at(odd), NOW).what, /^It can't be allowed on this page, so answer it in the Claude app or at the Mac mini\./);
  }
  assert.match(okCard(at('discord'), NOW).what, /^It has no card here\. Answer it in Discord, in the Claude app or at the Mac mini\. /);
  assert.match(okCard(at('terminal'), NOW).what, /^It has no card here\. Answer it in the Claude app or at the Mac mini\. /);
  assert.equal(okCard(at('discord'), NOW).chatHref, null);
});

test('the restart sheet says the lead\'s own allowed command that still runs', () => {
  const notes = ownCall => sheetNotes({ usable: true, on: true, ownCall });
  assert.deepEqual(notes({ tool: 'Bash', at: TAPPED }), ['Jarvis\'s own command (Bash), allowed at 11:42 AM, is still running.']);
  assert.deepEqual(notes({ tool: 'Edit', at: TAPPED }), ['Jarvis\'s own call (Edit), allowed at 11:42 AM, is still running.']);
  assert.deepEqual(notes({ tool: '<img>', at: TAPPED }), ['Jarvis\'s own call, allowed at 11:42 AM, is still running.']);
  for (const none of [undefined, null, {}, { tool: 'Bash', at: 'x' }]) assert.deepEqual(notes(none), []);
  assert.deepEqual(sheetNotes({ usable: false, ownCall: { tool: 'Bash', at: TAPPED } }), []);
});

test('no other words on the page send him to Discord for an approval', () => {
  const dir = new URL('../src/lib/orbit/', import.meta.url);
  const files = readdirSync(dir).filter(f => f.endsWith('.js'));
  assert.ok(files.length > 20);
  for (const f of files) {
    const code = readFileSync(new URL(f, dir), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l) && !l.startsWith('export const noCardWords = ')).join('\n');
    assert.doesNotMatch(code, /(?:answer|Answer)[^'`\n]{0,60}Discord|discord\.com\/channels/, f);
  }
});
