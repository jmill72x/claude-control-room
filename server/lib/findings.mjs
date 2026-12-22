// What the lead found about a failure, on its card in Needs you (board 72f95f18, 2026-12-22).
// A failed job's card used to say "Failed" and offer Acknowledge, while the lead, who had
// been told of it, wrote what he found somewhere in Chat. Now the card says when he was told,
// shows his reply, and takes a Go ahead or the owner's own words.
//
// The server writes the events and the lead writes the findings; this file only joins them.
// An event stores a hash of its alert's key (lib/events.mjs, keyHash), and the lead's reply
// names the event (`replyTo`). Failed launchd jobs and services that are down only: the
// lead's own session, and a job that reports in from elsewhere, make no event.
//
// What holds:
// - One failure, one finding. An event older than when the events' ledger took the alert's
//   key is about a time before a recovery, and is not shown.
// - The lead isn't told anew while a job stays red (the events' own dedupe), nor when it
//   recovered and failed again between two of the notifier's passes, which reads as one red
//   spell. So the ledger keeps when the failure he was told of began, and an alert whose
//   `since` is another one (SAME_RUN_MS) is a newer failure: state `earlier` (board
//   1af20f3c). His last finding stays on the card, marked as being about an earlier run, with
//   when that was. It takes words, and never a Go ahead, whose proposal was for that run,
//   not even when the reply came after the newer failure, since nothing says which he meant.
// - `earlier` is part of what is hashed (findingText), so a tap made while the card still
//   called the finding this failure's own is refused as changed.
// - With no `since` (a job whose last run is not known) nothing says which run a finding was
//   about, so the card says it may be an earlier one, and the Go ahead ends 24 hours after he
//   was told (UNDATED_GO_MS). When the failure he was told of had a known start and the alert
//   has none now (job-status gave no answer), there is no Go ahead until it is known again:
//   an `earlier` finding would otherwise get its button back for that minute.
// - "Told" is the channel's own ack (store.noteTold), not the event being stored. An event
//   that waits, was never delivered, was held back, or was not made because events are off is
//   each said as what it is, and none of them offers a Go ahead.
// - After a restart several events reach the lead as one line under the last one's id. His
//   reply then names only that one, so the others look for a reply to the line, and the card
//   says that the reply may be about another failure.
// - The proposal is the reply's third line, which starts with "Would do:" (proposalLines):
//   what broke, what he checked, what he would do. A reply in any other shape is shown whole,
//   with no Go ahead, since nobody could say what it would cover.
// - Go ahead is a chat message with `meta.finding`, through the chat's own send. It carries
//   the sha256 of the reply as the card showed it (findingText). The server makes the hash
//   again from the store at that moment, and refuses when the reply was edited or replaced,
//   or the alert is over. One Go ahead per reply; words can be sent any number of times.
// - It is never a verdict. The line the lead reads (findingNote) says it covers only the
//   proposal shown, and that each safety step (answers.mjs, SAFETY_STEPS) keeps its own ask.
// - A finding may quote a log, so it goes to paired devices only (lib/findings-routes.mjs),
//   never in /api/dashboard, and the page draws it as text with hidden characters shown.
import { candidatesFromAlerts, keyHash, EVENT_TTL_MS } from './events.mjs';
import { isAckKey } from './acks.mjs';
import { isRoutineMessage } from './routine-chat.mjs';
import { findingOf, findingPrint, proposalLines, isMessageId, PRINT } from './finding-note.mjs';

export const FINDINGS_PATH = '/api/findings';
export const FINDING_CHANGED = 'What Jarvis found changed. Read it again.';
export const FINDING_OVER = 'This failure is over, so nothing was sent.';
export const FINDING_GONE_AHEAD = 'Go ahead was already given for this.';
// The sources this covers: a failed launchd job and a service that is down.
const SOURCES = new Set(['launchd', 'service']);
// An event may be this much older than its key in the events' ledger: one alert among
// several of a pass is noted just after its event is stored.
const NOTED_SLACK_MS = 60e3;
// Two times this close are one failure's start. A job's is read from its log's age in
// hundredths of an hour, so two readings of one run differ by up to 37 seconds (a service's
// don't differ). Far under the 5 minutes an acknowledgement allows (lib/acks.mjs): too wide
// here offers a Go ahead for another run, too narrow only takes one away. The page has the
// same number, held to this one by a test.
export const SAME_RUN_MS = 60e3;
// How long after the lead was told a failure with no known start takes a Go ahead.
export const UNDATED_GO_MS = 24 * 3600e3;
const BODY_KEYS = new Set(['key', 'shown', 'go']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// `store` is the chat store, `events` lib/events.mjs's ({ known, killed }), `alerts` the
// alerts raised now (lib/alerts.mjs), `names` what candidatesFromAlerts needs to name a job
// (a function: `{ jobNames, serviceNames, excludeKeys }`), `online` whether the lead's
// channel is connected.
export function createFindings({ store, events, alerts, names = () => ({}), online = () => true, now = () => Date.now() }) {
  const newestEvent = new Map();  // alert key hash -> its newest event
  const newestReply = new Map();  // event id -> the lead's newest reply to it
  const failures = [];            // every event that tells of failures this covers
  const sent = new Map();         // finding print -> { last, go }: what the owner sent about it
  const sending = new Set();      // prints with a Go ahead between its check and its write
  const later = (map, k, m) => { if (!(map.get(k)?.seq > m.seq)) map.set(k, m); };
  const note = m => {
    if (m?.kind === 'event' && m.from === 'system') {
      for (const h of Array.isArray(m.meta?.event?.keys) ? m.meta.event.keys : []) if (typeof h === 'string') later(newestEvent, h, m);
      if (SOURCES.has(m.meta?.event?.source)) failures.push(m);
    } else if (m?.from === 'jarvis' && m.kind === 'chat' && isMessageId(m.replyTo) && !isRoutineMessage(m)) {
      if (store.get(m.replyTo)?.kind === 'event') later(newestReply, m.replyTo, m);
    } else {
      const f = findingOf(m);
      if (!f) return;
      const s = sent.get(f.shown) ?? { last: null, go: null };
      if (!(s.last?.seq > m.seq)) s.last = m;
      if (f.go) s.go = m;
      sent.set(f.shown, s);
    }
  };
  for (const m of store.newest(store.size)) note(m);
  store.subscribe(e => { if (e?.type === 'message') note(e.message); });

  // Where telling the lead of one event stands.
  function told(m, at) {
    if (m.told) return { state: 'told', at: m.told.at, exact: true };
    if (m.state === 'undelivered' || m.state === 'off') return { state: 'undelivered' };
    // Acked before the server kept the time: he has it, some time after it was made.
    if (m.seq <= store.deliveredSeq) return { state: 'told', at: m.at, exact: false };
    if (at - m.at >= EVENT_TTL_MS) return { state: 'undelivered' };
    return events.killed() ? { state: 'off' } : { state: 'waiting' };
  }

  // The lead's newest reply about one event, to it by its own id or else to the line that
  // carried it with others. `shared`: the reply (or the one still to come) stands for all the
  // line held. `n` is how many things that was, `failed` how many of them were failures.
  const countOf = m => (Number.isSafeInteger(m.meta?.event?.count) && m.meta.event.count > 0 ? m.meta.event.count : 1);
  function answered(m) {
    const line = m.told?.as ?? m.id;
    const own = newestReply.get(m.id) ?? null;
    if (own && line !== m.id) return { r: own, n: countOf(m), failed: countOf(m) };
    const failed = failures.reduce((n, e) => n + (e !== m && e.told?.as === line ? countOf(e) : 0), countOf(m));
    return { r: own ?? newestReply.get(line) ?? null, n: Math.max(m.told?.n ?? 1, countOf(m)), failed };
  }

  // One raised alert, as its card needs it, or null for a kind this does not cover.
  function view(alert, at) {
    const key = alert?.key;
    if (!isAckKey(key) || (alert.kind !== 'cron' && alert.kind !== 'service') || key.startsWith('service:session:')) return null;
    const since = Number.isFinite(alert.since) ? alert.since : null;
    const c = candidatesFromAlerts([alert], { ...names(), now: at }).find(x => SOURCES.has(x.source)) ?? null;
    const base = { key, since, event: null, reply: null };
    if (c === null) return { ...base, state: 'never' };
    const known = events.known(key);
    const m = newestEvent.get(keyHash(key)) ?? null;
    // Not in the ledger: the notifier has not looked since this was raised, so whatever event
    // there is tells of a time before a recovery.
    if (known === null) return { ...base, state: events.killed() ? 'off' : 'soon' };
    // Nor is one from before the ledger took the key: this failure's own was held back.
    if (m === null || m.at < known.at - NOTED_SLACK_MS) return { ...base, state: events.killed() ? 'off' : 'held' };
    const t = told(m, at);
    if (t.state !== 'told') return { ...base, ...t };
    // Told of it in this same red spell, at an earlier run: another start than the one he was
    // told of, or, when that one was not known, a start after the event was made.
    const newer = since !== null && (known.since !== null ? Math.abs(since - known.since) > SAME_RUN_MS : since > m.at + SAME_RUN_MS);
    const { r, n } = answered(m);
    return {
      ...base, ...t, state: newer ? 'earlier' : 'told', failedAt: known.since, event: m.id, name: c.subject ?? null, others: n - 1,
      reply: r && typeof r.text === 'string' && r.text.trim() !== '' ? { id: r.id, at: r.at, text: r.text, editedAt: r.editedAt ?? null, files: (r.attachments ?? []).length } : null
    };
  }

  const publicSent = m => ({ at: m.at, text: typeof m.text === 'string' && m.text.trim() !== '' ? m.text : null, state: m.state === 'queued' ? 'queued' : 'delivered', device: typeof m.device === 'string' ? m.device : null });
  const wasTold = v => v !== null && (v.state === 'told' || v.state === 'earlier');
  // What he sent about this finding, as this failure's own or as an earlier one's: a Go ahead
  // given before the job failed again still shows.
  const withSent = v => {
    if (!wasTold(v)) return v;
    const all = ['told', 'earlier'].map(state => sent.get(findingPrint({ ...v, state }))).filter(Boolean);
    const go = all.find(s => s.go)?.go ?? null;
    const last = all.reduce((l, s) => (l?.seq > s.last.seq ? l : s.last), null);
    return { ...v, go: go ? publicSent(go) : null, said: last !== null && last !== go ? publicSent(last) : null };
  };
  // Why a finding takes no Go ahead whatever its words, or null.
  const noGo = (v, at) => {
    if (v.state === 'earlier') return 'what Jarvis found is about an earlier failure, so there is no Go ahead';
    if (v.since !== null) return null;
    if (v.failedAt !== null) return 'when this failed can\'t be read right now, so there is no Go ahead';
    return at - v.at >= UNDATED_GO_MS ? 'Jarvis was told over 24 hours ago, and when this failed is not known, so there is no Go ahead' : null;
  };

  // Every covered alert raised now, for GET /api/findings.
  function list() {
    const at = now();
    return { findings: alerts().map(a => view(a, at)).filter(Boolean).map(withSent), online: online() === true };
  }

  // A send's `finding`, checked against the alerts and the reply as they are now. Refused:
  // `{ ok: false, status, body }`, and nothing may be stored. Taken: `{ ok: true, finding,
  // release }`; `finding` goes in the message's meta, and `release()` is called once the
  // message is stored or the send ended some other way.
  function take(body) {
    const bad = error => ({ ok: false, status: 400, body: { error } });
    if (!isObject(body) || Object.keys(body).some(k => !BODY_KEYS.has(k))) return bad('finding must be { key, shown } with an optional go');
    if (!isAckKey(body.key)) return bad('finding.key must be an alert\'s key');
    if (typeof body.shown !== 'string' || !PRINT.test(body.shown)) return bad('finding.shown must be the hash of what the card showed');
    if (body.go !== undefined && typeof body.go !== 'boolean') return bad('finding.go must be true or false');
    const go = body.go === true;
    const at = now();
    const alert = alerts().find(a => a?.key === body.key) ?? null;
    if (alert === null) return { ok: false, status: 409, body: { error: FINDING_OVER, over: true } };
    const v = view(alert, at);
    if (!wasTold(v) || findingPrint(v) !== body.shown) return { ok: false, status: 409, body: { error: FINDING_CHANGED, changed: true } };
    if (go && (v.reply === null || proposalLines(v.reply.text) === null)) return bad('there is no proposal in three lines to go ahead with');
    const why = go ? noGo(v, at) : null;
    if (why !== null) return bad(why);
    if (go && (sending.has(body.shown) || sent.get(body.shown)?.go)) return { ok: false, status: 409, body: { error: FINDING_GONE_AHEAD, answered: true } };
    if (go) sending.add(body.shown);
    return { ok: true, finding: { job: keyHash(body.key), name: v.name, event: v.event, reply: v.reply?.id ?? null, shown: body.shown, go, failures: answered(store.get(v.event)).failed, ...(v.state === 'earlier' ? { earlier: true } : {}) }, release: () => { if (go) sending.delete(body.shown); } };
  }

  return { list, take };
}
