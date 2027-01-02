// The channel's side of the chat (jarvis-os-chat-spec.md, §1.5-1.6): socket API v1,
// served on a Unix socket of its own with its own router. Nothing here is reachable
// over TCP, and no page route is reachable here. The socket has no authority of the
// owner's: it can't make a message "from jeff" and can't answer a permission; both
// come only through the page routes, which need the device cookie.
//
// One client at a time, held by a session token (the 2026-11-11 review, 1): `hello`
// answers a random token, and every other route but `status` takes it in the
// `X-Session-Token` header; a call without the current token gets 409, whatever it
// says its pid is. A hello from another process while the current one's heartbeat
// is under 45 s old is refused with 409 and reported (`onEvent`, kind
// `client-refused`); the holder may say hello again with its token (a reconnect)
// and gets a new one. After the heartbeat has gone stale a hello without the token
// takes over, reported as `client-replaced` (alerted, since a takeover is what a
// hostile local process would do); the old inbound stream, if any, gets one last
// line `{"type":"replaced"}` and its socket closes, and the old token is dead. The
// holder's own re-hello, or a second inbound stream it opens, ends its old stream
// with `{"type":"superseded"}` instead: nobody else took anything.
//
// A clean exit says `POST /v1/bye` (2026-11-11, the channel's end-to-end run): the
// place is free at once, logged and never alerted. A holder whose inbound stream
// has closed (not by this server) and that has then missed a heartbeat is gone too
// (a crash): stale after 20 s instead of 45, so its restart is let in sooner.
//
// Inbound replay pages through everything after `after`, not one page of 100, and
// an ack moves the cursor only as far as this session's streams have actually sent
// (the end-to-end run lost 30 of 130 queued messages to both). An owner's message the
// replay sends more than 5 minutes after it reached the server goes marked late, with
// the send time as its `at` (toInbound, lib/chat-late.mjs leadTimes; board dacb4f5d).
//
// Backpressure (Ultron's third 11-11 re-read): the replay writes one message at a
// time and waits for 'drain' whenever a write says the buffer is full, so a big
// backlog never sits in memory at once. A holder that stops reading (stalled,
// SIGSTOP) still can't make the server buffer without limit: once the stream's
// unsent bytes pass INBOUND_BUFFER_MAX the stream is cut (logged), and the channel
// reconnects from its cursor, since nothing unacked was marked delivered.
//
// A bye followed by a fresh hello is a normal restart: the gap is logged (and
// called quick under 5 s) and a `notice` from `system` goes in the store, "Jarvis's
// channel restarted HH:MM" in the server's local time, so the chat shows it. It is
// never pushed or alerted (no `onEvent`), and the channel's own stream skips it.
//
// The hello after a bye is checked (Ultron's channel-fixes review, finding 1): the
// channel says bye on a signal any same-user process can send, so `verifyRestart(pid)`
// (lib/chat-verify.mjs: alive, running the released channel's server.mjs, under the
// lead's launch) must pass. If it fails, or no verifier was given, the hello is refused
// with 409 and alerted as `client-replaced` (with `unverified` set), and the place stays
// free for the real channel. A bye with no hello after it within 2 minutes is alerted
// once, as `channel-silent` (finding 5). Hellos are handled one at a time, so a check in
// flight can't be raced.
//
// Errors are `{error}` with fixed words: never the text of a message.
import { json, readBody, HttpError } from '../routes.mjs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { publicMessage, lineOf, isOwnerChat, isMessageId, isClientId, isAttachmentId, MAX_TEXT, ATTACHMENT_MAX_BYTES } from './chat-store.mjs';
import { isRoutineMessage } from './routine-chat.mjs';
import { cardLimit, readRefusal } from './refused-cards.mjs';
import { awayLimit } from './night-card.mjs';
import { leadTimes, tapTimes, tappedAtOf } from './chat-late.mjs';
import { leadCopy } from './lead-text.mjs';
import { WAITED_SAY_MS } from './waited-note.mjs';
import { fitCatchUp } from './chat-catchup.mjs';
import { secretShapes } from './secret-shape.mjs';
import { readFile } from 'node:fs/promises';
import { startMatches } from './chat-verify.mjs';
import { BUNDLE_SOURCE, BUNDLE_EVENT, BUNDLE_ACTIONS, BUNDLE_NOS, HOLD_WHYS } from './bundle-text.mjs';

// A bundle ask's body is a few dozen bytes (POST /v1/bundle, below).
export const BUNDLE_BODY_MAX = 1024;
const BUNDLE_FIELDS = new Set(['action', 'event', 'why']);
// Whether an inbound line is a bundle offer: never folded into a summary (below).
export const isBundleLine = ev => ev?.type === 'event' && ev.source === BUNDLE_SOURCE && ev.event === BUNDLE_EVENT;

export const HEARTBEAT_FRESH_MS = 45e3;
export const INBOUND_PING_MS = 15e3;
// The channel's heartbeat comes every 15 s; one missed, with 5 s of slack.
export const HEARTBEAT_MISSED_MS = 20e3;
export const REPLAY_PAGE = 100;
export const SESSION_HEADER = 'x-session-token';
// What a channel names in hello's `capabilities` to be sent events.
export const EVENTS_CAPABILITY = 'events';
// What a channel names in hello's `capabilities` to be sent stop requests (war room
// slice 2, docs/design/2026-11-13-war-room-stop.md): one that doesn't is never sent
// one, and the stop route refuses while it holds the socket (an older channel acks a
// line type it doesn't know, which would swallow the stop: Ultron's L4 for events).
export const STOP_CAPABILITY = 'stop';
// A stop goes down the stream only this soon after the tap: one replayed after a
// channel restart, later than this, is never delivered (marked undelivered instead),
// so a stop can't land on a run started since.
export const STOP_DELIVER_MS = 2 * 60e3;
export const UNDELIVERED = 'undelivered';
// What a stream may hold unsent before it is cut: a stalled holder's ceiling.
export const INBOUND_BUFFER_MAX = 4 * 1024 * 1024;
// A hello this soon after a bye is a quick restart (named in the log line).
export const QUICK_RESTART_MS = 5e3;
// A bye with no hello after it for this long is alerted, once.
export const BYE_SILENCE_MS = 120e3;
// After a bye, the new channel must have started no earlier than this before it.
export const BYE_START_SLACK_MS = 2e3;
const pad2 = n => String(n).padStart(2, '0');
// HH:MM in the server's local time.
export const clockTime = at => { const d = new Date(at); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const restartNotice = at => `Jarvis's channel restarted ${clockTime(at)}`;
const newToken = () => randomBytes(32).toString('base64url');
// The version a hello names, for a log line: the channel writes it, so anything but a
// plain version string (digits, letters, dots, plus and dash, 40 at most) is left out.
export const logVersion = v => (typeof v === 'string' && /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/.test(v) ? `version ${v}` : 'version not given or not plain');
const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};
export const MAX_FILES = 4;
// A reply with four 10 MB files, base64, with room to spare.
const REPLY_BODY_MAX = 4 * ATTACHMENT_MAX_BYTES * 1.4 + 64 * 1024;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// What the history call and the restart catch-up hand the lead of one message. A
// routine's message (the brief, the digest: lib/routine-chat.mjs) is stored as the
// lead's so the page pushes and reads it, but the lead's session never wrote it: here
// it is `system`'s, so the channel shows it as data from outside, never as the lead's
// own earlier words. The owner's text is leadText's, the late note included, the same
// as on the inbound stream (Ultron's M1, board cd4d7dc3).
//
// `sentAt` is when the lead is handed it, given by the restart catch-up only (Ultron's
// 12-15 M1, board a5824874): the catch-up lists owner messages a previous channel acked
// but the lead never answered, so one handed over more than 5 minutes after its Send tap
// (lib/chat-late.mjs leadTimes; its arrival when no tap is known) (a session
// alive but stalled by a login lapse, a usage stop or a hang while its channel kept
// acking) starts with the late note, and an old "C&P" no longer reads as new. The
// history call passes none: it is a record, read as of when each message reached the
// server. `at` stays when it reached the server either way; the note carries both times.
//
// `standing` (lib/findings.mjs) goes with `sentAt`: how the failure a Go ahead was for stands
// as it is handed over (leadText). `came` is cameOf's, for the catch-up alone too.
//
// In the catch-up an owner's message has the stream's three fields as well (wayOf), with `catch-up` first among
// the notes: told again after a restart, it is never a fresh answer. The history has none of them: a message
// there reads as it arrived, so a note missing there would say that nothing had happened on its way.
export const leadMessage = (m, sentAt, standing = null, came = null) => {
  // (`readAfter` is the page's: lib/chat-store.mjs, noteHanded.)
  const { readAfter: _page, ...fields } = publicMessage(m);
  const { text, notes } = leadCopy(m, sentAt, standing, came);
  const out = { ...fields, text, ...(sentAt !== undefined && isOwnerChat(m) ? wayOf(m, ['catch-up', ...notes]) : {}) };
  return isRoutineMessage(m) ? { ...out, from: 'system' } : out;
};
export const historyMessage = m => leadMessage(m);

// What an owner's message says of its way here, in fields beside the text (board 1b2a0e06), so that no program
// has to read it out of the lines in front of his words:
// - `deviceTappedAt` and `serverArrivedAt` (lib/chat-late.mjs, tapTimes: what each may be used for);
// - `serverNotes`: the kind of each line of the server's in front of his words, in order (lib/lead-text.mjs,
//   NOTE_KINDS), `[]` when there is none.
// The text, `at` and `composedAt` are what they were, and a channel that doesn't know the fields leaves them
// out. They make no message count that didn't, and none late or on time.
const wayOf = (m, serverNotes) => ({ ...tapTimes(m), serverNotes });

// What the lead's copy of an owner's message says of its way to him (leadText's `came`; Ultron's H1 and
// H2 on the busy hold, 2026-12-30): the lead's messages written or edited since its tap, which the owner
// had not seen, how many approval cards he allowed since then, and how many of his own follow it right
// away. The first two are for one that was some time on
// its way: held until the lead's turn ended, replayed, in the catch-up, or this long on the network. On a
// message that came straight through nothing is said, since the tap is by the device's clock. One that took
// WAITED_SAY_MS says at least that (waitedNote).
// `restart`: for the catch-up, whose reader may never have heard a no of his: the cards he denied since, too.
export const ON_ITS_WAY_MS = 5e3;
export function cameOf(m, { store, sentAt, waited = false, more = 0, restart = false }) {
  if (!isOwnerChat(m)) return null;
  const tap = tappedAtOf(m);
  const slow = waited || sentAt - tap >= ON_ITS_WAY_MS;
  const wrote = slow ? store.leadWroteSince?.(tap) ?? [] : [];
  const answers = slow ? (store.ownerDidSince?.(tap) ?? []).filter(x => x.kind === 'verdict') : [];
  const count = behavior => answers.filter(x => x.meta?.behavior === behavior).length;
  const allowed = count('allow'), denied = restart ? count('deny') : 0;
  return wrote.length > 0 || allowed > 0 || denied > 0 || more > 0 || sentAt - tap >= WAITED_SAY_MS ? { wrote, more, ...(allowed > 0 ? { allowed } : {}), ...(denied > 0 ? { denied } : {}) } : null;
}

// The owner's chat messages in `list` whose arrival is after `sentAt`: the server's clock
// was set back since they were stored, so their wait can't be measured and none of them
// is marked late (Ultron's L3, board 52301e7b). Counted for a log line.
export function clockBehind(list, sentAt) {
  let count = 0, most = 0;
  for (const m of list) {
    if (m?.from !== 'jeff' || m?.kind !== 'chat' || !Number.isSafeInteger(m?.at) || !Number.isSafeInteger(sentAt) || sentAt >= m.at) continue;
    count += 1;
    most = Math.max(most, m.at - sentAt);
  }
  return { count, most };
}
export const clockBehindLine = (where, { count, most }) =>
  `chat: ${where}: the server's clock reads up to ${Math.ceil(most / 1000)} s before the arrival of ${count} owner message${count === 1 ? '' : 's'}, set back since ${count === 1 ? 'it was' : 'they were'} stored, so no wait can be measured and none is marked late`;

// What goes down the inbound stream: the owner's chat messages, verdicts and events
// (lib/events.mjs). An event goes only when `eventOk(m)` says so at that moment: the
// channel said at hello that it handles events (`capabilities: ["events"]`, Ultron's
// L4: an older channel acks a line type it doesn't know, which would swallow it), the
// kill switch is off, it was not made while the switch was on, it is under 2 h old and
// its alert is still live. One that fails any of these is skipped, failing closed, and
// marked `undelivered` in the store so the page says so (Ultron's L3). Its line carries the template's words and typed fields,
// never an alert key or a label beyond what the words say (README, "Events").
// `sentAt` is when the line goes (the stream passes its clock; left out, the message's
// own `at`), so a chat message that waited in the store is marked late (leadTimes).
// `standing` and `came` as in leadMessage.
export function toInbound(m, { eventOk = () => false, stopOk = () => false, sentAt, standing = null, came = null } = {}) {
  if (m.kind === 'event') {
    if (m.from !== 'system' || !eventOk(m)) return null;
    const ev = m.meta?.event ?? {};
    return { type: 'event', seq: m.seq, id: m.id, at: m.at, source: typeof ev.source === 'string' ? ev.source : 'unknown', event: typeof ev.type === 'string' ? ev.type : 'unknown', text: m.text, count: Number.isInteger(ev.count) ? ev.count : 1, ids: [m.id] };
  }
  // A stop request (lib/agent-stop.mjs): only from the owner's side, only typed fields,
  // never text. The channel builds its own fixed words from them (C1).
  if (m.kind === 'stop') {
    const st = m.meta?.stop;
    if (m.from !== 'jeff' || !isStopMeta(st) || !stopOk(m)) return null;
    return { type: 'stop', seq: m.seq, id: m.id, at: m.at, row: st.row, agent: st.agent, start: st.start };
  }
  // A message that reached the server long after it was written, or that waited in the
  // store long after it reached the server (lib/chat-late.mjs leadTimes), starts with a
  // note saying so (leadText; the restart catch-up gives the same note for both kinds,
  // the history call for the first) and carries `composedAt`, from which the channel
  // (0.4.12 on) puts written= and late="1" in the tag. `at` is the tag's `ts`: when the message reached
  // the server, or, on a line sent more than 5 minutes after that, when the line went.
  // An old message read as new misleads the lead: a late one is never a go. How it came goes in
  // fields of its own as well (wayOf).
  if (m.from === 'jeff' && m.kind === 'chat') {
    const { at, composedAt } = leadTimes(m, sentAt ?? m.at);
    const { text, notes } = leadCopy(m, sentAt ?? m.at, standing, came);
    return { type: 'message', seq: lineOf(m), id: m.id, at, ...(composedAt === null ? {} : { composedAt }), ...wayOf(m, notes), text, replyTo: m.replyTo ?? null, device: m.device ?? null, attachments: (m.attachments ?? []).map(a => ({ id: a.id, name: a.name, type: a.type, bytes: a.bytes })) };
  }
  // A verdict only from the owner's side and naming its request (L8): the store makes
  // them from a device's tap alone, and anything else in the store is never one.
  if (m.kind === 'verdict') {
    const behavior = m.meta?.behavior;
    if (m.from !== 'jeff' || typeof m.meta?.requestId !== 'string' || (behavior !== 'allow' && behavior !== 'deny')) return null;
    return { type: 'verdict', seq: lineOf(m), requestId: m.meta.requestId, behavior, answeredAt: Number.isSafeInteger(m.meta.answeredAt) ? m.meta.answeredAt : null, device: m.device ?? null };
  }
  return null;
}
// The fields a stop carries, each in the one shape the channel accepts.
export const STOP_ROW_RE = /^[a-f0-9]{16}$/;
export const STOP_AGENT_RE = /^[a-z][a-z0-9-]{0,39}$/;
export function isStopMeta(st) {
  return isObject(st) && typeof st.row === 'string' && STOP_ROW_RE.test(st.row) && typeof st.agent === 'string' && STOP_AGENT_RE.test(st.agent) && Number.isSafeInteger(st.start) && st.start > 0;
}
// The name the tests and older callers know.
export const inboundEvent = toInbound;

// The events a replay found waiting, as one line: a single one as itself, several as a
// `summary` whose seq and id are the last one's (so an ack covers them all and seq
// order holds) and whose `ids` name every one, for a reply's replyTo.
export const SUMMARY_LIST_MAX = 10;
export function summaryLine(events) {
  if (events.length === 1) return events[0];
  const last = events[events.length - 1];
  const sources = [...new Set(events.map(e => e.source))];
  const shown = events.slice(0, SUMMARY_LIST_MAX).map(e => e.text);
  const more = events.length - shown.length;
  const text = `${events.length} events while the channel was away: ${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
  return { type: 'event', seq: last.seq, id: last.id, at: last.at, source: sources.length === 1 ? sources[0] : 'mixed', event: 'summary', text, count: events.reduce((n, e) => n + (e.count ?? 1), 0), ids: events.map(e => e.id) };
}

// A gap in milliseconds as signed seconds with three decimals, from integers only
// (-1250 -> "-1.250 s"), for a log line.
export function signedSeconds(ms) {
  const t = Math.trunc(ms);
  const abs = Math.abs(t);
  return `${t < 0 ? '-' : '+'}${Math.floor(abs / 1000)}.${String(abs % 1000).padStart(3, '0')} s`;
}

// `events` (lib/events.mjs) decides whether a stored event may go now; without it no
// event is ever delivered.
// `bundles` is lib/bundle-due.mjs's (Run B, board 2f194102): its `act` answers the
// holder's claim, hold or redo of a bundle offer (POST /v1/bundle, below). Without one
// every ask is answered `stopped`.
export function createSocketRouter({
  store, events = null, now = () => Date.now(), onEvent = () => {}, log = console.log, pingMs = INBOUND_PING_MS, inboundBufferMax = INBOUND_BUFFER_MAX,
  // The approvals gate (lib/approvals.mjs); without one, permission requests are refused.
  approvals = null,
  // How the failure a stored Go ahead was for stands now (lib/findings.mjs, standing).
  standing = null,
  bundles = null,
  // Whether it is night and no paired device is in use (lib/night-card.mjs); without one, never.
  nobodyHere = () => false,
  // Holds the owner's messages while a turn of the lead's own runs (lib/busy-hold.mjs,
  // createBusyHold); without one, each goes as it comes.
  busy = null,
  // Refuses a reply or an edit that is longer than a phone screen (lib/one-screen.mjs); without one, none.
  oneScreen = null,
  verifyRestart = async () => ({ ok: false, reason: 'no verifier' }),
  // Check every hello without the current token, not only after a bye (set once
  // config's chat.channelServer is).
  verifyEveryHello = false,
  byeSilenceMs = BYE_SILENCE_MS,
  setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; },
  clearTimer = t => clearTimeout(t)
}) {
  const eventOk = m => Boolean(events?.deliverable(m, now()));
  // An Allow goes past an OK that waits: the store hands their line numbers round as it writes the Allow.
  if (busy?.staysBehind) store.setStaysBehind(m => busy.staysBehind(m));
  // { pid, version, startedAt, helloAt, lastHeartbeatAt, token, sentSeq, streamClosedAt, events, stops, bundleSent }
  // sentSeq: how far this session's inbound streams have gone (every seq up to it was
  // written to one, or lay at or below the `after` the channel asked from), the most
  // an ack may move the cursor to. streamClosedAt: when its inbound stream closed by
  // itself (the channel's end), null while one is open or none was ever opened.
  let client = null;
  let inbound = null;  // { res, stop }
  let byeAt = null;    // when the last client said bye, until the next hello
  let byePid = null;   // the pid that said it
  let silenceTimer = null;
  let helloLock = Promise.resolve();
  const oneAtATime = fn => { const next = helloLock.then(fn, fn); helloLock = next.catch(() => {}); return next; };
  const fresh = at => {
    if (client === null) return false;
    const age = at - client.lastHeartbeatAt;
    if (age >= HEARTBEAT_FRESH_MS) return false;
    return !(client.streamClosedAt !== null && age >= HEARTBEAT_MISSED_MS);
  };
  // Whether the request carries the current client's token.
  const holds = req => {
    const t = req.headers?.[SESSION_HEADER];
    return client !== null && typeof t === 'string' && t.length > 0 && same(t, client.token);
  };
  const requireHolder = req => {
    if (!client) throw new HttpError(409, 'say hello first');
    if (!holds(req)) throw new HttpError(409, 'not the current channel: say hello again');
  };

  // What leaves this process about the client: never its pid (the 2026-11-11 review).
  const status = () => {
    const at = now();
    return { channelConnected: fresh(at), lastHeartbeatAt: client?.lastHeartbeatAt ?? null, helloAt: client?.helloAt ?? null, version: client?.version ?? null, streaming: inbound !== null };
  };

  // Whether the lead hears over this socket now, and since when (GET /api/health,
  // lib/channel-health.mjs; NEXT §190). Stricter than `channelConnected`, which stays true
  // for a channel that still beats with no stream open: the owner's messages go down the
  // stream, so without one he hears nothing. A process that dies has its stream closed by
  // the system and reads false at once; one that hangs with it open reads false
  // HEARTBEAT_FRESH_MS (45 s) after its last heartbeat. `noteHearing` runs wherever that can
  // change; a heartbeat running out is no event, so it is dated back to when it did.
  let hearing = { on: false, since: now() };
  const noteHearing = () => {
    const at = now();
    if (hearing.on && client !== null && at - client.lastHeartbeatAt >= HEARTBEAT_FRESH_MS) hearing = { on: false, since: client.lastHeartbeatAt + HEARTBEAT_FRESH_MS };
    const on = inbound !== null && fresh(at);
    if (on !== hearing.on) hearing = { on, since: at };
  };
  const channelLine = () => {
    noteHearing();
    return { connected: hearing.on, since: hearing.since, version: hearing.on ? client.version : null };
  };

  function endInbound(reason) {
    if (!inbound) return;
    const old = inbound;
    inbound = null;
    old.stop();
    try { old.res.write(JSON.stringify({ type: reason }) + '\n'); } catch { /* gone */ }
    try { old.res.end(); } catch { /* gone */ }
  }

  async function handler(req, res) {
    const url = new URL(req.url, 'http://unix');
    const path = url.pathname;
    try {
      if (req.method === 'POST' && path === '/v1/hello') {
        const body = await readBody(req);
        if (!isObject(body)) throw new HttpError(400, 'the body must be an object');
        return await oneAtATime(() => hello(req, res, body));
      }
      return await rest(req, res, url, path);
    } catch (err) {
      return fail(res, path, err);
    }
  }

  function fail(res, path, err) {
    const code = err instanceof HttpError ? err.status : 500;
    if (code === 500) console.error('chat socket error', path, err);
    if (res.headersSent) return res.end();
    return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) });
  }

  async function hello(req, res, body) {
    {
      {
        const pid = Number.isInteger(body.pid) ? body.pid : null;
        const at = now();
        const holder = holds(req);
        if (client && !holder && fresh(at)) {
          onEvent({ kind: 'client-refused', pid, current: client.pid });
          throw new HttpError(409, 'another channel is connected and its heartbeat is fresh');
        }
        // After a bye the place is free, and whoever says hello must prove to be the
        // released channel under the lead's launch, started since the bye and not the
        // process that said it; with verifyEveryHello, every hello without the token is
        // checked the same way (less the start time). Anything less is refused and alerted.
        const afterBye = !client && byeAt !== null;
        // ps's start for the pid, when the verifier ran (undefined: it did not).
        let psStart;
        if (!holder && (afterBye || verifyEveryHello)) {
          let verdict;
          if (afterBye && pid !== null && pid === byePid) verdict = { ok: false, reason: 'the pid that said bye' };
          else {
            try { verdict = await verifyRestart(pid, { notBefore: afterBye ? byeAt - BYE_START_SLACK_MS : null }); } catch { verdict = { ok: false, reason: 'the check failed' }; }
          }
          if (!verdict?.ok) {
            const reason = verdict?.reason ?? 'the check failed';
            log(`chat: a hello${afterBye ? ' after the bye' : ''} was refused: ${reason} (pid ${pid})`);
            onEvent({ kind: 'client-replaced', pid, previous: null, staleFor: 0, unverified: reason });
            throw new HttpError(409, 'a hello must come from the released channel; this one could not be verified');
          }
          psStart = Number.isFinite(verdict.startedAt) ? verdict.startedAt : null;
        }
        if (client && !holder) {
          const staleFor = at - client.lastHeartbeatAt;
          log(`chat: the channel was replaced after a stale heartbeat (pid ${client.pid} to ${pid}, ${Math.round(staleFor / 1000)} s stale)`);
          onEvent({ kind: 'client-replaced', pid, previous: client.pid, staleFor });
        } else if (client) {
          log('chat: the channel said hello again');
        }
        // startedAt is the channel process's start in epoch milliseconds (kept, not served).
        // `capabilities`: what this channel handles beyond messages and verdicts; only
        // `events` means anything yet. Absent or malformed, it handles none.
        const events = Array.isArray(body.capabilities) && body.capabilities.includes(EVENTS_CAPABILITY);
        const stops = Array.isArray(body.capabilities) && body.capabilities.includes(STOP_CAPABILITY);
        // bundleSent: the ids of the bundle offers this session's streams wrote (Run B,
        // Ultron's 12-16 L1); a hello again from the holder, proven by its token, keeps them.
        const bundleSent = holder && client ? client.bundleSent : new Set();
        // eventLines: the event lines written and not acked yet (noteLine, below), kept the same way.
        const eventLines = holder && client ? client.eventLines : [];
        noteHearing();
        client = { pid, version: typeof body.version === 'string' ? body.version.slice(0, 40) : null, startedAt: Number.isFinite(body.startedAt) ? body.startedAt : null, helloAt: at, lastHeartbeatAt: at, token: newToken(), sentSeq: store.deliveredSeq, streamClosedAt: null, events, stops, bundleSent, eventLines };
        const { token } = client;
        endInbound(holder ? 'superseded' : 'replaced');
        noteHearing();
        // A new channel process: the requests the old one relayed can't be answered
        // through this one (L7). The holder's own re-hello keeps them. A hello without
        // this server's token may also be the same process meeting a restarted server:
        // the store then puts back the cards the last server had open for that process
        // (its pid and start time; board ee0bd552), held until a sessions pass judges them.
        if (!holder) {
          if (typeof store.channelHello === 'function') {
            // The hello's start time is its own word: a restart's cards come back for it only
            // when ps's start for the verified pid agrees (lib/chat-verify.mjs, startMatches;
            // board 88c1d4ec, Ultron's L5). A hello the verifier did not check brings none.
            // (A hello that names no start has the store's own words.)
            const unproven = !Number.isSafeInteger(client.startedAt) ? null
              : psStart === undefined ? 'the channel\'s start could not be checked (chat.channelServer is not set)'
                : !startMatches(client.startedAt, psStart) ? 'the start time in the channel\'s hello is not its process\'s (ps)' : null;
            // For the log only: by how much the two starts differ (board 5ae1e2c6, Ultron's L4
            // on jos/card-lows). The store keeps its fixed words.
            const gap = unproven === null || psStart === undefined ? null
              : psStart === null ? 'ps gave no start' : `the hello's start minus ps's: ${signedSeconds(client.startedAt - psStart)}`;
            const back = store.channelHello({ pid, startedAt: client.startedAt, unproven });
            if (back?.restored > 0) log(`chat: ${back.restored} permission card${back.restored === 1 ? '' : 's'} from before the restart held for the sessions pass (the same channel process said hello, pid ${pid})`);
            if (back?.dropped > 0) log(`chat: ${back.dropped} permission card${back.dropped === 1 ? '' : 's'} from before the restart not put back (${back.why ?? 'no reason given'}${gap !== null && back.why === unproven ? `; ${gap}` : ''})`);
          } else store.newPermissionSession?.();
        }
        // How long the channel holds a relayed request before it forgets it (board
        // 94b380fd): the page answers for that long, less a minute, at most 12 hours;
        // a channel that doesn't say (0.4.10 and older) gets the old 10 minutes.
        store.noteChannelAlive?.(at);
        // From 0.4.16 it can be the limit after which the channel refuses the card itself (NEXT §180).
        const refuses = cardLimit(body.version, body.permHoldMs);
        const before = store.cardLimit ?? null;
        // The shorter limit for a card that comes at night with nobody here (lib/night-card.mjs).
        const away = awayLimit(body.awayHoldMs, refuses);
        const awayBefore = store.awayLimit ?? null;
        const windowMs = store.setPermissionHold?.(body.permHoldMs, { refuses, away });
        if (refuses !== before) log(refuses === null ? 'chat: the channel no longer refuses a card that nobody answers' : `chat: the channel refuses a card that nobody answers within ${Math.round(refuses / 60e3)} min`);
        if (away !== awayBefore) log(away === null ? 'chat: the channel has no shorter limit for a night card any more' : `chat: at night, with no device in use, the channel refuses one within ${away / 60e3} min`);
        if (approvals && Number.isFinite(windowMs)) log(`chat: the page can answer a permission request for ${Math.round(windowMs / 60e3)} min (${Number.isSafeInteger(body.permHoldMs) && body.permHoldMs > 0 ? 'the channel holds one that long, less a minute' : 'the channel does not say how long it holds one'})`);
        // What the channel says its permission relay does (off, deny or allow); one
        // that doesn't say counts as unknown, and the page then offers Deny only.
        const relay = approvals?.noteChannelRelay?.(body.relay) ?? null;
        if (relay !== null && approvals.serverMode?.() !== 'off') log(`chat: the channel's permission relay is ${relay}`);
        // Whether it runs under its test switch (channel 0.4.6 says; an older one
        // sends nothing): one that does is offered Deny only, and reported.
        approvals?.noteChannelTest?.(body.test);
        // A hello with no word on its test switch is a channel older than 0.4.6. It is
        // still treated as not in test mode (Allow stays possible), so each one is
        // logged: the log shows whether any older channel still says hello before
        // the server stops trusting the silence (board 762bb28d).
        if (approvals && body.test === undefined) log(`chat: the channel's hello has no test field (a channel older than 0.4.6, ${logVersion(body.version)}, pid ${pid ?? 'not given'}): treated as not in test mode, so Allow is not capped for it`);
        if (silenceTimer !== null) { clearTimer(silenceTimer); silenceTimer = null; }
        if (byeAt !== null) {
          // A bye, then a fresh hello: a restart. Logged and noted in the chat, never pushed.
          const gap = Math.max(0, at - byeAt);
          byeAt = null;
          log(`chat: the channel is back ${(gap / 1000).toFixed(1)} s after its bye${gap < QUICK_RESTART_MS ? ' (a quick restart, under 5 s)' : ''}`);
          try {
            await store.append({ from: 'system', kind: 'notice', text: restartNotice(at), meta: { event: 'channel-restarted', gapMs: gap } });
          } catch (err) { log(`chat: the restart notice was not recorded (${err?.message ?? err})`); }
        }
        return json(res, 200, { cursor: store.deliveredSeq, epoch: store.epoch, seq: store.seq, token });
      }
    }
  }

  async function rest(req, res, url, path) {
    {
      // lastAnswerAt: when the lead last wrote to the owner (no card counts), or null. The jarvis repo's watch reads it by this name.
      if (req.method === 'GET' && path === '/v1/status') return json(res, 200, { ...status(), seq: store.seq, epoch: store.epoch, deliveredSeq: store.deliveredSeq, lastAnswerAt: store.lastAnswerAt() });
      // Everything from here on is the current client's alone.
      requireHolder(req);
      // Any request from the holder shows its channel is alive (heartbeats come every 15 s).
      store.noteChannelAlive?.(now());
      if (req.method === 'POST' && path === '/v1/bye') {
        // A clean exit (stdin EOF): the place is free now, not in 45 s. Logged, not alerted.
        noteHearing();
        byePid = client.pid;
        client = null;
        byeAt = now();
        endInbound('bye');
        noteHearing();
        log('chat: the channel said bye');
        // Its session has ended, and the requests it relayed with it: their cards end.
        store.newPermissionSession?.();
        // No hello within 2 minutes: the lead's session has lost the chat. Alerted once.
        if (silenceTimer !== null) clearTimer(silenceTimer);
        const since = byeAt;
        silenceTimer = setTimer(() => {
          silenceTimer = null;
          if (client === null && byeAt === since) {
            log(`chat: no hello in ${Math.round(byeSilenceMs / 1000)} s since the channel's bye`);
            onEvent({ kind: 'channel-silent', after: byeSilenceMs });
          }
        }, byeSilenceMs);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'POST' && path === '/v1/heartbeat') {
        noteHearing();
        client.lastHeartbeatAt = now();
        noteHearing();
        // A heartbeat may carry the relay mode too, so a flag removed while the
        // channel runs reaches the page within one beat. One without it changes nothing.
        let beat = null;
        try { beat = await readBody(req); } catch { beat = null; }
        if (isObject(beat) && 'relay' in beat) approvals?.noteChannelRelay?.(beat.relay);
        return json(res, 200, { ok: true, openPermissions: store.openPermissions().length });
      }
      if (req.method === 'GET' && path === '/v1/inbound') {
        const asked = Number.parseInt(url.searchParams.get('after') ?? '', 10);
        // A stream the holder already has is its own: superseded, not replaced.
        endInbound('superseded');
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
        const session = client;
        session.streamClosedAt = null;
        let closed = false;
        let timer = null;
        let unsubscribe = () => {};
        let wake = null;  // ends a replay's wait for 'drain'
        let live = null;  // where a live message goes: straight out, or behind the lead's turn (below)
        const stop = () => { closed = true; clearInterval(timer); unsubscribe(); live?.stop?.(); wake?.(); };
        const entry = { res, stop };
        inbound = entry;
        noteHearing();
        // The holder stopped reading: cut the stream rather than buffer without limit.
        const cut = () => {
          const unsent = res.writableLength;
          if (inbound === entry) inbound = null;
          noteHearing();
          stop();
          log(`chat: the inbound stream was cut with ${unsent} bytes unsent (the cap is ${inboundBufferMax}): the channel is not reading; it reconnects from its cursor`);
          res.destroy();
        };
        // false when the buffer is full (wait for 'drain' before more) or the stream is gone.
        // `wrote` runs only when the line went into the stream and the stream was not cut.
        const send = (ev, wrote = null) => {
          if (closed) return false;
          let ok;
          try { ok = res.write(JSON.stringify(ev) + '\n'); } catch { return false; }
          if (res.writableLength > inboundBufferMax) { cut(); return false; }
          wrote?.();
          return ok;
        };
        const drained = () => new Promise(resolve => {
          if (closed) return resolve();
          const go = () => { res.off('drain', go); wake = null; resolve(); };
          wake = go;
          res.on('drain', go);
        });
        // `after` is the channel's word that it has everything up to it; past the
        // store's last seq it can claim nothing.
        let done = Math.min(Number.isInteger(asked) && asked >= 0 ? asked : store.deliveredSeq, store.seq);
        if (done > session.sentSeq) session.sentSeq = done;
        // Each message once, in seq order: what this stream has gone past is skipped.
        // While the stream catches up (the replay, and what arrived during it), events
        // wait in `gathered` and go as one summary line just before the next other
        // line, or at the end of the catch-up, so seq order holds on the wire.
        let catchingUp = true;
        let gathered = [];
        // Which events a written line told of, and under which id, for the ack to record
        // (store.noteTold; board 72f95f18). An event written again goes by its newest line.
        const noteLine = line => {
          for (const l of session.eventLines) l.ids = l.ids.filter(id => !line.ids.includes(id));
          session.eventLines.push({ seq: line.seq, as: line.id, ids: [...line.ids], n: line.count });
        };
        const sendEvent = line => send(line, () => noteLine(line));
        const flushGathered = () => {
          if (gathered.length === 0) return true;
          const line = summaryLine(gathered);
          gathered = [];
          return sendEvent(line);
        };
        const sessionEventOk = x => session.events === true && eventOk(x);
        const sessionStopOk = x => session.stops === true && now() - x.at <= STOP_DELIVER_MS;
        // An event or a stop this stream passes over unsent: marked so the page shows it (never
        // an owner's chat or a lead's message; never one already `off`).
        const skipped = m => {
          const ours = (m.kind === 'event' && m.from === 'system') || (m.kind === 'stop' && m.from === 'jeff');
          if (!ours || m.state === 'off' || m.state === UNDELIVERED) return;
          store.setState?.(m.id, UNDELIVERED)?.catch?.(err => log(`chat: an event's undelivered mark failed (${err?.message ?? err})`));
        };
        // Once per stream, the first owner message it sends with an arrival after the
        // clock (Ultron's L3): a clock set back hides a wait from leadTimes.
        let toldBehind = false;
        // (`waited`, `more`: lib/busy-hold.mjs, for one of his that was held until now. All that a
        // replay finds goes in one go.)
        const deliver = (m, { waited = catchingUp, more = catchingUp ? store.ownerAfter?.(lineOf(m)) ?? 0 : 0 } = {}) => {
          if (lineOf(m) <= done) return true;
          done = lineOf(m);
          const sentAt = now();
          const came = busy ? cameOf(m, { store, sentAt, waited, more }) : null;
          if (busy) store.noteHanded?.(m.id);
          if (!toldBehind) {
            const behind = clockBehind([m], sentAt);
            if (behind.count) { toldBehind = true; log(clockBehindLine('the inbound stream (logged once per stream)', behind)); }
          }
          const ev = toInbound(m, { eventOk: sessionEventOk, stopOk: sessionStopOk, sentAt, standing, came });
          if (!ev) skipped(m);
          let ok = true;
          // A bundle offer is never folded into a summary (Run B, spec section 3): a
          // summary carries only its last event's id and the name `summary`, and a claim
          // names one offer's own event. It goes as its own line, after whatever was
          // gathered before it, so seq order holds. Only a written offer line can be
          // claimed (Ultron's 12-16 L1): sentSeq also moves past lines a stream skips.
          if (ev?.type === 'event' && catchingUp && !isBundleLine(ev)) gathered.push(ev);
          else if (ev?.type === 'event' && !isBundleLine(ev)) { ok = flushGathered(); ok = sendEvent(ev) && ok; }
          else if (ev) { ok = flushGathered(); ok = send(ev, isBundleLine(ev) ? () => session.bundleSent.add(m.id) : null) && ok; }
          if (done > session.sentSeq) session.sentSeq = done;
          if (ev?.type === 'message' && catchingUp) live?.caughtUp?.(m);
          return ok;
        };
        // Until a held message has gone, nothing behind it does and `done` stays in front of it, so no
        // ack can pass it; a stream that ends with one waiting leaves it to the next one's replay.
        live = busy?.open({
          since: Number.isFinite(session.startedAt) ? Math.min(session.startedAt, session.helloAt) : null,
          goes: m => toInbound(m, { eventOk: sessionEventOk, stopOk: sessionStopOk }) !== null,
          deliver
        }) ?? { push: m => deliver(m) };
        req.on('close', () => {
          if (inbound !== entry) return;
          inbound = null;
          noteHearing();
          stop();
          // The channel's end closed it: if heartbeats stop too, the process is gone.
          // (After a bye or a new hello, `session` is no longer the client: harmless.)
          session.streamClosedAt = now();
        });
        // Live messages are listened for before the replay starts and held until it
        // ends, so none falls between the two; the seq check drops the overlap.
        let held = [];
        unsubscribe = store.subscribe(event => {
          if (event.type !== 'message') return;
          if (held) held.push(event.message);
          else live.push(event.message);
        });
        // The whole backlog, a page at a time, until the store has nothing after it,
        // waiting for 'drain' whenever the buffer fills.
        for (;;) {
          const page = store.afterLine(done, REPLAY_PAGE);
          if (page.length === 0) break;
          for (const m of page) {
            if (closed) return undefined;
            if (!deliver(m)) await drained();
          }
        }
        if (closed) return undefined;
        const waiting = held;
        held = null;
        for (const m of waiting) deliver(m);
        catchingUp = false;
        if (!flushGathered() && !closed) await drained();
        if (closed) return undefined;
        timer = setInterval(() => send({ type: 'ping' }), pingMs);
        return undefined;
      }
      if (req.method === 'POST' && path === '/v1/ack') {
        const body = await readBody(req);
        if (!isObject(body) || !Number.isInteger(body.seq)) throw new HttpError(400, 'seq must be an integer');
        // An ack carries the epoch of the stream its line came from (spec §1.5,
        // 2026-11-11, required since the review's point 8): one from a store that has
        // since been reset moves nothing.
        if (body.epoch === undefined || body.epoch === null) throw new HttpError(400, 'epoch is required: the one hello gave');
        if (String(body.epoch) !== String(store.epoch)) throw new HttpError(409, 'that epoch is not current: the store was reset since; say hello again');
        // Only as far as this session's streams have sent: a seq never written to the
        // channel is never marked delivered, whatever the ack says.
        const upTo = Math.min(body.seq, client.sentSeq);
        if (upTo < body.seq) log(`chat: an ack for seq ${body.seq} moved the cursor only to ${upTo}, as far as was sent`);
        const holder = client;
        const deliveredSeq = await store.ack(upTo);
        // When the channel took each event, and in which line. Never costs the ack.
        const taken = holder.eventLines.filter(l => l.seq <= upTo);
        holder.eventLines = holder.eventLines.filter(l => l.seq > upTo);
        for (const l of taken) {
          try { await store.noteTold?.(l.ids, { as: l.as, n: l.n }); } catch (err) { log(`chat: when an event was told was not recorded (${err?.code ?? err?.name ?? 'error'})`); }
        }
        return json(res, 200, { deliveredSeq, epoch: store.epoch });
      }
      if (req.method === 'GET' && path === '/v1/unanswered') {
        // The restart catch-up: the newest that fit the channel's room, never none when
        // any are open, and a note when older ones were left out (lib/chat-catchup.mjs).
        // Each owner message as of now: one handed over more than 5 minutes after its Send
        // tap (or, with no tap known, its arrival) carries the late note first (leadMessage;
        // Ultron's 12-15 M1 and L2), and the left-out note goes after it (withLeftOut).
        const at = now();
        const list = store.unanswered();
        const behind = clockBehind(list.filter(m => lineOf(m) <= store.deliveredSeq), at);
        if (behind.count) log(clockBehindLine('the restart catch-up', behind));
        // Numbered by its line, as the cursor is: the channel leaves out what lies behind that too.
        return json(res, 200, fitCatchUp(list.map(m => leadMessage({ ...m, seq: lineOf(m) }, at, standing, busy ? cameOf(m, { store, sentAt: at, waited: true, restart: true }) : null)), { upTo: store.deliveredSeq }));
      }
      if (req.method === 'POST' && path === '/v1/reply') {
        const body = await readBody(req, REPLY_BODY_MAX);
        if (!isObject(body)) throw new HttpError(400, 'the body must be an object');
        if (!isClientId(body.clientId)) throw new HttpError(400, 'clientId must be an id of at most 80 characters');
        const had = store.byClientId(body.clientId);
        if (had) return json(res, 200, { id: had.id, seq: had.seq, duplicate: true });
        if (typeof body.text !== 'string' || body.text.length > MAX_TEXT) throw new HttpError(400, `text must be a string of at most ${MAX_TEXT} characters`);
        if (body.replyTo !== undefined && body.replyTo !== null && !isMessageId(body.replyTo)) throw new HttpError(400, 'replyTo must be a message id');
        const shapes = secretShapes(body.text);
        if (shapes.length) throw new HttpError(400, `the text looks like it holds ${shapes.join(', ')}; it was not sent`);
        const files = body.files === undefined || body.files === null ? [] : body.files;
        if (!Array.isArray(files) || files.length > MAX_FILES) throw new HttpError(400, `files must be a list of at most ${MAX_FILES}`);
        // Before any file of it is stored.
        const long = await oneScreen?.reply(body);
        if (long) throw new HttpError(400, long);
        const attachments = [];
        let m;
        try {
          for (const f of files) {
            if (!isObject(f) || typeof f.data !== 'string') throw new HttpError(400, 'each file is { name, type, data } with data in base64');
            let data;
            try { data = Buffer.from(f.data, 'base64'); } catch { throw new HttpError(400, 'a file\'s data is not base64'); }
            // The store's own no has a status. Anything else is a write that failed (a full disk, say): a 500, after
            // which the channel keeps the reply and says it again. A 4xx is final there.
            try { attachments.push(await store.putAttachment({ name: f.name, type: f.type, data, video: true })); } catch (err) { throw err.status ? new HttpError(err.status, err.message) : err; }
          }
          m = await store.append({ from: 'jarvis', kind: 'chat', text: body.text, replyTo: body.replyTo ?? null, clientId: body.clientId, attachments });
        } catch (err) {
          // It comes again with all its files (from channel 0.4.18 on every few seconds, before that at its next
          // hello or reply): none of these may stay, or they fill the disk.
          for (const a of attachments) await store.removeAttachment(a.id);
          throw err;
        }
        oneScreen?.sent(m.text);
        return json(res, 200, { id: m.id, seq: m.seq });
      }
      if (req.method === 'POST' && path === '/v1/edit') {
        const body = await readBody(req);
        if (!isObject(body) || !isMessageId(body.id)) throw new HttpError(400, 'id must be a message id');
        const shapes = secretShapes(body.text);
        if (shapes.length) throw new HttpError(400, `the text looks like it holds ${shapes.join(', ')}; it was not sent`);
        const long = await oneScreen?.edit(body);
        if (long) throw new HttpError(400, long);
        const r = await store.edit(body.id, body.text);
        if (!r.ok) throw new HttpError(r.status, r.error);
        return json(res, 200, { id: r.message.id, seq: r.message.seq });
      }
      if (req.method === 'GET' && path === '/v1/history') {
        const before = url.searchParams.get('before');
        const limit = Number.parseInt(url.searchParams.get('limit') ?? '20', 10);
        if (before !== null && !isMessageId(before)) throw new HttpError(400, 'before must be a message id');
        const list = before === null ? store.list({ before: null, after: Math.max(0, store.seq - (Number.isInteger(limit) ? Math.min(100, Math.max(1, limit)) : 20)), limit }) : store.list({ before, limit });
        return json(res, 200, { messages: list.map(historyMessage) });
      }
      const att = /^\/v1\/attachment\/([a-f0-9]{32})$/.exec(path);
      if (req.method === 'GET' && att) {
        const a = store.attachment(att[1]);
        if (!a) throw new HttpError(404, 'no such attachment');
        let data;
        try { data = await readFile(a.path); } catch { throw new HttpError(410, 'the file is gone'); }
        res.writeHead(200, { 'Content-Type': a.type, 'Content-Length': data.length, 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'attachment' });
        return res.end(data);
      }
      // A bundle offer's claim, hold or redo (Run B, board 2f194102; Ultron's 12-16
      // ruling 1: over this socket, never a TCP route). Behind requireHolder like every
      // route here. The body is `{ action, event, why? }` and nothing else: `action` one
      // of BUNDLE_ACTIONS, `event` the message id of a `bundle-due` line this session was
      // sent, `why` one of HOLD_WHYS, with `hold` only. The answer is lib/bundle-due.mjs's
      // fixed words: `{ ok: true, item, owner, redo }` to a claim or a redo, `{ ok: true,
      // held: true }` to a hold, or `{ ok: false, why }`. A yes is possible only for an
      // event whose line this session's streams wrote (`bundleSent`, handed over as `sent`
      // with the ask); the bundle module decides everything else. A body in any other
      // shape is a 400 and never reaches it.
      if (req.method === 'POST' && path === '/v1/bundle') {
        const body = await readBody(req, BUNDLE_BODY_MAX);
        if (!isObject(body)) throw new HttpError(400, 'the body must be an object');
        for (const k of Object.keys(body)) if (!BUNDLE_FIELDS.has(k)) throw new HttpError(400, 'the body may hold only action, event and why');
        if (!BUNDLE_ACTIONS.includes(body.action)) throw new HttpError(400, 'action must be claim, hold or redo');
        if (!isMessageId(body.event)) throw new HttpError(400, 'event must be a message id');
        if (body.action === 'hold' ? !HOLD_WHYS.includes(body.why) : body.why !== undefined) throw new HttpError(400, 'why goes with hold only, and must be gate, staged-branch, model or owner-mismatch');
        // The body's read gave way to other requests: still the holder, or nothing is asked.
        requireHolder(req);
        if (!bundles) return json(res, 200, { ok: false, why: 'stopped' });
        const answer = await bundles.act({ action: body.action, event: body.event, why: body.action === 'hold' ? body.why : null, sent: client.bundleSent.has(body.event) });
        // Only the fixed shapes leave this process, whatever the module handed back. A
        // hold's yes names nothing, so no hold answer can be read as a start (Ultron's
        // 12-16 M1): a run starts only on the yes to a claim or a redo.
        if (answer?.ok === true && body.action === 'hold') return json(res, 200, { ok: true, held: true });
        if (answer?.ok === true && typeof answer.item === 'string' && typeof answer.owner === 'string') return json(res, 200, { ok: true, item: answer.item, owner: answer.owner, redo: answer.redo === true });
        return json(res, 200, { ok: false, why: BUNDLE_NOS.includes(answer?.why) ? answer.why : 'stopped' });
      }
      if (req.method === 'POST' && path === '/v1/permission-request') {
        // Approvals off (config, or the kill file): refused, which the channel takes as
        // final, so the prompt stays in the terminal and Discord only.
        if (!approvals || approvals.mode() === 'off') throw new HttpError(403, 'approvals are off on this server');
        const body = await readBody(req, 512 * 1024);
        if (!isObject(body)) throw new HttpError(400, 'the body must be an object');
        let p;
        try {
          p = await store.openPermission(
            { requestId: body.requestId, tool: body.tool, description: body.description, inputPreview: body.inputPreview, relayedAt: body.relayedAt ?? null, cut: body.cut === true },
            { assess: q => approvals.assess(q), nobodyHere: () => holds(req) && nobodyHere() }
          );
        } catch (err) { throw new HttpError(400, err.message); }
        // A request from before a restart, posted again (lib/chat-store.mjs): the held card,
        // still waiting for the sessions pass, or the card the pass already showed again;
        // no new card either way, so no event.
        if (p.state === 'held') log(`chat: the channel posted again a permission request held from before the restart (${p.requestId}); it waits for the sessions pass`);
        else if (p.state === 'restored') log(`chat: the channel posted again a permission request from before the restart (${p.requestId}); its card is already shown again`);
        else {
          approvals.noteOpenCount?.(store.openPermissions().length);
          onEvent({ kind: 'permission-opened', requestId: p.requestId, tool: p.tool, state: p.state });
        }
        // `away` only for a channel whose last hello had the second number; any other gets the
        // answer it always got. True means: this card has that shorter limit, from `relayedAt`. An
        // answer that can't have reached the channel leaves the card the ordinary one, here too.
        const { away } = p;
        if (away === true) {
          log(`chat: card ${p.requestId} came with no device in use at night: the channel refuses it after ${p.refuses / 60e3} min`);
          if (res.destroyed) store.awayUntold(p);
          else res.once('close', () => { if (!res.writableFinished) store.awayUntold(p); });
        }
        return json(res, 200, { requestId: p.requestId, state: p.state, openedAt: p.openedAt, ...(store.awayLimit ? { away: away === true } : {}) });
      }
      // The channel refused a card because nobody answered it in its limit (channel 0.4.16; the
      // contract is in the README, "A card that refuses itself"). Also taken while approvals are
      // off: the card was relayed before. 200 for an id not known here, one closed already and a
      // repeat; 503 when it could not be written, since the channel then says it again.
      if (req.method === 'POST' && path === '/v1/permission-refused') {
        const read = readRefusal(await readBody(req, 4096), now());
        if (!read.ok) throw new HttpError(400, read.error);
        requireHolder(req);
        const { is, saved } = await store.refusePermission(read.word);
        if (is === 'new') {
          log(`chat: the channel refused card ${read.word.id}: ${read.word.unanswered ? `no answer in ${Math.round(read.word.limitMs / 60e3)} min` : 'it gave no reason this server knows'}${read.word.restored ? ' (relayed by the channel process before this one)' : ''}`);
          approvals?.noteOpenCount?.(store.openPermissions().length);
        } else if (is === 'closed') log(`chat: the channel refused card ${read.word.id}, which was closed here as answered somewhere else: no line for it`);
        if (!saved) throw new HttpError(503, 'it could not be written; say it again');
        return json(res, 200, { ok: true });
      }
      return json(res, 404, { error: 'not found' });
    }
  }

  // Whether a stop can go now: a fresh channel that said at hello it takes stops.
  const stopsOk = () => fresh(now()) && client?.stops === true;
  // The owner's messages that wait for the lead's turn to end, for the page (their ids), and who hears
  // when that changes.
  const held = () => busy?.held() ?? [];
  const onHeld = fn => busy?.subscribe(fn);
  return { handler, status, channelLine, stopsOk, held, onHeld, isAttachmentId };
}
