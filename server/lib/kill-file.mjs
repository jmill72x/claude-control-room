// Whether a kill file is there (Ultron's L3, 11-13, for heal-off; board e6477a55, Ultron's
// 11-19 L5, for every other kill switch): by lstat, so a link counts even when what it
// points at is gone, and only "no such file" means it isn't. Any other error (a folder
// that can't be read, a file where a folder should be) counts as there: when a switch
// can't be read, what it stops stays stopped. `existsSync` follows a link, so a dangling
// one read as "not there" and left the thing on.
import { lstatSync } from 'node:fs';

// An error's code as the log and a push may say it: an errno-style name, else 'error'.
const CODE = /^[A-Z][A-Z0-9_]{0,31}$/;
const codeOf = err => (typeof err?.code === 'string' && CODE.test(err.code) ? err.code : 'error');

// What a read of the kill file found (Ultron's 12-07 L5): `there`, and `why`: 'file' (it is
// there, a link included), 'missing' (no such file), or the code of the error that made it
// read as there (EACCES, ENOTDIR, ELOOP, ...; 'error' for one with no code).
export function readKillFile(path, lstat = lstatSync) {
  try {
    lstat(path);
    return { there: true, why: 'file' };
  } catch (err) {
    if (err?.code === 'ENOENT') return { there: false, why: 'missing' };
    return { there: true, why: codeOf(err) };
  }
}

export function killFileThere(path, lstat = lstatSync) {
  return readKillFile(path, lstat).there;
}

// A kill switch as the server reads it (Ultron's 12-07 L5): `killSwitch(path, opts)` is a
// function that reads the file each call, as killFileThere does, and says when the switch
// reads as on only because its file could not be read: one log line when such a spell
// starts (the error's code, never the path), one when the file can be read again, and
// `onError(name, code)` when a spell starts, for the switches whose silence must reach the
// owner another way (local-alerts-off and events-off page: server.mjs), at most once in
// `pageEveryMs` a switch. A real file is no spell. `onError` may be async, and says
// whether the page went: `{ sent: true }` (sendAlert's answer) or `true`; anything else,
// a throw or a rejection included, is a page not sent. What it throws or rejects with is
// logged, never thrown here.
//
// The page's cap (Ultron's 12-07 re-read of L5): a file that flaps between readable and not
// starts a new spell on every good read, and each spell paged at high priority, with no
// limit in sendAlert. So a switch pages at most once in SWITCH_PAGE_EVERY_MS. A spell that
// starts inside that window is logged (with a line saying it was not paged) and is owed
// its page: read again past the window's end while the file still can't be read, it
// pages then, so a long spell after a short one still reaches the owner. A spell that ends
// first owes nothing. The window runs on `now`, a monotonic clock in ms (a wall clock set
// back would hold a page for as long as it went back), in memory only: a restart may
// page again.
//
// Only a page that went starts the window (Ultron's 12-08 L3 on §84): one that failed
// (ntfy and #pepper both down) used to start it too, so the next 6 hours of spells were
// held behind a page nobody got. A page not sent leaves the spell's page owed, tried
// again on a read at least SWITCH_PAGE_RETRY_MS later while the file still can't be read
// (so a switch read many times a minute doesn't start a sendAlert on each read); one
// line says the first failure of a spell, one more when a later try goes. A page in
// flight holds every other read's page until its answer.
export const SWITCH_PAGE_EVERY_MS = 6 * 3600e3;
export const SWITCH_PAGE_RETRY_MS = 5 * 60e3;
export function killSwitch(path, { name, log = console.error, onError = null, lstat = lstatSync, now = () => performance.now(), pageEveryMs = SWITCH_PAGE_EVERY_MS, retryMs = SWITCH_PAGE_RETRY_MS } = {}) {
  let spell = null;
  let spells = 0;         // spells started, so a page's answer knows whether its spell still runs
  let pagedAt = null;     // when this switch's last page that went was tried, on `now`
  let owed = false;       // the spell under way has not paged
  let sending = false;    // a page is in flight
  let retryAt = null;     // a page not sent: none before this, on `now`
  let failSaid = false;   // this spell's failed page was said
  const label = typeof name === 'string' && name !== '' ? name : 'a kill file';
  const pages = typeof onError === 'function';
  const windowOver = at => pagedAt === null || at - pagedAt >= pageEveryMs;
  const mayPage = at => !sending && windowOver(at) && (retryAt === null || at >= retryAt);
  const page = (code, at) => {
    const mine = spells;
    sending = true;
    // `why` is null for a page that went, else what the failure line says.
    const answer = why => {
      sending = false;
      const ours = mine === spells && spell !== null;
      if (why === null) {
        // `retryAt` needs no clearing: a try is made only at or past it, so it is never
        // ahead of a page that went.
        pagedAt = at;
        if (ours) {
          owed = false;
          if (failSaid) log(`kill switch ${label}: paged on a later try`);
        }
        return;
      }
      retryAt = at + retryMs;
      // Once a spell. A spell that has ended (`ours` false) owes nothing, so its line says
      // no more try.
      if (!ours) return log(`kill switch ${label}: telling the owner failed (${why})`);
      if (failSaid) return;
      failSaid = true;
      log(`kill switch ${label}: telling the owner failed (${why}); tried again on a read at least ${Math.round(retryMs / 60e3)} min on while its file can't be read`);
    };
    const got = r => answer(r === true || r?.sent === true ? null : 'not sent');
    const refused = err => answer(codeOf(err));
    let r;
    try { r = onError(label, code); } catch (e) { refused(e); return; }
    // A plain answer is taken at once; a promise when it settles.
    if (typeof r?.then === 'function') Promise.resolve(r).then(got, refused);
    else got(r);
  };
  const check = () => {
    const r = readKillFile(path, lstat);
    const err = r.there && r.why !== 'file' ? r.why : null;
    if (err !== null && spell === null) {
      spell = err;
      spells++;
      failSaid = false;
      log(`kill switch ${label}: its file could not be read (${err}), so the switch reads as on until it can`);
      if (pages) {
        owed = true;
        const at = now();
        if (mayPage(at)) page(err, at);
        else if (!windowOver(at)) log(`kill switch ${label}: not paged again yet (at most one page in ${Math.round(pageEveryMs / 3600e3)} h); paged then if its file still can't be read`);
      }
    } else if (err !== null && owed) {
      const at = now();
      if (mayPage(at)) page(spell, at);
    } else if (err === null && spell !== null) {
      // A spell that ends owes nothing: `owed` is read only while a spell runs, and the
      // next spell's start sets it afresh.
      spell = null;
      log(`kill switch ${label}: its file can be read again (${r.there ? 'it is there' : 'it is not there'})`);
    }
    return r;
  };
  // Whether the switch reads as on; `.read()` gives readKillFile's answer from the same
  // read (`{ there, why }`), for a reader that must tell the owner's file from an error
  // (loop 3, lib/heal-restart.mjs; Ultron's 12-08 L2 on §84).
  const sw = () => check().there;
  sw.read = check;
  return sw;
}

// The autonomy all-stop (Run B, board 2f194102; Ultron's 12-16 ruling 2): one more kill
// file, `autonomy-off`, that stops everything that acts unasked: the events to the lead,
// the proactive check, the idle wake-up, the self-healing loops, and with them the bundle
// path. It is named for what it stops: the other kill files (approvals, shortcuts,
// recover, routine-chat, repush, speech, local-alerts) are not autonomy and stay as they
// are. `withShared(own, shared)` is one of the four switches with the shared one OR'd in:
// on when either file is there or can't be read. Each own file still works alone. Its
// `.read()` answers readKillFile's shape for whichever is on: a file that is there, of
// either, before one that only reads as on because it can't be read, so a reader that
// tells the owner's file from an error (loop 3) treats `autonomy-off` as the owner's
// file. server.mjs is the only place that joins them.
export const AUTONOMY_KILL_FILE = 'autonomy-off';
export function withShared(own, shared) {
  // Both are read every time, so each keeps its own log of a file that can't be read.
  // The all-stop as a real file is the answer before the own file's error; else the own
  // file's reading when it is on; else the all-stop's (on by an error, or not there).
  const read = () => {
    const mine = own.read();
    const all = shared.read();
    if (all.there && all.why === 'file') return all;
    return mine.there ? mine : all;
  };
  const sw = () => read().there;
  sw.read = read;
  return sw;
}

// The page for an alert switch that reads as on only because its file can't be read
// (killSwitch's onError): fixed words, the switch's name and the error's code, no path.
// `what` is what the switch has stopped.
export const unreadableSwitchPage = (name, code, what) =>
  `The kill file ${name} can't be read (${code}), so JarvisOS reads it as on: ${what} until it can be read or is removed. The service log says when it started.`;
