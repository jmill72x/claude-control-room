import { RECOVER_LINE } from './recover-command.mjs';
import { KIND as LIMIT_STEP, ruleFor, rings, keyParts, resetLabels, NO_RESET_KEEP_MS } from './limit-warnings.mjs';
import { NTFY } from './ntfy-note.mjs';
import { SERVICE_DOWN_ALERT_MS } from './alerts.mjs';
import { piHeldKeys, piOverKeys } from './health.mjs';
import { GATE_KIND, GATE_WORDS, NOT_READ_KEY } from './usage-gate.mjs';

// Each entry's ntfy title (lib/ntfy-note.mjs): ntfy gets that title in fixed words and
// nothing of the message, whatever the kind (board 704e981b). The rules below decide
// what #pepper gets.
const DISCLOSED_NTFY = { limit: NTFY.limit, projection: NTFY.limit, credits: NTFY.credits, board: NTFY.board };
const COUNTED_NTFY = { cron: NTFY.jobs, service: NTFY.services, 'needs-you': NTFY.waiting, other: NTFY.other };

// What may leave this machine, and what may not.
//
// The ntfy topic is the only access control on the free tier — anyone who knows
// it can read it — and the body transits a third party. So redaction is decided
// per SOURCE, not per message: usage figures are the user's own and go out in
// full, but cron identifiers come from launchd and include jobs belonging to a
// private repo. Those never leave; a count is enough to know whether to look.
// An ALLOWLIST, deliberately. A denylist would send full text for any kind that
// is missing, misspelled, or added later by someone who has not read this — so
// the failure mode of a future mistake would be disclosure to a third party.
// Anything not named here is counted, never quoted. The board's alert is built
// from two numbers alone (lib/alerts.mjs), so its percent can go out as written.
const DISCLOSED_KINDS = new Set(['limit', 'projection', 'credits', 'board']);
// The usage panel read but holding the idle wake-up (lib/usage-gate.mjs): a kind of its
// own, said by its key alone (board 01c73164, Ultron's low of 12-03). The message is
// GATE_WORDS' for the key, never the alert's text, and an alert of this kind with any
// other key is counted like any other, so no later alert can quote panel text through it.
const isGateAlert = a => a.kind === GATE_KIND && Object.hasOwn(GATE_WORDS, a.key);
// The keys an alert says it covers (a board size step's lower steps): text keys only.
const coversOf = a => (Array.isArray(a?.covers) ? a.covers : []).filter(k => typeof k === 'string' && k);

// How a count of each counted kind is said: "1 job failed", "2 services are
// down". Any other kind is an item that needs attention. Each kind goes out as
// its own message, so a new failure of one kind doesn't repeat the others.
const COUNT_WORDS = {
  cron: n => `${n} job${n === 1 ? '' : 's'} failed`,
  service: n => `${n} service${n === 1 ? ' is' : 's are'} down`,
  'needs-you': n => `${n} session${n === 1 ? ' is' : 's are'} waiting on you`
};
// The lead's session (a `session` service: lib/health.mjs) down for five minutes.
export const LEAD_DOWN_WORDS = 'Jarvis is not running (down for 5 minutes).';
const isLeadDown = a => a.kind === 'service' && a.key.startsWith('service:session:');
const anyOther = n => `${n} item${n === 1 ? '' : 's'} need${n === 1 ? 's' : ''} attention`;

// `sessionPush` says which of the session's lines ring a device (lib/limit-warnings.mjs,
// sessionPushOf); not given, all of them. `night`: whether it is night (lib/night.mjs). Sessions that
// only sit idle (`idle`, lib/needs-you.mjs) then go out at low priority, which makes no sound
// (lib/quiet-night.mjs); with one prompt among them the message sounds as by day.
export function pushableFrom(alerts, { sessionPush = 'all', night = false } = {}) {
  // `ownPush` (the Pi's fault, lib/alerts.mjs): what watches it pages by itself.
  const keyed = (alerts ?? []).filter(a => typeof a?.key === 'string' && a.key && a.ownPush !== true);
  const out = [];

  for (const a of keyed.filter(a => DISCLOSED_KINDS.has(a.kind))) {
    // A limit with warning steps of its own (lib/limit-warnings.mjs) is told by
    // those, not by the alert bar's threshold: one limit, one line of messages.
    if (a.kind === 'limit' && a.key.startsWith('limit:') && ruleFor(a.key.slice('limit:'.length))) continue;
    // The board's size step carries the lower steps it passed that day (lib/alerts.mjs),
    // so they are recorded as told with it and a fall back to one isn't told again.
    const covers = a.kind === 'board' ? coversOf(a) : [];
    // The session heading past its limit says less than being at it, so it rings only with `all`.
    const quiet = a.kind === 'projection' && !rings(a.key.slice('projection:'.length), null, sessionPush);
    out.push({ keys: [a.key, ...covers], title: 'JarvisOS', message: a.text, ntfyTitle: DISCLOSED_NTFY[a.kind], ...(quiet ? { quiet: true } : {}) });
  }

  // That the readings have stopped goes to the paired devices too (board 4a8037e0): the
  // limit warnings are silent while they do.
  for (const a of keyed.filter(isGateAlert)) {
    out.push({ keys: [a.key], title: 'JarvisOS', message: GATE_WORDS[a.key], ntfyTitle: NTFY.other, ...(a.key === NOT_READ_KEY ? { devices: true } : {}) });
  }

  // A limit warning: its words are the usage panel's own numbers, so they go out as
  // written, and to the paired devices too (`devices`; collectors/notifier.mjs). It
  // carries the keys of the steps it has passed, so each is told once. The full line
  // (`feed: 'jarvis'`) is posted to #jarvis in place of #pepper (notify.mjs). One that is
  // to ring nobody is `quiet` in place of `devices`: it is posted to its feed and no more.
  for (const a of keyed.filter(a => a.kind === LIMIT_STEP)) {
    const covers = (Array.isArray(a.covers) ? a.covers : []).filter(k => typeof k === 'string' && k);
    const step = keyParts(a.key);
    const heard = rings(step?.label, step?.step, sessionPush) ? { devices: true } : { quiet: true };
    out.push({ keys: [a.key, ...covers], title: 'JarvisOS', message: a.text, ntfyTitle: a.feed === 'jarvis' ? NTFY.limitFull : NTFY.limit, ...heard, ...(a.feed === 'jarvis' ? { feed: 'jarvis' } : {}) });
  }

  // The lead's session down for five minutes (lib/alerts.mjs: kind `service`, key
  // `service:session:<name>`): a message of its own in fixed words, with the line that
  // brings him back (lib/recover-command.mjs; board 98a30b15), not one of the counted
  // services. Its name is config's, so it is not quoted, as for every service. ntfy gets
  // only "Jarvis down: details are in the Control Room." (no command and no way back to
  // follow: anyone who knows the topic can publish to it, Ultron's L1 of 11-20 and board
  // 704e981b). #pepper, the page and the paired devices get the command, last in the message.
  for (const a of keyed.filter(isLeadDown)) {
    out.push({ keys: [a.key], title: 'JarvisOS', message: `${LEAD_DOWN_WORDS} ${RECOVER_LINE}`, ntfyTitle: NTFY.leadDown });
  }

  const groups = new Map();
  for (const a of keyed.filter(a => !DISCLOSED_KINDS.has(a.kind) && a.kind !== LIMIT_STEP && !isLeadDown(a) && !isGateAlert(a))) {
    const group = Object.hasOwn(COUNT_WORDS, a.kind) ? a.kind : 'other';
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(a);
  }
  for (const [group, list] of groups) {
    const keys = list.map(a => a.key);
    const low = night === true && group === 'needs-you' && list.every(a => a.idle === true);
    const words = group === 'other' ? anyOther(keys.length) : COUNT_WORDS[group](keys.length);
    out.push({ keys, title: 'JarvisOS', message: `${words} — open the dashboard for detail`, ntfyTitle: COUNTED_NTFY[group], ...(low ? { priority: 'low' } : {}) });
  }
  return out;
}

export function newKeys(alerts, alreadySent) {
  return (alerts ?? [])
    .map(a => a?.key)
    .filter(k => typeof k === 'string' && k && !(k in (alreadySent ?? {})));
}

// Which sources we can actually see this run, as the key prefixes they own. A
// key may only be forgotten if we could have observed its condition — otherwise
// a cold start, where the slow `/usage` collector has not written yet, looks
// identical to every alert having cleared, and the whole notified set is wiped
// and re-pushed. Per SOURCE, not per kind: launchd and the ingest poster both
// produce `cron` alerts, and one being readable says nothing about the other.
// `upMs` is how long this server has been up: a service is an alert once it has been seen down for
// five minutes, by this server, so one that was down before a restart has none for that long and
// is not over (Ultron's 12-22 L5: it was told again as new). The lead's own session is told again:
// a restart may have been meant to bring him back. A service this pass reads as up is over at once
// (12-22 M1): kept until then, its next outage was never told if it came within those minutes, or
// if the server was started again before they passed. Unknown says nothing either way, so it is kept,
// at any uptime (`HOLD` before its key): one minute of it in an outage told the outage again.
// The Pi is judged fault by fault (health.mjs, piOverKeys): with one left it isn't up, and
// those that can be seen to be over are: a side fault, and DOWN once the word is another fault.
const servicesUp = health => (Array.isArray(health?.services) ? health.services : [])
  .flatMap(s => (s?.kind === 'pi' ? piOverKeys(s) : s?.state === 'up' || s?.state === 'running' ? [`service:${s.key}`] : []));
const HOLD = '!';
const servicesUnknown = health => (Array.isArray(health?.services) ? health.services : [])
  .filter(s => s?.state === 'unknown').map(s => `${HOLD}service:${s.key}`);
// The Pi's faults that raise no alert now and aren't over (health.mjs, piHeldKeys): in the minutes
// before one is an alert (its watch can be unread across a restart, and its five minutes then start
// past SERVICE_SEEN_MS), or one that can't be read now. At any uptime, since a Pi that reads as up
// can still have the faults of the watch's second file.
const piHeld = (health, now) => (Array.isArray(health?.services) ? health.services : [])
  .flatMap(s => piHeldKeys(s, now, SERVICE_DOWN_ALERT_MS)).map(k => `${HOLD}${k}`);
export const SERVICE_SEEN_MS = SERVICE_DOWN_ALERT_MS + 5 * 60e3;
export function observableSources(snapshot, { upMs = Infinity, now = Infinity } = {}) {
  const status = k => snapshot?.[k]?.status;
  const ok = k => status(k) === 'ok';
  return new Set([
    ...(ok('usage') ? ['limit', 'projection', LIMIT_STEP, 'usage'] : []),
    ...(ok('crons') ? ['cron:launchd'] : []),
    ...(ok('ingestCrons') ? ['cron:ingest'] : []),
    ...(ok('board') ? ['board'] : []),
    ...(!ok('health') ? [] : [...piHeld(snapshot.health.data, now), ...(upMs >= SERVICE_SEEN_MS ? ['service', ...servicesUnknown(snapshot.health.data)] : ['service:session', ...servicesUp(snapshot.health.data)])]),
    // The waits live in this server's own memory (lib/needs-you.mjs), so they are
    // always observable: a wait that is gone has been cleared or has lapsed.
    'needs-you',
    // Credits alerts read the ingested feed when it is current and fall back
    // to config (loaded at startup, always readable) otherwise. So the source
    // is observable when the feed is current or was never posted — but a
    // STALE feed means whatever drove the alert has gone quiet, and absence of
    // the alert is not evidence it cleared.
    ...(status('ingestCredits') === 'stale' || status('accountCredits') === 'stale' ? [] : ['credits'])
  ]);
}

const ownedBy = (key, prefixes) => {
  const k = String(key);
  // Held with what follows it too: the Pi's key has its fault at the end (health.mjs, serviceAlertKey).
  if (prefixes.some(p => p.startsWith(HOLD) && (`${HOLD}${k}` === p || `${HOLD}${k}`.startsWith(`${p}:`)))) return false;
  for (const p of prefixes) if (k === p || k.startsWith(p + ':')) return true;
  return false;
};

// A condition that has cleared is forgotten, so that if it returns it notifies
// again — without this, one 88% week would silence that limit forever. But a
// key whose SOURCE is not observable right now is kept, because absence of
// evidence is not evidence the condition cleared.
// With `now` (the notifier gives it), a limit warning's key is also kept until its
// window's reset has passed: a step is told once per window, even when a reading dips
// under it and comes back, or the limit moves on to its next step. A key with no reset
// in it is kept for a fixed time after it was told (its value), so it can't flap.
// Either kind is kept only until its limit is read well under every step (`limits`,
// the usage panel's readings now, under RESET_BELOW_PCT): the limit has been reset,
// at its printed time or before it (2026-10-19: a weekly limit went from 93% to 0%
// eight and a half hours early), and that is a new window, whose warning the old key
// must not hide. `limits` is this pass's reading and nothing else: the notifier gives
// the panel only while it is current, and the history store is never asked, so an
// old low reading forgets nothing. A key that is live now is never forgotten.
// `onReset` (optional) is given the label of each limit whose told keys this rule
// forgot and nothing else would have (once per label a pass), for the service log
// (Ultron's 11-18 low a): a forgotten key can warn again, and the log says why.
export function prune(alreadySent, alerts, observable, now = null, limits = null, onReset = null) {
  const live = new Set((alerts ?? []).map(a => a?.key));
  // A board size step's covered keys (the lower steps of its day) live as long as it does.
  for (const a of alerts ?? []) if (a?.kind === 'board') for (const k of coversOf(a)) live.add(k);
  const prefixes = [...(observable ?? [])];
  const reset = resetLabels(limits);
  const forgot = new Set();
  const out = {};
  for (const [k, v] of Object.entries(alreadySent ?? {})) {
    const warning = Number.isFinite(now) ? keyParts(k) : null;
    const inWindow = warning !== null
      && (warning.window !== null ? now < warning.window : Number.isFinite(v) && now - v < NO_RESET_KEEP_MS);
    const stays = inWindow && !reset.has(warning.label);
    if (live.has(k) || !ownedBy(k, prefixes) || stays) out[k] = v;
    else if (inWindow) forgot.add(warning.label);
  }
  if (typeof onReset === 'function') for (const label of forgot) onReset(label);
  return out;
}
