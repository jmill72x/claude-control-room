// A card that refuses itself (single-pane build 26, NEXT §180), the server's half: the channel's
// word on POST /v1/permission-refused, what it does to the card, its line, the reminders and the
// waits, and Ask me again. The real store, gate, socket router and page routes, over loopback
// ports, put together as server.mjs does (its wiring is pinned at the end). Every name, id,
// command and time here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { chmod, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createChatStore, publicMessage, REFUSED_ALREADY, REFUSED_ROWS_MAX } from '../lib/chat-store.mjs';
import { createDeviceStore, COOKIE_NAME, PAIR_COOKIE_NAME } from '../lib/chat-devices.mjs';
import { createSocketRouter, SESSION_HEADER } from '../lib/chat-socket.mjs';
import { createChatRoutes, chatRouteName } from '../lib/chat-routes.mjs';
import { createApprovals, shownHash } from '../lib/approvals.mjs';
import { createAnsweredElsewhere, REFUSED_GIVE_UP_MS, REFUSED_LOOK_MS, REFUSED_RAN_MS } from '../lib/answered-elsewhere.mjs';
import { createAnsweredHere } from '../lib/answered-here.mjs';
import { cardWaits, mergeCardWaits, approvalWaits, pageWaits, pageAnswered, threadTimes, threadPast, describeWait, reminderBody, isReminderPush, clockOf } from '../lib/approval-wait.mjs';
import { agentKey, checkNeedsYou, createNeedsYouStore } from '../lib/needs-you.mjs';
import { checkAnswer } from '../lib/wait-answers.mjs';
import { commandKey } from '../lib/call-match.mjs';
import { leadText } from '../lib/lead-text.mjs';
import { NOT_AN_OK } from '../lib/answers.mjs';
import { cardLimit, createRefusedCards, readRefusal, CLOSED_MAX, KEEP_MS, LINES_MAX, REFUSED_FILE } from '../lib/refused-cards.mjs';
import { ASK_AGAIN_SAY, askAgainNote, askAgainOf, askAgainRef } from '../lib/refused-note.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const SEC = 1e3, MIN = 60e3, HOUR = 60 * MIN;
const T0 = new Date(2026, 11, 14, 1, 58, 0).getTime();
const LIMIT = 15 * MIN, OFF = 12 * HOUR + 3 * MIN;
const LEAD = 'Inventlead', SID = 'a1b2c3d4-0000-4000-8000-0000000000ab', AGENT = 'a00000000000000d1', KEY = agentKey(AGENT);
const HOST = 'jos.example.test';
const CHANNEL = { pid: 4301, startedAt: T0 - HOUR };
const NEW = { version: '0.4.16', permHoldMs: LIMIT }, OLD = { version: '0.4.15', permHoldMs: OFF };
const COMMAND = 'count-things --all';
const starts = new Map(); // ps's word for each invented channel process
const rosterName = w => (String(w ?? '').toLowerCase() === 'quill' ? 'Quill' : null);

const call = (port, method, path, body, headers = {}) => new Promise((ok, no) => {
  const raw = body === undefined ? null : Buffer.from(JSON.stringify(body));
  const q = request({ host: '127.0.0.1', port, method, path, headers: { ...(raw ? { 'Content-Type': 'application/json', 'Content-Length': raw.length } : {}), ...headers } }, s => { let t = ''; s.on('data', c => { t += c; }); s.on('end', () => ok({ status: s.statusCode, json: t === '' ? null : JSON.parse(t) })); });
  q.on('error', no); q.end(raw ?? undefined);
});

// A clock whose moves are the channel's heartbeats too, but while this server is down.
const newClock = () => ({ at: T0, moved: null, get t() { return this.at; }, set t(v) { this.at = v; this.moved?.(); } });

async function world({ dir = null, clock = newClock(), channel = NEW } = {}) {
  const folder = dir ?? await mkdtemp(join(tmpdir(), 'refused-'));
  const log = [], events = [];
  const store = createChatStore({ dir: join(folder, 'chat'), now: () => clock.t, log: l => log.push(l) });
  await store.load();
  clock.moved = () => store.noteChannelAlive();
  const devices = createDeviceStore({ path: join(folder, 'devices.json'), now: () => clock.t });
  await devices.load();
  const approvals = createApprovals({ mode: 'on', rules: 'parity', killPath: join(folder, 'off'), home: '/home/owner', cards: store, isLead: () => true, now: () => clock.t });
  store.setRelayMode(() => 'allow');
  const w = { dir: folder, clock, store, log, events, devices, open: [], denied: [], marks: [], cookies: {} };
  let threads = new Map();
  const typeOf = (sid, key) => threads.get(sid)?.types.get(key) ?? null;
  const past = r => threadPast(threads, r) === true;
  const ae = createAnsweredElsewhere({ store, isLeadSession: id => id === SID, now: () => clock.t, log: l => log.push(l), assess: q => approvals.assess(q) });
  const here = createAnsweredHere({ store, refsOf: id => ae.refsOf(id), isLead: id => id === SID, waitParts: () => ({ leadName: LEAD, pastOf: past, typeOf, rosterName }) });
  const needsYou = createNeedsYouStore({
    whoFor: id => (id === SID ? LEAD : null), detailFor: (x, asks) => describeWait(x, asks, { typeOf, rosterName }), hintFor: () => null,
    onChange: () => {}, cardsFor: sid => here.cards(sid), bareFor: (sid, at) => here.bare(sid, at), markOk: ans => here.taken(ans), onAnswered: a => w.marks.push(a)
  });
  store.setCardRun(p => here.runName(p));
  store.subscribe(e => {
    events.push({ type: e.type, state: e.request?.state ?? null });
    if (e?.type === 'verdict-taken') needsYou.settle(clock.t); else here.note(e);
    if (e?.type === 'refused-cards') needsYou.settle(clock.t);
  });
  const socket = createSocketRouter({ store, now: () => clock.t, log: l => log.push(l), approvals, verifyRestart: async pid => ({ ok: true, startedAt: Math.floor(starts.get(pid) / SEC) * SEC }), verifyEveryHello: true });
  const routes = createChatRoutes({ store, devices, socket, config: { allowedHosts: [HOST] }, now: () => clock.t, log: l => log.push(l), approvals });
  const servers = [createServer((q, s) => socket.handler(q, s)), createServer((q, s) => routes.handler(q, s))];
  for (const x of servers) await new Promise(ok => x.listen(0, '127.0.0.1', ok));
  const [sp, wp] = servers.map(x => x.address().port);
  let token = null, seq = 0;
  store.subscribe(e => { if (e.type === 'message') seq = e.message.seq; });
  Object.assign(w, {
    here, ae, needsYou, port: wp,
    ack: () => store.ack(seq),
    channel: (path, body, method = 'POST', withToken = true) => call(sp, method, path, body, withToken && token ? { [SESSION_HEADER]: token } : {}),
    async hello(what = NEW, who = CHANNEL) { starts.set(who.pid, who.startedAt); const r = await w.channel('/v1/hello', { ...who, relay: 'allow', test: false, ...what }); assert.equal(r.status, 200, JSON.stringify(r.json)); token = r.json.token; return r; },
    async ask(requestId, { agent = null, tool = 'Bash', command = COMMAND, relayedAt = clock.t } = {}) {
      w.open.push({ agent, name: tool, at: relayedAt - SEC, id: requestId, ...(tool === 'Bash' ? { key: commandKey(command) } : {}) });
      const r = await w.channel('/v1/permission-request', { requestId, tool, description: 'Count the invented things', inputPreview: JSON.stringify(tool === 'Bash' ? { command } : { file_path: '/home/owner/x' }), relayedAt });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      clock.t += SEC;
      return relayedAt;
    },
    // The channel's process ends and another comes.
    async newChannel(what = NEW) { assert.equal((await w.channel('/v1/bye', {})).status, 200); token = null; clock.t += 5 * SEC; return w.hello(what, { pid: 4302, startedAt: clock.t }); },
    // The call a card is for has ended: refused by the channel's Deny (`denied`), or some other way.
    end: (requestId, { denied = false } = {}) => { if (denied) w.denied.push(...w.open.filter(o => o.id === requestId)); w.open = w.open.filter(o => o.id !== requestId); },
    refuse: (requestId, relayedAt, extra = {}) => w.channel('/v1/permission-refused', { requestId, reason: 'unanswered', refusedAt: relayedAt + LIMIT, relayedAt, limitMs: LIMIT, restored: false, ...extra }),
    async pair(name, approver = true) {
      const st = await devices.start(name); await devices.approve(st.code, { by: 'test' });
      const got = await devices.status(`${PAIR_COOKIE_NAME}=${st.pairToken}`);
      if (approver) await devices.setApprover(devices.list().find(d => d.name === name).id, true);
      w.cookies[name] = `${COOKIE_NAME}=${got.token}`;
    },
    page: (method, path, body, device = 'phone') => call(wp, method, path, body, { Host: HOST, ...(method === 'POST' ? { Origin: `https://${HOST}` } : {}), ...(device ? { Cookie: w.cookies[device] } : {}) }),
    status: async device => (await w.page('GET', '/api/chat/status', undefined, device)).json,
    async tap(requestId, behavior = 'allow', device = 'phone', shown = null) {
      return w.page('POST', `/api/chat/permission/${requestId}`, { behavior, shown: shown ?? shownHash('Bash', 'Count the invented things', JSON.stringify({ command: COMMAND })) }, device);
    },
    again: (act, cards, device = 'phone', extra = {}) => w.page('POST', '/api/chat/refused', { act, cards, composedAt: clock.t, ...extra }, device),
    // What the lead is handed after `seq`.
    lead: () => store.list({ after: 0, limit: 100 }).filter(m => m.from === 'jeff' && m.kind === 'chat').map(m => leadText(m, m.at)),
    hook: () => needsYou.record(checkNeedsYou({ session_id: SID, at: clock.t, hook_event_name: 'Notification', notification_type: 'permission_prompt' }).value, clock.t),
    pass() {
      const asUse = ({ name, at, key }) => ({ name, at, ...(key ? { key } : {}) });
      const t = agent => {
        const mine = w.open.filter(o => o.agent === agent), last = mine.length ? Math.max(...mine.map(o => o.at)) : clock.t - SEC;
        return { sessionId: SID, subagent: agent !== null, meta: agent ? { agentType: 'quill', description: 'd' } : null, agentSetting: null, agentName: agent ? null : LEAD, filePath: `/home/owner/.claude/projects/-x/${SID}${agent ? `/subagents/agent-${agent}` : ''}.jsonl`, records: [{ ts: last - 1, tokens: 1, model: 'claude-opus-5' }], lastLineTs: last, ended: false, openTools: mine.map(asUse), deniedTools: w.denied.filter(o => o.agent === agent).map(asUse) };
      };
      threads = threadTimes([t(null), t(AGENT)], clock.t);
      needsYou.confirm(threads, clock.t);
      ae.pass({ threads, sessions: [SID], readAt: clock.t, written: new Map([[SID, clock.t]]) });
      here.pass({ read: threads, sessions: [SID] });
    },
    waits: () => mergeCardWaits(approvalWaits(needsYou.view(clock.t), LEAD, { threadOf: key => needsYou.permissionThread(key, clock.t) }),
      [...cardWaits(store.closablePermissions(), { threadsOf: id => ae.refsOf(id), pastOf: past, leadName: LEAD, typeOf, rosterName, sessionAt: store.permissionSessionAt }), ...here.untaken()]),
    file: async () => JSON.parse(await readFile(join(folder, 'chat', REFUSED_FILE), 'utf8')),
    async stop() { await store.flushPermissions(); await store.flushRefused(); for (const x of servers) { x.closeAllConnections(); await new Promise(ok => x.close(ok)); } },
    async restart(ms = 5 * SEC) {
      await w.stop();
      clock.moved = null;
      clock.t += ms;
      const next = await world({ dir: folder, clock, channel: null });
      next.open = w.open;
      next.denied = w.denied;
      next.cookies = w.cookies;
      return next;
    }
  });
  if (dir === null) { await w.pair('phone'); await w.pair('tablet'); }
  if (channel) await w.hello(channel);
  return w;
}
const run = (name, fn, opts) => test(name, async () => {
  let w = await world(opts);
  try { await fn(w, async ms => { w = await w.restart(ms); return w; }); } finally { await w.stop().catch(() => {}); await rm(w.dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }); }
});

// ---- nothing without the rule ----

test('the rule is the channel\'s word from 0.4.16 on, in whole minutes; anything else is none', () => {
  assert.equal(cardLimit('0.4.16', LIMIT), LIMIT);
  for (const v of ['0.4.17', '0.5.0', '1.0.0']) assert.equal(cardLimit(v, 5 * MIN), 5 * MIN, v);
  assert.equal(cardLimit('0.4.16', 240 * MIN), 240 * MIN);
  // An older channel that holds a card for a while refuses none, whatever it says.
  for (const v of ['0.4.15', '0.3.99', '0.4.9', '', null, undefined, '0.4.16-x', 'v0.4.16', 4]) assert.equal(cardLimit(v, LIMIT), null, String(v));
  for (const ms of [OFF, 4 * MIN, 241 * MIN, LIMIT + 1, 0, null, undefined, '900000', Infinity]) assert.equal(cardLimit('0.4.16', ms), null, String(ms));
});

for (const [name, channel] of [['0.4.15', OLD], ['0.4.16 with the rule off', { ...NEW, permHoldMs: OFF }], ['one that says no hold', { version: '0.4.15' }]]) {
  run(`with ${name}, nothing says anything of it: the card, the status, the waits, the reminder, the log`, async w => {
    const at = await w.ask('ozbmq');
    w.pass();
    const s = await w.status();
    assert.deepEqual(Object.keys(s).filter(k => /refus|cardLimit/.test(k)), []);
    assert.ok(!('refusesAt' in s.openPermission));
    assert.equal(s.openPermission.expiresAt - at, channel.permHoldMs === undefined ? 10 * MIN : 12 * HOUR);
    const waits = w.waits();
    assert.equal(waits.length, 1);
    assert.ok(!('refusesAt' in waits[0]) && !('refusesAt' in pageWaits(waits)[0]));
    assert.equal(reminderBody(waits, at + 10 * MIN, { card: true }), `${LEAD} has waited 10 min on an approval card. Answer it in Needs you in JarvisOS.`);
    assert.ok(!w.log.some(l => /refuse/.test(l)), w.log.join('\n'));
    if (channel.permHoldMs === undefined) return;
    w.clock.t = at + 11 * HOUR;
    await w.hello(channel);
    const r = await w.tap('ozbmq');
    assert.equal(r.status, 200, 'a card is answered hours on, as before');
  }, { channel });
}

// ---- the card while it waits ----

run('a card says when it refuses itself, takes an answer until a minute before, and never after', async w => {
  const at = await w.ask('ozbmq');
  let s = await w.status();
  assert.equal(s.cardLimit, LIMIT);
  assert.equal(s.openPermission.refusesAt, at + LIMIT);
  assert.equal(s.openPermission.expiresAt, at + LIMIT - MIN);
  w.clock.t = at + LIMIT - MIN - 1;
  s = await w.status();
  assert.equal(s.openPermissions, 1, 'the last moment');
  assert.equal((await w.tap('ozbmq')).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'allowed');
  const next = await w.ask('ozbmr');
  w.clock.t = next + LIMIT - MIN;
  const late = await w.tap('ozbmr');
  assert.deepEqual([late.status, late.json.error], [409, 'too late to answer here: this card refuses itself']);
  assert.equal(w.store.permission('ozbmr').state, 'expired');
  assert.equal((await w.status()).refused, undefined, 'not called refused by a clock');
  w.clock.t = next + LIMIT + HOUR;
  await w.hello(NEW);
  assert.equal((await w.status()).refused, undefined, 'however late, with no word');
});

run('one that came too late to be answered here has its end all the same, and its refusal the line with Ask me again', async w => {
  const at = w.clock.t - 3 * MIN;
  assert.equal((await w.channel('/v1/permission-request', { requestId: 'ozbmq', tool: 'Bash', description: 'Count the invented things', inputPreview: JSON.stringify({ command: COMMAND }), relayedAt: at })).json.state, 'late');
  assert.equal(w.store.publicPermission(w.store.permission('ozbmq')).refusesAt, at + LIMIT, 'counted from when he was asked, not from its arrival');
  assert.equal((await w.tap('ozbmq')).status, 409, 'nobody answers it here');
  w.clock.t = at + LIMIT;
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  assert.deepEqual((await w.status()).refused.map(r => [r.id, r.refusedAt]), [['ozbmq', at + LIMIT]]);
  assert.equal((await w.again('ask', [{ id: 'ozbmq', relayedAt: at }])).status, 200);
  assert.match(w.lead()[0], /^\[Ask me again\. Jeff tapped it/, 'and the tap reaches the lead');
});

run('the rule switched off, on and changed with a card open: the card follows, on every page', async w => {
  const at = await w.ask('ozbmq');
  const redraws = () => w.events.filter(e => e.type === 'permission').length;
  const n = redraws();
  await w.hello({ ...NEW, permHoldMs: OFF });
  let p = (await w.status()).openPermission;
  assert.ok(!('refusesAt' in p));
  assert.equal(p.expiresAt, at + 12 * HOUR);
  assert.equal(redraws(), n + 1, 'sent again');
  assert.equal((await w.status()).cardLimit, undefined);
  await w.hello({ ...NEW, permHoldMs: 30 * MIN });
  p = (await w.status()).openPermission;
  assert.equal(p.refusesAt, at + 30 * MIN);
  await w.hello({ ...NEW, permHoldMs: 30 * MIN });
  assert.equal(redraws(), n + 2, 'the same word again sends nothing');
  // On with a card already past its time: it can't be answered here, and is not called refused.
  w.clock.t = at + 20 * MIN;
  await w.hello(NEW);
  assert.equal((await w.status()).openPermissions, 0);
  assert.equal(w.store.permission('ozbmq').state, 'expired');
  assert.equal((await w.status()).refused, undefined);
  assert.equal((await w.refuse('ozbmq', at, { refusedAt: w.clock.t })).status, 200);
  assert.equal((await w.status()).refused.length, 1);
  assert.deepEqual(w.log.filter(l => /refuses a card|no longer refuses/.test(l)), [
    'chat: the channel refuses a card that nobody answers within 15 min', 'chat: the channel no longer refuses a card that nobody answers',
    'chat: the channel refuses a card that nobody answers within 30 min', 'chat: the channel refuses a card that nobody answers within 15 min']);
});

// ---- the channel's word ----

run('the word ends the card for good: no tap from any device, no redraw and no new hello makes it an Allow', async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + LIMIT;
  assert.deepEqual((await w.refuse('ozbmq', at)).json, { ok: true });
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  const seqBefore = w.store.seq;
  for (const device of ['phone', 'tablet']) for (const how of ['allow', 'deny']) {
    const r = await w.tap('ozbmq', how, device);
    assert.deepEqual([r.status, r.json.error], [409, REFUSED_ALREADY], `${how} from the ${device}`);
  }
  await w.hello(NEW);
  await w.hello({ ...NEW, permHoldMs: OFF });
  await w.hello(NEW);
  assert.equal((await w.tap('ozbmq')).status, 409);
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  assert.equal(w.store.seq, seqBefore, 'no answer is written anywhere');
  assert.equal(w.events.filter(e => e.type === 'permission-closed' && e.state === 'refused').length, 1);
  const s = await w.status();
  assert.equal(s.openPermissions, 0);
  assert.deepEqual(s.refused, [{ id: 'ozbmq', relayedAt: at, refusedAt: at + LIMIT, minutes: 15, tool: 'Bash', run: null, tapped: null, as: 'unless' }]);
  // A page that slept through it is told as its stream opens.
  assert.deepEqual(w.store.cardPermissions().map(p => p.state), ['refused']);
});

run('the word as an Allow is being written: the card is refused, and the tap hears that', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT - MIN - 1;
  const [tap, word] = await Promise.all([w.store.answerPermission('ozbmq', 'allow', 'phone'), w.store.refusePermission(readRefusal({ requestId: 'ozbmq', reason: 'unanswered', refusedAt: w.clock.t, relayedAt: at, limitMs: LIMIT }, w.clock.t).word)]);
  assert.deepEqual([tap.ok, tap.status, tap.error], [false, 409, REFUSED_ALREADY]);
  assert.deepEqual(word, { is: 'new', saved: true });
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  assert.equal(w.store.refusedLines()[0].tapped, 'allow');
});

run('a tap during the write of the word is refused already', async w => {
  const at = await w.ask('ozbmq');
  const word = w.store.refusePermission(readRefusal({ requestId: 'ozbmq', reason: 'unanswered', refusedAt: w.clock.t, relayedAt: at, limitMs: LIMIT }, w.clock.t).word);
  const tap = await w.store.answerPermission('ozbmq', 'allow', 'phone');
  assert.deepEqual([tap.ok, tap.error], [false, REFUSED_ALREADY]);
  await word;
});

run('an Allow that came too late: the card, the line and the thread all say that it allowed nothing', async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + LIMIT - MIN - 1;
  assert.equal((await w.tap('ozbmq')).status, 200);
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  assert.equal((await w.status()).refused[0].tapped, 'allow');
  const last = w.store.list({ after: 0, limit: 100 }).at(-1);
  assert.deepEqual([last.from, last.kind, last.text], ['system', 'notice', 'That Allow came too late: the card had refused itself. Nothing in it ran, unless you had already answered it in the Claude app or at the Mac mini.']);
  assert.ok(!w.store.requestStates().some(c => c.requestId === 'ozbmq' && c.how === 'allow'), 'nothing lists it as allowed');
  assert.deepEqual(w.here.untaken().map(x => x.answer.how), ['refused'], 'what is on its way is the refusal');
  assert.deepEqual(w.here.runs(), []);
});

// ---- the request's own row in the thread ----

const rowOf = (w, id, n = 0) => w.store.list({ after: 0, limit: 100 }).filter(m => m.kind === 'permission' && m.meta.requestId === id)[n];
const endOf = m => publicMessage(m).refused;

run('the row in the thread says that it refused itself, for good: after Leave it, after the records are gone, after a restart; one that was answered has nothing', async (w, restart) => {
  const at = await w.ask('ozbmq'), other = await w.ask('ozbmr');
  assert.ok(!('refused' in publicMessage(rowOf(w, 'ozbmq'))), 'nothing while it waits');
  assert.equal((await w.tap('ozbmr')).status, 200);
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.deepEqual(endOf(rowOf(w, 'ozbmq')), { at: at + LIMIT, as: 'unless' });
  assert.equal(w.events.filter(e => e.type === 'row').length, 1, 'the open pages hear it once');
  await w.refuse('ozbmq', at);
  assert.equal(w.events.filter(e => e.type === 'row').length, 1, 'and nothing of a word said again');
  assert.equal((await w.again('leave', [{ id: 'ozbmq', relayedAt: at }])).status, 200);
  w = await restart(KEEP_MS * 3);
  assert.equal(w.store.refusedLines().length, 0);
  assert.deepEqual(endOf(rowOf(w, 'ozbmq')), { at: at + LIMIT, as: 'unless' });
  const row = rowOf(w, 'ozbmr');
  assert.ok(!('refused' in publicMessage(row)), 'the answered one');
  assert.deepEqual(Object.keys(publicMessage(row)), ['seq', 'id', 'at', 'from', 'kind', 'text', 'replyTo', 'device', 'attachments', 'editedAt', 'state', 'meta'], 'a row with no such end is exactly as it was');
  assert.ok(other > at);
  // What the page reads: the thread's own route.
  const page = (await w.page('GET', '/api/chat/messages?limit=20')).json.messages;
  assert.deepEqual(page.filter(m => m.kind === 'permission').map(m => m.refused?.as ?? null), ['unless', null]);
});

run('how sure the row is follows the transcripts: borne out, or its call still open, and then it says nothing of a refusal', async (w, restart) => {
  const at = await w.ask('ozbmq'), two = await w.ask('ozbmr', { command: 'count-more' });
  w.pass();
  w.clock.t = two + LIMIT;
  await w.refuse('ozbmq', at);
  await w.refuse('ozbmr', two);
  w.store.judgeRefused('ozbmq', at, 'sure');
  w.store.judgeRefused('ozbmr', two, 'open');
  await w.store.flushRefused();
  await w.store.edit('m_nosuchone1', 'x'); // (what is queued before it is written)
  assert.deepEqual([endOf(rowOf(w, 'ozbmq')).as, endOf(rowOf(w, 'ozbmr')).as], ['sure', 'open']);
  w = await restart();
  assert.deepEqual([endOf(rowOf(w, 'ozbmq')).as, endOf(rowOf(w, 'ozbmr')).as], ['sure', 'open'], 'the last word counts');
});

run('a reason this server does not know is not called unanswered; a word the channel can\'t vouch for marks no row', async w => {
  const at = await w.ask('ozbmq'), two = await w.ask('ozbmr');
  w.clock.t = two + LIMIT;
  await w.refuse('ozbmq', at, { reason: 'moon' });
  await w.refuse('ozbmr', two, { restored: true });
  assert.equal(endOf(rowOf(w, 'ozbmq')).as, 'other');
  assert.equal(endOf(rowOf(w, 'ozbmr')), undefined);
});

run('one answered at the terminal first keeps its row as it was, whatever the channel says', async w => {
  const at = await w.ask('ozbmq');
  w.store.closePermissionsElsewhere({ upTo: w.clock.t + 1, ids: new Set(['ozbmq']) });
  w.clock.t = at + LIMIT;
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal(endOf(rowOf(w, 'ozbmq')), undefined);
});

run('a request id that comes round again: the row of its own time is marked, never the new one', async (w, restart) => {
  const one = await w.ask('ozbmq');
  w.clock.t = one + LIMIT;
  await w.refuse('ozbmq', one);
  await w.newChannel();
  w.clock.t += HOUR;
  await w.ask('ozbmq');
  await w.refuse('ozbmq', one);
  assert.deepEqual([endOf(rowOf(w, 'ozbmq')).as, endOf(rowOf(w, 'ozbmq', 1))], ['unless', undefined]);
  // A card this server never had (it was down), whose id is another card's since: that one's row is left alone.
  const two = await w.ask('ozbmr');
  await w.refuse('ozbmr', two - 6 * HOUR);
  assert.equal(endOf(rowOf(w, 'ozbmr')), undefined);
  // And after a restart, with no card held: found in the thread by its id and time.
  w = await restart();
  await w.hello(NEW);
  await w.refuse('ozbmr', two);
  assert.equal(endOf(rowOf(w, 'ozbmr')).as, 'unless');
});

run('stopped between the record and the row: the word said again gives the row its end', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  await w.stop();
  const dir = join(w.dir, 'chat'), name = (await readdir(dir)).find(n => n.startsWith('messages-'));
  const log = await readFile(join(dir, name), 'utf8');
  assert.equal(log.split('\n').filter(l => l.includes('"op":"refused"')).length, 1, 'one line for it');
  await writeFile(join(dir, name), log.split('\n').filter(l => !l.includes('"op":"refused"')).join('\n'));
  w = await restart();
  assert.equal(endOf(rowOf(w, 'ozbmq')), undefined, 'as from before the server kept this');
  await w.hello(NEW);
  await w.refuse('ozbmq', at);
  assert.equal(endOf(rowOf(w, 'ozbmq')).as, 'unless');
});

run('a line in the log that is not whole marks nothing', async (w, restart) => {
  await w.ask('ozbmq');
  const said = await w.store.append({ from: 'jarvis', kind: 'chat', text: 'The shed is done.' });
  const row = rowOf(w, 'ozbmq'), dir = join(w.dir, 'chat');
  await w.stop();
  const name = (await readdir(dir)).find(n => n.startsWith('messages-'));
  const bad = [{ id: said.id, at: T0, as: 'sure' }, { id: row.id, at: 'x', as: 'sure' }, { id: row.id, at: T0, as: 'answered' }, { id: row.id, at: T0 }, { id: 'm_nosuchone1', at: T0, as: 'sure' }];
  await writeFile(join(dir, name), `${await readFile(join(dir, name), 'utf8')}${bad.map(b => JSON.stringify({ op: 'refused', ...b })).join('\n')}\n`);
  w = await restart();
  assert.deepEqual(w.store.list({ after: 0, limit: 100 }).filter(m => endOf(m)), []);
});

run('the open pages hear it at once, and one that connects again hears the rows it already holds', async w => {
  const listen = async after => {
    const got = [];
    const q = request({ host: '127.0.0.1', port: w.port, path: `/api/chat/stream?after=${after}`, headers: { Host: HOST, Cookie: w.cookies.phone } }, s => { s.setEncoding('utf8'); s.on('data', c => got.push(c)); s.on('error', () => {}); });
    q.on('error', () => {}); q.end();
    const edits = () => got.join('').split('\n\n').filter(x => x.startsWith('event: edit\n')).map(x => JSON.parse(/^data: (.*)$/m.exec(x)[1]));
    for (let i = 0; i < 200 && !got.join('').includes('event: status'); i++) await new Promise(ok => setTimeout(ok, 5));
    return { edits, async until(n) { for (let i = 0; i < 200 && edits().length < n; i++) await new Promise(ok => setTimeout(ok, 5)); return edits(); }, end: () => q.destroy() };
  };
  const at = await w.ask('ozbmq');
  const id = rowOf(w, 'ozbmq').id;
  const a = await listen(w.store.seq);
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  const live = await a.until(1);
  assert.deepEqual(live.map(m => [m.id, m.refused, m.text]), [[id, { at: at + LIMIT, as: 'unless' }, 'Count the invented things']]);
  a.end();
  const b = await listen(w.store.seq);
  assert.deepEqual((await b.until(1)).map(m => [m.id, m.refused.as]), [[id, 'unless']]);
  b.end();
  // Only the rows up to the one it has: the rest come as messages, with their end.
  assert.deepEqual(w.store.refusedRows(rowOf(w, 'ozbmq').seq - 1), []);
  w.clock.t += 25 * HOUR;
  assert.deepEqual(w.store.refusedRows(w.store.seq), [], 'a day of them');
  assert.equal(REFUSED_ROWS_MAX, 100);
});

run('two cards: the word is for one id, and the other takes its answer', async w => {
  const one = await w.ask('ozbmq');
  w.clock.t += 5 * MIN;
  await w.ask('ozbmr');
  w.clock.t = one + LIMIT;
  await w.refuse('ozbmq', one);
  const s = await w.status();
  assert.deepEqual([s.openPermissions, s.openPermission.requestId, s.refused.map(r => r.id)], [1, 'ozbmr', ['ozbmq']]);
  assert.equal((await w.tap('ozbmr')).status, 200);
  assert.equal((await w.status()).refused.length, 1);
});

run('a request id that comes round again: the word is for the card of its own time', async w => {
  const one = await w.ask('ozbmq');
  w.clock.t = one + LIMIT;
  await w.refuse('ozbmq', one);
  await w.newChannel();
  w.clock.t += HOUR;
  await w.ask('ozbmq');
  assert.equal((await w.refuse('ozbmq', one)).status, 200, 'the old word, said again');
  assert.equal(w.store.permission('ozbmq').state, 'open');
  assert.equal((await w.tap('ozbmq')).status, 200);
  assert.equal((await w.status()).refused.length, 1);
});

run('the old card\'s word comes only once its id is another card\'s: that one still takes its answer', async w => {
  const one = await w.ask('ozbmq');
  await w.newChannel();
  w.clock.t = one + HOUR;
  await w.ask('ozbmq');
  await w.refuse('ozbmq', one);
  assert.equal(w.store.permission('ozbmq').state, 'open');
  assert.equal((await w.tap('ozbmq')).status, 200);
});

run('said twice, before and after his tap on the line: one line, once', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal((await w.status()).refused.length, 1);
  assert.equal((await w.again('leave', [{ id: 'ozbmq', relayedAt: at }])).status, 200);
  assert.equal((await w.status()).refused, undefined);
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal((await w.status()).refused, undefined);
});

run('answered at the terminal: the word for it changes nothing, and it is never called refused', async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + 4 * MIN;
  w.end('ozbmq');
  w.pass();
  assert.equal(w.store.permission('ozbmq').state, 'elsewhere');
  w.clock.t = at + LIMIT;
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal(w.store.permission('ozbmq').state, 'elsewhere');
  assert.equal((await w.status()).refused, undefined);
  assert.ok(!w.events.some(e => e.state === 'refused'));
});

run('answered at the terminal, then a restart of this server: still never called refused', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + 4 * MIN;
  w.end('ozbmq');
  w.pass();
  w = await restart();
  await w.hello(NEW);
  w.clock.t = at + LIMIT;
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal((await w.status()).refused, undefined);
});

run('answered at the terminal while this server was down: let go after the restart, and never called refused', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.end('ozbmq');
  w = await restart(2 * MIN);
  await w.hello(NEW);
  w.clock.t += SEC;
  w.pass();
  assert.deepEqual(w.store.restoringPermissions(), []);
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.status()).refused, undefined);
});

run('answered at the terminal before the rule came on: the sweep\'s word for it makes no line, also after a restart', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.end('ozbmq');
  w.clock.t += 2 * MIN;
  w.pass();
  w.clock.t = at + HOUR;
  await w.hello(NEW);
  w = await restart();
  await w.hello(NEW);
  await w.refuse('ozbmq', at, { refusedAt: w.clock.t });
  assert.equal((await w.status()).refused, undefined);
}, { channel: { ...NEW, permHoldMs: OFF } });

run('the call is still open well after the refusal: the line goes, and the wait is back in its place', async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.clock.t = at + LIMIT + MIN;
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'unless', 'not known yet');
  w.clock.t = at + LIMIT + REFUSED_RAN_MS;
  w.pass();
  assert.equal((await w.status()).refused, undefined);
  assert.deepEqual([w.store.permission('ozbmq').state, w.store.publicPermission(w.store.permission('ozbmq')).refusedAs], ['refused', 'open']);
  assert.deepEqual(w.waits().map(x => x.answer), [{ at: at + LIMIT, how: 'refused', state: 'unsure' }]);
  assert.equal((await w.tap('ozbmq')).status, 409, 'and it still takes no answer here');
  w.pass();
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal((await w.status()).refused, undefined, 'the word again brings nothing back');
  // Its call ends: the wait goes, and nothing calls it surely refused.
  w.end('ozbmq');
  w.clock.t += MIN;
  w.pass();
  assert.deepEqual(w.waits(), []);
  assert.equal(w.store.publicPermission(w.store.permission('ozbmq')).refusedAs, 'open');
  assert.equal((await w.status()).refused, undefined);
});

for (const [name, what] of [['a command', {}], ['another tool', { tool: 'Edit' }]]) run(`${name}, seen open after the refusal and ended by itself since: never sure, so the words keep their "unless"`, async (w, restart) => {
  const at = await w.ask('ozbmq', what);
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.clock.t = at + LIMIT + REFUSED_LOOK_MS;
  w.pass();
  assert.equal(w.store.refusedToJudge()[0].seenOpen, true);
  w.end('ozbmq');
  w.clock.t += 5 * SEC;
  w.pass();
  for (const ms of [0, REFUSED_RAN_MS, REFUSED_GIVE_UP_MS]) {
    w.clock.t += ms;
    w.pass();
    assert.equal((await w.status()).refused[0].as, 'unless', `${ms} ms on`);
  }
  assert.deepEqual([w.store.refusedToJudge(), w.waits()], [[], []]);
  w = await restart();
  await w.hello(NEW);
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'unless');
});

// The call is found over, and by no Deny of the channel's: allowed at the Mac mini in the last
// moments, it ran, and its card was refused after it. Or the refusal is another call's.
for (const [name, spoil] of [
  ['it ran to its end', () => {}],
  ['another tool was refused', o => ({ ...o, name: 'Edit' })],
  ['another command was refused', o => ({ ...o, key: commandKey('count-things --none') })],
  ['the same command, asked for earlier, was refused', o => ({ ...o, at: o.at - MIN })],
  ['an agent run\'s own was refused', o => ({ ...o, agent: AGENT })]
]) run(`over by itself, not by the refusal (${name}): the words keep their "unless", and the wait still ends`, async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  const other = spoil(w.open[0]);
  if (other) w.denied.push(other);
  w.end('ozbmq');
  for (const ms of [REFUSED_LOOK_MS, REFUSED_RAN_MS, REFUSED_GIVE_UP_MS]) {
    w.clock.t += ms;
    w.pass();
    assert.equal((await w.status()).refused[0].as, 'unless', `${ms} ms on`);
  }
  assert.deepEqual([w.store.refusedToJudge(), w.waits()], [[], []]);
});

run('two calls the card could be for, and one of them refused: the words keep their "unless"', async w => {
  const at = await w.ask('ozbmq');
  w.open.push({ ...w.open[0], agent: AGENT, id: 'other' });
  w.pass();
  assert.equal(w.ae.refsOf('ozbmq').length, 2);
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.end('other', { denied: true });
  w.end('ozbmq');
  w.clock.t = at + LIMIT + REFUSED_LOOK_MS;
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'unless');
});

run('its call ended with the refusal: the words are sure', async w => {
  const at = await w.ask('ozbmq');
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.end('ozbmq', { denied: true });
  w.clock.t = at + LIMIT + REFUSED_LOOK_MS - 1;
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'unless', 'too soon to say');
  w.clock.t = at + LIMIT + REFUSED_LOOK_MS;
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'sure');
  assert.equal(w.store.publicPermission(w.store.permission('ozbmq')).refusedAs, 'sure');
});

run('a call that can\'t be told apart is never said to have run: the line stays, unsure', async w => {
  const at = await w.ask('ozbmq', { tool: 'Edit' });
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.clock.t = at + LIMIT + REFUSED_GIVE_UP_MS;
  w.pass();
  assert.equal((await w.status()).refused[0].as, 'unless');
  assert.deepEqual(w.store.refusedToJudge(), []);
});

// ---- restarts, and a server that was not there ----

run('a restart halfway: the card comes back with its time, and the word still ends it', async (w, restart) => {
  const at = await w.ask('ozbmq', { agent: AGENT });
  w.pass();
  w.clock.t = at + 7 * MIN;
  w = await restart();
  await w.hello(NEW);
  assert.equal((await w.status()).openPermissions, 0, 'held until a pass has judged it');
  w.clock.t += SEC;
  w.pass();
  const p = (await w.status()).openPermission;
  assert.deepEqual([p.requestId, p.refusesAt, p.expiresAt], ['ozbmq', at + LIMIT, at + LIMIT - MIN]);
  w.pass();
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.tap('ozbmq')).status, 409);
  assert.deepEqual((await w.status()).refused.map(r => [r.id, r.run, r.as]), [['ozbmq', 'Quill', 'unless']]);
});

run('the word for a card still held back after a restart: refused, never shown again as open', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w = await restart();
  await w.hello({ ...NEW, permHoldMs: 5 * MIN });
  assert.equal(w.store.restoringPermissions().length, 1);
  await w.refuse('ozbmq', at, { refusedAt: w.clock.t, limitMs: 5 * MIN });
  w.clock.t += SEC;
  w.pass();
  assert.deepEqual([w.store.permission('ozbmq')?.state, w.store.restoringPermissions(), (await w.status()).openPermissions], ['refused', [], 0]);
  assert.equal((await w.status()).refused.length, 1);
});

run('down at the time: the word comes with the next hello, and the line knows the card from the chat', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.pass();
  w = await restart(40 * MIN);
  await w.hello(NEW);
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.deepEqual((await w.status()).refused, [{ id: 'ozbmq', relayedAt: at, refusedAt: at + LIMIT, minutes: 15, tool: 'Bash', run: null, tapped: null, as: 'unless' }]);
  const late = await w.tap('ozbmq');
  assert.deepEqual([late.status, late.json.error], [409, REFUSED_ALREADY], 'a phone that still shows it hears why');
  assert.equal((await w.tap('ozbmr')).status, 404, 'one nobody knows is only that');
  // Its id comes round again: the new card is one to answer.
  w.clock.t += HOUR;
  await w.hello(NEW);
  await w.ask('ozbmq');
  assert.equal((await w.tap('ozbmq')).json.state, 'allowed');
});

run('the session ended while its card was held back after a restart: never called refused', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w = await restart();
  await w.hello(NEW);
  assert.equal(w.store.restoringPermissions().length, 1);
  w.store.closePermissionsElsewhere({ event: 'SessionEnd' });
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.status()).refused, undefined);
});

run('the word for an old card whose id came round again names the old one\'s tool', async (w, restart) => {
  const at = await w.ask('ozbmq', { tool: 'Edit' });
  await w.newChannel();
  w.clock.t += HOUR;
  await w.ask('ozbmq');
  w = await restart(2 * MIN);
  await w.hello(NEW);
  await w.refuse('ozbmq', at);
  assert.deepEqual((await w.status()).refused.map(r => [r.relayedAt, r.tool]), [[at, 'Edit']]);
});

run('the line stays through restarts and days until he taps it; a tap is kept too', async (w, restart) => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w = await restart(3 * 24 * HOUR);
  assert.equal((await w.status()).refused.length, 1);
  assert.equal((await w.again('leave', [{ id: 'ozbmq', relayedAt: at }])).status, 200);
  w = await restart(5 * SEC);
  assert.equal((await w.status()).refused, undefined);
});

run('a card another channel process relayed: a line in its own words, and no word that it was refused', async w => {
  const at = await w.ask('ozbmq');
  await w.newChannel();
  assert.equal(w.store.permission('ozbmq').state, 'expired');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at, { restored: true });
  assert.equal(w.store.permission('ozbmq').state, 'expired', 'not called refused');
  assert.equal((await w.status()).refused[0].as, 'restart');
  assert.ok(!w.store.requestStates().some(c => c.how === 'refused'));
});

run('a reason this server does not know is not given one; a bad word is refused; the channel alone may say it', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  for (const bad of [{ requestId: 'no such/id' }, { requestId: 7 }, { refusedAt: 'soon' }, { relayedAt: null }, { limitMs: -1 }, { limitMs: undefined }]) assert.equal((await w.refuse('ozbmq', at, bad)).status, 400, JSON.stringify(bad));
  assert.equal((await w.channel('/v1/permission-refused', [])).status, 400);
  assert.equal((await w.channel('/v1/permission-refused', { requestId: 'ozbmq', reason: 'unanswered', refusedAt: w.clock.t, relayedAt: at, limitMs: LIMIT }, 'POST', false)).status, 409, 'not the holder');
  assert.equal(w.store.permission('ozbmq').state, 'expired');
  assert.equal((await w.status()).refused, undefined);
  assert.equal((await w.page('POST', '/v1/permission-refused', { requestId: 'ozbmq' })).status, 404, 'no page can say it');
  await w.refuse('ozbmq', at, { reason: 'full' });
  assert.equal((await w.status()).refused[0].as, 'other');
  assert.equal((await w.refuse('zzzzz', at)).status, 200, 'an id not known here');
  // A clock ahead of this one says nothing of the future.
  assert.equal(readRefusal({ requestId: 'ozbmq', reason: 'unanswered', refusedAt: T0 + HOUR, relayedAt: T0 + HOUR, limitMs: LIMIT }, T0).word.refusedAt, T0);
});

run('a word that can\'t be written is asked for again, and stands meanwhile', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await chmod(join(w.dir, 'chat'), 0o500);
  try {
    assert.equal((await w.refuse('ozbmq', at)).status, 503);
    assert.equal(w.store.permission('ozbmq').state, 'refused');
    assert.equal((await w.status()).refused.length, 1);
    assert.equal((await w.refuse('ozbmq', at)).status, 503, 'still not on file');
  } finally { await chmod(join(w.dir, 'chat'), 0o700); }
  assert.equal((await w.refuse('ozbmq', at)).status, 200);
  assert.equal((await w.file()).cards.length, 1);
  assert.equal((await stat(join(w.dir, 'chat', REFUSED_FILE))).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(await w.file()).includes('count-things'), 'no command on file');
});

test('the records: a damaged file, the bounds, and how long an answered one is kept', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'refused-file-'));
  try {
    const path = join(dir, REFUSED_FILE), clock = { t: T0 };
    const word = (id, relayedAt) => ({ id, relayedAt, refusedAt: relayedAt + LIMIT, limitMs: LIMIT, unanswered: true, restored: false });
    for (const text of ['{', '[]', '{"version":9,"cards":[{}]}', '{"version":1,"cards":[{"id":"ozbmq"},null,7],"closed":[{"id":3}]}']) {
      await writeFile(path, text);
      const r = createRefusedCards({ path, now: () => clock.t });
      await r.load();
      assert.deepEqual(r.lines(), [], text);
    }
    const r = createRefusedCards({ path, now: () => clock.t });
    await r.load();
    for (let i = 0; i < LINES_MAX + 3; i++) await r.add(word(`c${i}`, T0 + i * MIN)).saved;
    assert.equal(r.lines().length, LINES_MAX);
    assert.equal(r.lines()[0].id, 'c3', 'the oldest go');
    r.noteClosed(Array.from({ length: CLOSED_MAX + 5 }, (_, i) => ({ id: `e${i}`, relayedAt: T0 })));
    await r.flush();
    assert.equal(r.add(word('e4', T0)).is, 'new', 'past the bound it is forgotten');
    assert.equal(r.add(word('e5', T0)).is, 'closed');
    const list = r.open([{ id: 'c9', relayedAt: T0 + 9 * MIN }]);
    await r.finish(list, 'leave', 'phone');
    clock.t += KEEP_MS - 1;
    assert.equal(r.add(word('c9', T0 + 9 * MIN)).is, 'repeat');
    clock.t += 2 * MIN + LIMIT + 10 * MIN;
    await r.finish([], 'leave', 'phone');
    assert.equal(r.find('c9', T0 + 9 * MIN), null, 'let go a day on');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

// ---- the waits, the reminders and the prompts ----

// How many waits still ask something of him (the reminders, the files and the counts pass over `sent`).
const buildRoomWaits = w => w.waits().filter(x => x.answer?.state !== 'sent').length;

// Whatever the transcripts can say of it: a command, a tool with no key, an agent's own card.
for (const [name, what, whose] of [['the lead\'s command', {}, null], ['a tool that is no command', { tool: 'Edit' }, null], ['an agent\'s command', { agent: AGENT }, 'Quill']]) {
  run(`a refusal the prompt never took (${name}): the wait is back, with where to look, until its call ends`, async (w, restart) => {
    const at = await w.ask('ozbmq', what);
    w.clock.t += 6 * SEC;
    w.hook();
    w.pass();
    w.clock.t = at + LIMIT;
    await w.refuse('ozbmq', at);
    w.clock.t = at + LIMIT + MIN;
    w.pass();
    assert.equal(buildRoomWaits(w), 0, 'a minute on, the refusal may still be on its way');
    w.clock.t = at + LIMIT + 2 * MIN + SEC;
    w.pass();
    const back = () => { const list = w.waits().filter(x => x.cardSince === at); return list.map(x => [x.run ?? null, x.answer?.how, x.answer?.state]); };
    assert.deepEqual(back(), [[whose, 'refused', 'unsure']]);
    assert.ok(pageWaits(w.waits()).some(x => x.answer?.how === 'refused' && x.answer.state === 'unsure'), 'the page is told');
    assert.deepEqual(w.marks, [], 'no prompt is marked answered');
    assert.deepEqual(pageAnswered(w.here.list(w.needsYou.answered(w.clock.t))), [], 'and it is no answer of his');
    // With no word from any pass it is back too, hours on and after a restart of this server.
    w = await restart();
    await w.hello(NEW);
    w.clock.t += HOUR;
    w.pass();
    assert.deepEqual(back(), [[whose, 'refused', 'unsure']], 'after a restart');
    w.end('ozbmq');
    w.clock.t += MIN;
    w.pass();
    assert.equal(w.waits().filter(x => x.answer).length, 0);
  });
}

run('the wait, its reminder and the hooks\' prompt all end with the card', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t += 6 * SEC;
  w.hook();
  w.pass();
  w.clock.t = at + 10 * MIN;
  w.pass();
  const [wait, ...rest] = w.waits();
  assert.deepEqual([rest.length, wait.refusesAt, pageWaits([wait])[0].refusesAt], [0, at + LIMIT, at + LIMIT]);
  const body = reminderBody([wait], w.clock.t, { card: true });
  assert.equal(body, `${LEAD} has waited ${Math.floor((w.clock.t - wait.since) / MIN)} min on an approval card. It refuses itself at 2:13 am. Answer it in Needs you in JarvisOS.`);
  assert.ok(isReminderPush(body), 'the page still tells it for a reminder');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  // On its way: nothing is asked of him, and nothing is marked answered.
  assert.deepEqual(w.waits().map(x => x.answer), [{ at: at + LIMIT, how: 'refused', state: 'sent' }]);
  assert.deepEqual([w.marks, buildRoomWaits(w)], [[], 0]);
  w.end('ozbmq');
  w.clock.t = at + LIMIT + REFUSED_LOOK_MS;
  w.pass();
  assert.deepEqual(w.waits(), []);
  assert.deepEqual(w.needsYou.view(w.clock.t), []);
  assert.deepEqual(w.here.list(w.needsYou.answered(w.clock.t)), []);
  assert.deepEqual(pageAnswered(w.here.list(w.needsYou.answered(w.clock.t))), [], 'and it is no answer of his');
});

run('an agent\'s card: its wait names the agent and its time, and so does the line', async w => {
  const at = await w.ask('ozbmq', { agent: AGENT });
  w.pass();
  assert.deepEqual(w.waits().map(x => [x.run, x.own, x.refusesAt]), [['Quill', false, at + LIMIT]]);
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.status()).refused[0].run, 'Quill');
  assert.equal(buildRoomWaits(w), 0);
  w.end('ozbmq');
  w.clock.t += REFUSED_LOOK_MS;
  w.pass();
  assert.deepEqual(w.waits(), []);
  assert.deepEqual(w.here.runs(), []);
});

test('the reminder says the time only while it is ahead; a mark that a card refused itself reads back', () => {
  const now = new Date(2026, 11, 14, 13, 5).getTime();
  const wait = { who: LEAD, since: now - 80 * MIN, refusesAt: now + 40 * MIN };
  assert.equal(reminderBody([wait, wait], now, { card: true }), `${LEAD} has waited 1 h 20 min on an approval card. Stopped since 11:45 am. It refuses itself at ${clockOf(now + 40 * MIN)}. 1 more card is waiting too. Answer it in Needs you in JarvisOS.`);
  assert.ok(!reminderBody([{ ...wait, refusesAt: now }], now).includes('refuses'));
  const mark = how => checkAnswer({ card: 'card:ozbmq:5', at: 9, how, tool: 'Bash', run: null }, 10);
  assert.equal(mark('refused').how, 'refused');
  assert.equal(mark('ran'), null);
  assert.equal(KEY, agentKey(AGENT));
});

// ---- Ask me again, Leave it ----

run('Ask me again tells the lead he is here, once, and never that anything is approved', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  w.clock.t = at + 8 * HOUR;
  await w.hello(NEW);
  const cards = [{ id: 'ozbmq', relayedAt: at }];
  assert.deepEqual((await w.again('ask', cards)).json, { ok: true, connected: true });
  const second = await w.again('ask', cards, 'tablet');
  assert.deepEqual([second.status, second.json.over], [409, true]);
  assert.equal((await w.status('tablet')).refused, undefined);
  const mine = w.store.list({ after: 0, limit: 100 }).filter(m => m.from === 'jeff' && m.kind === 'chat');
  assert.equal(mine.length, 1);
  assert.deepEqual([mine[0].text, mine[0].device], [ASK_AGAIN_SAY, 'phone']);
  const [line] = w.lead();
  for (const words of ['[Ask me again. Jeff tapped it', 'ozbmq', 'typed nothing', 'It approves nothing', 'the refusal stands', 'only his answer on that new card is the OK', NOT_AN_OK]) assert.ok(line.includes(words), `${words}\n${line}`);
  assert.ok(line.startsWith('[Ask me again.'), 'one line, and none before it');
  assert.ok(!line.includes(ASK_AGAIN_SAY), 'no words are put in his mouth');
  // It answers no card: the refused one stays refused, and an open one stays open.
  await w.ask('ozbmr');
  assert.equal(w.store.permission('ozbmq').state, 'refused');
  assert.equal(w.store.permission('ozbmr').state, 'open');
});

run('two taps at one moment, on two devices: one message', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  const cards = [{ id: 'ozbmq', relayedAt: at }];
  const got = await Promise.all([w.again('ask', cards), w.again('ask', cards, 'tablet'), w.again('leave', cards, 'tablet')]);
  assert.equal(got.filter(r => r.status === 200).length, 1);
  assert.ok(w.lead().length <= 1);
});

run('Leave it sends nothing; a tap ends only the cards it named; a tap that came too late does nothing', async w => {
  const one = await w.ask('ozbmq');
  w.clock.t += MIN;
  const two = await w.ask('ozbmr');
  w.clock.t = two + LIMIT;
  await w.refuse('ozbmq', one);
  await w.refuse('ozbmr', two);
  const stale = await w.again('ask', [{ id: 'ozbmq', relayedAt: one }], 'phone', { composedAt: w.clock.t - 6 * MIN });
  assert.deepEqual([stale.status, stale.json.stale], [409, true]);
  assert.equal((await w.again('leave', [{ id: 'ozbmq', relayedAt: one }])).status, 200);
  assert.deepEqual((await w.status()).refused.map(r => r.id), ['ozbmr']);
  assert.deepEqual(w.lead(), []);
  assert.equal((await w.again('ask', [{ id: 'ozbmr', relayedAt: one - HOUR }])).status, 409, 'another card of that id');
});

run('the tap needs a paired device and the page\'s own shape', async w => {
  const at = await w.ask('ozbmq');
  w.clock.t = at + LIMIT;
  await w.refuse('ozbmq', at);
  assert.equal((await w.again('ask', [{ id: 'ozbmq', relayedAt: at }], null)).status, 401);
  assert.equal((await w.page('GET', '/api/chat/status', undefined, null)).status, 401, 'nor are the lines read without one');
  for (const [act, cards] of [['allow', [{ id: 'ozbmq', relayedAt: at }]], ['ask', []], ['ask', 'ozbmq'], ['ask', [{ id: 'ozbmq' }]], ['ask', [{ id: '../x', relayedAt: at }]], [undefined, [{ id: 'ozbmq', relayedAt: at }]]]) assert.equal((await w.again(act, cards)).status, 400, JSON.stringify([act, cards]));
  assert.equal((await w.status()).refused.length, 1);
  assert.equal(chatRouteName('POST', '/api/chat/refused'), 'POST /api/chat/refused');
});

test('the line for the lead: many cards, a late one, and a stored one that is not whole', () => {
  const at = T0 + 8 * HOUR, card = i => ({ id: `ozbm${i}`, relayedAt: T0 + i * MIN, refusedAt: T0 + i * MIN + LIMIT });
  const m = (cards, over = {}) => ({ from: 'jeff', kind: 'chat', at, text: ASK_AGAIN_SAY, meta: { ref: askAgainRef(cards) }, ...over });
  assert.match(askAgainNote(m([card(1)])), / If your own call for it came back with a result and not a refusal, it ran: do not make it again, and say so\. If the step is still needed, make the call again now/);
  assert.match(askAgainNote(m([card(1), card(2)])), / If your own call for one of them came back with a result and not a refusal, it ran: do not make it again, and say so\./);
  const many = askAgainNote(m(Array.from({ length: 12 }, (_, i) => card(i))));
  assert.ok(many.includes('12 approval cards that refused themselves') && many.includes('and 2 older') && !many.includes('ozbm1 ('), many);
  assert.ok(leadText(m([card(1)], { meta: { composedAt: at - 40 * MIN, ref: askAgainRef([card(1)]) } }), at).includes(NOT_AN_OK));
  // One that can't be read still goes under a line that approves nothing.
  for (const bad of [{ type: 'refused' }, { type: 'refused', count: 1, cards: [{ id: 'x' }] }, { type: 'refused', count: 0, cards: [card(1)] }]) {
    const odd = m([card(1)], { meta: { ref: bad } });
    assert.equal(askAgainOf(odd), null);
    assert.ok(leadText(odd, at).includes(NOT_AN_OK), leadText(odd, at));
  }
  // His own words with that text, and another sender's: no tap.
  assert.equal(askAgainOf({ from: 'jeff', kind: 'chat', text: ASK_AGAIN_SAY, at }), null);
  assert.equal(askAgainOf(m([card(1)], { from: 'jarvis' })), null);
  assert.equal(askAgainOf(m([card(1)], { text: 'yes, go ahead' })), null);
});

test('server.mjs puts them together as the tests above do', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /chatStore\.setCardRun\(p => answeredHere\.runName\(p\)\);/);
  assert.match(src, /if \(e\?\.type === 'refused-cards'\) needsYou\.settle\(Date\.now\(\)\);/);
});

guardLivePort(test, assert);
