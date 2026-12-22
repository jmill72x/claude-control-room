// What Jarvis found, on a failure's card (src/lib/orbit/findings.js; board 72f95f18): every
// state the card shows, what goes out, and what becomes of a send that does not go. The clock
// and the requests are fakes; every key, name and word is invented. The server's side of the
// same rules is server/test/findings.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  FINDING_CHANGED, FINDING_OVER, FINDING_HOLD_MS, FINDINGS_POLL_MS, SAME_RUN_MS, UNDATED_GO_MS, WORDS_MAX, NO_FINDINGS,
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
  return { desk, server, t, pass, changedCount: () => changed, view: (a = alert) => findingView(desk.state, a, t.now) };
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
    await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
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
    e.pass(FINDING_HOLD_MS);
    await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
  assert.equal(e.server.sent.length, 1);
  const body = e.server.sent[0];
  assert.deepEqual(body.finding, { key: KEY, shown: await sha256Hex(findingText({ event: 'm_event0001', reply: reply() })), go: true });
  assert.deepEqual([body.text, body.clientId, body.composedAt, body.confirmed], ['', 'c_1', NOW, false]);
  assert.ok(!('about' in body));
  await settle();
  const v = e.view();
  assert.deepEqual([v.offer, v.line, v.went, v.box], [false, `You said go ahead ${at(0)}, waiting for Jarvis`, `You said go ahead ${at(0)}, waiting for Jarvis`, true]);
  await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
  assert.deepEqual([e.server.sent[1].text, e.server.sent[1].finding.go], ['Keep one.', true]);
  e.desk.setDraft(KEY, 'x'.repeat(WORDS_MAX + 5));
  assert.equal(e.view().draft.length, WORDS_MAX);
});

test('two taps send once; a finding that appears or changes holds the buttons for a second', async () => {
  const e = make({ findings: [told()] });
  await e.desk.load();
  assert.equal(e.view().hold, false, 'the first read holds nothing');
  e.server.findings = [told({ reply: reply() })];
  await e.desk.load();
  assert.equal(e.view().hold, true);
  await e.desk.send(KEY, { go: true });
  assert.equal(e.server.sent.length, 0);
  e.pass(FINDING_HOLD_MS - 1);
  await e.desk.send(KEY, { go: true });
  assert.equal(e.server.sent.length, 0);
  e.pass(1);
  assert.equal(e.view().hold, false);
  await Promise.all([e.desk.send(KEY, { go: true }), e.desk.send(KEY, { go: true })]);
  assert.equal(e.server.sent.length, 1);
  await settle();
  e.server.findings = [told({ reply: reply({ text: TEXT.replace('clear', 'delete') }) })];
  await e.desk.load();
  assert.equal(e.view().hold, true, 'an edit is a new finding');
  e.pass(FINDING_HOLD_MS);
  await e.desk.load();
  assert.equal(e.view().hold, false, 'the same one read again is not');
});

test('refused because it changed, or is over, or was given already: said, words kept, and nothing sent again', async () => {
  const e = make();
  await e.desk.load();
  e.desk.setDraft(KEY, 'Do it.');
  e.server.next = refusal(409, { error: FINDING_CHANGED, changed: true });
  const lists = e.server.lists;
  await e.desk.send(KEY, { go: true, title: 'Nightly backup failed' });
  await settle();
  assert.equal(e.view().note.text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  assert.equal(e.view().draft, 'Do it.');
  assert.ok(e.server.lists > lists, 'read again at once');
  assert.equal(e.view().note.action, undefined);
  e.server.next = refusal(409, { error: FINDING_OVER, over: true });
  await e.desk.send(KEY, { go: true });
  assert.equal(e.view().note.text, FINDING_OVER);
  assert.equal(e.changedCount(), 1, 'the page reads the dashboard again');
  assert.deepEqual(lostFindings(e.desk.state, [KEY]), []);
  assert.deepEqual(lostFindings(e.desk.state, []), [{ key: KEY, title: 'Nightly backup failed', text: 'Do it.', note: FINDING_OVER }]);
  e.desk.discard(KEY);
  assert.deepEqual(lostFindings(e.desk.state, []), []);
  // A tap with no words on a failure that is over is named too, once its card is gone.
  e.server.next = refusal(409, { error: FINDING_OVER, over: true });
  await e.desk.send(KEY, { go: true, title: 'Nightly backup failed' });
  assert.deepEqual(lostFindings(e.desk.state, []), [{ key: KEY, title: 'Nightly backup failed', text: null, note: FINDING_OVER }]);
  e.server.next = refusal(409, { error: 'x', answered: true });
  await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
  assert.deepEqual(e.view().note, { text: 'Not sent: the server did not answer.', action: 'Try again' });
  e.t.now += MIN;
  await e.desk.send(KEY, { confirmed: true });
  assert.deepEqual([e.server.sent[1].clientId, e.server.sent[1].composedAt, e.server.sent[1].confirmed, e.server.sent[1].finding.go], ['c_1', NOW, true, true]);
  // Held for a retry, and the next read brings another reply.
  const f = make();
  await f.desk.load();
  f.server.next = refusal(409, { error: 'late', stale: true, composedAt: NOW });
  await f.desk.send(KEY, { go: true });
  assert.equal(f.view().note.action, 'Send now');
  f.server.findings = [told({ reply: reply({ id: 'm_reply0002' }) })];
  await f.desk.load();
  assert.deepEqual(f.view().note, { text: `${FINDING_CHANGED} Your Go ahead was not sent.` });
  f.pass(FINDING_HOLD_MS);
  await f.desk.send(KEY, { confirmed: true });
  assert.equal(f.server.sent.length, 1);
  // Or it changed while the send was still on its way.
  const g = make();
  await g.desk.load();
  let go;
  g.server.hold = new Promise(ok => { go = ok; });
  g.server.next = new Error('offline');
  const flying = g.desk.send(KEY, { go: true });
  await settle();
  g.server.findings = [told({ reply: reply({ text: 'x\ny\nWould do: z' }) })];
  await g.desk.load();
  g.server.hold = null; go();
  await flying;
  g.pass(FINDING_HOLD_MS);
  await g.desk.send(KEY, { confirmed: true });
  assert.equal(g.server.sent.length, 1, 'a Go ahead for the words he read is never one for others');
  assert.equal(g.view().note.text, `${FINDING_CHANGED} Your Go ahead was not sent.`);
  // One that did land: the card shows it, and Try again has nothing to do.
  const h = make();
  await h.desk.load();
  h.server.next = new Error('offline');
  await h.desk.send(KEY, { go: true });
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
    await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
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
  await e.desk.send(KEY, { go: true });
  assert.equal(e.view().note.action, 'Try again');
  e.server.findings = [earlier({ reply: reply() })];
  await e.desk.load();
  const v = e.view();
  assert.deepEqual([v.hold, v.offer, v.draft, v.note], [true, false, 'Keep one.', { text: `${FINDING_CHANGED} Your Go ahead was not sent.` }]);
  e.pass(FINDING_HOLD_MS);
  await e.desk.send(KEY, { confirmed: true });
  assert.equal(e.server.sent.length, 1);
});

test('its start was known when he was told and is not now: no Go ahead until it is', async () => {
  const e = make({ findings: [told({ since: null, failedAt: WAS, reply: reply() })] });
  await e.desk.load();
  const v = e.view({ ...alert, since: null });
  assert.deepEqual([v.undated, v.offer, v.box], ['When this failed is not known, so this may be about an earlier run. There is no Go ahead until it is known.', false, true]);
  await e.desk.send(KEY, { go: true });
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
  assert.match(read('OrbitApp.jsx'), /findings=\{findings\} answers=\{answers\} home=\{home\} posts=\{posts\} \/>/);
  assert.match(read('Overview.jsx'), /findings=\{findings\} answers=\{answers\} home=\{home\} posts=\{posts\} \/>/);
  assert.match(read('Waiting.jsx'), /const found = card\.alert \? findingView\(findings\?\.state, card\.alert, now\) : null;/);
  assert.match(read('findingsApi.js'), /fetch\('\/api\/findings', \{ cache: 'no-store'/);
  assert.ok(!/EventSource|api\/chat\/stream/.test(read('useFindings.js')));
  for (const f of ['../hooks/useDashboard.js', 'Waiting.jsx', 'useFindings.js']) assert.ok(!/payload\??\.findings/.test(read(f)), f);
});
