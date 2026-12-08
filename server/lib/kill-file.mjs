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
// `pageEveryMs` a switch. A real file is no spell. `onError` may be async; what it throws
// or rejects with is logged, never thrown here.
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
export const SWITCH_PAGE_EVERY_MS = 6 * 3600e3;
export function killSwitch(path, { name, log = console.error, onError = null, lstat = lstatSync, now = () => performance.now(), pageEveryMs = SWITCH_PAGE_EVERY_MS } = {}) {
  let spell = null;
  let pagedAt = null; // when this switch last paged, on `now`
  let owed = false;   // the spell under way started inside the window and has not paged
  const label = typeof name === 'string' && name !== '' ? name : 'a kill file';
  const failed = err => log(`kill switch ${label}: telling the owner failed (${codeOf(err)})`);
  const pages = typeof onError === 'function';
  const page = (code, at) => {
    pagedAt = at;
    owed = false;
    try { Promise.resolve(onError(label, code)).catch(failed); } catch (e) { failed(e); }
  };
  const windowOver = at => pagedAt === null || at - pagedAt >= pageEveryMs;
  return () => {
    const r = readKillFile(path, lstat);
    const err = r.there && r.why !== 'file' ? r.why : null;
    if (err !== null && spell === null) {
      spell = err;
      log(`kill switch ${label}: its file could not be read (${err}), so the switch reads as on until it can`);
      if (pages) {
        const at = now();
        if (windowOver(at)) page(err, at);
        else {
          owed = true;
          log(`kill switch ${label}: not paged again yet (at most one page in ${Math.round(pageEveryMs / 3600e3)} h); paged then if its file still can't be read`);
        }
      }
    } else if (err !== null && owed) {
      const at = now();
      if (windowOver(at)) page(spell, at);
    } else if (err === null && spell !== null) {
      // A spell that ends owes nothing: `owed` is read only while a spell runs, and the
      // next spell's start sets it afresh.
      spell = null;
      log(`kill switch ${label}: its file can be read again (${r.there ? 'it is there' : 'it is not there'})`);
    }
    return r.there;
  };
}

// The page for an alert switch that reads as on only because its file can't be read
// (killSwitch's onError): fixed words, the switch's name and the error's code, no path.
// `what` is what the switch has stopped.
export const unreadableSwitchPage = (name, code, what) =>
  `The kill file ${name} can't be read (${code}), so JarvisOS reads it as on: ${what} until it can be read or is removed. The service log says when it started.`;
