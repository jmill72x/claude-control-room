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
//   1af20f3c). So is one with another exit code, or whose last run that ended is another by
//   launchd's count, whatever its `since`: a job's `since` is its log's time, and a run can end
//   without writing there (board 2863300e; compareFailure). That holds for a job red for its
//   log's age too, whatever its new run's exit was (board 66075dc2). A job whose `since` alone
//   moved is `earlier` too, but marked `maybe`: another job may have written to a log they
//   share, and the same count is no proof of the same run (it begins again when a job is loaded
//   again). His last finding stays on the card, marked as being about an earlier run, with when
//   that was. It takes words, and never a Go ahead, whose proposal was for that run,
//   not even when the reply came after the newer failure, since nothing says which he meant.
// - Look again (board d6cc41df) is the way out of that: a job that fails every few minutes
//   would otherwise never offer a Go ahead. Such a card has a button that asks the lead for a
//   new finding. It is a chat message with no words of the page's (`meta.finding.again`), and
//   carries the failure the server reads at that tap (`was`); the line he gets names that one.
//   His reply to that message is a finding about that failure, compared as the event's own is
//   (compareFailure), so it has a Go ahead for as long as no newer one is known, and is
//   `earlier` from the next one on. The exit code alone keeps nothing alive. The newest
//   reply is shown, to whichever of the two it was. One Look again waits at a time, the
//   next is AGAIN_GAP_MS later, or AGAIN_SAME_MS while the failure is still the same one.
// - A job can fail once more before the owner has read that reply. Then, and only for a reply
//   to a Look again, the card offers "Go ahead if it still fits" (`check`): the line tells the
//   lead to look at the newest failure first and to do the proposal only if it has the same
//   cause and still fits. Nothing here judges that; his own look does. Not past CHECK_MAX_MS
//   after that Look again, nor when the newest run's exit code is another one, or none.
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
// - A Go ahead can wait for the lead's channel, so the failure it was for is stored with it
//   (`was`) and compared again as it is handed to him (standing): the line then says that the
//   job has run again, may have, or reads as OK, or that this can't be told.
// - It is never a verdict. The line the lead reads (findingNote) says it covers only the
//   proposal shown, and that each safety step (answers.mjs, SAFETY_STEPS) keeps its own ask.
// - A finding may quote a log, so it goes to paired devices only (lib/findings-routes.mjs),
//   never in /api/dashboard, and the page draws it as text with hidden characters shown.
import { candidatesFromAlerts, keyHash, EVENT_TTL_MS } from './events.mjs';
import { PI_TOKENS, piReads, serviceAlertKey } from './health.mjs';
import { isAckKey } from './acks.mjs';
import { isRoutineMessage } from './routine-chat.mjs';
import { findingOf, findingPrint, proposalLines, isMessageId, PRINT } from './finding-note.mjs';

export const FINDINGS_PATH = '/api/findings';
export const FINDING_CHANGED = 'What Jarvis found changed. Read it again.';
export const FINDING_OVER = 'This failure is over, so nothing was sent.';
export const FINDING_GONE_AHEAD = 'Go ahead was already given for this.';
export const FINDING_ASKED = 'Jarvis was asked to look again a moment ago.';
// How long after one Look again the card offers the next: once another failure is known, and
// while it is still the one he was asked about.
export const AGAIN_GAP_MS = 5 * 60e3;
export const AGAIN_SAME_MS = 60 * 60e3;
// How long after a Look again his reply to it takes a Go ahead that has him check first.
export const CHECK_MAX_MS = 24 * 3600e3;
const NO_NUMBER = 'JarvisOS has no run number for this job, so Jarvis can\'t be asked to look again. Type to him instead';
const NO_CHECK = {
  old: 'Jarvis was asked to look over 24 hours ago, so there is no Go ahead on his answer',
  code: 'the newest failure has another exit code, or none, so there is no Go ahead on this finding'
};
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
const BODY_KEYS = new Set(['key', 'shown', 'go', 'again', 'check']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = v => (Number.isSafeInteger(v) ? v : null);
// How a failure's last run ended: launchd's own code, 0 for a clean one and null for a signal,
// where it was read, else the exit code alone, which has neither (lib/alerts.mjs, lastExit).
const codeOf = f => (f.lastExit === undefined ? f.exit : f.lastExit);

// The failure an alert raises now against the one the lead was told of (`was`: { since, exit,
// failedRun }, each null when not known; `eventAt` when his event was made):
//   'other'   the job has run again since (its last run that ended has another number), or its
//             exit code is another: not the same failure;
//   'moved'   it may be another. The start differs: for a job that is its log's time, so it may be
//             another job's line in a shared log, or this one loaded again and failing at the same
//             count. Or the count is another, and says that no run has ended since it was loaded
//             (0), or that it isn't loaded (health.mjs, NOT_LOADED): somebody loaded or unloaded it
//             since, which is no new failure, and may be just what his finding was about;
//   'unread'  its run number, its exit code or its start was known then and is not now, whatever
//             the other two say: one failed reading of launchd is no word that it is the same;
//   'same'    nothing says it is another one.
export function compareFailure(was, alert, eventAt) {
  const differs = (a, b) => a !== null && b !== null && a !== b;
  const run = whole(alert.failedRun);
  const counted = differs(whole(was.failedRun), run);
  if ((counted && run > 0) || differs(whole(was.exit), whole(alert.exit))) return 'other';
  if (counted) return 'moved';
  const gone = (a, b) => a !== null && b === null;
  if (gone(whole(was.failedRun), run) || gone(whole(was.exit), whole(alert.exit))) return 'unread';
  const since = Number.isFinite(alert.since) ? alert.since : null;
  if (since === null) return was.since === null ? 'same' : 'unread';
  return (was.since !== null ? Math.abs(since - was.since) > SAME_RUN_MS : since > eventAt + SAME_RUN_MS) ? 'moved' : 'same';
}

// What the panels say now of the job or service a finding is about, by its alert key's hash:
// 'ok' (it reads as working), 'bad' (anything else they say of it), or null when they can't
// say: its panel is not current, or doesn't list it. A job is 'ok' only by job-status's
// verdict (the overlay's `lastRunAt`): without it launchd's exit code alone would clear a
// job that failed for its log's age. And only when its last run that ended did so with 0:
// job-status also gives OK for a job with no exit code, which was loaded again, or whose newest
// run a signal ended, and that says nothing of the failure (board 66075dc2): null. And only
// when that run is another than `run`, the failure's own (its `failedRun`): an overdue job reads
// as OK again the moment its next run writes to the log, while the exit code is still the old
// run's. Any other number above 0 is a newer run, a lower one after a fresh load. With either
// number not known it can't be told (board d6cc41df): null.
export function subjectReads(snapshot, source, job, run = null) {
  const list = (panel, pick) => (panel?.status === 'ok' && Array.isArray(pick(panel.data)) ? pick(panel.data) : []);
  if (source === 'launchd') {
    const c = list(snapshot?.crons, d => d).find(x => typeof x?.label === 'string' && keyHash(`cron:launchd:${x.label}`) === job);
    if (!c) return null;
    if (c.state !== 'ok' || c.ok !== true) return 'bad';
    const newer = whole(run) !== null && whole(c.endedRun) > 0 && c.endedRun !== run;
    return Object.hasOwn(c, 'lastRunAt') && c.lastExit === 0 && newer ? 'ok' : null;
  }
  const services = list(snapshot?.health, d => d?.services).filter(x => typeof x?.key === 'string');
  // The Pi's key ends in the fault it told of, which may be another than it has now.
  for (const x of services.filter(x => x.kind === 'pi')) {
    const fault = Object.keys(PI_TOKENS).find(f => keyHash(serviceAlertKey({ key: x.key, fault: f })) === job);
    if (fault) return piReads(x, fault);
  }
  const s = services.find(x => x.kind !== 'pi' && keyHash(`service:${x.key}`) === job);
  return !s ? null : s.state === 'up' || s.state === 'running' ? 'ok' : 'bad';
}

// `store` is the chat store, `events` lib/events.mjs's ({ known, killed }), `alerts` the
// alerts raised now (lib/alerts.mjs), `names` what candidatesFromAlerts needs to name a job
// (a function: `{ jobNames, serviceNames, excludeKeys }`), `online` whether the lead's
// channel is connected, `reads(source, job, run)` subjectReads' answer now.
export function createFindings({ store, events, alerts, names = () => ({}), online = () => true, reads = () => null, now = () => Date.now() }) {
  const newestEvent = new Map();  // alert key hash -> its newest event
  const newestReply = new Map();  // event or Look again id -> the lead's newest reply to it
  const looks = new Map();        // event id -> the Look agains sent from its card, by id
  const failures = [];            // every event that tells of failures this covers
  const sent = new Map();         // finding print -> { last, go }: what the owner sent about it
  const sending = new Set();      // prints with a Go ahead, and alert keys with a Look again, between the check and the write
  const later = (map, k, m) => { if (!(map.get(k)?.seq > m.seq)) map.set(k, m); };
  const note = m => {
    if (m?.kind === 'event' && m.from === 'system') {
      for (const h of Array.isArray(m.meta?.event?.keys) ? m.meta.event.keys : []) if (typeof h === 'string') later(newestEvent, h, m);
      if (SOURCES.has(m.meta?.event?.source)) failures.push(m);
    } else if (m?.from === 'jarvis' && m.kind === 'chat' && isMessageId(m.replyTo) && !isRoutineMessage(m)) {
      const to = store.get(m.replyTo);
      if (to?.kind === 'event' || findingOf(to)?.again) later(newestReply, m.replyTo, m);
    } else {
      const f = findingOf(m);
      if (!f) return;
      if (f.again) {
        looks.set(f.event, (looks.get(f.event) ?? new Map()).set(m.id, m));
        return;
      }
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

  const failureOf = alert => ({ since: Number.isFinite(alert.since) ? alert.since : null, exit: whole(alert.exit), failedRun: whole(alert.failedRun), ...(alert.lastExit === undefined ? {} : { lastExit: whole(alert.lastExit) }) });

  // The newest Look again sent from this card, as the card needs it: `next` is when it may
  // offer another, null while this one still waits for the lead's channel.
  function lookOf(m, alert) {
    const same = ['same', 'unread'].includes(compareFailure(findingOf(m).was, alert, m.at));
    const queued = m.state === 'queued';
    return { at: m.at, queued, answered: newestReply.has(m.id), next: queued ? null : m.at + (same ? AGAIN_SAME_MS : AGAIN_GAP_MS) };
  }

  // One raised alert, as its card needs it, or null for a kind this does not cover. `tie`, for
  // this file only (list drops it), is the failure its finding is about.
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
    let { r, n } = answered(m);
    let tie = { ...known, at: m.at }, asked = null;
    // This job's Look agains: the newest reply of all counts, and one to a Look again is about
    // the failure that one named.
    const mine = [...(looks.get(m.id)?.values() ?? [])].filter(a => findingOf(a).job === keyHash(key));
    for (const a of mine) {
      const x = newestReply.get(a.id);
      if (x && !(r?.seq > x.seq)) { r = x; n = 1; asked = a.id; tie = { ...findingOf(a).was, at: a.at }; }
    }
    const last = mine.reduce((l, a) => (l?.seq > a.seq ? l : a), null);
    // Told of it in this same red spell, at an earlier run. `maybe`: a job, and nothing proves
    // that it ran again.
    const is = compareFailure(tie, alert, tie.at);
    const newer = is === 'other' || is === 'moved';
    const latest = failureOf(alert);
    // For a reply to a Look again that was overtaken: 'ok', or why it takes no Go ahead with a
    // check (NO_CHECK). Its tie has a run number, so launchd was read, and a code missing on
    // one side is a run that ended otherwise: a clean run and one a signal ended differ too
    // (codeOf; board 09a94313).
    const check = !newer || asked === null ? null : at - tie.at > CHECK_MAX_MS ? 'old' : codeOf(tie) !== codeOf(latest) ? 'code' : 'ok';
    // A Look again names a job's run by its number, or each later silent failure would read as
    // the one he was asked about: none is offered while the number can't be read. `noNumber`:
    // there was none for the failure he was told of either, so waiting for one is no use.
    const noLook = newer && alert.kind === 'cron' && latest.failedRun === null;
    const noNumber = noLook && whole(tie.failedRun) === null;
    return {
      ...(is === 'unread' ? { unread: true } : {}), ...(check === null ? {} : { check }), ...(noLook ? { noLook } : {}), ...(noNumber ? { noNumber } : {}),
      ...base, ...t, ...(asked === null ? {} : { at: tie.at, exact: true, asked }), state: newer ? 'earlier' : 'told', ...(is === 'moved' && alert.kind === 'cron' ? { maybe: true } : {}), failedAt: tie.since, event: m.id, name: c.subject ?? null, others: n - 1,
      reply: r && typeof r.text === 'string' && r.text.trim() !== '' ? { id: r.id, at: r.at, text: r.text, editedAt: r.editedAt ?? null, files: (r.attachments ?? []).length } : null,
      look: last === null ? null : lookOf(last, alert), tie
    };
  }

  const publicSent = m => ({ at: m.at, text: typeof m.text === 'string' && m.text.trim() !== '' ? m.text : null, state: m.state === 'queued' ? 'queued' : 'delivered', device: typeof m.device === 'string' ? m.device : null });
  const wasTold = v => v !== null && (v.state === 'told' || v.state === 'earlier');
  // What he sent about this finding, as this failure's own or as an earlier one's: a Go ahead
  // given before the job failed again still shows.
  const prints = v => ['told', 'earlier'].map(state => findingPrint({ ...v, state }));
  const withSent = ({ tie, ...v }) => {
    void tie;
    if (!wasTold(v)) return v;
    const all = prints(v).map(p => sent.get(p)).filter(Boolean);
    const go = all.find(s => s.go)?.go ?? null;
    const last = all.reduce((l, s) => (l?.seq > s.last.seq ? l : s.last), null);
    return { ...v, go: go ? publicSent(go) : null, said: last !== null && last !== go ? publicSent(last) : null };
  };
  // Why a finding takes no Go ahead whatever its words, or null.
  const noGo = (v, at) => {
    if (v.state === 'earlier') return `what Jarvis found ${v.maybe ? 'may be' : 'is'} about an earlier failure, so there is no Go ahead`;
    if (v.unread && !(v.since === null && v.failedAt !== null)) return 'which run failed can\'t be read right now, so there is no Go ahead';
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
    if (!isObject(body) || Object.keys(body).some(k => !BODY_KEYS.has(k))) return bad('finding must be { key, shown } with an optional go, check or again');
    if (!isAckKey(body.key)) return bad('finding.key must be an alert\'s key');
    if (typeof body.shown !== 'string' || !PRINT.test(body.shown)) return bad('finding.shown must be the hash of what the card showed');
    for (const k of ['go', 'check', 'again']) if (body[k] !== undefined && typeof body[k] !== 'boolean') return bad(`finding.${k} must be true or false`);
    const go = body.go === true, check = body.check === true, again = body.again === true;
    if ((check && !go) || (again && go)) return bad('finding.check goes with go, and finding.again without');
    const at = now();
    const alert = alerts().find(a => a?.key === body.key) ?? null;
    if (alert === null) return { ok: false, status: 409, body: { error: FINDING_OVER, over: true } };
    const v = view(alert, at);
    if (!wasTold(v) || findingPrint(v) !== body.shown) return { ok: false, status: 409, body: { error: FINDING_CHANGED, changed: true } };
    if (go && (v.reply === null || proposalLines(v.reply.text) === null)) return bad('there is no proposal in three lines to go ahead with');
    // With a check first, only on a reply to a Look again that a newer failure overtook.
    if (check && !v.check) return bad('there is no newer failure to check this finding against');
    if (check && v.check !== 'ok') return bad(NO_CHECK[v.check]);
    const why = go && !check ? noGo(v, at) : null;
    if (why !== null) return bad(why);
    // A reply has one Go ahead, of either kind, before or after a newer failure.
    const own = prints(v);
    if (go && own.some(p => sending.has(p) || sent.get(p)?.go)) return { ok: false, status: 409, body: { error: FINDING_GONE_AHEAD, answered: true } };
    if (again) {
      if (v.state !== 'earlier') return bad('what Jarvis found is about this failure, so there is nothing to look at again');
      if (v.noNumber) return bad(NO_NUMBER);
      if (v.noLook) return bad('which run failed can\'t be read right now, so Jarvis can\'t be asked to look again yet');
      if (sending.has(body.key) || (v.look !== null && (v.look.next === null || at < v.look.next))) return { ok: false, status: 409, body: { error: FINDING_ASKED, asked: true } };
    }
    const mark = go ? body.shown : again ? body.key : null;
    if (mark !== null) sending.add(mark);
    // The failure this is for, to compare again as the lead is handed it (standing). A Go ahead's
    // is its finding's, and for each thing that lacks (a ledger entry from before it was kept, or
    // not known then) the alert's now, which is what the card showed. A Look again's, and that of a
    // Go ahead that asks for a check first, is the newest one, the alert's.
    const latest = failureOf(alert);
    const was = again || check ? latest : go ? { since: v.tie.since ?? latest.since, exit: v.tie.exit ?? latest.exit, failedRun: v.tie.failedRun ?? latest.failedRun } : null;
    return {
      ok: true, release: () => { if (mark !== null) sending.delete(mark); },
      finding: {
        job: keyHash(body.key), name: v.name, event: v.event, reply: v.reply?.id ?? null, shown: body.shown, go, failures: v.asked ? 1 : answered(store.get(v.event)).failed,
        ...(v.state === 'earlier' ? { earlier: true } : {}), ...(v.maybe ? { maybe: true } : {}), ...(again ? { again } : {}), ...(check ? { check } : {}),
        ...((again || check) && alert.kind === 'service' ? { service: true } : {}), ...(v.asked && v.reply ? { asked: v.asked } : {}), ...(was ? { was } : {})
      }
    };
  }

  // How the failure a stored Go ahead or Look again was for stands, as the message is handed to the lead:
  // { is, service }, or null when it still is that failure, for any other message, and for a Go
  // ahead stored before `was` was kept. `is` is 'earlier', 'maybe', 'over' or 'unknown'
  // (finding-note.mjs has their words). 'over' only when its panel reads the subject as
  // working (a job: after a newer run that ended with 0): just after a start no alert is raised
  // because nothing has been read. A service's
  // start is when this server first saw it down, so another one is only a 'maybe'.
  function standing(m) {
    const f = findingOf(m);
    if (!(f?.go || f?.again) || f.was === null) return null;
    const event = store.get(f.event);
    const source = event?.meta?.event?.source;
    if (!SOURCES.has(source)) return null;
    const as = is => ({ is, service: source === 'service' });
    const read = reads(source, f.job, f.was.failedRun);
    const alert = alerts().find(a => typeof a?.key === 'string' && keyHash(a.key) === f.job) ?? null;
    if (read === null || alert === null) return as(read === 'ok' ? 'over' : 'unknown');
    // A failure with no start of its own is dated by when it was read: at the tap for one read
    // then, at the Look again a Go ahead's finding answered, else when the event was made.
    const readAt = f.again || f.check ? m.at : f.asked ? store.get(f.asked)?.at ?? event.at : event.at;
    const is = compareFailure(f.was, alert, readAt);
    return is === 'same' ? null : as({ other: 'earlier', moved: 'maybe', unread: 'unknown' }[is]);
  }

  return { list, take, standing };
}
