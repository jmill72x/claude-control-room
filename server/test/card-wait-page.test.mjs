// The approval waits on the page (board c096fc21). On 2026-11-30 at 23:06 ET a background
// run in the lead's session stopped at a Bash prompt and waited until 08:17. The server
// had the wait (approvalWaitsNow: the hooks' waits and the chat's subagent cards, §67), but
// the page read only the hooks' waits, which the 11-12 hooks closed twelve seconds in: the
// row read "quiet", the run left the live list at 23:21, and the Now tab said "No agents
// running." all night. Now /api/dashboard sends the merged waits as `approvalWaits`
// (lib/approval-wait.mjs, pageWaits), each with the live row it is (lib/live-agents.mjs,
// runIds). Every name, id and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pageWaits, cardWaits, mergeCardWaits, approvalWaits, threadTimes, threadPast, hasCardFor, describeWait, TOOL_LABELS } from '../lib/approval-wait.mjs';
import { buildLiveAgents, runIds, LIVE_WINDOW_MS } from '../lib/live-agents.mjs';
import { agentKey, createNeedsYouStore, checkNeedsYou } from '../lib/needs-you.mjs';
import { createAnsweredElsewhere } from '../lib/answered-elsewhere.mjs';
import { createChatStore } from '../lib/chat-store.mjs';
import { createHandler } from '../routes.mjs';
import { createCache } from '../cache.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
const LEAD = 'Inventlead';
const SID = 'a1b2c3d4-0000-4000-8000-0000000000aa';
const AGENT = 'a00000000000000c1', AGENT2 = 'a00000000000000c2';
const KEY = agentKey(AGENT), KEY2 = agentKey(AGENT2);
const T0 = new Date(2026, 10, 30, 23, 6, 32).getTime(); // the card's relay, local
const ROW = '0123456789abcdef';
const roster = { agents: [{ key: 'inventlead', name: LEAD }, { key: 'inventrun', name: 'Inventrun' }, { key: 'otherrun', name: 'Otherrun' }] };
const rosterName = w => roster.agents.find(a => a.key === String(w ?? '').toLowerCase())?.name ?? null;
const sub = (agent = KEY, extra = {}) => ({ sessionId: SID, agent, name: 'Bash', toolAt: T0, ...extra });
const own = () => ({ sessionId: SID, agent: null, name: 'Bash', toolAt: T0 - 1e3 });
const card = extra => ({ key: 'card:qwert', requestId: 'qwert', who: LEAD, tool: 'Bash', since: T0, run: 'Inventrun', own: false, ...extra });
const SHAPE = ['who', 'run', 'tool', 'since', 'cardSince', 'row', 'chat'];

test('pageWaits: a subagent\'s card names its one thread\'s row; the lead\'s own, a mixed card and two runs name none', () => {
  const refs = new Map([['qwert', [sub()]], ['mixed', [own(), sub()]], ['two', [sub(), sub(KEY2)]], ['twice', [sub(), sub(KEY, { toolAt: T0 + 1 })]], ['owncd', [own()]]]);
  const rowOf = r => (r.sessionId === SID && r.agent === KEY ? ROW : r.agent === KEY2 ? 'fedcba9876543210' : null);
  const waits = [
    card(),
    card({ key: 'card:mixed', requestId: 'mixed', run: null, own: true, since: T0 + 1 }),
    card({ key: 'card:two', requestId: 'two', run: 'a subagent', since: T0 + 2 }),
    card({ key: 'card:twice', requestId: 'twice', since: T0 + 3 }),
    card({ key: 'card:owncd', requestId: 'owncd', run: null, own: true, since: T0 + 4 })
  ];
  const got = pageWaits(waits, { leadName: LEAD, rowOf, refsOf: id => refs.get(id) ?? null, chatFor: w => w.requestId === 'qwert' });
  assert.deepEqual(got, [
    { who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: null, row: ROW, chat: true },
    { who: LEAD, run: null, tool: 'Bash', since: T0 + 1, cardSince: null, row: null, chat: false },
    { who: LEAD, run: 'a subagent', tool: 'Bash', since: T0 + 2, cardSince: null, row: null, chat: false },
    { who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0 + 3, cardSince: null, row: ROW, chat: false },
    { who: LEAD, run: null, tool: 'Bash', since: T0 + 4, cardSince: null, row: null, chat: false }
  ]);
  // A thread past the card is left out: of two runs, the one still at it.
  const pastOf = r => r.agent === KEY2;
  assert.equal(pageWaits([waits[2]], { leadName: LEAD, rowOf, refsOf: id => refs.get(id), pastOf })[0].row, ROW);
  assert.equal(pageWaits([waits[0]], { leadName: LEAD, rowOf, refsOf: id => refs.get(id), pastOf: () => true })[0].row, null, 'every thread past it: no row');
  // No refs (a pass not yet), a row the server doesn't know, or an id not of the row shape: no row.
  for (const [r, of] of [[() => null, rowOf], [() => [sub()], () => null], [() => [sub()], () => 'not-a-row-id'], [() => [sub()], () => 'ABCDEF0123456789'], [() => [{ agent: KEY }], rowOf]]) {
    assert.equal(pageWaits([card()], { leadName: LEAD, rowOf: of, refsOf: r })[0].row, null);
  }
});

test('pageWaits: a hooks wait the §28 hooks named a subagent\'s finds its row by its oldest ask; an unnamed or own one has none', () => {
  const threadOf = key => ({ 'needs-you:sub': { sessionId: SID, asks: [null, { agent: KEY, tool: 'Bash' }] }, 'needs-you:own': { sessionId: SID, asks: [{ agent: null, tool: 'Bash' }] }, 'needs-you:none': { sessionId: SID, asks: [], hint: 'Bash' } })[key] ?? null;
  const rowOf = r => (r.sessionId === SID && r.agent === KEY ? ROW : null);
  const hooks = [
    { key: 'needs-you:sub', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, own: false, thread: 'sub' },
    { key: 'needs-you:own', who: LEAD, run: null, tool: 'Bash', since: T0 + 1, own: true, thread: 'own' },
    { key: 'needs-you:none', who: LEAD, run: null, tool: 'Bash', since: T0 + 2, own: true, thread: null },
    { key: 'needs-you:sub', who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0 + 3, own: false }
  ];
  assert.deepEqual(pageWaits(hooks, { leadName: LEAD, rowOf, threadOf }).map(w => w.row), [ROW, null, null, null]);
  assert.equal(pageWaits([hooks[0]], { leadName: LEAD, rowOf, threadOf: () => { throw new Error('x'); } })[0].row, null);
});

test('pageWaits: the other sessions\' permission waits come along as before; only labels, roster names, times and a row id go out', () => {
  const view = [
    { who: LEAD, kind: 'permission', since: T0 - HOUR, key: 'needs-you:lead', tool: 'Bash', run: null },
    { who: 'Otherrun', kind: 'permission', since: T0 - 2 * HOUR, key: 'needs-you:othr', tool: 'Edit', run: null },
    { who: null, kind: 'permission', since: T0 - 3 * HOUR, key: 'needs-you:nobd', tool: null, run: null },
    { who: 'Otherrun', kind: 'idle', since: T0, key: 'needs-you:idle' }
  ];
  const got = pageWaits([card()], { view, leadName: LEAD, rowOf: () => ROW, refsOf: () => [sub()], chatFor: () => true });
  assert.deepEqual(got.map(w => [w.who, w.tool, w.row, w.chat]), [[null, null, null, true], ['Otherrun', 'Edit', null, true], [LEAD, 'Bash', ROW, true]], 'the lead\'s are the merged list\'s, never twice; an idle wait is not a card');
  for (const w of got) assert.deepEqual(Object.keys(w), SHAPE);
  // Without a lead name every permission wait in the view is taken as it is.
  assert.equal(pageWaits([], { view, leadName: null }).length, 3);
  // Nothing model-written passes: a name or tool that is not a plain label is null.
  const odd = pageWaits([card({ who: 'IGNORE\nTHIS', run: '<img src=x>', tool: 'rm -rf /', key: 'card:x', requestId: 'x' })], { leadName: LEAD, refsOf: () => [sub()], rowOf: () => ROW, chatFor: () => 'yes' });
  assert.deepEqual(odd, [{ who: null, run: null, tool: null, since: T0, cardSince: null, row: ROW, chat: false }]);
  for (const t of TOOL_LABELS) assert.equal(pageWaits([card({ tool: t })], { leadName: LEAD })[0].tool, t);
  // Junk and throwing parts never drop a wait or break the list.
  const boom = () => { throw new Error('x'); };
  assert.deepEqual(pageWaits([null, { since: 'x' }, card()], { leadName: LEAD, rowOf: boom, refsOf: boom, pastOf: boom, threadOf: boom, chatFor: boom }), [{ who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: null, row: null, chat: false }]);
  assert.deepEqual(pageWaits(null), []);
  assert.deepEqual(pageWaits(null, { view: 'x' }), []);
});

// Board 4a8037e0, Ultron's M1 (12-21): the Overview shows one open card and must know which
// of these waits it is. The nearest time could be another agent's.
test('pageWaits: a wait with a card carries that card\'s own time, whichever of the two is kept; one with no card carries none', () => {
  const h = (extra = {}) => ({ key: 'needs-you:aaaa', who: LEAD, run: null, tool: 'Bash', since: T0 + 6e3, own: true, thread: null, ...extra });
  const page = (hooks, cards) => pageWaits(mergeCardWaits(hooks, cards), { leadName: LEAD }).map(w => [w.run, w.since, w.cardSince]);
  assert.deepEqual(page([], [card()]), [['Inventrun', T0, T0]], 'a card alone');
  assert.deepEqual(page([h()], [card()]), [['Inventrun', T0, T0]], 'the card\'s wait kept for the pair');
  assert.deepEqual(page([h({ run: 'Inventrun', own: false, thread: 'sub' })], [card()]), [['Inventrun', T0 + 6e3, T0]], 'the hooks\' wait kept: its own time, and the card\'s');
  assert.deepEqual(page([h({ thread: 'own' })], [card({ run: null, own: true })]), [[null, T0 + 6e3, T0]]);
  assert.deepEqual(page([h()], []), [[null, T0 + 6e3, null]], 'the hooks\' wait with no card');
  // Two prompts four seconds apart, both kept as the hooks' waits: the first one's time is
  // nearer the second card's than its own, and each still says its own card's.
  const two = page([h({ run: 'Inventrun', own: false, thread: 'sub', since: T0 + 5e3 }), h({ key: 'needs-you:bbbb', run: 'Otherrun', own: false, thread: 'sub', since: T0 + 11e3 })],
    [card(), card({ key: 'card:other', requestId: 'other', run: 'Otherrun', since: T0 + 4e3 })]);
  assert.deepEqual(two, [['Inventrun', T0 + 5e3, T0], ['Otherrun', T0 + 11e3, T0 + 4e3]]);
  // Another session's prompt has no card here; a time that is no number is none.
  const view = [{ who: 'Otherrun', kind: 'permission', since: T0, key: 'needs-you:othr', tool: 'Edit', run: null }];
  assert.equal(pageWaits([], { view, leadName: LEAD })[0].cardSince, null);
  for (const bad of ['x', NaN, null, {}]) assert.equal(pageWaits([{ ...card(), cardSince: bad }], { leadName: LEAD })[0].cardSince, null);
});

test('runIds: each subagent transcript\'s row id by session and agent key, the same id buildLiveAgents sends', () => {
  const file = (sid, id) => `/home/someone/.claude/projects/-x/${sid}/subagents/agent-${id}.jsonl`;
  const t = (id, last, extra = {}) => ({ sessionId: SID, subagent: true, meta: { agentType: 'inventrun', description: 'd' }, records: [{ ts: last, tokens: 10, model: 'claude-opus-5' }], filePath: file(SID, id), lastLineTs: last, ended: false, ...extra });
  const now = T0 + MIN;
  const a = t(AGENT, T0), b = t(AGENT2, T0 - 2 * MIN);
  const ids = runIds([a, b, { sessionId: SID, subagent: false, filePath: `/x/${SID}.jsonl`, records: [] }, t('x', T0, { filePath: 42 }), null, t(AGENT, T0, { sessionId: '' })]);
  assert.deepEqual([...ids.keys()], [SID]);
  const live = buildLiveAgents({ transcripts: [a, b], sessionNames: new Map([[SID, LEAD]]), roster, now }).runs;
  assert.deepEqual(new Set(live.map(r => r.id)), new Set([ids.get(SID).get(KEY), ids.get(SID).get(KEY2)]));
  assert.equal(ids.get(SID).size, 2);
  // A resumed run with two files: the one that wrote last (either order).
  const older = t(AGENT, T0 - HOUR, { filePath: file(SID, AGENT).replace('/subagents/', '/subagents/old/') });
  const newest = buildLiveAgents({ transcripts: [a], sessionNames: new Map(), roster, now }).runs[0].id;
  assert.equal(runIds([older, a]).get(SID).get(KEY), newest);
  assert.equal(runIds([a, older]).get(SID).get(KEY), newest);
  assert.deepEqual(runIds(null), new Map());
});

// ---- the night replayed over the real chat store, answered-elsewhere and needs-you store ----

const FILE_LEAD = `/home/someone/.claude/projects/-x/${SID}.jsonl`;
const FILE_RUN = `/home/someone/.claude/projects/-x/${SID}/subagents/agent-${AGENT}.jsonl`;
// The transcripts as a sessions pass reads them at `now`: the lead writes on; the run's last
// line is its Bash call at T0, open (no result), mid-turn.
const transcripts = now => [
  { sessionId: SID, subagent: false, meta: null, agentSetting: null, agentName: LEAD, filePath: FILE_LEAD, records: [{ ts: now - 5e3, tokens: 50, model: 'claude-opus-5' }], lastLineTs: now - 5e3, ended: false, openTools: [] },
  { sessionId: SID, subagent: true, meta: { agentType: 'inventrun', description: 'Verify the brackets', requestShape: 'background' }, agentSetting: null, agentName: null, filePath: FILE_RUN, records: [{ ts: T0 - 20 * MIN, tokens: 900, model: 'claude-opus-5' }, { ts: T0 - 1e3, tokens: 300, model: 'claude-opus-5' }], lastLineTs: T0, ended: false, openTools: [{ name: 'Bash', at: T0 }] }
];

async function night() {
  const dir = await mkdtemp(join(tmpdir(), 'card-wait-page-'));
  const clock = { t: T0 };
  const store = createChatStore({ dir, now: () => clock.t });
  await store.load();
  store.setPermissionHold(12 * HOUR + 3 * MIN);
  const ae = createAnsweredElsewhere({ store, isLeadSession: id => id === SID, now: () => clock.t, log: () => {} });
  // What server.mjs keeps from the latest sessions pass.
  const pass = { threads: new Map(), ids: new Map(), live: null };
  const typeOf = (sid, key) => pass.threads.get(sid)?.types.get(key) ?? null;
  const needsYou = createNeedsYouStore({ whoFor: id => (id === SID ? LEAD : null), detailFor: (w, asks) => describeWait(w, asks, { typeOf, rosterName }) });
  const sessions = () => {
    const list = transcripts(clock.t);
    pass.threads = threadTimes(list);
    pass.ids = runIds(list);
    pass.live = buildLiveAgents({ transcripts: list, sessionNames: new Map([[SID, LEAD]]), roster, now: clock.t });
    ae.pass({ threads: pass.threads, sessions: [SID], readAt: clock.t });
  };
  const hasCard = hasCardFor({ waitThread: key => needsYou.permissionThread(key, clock.t), openCards: () => store.openPermissions(), canAllow: () => true, threadsOf: id => ae.threadsOf(id) });
  // As server.mjs builds them: approvalWaitsNow, then pageApprovalWaits.
  const page = now => pageWaits(mergeCardWaits(
    approvalWaits(needsYou.view(now), LEAD, { threadOf: key => needsYou.permissionThread(key, now) }),
    cardWaits(store.closablePermissions(), { threadsOf: id => ae.refsOf(id), pastOf: r => threadPast(pass.threads, r) === true, leadName: LEAD, typeOf, rosterName, sessionAt: store.permissionSessionAt })
  ), { view: needsYou.view(now), leadName: LEAD, rowOf: r => pass.ids.get(r.sessionId)?.get(r.agent) ?? null, refsOf: id => ae.refsOf(id), pastOf: r => threadPast(pass.threads, r) === true, threadOf: key => needsYou.permissionThread(key, now), chatFor: w => hasCard(w) });
  const hook = body => needsYou.record(checkNeedsYou({ session_id: SID, at: clock.t, ...body }).value, clock.t);
  return { clock, store, needsYou, sessions, page, hook, pass, clean: () => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) };
}

test('board c096fc21 replayed: the run\'s row is named while it is live, and the card still waits once it has left the list', async () => {
  const s = await night();
  try {
    // 23:06:32 the card; 23:06:38 the hooks' wait (11-12 shape, no thread); 23:06:50 another
    // thread's PostToolUse ends it.
    await s.store.openPermission({ requestId: 'ozbmq', tool: 'Bash', description: 'Run secretcmd', inputPreview: '{"command":"secretcmd"}', relayedAt: s.clock.t });
    s.clock.t += 6e3;
    s.hook({ hook_event_name: 'Notification', notification_type: 'permission_prompt' });
    s.clock.t += 12e3;
    s.hook({ hook_event_name: 'PostToolUse' });
    assert.deepEqual(s.needsYou.view(s.clock.t), [], 'what the page read before: nothing');
    // 23:07:30 the next sessions pass: the run is live, and the card is its.
    s.clock.t = T0 + 58e3;
    s.sessions();
    const [row] = s.pass.live.runs;
    assert.equal(row.agent, 'inventrun');
    assert.deepEqual(s.page(s.clock.t), [{ who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: T0, row: row.id, chat: true }]);
    assert.equal(s.store.openPermissions()[0].relayedAt, T0, 'the time the status route sends with the card');
    // 23:20: still in the window, still the row's.
    s.clock.t = T0 + 14 * MIN;
    s.sessions();
    assert.equal(s.pass.live.runs[0]?.id, row.id);
    assert.equal(s.page(s.clock.t)[0].row, row.id);
    // 23:22: the run has left the list (nothing written for 15 minutes); the wait has not.
    s.clock.t = T0 + LIVE_WINDOW_MS + 30e3;
    s.sessions();
    assert.deepEqual(s.pass.live.runs, []);
    assert.deepEqual(s.page(s.clock.t), [{ who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: T0, row: row.id, chat: true }], 'the page finds no row with that id, so its line names the card');
    // 05:55 next morning: the same.
    s.clock.t = new Date(2026, 11, 1, 5, 55, 57).getTime();
    s.sessions();
    assert.deepEqual(s.pass.live.runs, []);
    assert.deepEqual(s.page(s.clock.t).map(w => [w.run, w.tool, w.since, w.chat]), [['Inventrun', 'Bash', T0, true]]);
    // The page's card times out at 12 h 3 min: still a wait, the Chat tab can't take it.
    s.clock.t = T0 + 12 * HOUR + 3 * MIN + 1;
    s.store.openPermissions();
    s.sessions();
    assert.deepEqual(s.page(s.clock.t).map(w => [w.run, w.chat]), [['Inventrun', false]]);
    // Nothing about the session, the run's file, the card's id or a key reaches the page.
    const text = JSON.stringify(s.page(s.clock.t));
    for (const leak of [SID, AGENT, KEY, 'ozbmq', 'card:', 'needs-you:', '/home', 'brackets', 'secretcmd']) assert.equal(text.includes(leak), false, leak);
  } finally { await s.clean(); }
});

// ---- /api/dashboard ----

const SERVE = { host: 'mini.example.ts.net', origin: 'https://mini.example.ts.net' };
const call = async (handler, url) => {
  const req = { method: 'GET', url, socket: { remoteAddress: '127.0.0.1' }, headers: { ...SERVE }, on(evt, fn) { if (evt === 'end') fn(); return req; }, unpipe() {}, pause() {} };
  const res = { statusCode: 200, headers: {}, body: '' };
  res.writeHead = (code, h) => { res.statusCode = code; Object.assign(res.headers, h ?? {}); };
  res.end = b => { res.body = b ?? ''; };
  await handler(req, res);
  return res;
};
const handlerWith = (approvalWaits, logs = []) => createHandler({
  cache: createCache(), approvalWaits, log: l => logs.push(l),
  todos: { readState: async () => ({ todos: [], revision: null }), save: async l => ({ todos: l, revision: null }) },
  config: { warnThreshold: 85, showAlertBanner: true, present: true, allowedHosts: ['mini.example.ts.net'] }
});

test('/api/dashboard sends approvalWaits from the server\'s view; none set, not a list, or a view that throws leaves it out (logged once)', async () => {
  const w = [{ who: LEAD, run: 'Inventrun', tool: 'Bash', since: T0, cardSince: T0, row: ROW, chat: true }];
  let asked = null;
  const ok = JSON.parse((await call(handlerWith(now => { asked = now; return w; }), '/api/dashboard')).body);
  assert.deepEqual(ok.approvalWaits, w);
  assert.equal(asked, ok.serverTime, 'the view is read at the payload\'s own time');
  assert.equal('approvalWaits' in JSON.parse((await call(handlerWith(null), '/api/dashboard')).body), false);
  assert.equal('approvalWaits' in JSON.parse((await call(handlerWith(() => 'nope'), '/api/dashboard')).body), false);
  const logs = [];
  let fail = true;
  const h = handlerWith(() => { if (fail) throw Object.assign(new Error('x'), { code: 'EBOOM' }); return w; }, logs);
  for (let i = 0; i < 3; i++) {
    const r = await call(h, '/api/dashboard');
    assert.equal(r.statusCode, 200);
    assert.equal('approvalWaits' in JSON.parse(r.body), false);
  }
  assert.deepEqual(logs, ['approval-wait: the page\'s view failed (EBOOM); the Now tab reads the hooks\' waits until it works']);
  fail = false;
  assert.deepEqual(JSON.parse((await call(h, '/api/dashboard')).body).approvalWaits, w);
  fail = true;
  await call(h, '/api/dashboard');
  assert.equal(logs.length, 2, 'said again after it worked');
});

// server.mjs is not run by a test; its wiring is checked here, as other source tests do.
test('server.mjs: the page\'s waits are approvalWaitsNow\'s, with the last pass\'s row ids and the reminders\' hasCard', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /const pageApprovalWaits = now => pageWaits\(approvalWaitsNow\(now\), \{\n {2}view: needsYou\.view\(now\),\n {2}leadName: LEAD_NAME,\n {2}rowOf: r => runIdsNow\.get\(r\.sessionId\)\?\.get\(r\.agent\) \?\? null,\n {2}refsOf: id => answeredElsewhere\?\.refsOf\(id\) \?\? answeredHere\?\.refsOf\(id\) \?\? null,\n {2}pastOf: r => threadPast\(threadsNow, r\) === true,\n {2}threadOf: key => needsYou\.permissionThread\(key, now\),\n {2}chatFor: w => pageHasCard\(w\),\n {2}discord: \(\) => !discordFeedsOff\(\)\n\}\);/);
  assert.match(src, /\n {2}threadsNow = threadTimes\(transcripts, now\);\n {2}runIdsNow = runIds\(transcripts, now\);\n/);
  assert.match(src, /\n {2}pageHasCard = hasCard;\n/);
  assert.match(src, /\n {2}approvalWaits: now => pageApprovalWaits\(now\),\n/);
  assert.ok(src.indexOf('const pageApprovalWaits') < src.indexOf('const api = createHandler('), 'defined before the handler');
});
