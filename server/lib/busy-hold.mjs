// A message sent while the lead is in the middle of a step counts (2026-12-30). Claude Code hands a
// channel message that comes during a running turn to the session between two steps, inside a note that
// says it is not from its user, so the lead rightly acts on nothing in it. One that comes while the
// session is at rest begins a turn of its own and reads as the owner's. So the owner's messages wait
// here until the lead's turn is over (lib/chat-socket.mjs, the inbound stream) and go then, each as the
// line it would have been. Only WHEN a message is handed over changes: never its words, its device, its
// time, the late rule, or what may approve.
//
//   waits            one that is plainly an OK (lib/ok-words.mjs), in any turn, and one that asks for one step
//                    in plain words ("and restart the pump"), under the rule for it below; any other of the
//                    owner's chat messages only in a turn that something else began (a report, an event),
//                    and when nothing of his reached him in the last LATELY_MS. In their order
//   never waits      one whose first word is "stop" or "wait"; an approval card's answer; a stop by Face
//                    ID; an event; anything a stream sends as it catches up. What waits in front of one
//                    of these goes first, right then: the channel drops a line whose number is below one
//                    it has had, so nothing may overtake. But an Allow leaves the plain OKs waiting
//                    (staysBehind): a card is open in the middle of a step, so its answer took them there
//                    with it, where they don't count (12-30). The store gives its line the lower number
//                    (lib/chat-store.mjs, lineOf). One with a limit or a take-back in any line ("C&P.
//                    Don't publish the ferns") goes with it as before, since the step goes on. A Deny is
//                    a no, and takes all of them along
//   until            the turn's end, or HOLD_MAX_MS after his tap, whichever is first
//
// A take-back must never wait here while the lead acts on the message it takes back. So:
//
// - Whenever one goes, every message up to the last that is no plain OK goes with it, in one go. Only
//   plain OKs ever stay behind, each for a turn of its own.
// - One that more of his follow in the same go says so to the lead (lib/waited-note.mjs, moreNote): he
//   does nothing that needs an OK before he has read them.
// - For LATELY_MS after any message of his, a "stop" too, his answer to an approval card or his stop by
//   Face ID, only plain OKs wait, whoever began the turn: what it let start may go on in the turn after its
//   own. Its words are not asked: "publish it" starts as much as a C&P does.
// - Within LATELY_MS of one that may be an OK, an OK that may change that one (it says which, or a line of
//   it begins as a take-back does) is no plain one. Here the words are asked, or a "b" or a "C&P 2" that
//   answers a question of a minute ago would never wait. A tap whose text is the server's own and approves
//   nothing (tapThatApprovesNothing) is no such OK, whatever words are in it (2026-12-31: "This is not an OK
//   for it" read as one). Only an OK with a limit or a take-back in it goes at once behind it, as ever.
// - One that asks for one step counts as a plain OK only when it can't be a correction (2026-12-31). A step with a
//   limit, a place, a time, a choice or a question in it is none (stepOf). For any other each message of his of the
//   last while is looked at (mayChangeStep): behind one that names the same kind of step it goes at once ("land the
//   ferns", then "land the hedge"). Behind any other it waits when he says that it comes on top and names the thing
//   ("and restart the pump"), when it begins as a yes, or when what stands before it is only a C&P. Messages from
//   before the lead's last question are not asked when that question offered this very step (askedAt): then it is
//   the answer. The lead's own words are read for nothing else.
//
// The words decide only when a message goes, never whether it approves anything: that is the lead's to
// read. One taken wrongly for no OK arrives as every message did before.
//
// "A turn is open", and what began it, is read from the lead's own session file (createTurnReader), and
// the hooks' Stop (lib/lead-turn.mjs) can only end a wait sooner. No reading, or any doubt (no file, a
// link, two files, a look that takes too long, the clock set back), and all of them go at once, as before.
//
// Two waits are this file's own, both short and inside the four minutes. SETTLE_MS: when something else
// was in Claude Code's queue, the next turn begins right after the last one's end, and a message handed
// over in that moment would land in the middle of it. HANDED_MS: a message that was just handed over
// begins a turn that the file does not show yet.
//
// A page from before all this calls a message stuck after two minutes, with the way to restart the lead
// beside it. `limit()` is the server's word for how long one may wait now: OLD_PAGE_MAX_MS while such a
// page is open anywhere.
//
// Nothing of a message is kept, logged or written here.
import { open as fsOpen, lstat as fsLstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { isInterruption } from './parse-transcript.mjs';
import { tappedAtOf } from './chat-late.mjs';
import { lineOf } from './chat-store.mjs';
import { addsOne, asksAnything, asksFor, isPlainOk, limitsMore, mayBeOk, mayChangeOne, mayChangeStep, setsLimit, stepOf } from './ok-words.mjs';
import { askAgainOf } from './refused-note.mjs';
import { hourOf, undoOf } from './coming-note.mjs';
import { noOf, planOf } from './ready-note.mjs';
import { plainOf } from './ref-note.mjs';
import { storyOf } from './story-note.mjs';

// The off switch: false, and every message goes at once. The kill file beside the sockets does the same
// with no restart (server.mjs), for one that waits already as well.
export const HOLD_ON = true;
export const BUSY_HOLD_KILL_FILE = 'busy-hold-off';
// A minute inside the late line (lib/chat-late.mjs, STALE_SEND_MS), so no wait here makes a message late.
export const HOLD_MAX_MS = 4 * 60e3;
// Under the two minutes after which an older page says a message did not get through.
export const OLD_PAGE_MAX_MS = 100e3;
// A landing with its card and its checks is done well within this.
export const LATELY_MS = 20 * 60e3;
// How far back his messages are looked at for a step that does not say that it comes on top: it may correct one
// of a longer turn.
export const STEP_LATELY_MS = 60 * 60e3;
// How long the reading may be lost before the log says so.
export const UNKNOWN_SAY_MS = 5 * 60e3;
export const LOOK_MS = 100;
export const SETTLE_MS = 250;
export const HANDED_MS = 1e3;
// A look that takes longer than this is no reading.
export const LOOK_LIMIT_MS = 1e3;
// A wait shorter than this is not shown on the page.
export const SHOW_MS = 400;

const KIB = 1024;
// How much of the file's end is read to find the last row that says something, each when the one before
// had none; and the most new bytes read on from the last look.
export const TAILS = Object.freeze([64 * KIB, 1024 * KIB, 8 * 1024 * KIB]);
// The Stop hook's time is taken as it runs, a moment after the end it tells of, and the next turn may
// have begun by then: a prompt this close before it is that next turn's, not the one that ended.
export const HOOK_SLACK_MS = 1e3;

const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const realFs = { open: fsOpen, lstat: fsLstat };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const UNKNOWN = Object.freeze({ is: 'unknown', at: null });

// ---- the reading ----

const OVER = new Set(['end_turn', 'stop_sequence', 'refusal']);
// What a session writes for a command of its own that asks the model nothing.
const LOCAL = /^\s*<(?:local-command-|command-name>|bash-(?:input|stdout|stderr)>)/;
const textOf = c => (typeof c === 'string' ? c : Array.isArray(c) && c[0]?.type === 'text' && typeof c[0].text === 'string' ? c[0].text : '');

// What one row of a session file says of the session's own turn: { open, at, prompt }, or null when it
// says nothing. `prompt`: the row is a prompt or a tool's result.
export function turnRow(d) {
  if (!isObject(d) || d.isSidechain === true) return null;
  const at = Date.parse(d.timestamp ?? '');
  if (!Number.isFinite(at)) return null;
  if (d.type === 'assistant' && isObject(d.message)) return { open: !OVER.has(d.message.stop_reason), at, prompt: false };
  if (d.type === 'system') return d.subtype === 'turn_duration' ? { open: false, at, prompt: false } : null;
  if (d.type !== 'user' || !isObject(d.message) || d.isCompactSummary === true) return null;
  if (isInterruption(d.message)) return { open: false, at, prompt: false };
  return LOCAL.test(textOf(d.message.content)) ? null : { open: true, at, prompt: true };
}

// Whether a row that opens a turn is something else's than the owner's: a run's report, an event, the
// channel's word of a card or of a reply that did not reach him as sent. False for his own message, in
// the chat or elsewhere, and for anything not known, since then less is held: a new tag of the channel's
// own needs its name here. A row with an origin always begins a turn: what comes during one is an
// attachment.
const NOT_HIS = new Set(['jos-events', 'jos-cards', 'jos-unsent']);
const begins = d => d?.type === 'user' && typeof d.origin?.kind === 'string';
export function beganByOther(d) {
  if (!begins(d)) return false;
  if (d.origin.kind === 'task-notification' || d.origin.kind === 'peer') return true;
  return d.origin.kind === 'channel' && NOT_HIS.has(/^\s*<channel [^>]*?\bchat_id="([^"]*)"/.exec(textOf(d.message?.content))?.[1]);
}

// How the session got one of the owner's messages: 'own' (it began a turn) or 'midStep' (it came in the
// note), or null for any other row that names it.
export function handedRow(d) {
  if (!isObject(d) || d.isSidechain === true) return null;
  if (d.type === 'user' && d.origin?.kind === 'channel') return 'own';
  return d.type === 'attachment' && d.attachment?.type === 'queued_command' && d.attachment.origin?.kind === 'channel' ? 'midStep' : null;
}

const mayTell = line => line.includes('"assistant"') || line.includes('"user"') || line.includes('"turn_duration"');
const parse = line => { try { return JSON.parse(line); } catch { return null; } };

// The lead's session file, read on from where the last look ended. `leads()` is the sessions pass's
// list ([{ sessionId, mains }], lib/card-watch.mjs, leadFiles), `endedAt(sessionId)` when the hooks last
// said a turn of it ended (or null), `watch` the count of how his messages arrived
// (lib/handed-count.mjs: `ids()` it still looks for, `saw(id, how)`).
//
// `look(since)`: the one file of the lead's written since `since` (when his channel's process started,
// so a session before this one is never read as open). None, two, or one that is no plain file of this
// user's: not known.
export function createTurnReader({ leads = () => [], endedAt = () => null, watch = null, fs = realFs, tails = TAILS, uid = process.getuid() } = {}) {
  // { path, ino, pos, last, other }: read whole up to `pos`, always the start of a line; `other`: what
  // began the turn that is open (beganByOther), null while the rows read so far don't say.
  let file = null;
  let going = null;     // a look under way: two never read at once

  async function pick(since) {
    let found = null;
    for (const s of leads() ?? []) {
      if (!isObject(s) || typeof s.sessionId !== 'string' || !Array.isArray(s.mains)) continue;
      for (const path of s.mains) {
        let st = null;
        try { st = await fs.lstat(path); } catch { continue; }
        if (st.mtimeMs < since) continue;
        if (!st.isFile() || found !== null) return null;
        found = { path, sessionId: s.sessionId };
      }
    }
    return found;
  }

  async function bytes(fh, from, to) {
    const buf = Buffer.allocUnsafe(to - from);
    let got = 0;
    while (got < buf.length) {
      const { bytesRead } = await fh.read(buf, got, buf.length - got, from + got);
      if (!(bytesRead > 0)) break;
      got += bytesRead;
    }
    return buf.subarray(0, got);
  }
  // The whole lines in `buf`, and how many bytes they take: a line still being written waits.
  function whole(buf) {
    const end = buf.lastIndexOf(0x0a) + 1;
    return { lines: buf.toString('utf8', 0, end).split('\n'), end };
  }
  // `last`: the last row in `lines` that says something of the turn, or null. `other`: whether the turn
  // it is in was begun by something else than him; null when no row here began or ended one. The rows
  // that name a message of his that is still looked for are told to the count.
  function judge(lines) {
    const ids = watch?.ids() ?? [];
    if (ids.length > 0) {
      for (const line of lines) {
        const named = ids.filter(id => line.includes(id));
        const how = named.length > 0 ? handedRow(parse(line)) : null;
        if (how !== null) for (const id of named) watch.saw(id, how);
      }
    }
    let last = null;
    for (let i = lines.length - 1; i >= 0; i--) {
      const d = mayTell(lines[i]) ? parse(lines[i]) : null;
      const row = turnRow(d);
      if (row === null) continue;
      last ??= row;
      // The end of the turn before it: whatever began this one has no origin, so it is not known.
      if (!row.open) return { last, other: false };
      if (begins(d)) return { last, other: beganByOther(d) };
    }
    return { last, other: null };
  }

  async function read(since) {
    const lead = await pick(since);
    if (lead === null) { file = null; return UNKNOWN; }
    let fh;
    try { fh = await fs.open(lead.path, OPEN_FLAGS); } catch { file = null; return UNKNOWN; }
    try {
      const st = await fh.stat();
      if (!st.isFile() || st.uid !== uid) { file = null; return UNKNOWN; }
      const most = tails[tails.length - 1];
      if (file === null || file.path !== lead.path || file.ino !== st.ino || st.size < file.pos || st.size - file.pos > most) {
        file = null;
        let last = null, other = null, pos = 0;
        for (const size of tails) {
          const from = Math.max(0, st.size - size);
          const buf = await bytes(fh, from, st.size);
          // A piece that begins inside a line: its first line is no line.
          const skip = from === 0 ? 0 : buf.indexOf(0x0a) + 1;
          const { lines, end } = whole(buf.subarray(skip));
          pos = from + skip + end;
          ({ last, other } = judge(lines));
          if (other !== null || from === 0) break;
        }
        file = { path: lead.path, ino: st.ino, pos, last, other };
      } else if (st.size > file.pos) {
        const { lines, end } = whole(await bytes(fh, file.pos, st.size));
        const { last, other } = judge(lines);
        // Rows that go on after an end, with nothing that says what began them.
        const goesOn = last === null || file.last?.open === true;
        file = { ...file, pos: file.pos + end, last: last ?? file.last, other: other ?? (goesOn ? file.other : false) };
      }
    } finally { await fh.close().catch(() => {}); }
    const { last, other } = file;
    if (last === null) return UNKNOWN;
    if (!last.open) return { is: 'over', at: last.at };
    let ended = null;
    try { ended = endedAt(lead.sessionId); } catch { ended = null; }
    return Number.isFinite(ended) && ended >= last.at + (last.prompt ? HOOK_SLACK_MS : 0) ? { is: 'over', at: ended } : { is: 'open', at: last.at, other: other === true };
  }

  return {
    look(since) {
      if (!Number.isFinite(since)) return Promise.resolve(UNKNOWN);
      going ??= read(since).catch(() => { file = null; return UNKNOWN; }).finally(() => { going = null; });
      return going;
    }
  };
}

// ---- the wait ----

// A typed stop is never held: its first word, whatever stands before it that is no letter or digit.
const STOP_WORD = /^[^\p{L}\p{N}]*(?:stop|wait)(?![\p{L}\p{N}])/iu;
export const isTypedStop = m => typeof m?.text === 'string' && STOP_WORD.test(m.text);
const isOk = m => isPlainOk(m) || stepOf(m) !== null;

// A tap he typed nothing for, whose text is the server's and which is no yes to anything: Ask me again, Not
// for an hour and its Undo, Not now and Plan the next five under Up next, In plain words, and Swap. Known by
// the record the server stored with it (`meta.ref`, each kind's own reader), so the same words typed by him
// are his. Left out, because the tap can be a yes: Yes, build it, a choice's letter, and whatever comes from
// a Needs you card or a failure's card.
const NO_YES = [askAgainOf, hourOf, undoOf, noOf, planOf, plainOf];
export const tapThatApprovesNothing = m => NO_YES.some(of => of(m) !== null) || storyOf(m)?.swap === true;

// `reader` is createTurnReader's. `off()` true: every message goes at once. `limit()`: how long one may
// wait now, at most HOLD_MAX_MS. `lately(t)`: what of his reached the server since `t`, his
// answers to cards and his stops by Face ID too (the store's ownerDidSince); `leadSaid(t)`: the lead's own chat
// messages since `t` (leadSaidSince). `onChange()` hears when the messages the page is told of (`held()`) change;
// `sent(m, { why, waited, ok })` as each message of his has gone: whether it waited, whether it is plainly an OK
// or asks for one step, and `why` it went then:
//   'atOnce'    no turn was open, or no reading
//   'hisTurn'   a turn that his own message began was open
//   'lately'    something else began the turn, and the lead may still be acting on something of his
//   'turnEnd'   it waited, and the turn ended
//   'together'  it went right behind one before it
//   'limit'     it waited as long as one may
//   'passed'    something that never waits came behind it
//   'unread'    it waited, and the reading was lost
//   'catchUp'   the stream had just opened
export function createBusyHold({
  reader, off = () => false, limit = () => HOLD_MAX_MS, lately = () => [], leadSaid = () => [], now = () => Date.now(), mono = () => performance.now(), on = HOLD_ON,
  onChange = () => {}, sent = () => {}, log = console.log,
  setTimer = (fn, ms) => { const t = setTimeout(fn, ms); t.unref?.(); return t; }, clearTimer = t => clearTimeout(t)
}) {
  let line = null;       // the open stream's
  let shown = [];
  const said = new Set();     // the failures the log has had already
  const listeners = new Set([onChange]);
  const tell = () => {
    const ids = line === null ? [] : line.waiting();
    if (ids.length === shown.length && ids.every((id, i) => id === shown[i])) return;
    shown = ids;
    for (const fn of listeners) try { fn(); } catch { /* a page's stream, never the message */ }
  };
  const went = (m, how) => { try { sent(m, how); } catch { /* the count, never the message */ } };
  const isOff = () => { if (!on) return true; try { return off() === true; } catch { return true; } };
  const longest = () => { let ms = null; try { ms = limit(); } catch { ms = null; } return Number.isFinite(ms) ? Math.min(HOLD_MAX_MS, ms) : OLD_PAGE_MAX_MS; };
  // Never expected, and said once each.
  const trouble = (what, err) => {
    if (!said.has(what)) log(`chat: ${what} (${err?.code ?? err?.name ?? 'error'})`);
    said.add(what);
  };
  // A reading, or UNKNOWN when it takes LOOK_LIMIT_MS; CUT when a shorter `limit` was over first.
  const CUT = Symbol('cut');
  const lookNow = (since, limit) => {
    let timer = null;
    const late = new Promise(resolve => { timer = setTimer(() => resolve(limit < LOOK_LIMIT_MS ? CUT : UNKNOWN), limit); });
    return Promise.race([reader.look(since), late]).catch(() => UNKNOWN).finally(() => clearTimer(timer));
  };

  // One stream's messages. `since`: when the channel's process started. `goes(m)`: whether the stream
  // would send a line for it now; `deliver(m, { waited, more })` sends it (or passes over one that has no
  // line), `more` being how many of his go right behind it. `push(m)` for each message in the store's order.
  function open({ since, goes, deliver }) {
    let queue = [];        // { m, his, ok, from, lag, waited }, in order; the first is always one of his
    let timer = null, looking = false, stopped = false;
    let handed = null;     // { at, until, his }: the last line that begins a turn if none runs

    // How long until it has waited as long as one may, from his tap, by the clock that says less.
    const left = e => longest() - Math.max(mono() - e.from + e.lag, now() - tappedAtOf(e.m));
    const ours = () => queue.filter(e => e.his);

    const go = (e, why, more) => {
      if (e.his || e.m.kind === 'event' || e.m.kind === 'stop') handed = { at: now(), until: mono() + HANDED_MS, his: e.m.kind !== 'event' };
      try { deliver(e.m, { waited: e.waited, more }); } catch (err) { trouble('handing a message to the lead failed', err); }
      if (e.his) went(e.m, { why, waited: e.waited, ok: isOk(e.m) });
    };
    // The first `n` go, in one go, and whatever without a line stands behind them.
    function release(n, why) {
      const all = queue.splice(0, n);
      while (queue.length > 0 && !queue[0].his) all.push(queue.shift());
      let more = all.filter(e => e.his).length;
      all.forEach((e, i) => {
        if (e.his) more -= 1;
        go(e, i > 0 && why === 'turnEnd' ? 'together' : e.waited || why === 'hisTurn' || why === 'lately' ? why : 'atOnce', more);
      });
    }
    // How many go when `n` do: nothing that is no plain OK stays behind one that goes.
    const reach = n => Math.max(n, queue.findLastIndex(e => e.his && !e.ok) + 1);

    // Whether `is` true of one of his since `t`, or of the last while.
    function hadSince(t, is) {
      try { return lately(t).some(is); } catch (err) { trouble('his last messages could not be read', err); return true; }
    }
    const hadLately = is => hadSince(now() - LATELY_MS, is);
    // The lead may still be acting on one that he was handed, whatever it says, or on a card's answer or a
    // stop. (One that waits here he was not handed.)
    const actsOnOne = () => hadLately(m => !queue.some(e => e.m.id === m.id));
    // No plain OK here: one that may change another. (Of chat messages alone: a stop's text is the server's
    // own, and may name a run by a word that reads as an OK.) Behind a tap that approves nothing, only one with
    // a limit in it: which of them an OK means ("C&P 2") can change nothing there.
    const holdsOk = m => (isPlainOk(m) ? !(mayChangeOne(m) && hadLately(x => x.kind === 'chat' && x.id !== m.id && mayBeOk(x) && (limitsMore(m) || !tapThatApprovesNothing(x)))) : holdsStep(m));
    // One step asked for ("and restart the pump"): as an OK, unless it may change what one of his let start.
    function holdsStep(m) {
      const step = stepOf(m);
      if (step === null) return false;
      const from = Math.max(now() - (addsOne(step) ? LATELY_MS : STEP_LATELY_MS), askedAt(m, step));
      return !hadSince(from, x => x.id !== m.id && !tapThatApprovesNothing(x) && mayChangeStep(step, x));
    }
    // When the lead offered that step, if his last question before the tap did, as it stood then; or 0. What came
    // before it is not what the answer to it could change.
    function askedAt(m, step) {
      const tapped = tappedAtOf(m);
      try {
        const last = leadSaid(now() - STEP_LATELY_MS).findLast(x => x.at < tapped && asksAnything(x.text));
        return last !== undefined && !(last.editedAt >= tapped) && asksFor(last.text, step) ? last.at : 0;
      } catch (err) { trouble('the lead\'s last messages could not be read', err); return 0; }
    }
    // Where the lead is: 'free'; 'his', in a turn that his message began; 'other', in one that something
    // else did; 'settling', at the end of one.
    function where(r) {
      if (handed !== null && mono() < handed.until && !(r.at >= handed.at)) return handed.his || (r.is === 'open' && !r.other) ? 'his' : 'other';
      if (r.is === 'open') return r.other ? 'other' : 'his';
      const ago = now() - r.at;
      return ago >= 0 && ago < SETTLE_MS ? 'settling' : 'free';
    }
    // Sends what may go now, given a reading (null: none yet). False when all of it waits.
    function step(r) {
      const late = queue.findLastIndex(e => e.his && left(e) <= 0) + 1;
      if (late > 0) { release(reach(late), 'limit'); return true; }
      if (r === null) return false;
      // (`now() < at`: the clock was set back since, so nothing is measured by it.)
      if (r.is === 'unknown' || isOff() || ours().some(e => now() < e.m.at)) { release(queue.length, 'unread'); return true; }
      const at = where(r);
      if (at === 'free') { release(reach(1), 'turnEnd'); return true; }
      if (reach(0) > 0 && at === 'his') { release(reach(0), 'hisTurn'); return true; }
      if (reach(0) > 0 && at === 'other' && actsOnOne()) { release(reach(0), 'lately'); return true; }
      return false;
    }
    function judge(r) {
      while (queue.length > 0 && step(r));
      if (queue.length > 0 && r !== null) {
        for (const e of queue) e.waited = true;
        clearTimer(timer);
        timer = setTimer(look, Math.max(1, Math.min(LOOK_MS, ...ours().map(left))));
      }
      tell();
    }
    function look() {
      if (stopped || looking) return;
      judge(null);           // those whose time is over, before any reading: a look may take a while
      if (queue.length === 0) return;
      looking = true;
      lookNow(since, Math.max(1, Math.min(LOOK_LIMIT_MS, ...ours().map(left)))).then(r => {
        looking = false;
        if (stopped) return;
        // (No answer by the first one's time says nothing yet of the others.)
        if (r === CUT) look(); else judge(r ?? UNKNOWN);
      }).catch(err => {
        // Whatever it was, nothing of his stays behind it.
        trouble('holding a message until the turn ends failed; it went at once', err);
        looking = false;
        if (!stopped) { release(queue.length, 'unread'); tell(); }
      });
    }

    const mine = {
      push(m) {
        if (stopped) return;
        const own = m.from === 'jeff' && m.kind === 'chat';
        const e = { m, his: own, ok: own && holdsOk(m), from: mono(), lag: own ? Math.max(0, now() - tappedAtOf(m)) : 0, waited: false };
        // One of the lead's own messages, say, has no line: it keeps its place and moves nobody.
        if (!own && queue.length > 0 && !goes(m)) { queue.push(e); return; }
        queue.push(e);
        // Behind it stand only the OKs that an Allow leaves waiting, since its line has the lower number.
        queue.sort((a, b) => lineOf(a.m) - lineOf(b.m));
        const upTo = queue.indexOf(e) + 1;
        if (!own || isOff() || isTypedStop(m) || left(e) <= 0) { release(isOff() ? queue.length : upTo, upTo === 1 ? 'atOnce' : 'passed'); tell(); return; }
        look();
      },
      // One of his that the stream sent as it caught up, which waits for nothing.
      caughtUp: m => { if (!stopped) went(m, { why: 'catchUp', waited: false, ok: isOk(m) }); },
      since,
      read: () => reader.look(since),
      // The plain OKs with no limit in them, behind the last of his that is anything else.
      oks: () => queue.slice(queue.findLastIndex(e => e.his && (!e.ok || setsLimit(e.m))) + 1).filter(e => e.his).map(e => e.m),
      waiting: () => queue.filter(e => e.his && e.waited && mono() - e.from >= SHOW_MS).map(e => e.m.id),
      stop() {
        stopped = true;
        clearTimer(timer);
        queue = [];
        if (line === mine) { line = null; tell(); }
      }
    };
    line = mine;
    return mine;
  }

  // What the log says of the hold itself: whether it is on, as it starts and when that changes, and when
  // the reading has been lost for some minutes, since then every message goes at once.
  let wasOff = null, lost = null, saidLost = false;
  async function check() {
    const isNow = isOff();
    if (isNow !== wasOff) log(isNow ? `busy hold: off (${on ? `the file ${BUSY_HOLD_KILL_FILE} is there` : 'HOLD_ON is false'}); each message goes to the lead at once` : 'busy hold: on; a message that comes during the lead\'s turn may wait for its end');
    wasOff = isNow;
    const r = isNow || line === null ? null : await lookNow(line.since, LOOK_LIMIT_MS);
    if (r?.is === 'unknown') {
      lost ??= now();
      if (!saidLost && now() - lost >= UNKNOWN_SAY_MS) { saidLost = true; log('busy hold: for some minutes it has not been known whether a turn of the lead\'s is open (no session file of his, or more than one); each message goes at once until it is'); }
      return;
    }
    if (saidLost && r !== null) log('busy hold: whether a turn of the lead\'s is open is known again');
    if (r !== null) saidLost = false;
    lost = null;
  }

  return {
    open, check,
    // A look for the count alone (lib/handed-count.mjs), while nothing waits.
    read: () => line?.read() ?? null,
    // His messages that stay waiting when `m` goes, asked as `m` is written, before it is pushed.
    staysBehind: m => (m?.kind === 'verdict' && m.meta?.behavior === 'allow' && line !== null && !isOff() ? line.oks() : []),
    // The ids of his messages that wait now, for the page.
    held: () => [...shown],
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  };
}
