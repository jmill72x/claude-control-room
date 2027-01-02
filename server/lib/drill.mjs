// Fire drill ("single pane" build 33; NEXT §191): JarvisOS goes dark for eight minutes by
// itself, comes back, and asks the owner what reached him. The dark time itself is
// lib/drill-gate.mjs; who may start one is lib/drill-routes.mjs; the words are lib/drill-text.mjs.
//
// One drill, start to end:
//
//   1. Start, by the owner's tap with Face ID. Refused while anything stands in the way
//      (`holds`): a drill already planned, one that went dark today, three starts in an hour,
//      a server up under two minutes, a server launchd did not start (nothing would bring it
//      back), a restart under way, a landed server change that waits for its restart (the drill's
//      return would be its first start, with none of a restart's checks; or whether one waits
//      can't be told), an approval card or a prompt open, the lead's channel not
//      connected. What is not ready for a drill to prove anything (`notReady`: the backup
//      alerts tested, an iPhone counted, the feeds off Discord) does not stop it, but the
//      request must name exactly what the page showed, and such a drill can never read "passed".
//   2. The lead is told first, one minute ahead (lib/events.mjs, `drill`). A line that was not
//      made means no drill.
//   3. A minute later, the last look. A card or prompt that opened in that minute, a restart
//      under way, the lead's channel gone, the notice not taken by his channel, or something
//      the page still sends after SEND_WAIT_MS: the drill is called off, the lead is told so,
//      and nothing stopped. Called off is not today's drill.
//   4. The drill goes in the ledger (data/drill.json), then the server's own file writes get a
//      moment to end, and then, with nothing awaited in between: the look again, the marker,
//      and exit. A marker that can't be written (a full disk) is no drill: the ledger is put back.
//   5. launchd starts the server; the new process waits out the marker, dark (drill-gate.mjs).
//   6. Back: `load` closes the open drill as back, with what the gate saw. The page asks the
//      three questions; an answer can change until the result is closed, SETTLE_MS after the
//      last of the three (or CLOSE_MS after the return, with what there is). The optional
//      fourth, a test notification TAIL_DELAY_MS after a tap, holds the closing for its answer
//      up to TAIL_WAIT_MS.
//   7. Closed: the result (drill-text.mjs, drillResult) is fixed, goes to the Feed once, and to
//      the lead as one event, offered again at each pass until it is made.
//
// A plan lives in memory only: a server stopped in the notice minute forgets it, and nothing
// goes dark. The ledger holds a note of the plan for that minute (`planned`), which makes
// nothing dark: the next process reads it, tells the lead that the drill he was told of never
// went dark, and drops it. Only a drill that went dark is kept, the last KEEP of them; the
// newest stays on the page whatever its age.
import { randomBytes } from 'node:crypto';
import { DARK_MS, MAX_DARK_MS, VERSION as MARKER_VERSION, writeMarker, monoNow } from './drill-gate.mjs';
import { QUESTIONS, READY_ITEMS, OFF_WHY, drillResult, isShort, localDay, dayOf, feedStart, feedOff, feedResult } from './drill-text.mjs';

export const VERSION = 1;
export const FILE_MAX_BYTES = 32 * 1024;
export const KEEP = 12;
export const NOTICE_MS = 60e3;
export const START_MIN_UP_MS = 2 * 60e3;
export const STARTS_HOURLY = 3;
// What the page still sends gets this long to end at the dark time, looked at this often.
export const SEND_WAIT_MS = 5e3;
export const SEND_LOOK_MS = 100;
// And the server's own file writes this long (as far as Node says: a best effort).
export const QUIET_WAIT_MS = 2e3;
export const QUIET_LOOK_MS = 25;
export const SETTLE_MS = 2 * 60e3;
export const CLOSE_MS = 60 * 60e3;
export const TAIL_DELAY_MS = 30e3;
export const TAIL_WAIT_MS = 10 * 60e3;
// The result is offered to the lead for this long after it closed.
export const TELL_FOR_MS = 24 * 3600e3;
export const OFF_SHOWN_MS = 10 * 60e3;
export const PASS_MS = 30e3;
// The server's exit code when it goes dark: not 0, so launchd starts it again under any
// KeepAlive rule that restarts a failed run, and one of its own, to be told from the
// watchdog's 1 in launchd's record.
export const DRILL_EXIT = 75;
const HOUR = 3600e3;
const ID = /^[0-9a-f]{16}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const errorOf = err => err?.code ?? err?.name ?? 'error';
const isAnswer = v => v === 'yes' || v === 'no';
const time = v => (Number.isFinite(v) ? v : null);

export const HOLDS = Object.freeze(['planned', 'today', 'often', 'young', 'launchd', 'release', 'restart', 'update', 'unread', 'card', 'channel']);
export const DRILL_WORDS = Object.freeze({
  planned: 'A fire drill is already about to start.',
  today: 'One fire drill a day. The next can start tomorrow.',
  often: 'That is a lot of starts for one hour. Try again later.',
  young: 'JarvisOS has only just started. Try again in two minutes.',
  launchd: 'This server was not started by the Mac itself, so nothing would bring it back. No drill from here.',
  release: "A release is running, or the Mac can't tell whether one is. Try again once that is over.",
  restart: 'JarvisOS is updating. Try again once it is done.',
  update: 'An update is waiting. Put it in first.',
  unread: "Whether an update is waiting can't be told right now. Try again in a minute.",
  card: 'An approval card or a prompt is waiting. Answer it first: nothing can be answered here while JarvisOS is dark.',
  channel: "Jarvis is not connected to JarvisOS now, so he can't be told. Try again when he is.",
  sending: 'Something is still being sent or saved. Try again in a moment.',
  ready: 'What is ready changed since this page last looked, so nothing was started. Read it again, then start.',
  told: "Jarvis could not be told, so nothing was started.",
  none: 'That fire drill is not the one on the Mac mini now.',
  closed: 'That result has gone to Jarvis already. Tell him in Chat if it is not right.',
  answer: 'That is not one of the questions.',
  early: 'Answer the three questions first.',
  tailed: 'The test notification for this drill was asked for already.',
  unsaved: 'The Mac could not save that, so nothing changed. Try again.'
});

// One kept drill, or null for one that is not whole. Only drills that went dark are kept.
function recordOf(d) {
  if (!isObject(d) || typeof d.id !== 'string' || !ID.test(d.id) || !['dark', 'back'].includes(d.state)) return null;
  if (!Number.isFinite(d.askedAt) || !Number.isFinite(d.darkAt) || !Number.isFinite(d.until) || !(d.until > d.darkAt) || d.until - d.darkAt > MAX_DARK_MS) return null;
  if (d.state === 'back' && !Number.isFinite(d.backAt)) return null;
  const tail = isObject(d.tail) && Number.isFinite(d.tail.askedAt) ? { askedAt: d.tail.askedAt, sent: ['sent', 'failed'].includes(d.tail.sent) ? d.tail.sent : null, a: isAnswer(d.tail.a) ? d.tail.a : null } : null;
  return {
    id: d.id, state: d.state,
    by: typeof d.by === 'string' ? d.by.slice(0, 80) : null,
    askedAt: d.askedAt, darkAt: d.darkAt, until: d.until,
    notReady: READY_ITEMS.filter(k => Array.isArray(d.notReady) && d.notReady.includes(k)),
    runs: Number.isSafeInteger(d.runs) && d.runs >= 0 ? d.runs : null,
    backAt: d.state === 'back' ? d.backAt : null,
    gate: typeof d.gate === 'string' ? d.gate.slice(0, 40) : null,
    darkFor: d.state !== 'back' ? null : Number.isFinite(d.darkFor) && d.darkFor >= 0 ? d.darkFor : d.backAt - d.darkAt,
    answers: Object.fromEntries(QUESTIONS.map(q => [q, isAnswer(d.answers?.[q]) ? d.answers[q] : null])),
    answeredAt: time(d.answeredAt), tail,
    closedAt: time(d.closedAt), fedAt: time(d.fedAt), toldAt: time(d.toldAt)
  };
}

// `store` is lib/sent-store.mjs's on data/drill.json. `gate` is lib/drill-first.mjs's answer:
// what this process found at the marker's place before it did anything else.
// `checks`, each asked at the moment it matters:
//   cards()      how many approval cards or prompts wait now
//   sending()    how many writes the page has open (lib/open-writes.mjs)
//   channel()    whether the lead's channel is connected
//   delivered(seq)  whether his channel took the message with that seq
//   runs()       how many agent runs are live, or null when that is not known
//   ready()      { backup, counted, discord }, each true when in place (may be async)
//   release()    whether a release started from the page runs (lib/release-run.mjs)
//   restart()    whether a restart of this server is under way
//   update()     whether a landed server change waits for its restart: 'none', 'waiting', or
//                anything else for "can't tell", as `lookUpdate()` last found it (async; asked
//                for the page, at the start and at the dark time)
//   launchd()    whether launchd started this process, so that it starts it again
//   busy()       whether a file write of this process is in flight, as far as Node says, or a
//                notification on its way to the push service
// `tell(fields)` makes the lead's event ({ status, seq }); `feed(line)` puts a line in the Feed;
// `push(deviceId)` sends the test notification ({ outcome }); `exit(code)` ends the process.
export function createDrill({
  store, markerPath, gate = { held: false, found: 'none' }, startedAt,
  now = Date.now, mono = monoNow, checks = {},
  tell = async () => ({ status: 'off' }), feed = () => {}, push = async () => ({ outcome: 'off' }),
  exit = code => process.exit(code), write = writeMarker,
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t),
  pause = ms => new Promise(ok => { setTimeout(ok, ms); }),
  newId = () => randomBytes(8).toString('hex'), log = console.log
}) {
  const ask = (name, fallback) => { try { const v = checks[name]?.(); return v === undefined ? fallback : v; } catch { return fallback; } };
  const cards = () => { const n = ask('cards', 1); return Number.isFinite(n) ? n : 1; };
  const sending = () => { const n = ask('sending', 1); return Number.isFinite(n) ? n : 1; };
  // The hold a landed change makes, or null. Only a plain 'none' is none.
  const updateHold = () => { const u = ask('update', 'unknown'); return u === 'none' ? null : u === 'waiting' ? 'update' : 'unread'; };
  const lookUpdate = async () => { try { await checks.lookUpdate?.(); } catch { /* what update() says then */ } };
  const runs = () => { const n = ask('runs', null); return Number.isSafeInteger(n) && n >= 0 ? n : null; };

  let drills = [];      // the kept ones, oldest first
  let plan = null;      // { id, by, askedAt, darkAt, until, notReady, runs, seq, timer }
  let lastOff = null;   // { id, at, why }: the last one called off, for the page
  let starts = [];      // when each start was taken, for the hourly limit
  let dirty = false, failSaid = false;
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  // What the ledger keeps of a plan: a note that the lead was told of one, so that a process
  // started in the notice minute can tell him it never went dark. It makes nothing dark.
  let note = null;      // { id, at, darkAt, until }
  const save = () => store.write({ v: VERSION, drills: drills.slice(-KEEP), ...(note === null ? {} : { planned: note }) });
  async function saveQuietly() {
    try { await save(); dirty = false; failSaid = false; return true; } catch (err) {
      dirty = true;
      if (!failSaid) log(`drill: the ledger could not be written (${errorOf(err)}); tried again at the next look`);
      failSaid = true;
      return false;
    }
  }

  const last = () => drills.at(-1) ?? null;
  const darkToday = at => drills.some(d => localDay(d.darkAt) === localDay(at));

  // What stands in the way of a start now, as keys of HOLDS, in that order.
  function holds(at = now()) {
    const out = [];
    if (plan !== null) out.push('planned');
    if (darkToday(at)) out.push('today');
    if (starts.filter(t => at - t < HOUR).length >= STARTS_HOURLY) out.push('often');
    if (!(at - startedAt >= START_MIN_UP_MS)) out.push('young');
    if (ask('launchd', false) !== true) out.push('launchd');
    if (ask('release', true) !== false) out.push('release');
    if (ask('restart', true) !== false) out.push('restart');
    const landed = updateHold();
    if (landed !== null) out.push(landed);
    if (cards() > 0) out.push('card');
    if (ask('channel', false) !== true) out.push('channel');
    return out;
  }

  async function notReady() {
    let r = null;
    try { r = await checks.ready?.(); } catch { r = null; }
    return READY_ITEMS.filter(k => r?.[k] !== true);
  }

  // What stops a planned drill at the dark time, or null. Nothing here waits.
  function standing(p) {
    if (ask('release', true) !== false) return 'release';
    if (ask('restart', true) !== false) return 'restart';
    const landed = updateHold();
    if (landed !== null) return landed;
    if (cards() > 0) return 'card';
    if (ask('channel', false) !== true) return 'channel';
    // The notice he got a minute ahead: taken by his channel, or the drill is not his to meet.
    if (p.seq === null) return 'untold';
    let took = false;
    try { took = checks.delivered?.(p.seq) === true; } catch { took = false; }
    return took ? null : 'untold';
  }

  async function callOff(p, why) {
    if (plan === p) { clearTimer(p.timer); plan = null; }
    const at = now();
    lastOff = { id: p.id, at, why };
    if (note !== null) { note = null; await saveQuietly(); }
    log(`drill: fire drill ${p.id} called off before the dark (${OFF_WHY[why]}); the server did not stop`);
    try { const t = await tell({ kind: 'off', id: p.id, at, darkAt: p.darkAt, until: p.until, why }); if (t?.status !== 'made') log(`drill: the lead was not told that it was called off (${t?.status ?? 'none'})`); } catch (err) { log(`drill: the lead was not told that it was called off (${errorOf(err)})`); }
    try { await feed(feedOff({ why })); } catch { /* the Feed's own trouble */ }
  }

  // The dark time's start: steps 3 and 4 above.
  function go() {
    return serial(async () => {
      const p = plan;
      if (p === null) return 'none';
      await lookUpdate();
      let why = standing(p);
      if (why === null) {
        const by = mono() + SEND_WAIT_MS;
        while (sending() > 0 && mono() < by) await pause(SEND_LOOK_MS);
        if (sending() > 0) why = 'sending';
      }
      if (why !== null) { await callOff(p, why); return 'off'; }
      const darkAt = now();
      const record = recordOf({ id: p.id, state: 'dark', by: p.by, askedAt: p.askedAt, darkAt, until: darkAt + DARK_MS, notReady: p.notReady, runs: p.runs });
      const noted = note;
      drills.push(record);
      note = null;
      try { await save(); } catch (err) {
        drills.pop();
        note = noted;
        log(`drill: the ledger could not be written (${errorOf(err)}), so nothing goes dark`);
        await callOff(p, 'unsaved');
        return 'off';
      }
      await lookUpdate();
      const quietBy = mono() + QUIET_WAIT_MS;
      while (ask('busy', false) === true && mono() < quietBy) await pause(QUIET_LOOK_MS);
      // From here to the exit nothing is awaited: no request, card or write can come between.
      why = standing(p) ?? (sending() > 0 ? 'sending' : null);
      if (why === null) {
        const from = now();
        try {
          write(markerPath, { v: MARKER_VERSION, id: p.id, from, until: from + DARK_MS, mono: mono() });
        } catch (err) {
          log(`drill: the marker could not be written (${errorOf(err)}), so nothing goes dark`);
          why = 'unsaved';
        }
        if (why === null) {
          plan = null;
          log(`drill: fire drill ${p.id} goes dark now for ${DARK_MS / 60e3} minutes; this process exits (${DRILL_EXIT}) and the next one waits until ${new Date(from + DARK_MS).toISOString()} before it opens anything`);
          exit(DRILL_EXIT);
          return 'dark';
        }
      }
      drills.pop();
      await saveQuietly();
      await callOff(p, why);
      return 'off';
    });
  }

  // A result that is due is closed (its answers fixed, one Feed line), then told to the lead.
  async function settle(at) {
    const d = last();
    if (d === null || d.state !== 'back') return;
    if (d.closedAt === null) {
      const all = QUESTIONS.every(q => d.answers[q] !== null);
      const tailOpen = d.tail !== null && d.tail.a === null && at - d.tail.askedAt < TAIL_WAIT_MS;
      const due = at - d.backAt >= CLOSE_MS || (all && !tailOpen && d.answeredAt !== null && at - d.answeredAt >= SETTLE_MS);
      if (!due) return;
      d.closedAt = at;
      if (!(await saveQuietly())) { d.closedAt = null; return; }
      log(`drill: the result of fire drill ${d.id} is closed: ${drillResult(viewOfResult(d)).state}`);
    }
    if (d.fedAt === null) {
      d.fedAt = at;
      await saveQuietly();
      try { await feed(feedResult(viewOfResult(d))); } catch { /* the Feed's own trouble */ }
    }
    if (d.toldAt === null && at - d.closedAt < TELL_FOR_MS) {
      let t = null;
      try { t = await tell({ kind: 'result', id: d.id, at: d.closedAt, darkAt: d.darkAt, until: d.until, backAt: d.backAt, darkFor: d.darkFor, notReady: d.notReady, answers: d.answers, tail: d.tail?.a ?? null }); } catch { t = null; }
      if (t?.status === 'made' || t?.status === 'refused') {
        d.toldAt = at;
        await saveQuietly();
        if (t.status === 'refused') log(`drill: the result of fire drill ${d.id} is not a line the events take; the lead was not told`);
      }
    }
  }
  const viewOfResult = d => ({ darkAt: d.darkAt, darkFor: d.darkFor, answers: d.answers, notReady: d.notReady, tail: d.tail?.a ?? null });

  return {
    // Reads the ledger; a drill left dark is back now, with what the gate saw of it.
    load() {
      return serial(async () => {
        const kept = await store.read();
        drills = (Array.isArray(kept.drills) ? kept.drills : []).map(recordOf).filter(Boolean).sort((a, b) => a.darkAt - b.darkAt).slice(-KEEP);
        let closed = 0;
        for (const d of drills) {
          if (d.state !== 'dark') continue;
          const mine = isObject(gate) && gate.id === d.id;
          d.state = 'back';
          d.backAt = Math.max(startedAt, d.darkAt);
          d.gate = mine && gate.held === true ? String(gate.ended) : mine ? `spent:${gate.why}` : 'unseen';
          if (mine && Number.isFinite(gate.from) && Number.isFinite(gate.until) && gate.until > gate.from && gate.until - gate.from <= MAX_DARK_MS) { d.darkAt = gate.from; d.until = gate.until; d.backAt = Math.max(startedAt, d.darkAt); }
          // How long it was gone, which the result asks: by the clock that only runs forward, from the
          // marker on, where the gate measured it; else from the drill's line to this process's start.
          d.darkFor = mine && Number.isFinite(gate.dark) && gate.dark >= 0 ? gate.dark : d.backAt - d.darkAt;
          closed++;
          log(`drill: fire drill ${d.id} is over: dark from ${new Date(d.darkAt).toISOString()}, back now (${d.gate}); the page asks what reached him`);
        }
        // A plan the lead was told of, and no drill of that id: the server stopped in the
        // notice minute and nothing went dark. He is told so, once, and the note goes.
        const kp = kept.planned;
        const lost = isObject(kp) && typeof kp.id === 'string' && ID.test(kp.id) && Number.isFinite(kp.darkAt) && Number.isFinite(kp.until) && kp.until > kp.darkAt && kp.until - kp.darkAt <= MAX_DARK_MS && !drills.some(d => d.id === kp.id);
        if (closed > 0 || kp !== undefined) await saveQuietly();
        if (lost) {
          const at = now();
          lastOff = { id: kp.id, at, why: 'stopped' };
          log(`drill: fire drill ${kp.id} never went dark (${OFF_WHY.stopped}); the lead is told`);
          try { const t = await tell({ kind: 'off', id: kp.id, at, darkAt: kp.darkAt, until: kp.until, why: 'stopped' }); if (t?.status !== 'made') log(`drill: the lead was not told that it never went dark (${t?.status ?? 'none'})`); } catch (err) { log(`drill: the lead was not told that it never went dark (${errorOf(err)})`); }
          try { await feed(feedOff({ why: 'stopped' })); } catch { /* the Feed's own trouble */ }
        }
        return { drills: drills.length, back: closed };
      });
    },

    holds,
    lookUpdate,
    notReady,

    // The page's picture. `device` is the one that asks.
    async view(at = now()) {
      await lookUpdate();
      const d = last();
      const off = lastOff !== null && at - lastOff.at < OFF_SHOWN_MS ? { id: lastOff.id, why: lastOff.why, at: lastOff.at } : null;
      return {
        darkMs: DARK_MS, noticeMs: NOTICE_MS, maxMs: MAX_DARK_MS,
        holds: holds(at), notReady: await notReady(), runs: runs(),
        plan: plan === null ? null : { id: plan.id, darkAt: plan.darkAt, until: plan.until, by: plan.by },
        off,
        last: d === null || d.state !== 'back' ? null : {
          id: d.id, day: dayOf(d.darkAt), darkAt: d.darkAt, until: d.until, backAt: d.backAt, gate: d.gate,
          notReady: d.notReady, short: isShort(d.darkFor), answers: { ...d.answers },
          tail: d.tail === null ? null : { askedAt: d.tail.askedAt, sent: d.tail.sent, a: d.tail.a },
          open: d.closedAt === null, told: d.toldAt !== null,
          result: drillResult(viewOfResult(d))
        }
      };
    },

    // Step 1 and 2, after Face ID. `knowing` is what the page showed as not ready.
    start({ by, knowing = [] }) {
      return serial(async () => {
        await lookUpdate();
        const at = now();
        const held = holds(at);
        if (held.length > 0) return { ok: false, status: 409, code: held[0], error: DRILL_WORDS[held[0]] };
        const missing = await notReady();
        const said = Array.isArray(knowing) ? knowing : [];
        if (said.length !== missing.length || said.some((k, i) => k !== missing[i])) return { ok: false, status: 409, code: 'ready', error: DRILL_WORDS.ready };
        // The tap's own request is one of the page's writes.
        if (sending() > 1) return { ok: false, status: 409, code: 'sending', error: DRILL_WORDS.sending };
        const id = newId();
        const p = { id, by: typeof by === 'string' ? by.slice(0, 80) : null, askedAt: at, darkAt: at + NOTICE_MS, until: at + NOTICE_MS + DARK_MS, notReady: missing, runs: runs(), seq: null, timer: null };
        // The note first: a disk that takes no write is found here, with nothing told and nothing dark.
        note = { id, at, darkAt: p.darkAt, until: p.until };
        try { await save(); } catch (err) {
          note = null;
          log(`drill: no fire drill: the ledger could not be written (${errorOf(err)})`);
          return { ok: false, status: 507, code: 'unsaved', error: DRILL_WORDS.unsaved };
        }
        let t = null;
        try { t = await tell({ kind: 'going', id, at, darkAt: p.darkAt, until: p.until, runs: p.runs, notReady: missing }); } catch { t = null; }
        if (t?.status !== 'made') {
          note = null;
          await saveQuietly();
          log(`drill: no fire drill: the lead could not be told (${t?.status ?? 'failed'})`);
          return { ok: false, status: 409, code: 'told', error: DRILL_WORDS.told };
        }
        p.seq = Number.isInteger(t.seq) ? t.seq : null;
        starts = [...starts.filter(s => at - s < HOUR), at];
        plan = p;
        lastOff = null;
        p.timer = setTimer(() => { go().catch(err => log(`drill: the dark time's start failed (${errorOf(err)}); nothing went dark`)); }, Math.max(0, p.darkAt - now()));
        p.timer?.unref?.();
        log(`drill: fire drill ${id} started with Face ID on ${p.by ?? 'a device'}; the lead is told; dark at ${new Date(p.darkAt).toISOString()} for ${DARK_MS / 60e3} minutes${missing.length > 0 ? `; a practice run (not ready: ${missing.join(', ')})` : ''}`);
        try { await feed(feedStart({ device: p.by ?? 'a device', darkAt: p.darkAt, until: p.until, notReady: missing })); } catch { /* the Feed's own trouble */ }
        return { ok: true, id };
      });
    },

    // Called off by the owner in the notice minute.
    cancel({ id }) {
      return serial(async () => {
        if (plan === null || plan.id !== id) return { ok: false, status: 409, code: 'none', error: DRILL_WORDS.none };
        await callOff(plan, 'owner');
        return { ok: true };
      });
    },

    go,

    // One answer, Yes or No (or null to take it back), while the result is open. `q` is one of
    // QUESTIONS, or 'tail' once its test notification was asked for.
    answer({ id, q, a }) {
      return serial(async () => {
        const d = last();
        if (d === null || d.state !== 'back' || d.id !== id) return { ok: false, status: 409, code: 'none', error: DRILL_WORDS.none };
        if (d.closedAt !== null) return { ok: false, status: 409, code: 'closed', error: DRILL_WORDS.closed };
        if (!(a === null || isAnswer(a)) || !(QUESTIONS.includes(q) || (q === 'tail' && d.tail !== null))) return { ok: false, status: 400, code: 'answer', error: DRILL_WORDS.answer };
        const was = q === 'tail' ? d.tail.a : d.answers[q];
        const wasAt = d.answeredAt;
        if (q === 'tail') d.tail.a = a; else d.answers[q] = a;
        d.answeredAt = now();
        if (!(await saveQuietly())) {
          if (q === 'tail') d.tail.a = was; else d.answers[q] = was;
          d.answeredAt = wasAt;
          return { ok: false, status: 507, code: 'unsaved', error: DRILL_WORDS.unsaved };
        }
        return { ok: true };
      });
    },

    // The optional fourth: one test notification to the device that asks, TAIL_DELAY_MS later,
    // so that he can turn Tailscale off first. Once a drill.
    tail({ id, deviceId }) {
      return serial(async () => {
        const d = last();
        if (d === null || d.state !== 'back' || d.id !== id) return { ok: false, status: 409, code: 'none', error: DRILL_WORDS.none };
        if (d.closedAt !== null) return { ok: false, status: 409, code: 'closed', error: DRILL_WORDS.closed };
        if (!QUESTIONS.every(q => d.answers[q] !== null)) return { ok: false, status: 409, code: 'early', error: DRILL_WORDS.early };
        if (d.tail !== null) return { ok: false, status: 409, code: 'tailed', error: DRILL_WORDS.tailed };
        d.tail = { askedAt: now(), sent: null, a: null };
        if (!(await saveQuietly())) { d.tail = null; return { ok: false, status: 507, code: 'unsaved', error: DRILL_WORDS.unsaved }; }
        const t = setTimer(() => {
          Promise.resolve().then(() => push(deviceId)).then(r => r?.outcome === 'sent', () => false).then(sent => serial(async () => {
            if (last() !== d || d.tail === null) return;
            d.tail.sent = sent ? 'sent' : 'failed';
            log(`drill: the test notification of fire drill ${d.id} ${sent ? 'went out' : 'could not be sent'}`);
            await saveQuietly();
          })).catch(() => {});
        }, TAIL_DELAY_MS);
        t?.unref?.();
        return { ok: true, at: d.tail.askedAt + TAIL_DELAY_MS };
      });
    },

    // Every PASS_MS: a ledger write that failed is tried again, and a result that is due goes out.
    pass(at = now()) {
      return serial(async () => {
        if (dirty) await saveQuietly();
        await settle(at);
      });
    },

    planned: () => plan !== null,
    // Announced, or back with its questions still open (an hour at most): a restart of this server
    // that nobody taps for waits for that (lib/heal-restart.mjs).
    busy: () => plan !== null || (last() !== null && last().closedAt === null),
    // The kept drills that are over, oldest first, as "Discord: what is left" reads them
    // (lib/retire.mjs): the result as its own sentence has it, what he said of the backup alert,
    // and whether his answers are final.
    results: () => drills.filter(d => d.state === 'back').map(d => ({ darkAt: d.darkAt, state: drillResult(viewOfResult(d)).state, alert: d.answers.alert, closed: d.closedAt !== null }))
  };
}
