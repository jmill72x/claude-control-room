// A card answered somewhere else closes within seconds (board 48308589). The sessions pass
// (lib/answered-elsewhere.mjs, `pass`) closes a card once every thread it may be is past
// it, but it runs each minute and reads each changed transcript whole; this watch reads
// only the new bytes of the lead's transcripts, every WATCH_EVERY_MS while a card is open,
// and closes a card (`closeAnswered`) as soon as those bytes show its call answered.
//
// What "answered" means here is what the transcript can show, and nothing earlier:
//
//   a tool_result for the call    allowed and run, or denied (the result is written at
//                                 once for a denial, when the tool finishes for an Allow)
//   a new response in its thread  Claude Code sends the next request only once every
//                                 call of the last one has its result
//   an interruption mark          Esc at the prompt, or the run stopped (TaskStop)
//
// Which calls, in any thread of the lead's (his own file and each subagent's
// agent-<id>.jsonl):
//
//   still open    every call of the card's tool written up to CARD_SKEW_MS after the card
//                 was relayed, however old. One holds the card. A prompt opens when the
//                 call before it in the same response has run, not when its own call was
//                 written: two Bash calls in one response, the first taking 5 minutes,
//                 relay the second's card 5 minutes after its call (board 48308589,
//                 Ultron's H1; 10 such responses in 10 days, the widest 449 s apart).
//   answered      a call of the card's tool written from CARD_NEAR_MS before the relay to
//                 CARD_SKEW_MS after (the window lib/approval-wait.mjs's cardThreads uses
//                 for a session that is not current) whose answer (its result line, the
//                 next response, the interruption mark) is timestamped after the relay. A
//                 call answered before the card came can't be the card's.
//
// The card closes only once none of its tool is open and at least one such answered call
// is seen, so a second thread's call of the same tool finishing (the lead's own Bash while
// a subagent's Bash waits at its prompt) never closes it. No answered call seen: no word
// (the sessions pass decides, as before).
//
// The answered call must also be one that can be the card's (board 71bdc8ad, after card
// uhwpj on 2026-12-17, board e7427be1): for a Bash card, a call of the card's own command
// (lib/call-match.mjs). A call's line can reach the transcript long after the prompt opens
// (Claude Code wrote the lead's call that day about 25 s after its own time), and until it
// does an open call is no evidence of anything; a subagent's Bash answered in that gap
// closed the card. And when the hooks say which thread asked (`asking`), that thread must
// show a call of its own first (askerMissing, below).
//
// It never closes early, so it would rather say nothing:
// - A card is judged only once the transcripts were read from SETTLE_MS after the end of
//   its window: every call that could be the card's was written by then.
// - Only the lead's sessions written since the channel's current process said hello
//   (the store's `permissionSessionAt`; one of his own files now, or any of the session's
//   files at the last pass): an open card was relayed by that process, so a session that
//   wrote nothing since is an older process's, whose calls are not the card's (and whose
//   calls left open when it ended stay open in its files for good). A session the last
//   sessions pass has not read yet (a new process's first minute) is not known here, so a
//   top-level transcript in the lead's project folder that the pass doesn't know (`known`)
//   and that was written since that hello holds every card.
// - Each file of a current session is visited every time, written lately or not (one
//   lstat while it is quiet): an old call still open in it holds the cards. It is read on
//   from where the last sessions pass ended (`seedFor`: its byte offset and the calls open
//   there), or from its start when the pass never read it and it is small (a new
//   subagent). A file that can't be read that way (too big and not read by the pass,
//   replaced, cut short, a line over LINE_MAX, not a regular file, more unread than the
//   TICK_READ_MAX left this time, a seed the parser cut) could hold an open call of any
//   age, so it holds every card until it can be read. A file read before that is gone,
//   replaced or cut short since (or no longer listed) took calls with it that are not
//   known now: it holds every card for as long as cards are open.
// - A line still being written (no '\n' yet) is kept and read whole next time.
//
// A hold that stands is told (board d057ed73, Ultron's 12-05 L6). Most holds end by
// themselves at the next sessions pass. One kind does not: a link or a special file where
// a session folder, a subagents folder or a transcript of the lead's should be, or a
// session or subagents folder that can't be looked at or listed (EACCES and the like,
// Ultron's 12-06 low 4 on §79), holds every card for as long as it is there, and the
// fast close is then off with one log line a spell of open cards to show for it. So when
// such a hold is seen at two looks HOLD_TELL_MS or more apart with no look between them
// that found it gone, `onHeld({ since, at })` is called, once until a look finds it gone,
// or again at a later look when its alert could not go out (server.mjs makes one alert a
// day of it: createHoldAlert, below). A look happens only while a card is open, so `since` is
// the first look that saw it, not when the link was made. Cards still close at the minute
// pass all the while; what is lost is the seconds. An error of any other code stands too
// once every look of a spell of open cards has hit that same code for HOLD_TELL_MS
// (Ultron's 12-15 L3 on §106: EMFILE from a leak of open files held the cards at every
// look and was never told); `onHeld` then also gets the `code`. A hold that turns from one
// kind to the other (a link, then an error that keeps coming back, or the reverse) is a
// new hold, asked about again (Ultron's 12-15 low 2 on §107), and the alert keeps a day for
// each kind.
//
// Cost: nothing while no card is open (it forgets every file then). With a card open, one
// readdir per current lead session and an lstat per file each time; only files with new
// bytes are opened, only those bytes read (at most TICK_READ_MAX over all files in one
// tick; a file past that is behind and holds the cards until the next), and only lines
// that can change a call's state (assistant lines, tool results, interruption marks) are
// parsed.
import { open as fsOpen, lstat as fsLstat, readdir as fsReaddir } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, join } from 'node:path';
import { INTERRUPTED, isInterruption, OPEN_TOOL_NAME_MAX } from './parse-transcript.mjs';
import { CARD_NEAR_MS, CARD_SKEW_MS } from './approval-wait.mjs';
import { callKey, callIsCards } from './call-match.mjs';
import { agentKey } from './needs-you.mjs';
import { createAlertSchedule } from './alert-retry.mjs';

const MIB = 1024 * 1024;
export const WATCH_EVERY_MS = 2e3;
export const SETTLE_MS = 2e3;
export const NEW_FILE_MAX = 8 * MIB;
// Bytes read in one tick, over every file.
export const TICK_READ_MAX = 32 * MIB;
export const LINE_MAX = 64 * MIB;
export const READ_CHUNK = MIB;
export const SUBAGENT_FILES_MAX = 500;
// An ask (the PermissionRequest hook, which runs as the prompt opens) is a card's when it
// came from ASK_BEFORE_MS before the card was relayed to ASK_AFTER_MS after (the slack is
// for clocks and the hooks' async posts): `askWindow(card)` answers [from, to].
export const ASK_BEFORE_MS = 2e3;
export const ASK_AFTER_MS = 5e3;
export const askWindow = c => [c.relayedAt - ASK_BEFORE_MS, c.relayedAt + ASK_AFTER_MS];
// More open calls than this in one thread: something is off, and the thread is not judged.
export const TRACK_OPEN_MAX = 200;
// Answered calls kept a thread, newest first (only the ones in an open card's window are kept).
export const DONE_MAX = 200;
// A standing hold (a link or a special file) is told once it has been seen this long.
export const HOLD_TELL_MS = 5 * 60e3;
// The errors that make a folder that can't be looked at or listed a standing hold: each
// lasts until someone changes the folder (its mode, an ACL, a link loop, a file where a
// folder should be). Any other (EMFILE, ENFILE, EIO, and the like) most often passes by
// itself, so it holds the cards for that look only (Ultron's 12-15 low 5 on §105), unless
// it keeps coming back: one that every look of a spell of open cards has hit for
// HOLD_TELL_MS stands too, whatever the code (board 12141eef, Ultron's 12-15 L3 on §106:
// EMFILE from a leak of open files, ENAMETOOLONG, EIO from a failing disk held the cards
// at every look and was never told).
const STANDING_CODES = new Set(['EACCES', 'EPERM', 'ELOOP', 'ENOTDIR']);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const AGENT_FILE = /^agent-[^/]+\.jsonl$/;
const OPEN_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
const realFs = { open: fsOpen, lstat: fsLstat, readdir: fsReaddir };

// One thread's calls: id -> { name, at, done, doneAt }. Fed the same lines and in the same way as
// the parser's open tool uses (lib/parse-transcript.mjs): a tool use is open from its line,
// its result ends it, a new response (a new message id) or an interruption mark ends every
// one; a line with no time adds none; a line with no message id ends none. Unlike the
// parser it keeps the answered ones (`done`), since a card asks whether every call in its
// window is answered, with when (`doneAt`: the time on the line that ended it, NaN for a
// line with none), and it never drops an open one (past TRACK_OPEN_MAX it is `unsure`).
// `open` and `response` are the parser's `openTools` and `openResponse` where a read
// ended; `cut` is its `openCut` (it dropped some), which leaves this unsure until every
// call is ended.
export function createThreadUses({ open = [], response = null, cut = false } = {}) {
  const uses = new Map();
  let current = typeof response === 'string' && response !== '' ? response : null;
  let unsure = cut === true;
  for (const u of Array.isArray(open) ? open : []) {
    if (!isObject(u) || typeof u.id !== 'string' || typeof u.name !== 'string' || u.name === '' || !Number.isFinite(u.at)) continue;
    uses.set(u.id, { name: u.name.slice(0, OPEN_TOOL_NAME_MAX), at: u.at, done: false, doneAt: NaN, key: typeof u.key === 'string' ? u.key : null });
  }
  const end = (u, ts) => { if (!u.done) { u.done = true; u.doneAt = ts; } };
  const endAll = ts => { for (const u of uses.values()) end(u, ts); unsure = false; };
  const openCount = () => { let n = 0; for (const u of uses.values()) if (!u.done) n++; return n; };

  function line(d) {
    if (d === null || typeof d !== 'object') return;
    const ts = Date.parse(d.timestamp ?? '');
    if (d.type === 'assistant' && d.message && typeof d.message === 'object') {
      const m = d.message;
      const id = typeof m.id === 'string' && m.id !== '' ? m.id : null;
      if (id !== null && id !== current) { endAll(ts); current = id; }
      if (!Number.isFinite(ts) || !Array.isArray(m.content)) return;
      for (const c of m.content) {
        if (c?.type !== 'tool_use' || typeof c.id !== 'string' || typeof c.name !== 'string' || c.name === '') continue;
        uses.delete(c.id);
        uses.set(c.id, { name: c.name.slice(0, OPEN_TOOL_NAME_MAX), at: ts, done: false, doneAt: NaN, key: callKey(c.name, c.input) });
      }
      if (openCount() > TRACK_OPEN_MAX) unsure = true;
    } else if (d.type === 'user' && d.message && typeof d.message === 'object') {
      if (Number.isFinite(ts) && isInterruption(d.message)) { endAll(ts); return; }
      if (!Array.isArray(d.message.content)) return;
      for (const c of d.message.content) {
        if (c?.type !== 'tool_result' || typeof c.tool_use_id !== 'string') continue;
        const u = uses.get(c.tool_use_id);
        if (u) end(u, ts);
      }
    }
  }
  // Answered calls written before `from` can't be in any open card's window.
  function prune(from) {
    const done = [];
    for (const [id, u] of uses) {
      if (!u.done) continue;
      if (!(u.at >= from)) uses.delete(id);
      else done.push([id, u.at]);
    }
    if (done.length > DONE_MAX) {
      done.sort((a, b) => a[1] - b[1]);
      for (const [id] of done.slice(0, done.length - DONE_MAX)) uses.delete(id);
    }
  }
  // The calls of `tool` written from `from` to `to`, both ends in: [{ at, done, doneAt }],
  // and `key` for a call that has one (a Bash call's command key, lib/call-match.mjs).
  const calls = (tool, from, to) => [...uses.values()].filter(u => u.name === tool && u.at >= from && u.at <= to).map(u => ({ at: u.at, done: u.done, doneAt: u.doneAt, ...(u.key !== null ? { key: u.key } : {}) }));
  return { line, prune, calls, get unsure() { return unsure; }, get size() { return uses.size; } };
}

// A file read on from `offset`, a piece at a time: `read()` answers the whole lines written
// since (a last line with no '\n' is held for the next read) and `status`: `ok` (read to
// the end), `behind` (more than maxBytes were new: the rest next time), `reset` (another
// file at the path now, or shorter than what was read), `broken` (a line over LINE_MAX:
// dropped, so what it said is not known) or `gone` (no regular file to open). Opened
// without following a symlink and without waiting on a FIFO, then checked (as
// collectors/sessions.mjs reads a meta file).
export function createFileTail({ path, ino, offset = 0, fs = realFs, lineMax = LINE_MAX, chunk = READ_CHUNK }) {
  let pos = offset;
  let parts = [], partLen = 0;
  async function read(maxBytes = TICK_READ_MAX) {
    let fh;
    try { fh = await fs.open(path, OPEN_FLAGS); } catch { return { status: 'gone', lines: [] }; }
    try {
      const st = await fh.stat();
      if (!st.isFile()) return { status: 'gone', lines: [] };
      if (st.ino !== ino || st.size < pos) return { status: 'reset', lines: [] };
      const end = Math.min(st.size, pos + maxBytes);
      const lines = [];
      const buf = Buffer.allocUnsafe(Math.max(1, Math.min(chunk, end - pos)));
      while (pos < end) {
        const { bytesRead } = await fh.read(buf, 0, Math.min(buf.length, end - pos), pos);
        if (!(bytesRead > 0)) break;
        const piece = buf.subarray(0, bytesRead);
        let start = 0;
        for (;;) {
          const nl = piece.indexOf(0x0a, start);
          const stop = nl === -1 ? piece.length : nl;
          if (partLen + (stop - start) > lineMax) return { status: 'broken', lines: [] };
          if (stop > start) { parts.push(Buffer.from(piece.subarray(start, stop))); partLen += stop - start; }
          if (nl === -1) break;
          if (partLen > 0) lines.push((parts.length === 1 ? parts[0] : Buffer.concat(parts, partLen)).toString('utf8'));
          parts = []; partLen = 0;
          start = nl + 1;
        }
        pos += bytesRead;
      }
      return { status: pos < st.size ? 'behind' : 'ok', lines };
    } finally {
      await fh.close().catch(() => {});
    }
  }
  return { read, get offset() { return pos; }, get ino() { return ino; } };
}

// Only these lines can change a call's state; the rest are not parsed.
export const mayMatter = line => line.includes('"assistant"') || line.includes('"tool_result"') || line.includes(INTERRUPTED);

// The watch. `store` is the chat store (closablePermissions, permissionSessionAt).
// `leads()` answers the lead's sessions as the last sessions pass named them: [{ sessionId,
// mains: [his own transcript's paths], writtenAt: the newest mtime of any of the session's
// files then }]. `seedFor(path)` answers where that pass's read of a file ended: { ino,
// offset, open, response, cut } (the parser's endOffset, openTools, openResponse, openCut)
// or null; `known(path)` whether that pass read a file at all. `closeAnswered(ids)` closes
// the cards (answered-elsewhere's). `asking(card)` answers the threads the hooks say asked
// for it ([{ sessionId, agent }], agent null for a session's own thread), or null when they
// don't say. `readMax` and `lineMax` are TICK_READ_MAX and LINE_MAX
// (smaller in tests). Answers { tick, start, stop, size, calls }.
export function createCardWatch({ store, leads = () => [], seedFor = () => null, known = () => false, closeAnswered = () => 0, asking = () => null, now = () => Date.now(), log = console.log, fs = realFs, everyMs = WATCH_EVERY_MS, readMax = TICK_READ_MAX, lineMax = LINE_MAX, onHeld = null, holdTellMs = HOLD_TELL_MS } = {}) {
  const files = new Map();   // path -> { tail, uses }
  const broken = new Map();  // path -> { ino, at }: a line over lineMax read up to `at`
  let lost = false;          // a file read before and lost since: held until no card is open
  // The standing hold (a link, a special file, a folder that can't be read): the first look that saw it, and whether
  // it was told. Kept across spells with no card (nothing is looked at then).
  // `heldKind`: 'standing' (a link, a special file, a folder it may not read) or 'code' (an
  // error that keeps coming back); `heldSpell` counts the holds, so an answer that comes
  // back late is read only for its own.
  let heldSince = null, heldTold = false, heldKind = null, heldSpell = 0;
  // An alert that could not go out (`failed`, or `retry` while createHoldAlert waits to try
  // again) leaves the hold untold, so a later look of the same spell asks again (Ultron's
  // 12-06 low 2 on §79); `held` (the day's alert went) and anything else count as told.
  // `since` is the first look that saw it (a recurring error's own first look); `code` is
  // that error's, for one that stands only because it keeps coming back, and goes to onHeld.
  // A hold of the other kind is a new hold, told again on its own terms (board 8481d564,
  // Ultron's 12-15 low 2 on §107: an EMFILE told, then a link the same spell, was never
  // asked about; createHoldAlert keeps a day for each kind).
  const standing = (at, since = at, code = null) => {
    const kind = code === null ? 'standing' : 'code';
    if (heldSince !== null && heldKind !== kind) { heldSince = null; heldTold = false; }
    if (heldSince === null) { heldSince = since; heldKind = kind; heldSpell += 1; }
    if (heldTold || at - heldSince < holdTellMs) return;
    heldTold = true;
    if (typeof onHeld !== 'function') return;
    const spell = heldSpell;
    const untold = r => { if ((r?.reason === 'failed' || r?.reason === 'retry') && heldSpell === spell) heldTold = false; };
    try { Promise.resolve(onHeld(code === null ? { since: heldSince, at } : { since: heldSince, at, code })).then(untold, () => {}); } catch { /* a listener never fails a look */ }
  };
  // A passing error that keeps coming back (Ultron's 12-15 L3 on §106): each code with the
  // first look of this spell of open cards that hit it, kept only while every look since
  // has hit it too. `recur(at, codes)` takes one look's codes and answers the one hit
  // longest, once that is HOLD_TELL_MS or more ({ code, since }), or null. A look with
  // none, a look with another code only, and a spell with no card open all start it over:
  // two busy moments an hour apart are not one error that stands.
  const passing = new Map();
  const recur = (at, codes) => {
    for (const c of passing.keys()) if (!codes.has(c)) passing.delete(c);
    for (const c of codes) if (!passing.has(c)) passing.set(c, at);
    let first = null;
    for (const [code, since] of passing) if (at - since >= holdTellMs && (first === null || since < first.since)) first = { code, since };
    return first;
  };
  const forget = () => { files.clear(); broken.clear(); lost = false; passing.clear(); };
  const said = new Set();
  let running = false, timer = null;
  const say = (key, line) => { if (!said.has(key)) { said.add(key); log(line); } };

  async function tick() {
    if (running) return 0;
    running = true;
    try { return await step(); } catch (err) {
      say('failed', `card-watch: a read failed (${err?.code ?? err?.name ?? 'error'}); open cards wait for the sessions pass`);
      // A look cut short by an error (EIO reading a transcript) is a look that hit that
      // code; one that every look hits for HOLD_TELL_MS stands (Ultron's 12-15 L3 on §106).
      try {
        const at = now();
        const r = recur(at, new Set([typeof err?.code === 'string' ? err.code : 'error']));
        if (r !== null) standing(at, r.since, r.code);
      } catch { /* the clock: nothing to note */ }
      return 0;
    } finally { running = false; }
  }

  async function step() {
    let cards = [];
    try { cards = store.closablePermissions() ?? []; } catch { cards = []; }
    if (!Array.isArray(cards) || cards.length === 0) { forget(); said.clear(); return 0; }
    const helloAt = store.permissionSessionAt;
    // No hello: no look, so the passing errors' count starts over (board 8481d564, Ultron's
    // 12-15 low 4 on §107: two looks either side of such a gap were counted as one error
    // that every look had hit).
    if (!Number.isFinite(helloAt)) { passing.clear(); return 0; }
    const live = cards.filter(c => isObject(c) && typeof c.requestId === 'string' && typeof c.tool === 'string' && c.tool !== '' && Number.isFinite(c.relayedAt) && c.relayedAt >= helloAt);
    if (live.length === 0) { forget(); return 0; }
    const readAt = now();
    const from = Math.min(...live.map(c => c.relayedAt)) - CARD_NEAR_MS;
    // `hold`: something could not be read as it should, so what it holds is not known (it
    // could be an open call of any age): no card is judged this time. `budget`: the bytes
    // this tick may still read.
    // `standing`: one of the holds is a link, a special file or a session folder that can't
    // be looked at or listed (not ENOENT), which no pass ends.
    // `codes`: the passing errors (not STANDING_CODES) this look hit, for `recur`.
    const run = { hold: false, budget: readMax, standing: false, codes: new Set() };
    const seen = new Set();
    // Each file's thread ({ sessionId, agent: null for the session's own }) and the lead's
    // sessions read this time (current ones), for the asking thread's check below.
    const threadOf = new Map();
    const watched = new Set(), leadIds = new Set();

    let sessions = [];
    try { sessions = leads() ?? []; } catch { sessions = []; }
    const leadMains = new Set(), projects = new Set();
    for (const s of Array.isArray(sessions) ? sessions : []) {
      if (!isObject(s) || typeof s.sessionId !== 'string' || s.sessionId === '' || !Array.isArray(s.mains)) continue;
      const mains = s.mains.filter(p => typeof p === 'string');
      leadIds.add(s.sessionId);
      let current = Number.isFinite(s.writtenAt) && s.writtenAt >= helloAt;
      for (const p of mains) {
        leadMains.add(p);
        projects.add(dirname(p));
        let st = null;
        try { st = await fs.lstat(p); } catch { st = null; }
        if (st?.isFile() && st.mtimeMs >= helloAt) current = true;
      }
      if (!current) continue;
      const paths = [...mains];
      for (const base of new Set(mains.map(p => join(dirname(p), s.sessionId)))) {
        const dir = join(base, 'subagents');
        // The session's folder and its subagents folder are looked at before they are
        // listed (board 237a2e15, Ultron's 11-27 L3): readdir follows a link, so a folder
        // that is a link would be listed from wherever it points, and the transcripts
        // really under the lead's session never read. One that is no plain folder holds
        // every card; one that is not there has no subagents.
        let plain = true, there = true;
        for (const d of [base, dir]) {
          let st = null, code = null;
          try { st = await fs.lstat(d); } catch (err) { code = err?.code ?? 'error'; }
          if (st === null && code === 'ENOENT') { there = false; break; }
          if (st === null || !st.isDirectory()) {
            plain = false;
            run.hold = true;
            // Standing (Ultron's 12-06 low 4 on §79): a link or a file, or a folder that
            // can't be looked at for a reason that lasts (STANDING_CODES: EACCES and the
            // like), holds every card just as long as a link does, and no pass ends it
            // either. A passing error (EMFILE, EIO: Ultron's 12-15 low 5 on §105) is a
            // plain hold, as it was before §105, until every look has hit it for
            // HOLD_TELL_MS (`recur`; Ultron's 12-15 L3 on §106).
            if (st !== null || STANDING_CODES.has(code)) run.standing = true;
            else run.codes.add(code);
            say(`link:${d}`, st === null
              ? `card-watch: a session folder of the lead's could not be looked at (${code}); open cards wait for the sessions pass`
              : 'card-watch: a session folder of the lead\'s is not a plain folder (a link or a file); open cards wait for the sessions pass');
            break;
          }
        }
        if (!plain || !there) continue;
        let names = [];
        try { names = await fs.readdir(dir); } catch (err) {
          if (err?.code !== 'ENOENT') { run.hold = true; if (STANDING_CODES.has(err?.code)) run.standing = true; else run.codes.add(err?.code ?? 'error'); say(`dir:${dir}`, `card-watch: a subagents folder of the lead's could not be listed (${err?.code ?? 'error'}); open cards wait for the sessions pass`); }
          continue;
        }
        const agents = names.filter(n => typeof n === 'string' && AGENT_FILE.test(n));
        if (agents.length > SUBAGENT_FILES_MAX) { run.hold = true; say(`many:${dir}`, `card-watch: more than ${SUBAGENT_FILES_MAX} subagent transcripts in one of the lead's sessions; open cards wait for the sessions pass`); continue; }
        for (const n of agents) {
          const p = join(dir, n);
          paths.push(p);
          // The thread, as the hooks name it (lib/needs-you.mjs, agentKey of agent_id).
          threadOf.set(p, { sessionId: s.sessionId, agent: agentKey(n.slice('agent-'.length, -'.jsonl'.length)) });
        }
      }
      for (const p of mains) threadOf.set(p, { sessionId: s.sessionId, agent: null });
      watched.add(s.sessionId);
      for (const p of paths) await visit(p, run, seen);
    }
    for (const p of files.keys()) if (!seen.has(p)) { files.delete(p); lost = true; }
    if (lost) run.hold = true;
    // A session the last pass has not read: its calls are not watched here, so once it wrote
    // since the hello (a new process of the lead's, most likely) it holds every card.
    for (const dir of projects) {
      let names = [];
      // One that can't be listed holds the cards. An error other than ENOENT that every look
      // hits stands (Ultron's 12-15 L3 on §106), so it has a line, once a spell of open cards
      // under one fixed key, with the code and no path (board 8481d564, Ultron's 12-15 low 3
      // on §107: the alert came with no line). One that is gone has none (a session that is
      // not current names its folder here too) and ends at the next sessions pass.
      try { names = await fs.readdir(dir); } catch (err) {
        run.hold = true;
        if (err?.code !== 'ENOENT') {
          run.codes.add(err?.code ?? 'error');
          say('projects', `card-watch: the lead's project folder could not be listed (${err?.code ?? 'error'}); open cards wait for the sessions pass`);
        }
        continue;
      }
      for (const n of names) {
        if (typeof n !== 'string' || !n.endsWith('.jsonl')) continue;
        const p = join(dir, n);
        let isKnown = true;
        try { isKnown = leadMains.has(p) || known(p) === true; } catch { isKnown = false; }
        if (isKnown) continue;
        let st = null;
        try { st = await fs.lstat(p); } catch { st = null; }
        if (st?.isFile() && st.mtimeMs >= helloAt) { run.hold = true; say('new', 'card-watch: a session the sessions pass has not read yet wrote since the channel\'s hello; open cards wait for that pass'); }
        // One the pass doesn't know that is no plain file (a link, most likely) is never
        // opened here, and its own time says nothing of what it points to: it holds every
        // card while it is there, whatever its age (board 237a2e15, Ultron's L3; it was
        // passed over without a word).
        else if (st && !st.isFile()) { run.hold = true; run.standing = true; say('oddnew', 'card-watch: a transcript in the lead\'s project folder that the sessions pass has not read is not a plain file (a link or a special file); open cards wait for that pass'); }
      }
    }

    const recurring = recur(readAt, run.codes);
    if (run.standing) standing(readAt);
    else if (recurring !== null) standing(readAt, recurring.since, recurring.code);
    else { heldSince = null; heldTold = false; }

    // The thread that asked (board 71bdc8ad): when the hooks named it (`asking(card)`:
    // [{ sessionId, agent }], lib/needs-you.mjs's asks of the card's tool around its relay),
    // the card closes only once each such thread of the lead's shows a call that can be the
    // card's: open, or written in its window. One that shows none has not written its call
    // yet (a call line can land well after the prompt: 25 s on 2026-12-17), or is not read
    // here (a session not current), so an answered call seen elsewhere is not its answer.
    // Answers why it holds, or null. Asks from other sessions are not this channel's cards.
    const askerMissing = (c, lo, hi) => {
      let askers = null;
      try { askers = asking(c); } catch { askers = null; }
      if (!Array.isArray(askers)) return null;
      for (const a of askers) {
        if (!isObject(a) || typeof a.sessionId !== 'string' || !leadIds.has(a.sessionId)) continue;
        const agent = typeof a.agent === 'string' ? a.agent : null;
        if (!watched.has(a.sessionId)) return 'the session that asked is not read here';
        let shows = false;
        for (const [path, f] of files) {
          const t = threadOf.get(path);
          if (!t || t.sessionId !== a.sessionId || t.agent !== agent) continue;
          if (f.uses.calls(c.tool, -Infinity, hi).some(u => callIsCards(c.match, u.key) && (!u.done || u.at >= lo))) { shows = true; break; }
        }
        if (!shows) return `the thread that asked shows no ${c.tool} call of its own yet`;
      }
      return null;
    };

    const answered = new Set();
    if (!run.hold) {
      for (const c of live) {
        if (c.relayedAt + CARD_SKEW_MS + SETTLE_MS > readAt) continue;
        const lo = c.relayedAt - CARD_NEAR_MS, hi = c.relayedAt + CARD_SKEW_MS;
        // `n`: answered calls that can be the card's (for Bash, its own command: board
        // 71bdc8ad); `other`: answered calls of its tool that can't. Any open call of the
        // tool still holds it, the card's or not, as before.
        let n = 0, other = 0, open = 0;
        for (const f of files.values()) {
          for (const u of f.uses.calls(c.tool, -Infinity, hi)) {
            if (!u.done) open++;
            else if (u.at >= lo && u.doneAt > c.relayedAt) {
              if (callIsCards(c.match, u.key)) n++; else other++;
            }
          }
        }
        if (open > 0) continue;
        if (n === 0) {
          // What closed uhwpj on 2026-12-17 (board e7427be1): only another thread's call of
          // the tool answered, while the card's own call line was not written yet. Said
          // once a spell of open cards for each card, never with the command.
          // A card whose command is not known (match null) takes no call at all: its own
          // words, not "another command" (Ultron's L2 on board 71bdc8ad).
          if (other > 0 && c.match === null) say(`unknown:${c.requestId}`, `card-watch: card ${c.requestId}'s command is not known in full (its preview is elided, masked or cut), so no call can be shown to be its own; it stays open for the sessions pass`);
          else if (other > 0) say(`other:${c.requestId}`, `card-watch: a ${c.tool} call answered near card ${c.requestId} is not its own call (another command); it stays open for the sessions pass`);
          continue;
        }
        const missing = askerMissing(c, lo, hi);
        if (missing !== null) {
          say(`asker:${c.requestId}`, `card-watch: card ${c.requestId} stays open: ${missing}`);
          continue;
        }
        answered.add(c.requestId);
      }
    }
    for (const f of files.values()) f.uses.prune(from);
    if (answered.size === 0) return 0;
    let closed = 0;
    try { closed = closeAnswered(answered) ?? 0; } catch { closed = 0; }
    return closed;
  }

  // One file of a current lead session: read on, or begin, or say it can't be.
  async function visit(path, run, seen) {
    let st;
    try { st = await fs.lstat(path); } catch { st = null; }
    let f = files.get(path) ?? null;
    if (!st || !st.isFile()) {
      // A thread read before that is no file now: what it held is not known. One that is
      // no regular file (a symlink, a FIFO), even from the start, is never opened, and
      // what it holds is not known either (board 8d73e1dd, Ultron's L2): it holds every
      // card while it is there. One never read and gone is no file: nothing to hold.
      if (f) { files.delete(path); lost = true; }
      if (st) { run.hold = true; run.standing = true; say(`odd:${path}`, 'card-watch: a transcript of the lead\'s is not a regular file (a symlink or a special file); open cards wait for the sessions pass'); }
      return;
    }
    if (!f) {
      const b = broken.get(path);
      const blocked = b !== undefined && b.ino === st.ino;
      let seed = null;
      try { seed = seedFor(path); } catch { seed = null; }
      const seedOk = isObject(seed) && seed.ino === st.ino && Number.isSafeInteger(seed.offset) && seed.offset >= 0 && seed.offset <= st.size && !(blocked && seed.offset <= b.at);
      if (seedOk) f = { tail: createFileTail({ path, ino: st.ino, offset: seed.offset, fs, lineMax }), uses: createThreadUses({ open: seed.open, response: seed.response, cut: seed.cut }) };
      else if (st.size <= NEW_FILE_MAX && !blocked) f = { tail: createFileTail({ path, ino: st.ino, offset: 0, fs, lineMax }), uses: createThreadUses() };
      else {
        run.hold = true;
        say(`seed:${path}:${st.ino}`, `card-watch: a transcript of the lead's has no place to read on from (not read by the last sessions pass, and over ${NEW_FILE_MAX / MIB} MiB); open cards wait for that pass`);
        return;
      }
      files.set(path, f);
    }
    seen.add(path);
    if (st.size !== f.tail.offset) {
      // The tick's bytes are spent: the rest next time, and the cards wait for it.
      if (run.budget <= 0) { run.hold = true; return; }
      const at = f.tail.offset;
      const r = await f.tail.read(run.budget);
      run.budget -= Math.max(0, f.tail.offset - at);
      for (const line of r.lines) {
        if (!mayMatter(line)) continue;
        let d;
        try { d = JSON.parse(line); } catch { continue; }
        f.uses.line(d);
      }
      if (r.status !== 'ok' && r.status !== 'behind') {
        files.delete(path);
        seen.delete(path);
        // A line too long: what it said is not known until a pass reads past it. Another
        // file at the path now, cut short, or gone between the lstat and the open: lost.
        if (r.status === 'broken') broken.set(path, { ino: st.ino, at: f.tail.offset }); else lost = true;
        run.hold = true;
        return;
      }
      if (r.status === 'behind') run.hold = true;
    }
    if (f.uses.unsure) run.hold = true;
  }

  function start() {
    if (timer !== null) return;
    timer = setInterval(() => { void tick(); }, everyMs);
    timer.unref?.();
  }
  function stop() { if (timer !== null) { clearInterval(timer); timer = null; } }
  // How many files it follows, and how many calls it keeps (open and answered); `held()`
  // is the standing hold as the last look left it ({ since, told }), or null.
  return { tick, start, stop, size: () => files.size, calls: () => [...files.values()].reduce((n, f) => n + f.uses.size, 0), held: () => (heldSince === null ? null : { since: heldSince, told: heldTold }) };
}

// ---- the standing hold's alert (server.mjs) ----

// One alert a day at most for each kind of hold (`everyMs`; a link or a folder it may not
// read, and an error that keeps coming back), in fixed words: whole minutes and nothing else of
// the hold's (no path: the log's card-watch: line says which kind of thing it is, and
// names no path either). `send(words)` sends it; one that throws still uses the day, is
// said in the log once until one works, and is answered as `failed`.
export const HOLD_ALERT_EVERY_MS = 24 * 60 * 60 * 1000;
// After a send that failed (server.mjs sends through sendAlertOrThrow, which throws when
// neither ntfy nor #pepper got it), the next try is this long after, not a day (Ultron's
// 12-06 low 2 on §79). The watch asks again at each look while the hold stands (it keeps
// the hold untold on `failed` and `retry`), so a hold gone by then is never told late.
export const HOLD_ALERT_RETRY_MS = 15 * 60 * 1000;
// `code`: for a hold that stands because the same error keeps coming back (Ultron's 12-15
// L3 on §106), that error's code, said only when it has the shape of a system error's
// name (E and capitals: EMFILE), else "an error".
export const HOLD_CODE = /^E[A-Z0-9]{1,23}$/;
export function holdAlertWords(since, at, code = null) {
  const mins = Number.isFinite(since) && Number.isFinite(at) ? Math.min(99999, Math.max(0, Math.floor((at - since) / 60e3))) : 0;
  if (code !== null && code !== undefined) {
    const name = typeof code === 'string' && HOLD_CODE.test(code) ? code : 'an error with no code';
    return `JarvisOS's fast close of approval cards is off, first seen ${mins} min ago: every look of the watch that closes a card within seconds of its answer has hit the same error (${name}) since then, so it reads nothing. One that keeps coming back has a cause to find: EMFILE or ENFILE is a process out of open files, EIO a disk that fails to read. Cards still close at the minute pass, up to a minute late. The service log's card-watch: lines say more. Said at most once a day.`;
  }
  return `JarvisOS's fast close of approval cards is off, first seen ${mins} min ago: a link, a special file or a folder it may not read sits where one of the lead's session folders or transcripts should be, so the watch that closes a card within seconds of its answer reads nothing while it is there. Cards still close at the minute pass, up to a minute late. The service log's card-watch: lines say which kind it is; taking it away, or letting it be read, ends this. Said at most once a day.`;
}
// At most ALERT_RETRIES_PER_DAY retries in a row, then a day on (lib/alert-retry.mjs;
// Ultron's 12-15 low 3 on §105): a hold that stands while ntfy and #pepper are down is
// still answered `retry` all that day, so the watch keeps it untold and asks again when
// the day comes.
export function createHoldAlert({ send, clock = () => Date.now(), everyMs = HOLD_ALERT_EVERY_MS, retryMs = HOLD_ALERT_RETRY_MS, log = console.error }) {
  const schedule = createAlertSchedule({ everyMs, retryMs });
  let failedSaid = false;
  return async function onHeld({ since, at, code = null } = {}) {
    const now = clock();
    // A day for each kind (board 8481d564, Ultron's 12-15 low 2 on §107): an error that keeps
    // coming back (EMFILE) used up the one day, and a link the same day was never told. All
    // such errors share theirs: a second code the same day most often has the first's cause.
    const key = code === null ? 'hold' : 'hold:code';
    const wait = schedule.wait(key, now);
    if (wait !== null) return { sent: false, reason: wait };
    schedule.claim(key, now);
    try {
      await send(holdAlertWords(since, at, code));
    } catch (err) {
      schedule.failed(key, now);
      if (!failedSaid) log(`card-watch: the alert for a standing hold failed (${err?.code ?? err?.name ?? 'error'}); the card-watch: lines are still logged`);
      failedSaid = true;
      return { sent: false, reason: 'failed' };
    }
    failedSaid = false;
    return { sent: true };
  };
}

// ---- from the sessions pass (server.mjs) ----

// Where the pass's read of a file ended, from its cache entry (collectors/sessions.mjs):
// none for a read that dropped a line too long to decode.
export function seedOf(entry) {
  if (!isObject(entry) || entry.oversizedLines !== 0 || !isObject(entry.transcript)) return null;
  const t = entry.transcript;
  if (!Number.isSafeInteger(t.endOffset) || !Number.isFinite(entry.ino)) return null;
  return { ino: entry.ino, offset: t.endOffset, open: t.openTools, response: t.openResponse, cut: t.openCut === true };
}

// The lead's sessions and their own transcripts, from the pass's cache: [{ sessionId,
// mains, writtenAt }] for `sessions` (his session ids). `writtenAt` is the newest mtime of
// any of the session's files (his own and his subagents') as the pass found them.
export function leadFiles(cache, sessions) {
  const want = new Set(Array.isArray(sessions) ? sessions : []);
  const mains = new Map(), written = new Map();
  if (!(cache instanceof Map) || want.size === 0) return [];
  for (const [path, entry] of cache) {
    const t = entry?.transcript;
    if (!isObject(t) || !want.has(t.sessionId)) continue;
    if (Number.isFinite(entry.mtimeMs) && !(written.get(t.sessionId) >= entry.mtimeMs)) written.set(t.sessionId, entry.mtimeMs);
    if (t.subagent) continue;
    if (!mains.has(t.sessionId)) mains.set(t.sessionId, []);
    mains.get(t.sessionId).push(path);
  }
  return [...mains].map(([sessionId, paths]) => ({ sessionId, mains: paths, writtenAt: written.get(sessionId) ?? null }));
}
