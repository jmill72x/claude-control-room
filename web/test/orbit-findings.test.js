// What Jarvis found, on a failure's card (src/lib/orbit/findings.js; board 72f95f18): every
// state the card shows, what goes out, and what becomes of a send that does not go. The clock
// and the requests are fakes; every key, name and word is invented. The server's side of the
// same rules is server/test/findings.test.mjs.
import { test } from 'node:test';
import { REF_TEXT_MAX } from '../src/lib/orbit/ask-about.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FINDING_CHANGED, FINDING_OVER, LOOK_AGAIN, GO_IF_FITS, FINDING_HOLD_MS, FINDINGS_POLL_MS, SAME_RUN_MS, UNDATED_GO_MS, WORDS_MAX, NO_FINDINGS, CHANGED_WORDS, SHOW_CHANGE, findingChange,
  findingText, proposalLines, shownPieces, cleanFinding, findingBody, findingMark, findingView, lostFindings, createFindingsDesk
} from '../src/lib/orbit/findings.js';
import { sha256Hex } from '../src/lib/orbit/chat.js';
import { clock } from '../src/lib/orbit/page.js';

const NOW = new Date(2026, 11, 22, 11, 52).getTime();
const MIN = 60e3;
const KEY = 'cron:launchd:com.example.backup';
const OTHER = 'service:launchd:Tunnel';
const TEXT = 'The disk was full.\nI read the log: 0 bytes left.\nWould do: clear the old copies and run it again.';
const SINCE = NOW - 10 * MIN;
const alert = { key: KEY, kind: 'cron', since: SINCE, text: 'x' };
const reply = (over = {}) => ({ id: 'm_reply0001', at: NOW - 3 * MIN, text: TEXT, editedAt: null, files: 0, ...over });
const told = (over = {}) => ({ key: KEY, since: SINCE, state: 'told', at: NOW - 6 * MIN, exact: true, event: 'm_event0001', name: 'Nightly backup', others: 0, reply: null, go: null, said: null, ...over });
const refusal = (status, body = {}) => Object.assign(new Error(body.error ?? `HTTP ${status}`), { status, body });
const settle = async () => { for (let i = 0; i < 10; i++) await new Promise(ok => setImmediate(ok)); };
const at = ms => clock(NOW - ms);

function make({ findings = [told({ reply: reply() })], online = true } = {}) {
  const server = { findings, online, next: null, sent: [], lists: 0, listFail: null, hold: null, listHold: null };
  const t = { now: NOW };
  const timers = [];
  let ids = 0, changed = 0;
  const desk = createFindingsDesk({
    api: {
      list: async () => { server.lists += 1; if (server.listFail) throw server.listFail; const body = { findings: server.findings, online: server.online }; if (server.listHold) await server.listHold; return body; },
      send: async body => { server.sent.push(body); if (server.hold) await server.hold; if (server.next) { const err = server.next; server.next = null; throw err; } return { id: 'm_sent000001', seq: 1 }; }
    },
    clock: () => t.now, newId: () => `c_${(ids += 1)}`, onChanged: () => { changed += 1; }, setTimer: (fn, ms) => { timers.push({ fn, at: t.now + ms }); }
  });
  const pass = ms => { t.now += ms; for (const x of timers.splice(0)) { if (x.at <= t.now) x.fn(); else timers.push(x); } };
  // He taps "Show what changed" and waits out the second after it.
  const reread = () => { desk.hold(KEY); pass(FINDING_HOLD_MS); };
  return { desk, server, t, timers, pass, reread, changedCount: () => changed, view: (a = alert) => findingView(desk.state, a, t.now) };
}

test('nothing on the card until a read answers, for an unpaired device, or for a card this does not cover', async () => {
  const e = make();
  assert.equal(e.view(), null);
  await e.desk.load();
  assert.ok(e.view());
  assert.equal(e.view({ ...alert, key: 'local:x:y' }), null);
  assert.equal(findingView(undefined, alert, NOW), null);
  assert.equal(findingView(NO_FINDINGS, null, NOW), null);
  for (const status of [401, 403, 404]) {
    e.server.listFail = refusal(status);
    await e.desk.load();
    assert.equal(e.view(), null);
    assert.deepEqual(e.desk.state.findings, {}, 'and nothing of a finding is kept');
    e.server.listFail = null;
    await e.desk.load();
    assert.ok(e.view());
  }
  e.server.listFail = new Error('offline');
  await e.desk.load();
  assert.equal(e.view().stale, true, 'a failed read keeps what was there, and says so');
});

test('every way he was not told has its own words, no box and no Go ahead', async () => {
  const cases = [
    [{ state: 'waiting' }, true, 'On its way to Jarvis', false], [{ state: 'waiting' }, false, 'Jarvis is away and has not been told yet', false],
    [{ state: 'undelivered' }, true, 'Jarvis never got this one', true], [{ state: 'earlier', at: NOW - 60 * MIN, exact: true }, true, 'Jarvis was told of an earlier failure, not this one', true],
    [{ state: 'off' }, true, 'Jarvis was not told: events are off', true], [{ state: 'held' }, true, 'Jarvis was not told of this one', true],
    [{ state: 'soon' }, true, 'Jarvis has not been told yet', false], [{ state: 'never' }, true, 'Jarvis is not told about this one', true]
  ];
  for (const [f, online, line, chat] of cases) {
    const e = make({ findings: [{ key: KEY, since: SINCE, event: null, reply: null, ...f }], online });
    await e.desk.load();
    const v = e.view();
    assert.deepEqual([v.line, v.told, v.box, v.offer, v.chat], [line, false, false, false, chat]);
    await e.desk.send(KEY, { kind: 'go' });
    e.desk.setDraft(KEY, 'words');
    await e.desk.send(KEY);
    assert.equal(e.server.sent.length, 0);
  }
  const e = make({ findings: [{ key: KEY, since: SINCE, event: null, reply: null, state: 'earlier', at: NOW - 60 * MIN }] });
  await e.desk.load();
  assert.match(e.view().more, new RegExp(at(60 * MIN)));
});

test('told with no reply: the time, a box, no Go ahead', async () => {
  const e = make({ findings: [told()] });
  await e.desk.load();
  let v = e.view();
  assert.deepEqual([v.line, v.toldLine, v.answered, v.lines, v.text, v.box, v.offer, v.shared, v.files], [`Told Jarvis ${at(6 * MIN)}, no reply yet`, `Told Jarvis ${at(6 * MIN)}`, null, null, null, true, false, null, null]);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
  e.server.findings = [told({ exact: false })];
  await e.desk.load();
  assert.equal(e.view().toldLine, `Told Jarvis after ${at(6 * MIN)}`);
});

test('a reply in three lines is drawn in its three parts with Go ahead; any other shape whole, without one', async () => {
  const e = make();
  await e.desk.load();
  let v = e.view();
  assert.deepEqual(v.lines, { broke: 'The disk was full.', checked: 'I read the log: 0 bytes left.', would: 'clear the old copies and run it again.' });
  assert.deepEqual([v.line, v.answered, v.text, v.offer, v.box], [`Jarvis answered ${at(3 * MIN)}`, `Jarvis answered ${at(3 * MIN)}`, null, true, true]);
  for (const text of ['Looking now.', 'a\nb', 'a\nb\nc', 'a\nb\nNothing to do about it.', 'a\nb\nWould do:', 'a\nb\nc\nWould do: d']) {
    e.server.findings = [told({ reply: reply({ text }) })];
    await e.desk.load();
    v = e.view();
    assert.deepEqual([v.lines, v.text, v.offer, v.box], [null, text, false, true]);
    e.reread();
    await e.desk.send(KEY, { kind: 'go' });
    assert.equal(e.server.sent.length, 0);
  }
  e.server.findings = [told({ reply: reply({ editedAt: NOW - MIN, files: 2 }), others: 2 })];
  await e.desk.load();
  v = e.view();
  assert.equal(v.answered, `Jarvis answered ${at(3 * MIN)}, edited ${at(MIN)}`);
  assert.match(v.files, /^2 files came with it/);
  assert.equal(v.shared, 'Jarvis was told of 3 things at once, so this may be about another one.');
});

test('Go ahead: the alert, the whole hash and the flag go out; the card says so at once, and once only', async () => {
  const e = make();
  await e.desk.load();
  // What the server lists once it has it.
  e.server.findings = [told({ reply: reply(), go: { at: NOW, text: null, state: 'delivered', device: 'A phone' } })];
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 1);
  const body = e.server.sent[0];
  assert.deepEqual(body.finding, { key: KEY, shown: await sha256Hex(findingText({ event: 'm_event0001', reply: reply() })), go: true });
  assert.deepEqual([body.text, body.clientId, body.composedAt, body.confirmed], ['', 'c_1', NOW, false]);
  assert.ok(!('about' in body));
  await settle();
  const v = e.view();
  assert.deepEqual([v.offer, v.line, v.went, v.box], [false, `You said go ahead ${at(0)}, waiting for Jarvis`, `You said go ahead ${at(0)}, waiting for Jarvis`, true]);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 1);
  const q = make({ findings: [told({ reply: reply(), go: { at: NOW, text: 'Keep one.', state: 'queued' }, said: { at: NOW - MIN, text: 'Which?', state: 'delivered' } })], online: false });
  await q.desk.load();
  assert.deepEqual([q.view().went, q.view().wentWords, q.view().said, q.view().saidWords], [`You said go ahead ${at(0)}, queued until Jarvis is back`, 'Keep one.', `You wrote ${at(MIN)}, waiting for Jarvis`, 'Which?']);
});

test('words go without the flag, and a Go ahead takes what is typed with it', async () => {
  const e = make();
  await e.desk.load();
  await e.desk.send(KEY);
  assert.equal(e.server.sent.length, 0, 'nothing typed, nothing sent');
  e.desk.setDraft(KEY, 'Which copies?', 'Nightly backup failed');
  assert.equal(e.view().canSend, true);
  await e.desk.send(KEY);
  assert.deepEqual([e.server.sent[0].text, 'go' in e.server.sent[0].finding], ['Which copies?', false]);
  assert.equal(e.view().draft, '');
  assert.equal(e.view().offer, true, 'a question is not a Go ahead');
  await settle();
  e.desk.setDraft(KEY, 'Keep one.');
  await e.desk.send(KEY, { kind: 'go' });
  assert.deepEqual([e.server.sent[1].text, e.server.sent[1].finding.go], ['Keep one.', true]);
  e.desk.setDraft(KEY, 'x'.repeat(WORDS_MAX + 5));
  assert.equal(e.view().draft.length, REF_TEXT_MAX, 'what reaches Jarvis whole');
});

test('two taps send once; a finding that appears or changes sends nothing until he has been shown it, and for a second after', async () => {
  const e = make({ findings: [told()] });
  await e.desk.load();
  assert.equal(e.view().hold, false, 'the first read holds nothing');
  e.server.findings = [told({ reply: reply() })];
  await e.desk.load();
  assert.equal(e.view().hold, true);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
  e.pass(60 * MIN);
  e.desk.setDraft(KEY, 'Typed meanwhile.');
  for (const kind of ['go', 'words']) await e.desk.send(KEY, { kind });
  assert.deepEqual([e.server.sent.length, e.view().hold, e.view().canSend, e.view().reworded], [0, true, false, 'Jarvis has answered. Read it first.'], 'time alone frees nothing');
  e.desk.setDraft(KEY, '');
  e.desk.hold(KEY);
  assert.deepEqual([e.view().reworded, e.view().hold], [null, true]);
  e.pass(FINDING_HOLD_MS - 1);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
  e.pass(1);
  assert.equal(e.view().hold, false);
  await Promise.all([e.desk.send(KEY, { kind: 'go' }), e.desk.send(KEY, { kind: 'go' })]);
  assert.equal(e.server.sent.length, 1);
  await settle();
  e.server.findings = [told({ reply: reply({ text: TEXT.replace('clear', 'delete') }) })];
  await e.desk.load();
  assert.deepEqual([e.view().hold, e.view().reworded], [true, FINDING_CHANGED], 'an edit is a new finding');
  e.pass(FINDING_HOLD_MS);
  await e.desk.load();
  assert.equal(e.view().reworded, FINDING_CHANGED, 'and stays one until he has been shown it');
  e.reread();
  await e.desk.load();
  assert.equal(e.view().hold, false, 'the same one read again is not');
  // Changed again inside the second: it starts again, and the first one's timer frees nothing.
  e.server.findings = [told({ reply: reply({ text: TEXT.replace('clear', 'move') }) })];
  await e.desk.load();
  e.desk.hold(KEY);
  e.pass(600);
  e.server.findings = [told({ reply: reply() })];
  await e.desk.load();
  e.desk.hold(KEY);
  e.pass(600);
  assert.equal(e.view().hold, true);
  e.pass(400);
  assert.equal(e.view().hold, false);
  // The clock set back meanwhile does not leave them off.
  const f = make({ findings: [told()] });
  await f.desk.load();
  f.server.findings = [told({ reply: reply() })];
  await f.desk.load();
  f.desk.hold(KEY);
  f.t.now -= 5000;
  await f.desk.send(KEY, { kind: 'go' });
  assert.deepEqual([f.server.sent.length, f.view().hold], [0, true]);
  for (const x of f.timers.splice(0)) x.fn();
  assert.equal(f.view().hold, false);
  await f.desk.send(KEY, { kind: 'go' });
  assert.equal(f.server.sent.length, 1);
});

test('refused because it changed, or is over, or was given already: said, words kept, and nothing sent again', async () => {
  const e = make();
  await e.desk.load();
  e.desk.setDraft(KEY, 'Do it.');
  e.server.next = refusal(409, { error: FINDING_CHANGED, changed: true });
  const lists = e.server.lists;
  await e.desk.send(KEY, { kind: 'go', title: 'Nightly backup failed' });
  await settle();
  assert.equal(e.view().note.text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  assert.equal(e.view().draft, 'Do it.');
  assert.ok(e.server.lists > lists, 'read again at once');
  assert.equal(e.view().note.action, undefined);
  e.server.next = refusal(409, { error: FINDING_OVER, over: true });
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.view().note.text, FINDING_OVER);
  assert.equal(e.changedCount(), 1, 'the page reads the dashboard again');
  assert.deepEqual(lostFindings(e.desk.state, [KEY]), []);
  assert.deepEqual(lostFindings(e.desk.state, []), [{ key: KEY, title: 'Nightly backup failed', text: 'Do it.', note: FINDING_OVER }]);
  e.desk.discard(KEY);
  assert.deepEqual(lostFindings(e.desk.state, []), []);
  // A tap with no words on a failure that is over is named too, once its card is gone.
  e.server.next = refusal(409, { error: FINDING_OVER, over: true });
  await e.desk.send(KEY, { kind: 'go', title: 'Nightly backup failed' });
  assert.deepEqual(lostFindings(e.desk.state, []), [{ key: KEY, title: 'Nightly backup failed', text: null, note: FINDING_OVER }]);
  e.server.next = refusal(409, { error: 'x', answered: true });
  await e.desk.send(KEY, { kind: 'go' });
  await settle();
  assert.equal(e.view().note.text, 'Go ahead was already given on another device.');
  assert.deepEqual(lostFindings(e.desk.state, []), [], 'that one leaves with its card');
  e.desk.setDraft(KEY, 'typed');
  assert.match(lostFindings(e.desk.state, [])[0].note, /already given/);
});

test('no answer: Try again sends the same message; once the finding changed it sends nothing', async () => {
  const e = make();
  await e.desk.load();
  e.server.next = new Error('offline');
  await e.desk.send(KEY, { kind: 'go' });
  assert.deepEqual(e.view().note, { text: 'Not sent: the server did not answer.', action: 'Try again' });
  e.t.now += MIN;
  await e.desk.send(KEY, { confirmed: true });
  assert.deepEqual([e.server.sent[1].clientId, e.server.sent[1].composedAt, e.server.sent[1].confirmed, e.server.sent[1].finding.go], ['c_1', NOW, true, true]);
  // Held for a retry, and the next read brings another reply.
  const f = make();
  await f.desk.load();
  f.server.next = refusal(409, { error: 'late', stale: true, composedAt: NOW });
  await f.desk.send(KEY, { kind: 'go' });
  assert.equal(f.view().note.action, 'Send now');
  f.server.findings = [told({ reply: reply({ id: 'm_reply0002' }) })];
  await f.desk.load();
  assert.deepEqual([f.view().note, f.view().reworded], [null, `${FINDING_CHANGED} Your Go ahead was not sent.`], 'said once, above the buttons');
  f.reread();
  assert.equal(f.view().note.text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  await f.desk.send(KEY, { confirmed: true });
  assert.equal(f.server.sent.length, 1);
  // Or it changed while the send was still on its way.
  const g = make();
  await g.desk.load();
  let go;
  g.server.hold = new Promise(ok => { go = ok; });
  g.server.next = new Error('offline');
  const flying = g.desk.send(KEY, { kind: 'go' });
  await settle();
  g.server.findings = [told({ reply: reply({ text: 'x\ny\nWould do: z' }) })];
  await g.desk.load();
  g.server.hold = null; go();
  await flying;
  g.reread();
  await g.desk.send(KEY, { confirmed: true });
  assert.equal(g.server.sent.length, 1, 'a Go ahead for the words he read is never one for others');
  assert.equal(g.view().note.text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  // One that did land: the card shows it, and Try again has nothing to do.
  const h = make();
  await h.desk.load();
  h.server.next = new Error('offline');
  await h.desk.send(KEY, { kind: 'go' });
  h.server.findings = [told({ reply: reply(), go: { at: NOW, text: null, state: 'delivered' } })];
  await h.desk.load();
  await h.desk.send(KEY, { confirmed: true });
  assert.deepEqual([h.server.sent.length, h.view().note], [1, null]);
});

test('the other refusals: an unpaired device and a 400 are said; nothing is retried', async () => {
  const e = make();
  await e.desk.load();
  for (const [err, words] of [[refusal(401), 'Not sent: this device is not paired any more.'], [refusal(400, { error: 'no' }), 'Not sent: no.']]) {
    e.server.next = err;
    await e.desk.send(KEY, { kind: 'go' });
    assert.deepEqual(e.view().note, { text: words });
  }
});

test('a read that began before a send does not take its Go ahead off the card', async () => {
  const e = make();
  await e.desk.load();
  let go;
  e.server.listHold = new Promise(ok => { go = ok; });
  const reading = e.desk.load();
  await settle();
  e.server.listHold = null;
  await e.desk.send(KEY, { kind: 'go' });
  e.server.findings = [told({ reply: reply(), go: { at: NOW, text: null, state: 'queued' } })];
  go();
  await reading;
  assert.equal(e.view().offer, false);
});

test('a failure newer than the last read shows no finding, on the card or for a send', async () => {
  const e = make();
  await e.desk.load();
  assert.ok(e.view({ ...alert, since: SINCE + SAME_RUN_MS }), 'the time wanders by a few seconds');
  assert.equal(e.view({ ...alert, since: SINCE + SAME_RUN_MS + 1 }), null);
  assert.equal(e.view({ ...alert, since: null }), null);
  e.server.findings = [told({ since: null, reply: reply() })];
  await e.desk.load();
  assert.ok(e.view({ ...alert, since: null }));
  assert.equal(e.view(), null);
});

// He was told of the run at 10:42, answered at 10:49, and it failed again at 11:42.
const WAS = NOW - 70 * MIN;
const earlier = (over = {}) => told({ state: 'earlier', failedAt: WAS, at: NOW - 66 * MIN, reply: reply({ at: NOW - 63 * MIN }), ...over });

test('failed again with no recovery seen: his last finding stays, marked, with words and no Go ahead', async () => {
  const e = make({ findings: [earlier()] });
  await e.desk.load();
  let v = e.view();
  assert.deepEqual([v.told, v.line, v.toldLine, v.answered], [true, `Jarvis answered ${at(63 * MIN)}, about an earlier run`, `Told Jarvis of an earlier run ${at(66 * MIN)}`, `Jarvis answered ${at(63 * MIN)}`]);
  assert.equal(v.earlier, `This is about an earlier run, from ${at(70 * MIN)}. Jarvis was not told of the latest one, so there is no Go ahead.`);
  assert.deepEqual([v.lines.would, v.offer, v.box, v.undated], ['clear the old copies and run it again.', false, true, null]);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0, 'not by a tap that was on its way either');
  e.desk.setDraft(KEY, 'What now?');
  await e.desk.send(KEY);
  assert.deepEqual(e.server.sent[0].finding, { key: KEY, shown: await sha256Hex(JSON.stringify(['finding-1', 'm_reply0001', TEXT, 'earlier'])) });
  assert.equal(e.server.sent[0].text, 'What now?');
  // It fails once more before the next read: no less about an earlier run, so the box stays.
  assert.equal(e.view({ ...alert, since: NOW }).box, true);
  assert.equal(e.view({ ...alert, since: null }), null, 'but not with no time at all');
  // Not a run: a service.
  const s = make({ findings: [earlier({ key: OTHER })] });
  await s.desk.load();
  v = s.view({ ...alert, key: OTHER, kind: 'service' });
  assert.deepEqual([v.line, v.earlier], [`Jarvis answered ${at(63 * MIN)}, about an earlier outage`, `This is about an earlier outage, from ${at(70 * MIN)}. Jarvis was not told of the latest one, so there is no Go ahead.`]);
  const src = readFileSync(new URL('../src/orbit/Finding.jsx', import.meta.url), 'utf8');
  assert.match(src, /\{view\.earlier && <p className="o-answer-note o-answer-note-bad">\{view\.earlier\}<\/p>\}/);
  assert.match(src, /<textarea id=\{boxId\}[^>]*maxLength=\{REF_TEXT_MAX\}/);
  assert.ok(src.indexOf('{view.earlier &&') < src.indexOf('{view.answered && <h3'), 'said before the finding');
});

test('an earlier run: a reply written or edited since, no known start, no reply yet, a Go ahead from before', async () => {
  const view = async over => { const e = make({ findings: [earlier(over)] }); await e.desk.load(); return e.view(); };
  const either = `Jarvis was told of an earlier run, from ${at(70 * MIN)}, and wrote this after the latest one began. It may be about either, so there is no Go ahead.`;
  for (const [r, words] of [[{ at: SINCE + MIN }, either], [{ at: SINCE - SAME_RUN_MS }, either], [{ at: NOW - 63 * MIN, editedAt: NOW - MIN }, either], [{ at: SINCE - SAME_RUN_MS - 1 }, null]]) {
    const v = await view({ reply: reply(r) });
    assert.deepEqual([v.earlier === either, v.line.includes(', maybe about an earlier run'), v.offer], [words === either, words === either, false], JSON.stringify(r));
  }
  assert.equal((await view({ failedAt: null })).earlier, `This is about an earlier run, the one he was told of ${at(66 * MIN)}. Jarvis was not told of the latest one, so there is no Go ahead.`);
  assert.match((await view({ failedAt: null, exact: false })).earlier, new RegExp(`told of after ${at(66 * MIN)}\\. `));
  assert.equal((await view({ exact: false })).toldLine, `Told Jarvis of an earlier run after ${at(66 * MIN)}`);
  const none = await view({ reply: null });
  assert.deepEqual([none.line, none.earlier, none.answered, none.box, none.offer], ['Jarvis was told of an earlier failure, not this one', `He was told of an earlier run, from ${at(70 * MIN)}. He is told again only after it recovers and fails again.`, null, true, false]);
  const went = await view({ go: { at: NOW - 60 * MIN, text: null, state: 'delivered' } });
  assert.deepEqual([went.went, went.line], [`You said go ahead ${at(60 * MIN)}, on this earlier finding`, `Jarvis answered ${at(63 * MIN)}, about an earlier run`]);
});

test('only the log moved: the card says it may be an earlier run, never that it ran again', async () => {
  const view = async over => { const e = make({ findings: [earlier({ maybe: true, ...over })] }); await e.desk.load(); return { e, v: e.view() }; };
  const { e, v } = await view();
  assert.deepEqual([v.line, v.toldLine, v.offer, v.box], [`Jarvis answered ${at(63 * MIN)}, maybe about an earlier run`, `Told Jarvis ${at(66 * MIN)}`, false, true]);
  assert.equal(v.earlier, `Jarvis was told of a failure from ${at(70 * MIN)}. The job's log has changed since, so this may be about an earlier run, and there is no Go ahead.`);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
  const none = (await view({ reply: null, exact: false })).v;
  assert.deepEqual([none.line, none.toldLine, none.earlier], ['Jarvis was told of a failure, maybe not this one', `Told Jarvis after ${at(66 * MIN)}`, `Jarvis was told of a failure from ${at(70 * MIN)}. The job's log has changed since, so that may have been an earlier run. He is told again only after it recovers and fails again.`]);
  assert.match((await view({ failedAt: null })).v.earlier, /^Jarvis was told of a failure\. The job's log has changed since, /);
  assert.equal((await view({ go: { at: NOW - 60 * MIN, text: null, state: 'delivered' } })).v.went, `You said go ahead ${at(60 * MIN)}, on this finding`);
  // Only the server's own yes, and only on an earlier one.
  assert.deepEqual([cleanFinding(earlier({ maybe: 1 })).maybe, cleanFinding(told({ maybe: true })).maybe, cleanFinding(earlier({ maybe: true })).maybe], [false, false, true]);
});

test('another run whose failure left no mark on the log: earlier for sure, and nothing said of when', async () => {
  const view = async (over, a = alert) => { const e = make({ findings: [earlier({ failedAt: SINCE, at: NOW - 6 * MIN, reply: reply({ at: NOW - 3 * MIN }), ...over })] }); await e.desk.load(); return e.view(a); };
  let v = await view();
  assert.deepEqual([v.line, v.toldLine, v.offer, v.box, v.undated], [`Jarvis answered ${at(3 * MIN)}, maybe about an earlier run`, `Told Jarvis of an earlier run ${at(6 * MIN)}`, false, true, null]);
  assert.equal(v.earlier, `He was told of an earlier run ${at(6 * MIN)}. The job has run again since, and when is not known, so this may be about either run, and there is no Go ahead.`);
  v = await view({ reply: null });
  assert.equal(v.earlier, `He was told of an earlier run ${at(6 * MIN)}. He is told again only after it recovers and fails again.`);
  // No start known at all: said once, not twice.
  v = await view({ since: null }, { ...alert, since: null });
  assert.deepEqual([v.undated, v.offer], [null, false]);
  assert.match(v.earlier, /The job has run again since, and when is not known/);
});

test('it fails again while the card is open: the buttons are held, a Go ahead waiting to be sent again is dropped, typed words stay', async () => {
  const e = make();
  await e.desk.load();
  e.server.next = new Error('offline');
  e.desk.setDraft(KEY, 'Keep one.');
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.view().note.action, 'Try again');
  e.server.findings = [earlier({ reply: reply() })];
  await e.desk.load();
  const v = e.view();
  assert.deepEqual([v.hold, v.offer, v.draft, v.reworded], [true, false, 'Keep one.', `${FINDING_CHANGED} Your Go ahead was not sent.`]);
  e.reread();
  await e.desk.send(KEY, { confirmed: true });
  assert.equal(e.server.sent.length, 1);
});

test('what a tap would act on has changed: said, and off until shown; the clock alone, or what changes nothing for a tap, is not', async () => {
  const late = (over = {}) => earlier({ failedAt: SINCE - 60 * MIN, asked: "m_look00001", check: 'ok', reply: reply(), ...over });
  const day = 24 * 60 * MIN;
  for (const [name, from, to, words] of [
    ['another reply', told({ reply: reply() }), told({ reply: reply({ id: 'm_reply0002' }) }), CHANGED_WORDS.reply],
    ['its words', told({ reply: reply() }), told({ reply: reply({ text: TEXT.replace('clear', 'delete') }) }), CHANGED_WORDS.reply],
    ['a first reply', told(), told({ reply: reply() }), CHANGED_WORDS.first],
    ['a first reply on one he was not told of when the page read it', { key: KEY, since: SINCE, state: 'soon' }, told({ reply: reply() }), CHANGED_WORDS.first],
    ['the job ran again', told({ reply: reply() }), earlier({ reply: reply() }), CHANGED_WORDS.run],
    ['it may have', told({ reply: reply() }), earlier({ maybe: true, reply: reply() }), CHANGED_WORDS.run],
    ['maybe, then for sure', late({ maybe: true }), late(), CHANGED_WORDS.run],
    ['the newest one ended otherwise', late(), late({ check: 'code' }), CHANGED_WORDS.run],
    ['and alike again', late({ check: 'code' }), late(), CHANGED_WORDS.run],
    ['which run can\'t be read', told({ reply: reply() }), told({ unread: true, reply: reply() }), CHANGED_WORDS.run],
    ['when it failed is not known now', told({ reply: reply() }), told({ since: null, reply: reply() }), CHANGED_WORDS.run],
    ['the run he was told of', late(), late({ failedAt: SINCE - 90 * MIN }), CHANGED_WORDS.run],
    ['it answered three at once', told({ reply: reply() }), told({ others: 2, reply: reply() }), CHANGED_WORDS.run],
    ['it answers a Look again', late({ asked: null }), late(), CHANGED_WORDS.run],
    ['a new event, not answered yet', told({ reply: reply() }), told({ event: 'm_event0009' }), CHANGED_WORDS.run],
    ['a new event after one not answered', told(), told({ event: 'm_event0009' }), CHANGED_WORDS.run],
    ['it ran again, and no time says when', told({ failedAt: SINCE, reply: reply() }), earlier({ failedAt: SINCE, reply: reply() }), CHANGED_WORDS.run]
  ]) {
    const e = make({ findings: [from] });
    await e.desk.load();
    assert.equal(e.desk.state.reworded[KEY], undefined, name);
    e.desk.setDraft(KEY, 'Mine.');
    e.server.findings = [to];
    await e.desk.load();
    assert.equal(CHANGED_WORDS[e.desk.state.reworded[KEY]], words, name);
    e.pass(60 * MIN);
    for (const kind of ['go', 'check', 'look', 'words']) await e.desk.send(KEY, { kind });
    assert.deepEqual([e.server.sent.length, e.desk.state.drafts[KEY]], [0, 'Mine.'], name);
    e.reread();
    await e.desk.send(KEY);
    assert.equal(e.server.sent.length, 1, name);
  }
  for (const [name, from, to] of [
    ['nothing', told({ reply: reply() }), told({ reply: reply() })],
    ['a rounded time', told({ reply: reply() }), told({ since: SINCE + 36e3, reply: reply() })],
    ['his Go ahead, given elsewhere', told({ reply: reply() }), told({ reply: reply(), go: { at: NOW, text: null, state: 'delivered' } })],
    ['only the shared log moved again', late({ maybe: true }), late({ maybe: true, since: SINCE + 20 * MIN })],
    ['a newer failure than the newer one', late(), late({ since: SINCE + 5 * MIN })],
    ['the same, on his first reply', earlier({ reply: reply() }), earlier({ since: SINCE + 5 * MIN, reply: reply() })],
    ['the same, and when is not known now', late(), late({ since: null })],
    ['a day passed', late(), late({ check: 'old' })],
    ['the exact time he was told', told({ exact: false, reply: reply() }), told({ exact: true, at: NOW - 5 * MIN, reply: reply() })],
    ['he was told, and has not answered', { key: KEY, since: SINCE, state: 'soon' }, told()],
    ['he is not told of this one yet', told({ reply: reply() }), { key: KEY, since: SINCE, state: 'waiting' }]
  ]) {
    const e = make({ findings: [from] });
    await e.desk.load();
    e.t.now += day;
    e.server.findings = [to];
    await e.desk.load();
    assert.deepEqual(e.desk.state.reworded, {}, name);
  }
  // In steps too small to count one by one; taken back; and gone from the list for a read.
  const e = make();
  await e.desk.load();
  for (const [step, want] of [[40e3, undefined], [80e3, 'run'], [40e3, undefined], [0, undefined]]) {
    e.server.findings = [told({ since: SINCE + step, reply: reply() })];
    await e.desk.load();
    assert.equal(e.desk.state.reworded[KEY], want, String(step));
  }
  e.server.findings = [];
  await e.desk.load();
  e.server.findings = [told({ reply: reply({ id: 'm_reply0002' }) })];
  await e.desk.load();
  assert.equal(e.desk.state.reworded[KEY], 'reply');
  // Held for a retry, and only the run changed: his Go ahead was for the one he read.
  const f = make({ findings: [late()] });
  await f.desk.load();
  f.server.next = new Error('offline');
  await f.desk.send(KEY, { kind: 'check' });
  assert.equal(f.server.sent.length, 1);
  f.server.findings = [late({ failedAt: SINCE - 90 * MIN })];
  await f.desk.load();
  assert.equal(f.desk.state.notes[KEY].text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  f.reread();
  await f.desk.send(KEY, { confirmed: true });
  assert.equal(f.server.sent.length, 1);
  // The same, with the change seen while that send was still on its way.
  const g = make({ findings: [late()] });
  await g.desk.load();
  let land;
  g.server.hold = new Promise(ok => { land = ok; });
  g.server.next = new Error('offline');
  const flying = g.desk.send(KEY, { kind: 'check' });
  await settle();
  g.server.findings = [late({ failedAt: SINCE - 90 * MIN })];
  await g.desk.load();
  g.server.hold = null; land();
  await flying;
  g.reread();
  assert.equal(g.desk.state.notes[KEY].action, 'Try again');
  await g.desk.send(KEY, { confirmed: true });
  assert.deepEqual([g.server.sent.length, g.desk.state.notes[KEY].text], [1, `${FINDING_CHANGED} Your Go ahead was not sent.`]);
  assert.equal(findingChange(null, null), null);
});

test('a job that fails every minute or so: the card asks for one look when it turns earlier, and no more', async () => {
  const e = make({ findings: [told({ failedAt: SINCE, looks: true, look: null, reply: reply() })] });
  await e.desk.load();
  const again = n => earlier({ failedAt: SINCE, since: SINCE + n * 90e3, look: null, reply: reply() });
  e.server.findings = [again(1)];
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: SINCE + 90e3 }).reworded, CHANGED_WORDS.run);
  e.reread();
  for (let n = 2; n < 12; n++) {
    e.t.now += 90e3;
    e.server.findings = [again(n)];
    await e.desk.load();
    const v = e.view({ ...alert, since: SINCE + n * 90e3 });
    assert.deepEqual([v.reworded, v.hold, v.offer, v.again], [null, false, false, true], String(n));
  }
  // A Look again that did not go is still his to send; it names no failure of the page's.
  e.server.next = new Error('offline');
  await e.desk.send(KEY, { kind: 'look' });
  e.server.findings = [again(12)];
  await e.desk.load();
  await e.desk.send(KEY, { confirmed: true });
  assert.deepEqual(e.server.sent.map(b => [b.clientId, Object.keys(b.finding).sort().join()]), [['c_1', 'again,key,shown'], ['c_1', 'again,key,shown']]);
  // Another exit code on the newest one is a change all the same: it decides what he can tap.
  const f = make({ findings: [earlier({ asked: 'm_look00001', check: 'ok', reply: reply() })] });
  await f.desk.load();
  f.server.findings = [earlier({ asked: 'm_look00001', check: 'code', since: SINCE + 90e3, reply: reply() })];
  await f.desk.load();
  assert.equal(f.desk.state.reworded[KEY], 'run');
});

test('a send that did not go is marked for the closed card until it goes or is discarded; what is settled is not', async () => {
  const wait = earlier({ asked: 'm_look00001', check: 'ok', look: { at: NOW - 60 * MIN, state: 'delivered', answered: true, next: NOW - MIN }, reply: reply() });
  for (const kind of ['go', 'words', 'look', 'check']) for (const err of [new Error('offline'), refusal(500), refusal(401), refusal(400, { error: 'no' }), refusal(409, { stale: true, composedAt: NOW }), refusal(409, { changed: true }), refusal(409, { over: true })]) {
    const e = make({ findings: [kind === 'look' || kind === 'check' ? wait : told({ reply: reply() })] });
    await e.desk.load();
    assert.equal(e.view().unsent, false);
    if (kind === 'words') e.desk.setDraft(KEY, 'Why?');
    assert.equal(e.view().unsent, false, 'typed is not sent');
    e.server.next = err;
    await e.desk.send(KEY, { kind });
    await settle();
    const name = `${kind} ${err.status} ${Object.keys(err.body ?? {})}`;
    assert.deepEqual([e.server.sent.length, e.view().unsent], [1, true], name);
    await e.desk.load();
    assert.equal(e.view().unsent, true, name);
    if (kind === 'words') assert.equal(e.view().draft, 'Why?', name);
    e.desk.discard(KEY);
    assert.deepEqual([e.view().unsent, e.view().note, e.view().draft], [false, null, ''], name);
  }
  // The change is said above the buttons then, and the closed card says Not sent all the same.
  const e = make();
  await e.desk.load();
  e.server.next = new Error('offline');
  await e.desk.send(KEY, { kind: 'go' });
  e.server.findings = [earlier({ reply: reply() })];
  await e.desk.load();
  assert.deepEqual([e.view().note, e.view().unsent], [null, true]);
  // One the server does not show as told keeps it too.
  e.server.findings = [{ key: KEY, since: SINCE, state: 'waiting' }];
  await e.desk.load();
  assert.deepEqual([e.view().told, e.view().unsent], [false, true]);
  // It goes at last.
  const f = make();
  await f.desk.load();
  f.server.next = new Error('offline');
  await f.desk.send(KEY, { kind: 'go' });
  await f.desk.send(KEY, { confirmed: true });
  assert.equal(f.view().unsent, false);
  // Settled: asked or given already. Words typed with that Go ahead did not go.
  for (const [kind, body, draft, want] of [['look', { asked: true }, '', false], ['go', { answered: true }, '', false], ['go', { answered: true }, 'And tell me.', true]]) {
    const g = make({ findings: [kind === 'look' ? wait : told({ reply: reply() })] });
    await g.desk.load();
    if (draft) g.desk.setDraft(KEY, draft);
    g.server.next = refusal(409, body);
    await g.desk.send(KEY, { kind });
    await settle();
    assert.deepEqual([g.server.sent.length, g.view().unsent, g.view().draft], [1, want, draft], `${kind} ${draft}`);
  }
});

test('it turns out to be there after all, from this send or another device: no longer "Not sent"', async () => {
  const old = { at: NOW - 60 * MIN, state: 'delivered', answered: true, next: NOW - MIN };
  const wait = (over = {}) => earlier({ asked: 'm_look00001', check: 'ok', look: old, reply: reply(), ...over });
  const mine = (text, at = NOW + 2000) => ({ at, text, state: 'delivered' });
  const run = async ({ from, kind, draft = '', to, err = new Error('offline'), later = null }) => {
    const e = make({ findings: [from] });
    await e.desk.load();
    if (draft) e.desk.setDraft(KEY, draft, 'Nightly backup failed');
    e.server.next = err;
    await e.desk.send(KEY, { kind });
    if (later !== null) e.desk.setDraft(KEY, later);
    e.server.findings = [to];
    await e.desk.load();
    const got = [e.view().unsent, e.view().note?.text ?? null, e.view().draft];
    if (to.reply && !got[0]) {
      await e.desk.send(KEY, { confirmed: true });
      assert.equal(e.server.sent.length, 1, 'a retry has nothing to send');
    }
    return got;
  };
  const said = 'Go ahead was already given, so these words were not sent.';
  const first = told({ reply: reply() });
  // This very one landed, its answer lost: his words went with it.
  assert.deepEqual(await run({ from: first, kind: 'go', to: told({ reply: reply(), go: mine(null) }) }), [false, null, '']);
  assert.deepEqual(await run({ from: first, kind: 'go', draft: 'Do it. ', to: told({ reply: reply(), go: mine('Do it. ') }) }), [false, null, '']);
  assert.deepEqual(await run({ from: first, kind: 'go', draft: '  ', to: told({ reply: reply(), go: mine(null) }) }), [false, null, '']);
  assert.deepEqual(await run({ from: first, kind: 'words', draft: 'Why?', to: told({ reply: reply(), said: mine('Why?') }) }), [false, null, '']);
  assert.deepEqual(await run({ from: first, kind: 'words', draft: 'Why?', later: 'Why? And when?', to: told({ reply: reply(), said: mine('Why?') }) }), [false, null, 'Why? And when?'], 'typed since');
  assert.deepEqual(await run({ from: wait(), kind: 'look', draft: 'Mine.', to: wait({ look: { at: NOW + 2000, state: 'delivered', answered: false, next: NOW + 60 * MIN } }) }), [false, null, 'Mine.']);
  assert.deepEqual(await run({ from: wait(), kind: 'check', to: wait({ go: mine(null) }) }), [false, null, '']);
  // The finding turned earlier in the same read: a Go ahead that did go is not said to be lost.
  assert.deepEqual(await run({ from: first, kind: 'go', to: earlier({ reply: reply(), go: mine(null) }) }), [false, null, '']);
  // Another device's, also after a refusal that holds nothing to try again.
  assert.deepEqual(await run({ from: first, kind: 'go', err: refusal(400, { error: 'no' }), to: told({ reply: reply(), go: mine('From the tablet.') }) }), [false, null, '']);
  assert.deepEqual(await run({ from: first, kind: 'go', draft: 'Do it.', to: told({ reply: reply(), go: mine('From the tablet.') }) }), [true, said, 'Do it.'], 'his words did not go');
  assert.deepEqual(await run({ from: first, kind: 'go', draft: 'Do it.', err: refusal(400, { error: 'no' }), to: told({ reply: reply(), go: mine('Do it.') }) }), [true, said, 'Do it.'], 'refused, so not his');
  // Not there: other words, the same ones from before, a Look again he knew of, another button's.
  const kept = async o => (await run({ ...o, err: refusal(400, { error: 'no' }) }))[0];
  assert.equal(await kept({ from: first, kind: 'words', draft: 'Why?', to: told({ reply: reply(), said: mine('Other.') }) }), true);
  assert.deepEqual(await run({ from: first, kind: 'words', draft: 'Why?', err: refusal(400, { error: 'no' }), to: told({ reply: reply(), go: mine(null) }) }), [true, 'Not sent: no.', 'Why?']);
  assert.equal(await kept({ from: wait(), kind: 'words', draft: 'Why?', to: wait({ look: { ...old, at: NOW + 2000 } }) }), true);
  assert.equal(await kept({ from: wait(), kind: 'look', to: wait() }), true);
  assert.equal(await kept({ from: wait(), kind: 'look', to: wait({ look: null }) }), true);
  for (const [was, now] of [[mine('Why?', NOW - MIN), mine('Why?', NOW - MIN)], [null, mine('Other.')]]) {
    const e = make({ findings: [told({ reply: reply(), said: was })] });
    await e.desk.load();
    e.desk.setDraft(KEY, 'Why?');
    e.server.next = new Error('offline');
    await e.desk.send(KEY);
    e.server.findings = [told({ reply: reply(), said: now })];
    await e.desk.load();
    assert.deepEqual([e.view().unsent, e.view().note.action, e.view().draft], [true, 'Try again', 'Why?']);
  }
  // The read that brings it comes back before that send does.
  const e = make();
  await e.desk.load();
  let land;
  e.server.hold = new Promise(ok => { land = ok; });
  e.server.next = new Error('offline');
  const flying = e.desk.send(KEY, { kind: 'go' });
  await settle();
  e.server.findings = [told({ reply: reply(), go: mine(null) })];
  await e.desk.load();
  land();
  await flying;
  assert.deepEqual([e.view().unsent, e.view().note, e.view().went !== null], [false, null, true]);
});

test('its start was known when he was told and is not now: no Go ahead until it is', async () => {
  const e = make({ findings: [told({ since: null, failedAt: WAS, reply: reply() })] });
  await e.desk.load();
  const v = e.view({ ...alert, since: null });
  assert.deepEqual([v.undated, v.offer, v.box], ['When this failed is not known, so this may be about an earlier run. There is no Go ahead until it is known.', false, true]);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
});

test('no known time of failure: the card says it may be about an earlier run, and Go ahead ends 24 hours after he was told', async () => {
  const words = 'When this failed is not known, so this may be about an earlier run.';
  const undated = (over = {}) => make({ findings: [told({ since: null, reply: reply(), ...over })] });
  const a = { ...alert, since: null };
  const e = undated();
  await e.desk.load();
  assert.deepEqual([e.view(a).undated, e.view(a).offer], [words, true]);
  e.t.now = NOW - 6 * MIN + UNDATED_GO_MS - 1;
  assert.equal(e.view(a).offer, true);
  e.t.now += 1;
  const v = e.view(a);
  assert.deepEqual([v.undated, v.offer, v.box, v.lines.would], [`${words} He was told over 24 hours ago, so there is no Go ahead. Type to him instead.`, false, true, 'clear the old copies and run it again.']);
  // Given in time, or never offered: nothing about an end.
  for (const over of [{ go: { at: NOW, text: null, state: 'delivered' } }, { reply: null }, { reply: reply({ text: 'Looking.' }) }]) {
    const g = undated(over);
    await g.desk.load();
    g.t.now += UNDATED_GO_MS;
    assert.equal(g.view(a).undated, words);
  }
  const d = make();
  await d.desk.load();
  d.t.now += 3 * UNDATED_GO_MS;
  assert.deepEqual([d.view().undated, d.view().offer], [null, true], 'with a known time there is no such end');
  assert.match(readFileSync(new URL('../src/orbit/Finding.jsx', import.meta.url), 'utf8'), /\{view\.undated && <p[^\n]*>\{view\.undated\}<\/p>\}/);
});

// ---- Look again, and Go ahead if it still fits (board d6cc41df) ----

const LOOK = 'm_look000001';
const early = (over = {}) => told({ state: 'earlier', since: NOW - 2 * MIN, failedAt: SINCE, reply: reply(), look: null, ...over });
const again = (over = {}) => ({ at: NOW - 4 * MIN, queued: false, answered: true, next: NOW + MIN, ...over });

test('Look again is on a card about an earlier failure, when the server takes one, and never beside Go ahead', async () => {
  const cases = [
    [early(), true], [early({ maybe: true }), true], [early({ reply: null }), true],
    [early({ look: again() }), false], [early({ look: again({ next: NOW }) }), true], [early({ look: again({ answered: false, queued: true, next: null }) }), false],
    [early({ look: undefined }), false], [early({ look: 'x' }), false], [early({ look: { at: 'x' } }), false],
    [told({ reply: reply(), failedAt: SINCE, look: null }), false], [told({ look: null }), false]
  ];
  for (const [f, want] of cases) {
    const e = make({ findings: [f] });
    await e.desk.load();
    const v = e.view({ ...alert, since: f.since });
    assert.equal(v.again, want, JSON.stringify(f));
    assert.equal(v.again && v.offer, false);
    await e.desk.send(KEY, { kind: 'look' });
    assert.equal(e.server.sent.length, want ? 1 : 0);
  }
  const e = make({ findings: [early({ look: undefined, reply: null })] });
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: NOW - 2 * MIN }).earlier, `He was told of an earlier run, from ${at(10 * MIN)}. He is told again only after it recovers and fails again.`, 'a server from before it: as it was');
  e.server.findings = [early({ reply: null })];
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: NOW - 2 * MIN }).earlier, `He was told of an earlier run, from ${at(10 * MIN)}. He is told again only after it recovers and fails again, or when you ask him to look again.`);
});

test('a tap on Look again: no words go with it, what was typed stays, and the card says where it stands', async () => {
  const e = make({ findings: [early()] });
  await e.desk.load();
  const newer = { ...alert, since: NOW - 2 * MIN };
  e.desk.setDraft(KEY, 'Half a thought');
  const two = [e.desk.send(KEY, { kind: 'look' }), e.desk.send(KEY, { kind: 'look' })];
  // The read after the send still has none: it began before the server had it.
  e.server.findings = [early({ look: { at: NOW, queued: true, answered: false, next: null } })];
  await Promise.all(two);
  await settle();
  assert.equal(e.server.sent.length, 1);
  const body = e.server.sent[0];
  assert.deepEqual([body.text, body.finding], ['', { key: KEY, shown: await sha256Hex(findingText(early())), again: true }]);
  let v = e.view(newer);
  assert.deepEqual([v.draft, v.again, v.asking, v.line, v.note], ['Half a thought', false, `Asked Jarvis to look again ${at(0)}, waiting for Jarvis`, `Asked Jarvis to look again ${at(0)}, waiting for Jarvis`, null]);
  assert.equal(v.answered, `Jarvis answered ${at(3 * MIN)}`, 'the old reply stays below it');
  e.server.online = false;
  await e.desk.load();
  assert.equal(e.view(newer).asking, `Asked Jarvis to look again ${at(0)}, queued until Jarvis is back`);
  e.server.online = true;
  e.server.findings = [early({ look: { at: NOW, queued: false, answered: false, next: NOW + 5 * MIN } })];
  await e.desk.load();
  v = e.view(newer);
  assert.deepEqual([v.asking, v.nextLook], [`Asked Jarvis to look again ${at(0)}, no reply yet`, null]);
  // His new reply, on the failure he looked at: an ordinary Go ahead.
  const r = reply({ id: 'm_reply0002', at: NOW, text: 'It is full again.\nI read it.\nWould do: move them.' });
  const now = told({ since: NOW - 2 * MIN, failedAt: NOW - 2 * MIN, at: NOW, reply: r, asked: LOOK, look: again({ at: NOW }) });
  e.server.findings = [now];
  await e.desk.load();
  v = e.view(newer);
  assert.deepEqual([v.offer, v.again, v.check, v.toldLine, v.earlier, v.hold], [true, false, false, `Asked Jarvis to look again ${at(0)}`, null, true]);
});

test('his new reply overtaken as well: Go ahead if it still fits, once, with what is typed; Look again when it may', async () => {
  const over = early({ asked: LOOK, check: 'ok', at: NOW - 9 * MIN, failedAt: SINCE, reply: reply({ at: NOW - 8 * MIN }), look: again({ at: NOW - 9 * MIN, next: NOW + MIN }) });
  const e = make({ findings: [over] });
  const newer = { ...alert, since: NOW - 2 * MIN };
  await e.desk.load();
  let v = e.view(newer);
  assert.deepEqual([v.check, v.offer, v.again, v.nextLook], [true, false, false, `You can ask him to look again after ${clock(NOW + MIN)}.`]);
  assert.equal(v.toldLine, `Asked Jarvis to look again ${at(9 * MIN)}`);
  assert.equal(v.earlier, `This is about an earlier run, from ${at(10 * MIN)}. Jarvis was not asked about the latest one, so there is no plain Go ahead.`);
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0, 'a plain one is not to be had');
  e.t.now += MIN;
  assert.deepEqual([e.view(newer).again, e.view(newer).check], [true, true]);
  e.t.now -= MIN;
  e.desk.setDraft(KEY, 'Do it.');
  e.server.findings = [{ ...over, go: { at: NOW, text: 'Do it.', state: 'queued' } }];
  await e.desk.send(KEY, { kind: 'check' });
  await settle();
  assert.deepEqual([e.server.sent[0].text, e.server.sent[0].finding.go, e.server.sent[0].finding.check], ['Do it.', true, true]);
  v = e.view(newer);
  assert.deepEqual([v.check, v.draft], [false, '']);
  assert.match(v.went, /^You said go ahead .*, on this earlier finding$/);
  await e.desk.send(KEY, { kind: 'check' });
  assert.equal(e.server.sent.length, 1);
  // Never on a finding that no Look again asked for, or in another shape.
  for (const f of [{ ...over, asked: undefined }, { ...over, asked: 'x' }, { ...over, reply: reply({ text: 'No idea.' }) }]) {
    const x = make({ findings: [f] });
    await x.desk.load();
    assert.equal(x.view(newer).check, false);
    assert.match(x.view(newer).earlier, / so there is no Go ahead\.$/);
    await x.desk.send(KEY, { kind: 'check' });
    assert.equal(x.server.sent.length, 0);
  }
});

test('a Look again that did not go: too soon, changed, no answer and over are said, and Try again sends the same one', async () => {
  const newer = { ...alert, since: NOW - 2 * MIN };
  const open = async () => { const e = make({ findings: [early()] }); await e.desk.load(); return e; };
  let e = await open();
  e.server.next = refusal(409, { asked: true, error: 'x' });
  await e.desk.send(KEY, { kind: 'look' });
  assert.deepEqual(e.view(newer).note, { text: 'Jarvis was asked to look again a moment ago, so nothing was sent.' });
  e = await open();
  e.server.next = refusal(409, { changed: true, error: 'x' });
  await e.desk.send(KEY, { kind: 'look' });
  assert.equal(e.view(newer).note.text, `${FINDING_CHANGED} Your Look again was not sent.`);
  e = await open();
  e.desk.setDraft(KEY, 'Mine');
  e.server.next = refusal(502);
  await e.desk.send(KEY, { kind: 'look' });
  assert.equal(e.view(newer).note.action, 'Try again');
  e.desk.setDraft(KEY, 'Mine, longer');
  await e.desk.send(KEY, { confirmed: true });
  assert.deepEqual([e.server.sent.length, e.server.sent[0].clientId === e.server.sent[1].clientId, e.server.sent[1].finding.again, e.server.sent[1].text], [2, true, true, '']);
  await settle();
  assert.equal(e.view(newer).draft, 'Mine, longer');
  // Another button after it is another message, never a retry of this one.
  e = make({ findings: [early({ asked: LOOK, check: 'ok', look: again({ next: NOW - 1 }) })] });
  await e.desk.load();
  e.server.next = refusal(502);
  await e.desk.send(KEY, { kind: 'look' });
  await e.desk.send(KEY, { kind: 'check' });
  assert.deepEqual([e.server.sent[1].finding.check, e.server.sent[0].clientId === e.server.sent[1].clientId], [true, false]);
  // Sent, and the read after it fails: the card has it all the same.
  e = await open();
  e.server.listFail = new Error('offline');
  await e.desk.send(KEY, { kind: 'look' });
  await settle();
  assert.deepEqual([e.view(newer).asking, e.view(newer).again], [`Asked Jarvis to look again ${at(0)}, waiting for Jarvis`, false]);
  // It had landed: the card has it, and Try again sends nothing.
  e = await open();
  e.server.next = refusal(502);
  await e.desk.send(KEY, { kind: 'look' });
  e.server.findings = [early({ look: { at: NOW, queued: true, answered: false, next: null } })];
  await e.desk.load();
  await e.desk.send(KEY, { confirmed: true });
  assert.deepEqual([e.server.sent.length, e.view(newer).note], [1, null]);
});

test('maybe an earlier run with the log as it was: the card says the job was loaded or unloaded', async () => {
  const e = make({ findings: [early({ maybe: true, since: SINCE })] });
  await e.desk.load();
  assert.equal(e.view().earlier, `Jarvis was told of a failure from ${at(10 * MIN)}. The job was loaded or unloaded since, so this may be about an earlier run, and there is no Go ahead.`);
  e.server.findings = [early({ maybe: true, asked: LOOK, check: 'ok', look: again() })];
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: NOW - 2 * MIN }).earlier, `Jarvis was asked about a failure from ${at(10 * MIN)}. The job's log has changed since, so this may be about an earlier run, and there is no plain Go ahead.`);
});

test('no Go ahead if it still fits past 24 hours or on another exit code: the card says why, and Look again stays', async () => {
  const newer = { ...alert, since: NOW - 2 * MIN };
  const why = { old: 'He was asked to look over 24 hours ago, so his answer is too old to go ahead on.', code: 'The newest failure has another exit code, or none, so there is no Go ahead on this finding.' };
  for (const [check, says] of [['ok', null], ['old', why.old], ['code', why.code], ['constructor', null], [undefined, null]]) {
    const e = make({ findings: [early({ asked: LOOK, check, look: again({ next: NOW }) })] });
    await e.desk.load();
    const v = e.view(newer);
    assert.deepEqual([v.check, v.noCheck, v.again], [check === 'ok', says, true], String(check));
    assert.match(v.earlier, check === 'ok' ? /no plain Go ahead\.$/ : /so there is no Go ahead\.$/);
    await e.desk.send(KEY, { kind: 'check' });
    assert.equal(e.server.sent.length, check === 'ok' ? 1 : 0, String(check));
  }
  const gone = make({ findings: [early({ asked: LOOK, check: 'old', look: again(), go: { at: NOW, text: null, state: 'queued' } })] });
  await gone.desk.load();
  assert.equal(gone.view(newer).noCheck, null, 'not once a Go ahead was given');
});

test('which run failed can\'t be read: no Go ahead whatever the log says, and no Look again, each said', async () => {
  const e = make({ findings: [told({ failedAt: SINCE, reply: reply(), look: null, unread: true })] });
  await e.desk.load();
  let v = e.view();
  assert.deepEqual([v.offer, v.again, v.check, v.box], [false, false, false, true]);
  assert.equal(v.undated, 'JarvisOS can\'t read which run failed right now, so this may be about an earlier run. There is no Go ahead until it can.');
  await e.desk.send(KEY, { kind: 'go' });
  assert.equal(e.server.sent.length, 0);
  e.server.findings = [told({ since: null, failedAt: SINCE, reply: reply(), look: null, unread: true })];
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: null }).undated, 'When this failed is not known, so this may be about an earlier run. There is no Go ahead until it is known.', 'its start gone too: as before');
  e.server.findings = [early({ noLook: true, look: again({ next: NOW + MIN }) })];
  await e.desk.load();
  v = e.view({ ...alert, since: NOW - 2 * MIN });
  assert.deepEqual([v.again, v.nextLook, v.noLook], [false, null, 'JarvisOS can\'t read which run failed right now, so he can\'t be asked to look again yet.']);
  // No run number at all: it can't be asked later either, so the card doesn't say "yet".
  for (const [over, no, end] of [
    [{}, 'JarvisOS can\'t read which run failed right now, so he can\'t be asked to look again yet.', /fails again, or when you ask him to look again\.$/],
    [{ noNumber: true }, 'JarvisOS has no run number for this job. Type to him instead.', /only after it recovers and fails again\.$/]
  ]) {
    e.server.findings = [early({ noLook: true, reply: null, ...over })];
    await e.desk.load();
    v = e.view({ ...alert, since: NOW - 2 * MIN });
    assert.deepEqual([v.again, v.noLook], [false, no]);
    assert.match(v.earlier, end);
  }
  e.server.findings = [early({ noLook: true })];
  await e.desk.load();
  assert.equal(e.view({ ...alert, since: NOW - 2 * MIN }).again, false, 'nor a first one');
  e.pass(FINDING_HOLD_MS);
  await e.desk.send(KEY, { kind: 'look' });
  assert.equal(e.server.sent.length, 0);
});

test('the buttons on the card: what each sends, and that Look again approves nothing', () => {
  const jsx = readFileSync(new URL('../src/orbit/Finding.jsx', import.meta.url), 'utf8');
  for (const [flag, kind, label] of [['offer', 'go', 'Go ahead'], ['again', 'look', '{LOOK_AGAIN}'], ['check', 'check', '{GO_IF_FITS}']]) {
    assert.match(jsx, new RegExp(`\\{view\\.${flag} && <button type="button" className="o-btn o-(btn-accent|answer-plain)" disabled=\\{off\\} onClick=\\{\\(\\) => findings\\.send\\(alertKey, \\{ kind: '${kind}', title \\}\\)\\}>${label.replace(/[{}]/g, '\\$&')}</button>\\}`));
  }
  assert.deepEqual([LOOK_AGAIN, GO_IF_FITS], ['Look again', 'Go ahead if it still fits']);
  // What changed is said after his box and before every button that sends.
  assert.equal(SHOW_CHANGE, 'Show what changed');
  assert.match(jsx, /onChange=\{e => findings\.setDraft\([^\n]*\n\s*\{view\.reworded && \(\s*<div className="o-answer-kept o-answer-new" role="alert">\s*<span [^>]*>\{view\.reworded\}<\/span>\s*<button type="button" className="o-btn o-answer-plain" onClick=\{\(\) => \{ findings\.hold\(alertKey\); onShowWords\(\); \}\}>\{SHOW_CHANGE\}<\/button>\s*<\/div>\s*\)\}\s*<div className="o-answer-buttons" role="group" aria-label="Answer Jarvis">/);
  assert.match(jsx, /const off = view\.busy \|\| view\.hold;/);
  const panel = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.match(panel, /<Finding view=\{found\} [^\n]*top=\{finding\} onShowWords=\{\(\) => showWords\(finding\)\} \/>/);
  assert.match(panel, /const rewordedKey = found\?\.reworded \? card\.alert\.key : null;/);
  for (const k of ['noCheck', 'noLook']) assert.ok(jsx.includes(`{view.${k} && <p className="o-answer-note">{view.${k}}</p>}`), k);
  assert.match(jsx, /\{view\.again && !view\.note && <p className="o-answer-note">Look again asks Jarvis to look at the newest failure and reply here\. It approves nothing, and what you typed stays in the box\.<\/p>\}/);
  const mark = finding => findingMark({ from: 'jeff', kind: 'chat', text: '', meta: { finding } });
  assert.deepEqual([mark({ go: false, again: true }).tap, mark({ go: true, check: true }).tap, mark({ go: true }).tap, mark({ go: false }).tap], ['Look again', 'Go ahead if it still fits', 'Go ahead', null]);
});

test('what the server says is checked field by field', () => {
  assert.ok(cleanFinding(told({ reply: reply() })));
  for (const bad of [null, 7, {}, { ...told(), key: '' }, { ...told(), state: 'fine' }, told({ event: 'x' }), told({ at: null }), told({ reply: 'x' }), told({ reply: reply({ id: '<b>' }) }), told({ reply: reply({ text: 7 }) }), { ...told(), state: 'earlier', at: 'x' }]) assert.equal(cleanFinding(bad), null, JSON.stringify(bad));
  const f = cleanFinding({ ...told({ reply: reply({ files: -1 }), others: -2, go: { at: 'x' }, said: { at: NOW, text: '  ' } }), extra: 1 });
  assert.deepEqual([f.others, f.reply.files, f.go, f.said, 'extra' in f], [0, 0, null, { at: NOW, text: null, queued: false }, false]);
  const off = cleanFinding({ ...told({ reply: reply() }), state: 'off' });
  assert.deepEqual([off.reply, off.event], [null, null], 'no finding rides on a state that has none');
});

test('hidden characters are drawn as their markers, line ends and emoji are not', () => {
  const cp = (...c) => String.fromCodePoint(...c);
  assert.deepEqual(shownPieces(`rm${cp(0x202e)}x${cp(0x200b)}`), [{ text: 'rm', hidden: false }, { text: '⟦U+202E⟧', hidden: true }, { text: 'x', hidden: false }, { text: '⟦U+200B⟧', hidden: true }]);
  assert.deepEqual(shownPieces('a\n\tb\r\n'), [{ text: 'a\n\tb\r\n', hidden: false }]);
  const family = cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467);
  assert.deepEqual(shownPieces(`ok ${family}${cp(0x26a0, 0xfe0f)}`), [{ text: `ok ${family}${cp(0x26a0, 0xfe0f)}`, hidden: false }]);
  assert.deepEqual(shownPieces(cp(0x1b) + '[31mred'), [{ text: '⟦U+001B⟧', hidden: true }, { text: '[31mred', hidden: false }]);
  assert.deepEqual(shownPieces('<b>x</b>'), [{ text: '<b>x</b>', hidden: false }]);
  assert.deepEqual([shownPieces(''), shownPieces(null)], [[], []]);
  const v = proposalLines(`a\n${cp(0xfeff)}\nWould do: c`);
  assert.deepEqual(shownPieces(v.checked), [{ text: '⟦U+FEFF⟧', hidden: true }]);
});

test('a send that did not go was for its own failure: another one on the card drops the "Not sent" and keeps the words', async () => {
  const over = { error: FINDING_OVER, over: true };
  const next = { key: KEY, since: SINCE + 30 * MIN, state: 'soon' };
  const now2 = { ...alert, since: SINCE + 30 * MIN };
  for (const [name, err, retry] of [['the failure was over', refusal(409, over), false], ['refused for good', refusal(400, { error: 'no' }), false], ['no answer', new Error('offline'), true]]) {
    const e = make();
    await e.desk.load();
    e.desk.setDraft(KEY, 'Do it.', 'Nightly backup failed');
    e.server.next = err;
    await e.desk.send(KEY, { kind: 'go' });
    await e.desk.load();
    assert.deepEqual([e.view().unsent, e.view().draft], [true, 'Do it.'], `${name}: still said on its own failure`);
    // Failed again with no recovery seen: Jarvis was told of both as one, and it is still about that.
    e.server.findings = [told({ state: 'earlier', since: SINCE + 20 * MIN, failedAt: SINCE, reply: reply() })];
    await e.desk.load();
    assert.equal(e.desk.state.notes[KEY].unsent, true, name);
    e.server.findings = [next];
    await e.desk.load();
    assert.deepEqual([e.view(now2).unsent, e.view(now2).note, e.view(now2).draft, e.desk.state.notes], [false, null, 'Do it.', {}], name);
    // He is told of the new one: nothing of the old send is left to go.
    e.server.findings = [told({ since: SINCE + 30 * MIN, event: 'm_event0002', reply: reply({ id: 'm_reply0002', at: NOW + 40 * MIN }) })];
    await e.desk.load();
    e.reread();
    const sent = e.server.sent.length;
    if (retry) await e.desk.send(KEY, { confirmed: true });
    assert.equal(e.server.sent.length, sent, name);
    assert.deepEqual([e.view(now2).unsent, e.view(now2).draft], [false, 'Do it.']);
  }
});

test('the bubble in the chat: a Go ahead with no words shows as its button', () => {
  const m = (go, over = {}) => ({ from: 'jeff', kind: 'chat', text: '', meta: { finding: { go } }, ...over });
  assert.deepEqual(findingMark(m(true)), { tap: 'Go ahead', again: false });
  assert.deepEqual(findingMark(m(false)), { tap: null, again: false });
  for (const bad of [m(true, { from: 'jarvis' }), m(true, { kind: 'verdict' }), m('yes'), { from: 'jeff', kind: 'chat', meta: null }, null]) assert.equal(findingMark(bad), null);
});

test('the wiring: read while the Overview shows, drawn as text, beside the answers, never from the dashboard payload', () => {
  const read = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
  assert.equal(FINDINGS_POLL_MS, 30_000);
  const card = read('Finding.jsx');
  assert.ok(!/dangerouslySetInnerHTML|Markdown|parseInline/.test(card));
  for (const part of ['view.lines[k]', 'view.text']) assert.ok(card.includes(`<Shown text={${part}} />`));
  assert.match(card, /\{view\.offer && <button[^\n]*>Go ahead<\/button>\}/);
  assert.match(read('OrbitApp.jsx'), /const findings = useFindings\(\{ active: isOverview, onChanged: refresh \}\);/);
  assert.match(read('OrbitApp.jsx'), /<Overview (?:(?!\/>)[\s\S])* findings=\{findings\} answers=\{answers\} home=\{home\} posts=\{posts\} \/>/);
  assert.match(read('Overview.jsx'), /findings=\{findings\} answers=\{answers\} home=\{home\} \/>/);
  assert.match(read('Waiting.jsx'), /const found = card\.alert \? findingView\(findings\?\.state, card\.alert, now\) : null;/);
  assert.match(read('findingsApi.js'), /fetch\('\/api\/findings', \{ cache: 'no-store'/);
  assert.ok(!/EventSource|api\/chat\/stream/.test(read('useFindings.js')));
  for (const f of ['../hooks/useDashboard.js', 'Waiting.jsx', 'useFindings.js']) assert.ok(!/payload\??\.findings/.test(read(f)), f);
});
