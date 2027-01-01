// Stepping out (src/lib/orbit/stepping-out.js, out-box.js, SteppingOut.jsx, SetAside.jsx; single-pane
// build 23). Every card, item and message is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import {
  bedTold, boxValue, dayTime, KEEP, keepRows, lastDayAt, outText, outTimes, outView, pickedAt, pickProblem, SAVE, timeLabel, timeOf
} from '../src/lib/orbit/stepping-out.js';
import { ASIDE_WAITS, asideLine, createOutBox, HOLD_MS } from '../src/lib/orbit/out-box.js';
import { createDraft, EMPTY_DRAFT } from '../src/lib/orbit/chat-draft.js';
import { beforeBedView, bedNight } from '../src/lib/orbit/before-bed.js';
import { NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { waitingView } from '../src/lib/orbit/waiting.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, day = 14) => new Date(2026, 9, day, h, m).getTime(); // Wed, Oct 14
const NOW = at(14, 2);
const LEAD = 'Inventlead';
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;

// ---- the times ----

const said = (opened, now = opened) => outTimes(opened).map(t => [timeLabel(t, now), dayTime(timeOf(t, now))]);

test('each choice says its own day and time; the hour goes to the next five minutes', () => {
  assert.deepEqual(said(NOW), [['1 hour', 'Wed, Oct 14, 3:05 PM'], ['This evening', 'Wed, Oct 14, 7:00 PM'], ['Tomorrow morning', 'Thu, Oct 15, 8:00 AM']]);
  assert.equal(said(at(14))[0][1], 'Wed, Oct 14, 3:00 PM');
  assert.deepEqual(said(at(17, 59))[1], ['This evening', 'Wed, Oct 14, 7:00 PM']);
  assert.deepEqual(said(at(18)), [['1 hour', 'Wed, Oct 14, 7:00 PM'], ['Tomorrow morning', 'Thu, Oct 15, 8:00 AM'], ['Tomorrow evening', 'Thu, Oct 15, 7:00 PM']]);
  assert.deepEqual(said(at(23, 30)), [['1 hour', 'Thu, Oct 15, 12:30 AM'], ['Tomorrow morning', 'Thu, Oct 15, 8:00 AM'], ['Tomorrow evening', 'Thu, Oct 15, 7:00 PM']]);
  assert.deepEqual(said(at(0, 10, 15))[1], ['This morning', 'Thu, Oct 15, 8:00 AM'], 'past midnight the morning is this one');
  assert.deepEqual(said(at(5, 0, 15))[2], ['Tomorrow morning', 'Fri, Oct 16, 8:00 AM']);
  assert.equal(said(new Date(2026, 11, 31, 23, 20).getTime())[1][1], 'Fri, Jan 1, 8:00 AM');
});

test('while the sheet is open no choice turns into another: only the hour moves, and the day\'s word follows midnight', () => {
  const kinds = now => outTimes(at(17, 59)).map(t => [t.key, timeOf(t, now)]);
  assert.deepEqual(kinds(at(18, 1)).slice(1), kinds(at(17, 59)).slice(1));
  assert.equal(kinds(at(18, 1))[0][1], at(19, 5));
  assert.deepEqual(said(at(23, 50), at(0, 10, 15)).map(x => x[0]), ['1 hour', 'This morning', 'This evening']);
  assert.deepEqual(said(at(17, 59), at(0, 10, 15)).map(x => x[0]), ['1 hour', 'Evening', 'This morning'], 'one whose day is over is not tomorrow\'s');
});

test('both changes of the clocks: the wall\'s time, and the zone in the hour that comes twice', () => {
  // In a process of its own, so its zone is New York's whatever this one's is.
  const code = `import { outTimes, timeOf, dayTime, outText, pickedAt, boxValue } from ${JSON.stringify(new URL('../src/lib/orbit/stepping-out.js', import.meta.url).href)};
    const say = iso => { const now = Date.parse(iso); return outTimes(now).map(t => dayTime(timeOf(t, now))); };
    console.log(JSON.stringify([
      say('2027-03-14T01:30:00-05:00'), say('2027-03-13T14:00:00-05:00'), say('2027-11-07T00:30:00-04:00'), say('2027-11-07T01:10:00-04:00'), say('2027-11-07T01:10:00-05:00'), say('2027-11-06T14:00:00-04:00'),
      dayTime(pickedAt('2027-03-14T02:30')), dayTime(pickedAt('2027-11-07T01:30')), dayTime(pickedAt('2027-11-07T02:30')), outText(Date.parse('2027-11-07T01:15:00-05:00')).split('. ')[0], boxValue(Date.parse('2027-07-04T21:05:00-04:00'))
    ]));`;
  const got = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' }));
  assert.deepEqual(got, [
    ['Sun, Mar 14, 3:30 AM', 'Sun, Mar 14, 8:00 AM', 'Sun, Mar 14, 7:00 PM'], ['Sat, Mar 13, 3:00 PM', 'Sat, Mar 13, 7:00 PM', 'Sun, Mar 14, 8:00 AM'],
    ['Sun, Nov 7, 1:30 AM EDT', 'Sun, Nov 7, 8:00 AM', 'Sun, Nov 7, 7:00 PM'], ['Sun, Nov 7, 1:10 AM EST', 'Sun, Nov 7, 8:00 AM', 'Sun, Nov 7, 7:00 PM'], ['Sun, Nov 7, 2:10 AM', 'Sun, Nov 7, 8:00 AM', 'Sun, Nov 7, 7:00 PM'],
    ['Sat, Nov 6, 3:00 PM', 'Sat, Nov 6, 7:00 PM', 'Sun, Nov 7, 8:00 AM'],
    'Sun, Mar 14, 3:30 AM', 'Sun, Nov 7, 1:30 AM EDT', 'Sun, Nov 7, 2:30 AM', 'I\'m out until 1:15 AM EST on Sun, Nov 7', '2027-07-04T21:05'
  ]);
});

test('a time he picks: there and back, and why one can\'t be taken', () => {
  assert.equal(pickedAt(boxValue(at(18, 5))), at(18, 5));
  for (const odd of ['', null, '2026-10-14', 'x']) assert.equal(pickedAt(odd), null);
  assert.equal(pickProblem(null, NOW), 'Pick a day and a time');
  assert.equal(pickProblem(NOW, NOW), 'That time has passed');
  assert.equal(pickProblem(NOW + MIN, NOW), null);
  assert.equal(pickProblem(lastDayAt(NOW), NOW), null);
  assert.equal(pickProblem(lastDayAt(NOW) + MIN, NOW), '30 days ahead at most');
});

// ---- the draft gives no OK ----

test('every draft, at every choice of every half hour of a year, is the same fixed words with nothing but the time in them', () => {
  assert.equal(KEEP, 'Keep building.');
  assert.equal(SAVE, 'Save any step that needs my OK until I\'m back.');
  assert.equal(outText(at(18)), 'I\'m out until 6:00 PM on Wed, Oct 14. Keep building. Save any step that needs my OK until I\'m back.');
  const ONLY = /^I'm out until (?:[1-9]|1[0-2]):[0-5]\d (?:AM|PM)(?: (?:[A-Z]{2,5}|GMT[+-]\d{1,2}(?::\d\d)?))? on (?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) (?:[1-9]|[12]\d|3[01])\. Keep building\. Save any step that needs my OK until I'm back\.$/;
  let n = 0;
  for (let t = new Date(2027, 0, 1).getTime(); t < new Date(2028, 0, 1).getTime(); t += 30 * MIN) {
    for (const c of outTimes(t)) for (const now of [t, t + 9 * HOUR]) { n += 1; assert.match(outText(timeOf(c, now)), ONLY); }
    assert.match(outText(pickedAt(boxValue(t))), ONLY);
  }
  assert.ok(n > 100000);
});

test('nothing else writes words into the box, and nothing here is stored', () => {
  const page = src('orbit/SteppingOut.jsx');
  assert.deepEqual(page.match(/outBox\.(?:put|setAside)\([^;]*?\)\)/g), ['outBox.put(outText(at))', 'outBox.setAside(outText(until))']);
  // "Use last time's words" was built and taken out: no list of words can tell an old OK (NEXT §175).
  const dir = new URL('../src/', import.meta.url);
  for (const f of readdirSync(dir, { recursive: true }).filter(n => /\.(jsx?|css)$/.test(n))) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /jos\.out\b/, f);
  for (const f of MINE) assert.doesNotMatch(src(f), /(?:local|session)Storage|indexedDB|document\.cookie/, f);
});

// ---- the box ----

const MINE = ['orbit/SteppingOut.jsx', 'orbit/SetAside.jsx', 'orbit/outBox.js', 'orbit/needsCount.js', 'lib/orbit/out-box.js', 'lib/orbit/stepping-out.js'];
const DRAFT = outText(at(18)), LATER = outText(at(20));
function rig() {
  const draft = createDraft(), timers = new Map();
  let id = 0;
  const box = createOutBox({ draft, setTimer: (fn, ms) => { id += 1; timers.set(id, { fn, ms }); return id; }, clearTimer: t => timers.delete(t) });
  return { draft, box, timers, ring: () => { for (const [t, { fn }] of [...timers]) { timers.delete(t); fn(); } } };
}

test('the draft goes into an empty box and nowhere else', () => {
  const { draft, box } = rig();
  assert.equal(box.put(DRAFT), true);
  assert.deepEqual(draft.get(), { ...EMPTY_DRAFT, text: DRAFT });
  for (const [what, fill] of [
    ['words', d => d.setText('Half a thought')], ['a space', d => d.setText(' ')], ['a photo', d => d.setFiles([{ name: 'a.jpg' }])], ['a thing', d => d.setRef({ type: 'item', id: ID(1) })], ['a reply', d => d.setReplyTo('m_abc123')],
    ['the draft, changed', (d, b) => { b.put(DRAFT); d.setText(`${DRAFT} x`); }], ['the draft with a photo', (d, b) => { b.put(DRAFT); d.setFiles([{ name: 'a.jpg' }]); }], ['the draft with a thing', (d, b) => { b.put(DRAFT); d.setRef({ type: 'item' }); }], ['the draft with a reply', (d, b) => { b.put(DRAFT); d.setReplyTo('m_1'); }]
  ]) {
    const r = rig(); fill(r.draft, r.box);
    const was = r.draft.get();
    assert.equal(r.box.put(LATER), false, what);
    assert.equal(r.draft.get(), was, `${what}: as it was`);
  }
});

test('a file still being made ready is his message too: nothing goes in, and nothing is set aside from under it', () => {
  const { draft, box } = rig();
  box.adding(2); box.adding(-1);
  assert.deepEqual([box.put(DRAFT), box.setAside(DRAFT), box.canSetAside()], [false, false, false]);
  draft.setFiles([{ name: 'a.jpg' }]); box.adding(-1);
  assert.equal(box.put(DRAFT), false);
  assert.equal(box.setAside(DRAFT), true);
  assert.deepEqual(box.get().aside.files, [{ name: 'a.jpg' }]);
});

test('a box that is empty by the time he sets it aside leaves nothing set aside', () => {
  const { draft, box } = rig();
  assert.equal(box.setAside(DRAFT), true);
  assert.deepEqual([draft.get().text, box.get().aside], [DRAFT, null]);
  const b = rig(); b.draft.setText('x'); b.box.setAside(DRAFT); b.draft.setText('');
  assert.equal(b.box.canSetAside(), true);
  assert.equal(b.box.setAside(LATER), true);
  assert.deepEqual([b.draft.get().text, b.box.get().aside.text], [LATER, 'x'], 'and the earlier one stays');
});

test('another time takes the place of a draft he has not touched', () => {
  const { draft, box } = rig();
  box.put(DRAFT);
  assert.equal(box.put(LATER), true);
  assert.equal(draft.get().text, LATER);
});

test('set aside whole, and back only by his tap: into an empty box or over the untouched draft', () => {
  const { draft, box } = rig();
  const mine = { text: 'Half a thought', files: [{ name: 'a.jpg' }], replyTo: 'm_abc123', ref: { type: 'item', id: ID(1), title: 'Ferns' }, was: null, written: NOW - HOUR };
  assert.equal(box.putBack(), false, 'nothing is set aside');
  assert.deepEqual(draft.get(), EMPTY_DRAFT);
  draft.set(mine);
  assert.equal(box.setAside(DRAFT), true);
  assert.deepEqual(draft.get(), { ...EMPTY_DRAFT, text: DRAFT }, 'nothing of his is in it');
  assert.deepEqual(box.get().aside, mine);
  draft.setText(`${DRAFT} More.`);
  assert.deepEqual([box.canSetAside(), box.setAside(LATER), box.canPutBack(), box.putBack()], [false, false, false, false], 'one at a time');
  assert.deepEqual(box.get().aside, mine);
  draft.clear();
  assert.deepEqual(draft.get(), EMPTY_DRAFT, 'sent, and it did not come back by itself');
  box.adding(1); assert.equal(box.canPutBack(), false); box.adding(-1);
  assert.equal(box.putBack(), true);
  assert.deepEqual([draft.get(), box.get().aside, box.canPutBack()], [mine, null, false]);
  const b = rig(); b.draft.setText('x'); b.box.setAside(DRAFT);
  assert.equal(b.box.putBack(), true);
  assert.equal(b.draft.get().text, 'x');
  // His own again, even in the very words of the draft: another time does not take its place.
  const c = rig(); c.draft.setText(DRAFT); c.box.setAside(DRAFT); c.box.putBack();
  assert.deepEqual([c.box.put(LATER), c.draft.get().text], [false, DRAFT]);
});

test('the strip names what is set aside, also when it has no words', () => {
  const none = { ...EMPTY_DRAFT };
  assert.equal(asideLine({ ...none, text: ' Half a\n thought ' }, ''), 'Half a thought');
  assert.equal(asideLine({ ...none, replyTo: 'm_1' }, 'Is it done?'), 'Reply to: Is it done?');
  assert.equal(asideLine({ ...none, ref: { type: 'item', id: ID(1), title: 'Water the ferns' } }, ''), 'About: Water the ferns');
  assert.equal(asideLine({ text: 'x', files: [1, 2], ref: { title: 'Ferns' }, replyTo: 'm_1' }, 'q'), 'x \u00b7 2 files \u00b7 About: Ferns \u00b7 Reply to: q');
  assert.equal(asideLine({ ...none, text: ' \n' }, ''), 'A blank message');
  assert.equal(ASIDE_WAITS, 'Send or clear this one first, then it can go back.');
  assert.match(src('orbit/SetAside.jsx'), /asideLine\(aside, quoteLine\(quoted\(messages, aside\.replyTo\)\)\)/);
  assert.match(src('orbit/SteppingOut.jsx'), /'Another message is set aside already\. Open this one and send or clear it, then come back here\.'/);
});

test('a message back from its bubble comes in under the same hold, and into an empty box only: a file or a voice note under way counts', () => {
  const m = { text: 'Yes, go ahead', at: NOW - HOUR, ref: { type: 'post', id: 'x', title: 'The bins' } };
  const { box, draft, timers } = rig();
  let atChange = null;
  const off = draft.subscribe(() => { atChange ??= box.get().held; });
  assert.equal(box.takeBack(m), true); off();
  assert.deepEqual([atChange, box.get().held, timers.size], [true, true, 0], 'Send, Enter and the cards wait for the box to be drawn');
  assert.deepEqual(draft.get(), { ...EMPTY_DRAFT, text: 'Yes, go ahead', was: { title: 'The bins', at: NOW - HOUR }, written: NOW - HOUR });
  assert.equal(box.put(DRAFT), false, 'and it is his message then');
  for (const busy of [b => b.adding(1), b => b.noting(true)]) {
    const r = rig(); busy(r.box);
    assert.deepEqual([r.box.takeBack(m), r.draft.get(), r.box.get().held], [false, EMPTY_DRAFT, false]);
    assert.equal(r.box.used(), true);
  }
  // Nor is a message with a voice note set aside: the note's words would come into the draft put there.
  const v = rig(); v.draft.setText('mine'); v.box.noting('message');
  assert.deepEqual([v.box.canSetAside(), v.box.setAside(DRAFT), v.box.put(DRAFT), v.box.used(), v.draft.get().text], [false, false, false, true, 'mine']);
  const r = rig(); r.box.noting(true); r.box.noting(false);
  assert.equal(r.box.takeBack(m), true);
  // What it was about goes along when it is set aside, and back.
  assert.equal(r.box.setAside(DRAFT), true);
  assert.equal(r.draft.get().was, null);
  r.box.putBack();
  assert.equal(r.draft.get().was.title, 'The bins');
});

test('files picked before the pairing ended are nobody\'s: they come into no later draft, and no count', () => {
  const { box } = rig();
  const of = box.pairing();
  box.adding(2, of); box.forget();
  assert.equal(box.get().adding, 0);
  box.adding(1); box.adding(-1, of); box.adding(-1, of);
  assert.equal(box.get().adding, 1, 'the new pairing\'s own file is still counted');
  assert.notEqual(box.pairing(), of);
});

test('the hold: from the tap until a second after the box is drawn, however long that takes', () => {
  const { box, draft, timers, ring } = rig();
  box.drawn();
  assert.deepEqual([box.get().held, timers.size], [false, 0]);
  let atChange = null;
  const off = draft.subscribe(() => { atChange ??= box.get().held; });
  box.put(DRAFT); off();
  assert.equal(atChange, true, 'held before the box changes');
  assert.deepEqual([box.get().held, timers.size], [true, 0], 'Chat is still opening: nothing runs out');
  box.drawn(); box.drawn();
  assert.deepEqual([...timers.values()].map(t => t.ms), [HOLD_MS], 'the first drawing counts');
  assert.equal(HOLD_MS, 1000);
  assert.equal(box.get().held, true);
  ring(); assert.equal(box.get().held, false);
  box.drawn(); assert.equal(timers.size, 0);
  // Put back a moment after: the second is counted anew.
  draft.setText('x'); box.setAside(DRAFT); box.drawn(); box.putBack();
  assert.deepEqual([box.get().held, timers.size], [true, 0]);
  box.drawn(); ring(); assert.equal(box.get().held, false);
});

test('Send, Enter and the approval cards keep to the hold, and the box put back does not grow under a card', () => {
  const chat = src('orbit/Chat.jsx');
  assert.match(chat, /const send = \(\) => \{\n\s*if \(!canSend \|\| outBox\.get\(\)\.held\) return;[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if \(answer\) \{ if [^\n]*return; \}\n\s*chat\.send\(/);
  assert.match(chat, /const sendAnswer = asStory => \{\n\s*if \(!canSend \|\| outBox\.get\(\)\.held\) return;/);
  assert.match(chat, /useEffect\(\(\) => \{ outBox\.drawn\(\); \}\);/, 'every drawing of the box, the first one included');
  assert.match(chat, /const \{ held \} = useOutBox\(\);/);
  assert.match(chat, /cards\.map\(p => <PermissionCard key=\{p\.requestId\} p=\{p\} chat=\{chat\} now=\{now\} hold=\{held \|\| moved\} rest=/);
  assert.match(chat, /<SetAside [^\n]*onBack=\{\(\) => \{ still\.current = cardsRef\.current; setFolded\(still\.current\); \}\} \/>/);
  assert.match(chat, /const onKey = e => \{[^{}]*if \(e\.key === 'Enter' && outBox\.get\(\)\.held\) \{ e\.preventDefault\(\); return; \}/);
  // Nor does it for a message back from its bubble; and one line says that the box shows part of it.
  assert.match(chat, /if \(outBox\.get\(\)\.held && outBox\.get\(\)\.made === null && cardsRef\.current\) \{ still\.current = true; setFolded\(true\); \}\n\s*areaRef\.current\?\.focus/);
  assert.ok(chat.indexOf('if (!takeBox()) return;') < chat.indexOf('useEffect(fit, [text, fit]);'), 'before the box takes its height');
  assert.match(chat, /setHides\(folded && el !== null && el\.scrollHeight > el\.clientHeight \+ 1\);/);
  assert.match(chat, /\{hides && said === null && <p className="o-chat-sub">Tap the box to see all of it\.<\/p>\}/);
  assert.match(src('orbit/SetAside.jsx'), /onClick=\{\(\) => \{ onBack\(\); outBox\.putBack\(\); \}\}/);
});

test('the page: files being made ready are counted, a message set aside holds a new build back and goes with the pairing, and nothing here sends', () => {
  const chat = src('orbit/Chat.jsx');
  // Counted by the page and not by the tab: he can leave the tab and come back while one is made ready.
  assert.match(chat, /const \{ adding: preparing, unread: fileNote \} = useOutBox\(\);/);
  assert.doesNotMatch(chat, /setFileNote/, 'nor what could not be added, which he would not hear of on another tab');
  assert.match(chat, /setFiles\(\[\]\);\n\s*outBox\.leftOut\(null\);/, 'gone with the message it was about');
  assert.match(chat, /const pairing = outBox\.pairing\(\);\n\s*outBox\.adding\(take\.length\);/);
  assert.match(chat, /if \(outBox\.pairing\(\) === pairing\) setFiles\(/);
  assert.match(chat, /finally \{\n\s*outBox\.adding\(-1, pairing\);/);
  assert.doesNotMatch(chat, /outBox\.noting/, 'nor a voice note: on another tab too the box is in use for it (voiceDesk.js)');
  assert.match(src('orbit/SteppingOut.jsx'), /: noting \? 'It has a voice note with it, so it can\\'t be set aside\.' : aside !== null/);
  assert.match(chat, /<SetAside busy=\{preparing > 0 \|\| note\.phase !== 'idle'\} /);
  assert.match(src('orbit/outBox.js'), /outBox\.subscribe\(\(\) => \{ const \{ aside, adding \} = outBox\.get\(\); holdReload\('chat-aside', aside !== null \|\| adding > 0\); \}\);/);
  assert.match(src('orbit/useChat.js'), /outBox\.forget\(\);\n\s*draft\.clear\(\);\n\s*looks\.clear\(\);\n\s*setPhase\('unpaired'\);/);
  const { box, draft } = rig(); draft.setText('mine'); box.setAside(DRAFT); box.forget();
  assert.deepEqual([box.get().aside, box.get().made], [null, null]);
  // What could not be added is said until something else is, and never to the next pairing.
  const was = box.pairing();
  box.leftOut('Couldn\'t read a.pdf: no'); assert.equal(box.get().unread, 'Couldn\'t read a.pdf: no');
  box.forget(); assert.equal(box.get().unread, null);
  box.leftOut('Couldn\'t read b.pdf: no', was); assert.equal(box.get().unread, null);
  for (const f of MINE) assert.doesNotMatch(src(f), /fetch\(|sendBeacon|chatApi|\.send\(|requestSubmit|Control Room/, f);
});

// ---- what waits ----

const roster = { agents: [{ key: 'lead', name: LEAD }], tagOwners: {} };
const item = (n, extra = {}) => ({ id: ID(n), lane: 'idea', priority: 'P2', tag: 'Home', title: `Invented ${n}`, text: 'x', ...extra });
const word = (n, asked, extra = {}) => item(n, { ask: { kind: 'word', what: 'C&P', ...(asked ? { asked: new Date(asked).toISOString() } : {}) }, ...extra });
const card = (extra = {}) => ({ who: LEAD, run: null, tool: 'Bash', since: NOW - 12 * MIN, cardSince: NOW - 12 * MIN + 400, row: null, chat: true, ...extra });
const builds = (extra = {}) => ({ hold: null, limits: { session: 40, week: 20, sessionBar: 75, weekBar: 90 }, heading: null, night: { reminders: 'hold', from: at(23), until: at(7, 0, 15) }, ...extra });
const quiet = ({ now = NOW, ...o } = {}) => ({
  now, since: now - HOUR, opened: now - HOUR, bed: bedNight(now), told: null, roster, home: null, down: null, needs: 0, answers: { ...NO_ANSWERS, can: true },
  payload: { approvalWaits: [] }, payloadAt: now, board: { loaded: true, readAt: now, todos: [item(1)] }, answer: { generatedAt: now, builds: builds() }, mine: { pair: 'yes', push: 'on', device: 'iPhone' }, ...o
});
const view = o => outView(quiet(o));
const waitsOn = (...w) => ({ payload: { approvalWaits: w } });

test('what waits, counted in one line, each row with its place', () => {
  const v = view({ ...waitsOn(card(), card({ run: 'Quill', since: NOW - HOUR, cardSince: NOW - HOUR + 1, row: 'r1', chat: false, noCard: 'terminal' })), board: { loaded: true, readAt: NOW, todos: [word(1, NOW - HOUR), word(2, NOW - 26 * HOUR), item(3, { next: 1, ask: { kind: 'decide', what: 'Ferns?' } })] } });
  assert.equal(v.line, 'Before you go: 2 approval cards, 2 things waiting on your word and 1 more thing.');
  assert.deepEqual(v.rows.map(r => [r.text, r.sub, r.to]), [
    [`${LEAD} is waiting on your OK (Bash)`, `Since 1:50 PM. ${LEAD} reads nothing you send until it is answered.`, { place: 'card' }],
    ['Quill is waiting on your OK (Bash)', 'Since 1:02 PM. It has no card here. Answer it in the Claude app or at the Mac mini.', { place: 'card' }],
    ['Waiting on your word: Invented 2', 'Asked 12:02 PM yesterday.', { place: 'item', id: ID(2) }],
    ['Waiting on your word: Invented 1', 'Asked 1:02 PM.', { place: 'item', id: ID(1) }],
    ['Everything marked next waits on you.', `Invented 3. ${LEAD} can still start other work.`, { place: 'item', id: ID(3) }]
  ]);
  assert.equal(v.status, null);
  assert.equal(view(waitsOn(card())).line, 'Before you go: 1 approval card.');
  assert.equal(view({ mine: { pair: 'yes', push: 'off', device: 'iPhone' } }).line, 'Before you go: 1 thing.');
});

test('the other things Before bed looks for, at any hour: offline, the session, notifications, due today', () => {
  const v = view({ down: { key: 'x' }, answer: { generatedAt: NOW, builds: builds({ limits: { session: 80, week: 20, sessionBar: 75, weekBar: 90 } }) }, mine: { pair: 'yes', push: 'off', device: 'iPhone' }, board: { loaded: true, readAt: NOW, todos: [item(1, { due: '2026-10-14', ask: { kind: 'do', what: 'x' } }), item(2, { due: '2026-10-15', ask: { kind: 'do', what: 'x' } })] } });
  assert.equal(v.line, `Before you go: ${LEAD} is offline and 3 more things.`);
  assert.deepEqual(v.rows.map(r => r.key), ['down', 'due', 'session', 'push']);
  assert.equal(v.rows[1].text, 'Yours today: Invented 1');
  assert.deepEqual(v.rows.map(r => r.to), [{ place: 'down' }, { place: 'item', id: ID(1) }, { place: 'usage' }, { place: 'push' }]);
  const both = view({ board: { loaded: true, readAt: NOW, todos: [word(1, NOW, { due: '2026-10-14' })] } });
  assert.deepEqual(both.rows.map(r => r.key), [`word:${ID(1)}`], 'what waits on his word is said once, also when it is due');
});

test('a session waiting on an answer, and an update card that waits for his tap', () => {
  const v = view({ payload: { approvalWaits: [], needsYou: [{ key: 'a', who: 'Quill', kind: 'question', since: NOW - MIN }, { key: 'b', who: 'Quill', kind: 'idle', since: NOW - MIN }, { key: 'c', who: 'Quill', kind: 'permission', since: NOW - MIN }], loops: { proposals: [{ id: 'p1', class: 'restart-due', name: 'x', merges: 2 }, { id: 'p2', class: 'restart-due', name: 'x', state: 'restarting' }, { id: 'p3', class: 'missed', name: 'x' }] } } });
  assert.deepEqual(v.rows.map(r => [r.text, r.to]), [['Quill is waiting on an answer', { place: 'heal' }], ['Update JarvisOS', { place: 'heal' }]]);
  assert.equal(v.line, 'Before you go: 2 things.');
  // The page has no place of that name: Needs you itself is where it goes.
  assert.match(src('orbit/OrbitApp.jsx'), /: document\.getElementById\(card \? `\$\{cardDomId\(card\)\}-head` : 'o-wait'\)/);
});

test('one that was answered here is none', () => {
  assert.equal(view(waitsOn(card({ answer: { state: 'sent', at: NOW, how: 'allow' } }))).rows.length, 0);
  assert.match(view(waitsOn(card({ answer: { state: 'unsure', at: NOW, how: 'allow' } }))).rows[0].sub, /not known that the answer reached/);
});

test('nothing found is said only when everything was read, and each source that was not is named', () => {
  assert.equal(view().line, 'Before you go: nothing found that would stop the work. An approval card can still come up.');
  const cases = [
    [{ payload: null }, 'the approval cards'], [{ payload: {} }, 'the approval cards'], [{ payloadAt: NOW - 4 * MIN }, 'the approval cards'], [{ payloadAt: null }, 'the approval cards'],
    [{ board: { loaded: false, readAt: null, todos: [] } }, 'the board'], [{ board: { loaded: true, readAt: NOW - 4 * MIN, todos: [] } }, 'the board'],
    [{ answer: null }, 'the session limit'], [{ answer: { generatedAt: NOW - 6 * MIN, builds: builds() } }, 'the session limit'], [{ answer: { generatedAt: NOW, builds: builds({ night: null }) } }, 'the session limit'],
    [{ mine: { pair: 'yes', push: 'unread', device: 'iPhone' } }, 'this device\'s notifications'], [{ mine: { pair: 'yes', push: null, device: 'iPhone' } }, 'this device\'s notifications'], [{ mine: { pair: 'unread', push: null, device: 'iPhone' } }, 'this device\'s notifications'], [{ mine: { pair: null, push: null, device: 'iPhone' } }, 'this device\'s notifications']
  ];
  for (const [o, name] of cases) {
    const why = JSON.stringify(o).slice(0, 80);
    assert.deepEqual([view(o).line, view(o).status], ['Before you go: not everything could be checked.', `Couldn't check ${name}.`], why);
    const early = view({ ...o, since: NOW - 10e3, opened: NOW - 10e3 });
    assert.deepEqual([early.line, early.status], ['Before you go: still checking.', `Still checking ${name}.`], why);
    const word1 = name === 'the board' ? {} : { board: { loaded: true, readAt: NOW, todos: [word(1, NOW)] } };
    if (word1.board) assert.equal(view({ ...o, ...word1 }).line, 'Before you go: 1 thing waiting on your word. Not everything could be checked.', why);
  }
  assert.equal(view({ answer: { generatedAt: NOW, builds: builds({ limits: null }) }, since: NOW }).status, 'Couldn\'t check the session limit.', 'the server itself has no reading');
  assert.equal(view({ payload: null, board: { loaded: false }, answer: null }).status, 'Couldn\'t check the approval cards, the board and the session limit.');
  // The device's own reads begin with the sheet, the page's with the page.
  const o = { answer: null, mine: { pair: null, push: null, device: 'iPhone' }, opened: NOW };
  assert.equal(view(o).status, 'Couldn\'t check the session limit. Still checking this device\'s notifications.');
  assert.equal(view(o).line, 'Before you go: not everything could be checked.');
  assert.equal(view({ answers: { ...NO_ANSWERS, can: null }, since: NOW - 1000 }).status, 'Still checking the board.');
  assert.equal(view({ answers: { ...NO_ANSWERS, can: null } }).status, null, 'without the answers the board\'s word stands');
  assert.equal(view({ mine: { pair: 'no', push: null, device: 'iPhone' } }).status, null, 'a device that is not paired has none to check');
});

test('the rest of what waits is one row, with the number Needs you itself shows', () => {
  // Nothing that stops the work, and four things of his: never "nothing waits on you".
  const todos = { loaded: true, readAt: NOW, todos: [item(1, { ask: { kind: 'decide', what: 'x' } }), item(2, { due: '2026-10-12', ask: { kind: 'do', what: 'x' } })] };
  const v = view({ board: todos, needs: 4 });
  assert.equal(v.line, 'Before you go: nothing found that would stop the work. An approval card can still come up.');
  assert.deepEqual(v.rows.map(r => [r.text, r.sub, r.to]), [['4 things wait in Needs you', 'Decisions, things to do and the rest of its list.', { place: 'heal' }]]);
  assert.equal(view({ needs: 1 }).rows[0].text, '1 thing waits in Needs you');
  // Beside others it stands last, is no thing of its own in the line, and says that it can hold them too.
  const w = view({ ...waitsOn(card()), mine: { pair: 'yes', push: 'off', device: 'iPhone' }, needs: 5 });
  assert.equal(w.line, 'Before you go: 1 approval card and 1 more thing.');
  assert.deepEqual(w.rows.map(r => r.kind), ['card', 'more', 'count']);
  assert.equal(w.rows[2].sub, 'Some of them may be listed here too.');
  // A dash there: the read it lacks is named, or else its own name is; and the row on the open sheet stays.
  assert.equal(view({ needs: null }).status, 'Couldn\'t check Needs you.');
  assert.equal(view({ needs: null }).line, 'Before you go: not everything could be checked.');
  const lost = view({ needs: null, payload: null });
  assert.equal(lost.status, 'Couldn\'t check the approval cards.');
  assert.deepEqual(keepRows(v.rows, lost), v.rows);
  // Its number moves in place.
  assert.deepEqual(keepRows(v.rows, view({ board: todos, needs: 3 })).map(r => r.text), ['3 things wait in Needs you']);
  assert.equal(keepRows(v.rows, view({ needs: 0 }))[0].sub, 'No longer waits.');
  // One count: Waiting.jsx tells the number it draws, a dash as null, and the sheet makes none.
  const list = src('orbit/Waiting.jsx');
  assert.match(list, /const number = whole \? view\.count : desk\.count;/);
  assert.match(list, /<span className="o-wait-big">\{loading \|\| number === null \? '\u2014' : number\}<\/span>/);
  assert.match(list, /useEffect\(\(\) => \{ if \(whole\) tellNeeds\(loading \? null : view\.sure\); \}\);/);
  // And no zero while the drafts or the repos could not be read; a number above it stands.
  const none = { due: [], decide: [], push: [], pushKnown: true };
  assert.equal(waitingView(none).sure, 0);
  for (const lost of [{ postsUnsure: true }, { pushKnown: false }]) {
    assert.deepEqual([waitingView({ ...none, ...lost }).sure, waitingView({ ...none, ...lost }).count], [null, 0]);
    assert.equal(waitingView({ ...none, ...lost, heals: [{ key: 'h' }] }).sure, 1);
  }
  assert.match(src('orbit/SteppingOut.jsx'), /needs: useNeeds\(\) \}\);/);
});

// ---- the open sheet ----

test('a card that comes while it is open goes under the last row; one that is over keeps its place and says so', () => {
  const old = card({ run: 'Quill', since: NOW - HOUR, cardSince: NOW - HOUR + 1 }), mine = card({ since: NOW, cardSince: null });
  const todos = { board: { loaded: true, readAt: NOW, todos: [word(1, NOW)] } };
  const first = keepRows([], view({ ...waitsOn(old), ...todos }));
  assert.deepEqual(first.map(r => r.kind), ['card', 'word']);
  const second = keepRows(first, view({ ...waitsOn(old, mine), ...todos }));
  assert.deepEqual(second.map(r => r.text), [first[0].text, first[1].text, `${LEAD} is waiting on your OK (Bash)`]);
  assert.deepEqual(keepRows(second, view({ ...waitsOn(old, mine), ...todos })), second, 'the same view twice changes nothing');
  // Its card's own time comes a moment later: it is the same one.
  const third = keepRows(second, view({ ...waitsOn({ ...mine, cardSince: NOW + 400 }), ...todos, now: NOW + 1000 }));
  assert.equal(third.length, 3);
  assert.deepEqual([third[0].to, third[0].sub, third[0].text], [null, 'No longer waits.', first[0].text]);
  assert.deepEqual(third[2].to, { place: 'card' });
  assert.match(src('orbit/SteppingOut.jsx'), /<b>\{timeLabel\(t, now\)\}<\/b><span>\{dayTime\(at\)\}<\/span>/, 'the word on a button and its date are of the same moment');
  // A later card under the same prompt is another.
  assert.equal(keepRows(third, view({ ...waitsOn({ ...mine, cardSince: NOW + 90e3 }), ...todos, now: NOW + 91e3 })).length, 4);
  // A read that failed ends nothing.
  const failed = keepRows(second, view({ payload: null, ...todos }));
  assert.deepEqual(failed, second);
  assert.equal(keepRows(third, view({ ...waitsOn(old), ...todos }))[0].sub, first[0].sub, 'and one that is back is back');
});

test('the sheet draws by place, and none of its taps is the second of a double', () => {
  const page = src('orbit/SteppingOut.jsx');
  assert.match(page, /kept\.current\.map\(\(r, i\) => <li key=\{i\}>/);
  assert.match(page, /if \(performance\.now\(\) - tapped\.current < DOUBLE_MS\) return;/);
  assert.match(page, /const tapped = useRef\(performance\.now\(\)\);/, 'the tap that opened it counts');
  const bare = [...page.slice(page.indexOf('function Sheet')).matchAll(/onClick=\{([^}]*)/g)].map(m => m[1]).filter(s => !/^once\(|^on[A-Z]\w*$|^e => $|^e => \{ if \(e\.target === e\.currentTarget\) once\(/.test(s));
  assert.deepEqual(bare, []);
  const css = src('orbit/stepping-out.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /dialog\.o-leave \{[^}]*height: 100dvh/);
  assert.match(css, /\.o-leave-line \{ flex: none;[^}]*min-height: calc\(4 \* 1\.4em \+ 12px\)/);
  assert.match(css, /\.o-leave-list \{ flex: 1 1 0;[^}]*overflow-y: auto/);
});

test('its classes are its own', () => {
  const dir = new URL('../src/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter(f => /\.(jsx?|css)$/.test(f) && !/orbit\/(SteppingOut\.jsx|SetAside\.jsx|stepping-out\.css)$/.test(f));
  assert.ok(files.length > 40);
  for (const f of files) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /\bo-(?:leave|aside)\b/, f);
  const rules = [...src('orbit/stepping-out.css').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(m => m[1].trim()).filter(s => !s.startsWith('@') && s !== 'from');
  for (const r of rules) for (const s of r.split(',')) assert.match(s, /\.o-(?:leave|aside)/, r);
});

// ---- beside Before bed ----

test('from 8 PM the sheet leaves to Before bed what its line says, and a card that comes later is said here', () => {
  const now = at(21), old = card({ since: now - HOUR, cardSince: now - HOUR + 300 });
  const o = { now, payload: { approvalWaits: [old] }, mine: { pair: 'yes', push: 'off', device: 'iPhone' }, board: { loaded: true, readAt: now, todos: [word(1, now, { next: 1 }), item(2, { due: '2026-10-15', ask: { kind: 'do', what: 'x' } })] } };
  const bed = q => beforeBedView({ ...quiet(q), back: now - HOUR, mark: q.mark ?? null });
  const seen = q => view({ ...q, line: bed(q) });
  const line = bed(o);
  assert.deepEqual(line.rows.map(r => r.key), ['card', 'next', 'push', 'due']);
  const told = bedTold(line, '2026-10-14', now);
  const v = seen({ ...o, told });
  assert.deepEqual(v.rows.map(r => r.key), [`word:${ID(1)}`]);
  assert.equal(v.line, 'Before you go: 1 thing waiting on your word. Before bed lists 4 more.');
  assert.deepEqual([v.told.text, v.told.to], ['Open Before bed', {}]);
  assert.equal(view(o).told, null);
  // What is over by now is not counted; while something can't be read, its number stands.
  const empty = { loaded: true, readAt: now, todos: [] };
  assert.equal(seen({ ...o, told, board: empty }).line, 'Before you go: Before bed lists 2 things.');
  assert.equal(seen({ ...o, told, board: { loaded: false } }).line, 'Before you go: Before bed lists 4 things. Not everything could be checked.');
  assert.equal(seen({ ...o, told, payload: { approvalWaits: [] }, board: empty }).line, 'Before you go: Before bed lists 1 thing.');
  // Closed there before the sheet opened again, and then something can't be read: with no line to go to, all of it is here.
  const blind = view({ ...o, told, line: null, board: { loaded: false } });
  assert.deepEqual([blind.told.to, blind.rows.map(r => r.key), blind.line], [null, ['card:' + old.since + ':' + old.cardSince, 'push'], 'Before you go: 1 approval card and 1 more thing. Not everything could be checked.']);
  const reading = view({ ...o, told, line: null, since: now - 1000, board: { loaded: false } });
  assert.deepEqual([reading.told.to, reading.line], [{}, 'Before you go: Before bed lists 4 things. Still checking.'], 'still loading, its line may yet come');
  // Its line gone while the sheet is open, all of it answered or closed on another tab: no way there, and what waits is here.
  const answered = { ...o, told, payload: { approvalWaits: [] }, board: empty, mine: { pair: 'yes', push: 'on', device: 'iPhone' } };
  assert.equal(bed(answered), null);
  assert.deepEqual([seen(answered).told, seen(answered).rows, seen(answered).line], [{ text: 'Before bed', sub: 'What still waits is listed here.', to: null }, [], 'Before you go: nothing found that would stop the work. An approval card can still come up.']);
  const shut = view({ ...o, told, line: null });
  assert.deepEqual([shut.told.to, shut.rows.map(r => r.key)], [null, view(o).rows.map(r => r.key)]);
  // Only things that came since are on it: they are said here, and none is counted there.
  const other = card({ run: 'Moss', since: now + MIN, cardSince: now + MIN });
  const fresh = seen({ ...answered, now: now + 2 * MIN, payload: { approvalWaits: [other] } });
  assert.deepEqual([fresh.told.to, fresh.line], [null, 'Before you go: 1 approval card.']);
  // Something else of its own that it did not name then is not counted: it is said here.
  const less = bedTold(bed({ ...o, mine: { pair: 'yes', push: 'on', device: 'iPhone' } }), '2026-10-14', now);
  const grown = seen({ ...o, told: less });
  assert.deepEqual([grown.line, grown.rows.map(r => r.key)], ['Before you go: 1 thing waiting on your word and 1 more thing. Before bed lists 3 more.', [`word:${ID(1)}`, 'push']]);
  // Once over it stays so while the sheet is open: a row he sees here is not sent back there.
  assert.equal(seen({ ...o, told: { ...told, over: true } }).rows.length, 5);
  assert.match(src('orbit/SteppingOut.jsx'), /told: over\.current \? \{ \.\.\.told, over: true \} : told, line, needs: useNeeds\(\) \}\);\n\s*if \(view\.told\?\.to === null\) over\.current = true;/);
  const later = card({ run: 'Moss', since: now + MIN, cardSince: now + MIN });
  assert.deepEqual(seen({ ...o, told, now: now + 2 * MIN, payload: { approvalWaits: [old, later] } }).rows.map(r => r.text)[0], 'Moss is waiting on your OK (Bash)');
  // His line closed, or nothing on it: the sheet has it all.
  assert.equal(bedTold(null, '2026-10-14', now), null);
  assert.equal(bedTold({ rows: [], cards: [] }, '2026-10-14', now), null);
  assert.equal(view(o).rows.length, 5);
  assert.equal(view(o).rows.find(r => r.key === 'due').text, 'Yours tomorrow: Invented 2', 'the day is Before bed\'s own');
  assert.match(src('orbit/SteppingOut.jsx'), /useState\(\(\) => \(bed === null \? null : bedTold\(line, /, 'as its line stood when the sheet opened');
});

test('three cards are one row of Before bed\'s and three things here; past its hours the sheet says them itself', () => {
  const now = at(21), waitsNow = [card({ since: now - HOUR, cardSince: now - HOUR }), card({ run: 'Moss', since: now - 2 * HOUR, cardSince: now - 2 * HOUR }), card({ run: 'Fern', since: now - 3 * HOUR, cardSince: now - 3 * HOUR })];
  const o = { now, payload: { approvalWaits: waitsNow }, mine: { pair: 'yes', push: 'off', device: 'iPhone' } };
  const line = beforeBedView({ ...quiet(o), back: now - HOUR, mark: null });
  const told = bedTold(line, '2026-10-14', now);
  assert.equal(line.rows.length, 2);
  assert.equal(view({ ...o, told, line }).line, 'Before you go: Before bed lists 4 things.');
  assert.equal(view({ ...o, told, line: { ...line, cards: line.cards.slice(1) } }).line, 'Before you go: Before bed lists 3 things.', 'one of the three was answered');
  const first = keepRows([], view({ ...o, told, line }));
  assert.deepEqual(first, []);
  // 1:59 AM, still its night. 2:00 AM, its line is gone.
  const on = t => view({ ...o, told, line, now: t, payloadAt: t, board: { loaded: true, readAt: t, todos: [] }, answer: { generatedAt: t, builds: builds() } });
  assert.equal(on(at(1, 59, 15)).told.text, 'Open Before bed');
  const over = on(at(2, 0, 15));
  assert.deepEqual(over.told, { text: 'Before bed', sub: 'Its hours are over. What still waits is listed here.', to: null });
  assert.equal(over.line, 'Before you go: 3 approval cards and 1 more thing.');
  assert.equal(over.rows.length, 4);
});

test('the button is the first thing on the Overview, at any hour, with all that Before bed is given', () => {
  const page = src('orbit/Overview.jsx');
  const props = tag => [...new RegExp(`<${tag} ([^\\n]*?)/>`).exec(page)[1].matchAll(/(\w+)=\{([^}]*)\}/g)].map(m => `${m[1]}=${m[2]}`).filter(p => !/^(state|bedState)=/.test(p)).sort();
  assert.deepEqual(props('SteppingOut'), props('BeforeBed'));
  assert.match(page, /<main className="o-wrap o-main">\n\s*<SteppingOut /);
});
