// Project alerts (board 9d5a7f83, 2026-12-21): the way a job in another project on this
// machine tells the owner something through JarvisOS, with Discord switched off. The jarvis
// repo's job-alert keeps the whole alert in the Feed, then posts here
// (`POST /api/ingest/project-alert`, routes.mjs, on the ingest socket alone) for the push
// that says to look. The contract is that repo's docs/job-alerts.md, "The Control Room's
// side"; the caller reads `devices.reached` and sends its own ntfy unless it is 1 or more, so
// every doubt here answers 0. `devices` counts the owner's phone alone (config's
// `push.countedDevices`: lib/chat-push.mjs).
//
// A request names an agent on the roster, a title in plain letters, a severity, `ref` (a
// hash of the alert's exact words) and whether the Feed has all of it (`feed`). The push says
// "<agent's name>: <title>" and one of two fixed lines (lib/chat-push.mjs, projectAlert), and
// a tap on it opens that very post where it can be told (`findPost`, lib/feed-post.mjs).
//
// The same alert twice within PROJECT_DEDUPE_MS is pushed once. But an `info` one makes no sound at night
// (lib/quiet-night.mjs), so it never stands for a louder one with the same words: that one is pushed.
//
// Its own route and limits, because the local alerts' (three pushes an hour) are shared with
// "Jarvis is down". Nothing is shown in the strip or Needs you, acknowledged, sent again,
// told to Jarvis or written to disk: the Feed entry is the record. The log says the source,
// the severity, the word and the counts, never the title, the ref or the request.
import { createHash } from 'node:crypto';

export const PROJECT_ALERT_ROUTE = '/api/ingest/project-alert';
export const PROJECT_ALERT_BODY_MAX = 1024;
export const PROJECT_SEVERITIES = Object.freeze(['info', 'warning', 'critical']);
// The caller gives up at 20 s.
export const PROJECT_WAIT_MS = 15e3;
export const PROJECT_DEDUPE_MS = 10 * 60e3;
// A push with no answer for this long has hung, and stops counting against the limits: a few of
// them would otherwise use up the day (Ultron's 12-21 L1). It counts again if a device took it
// after all. The same alert is still not pushed twice within PROJECT_DEDUPE_MS, hung or not;
// after that it may be, whether or not the first has answered.
export const PROJECT_STALL_MS = 2 * 60e3;
const HOUR_MS = 3600e3;
const DAY_MS = 24 * HOUR_MS;
// The most pushes in a rolling hour and day, for one source and for all of them together;
// `critical` of each are a critical alert's alone. A push must fit all four.
export const PROJECT_LIMITS = Object.freeze({
  source: Object.freeze([{ ms: HOUR_MS, max: 6, critical: 2 }, { ms: DAY_MS, max: 15, critical: 4 }].map(Object.freeze)),
  all: Object.freeze([{ ms: HOUR_MS, max: 10, critical: 3 }, { ms: DAY_MS, max: 30, critical: 6 }].map(Object.freeze))
});

const FIELDS = ['source', 'title', 'severity', 'ref', 'feed'];
const TITLE = /^[A-Za-z][A-Za-z ',()]{0,79}$/;
const REF = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = error => ({ ok: false, error });

// The checked request, `{ ok, value }`, or `{ ok: false, error }` naming the field and never
// what was in it. `agents` is the roster's (lib/roster.mjs). Its first is the lead, whose
// alerts have the local-alert route, so his key is refused like one not on the roster.
export function checkProjectAlert(body, agents) {
  if (!isObject(body)) return fail('the body must be an object');
  const missing = FIELDS.find(f => !Object.hasOwn(body, f));
  if (missing) return fail(`${missing} is missing`);
  if (Object.keys(body).length !== FIELDS.length) return fail(`the body takes only ${FIELDS.join(', ')}`);
  const agent = (Array.isArray(agents) ? agents : []).slice(1).find(a => a.key === body.source);
  if (!agent) return fail('source must be the key of an agent on the roster other than the lead');
  if (typeof body.title !== 'string' || !TITLE.test(body.title)) return fail("title must be 1 to 80 letters, spaces and ',() starting with a letter");
  if (!PROJECT_SEVERITIES.includes(body.severity)) return fail(`severity must be one of ${PROJECT_SEVERITIES.join(', ')}`);
  if (typeof body.ref !== 'string' || !REF.test(body.ref)) return fail('ref must be 16 lower-case hex digits');
  if (typeof body.feed !== 'boolean') return fail('feed must be true or false');
  return { ok: true, value: { source: agent.key, name: agent.name, title: body.title, severity: body.severity, ref: body.ref, feed: body.feed } };
}

const NO_DEVICES = Object.freeze({ tried: 0, reached: 0 });
const devicesOf = r => {
  const tried = Number.isInteger(r?.tried) && r.tried > 0 ? r.tried : 0;
  return { tried, reached: Number.isInteger(r?.reached) && r.reached > 0 ? Math.min(r.reached, tried) : 0 };
};

// The route's work. `push()` answers the push service's projectAlert (lib/chat-push.mjs), or
// null while the chat or push is off; it is asked at each post, because the chat starts after
// the routes are made. `killed()` is the local alerts' kill switch, asked at each post too: a
// throw reads as on, since then the caller's ntfy goes. `mono()` is a monotonic clock in ms,
// for every window here, so a change of the wall clock moves none of them.
export function createProjectAlerts({ push = () => null, killed = () => false, findPost = async () => null, mono = () => performance.now(), log = console.log, waitMs = PROJECT_WAIT_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) {
  // One for each push of the last day that is still going (`devices` null) or that any device
  // took: { m, id, source, info, critical, push, devices }. One that no device took is removed as it
  // answers: it counts against no limit, so an outage the caller retries through uses nothing
  // up, and the same alert may be tried again. One that only a device not counted took stays:
  // its duplicate is not pushed again, and answers 0, so the caller's ntfy still goes.
  const started = [];
  const saidAt = new Map(); // "<source> <severity> <word>" -> when it was last logged

  const fits = (mine, limits, critical, m) => limits.every(({ ms, max, critical: kept }) => {
    const inWindow = mine.filter(s => m - s.m < (s.devices === null ? Math.min(ms, PROJECT_STALL_MS) : ms));
    return inWindow.length < max && (critical || inWindow.filter(s => !s.critical).length < max - kept);
  });

  function answer(alert, m, word, devices = NO_DEVICES, duplicate = false) {
    // What sent nothing is logged at most once a minute for each source, severity and word,
    // so a job in a loop can't fill the log.
    const what = `${alert.source} ${alert.severity} ${duplicate ? 'duplicate' : word}`;
    const quiet = duplicate || word === 'capped' || word === 'killed' || word === 'off' || word === 'pending';
    if (!quiet || !(m - saidAt.get(what) < 60e3)) {
      saidAt.set(what, m);
      log(`project-alert: ${alert.source} ${alert.severity}: ${word}${duplicate ? ' (a duplicate, not pushed again)' : ''}, ${devices.reached} of ${devices.tried} devices`);
    }
    return { ok: true, push: word, devices: { ...devices }, ...(duplicate ? { duplicate: true } : {}) };
  }

  // Takes a checked alert (checkProjectAlert's value) and resolves to the 200's body. No
  // `await` comes before the slot is taken, so two posts at once can't share the last one.
  async function post(alert) {
    const m = mono();
    while (started.length && m - started[0].m >= DAY_MS) started.shift();
    let off = true;
    try { off = killed() === true; } catch { /* unknown reads as on */ }
    if (off) return answer(alert, m, 'killed');
    const id = `${alert.source}\n${alert.ref}`;
    const info = alert.severity === 'info';
    const same = started.findLast(s => s.id === id && m - s.m < PROJECT_DEDUPE_MS && (info || !s.info));
    if (same) return same.devices === null ? answer(alert, m, 'pending') : answer(alert, m, same.push, same.devices, true);
    let send = null;
    try { send = push(); } catch { send = null; }
    if (typeof send !== 'function') return answer(alert, m, 'off');
    const critical = alert.severity === 'critical';
    if (!fits(started.filter(s => s.source === alert.source), PROJECT_LIMITS.source, critical, m) || !fits(started, PROJECT_LIMITS.all, critical, m)) return answer(alert, m, 'capped');

    const slot = { m, id, source: alert.source, info, critical, push: null, devices: null };
    started.push(slot);
    const settle = (word, devices, took = 0) => {
      slot.push = word;
      slot.devices = devices;
      const at = started.indexOf(slot);
      if (!(took > 0) && at !== -1) started.splice(at, 1);
    };
    const sending = Promise.resolve()
      .then(async () => {
        const post = alert.feed ? await findPost(alert.source).catch(() => null) : null;
        return send({
          title: `${alert.name}: ${alert.title}`, feed: alert.feed, severity: alert.severity,
          // One tag for each source and ref, so no alert takes another's place on the screen.
          tag: `jos-project-${createHash('sha256').update(id).digest('hex').slice(0, 16)}`,
          ...(post ? { post } : {})
        });
      })
      .then(r => (r?.off === true ? settle('off', NO_DEVICES) : settle('on', devicesOf(r), r?.took)), () => settle('failed', NO_DEVICES));
    let timer = null;
    const late = new Promise(resolve => {
      timer = setTimer(resolve, waitMs);
      timer?.unref?.();
    });
    await Promise.race([sending, late]);
    clearTimer(timer);
    return slot.devices === null ? answer(alert, m, 'pending') : answer(alert, m, slot.push, slot.devices);
  }

  return { post };
}
