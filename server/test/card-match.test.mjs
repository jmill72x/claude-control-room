// A card is closed by its own call's answer, never another thread's (board 71bdc8ad, after
// card uhwpj on 2026-12-17, board e7427be1). Real files in a temp folder, the real sessions
// collector, chat store and answered-elsewhere, as test/card-watch.test.mjs uses them.
// Every id, session, command and time here is invented; no line is a copy of a transcript.
//
// The 12-17 order, which fixtures/card-match-1217.mjs keeps as offsets from the relay: the
// lead's call line (timestamped 176 ms before the relay) reached his transcript some 25 s
// after it, and in between a subagent's Bash call of another command was written and
// answered inside the card's window. The watch read that as the card's call answered.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCardWatch, seedOf, leadFiles, askWindow, ASK_BEFORE_MS, ASK_AFTER_MS, WATCH_EVERY_MS, SETTLE_MS } from '../lib/card-watch.mjs';
import { CARD_SKEW_MS, threadTimes, cardThreads, cardWaits, threadPast } from '../lib/approval-wait.mjs';
import { createAnsweredElsewhere, LATE_WRITE_GRACE_MS } from '../lib/answered-elsewhere.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { collectSessions } from '../collectors/sessions.mjs';
import { parseTranscript } from '../lib/parse-transcript.mjs';
import { commandKey, callKey, callIsCards, MATCH_TOOL } from '../lib/call-match.mjs';
import { createNeedsYouStore, agentKey } from '../lib/needs-you.mjs';
import { ORDER_1217 } from './fixtures/card-match-1217.mjs';

const MIN = 60e3;
const LEAD = 'c0ffee00-0000-4000-8000-00000000001a';
const OTHER = 'c0ffee00-0000-4000-8000-00000000001c';
const AG1 = 'a1000000000000011';
const AG2 = 'a1000000000000012';
const USAGE = { input_tokens: 1, output_tokens: 1 };
const iso = t => new Date(t).toISOString();
const BASE = Math.floor(Date.now() / 1000) * 1000 - 10 * MIN;
const ELIDED = `${String.fromCharCode(0x22ef)} 12 code points elided ${String.fromCharCode(0x22ef)}`;

// One response, its calls each [id, name, input].
const asst = (sid, ts, msg, uses) => JSON.stringify({ type: 'assistant', timestamp: iso(ts), sessionId: sid, requestId: `req-${msg}`, message: { id: msg, role: 'assistant', stop_reason: uses.length ? 'tool_use' : 'end_turn', content: uses.length ? uses.map(([id, name, input]) => ({ type: 'tool_use', id, name, input })) : [{ type: 'text', text: 'ok' }], usage: USAGE } });
const bash = command => ({ command, description: 'd' });
const result = (sid, ts, id) => JSON.stringify({ type: 'user', timestamp: iso(ts), sessionId: sid, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } });
const prompt = (sid, ts) => JSON.stringify({ type: 'user', timestamp: iso(ts), sessionId: sid, message: { role: 'user', content: 'go on' } });
// A line Claude Code writes with no time (as its data-flow records are), between calls.
const record = sid => JSON.stringify({ type: 'data-flow-records', v: 1, sessionId: sid, records: [{ response_id: 'msg_x', listed: ['msg_y'] }] });

async function setup({ asking = () => null } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'card-match-'));
  const proj = join(dir, 'p');
  await mkdir(join(proj, LEAD, 'subagents'), { recursive: true });
  const clock = { t: BASE };
  const store = createChatStore({ dir: join(dir, 'chat'), now: () => clock.t });
  await store.load();
  store.setPermissionHold(12 * 3600e3 + 3 * MIN);
  store.newPermissionSession();
  const cache = new Map();
  const s = { dir, proj, clock, store, cache, logs: [], leadIds: [LEAD], leads: [], asking };
  s.ae = createAnsweredElsewhere({ store, isLeadSession: id => s.leadIds.includes(id), now: () => clock.t, log: l => s.logs.push(l) });
  s.watch = createCardWatch({ store, leads: () => s.leads, seedFor: p => seedOf(cache.get(p)), known: p => cache.has(p), closeAnswered: ids => s.ae.closeAnswered(ids), asking: c => s.asking(c), now: () => clock.t, log: l => s.logs.push(l) });
  s.main = (sid = LEAD) => join(proj, `${sid}.jsonl`);
  s.sub = (id, sid = LEAD) => join(proj, sid, 'subagents', `agent-${id}.jsonl`);
  s.write = (path, ...lines) => appendFile(path, lines.map(l => `${l}\n`).join(''));
  s.pass = async () => { await collectSessions({ roots: [{ root: proj, surface: 'Code' }], cache }); s.leads = leadFiles(cache, s.leadIds); };
  s.fullPass = async () => {
    const r = await collectSessions({ roots: [{ root: proj, surface: 'Code' }], cache });
    s.leads = leadFiles(cache, s.leadIds);
    return s.ae.pass({ threads: threadTimes(r.transcripts, clock.t), sessions: s.leadIds, readAt: clock.t, written: new Map(s.leads.map(l => [l.sessionId, l.writtenAt])) });
  };
  s.card = (requestId, tool, input) => store.openPermission({ requestId, tool, description: 'd', inputPreview: JSON.stringify(input), relayedAt: clock.t });
  s.state = id => store.permission(id).state;
  s.tick = () => s.watch.tick();
  s.clean = () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  s.begin = async () => {
    await s.write(s.main(), prompt(LEAD, BASE + 1e3), asst(LEAD, BASE + 2e3, 'm0', []));
    await s.write(s.sub(AG1), prompt(LEAD, BASE + 3e3), asst(LEAD, BASE + 4e3, 'a0', []));
    await s.pass();
    clock.t = BASE + MIN;
  };
  return s;
}

test('the keys: a command\'s fold, Bash calls only, and which calls can be a card\'s', () => {
  assert.equal(MATCH_TOOL, 'Bash');
  assert.equal(commandKey('git  status'), commandKey('git status'), 'the relay\'s fold: runs of spaces');
  assert.notEqual(commandKey('git status'), commandKey('git\tstatus'), 'tabs stay');
  assert.notEqual(commandKey('git status'), commandKey('git status '), 'nothing trimmed');
  assert.match(commandKey('x'), /^[0-9a-f]{32}$/);
  assert.equal(callKey('Bash', { command: 'ls  -l' }), commandKey('ls -l'));
  assert.equal(callKey('Bash', {}), null);
  assert.equal(callKey('Bash', { command: 7 }), null);
  assert.equal(callKey('Bash', null), null);
  assert.equal(callKey('Bash', ['ls']), null);
  assert.equal(callKey('Write', { command: 'ls' }), null, 'another tool has no key');
  assert.equal(callIsCards(undefined, null), true, 'a tool not matched by input: any call');
  assert.equal(callIsCards(undefined, undefined), true);
  assert.equal(callIsCards(commandKey('a'), commandKey('a')), true);
  assert.equal(callIsCards(commandKey('a'), commandKey('b')), false);
  assert.equal(callIsCards(commandKey('a'), undefined), false, 'a call with no key is never a Bash card\'s');
  assert.equal(callIsCards(null, commandKey('a')), false, 'a card whose command is not known takes no call');
  assert.equal(callIsCards(null, undefined), false);
});

test('the parser keeps a Bash call\'s key on its open calls, and none for other tools', () => {
  const r = parseTranscript([asst(LEAD, BASE, 'm1', [['u1', 'Bash', bash('make  all')], ['u2', 'Read', { file_path: '/x' }], ['u3', 'Bash', {}]])].join('\n'), 'Code');
  assert.deepEqual(r.openTools, [{ id: 'u1', name: 'Bash', at: BASE, key: commandKey('make all') }, { id: 'u2', name: 'Read', at: BASE }, { id: 'u3', name: 'Bash', at: BASE }]);
});

test('the store: a Bash card\'s match is the exact report\'s text, else its preview\'s command, else not known', async () => {
  const s = await setup();
  try {
    const open = (requestId, tool, inputPreview, extra = {}) => s.store.openPermission({ requestId, tool, description: 'd', inputPreview, relayedAt: s.clock.t, ...extra });
    await open('plain', 'Bash', JSON.stringify(bash('git  log')));
    await open('wrote', 'Write', JSON.stringify({ file_path: '/x', content: 'y' }));
    await open('nocmd', 'Bash', JSON.stringify({ description: 'd' }));
    await open('notjs', 'Bash', 'not json');
    await open('elide', 'Bash', JSON.stringify(bash(`git log ${ELIDED}`)));
    await open('maskd', 'Bash', JSON.stringify(bash('curl -H [REDACTED] x')));
    await open('cutit', 'Bash', JSON.stringify(bash('git log')), { cut: true });
    // (An exact text always folds to the preview's command; a different one here only shows which is read first.)
    await s.store.openPermission({ requestId: 'exact', tool: 'Bash', description: 'd', inputPreview: JSON.stringify(bash('a b')), relayedAt: s.clock.t }, { assess: () => ({ denyOnly: [], exact: 'a  c' }) });
    const by = new Map(s.store.closablePermissions().map(p => [p.requestId, p]));
    assert.equal(by.get('plain').match, commandKey('git log'));
    assert.equal(Object.hasOwn(by.get('wrote'), 'match'), false, 'no match for a tool not matched by input');
    for (const id of ['nocmd', 'notjs', 'elide', 'maskd', 'cutit']) assert.equal(by.get(id).match, null, id);
    assert.equal(by.get('exact').match, commandKey('a c'), 'the exact text\'s key');
  } finally { await s.clean(); }
});

test('board 71bdc8ad, the 12-17 order: the lead\'s call line lands 25 s late, a subagent\'s other Bash is answered in the window; the card stays open until its own call is answered', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    const at = k => R + ORDER_1217[k];
    // The subagent was at work before the card: a Bash answered before the relay.
    await s.write(s.sub(AG1), asst(LEAD, at('subEarlyCall'), 'a1', [['s1', 'Bash', bash('git diff --cached')]]), result(LEAD, at('subEarlyResult'), 's1'));
    await s.write(s.main(), asst(LEAD, at('leadPrevCall'), 'm1', [['l0', 'Bash', bash('git fsck')]]), result(LEAD, at('leadPrevResult'), 'l0'));
    // The prompt opens and the card is relayed; the lead's call line is not on disk.
    s.clock.t = R;
    await s.card('uhwpj', 'Bash', bash('bin/commit-check-card repo --commit "m"'));
    // The subagent's next Bash, another command, written and answered just after the relay.
    await s.write(s.sub(AG1), asst(LEAD, at('subCall'), 'a2', [['s2', 'Bash', bash('grep -n def x.py')]]), result(LEAD, at('subResult'), 's2'));
    // Its next, a Read, and the lines with no time the lead's file gets meanwhile.
    await s.write(s.sub(AG1), asst(LEAD, at('subRead'), 'a3', [['s3', 'Read', { file_path: '/x' }]]), result(LEAD, at('subRead') + 200, 's3'));
    await s.write(s.main(), record(LEAD), record(LEAD));
    // Judged from the relay + 7 s, at every watch until the call line lands.
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    while (s.clock.t < at('leadCallWritten')) {
      assert.equal(await s.tick(), 0, `still open at +${s.clock.t - R} ms`);
      s.clock.t += WATCH_EVERY_MS;
    }
    assert.equal(s.state('uhwpj'), 'open');
    assert.ok(s.logs.includes('card-watch: a Bash call answered near card uhwpj is not its own call (another command); it stays open for the sessions pass'), s.logs.join('\n'));
    assert.equal(s.logs.filter(l => l.includes('near card uhwpj')).length, 1, 'said once');
    assert.ok(!s.logs.some(l => l.includes('closed')), 'nothing closed');
    // A pass before the line lands takes no thread for it from the subagent: under the
    // late-write grace the card is not judged yet (Ultron's L1).
    await s.fullPass();
    assert.equal(s.ae.threadsOf('uhwpj'), null, 'not judged yet');
    // The line lands, with its own time; then more subagent work, all answered.
    await s.write(s.main(), asst(LEAD, at('leadCall'), 'm2', [['l1', 'Bash', bash('bin/commit-check-card  repo --commit "m"')]]));
    await s.write(s.sub(AG1), asst(LEAD, at('subLater'), 'a4', [['s4', 'Bash', bash('git log -1')]]), result(LEAD, at('subLater') + 700, 's4'));
    for (let i = 0; i < 10; i++) { assert.equal(await s.tick(), 0); s.clock.t += WATCH_EVERY_MS; }
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('uhwpj'), [{ sessionId: LEAD, agent: null }], 'now the pass finds the lead\'s own thread');
    assert.equal(s.state('uhwpj'), 'open');
    // Allowed in the app half an hour on: its result, and the card closes at the next watch.
    s.clock.t = at('leadResult');
    await s.write(s.main(), result(LEAD, at('leadResult'), 'l1'));
    assert.equal(await s.tick(), 1);
    assert.equal(s.state('uhwpj'), 'elsewhere');
  } finally { await s.clean(); }
});

test('board 71bdc8ad: the sessions pass never takes another command\'s open Bash for the card\'s, so its finishing closes nothing', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    s.clock.t = R;
    await s.card('passc', 'Bash', bash('deploy now'));
    // A subagent's long Bash of another command, written in the card's window, still open at the pass.
    await s.write(s.sub(AG1), asst(LEAD, R + 2e3, 'a1', [['s1', 'Bash', bash('sleep 30')]]));
    s.clock.t = R + 10e3;
    assert.equal(await s.fullPass(), 0);
    assert.equal(s.ae.threadsOf('passc'), null, 'no thread taken, and under the grace not judged yet');
    await s.write(s.sub(AG1), result(LEAD, R + 20e3, 's1'), asst(LEAD, R + 21e3, 'a2', []));
    s.clock.t = R + 22e3;
    assert.equal(await s.fullPass(), 0);
    assert.equal(s.state('passc'), 'open');
    // The same card shape, with the subagent's call being the card's own command: found, and closed once past.
    s.clock.t = R + 60e3;
    const R2 = s.clock.t;
    await s.card('passd', 'Bash', bash('sleep  30'));
    await s.write(s.sub(AG1), asst(LEAD, R2 - 100, 'a3', [['s2', 'Bash', bash('sleep 30')]]));
    s.clock.t = R2 + 10e3;
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('passd'), [{ sessionId: LEAD, agent: agentKey(AG1) }]);
    await s.write(s.sub(AG1), result(LEAD, R2 + 20e3, 's2'));
    s.clock.t = R2 + 21e3;
    assert.equal(await s.fullPass(), 1);
    assert.equal(s.state('passd'), 'elsewhere');
    assert.equal(s.state('passc'), 'open');
  } finally { await s.clean(); }
});

test('board 66075dc2: two runs ask for one command and the second\'s call line lands late: the first one\'s answer closes neither card; each closes once no run is left at it', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    const same = bash('git commit -m invented');
    await s.write(s.sub(AG2), prompt(LEAD, R - 9e3), asst(LEAD, R - 8e3, 'b0', []));
    await s.write(s.sub(AG1), asst(LEAD, R - 100, 'a1', [['s1', 'Bash', same]]));
    s.clock.t = R;
    await s.card('twoab', 'Bash', same);
    s.clock.t = R + 10e3;
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('twoab'), [{ sessionId: LEAD, agent: agentKey(AG1) }], 'the one call written so far');
    // The other run's line lands with its own time, inside the card's window; then the first ends.
    await s.write(s.sub(AG2), asst(LEAD, R + 1e3, 'b1', [['s2', 'Bash', same]]));
    s.clock.t = R + 40e3;
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('twoab'), [{ sessionId: LEAD, agent: agentKey(AG1) }], 'not searched again while the first is still at it');
    await s.write(s.sub(AG1), result(LEAD, R + 50e3, 's1'), asst(LEAD, R + 51e3, 'a2', []));
    s.clock.t = R + 60e3;
    assert.equal(await s.fullPass(), 0, 'the card may be the other run\'s');
    assert.equal(s.state('twoab'), 'open');
    assert.deepEqual(s.ae.threadsOf('twoab'), [{ sessionId: LEAD, agent: agentKey(AG2) }]);
    assert.equal(s.logs.filter(l => l === 'chat: card twoab stays open: the threads found for it are past it, and 1 more that may be its own is still at it').length, 1);
    // The lead's turn leaves it, as any subagent's.
    assert.equal(s.ae.note({ event: 'Stop', sessionId: LEAD, at: s.clock.t }), 0);
    await s.write(s.sub(AG2), result(LEAD, R + 80e3, 's2'));
    s.clock.t = R + 90e3;
    assert.equal(await s.fullPass(), 1);
    assert.equal(s.state('twoab'), 'elsewhere');
  } finally { await s.clean(); }
});

test('board 66075dc2: a run\'s next call of the tool, its line late, keeps its card though the call found first is over; a later call does not', async () => {
  for (const [what, after, stays] of [['written a second after the relay', 1e3, true], ['in the card\'s window to the millisecond', CARD_SKEW_MS, true], ['past it: another card\'s', CARD_SKEW_MS + 1, false]]) {
    const s = await setup();
    try {
      await s.begin();
      const R = s.clock.t + 10e3;
      await s.write(s.sub(AG1), asst(LEAD, R - 3e3, 'a1', [['s1', 'Edit', { file_path: '/x' }]]));
      s.clock.t = R;
      await s.card('nextc', 'Edit', { file_path: '/y' });
      s.clock.t = R + 6e3;
      await s.fullPass();
      assert.equal(s.ae.threadsOf('nextc').length, 1);
      await s.write(s.sub(AG1), result(LEAD, R - 1e3, 's1'), asst(LEAD, R + after, 'a2', [['s2', 'Edit', { file_path: '/y' }]]));
      s.clock.t = R + 66e3;
      assert.equal(await s.fullPass(), stays ? 0 : 1, what);
      assert.equal(s.state('nextc'), stays ? 'open' : 'elsewhere', what);
    } finally { await s.clean(); }
  }
});

test('board 66075dc2: a card found by its command is never kept open by another command\'s call, nor by a run that was stopped; one taken by tool and time is searched for the same way again', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    await s.write(s.sub(AG2), prompt(LEAD, R - 9e3), asst(LEAD, R - 8e3, 'b0', []));
    await s.write(s.sub(AG1), asst(LEAD, R - 100, 'a1', [['s1', 'Bash', bash('make one')]]));
    s.clock.t = R;
    await s.card('keyed', 'Bash', bash('make one'));
    await s.card('named', 'Bash', bash('make uno'));
    s.clock.t = R + LATE_WRITE_GRACE_MS;
    await s.fullPass();
    assert.deepEqual(['keyed', 'named'].map(id => s.ae.refsOf(id).map(r => [r.agent, r.key])), [[[agentKey(AG1), commandKey('make one')]], [[agentKey(AG1), undefined]]]);
    // Another run's other command, timed in both cards' window, on disk only now.
    await s.write(s.sub(AG2), asst(LEAD, R + 1e3, 'b1', [['s2', 'Bash', bash('make two')]]));
    await s.write(s.sub(AG1), result(LEAD, R + 95e3, 's1'), asst(LEAD, R + 96e3, 'a2', []));
    s.clock.t = R + 100e3;
    assert.equal(await s.fullPass(), 1);
    assert.deepEqual(['keyed', 'named'].map(s.state), ['elsewhere', 'open']);
    assert.equal(s.logs.filter(l => l.includes('card named: no call in the lead')).length, 1, 'said once');
    // The run left at it is stopped: nothing is, so the card closes.
    await s.write(s.sub(AG2), JSON.stringify({ type: 'user', timestamp: iso(R + 110e3), sessionId: LEAD, message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } }));
    s.clock.t = R + 120e3;
    assert.equal(await s.fullPass(), 1);
    assert.equal(s.state('named'), 'elsewhere');
  } finally { await s.clean(); }
});

test('Ultron\'s M1 and L1: a subagent\'s Bash card whose preview\'s command differs from the transcript\'s is not judged under the grace, then takes its thread by tool and time, says so once, and is kept at the lead\'s turn', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    // The subagent's call, open (waiting at its prompt); the card's preview says another command.
    await s.write(s.sub(AG1), asst(LEAD, R - 200, 'a1', [['s1', 'Bash', bash('npm test -- --grep x')]]));
    s.clock.t = R;
    await s.card('drift', 'Bash', bash('npm test -- --grep y'));
    s.clock.t = R + 30e3;
    assert.equal(await s.fullPass(), 0);
    assert.equal(s.ae.threadsOf('drift'), null, 'under the grace: not judged yet');
    // The lead's turn ends: deferred, not closed (the existing path for a card no pass judged).
    assert.equal(s.ae.note({ event: 'Stop', sessionId: LEAD, at: s.clock.t }), 0);
    assert.equal(s.state('drift'), 'open');
    s.clock.t = R + LATE_WRITE_GRACE_MS - 1;
    assert.equal(await s.fullPass(), 0);
    assert.equal(s.ae.threadsOf('drift'), null, 'one ms short');
    s.clock.t = R + LATE_WRITE_GRACE_MS;
    assert.equal(await s.fullPass(), 0);
    assert.deepEqual(s.ae.threadsOf('drift'), [{ sessionId: LEAD, agent: agentKey(AG1) }], 'by tool and time');
    assert.equal(s.state('drift'), 'open', 'a subagent\'s: kept at the lead\'s deferred turn');
    const said = 'chat: card drift: no call in the lead\'s threads has its command 90 s on, so its thread is taken by tool and time (the preview\'s command may differ from the transcript\'s)';
    assert.ok(s.logs.includes(said), s.logs.join('\n'));
    // Another turn of his keeps it; a later pass says nothing more.
    assert.equal(s.ae.note({ event: 'UserPromptSubmit', sessionId: LEAD, at: s.clock.t }), 0);
    s.clock.t += MIN;
    await s.fullPass();
    assert.equal(s.logs.filter(l => l === said).length, 1, 'said once');
    // Its waits keep it (a subagent's, by name).
    const waits = cardWaits(s.store.closablePermissions(), { threadsOf: id => s.ae.threadsOf(id), leadName: 'Jarvis' });
    assert.deepEqual(waits.map(w => [w.requestId, w.own]), [['drift', false]]);
    // The subagent's call answered: the next pass closes it.
    await s.write(s.sub(AG1), result(LEAD, s.clock.t, 's1'));
    s.clock.t += 1e3;
    assert.equal(await s.fullPass(), 1);
    assert.equal(s.state('drift'), 'elsewhere');
  } finally { await s.clean(); }
});

test('Ultron\'s M1: the lead\'s own Bash card with a drifted command stays in the waits past the grace', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t + 10e3;
    await s.write(s.main(), asst(LEAD, R - 200, 'm1', [['l1', 'Bash', bash('git push  origin main')]]));
    s.clock.t = R;
    await s.card('drown', 'Bash', bash('git push origin dev'));
    s.clock.t = R + LATE_WRITE_GRACE_MS + 5e3;
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('drown'), [{ sessionId: LEAD, agent: null }]);
    const waits = cardWaits(s.store.closablePermissions(), { threadsOf: id => s.ae.threadsOf(id), leadName: 'Jarvis' });
    assert.deepEqual(waits.map(w => [w.requestId, w.own]), [['drown', true]]);
    // And no call of the tool open at all past the grace: no thread, no drift line.
    await s.write(s.main(), result(LEAD, s.clock.t, 'l1'), asst(LEAD, s.clock.t + 1e3, 'm2', []));
    s.clock.t += MIN;
    await s.card('nocal', 'Bash', bash('ls'));
    s.clock.t += LATE_WRITE_GRACE_MS + 5e3;
    await s.fullPass();
    assert.deepEqual(s.ae.threadsOf('nocal'), [], 'judged: no thread');
    assert.ok(!s.logs.some(l => l.startsWith('chat: card nocal')), s.logs.join('\n'));
  } finally { await s.clean(); }
});

// Two Bash calls of one response, each at its prompt: the first answered and run (its
// result written) while the second still waits. By the tool's name alone the first card read
// as still waiting until the second was answered (board 0f77afb8, Ultron on 8057522c).
test('two parallel Bash calls in one run: the answered one\'s card closes at the pass, the other\'s stays', async () => {
  const s = await setup();
  try {
    await s.begin();
    await s.write(s.sub(AG1), asst(LEAD, s.clock.t - 200, 'a1', [['t1', 'Bash', bash('make one')], ['t2', 'Bash', bash('make two')]]));
    await s.card('firsq', 'Bash', bash('make one'));
    await s.card('secoq', 'Bash', bash('make two'));
    s.clock.t += 10e3;
    assert.equal(await s.fullPass(), 0, 'both wait');
    assert.deepEqual(s.ae.refsOf('firsq').map(r => r.key), [commandKey('make one')]);
    await s.write(s.sub(AG1), result(LEAD, s.clock.t, 't1'));
    s.clock.t += 10e3;
    assert.equal(await s.fullPass(), 1);
    assert.deepEqual([s.state('firsq'), s.state('secoq')], ['elsewhere', 'open']);
    await s.write(s.sub(AG1), result(LEAD, s.clock.t, 't2'));
    s.clock.t += 10e3;
    assert.equal(await s.fullPass(), 1);
    assert.equal(s.state('secoq'), 'elsewhere');
  } finally { await s.clean(); }
});

test('threadPast: a thread found by its command is past once that call is; one found by tool and time waits for every call of the tool', () => {
  const T = BASE, mine = commandKey('mine'), theirs = commandKey('theirs');
  const at = open => new Map([[LEAD, { main: T, agents: new Map([['k1', T - 4e3]]), types: new Map(), mainOpen: [], agentsOpen: new Map([['k1', open]]) }]]);
  const two = at([{ name: 'Bash', at: T - 100, key: mine }, { name: 'Bash', at: T - 90, key: theirs }]);
  const other = at([{ name: 'Bash', at: T - 90, key: theirs }]);
  const [ref] = cardThreads(two, [LEAD], 'Bash', T, null, mine);
  assert.equal(ref.key, mine);
  assert.deepEqual([threadPast(two, ref), threadPast(other, ref)], [false, true]);
  assert.equal(threadPast(at([{ name: 'Bash', at: T - 90 }]), ref), false, 'a call with no key may be it');
  assert.equal(threadPast(at([{ name: 'Read', at: T - 90, key: mine }]), ref), true, 'another tool\'s is not');
  // A command not known, or a card taken by tool and time: any call of the tool, as before.
  for (const match of [undefined, null]) {
    const [byName] = cardThreads(two, [LEAD], 'Bash', T, null, match);
    assert.ok(!('key' in byName));
    assert.equal(threadPast(other, byName), false);
  }
  // A call with no key found beside the card's command gives none either.
  assert.ok(!('key' in cardThreads(at([{ name: 'Bash', at: T - 90 }]), [LEAD], 'Bash', T, null, mine)[0]));
});

test('cardThreads: a Bash card\'s match passes over open calls of another command, and keeps those with no key', () => {
  const T = BASE;
  const threads = new Map([[LEAD, { main: T - 5e3, agents: new Map([['k1', T - 4e3]]), types: new Map(), mainOpen: [{ name: 'Bash', at: T - 100, key: commandKey('mine') }], agentsOpen: new Map([['k1', [{ name: 'Bash', at: T + 1e3, key: commandKey('theirs') }]]]) }]]);
  assert.deepEqual(cardThreads(threads, [LEAD], 'Bash', T, null, commandKey('mine')).map(r => r.agent), [null]);
  assert.deepEqual(cardThreads(threads, [LEAD], 'Bash', T, null, commandKey('theirs')).map(r => r.agent), ['k1']);
  assert.deepEqual(cardThreads(threads, [LEAD], 'Bash', T, null, null).map(r => r.agent), [null, 'k1'], 'a command not known: every call, as before');
  assert.deepEqual(cardThreads(threads, [LEAD], 'Bash', T).map(r => r.agent), [null, 'k1']);
  threads.get(LEAD).mainOpen = [{ name: 'Bash', at: T - 100 }];
  assert.deepEqual(cardThreads(threads, [LEAD], 'Bash', T, null, commandKey('theirs')).map(r => r.agent), [null, 'k1'], 'a call with no key counts');
});

test('a Bash card whose command is not known in full never closes in seconds, even at its own call\'s answer', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t;
    await s.write(s.main(), asst(LEAD, R - 200, 'm1', [['l1', 'Bash', bash('x')]]));
    await s.card('elidd', 'Bash', bash(`x ${ELIDED}`));
    await s.write(s.main(), result(LEAD, R + 1e3, 'l1'));
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    for (let i = 0; i < 5; i++) { assert.equal(await s.tick(), 0); s.clock.t += WATCH_EVERY_MS; }
    assert.equal(s.state('elidd'), 'open');
    // Said in its own words, once, never as "another command" (Ultron's L2).
    assert.deepEqual(s.logs.filter(l => l.includes('elidd')), ['card-watch: card elidd\'s command is not known in full (its preview is elided, masked or cut), so no call can be shown to be its own; it stays open for the sessions pass']);
  } finally { await s.clean(); }
});

test('the card\'s own command answered closes it at once, its fold equal to the preview\'s', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t;
    await s.write(s.main(), asst(LEAD, R - 200, 'm1', [['l1', 'Bash', bash('git  push  origin')]]));
    await s.card('ownok', 'Bash', bash('git push origin'));
    await s.write(s.main(), result(LEAD, R + 1e3, 'l1'));
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 1);
    assert.equal(s.state('ownok'), 'elsewhere');
  } finally { await s.clean(); }
});

test('board 71bdc8ad, the asking thread: a Write card the lead asked for stays open while his thread shows no Write call, though a subagent\'s Write is answered', async () => {
  const asked = [];
  const s = await setup({ asking: () => asked });
  try {
    await s.begin();
    const R = s.clock.t;
    await s.card('wrtcd', 'Write', { file_path: '/a', content: 'x' });
    await s.write(s.sub(AG1), asst(LEAD, R + 500, 'a1', [['s1', 'Write', { file_path: '/b', content: 'y' }]]), result(LEAD, R + 900, 's1'));
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    // The hooks don't say who asked: the name-and-time rule, as before (Write is not matched by input).
    asked.length = 0;
    const before = s.store.closablePermissions();
    assert.equal(Object.hasOwn(before[0], 'match'), false);
    // They say the lead's own thread asked (and an ask from a session not the lead's, ignored).
    asked.push({ sessionId: LEAD, agent: null }, { sessionId: OTHER, agent: null });
    for (let i = 0; i < 5; i++) { assert.equal(await s.tick(), 0); s.clock.t += WATCH_EVERY_MS; }
    assert.equal(s.state('wrtcd'), 'open');
    assert.ok(s.logs.includes('card-watch: card wrtcd stays open: the thread that asked shows no Write call of its own yet'), s.logs.join('\n'));
    // His call lands (with its own earlier time), and is answered: closed.
    await s.write(s.main(), asst(LEAD, R - 150, 'm1', [['l1', 'Write', { file_path: '/a', content: 'x' }]]));
    assert.equal(await s.tick(), 0, 'open: his call holds it');
    await s.write(s.main(), result(LEAD, s.clock.t, 'l1'));
    assert.equal(await s.tick(), 1);
    assert.equal(s.state('wrtcd'), 'elsewhere');
  } finally { await s.clean(); }
});

test('the asking thread: without the hooks\' word the old rule stands (a subagent\'s Write answered closes a Write card)', async () => {
  const s = await setup();
  try {
    await s.begin();
    const R = s.clock.t;
    await s.card('wrtce', 'Write', { file_path: '/a', content: 'x' });
    await s.write(s.sub(AG1), asst(LEAD, R + 500, 'a1', [['s1', 'Write', { file_path: '/b', content: 'y' }]]), result(LEAD, R + 900, 's1'));
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 1);
  } finally { await s.clean(); }
});

test('the asking thread: a subagent that asked must show its own call; a lead session not read here holds the card', async () => {
  const asked = [];
  const s = await setup({ asking: () => asked });
  try {
    await s.begin();
    const R = s.clock.t;
    await s.card('subak', 'Write', { file_path: '/a', content: 'x' });
    // The lead's own Write answered in the window; the subagent asked and shows none yet.
    await s.write(s.main(), asst(LEAD, R + 500, 'm1', [['l1', 'Write', { file_path: '/c', content: 'z' }]]), result(LEAD, R + 900, 'l1'));
    asked.push({ sessionId: LEAD, agent: agentKey(AG1) });
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 0);
    assert.equal(s.state('subak'), 'open');
    await s.write(s.sub(AG1), asst(LEAD, R - 300, 'a1', [['s1', 'Write', { file_path: '/a', content: 'x' }]]), result(LEAD, s.clock.t, 's1'));
    assert.equal(await s.tick(), 1);
    // A second lead session that asked but is not current: held, and said why.
    s.leadIds.push(OTHER);
    await s.write(s.main(OTHER), prompt(OTHER, BASE - 5 * MIN));
    await s.pass();
    const { utimes } = await import('node:fs/promises');
    await utimes(s.main(OTHER), new Date(BASE - 5 * MIN), new Date(BASE - 5 * MIN));
    await s.pass();
    s.clock.t += MIN;
    const R2 = s.clock.t;
    await s.card('oldss', 'Write', { file_path: '/a', content: 'x' });
    await s.write(s.main(), asst(LEAD, R2 + 500, 'm2', [['l2', 'Write', { file_path: '/a', content: 'x' }]]), result(LEAD, R2 + 900, 'l2'));
    asked.length = 0;
    asked.push({ sessionId: OTHER, agent: null });
    s.clock.t = R2 + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 0);
    assert.ok(s.logs.includes('card-watch: card oldss stays open: the session that asked is not read here'), s.logs.join('\n'));
  } finally { await s.clean(); }
});

test('the asking thread: for a Bash card its call must be the card\'s command, and one answered before the window is not its', async () => {
  const asked = [{ sessionId: LEAD, agent: agentKey(AG1) }];
  const s = await setup({ asking: () => asked });
  try {
    await s.begin();
    const R = s.clock.t;
    // The subagent asked; the lead ran the same command and it was answered in the window;
    // the subagent shows only a Bash of another command.
    await s.card('bshak', 'Bash', bash('npm test'));
    await s.write(s.main(), asst(LEAD, R + 500, 'm1', [['l1', 'Bash', bash('npm test')]]), result(LEAD, R + 900, 'l1'));
    await s.write(s.sub(AG1), asst(LEAD, R + 600, 'a1', [['s1', 'Bash', bash('npm run lint')]]), result(LEAD, R + 950, 's1'));
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 0);
    assert.ok(s.logs.includes('card-watch: card bshak stays open: the thread that asked shows no Bash call of its own yet'), s.logs.join('\n'));
    await s.write(s.sub(AG1), asst(LEAD, R - 300, 'a2', [['s2', 'Bash', bash('npm  test')]]), result(LEAD, s.clock.t, 's2'));
    assert.equal(await s.tick(), 1);
  } finally { await s.clean(); }
});

test('the asking thread: a call it answered before the card\'s window, still known at the first look, shows nothing', async () => {
  const asked = [{ sessionId: LEAD, agent: agentKey(AG1) }];
  const s = await setup({ asking: () => asked });
  try {
    await s.begin();
    const R = s.clock.t + 5 * MIN;
    // The subagent's Write, open at the pass, answered a minute before the card.
    await s.write(s.sub(AG1), asst(LEAD, R - 3 * MIN, 'a1', [['s1', 'Write', { file_path: '/a', content: 'x' }]]));
    s.clock.t = R - 150e3;
    await s.pass();
    await s.write(s.sub(AG1), result(LEAD, R - MIN, 's1'));
    s.clock.t = R;
    await s.card('oldwr', 'Write', { file_path: '/a', content: 'x' });
    await s.write(s.main(), asst(LEAD, R + 500, 'm1', [['l1', 'Write', { file_path: '/c', content: 'z' }]]), result(LEAD, R + 900, 'l1'));
    // The first look is after the window and the settle time.
    s.clock.t = R + CARD_SKEW_MS + SETTLE_MS;
    assert.equal(await s.tick(), 0);
    assert.equal(s.state('oldwr'), 'open');
  } finally { await s.clean(); }
});

test('needs-you: asksBetween names the threads that asked for a tool in the window, and askWindow is the card\'s', () => {
  const n = createNeedsYouStore();
  const T = BASE;
  n.record({ event: 'PermissionRequest', sessionId: LEAD, kind: null, at: T, tool: 'Bash' }, T);
  n.record({ event: 'PermissionRequest', sessionId: LEAD, kind: null, at: T + 1e3, tool: 'Bash', agent: 'k1' }, T + 1e3);
  n.record({ event: 'PermissionRequest', sessionId: OTHER, kind: null, at: T + 1e3, tool: 'Write' }, T + 1e3);
  assert.deepEqual(n.asksBetween('Bash', T, T + 1e3), [{ sessionId: LEAD, agent: null }, { sessionId: LEAD, agent: 'k1' }]);
  assert.deepEqual(n.asksBetween('Bash', T + 1, T + 1e3), [{ sessionId: LEAD, agent: 'k1' }]);
  assert.deepEqual(n.asksBetween('Bash', T, T + 999), [{ sessionId: LEAD, agent: null }]);
  assert.deepEqual(n.asksBetween('Write', T, T + 5e3), [{ sessionId: OTHER, agent: null }]);
  assert.deepEqual(n.asksBetween('Edit', T, T + 5e3), []);
  assert.deepEqual(n.asksBetween(null, T, T + 5e3), []);
  // Answered (his own Bash ran): his ask goes.
  n.record({ event: 'PostToolUse', sessionId: LEAD, kind: null, at: T + 3e3, tool: 'Bash', ms: 1e3 }, T + 3e3);
  assert.deepEqual(n.asksBetween('Bash', T, T + 1e3), [{ sessionId: LEAD, agent: 'k1' }]);
  assert.equal(ASK_BEFORE_MS, 2e3);
  assert.equal(ASK_AFTER_MS, 5e3);
  assert.deepEqual(askWindow({ relayedAt: 10e3 }), [8e3, 15e3]);
});
