// "Since Discord went off" (docs/readme/discord-what-is-left.md): how many of the alerts that used to
// land in Discord as well were sent to a paired device, for each local day and since the switch.
// "Sent" is that a push service took the push for a device: nobody here can tell that it was seen.
//
// What is kept, and nothing else: a fixed name (SOURCES), a result (RESULTS), numbers, and for the last
// MISSED_MAX alerts that were not sent, when and which of the fixed names. Never a title, a text, a key
// or a device.
//
// - What is counted: a local script's alert (lib/local-alerts.mjs: `jarvis` for the lead being down or
//   back, `mini` for the rest), a project's (lib/project-alerts.mjs), a limit warning
//   (collectors/notifier.mjs), and the server's own while Discord is off (notify.mjs, sendAlert's device
//   leg; before that the leg does not run). Approval cards have a count of their own. An alert he had
//   acknowledged, or one whose devices were told by another push, is no alert to send.
// - `held` (a push limit) and `none` were not sent. `ntfy` was sent there and to no device; only the
//   limit warnings and the server's own say so, the others' callers keep that to themselves.
// - One alert tried again is one alert: tries of the same key less than an hour apart, a local alert's
//   with the same words too. It turns to sent when a try works within SAME_MS of the first. Later than that
//   it was sent late (`late`, a part of the sent), as long as no more than LATE_MS lie between two tries: a
//   script that tries once an hour is past SAME_MS each time. A critical one is never late: it stays not
//   sent, like any that never went. Once a local alert was cleared, or Jarvis was back (`cleared`), a post
//   begun after that is another alert. The keys are in memory only, so a restart in between leaves the first not sent and counts
//   the next try as another alert.
// - Critical is a local or a project's alert that says so, the lead being down, a limit that is full, and
//   of the server's own those that say that something is wrong (ALWAYS, WRONG). News sent as loudly is not.
// - `whole` is said only when nothing speaks against it, and never comes back for the same switch day.
//   The page then says that it can't tell, and never that all were sent. Against it: the count was not
//   seen running with Discord on just before the switch (a file or a switch day lost, a clock moved);
//   no sign of it for more than GAP_MS (`ran`, written every few minutes: the count off, an older
//   release, the server down, or no script's alert able to get in, `hears`); an alert that could not be counted, or whose call threw. While Discord is
//   on the same things make the days before the switch begin anew. A refused write sets the file aside,
//   so that a restart can't take the old one for the whole.
// - A stop is kept as it was, so that a person can judge it: from the last sign before it to the first
//   after it, for the first GAPS_MAX since the switch, and how many there were (`stops`). `other` says
//   that something besides such stops spoke against the count.
// - While the server is down nothing is counted; less than GAP_MS of that (an update) is let pass.
// - `proof` says how far the days before the switch are: CLEAN_DAYS local days, the first the one the feeds
//   left Discord, on which every alert was sent, to a device or by ntfy. A day with a doubt in it does not
//   count and another takes its place; an alert that was not sent begins them anew on the next day. For that
//   the doubts are kept with their times (`doubts`), and since when there is a count (`first`). The first
//   day's own numbers begin when the feeds left (`left`), not at midnight.
// The file is server/data/reached.json (gitignored, 0600), through lib/reminders.mjs's store.
import { localDay } from './put-off.mjs';
import { FULL_BODY } from './limit-warnings.mjs';
import { alertKey } from './local-alerts.mjs';
import { NTFY } from './ntfy-note.mjs';

export const SOURCES = Object.freeze(['jarvis', 'mini', 'project', 'limit', 'server']);
export const RESULTS = Object.freeze(['sent', 'ntfy', 'held', 'none']);
export const REACHED_DAYS = 60;
export const BEFORE_DAYS = 14;
export const MISSED_MAX = 20;
export const SAME_MS = 3600e3;
export const LATE_MS = 2 * 3600e3;
export const OPEN_MAX = 200;
export const SLACK_MS = 10 * 60e3;   // the switch is looked for every few minutes
export const GAP_MS = 15 * 60e3;     // `ran` is written every five minutes, and an update takes under one
export const GAPS_MAX = 3;
export const CLEAN_DAYS = 7;         // the days before the switch, and what they must hold to be judged by
export const CLEAN_ALERTS = 10;
export const COUNT_MAX = 99_999;
export const REACHED_FILE_MAX_BYTES = 128 * 1024;
// The server's own alerts by their fixed title: critical however they are sent (ALWAYS: the lead is down, or
// no script's alert gets in any more), critical when sent at high priority (WRONG), or only news sent as
// loudly. A title in none of these is not critical, so a new one can't stand in for the critical alert that
// the days before the switch must hold (test/reached.test.mjs sorts every title there is).
export const ALWAYS = Object.freeze([NTFY.leadDown, NTFY.ingestOff]);
export const WRONG = Object.freeze([NTFY.missedRunPage, NTFY.restartPage, NTFY.killSwitch, NTFY.pairDevices, NTFY.pairPasskeys, NTFY.pairNote, NTFY.pairCopies, NTFY.keepForeign, NTFY.keepStuck]);
export const NEWS = Object.freeze([NTFY.discordOff, NTFY.discordOn, NTFY.release, NTFY.limit]);
const VERSION = 1;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = n => Number.isInteger(n) && n >= 1 && n <= COUNT_MAX;
const isTime = v => Number.isFinite(v) && v > 0;
const errorOf = err => err?.code ?? err?.name ?? 'error';

// config's `retire.count: false` stops the count and nothing else; `retire.off` takes it along.
export const reachedOn = config => config?.retire?.off !== true && config?.retire?.count !== false;

// A bucket: { [source]: { [result]: n }, critical: { [result]: n }, again: n }. `critical` is the part
// of the sources' alerts that was critical, `late` the part sent late, `other` how many were sent while a
// push also went to a device that is not called an iPhone or an iPad. A name this server does not know is
// skipped, not a fault. (`late` has a result like the others and is no plain number, so that an older
// server skips it too.)
const PARTS = [...SOURCES, 'critical', 'late'], NUMBERS = ['again', 'other'];
const goodBucket = b => isObject(b) && Object.entries(b).every(([k, v]) => (NUMBERS.includes(k) ? isCount(v) : isObject(v) && Object.values(v).every(isCount)));
function knownBucket(b) {
  const out = {};
  for (const p of PARTS) if (b[p]) { const e = Object.entries(b[p]).filter(([r]) => RESULTS.includes(r)); if (e.length > 0) out[p] = Object.fromEntries(e); }
  for (const n of NUMBERS) if (b[n]) out[n] = b[n];
  return out;
}
function bump(bucket, part, result, by) {
  const n = Math.min(COUNT_MAX, (bucket[part]?.[result] ?? 0) + by);
  bucket[part] = { ...bucket[part], [result]: n };
  if (n < 1) delete bucket[part][result];
  if (Object.keys(bucket[part]).length === 0) delete bucket[part];
}
// The numbers of some buckets together.
const CRITICAL = { sent: 'criticalSent', ntfy: 'criticalNtfy', held: 'criticalHeld', none: 'criticalNone' };
export function sumOf(buckets) {
  const t = { alerts: 0, sent: 0, ntfy: 0, held: 0, none: 0, critical: 0, criticalSent: 0, criticalNtfy: 0, criticalHeld: 0, criticalNone: 0, again: 0, late: 0 };
  for (const b of buckets) {
    for (const s of SOURCES) for (const r of RESULTS) { const n = b[s]?.[r] ?? 0; t[r] += n; t.alerts += n; }
    for (const r of RESULTS) { const n = b.critical?.[r] ?? 0; t.critical += n; t[CRITICAL[r]] += n; }
    t.again += b.again ?? 0;
    t.late += b.late?.sent ?? 0;
  }
  return t;
}
const lacks = b => { const { held, none } = sumOf([b]); return held + none > 0; };

const goodMissed = m => isObject(m) && isTime(m.at) && typeof m.source === 'string' && (m.result === 'held' || m.result === 'none') && typeof m.critical === 'boolean';
const goodGaps = o => Array.isArray(o.gaps) && o.gaps.length <= GAPS_MAX && o.gaps.every(g => isObject(g) && isTime(g.from) && isTime(g.to) && g.from < g.to)
  && Number.isInteger(o.stops) && o.stops >= o.gaps.length && o.stops <= COUNT_MAX && typeof o.other === 'boolean';
// `doubts`: { from, to }, the oldest first; the same time twice is one with no times to show. A file from
// before these two fields has neither, and its count then begins with `started`.
const goodDoubts = raw => (raw.first === undefined && raw.doubts === undefined)
  || (isTime(raw.first) && Array.isArray(raw.doubts) && raw.doubts.length <= REACHED_DAYS && raw.doubts.every(d => isObject(d) && isTime(d.from) && isTime(d.to) && d.from <= d.to));
const nextDay = day => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + 1); return localDay(d.getTime()); };

// `store` is lib/reminders.mjs's createReminderFile over data/reached.json, or null for no count: then
// everything below hands on what it was given. `targets()` are the devices a push goes to now, [{ name }],
// `feeds()` when the feeds left Discord, null while they have not or nobody knows yet, and `hears()` whether
// a script's alert can get in at all (the ingest socket): while it can't, or that can't be told, there is no
// new sign of the count, whatever else it counts.
export function createReached({ store, targets = () => [], feeds = () => null, hears = () => true, now = Date.now, log = line => console.log(line) }) {
  let started = now();
  let first = started;      // since when there is a count; a doubt does not move it as it does `started`
  let doubts = [];          // { from, to }, the oldest first
  let days = new Map();     // local day -> bucket, the oldest first
  let off = null;           // since the switch: { at, whole, gaps, stops, other, sums }
  let left = null;          // since the feeds left, for the rest of that day: { at, sums }
  let missed = [];          // { at, source, critical, result }, the oldest first
  let on = false;           // the count runs, and Discord was on when it was last told
  let ran = now();          // the last sign of it
  let fileSaid = false, noteSaid = false;
  let queue = Promise.resolve();
  // key -> { first, seen, posted, words, source, critical, result, to, miss, over }: not sent yet (`to`: its
  // buckets; `over`: when it was cleared, so only a try or a push begun before that can turn it to sent)
  const open = new Map();
  const going = new Set();  // { key, at, over }: a local alert's post that has not answered

  const plain = () => ({ v: VERSION, started, first, ran, off, days: Object.fromEntries(days), missed, doubts, ...(left === null ? {} : { left }) });
  const valid = raw => raw.v === VERSION && isTime(raw.started) && goodDoubts(raw) && isObject(raw.days)
    && Object.entries(raw.days).every(([d, b]) => DAY.test(d) && goodBucket(b))
    && (raw.off === null || (isObject(raw.off) && isTime(raw.off.at) && typeof raw.off.whole === 'boolean' && goodGaps(raw.off) && goodBucket(raw.off.sums)))
    && (raw.left === undefined || (isObject(raw.left) && isTime(raw.left.at) && goodBucket(raw.left.sums)))
    && Array.isArray(raw.missed) && raw.missed.every(goodMissed);

  async function load() {
    if (store === null) return;
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (!valid(raw)) {
      log('reached: the count\'s file could not be read as written; it is set aside and the count starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    started = raw.started;
    first = raw.first ?? raw.started;
    doubts = (raw.doubts ?? []).map(({ from, to }) => ({ from, to }));
    days = new Map(Object.keys(raw.days).sort().slice(-REACHED_DAYS).map(d => [d, knownBucket(raw.days[d])]));
    off = raw.off === null ? null : { at: raw.off.at, whole: raw.off.whole, gaps: raw.off.gaps.map(({ from, to }) => ({ from, to })), stops: raw.off.stops, other: raw.off.other, sums: knownBucket(raw.off.sums) };
    left = raw.left === undefined ? null : { at: raw.left.at, sums: knownBucket(raw.left.sums) };
    missed = raw.missed.filter(m => SOURCES.includes(m.source)).slice(-MISSED_MAX).map(({ at, source, critical, result }) => ({ at, source, critical, result }));
    on = off === null;
    ran = raw.ran;
    sign(true); // a stop ends with the start, though the socket opens a moment later
  }
  // The days from `from` to `to` don't count as clean (`proof`). A second doubt of one day adds nothing.
  // After a clock that was ahead nothing may stay in the future, or it would hold until then.
  function suspect(from, to) {
    first = Math.min(first, to);
    for (const m of missed) m.at = Math.min(m.at, to);
    for (const day of [...days.keys()]) if (day > localDay(to)) days.delete(day);
    doubts = doubts.map(d => ({ from: Math.min(d.from, to), to: Math.min(d.to, to) }));
    if (localDay(from) === localDay(to) && doubts.some(d => localDay(d.to) === localDay(to))) return;
    doubts.push({ from, to });
    if (doubts.length > REACHED_DAYS) first = Math.max(first, doubts.shift().to);
  }
  // From here on it is not known that every alert was counted: since the switch for good, and the days
  // before it begin anew. `from` is where a stop of the count began, null for any other reason.
  function doubt(from = null) {
    const at = now();
    on = false;
    started = at;
    suspect(from ?? at, at);
    days.delete(localDay(at));
    if (off === null) { open.clear(); return; } // one still failing is counted in the days that begin
    off.whole = false;
    if (from === null) { off.other = true; return; }
    off.stops = Math.min(COUNT_MAX, off.stops + 1);
    if (off.gaps.length < GAPS_MAX) off.gaps.push({ from, to: at });
  }
  // The count runs now. After too long without a sign it did not run in between; a time that is not
  // one, or is ahead (the clock was moved), is a doubt with no times to show.
  function sign(start = false) {
    try { if (!start && hears() !== true) return; } catch { return; }
    const at = now();
    if (!(Math.abs(at - ran) <= GAP_MS)) doubt(isTime(ran) && ran < at ? ran : null);
    ran = at;
  }
  function save() {
    queue = queue.then(async () => {
      try {
        await store.write(plain());
        fileSaid = false;
      } catch (err) {
        if (!fileSaid) log(`reached: the count's file could not be written (${errorOf(err)}); it is kept in memory until it can be`);
        fileSaid = true;
        try { await store.setAside(); } catch { /* not there, or no change is taken here at all: `ran` tells */ }
      }
    });
    return queue;
  }

  const feedsLeft = () => { try { const at = feeds(); return isTime(at) && at <= now() ? at : null; } catch { return null; } };
  // The day's bucket, on the day the feeds left the one since then, and once Discord is off the one since
  // that switch.
  function buckets() {
    const day = localDay(now()), at = feedsLeft();
    if (!days.has(day)) days = new Map([...days, [day, {}]].sort(([a], [b]) => a.localeCompare(b)).slice(-REACHED_DAYS));
    if (at !== null && left?.at !== at) left = { at, sums: {} };
    return [days.get(day), at !== null && localDay(at) === day ? left.sums : null, off?.sums].filter(Boolean);
  }
  const phones = () => { try { const t = targets(); return t.length > 0 && t.every(d => /\b(iphone|ipad)\b/i.test(d.name)); } catch { return false; } };
  const more = (to, name) => { for (const b of to) b[name] = Math.min(COUNT_MAX, (b[name] ?? 0) + 1); };
  const put = (e, by) => { for (const b of e.to) { bump(b, e.source, e.result, by); if (e.critical) bump(b, 'critical', e.result, by); } if (by > 0 && e.result === 'sent' && !phones()) more(e.to, 'other'); };
  const miss = e => { if (e.result === 'held' || e.result === 'none') { e.miss = { at: e.first, source: e.source, critical: e.critical, result: e.result }; missed = [...missed, e.miss].slice(-MISSED_MAX); } };

  // How long after its last try an alert not sent yet is still the same one (the top of this file).
  const sameFor = e => (e.miss !== null && !e.critical ? LATE_MS : SAME_MS);

  // One try of one alert. `key` names the alert among its last tries, and `words` (memory only) tells two
  // alerts of one key apart. `posted` is when the try began, `over` when it was cleared while it had no answer.
  function note({ source, critical = false, result, key = null, words = null, posted = now(), over = Infinity }) {
    if (store === null) return;
    sign();
    const at = now();
    for (const [k, e] of open) if (!(at - e.seen < sameFor(e))) open.delete(k);
    if (key !== null && open.get(key)?.over <= posted) open.delete(key);
    let was = key === null ? undefined : open.get(key);
    // Other words, or a critical one long after a try that was not: the first stays as it is.
    if (was && (was.words !== words || (critical && !was.critical && !(at - was.seen < SAME_MS)))) was = undefined;
    if (was) {
      was.seen = at;
      if (critical && !was.critical) { put(was, -1); was.critical = true; if (was.miss) was.miss.critical = true; put(was, 1); void save(); }
      const better = result === 'sent' || (result === 'ntfy' && was.result !== 'ntfy');
      const late = !(at - was.first < SAME_MS);
      if (better && (!late || (was.miss !== null && !was.critical))) {
        put(was, -1);
        missed = missed.filter(m => m !== was.miss);
        was.miss = null;
        was.result = result;
        put(was, 1);
        if (late) { for (const b of was.to) bump(b, 'late', 'sent', 1); open.delete(key); }
        void save();
      }
      if (result === 'sent') open.delete(key);
      return;
    }
    const e = { first: at, seen: at, posted, words, source, critical, result, to: buckets(), miss: null, over };
    put(e, 1);
    miss(e);
    if (key !== null && result !== 'sent') { open.set(key, e); if (open.size > OPEN_MAX) open.delete(open.keys().next().value); }
    void save();
  }
  // Counting never fails or changes an alert; one it could not count is a doubt.
  const safely = fn => { try { fn(); } catch (err) { if (!noteSaid) log(`reached: an alert could not be counted (${errorOf(err)})`); noteSaid = true; if (store !== null) { doubt(); void save(); } } };
  // A push of `key`, begun at `at`, that a device took later than its answer (a slow push, one held back
  // at first). One whose answer is still to come is counted by that, one begun before the alert that
  // is open now was another's, and one that comes too long after the last try stays not sent.
  const landed = (key, at = now()) => safely(() => {
    const e = open.get(key);
    if (e && now() - e.seen < sameFor(e) && !(at < e.posted) && ![...going].some(g => g.key === key && !(at < g.at))) note({ source: e.source, critical: e.critical, key, words: e.words, result: 'sent', posted: at });
  });
  // The alert `key` is over: its script says so, or Jarvis is back (local-alerts.mjs, clear and dropDown).
  const cleared = key => safely(() => { for (const e of [open.get(key), ...[...going].filter(g => g.key === key)]) if (e) e.over = Math.min(e.over, now()); });
  // What an alert's own call answers. One that throws may have been sent or not: a doubt, and thrown on.
  const answerOf = async run => { try { return await run(); } catch (err) { if (store !== null) safely(() => { throw err; }); throw err; } };

  return {
    load, note, landed, cleared,

    // A local alert's post (lib/local-alerts.mjs), as it was: `value` the checked alert, `run` the post.
    async local(value, run) {
      const posted = now(), g = { key: null, at: posted, over: Infinity };
      try { g.key = alertKey(value.kind, value.title); going.add(g); } catch { /* the answer's own key does */ }
      let r;
      try { r = await answerOf(run); } finally { going.delete(g); }
      safely(() => {
        const b = r?.body;
        if (b?.duplicate === true || b?.push === 'acked' || (r?.status !== 200 && r?.status !== 429)) return;
        const result = r.status === 429 || b.push === 'capped' ? 'held' : b.push === 'on' && b.devices?.reached > 0 ? 'sent' : 'none';
        note({ source: value.kind === 'other' ? 'mini' : 'jarvis', critical: value.severity === 'critical' || value.kind === 'jarvis-down', result, key: b.key, words: value.body, posted, over: g.over });
      });
      return r;
    },
    // A project's alert (lib/project-alerts.mjs), the same way. Its answer counts the owner's phone alone.
    async project(alert, run) {
      const r = await answerOf(run);
      safely(() => {
        const key = `project ${alert.source} ${alert.ref}`, sent = r?.devices?.reached > 0;
        if (r?.duplicate === true) { if (sent) landed(key); return; }
        note({ source: 'project', critical: alert.severity === 'critical', result: sent ? 'sent' : r?.push === 'capped' ? 'held' : 'none', key });
      });
      return r;
    },
    // The notifier's `send` (collectors/notifier.mjs, entrySender): its limit lines. The rest of what it
    // sends is the server's own (sendAlert).
    limits: send => async entry => {
      const r = await answerOf(() => send(entry));
      safely(() => {
        if (entry?.devices !== true) return;
        const key = `limit ${entry.keys?.[0] ?? 'back'}`, sent = r?.devices?.reached > 0 || r?.copied === true;
        // The later try for the devices that an earlier one missed.
        if (entry.devicesOnly === true && Array.isArray(entry.only)) { if (sent) landed(key); return; }
        note({ source: 'limit', critical: FULL_BODY.test(entry.message), result: sent ? 'sent' : r?.ntfy?.sent === true ? 'ntfy' : 'none', key });
      });
      return r;
    },
    // One of the server's own whose device leg ran (notify.mjs, setAlertCounter).
    server: ({ delivered, ntfy, priority, key, name = null }) => safely(() => note({ source: 'server', critical: ALWAYS.includes(name) || (['high', 'urgent', 'max'].includes(priority) && WRONG.includes(name)), result: delivered ? 'sent' : ntfy ? 'ntfy' : 'none', key: key === null ? null : `server ${key}` })),
    // A re-send (lib/repush.mjs) of an alert nobody had opened.
    async resent(kind, sending) {
      const r = await sending;
      if (store !== null && kind === 'alert' && r?.reached > 0) safely(() => { more(buckets(), 'again'); void save(); });
      return r;
    },

    // The count's sign that it runs, every few minutes (lib/retire.mjs, pass).
    ran() {
      if (store === null) return;
      sign();
      void save();
    },
    // Whether Discord is off, and since when (lib/retire.mjs): `at`, or null while it is on. Another
    // `at` is another switch day, and its count begins with it.
    mark(at) {
      if (store === null) return;
      if (at === null) { on = true; if (off !== null) { off = null; void save(); } return; }
      if (off?.at === at) return;
      const whole = on && now() - at <= SLACK_MS;
      off = { at, whole, gaps: [], stops: 0, other: !whole, sums: {} };
      on = false;
      open.clear();
      void save();
    },
    // How far the days before the switch are, `since` the feeds left Discord; null when that can't be told.
    // `clean`: the whole days that count, today never one. `alerts` and `critical` are what was sent on
    // them and today, `ntfy` those that went by ntfy alone, `criticalNtfy` the critical ones of these, and
    // `late` those sent late. `waits`: they begin
    // tomorrow, after an alert of today that was not sent (`miss`, also the reason of an earlier beginning
    // anew) or because the count itself is that new. `lost`: how many days did not count, `stop` why the last
    // of them did not, and `today` that it is this one. A day is judged by its own numbers as well as by the
    // list of the last misses, which has a bound: `miss` has no time and no name when only the numbers know.
    proof(since) {
      const at = now(), today = localDay(at);
      if (store === null || !isTime(since) || since > at) return null;
      const spans = Math.abs(at - ran) <= GAP_MS ? doubts : [...doubts, { from: Math.min(ran, at), to: at }];
      let start = first > since ? nextDay(localDay(first)) : localDay(since), miss = null;
      const day1 = localDay(since);
      const numbers = day => (day === day1 ? left?.at === since ? left.sums : {} : days.get(day) ?? {});
      const bad = missed.filter(m => m.at >= since).sort((a, b) => a.at - b.at);
      const spoiled = [...bad.map(m => localDay(m.at)), ...[day1, ...days.keys()].filter(d => d >= day1 && d <= today && lacks(numbers(d)))].sort().at(-1);
      if (spoiled !== undefined && nextDay(spoiled) >= start) {
        const of = bad.filter(m => localDay(m.at) === spoiled), { criticalHeld, criticalNone } = sumOf([numbers(spoiled)]);
        start = nextDay(spoiled);
        miss = of.findLast(m => m.critical) ?? of.at(-1) ?? { at: null, source: null, critical: criticalHeld + criticalNone > 0, result: null };
      }
      const doubtOf = day => spans.findLast(s => localDay(s.from) <= day && day <= localDay(s.to)) ?? null;
      const good = [];
      let clean = 0, lost = 0, stop = null;
      for (let day = start; day <= today; day = nextDay(day)) {
        const d = doubtOf(day);
        if (d !== null) { lost++; stop = d; continue; }
        good.push(numbers(day));
        if (day < today) clean++;
      }
      const sums = sumOf(good);
      return {
        clean, alerts: sums.sent + sums.ntfy, critical: sums.criticalSent + sums.criticalNtfy, ntfy: sums.ntfy, criticalNtfy: sums.criticalNtfy, late: sums.late, waits: start > today,
        miss: miss === null ? null : { ...miss }, lost, stop: stop === null ? null : { ...stop }, today: start <= today && doubtOf(today) !== null
      };
    },
    // The numbers since the switch, or while Discord is on those of the last BEFORE_DAYS days.
    // `phone`: every device a push goes to is called an iPhone or an iPad, now and at each one sent. With no
    // sign for too long it is not whole at once, before the timer's next look says so for good.
    view() {
      if (store === null) return null;
      const first = new Date(now()); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - BEFORE_DAYS + 1);
      const since = off?.at ?? Math.max(started, first.getTime());
      const from = localDay(since);
      const last = missed.findLast(m => m.at >= since) ?? null;
      const shown = off !== null ? [off.sums] : [...days].filter(([d]) => d >= from).map(([, b]) => b);
      return { off: off !== null, since, whole: off === null || (off.whole && Math.abs(now() - ran) <= GAP_MS), gaps: (off?.gaps ?? []).map(g => ({ ...g })), stops: off?.stops ?? 0, other: off?.other ?? false, ...sumOf(shown), last: last === null ? null : { ...last }, phone: phones() && !shown.some(b => b.other > 0) };
    },
    settled: () => queue
  };
}
