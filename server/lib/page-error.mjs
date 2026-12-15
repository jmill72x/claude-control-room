// A collector's error as the page may have it (board d057ed73, Ultron's 12-05 L3).
// A panel that fails sends its error's text in its envelope (`error`, cache.mjs), and the
// page and the mod show it ("Unavailable: …"). `/api/dashboard` goes to every device on
// the tailnet, and an error's text is whatever the thing that failed wrote: Node's file
// errors quote the path (`ENOENT: no such file or directory, open '/Users/…'`), a failed
// program's names its own (`Command failed: /usr/bin/python3 -I /Users/…/job-status`),
// and one collector listed the transcript roots it could not read. Each names the
// account and where its projects are, which lib/path-id.mjs took out of the panels.
//
// So the text is cleaned in the one place every collector's error passes (cache.mjs,
// `fail`): anything that reads as a path becomes PATH_WORDS, and the text is one line of
// PAGE_ERROR_MAX characters at most. What the words say is kept ("no such file or
// directory, open (a path)"), so the page still says why a panel is unavailable. The
// whole text goes to the service log instead (collectors/registry.mjs, heldLine), which
// is the owner's file on this machine.
//
// What reads as a path:
//   - a `file://` URL, whole
//   - a quoted run (as Node quotes one), spaces and all, that starts `~/`, `./` or `../`,
//     or `/` with a second `/` further on
//   - a bare run of two or more `/segment`s (`/Users/someone`, `/usr/bin/python3`), or
//     `~/` or `./` with one or more, up to the next space or closing mark
// and what does not: any other URL's path (the `/` follows a letter, a digit, `:` or
// `/`), a date or a fraction (`12/05`, `and/or`), and a single `/word`, quoted or not
// (the CLI's own `/usage`), which names nothing of this machine. A bare path with a space in it is cut at the
// space, so its tail stays; the head, with the home folder's name, is what goes.
//
// A path glued to what is before it (Ultron's 12-06 low 1 on §79): `host:/Users/…`,
// `file:/Users/…` and `directory:/Users/…` are paths, so `:` is no longer in the bare
// rule's lookbehind (a URL's `/` still follows `/` or a digit: `https://…`, `ws://…`,
// `host:8322/a` stay). Others the patterns can't tell from a URL or a word (`-C/Users/…`,
// `//Users/…`, `…/Users/…`, the tail of `/Volumes/Macintosh HD/Users/…`, `~someone/x`,
// a transcript folder's `-Users-someone-Projects`) are caught by value after them: the
// home folder, its `-` spelling and `~` with its owner's name, each with the rest of its
// run, are taken out wherever they stand (homeRules).
import { homedir } from 'node:os';
import { oneLine } from './chat-events.mjs';

export const PATH_WORDS = '(a path)';
export const PAGE_ERROR_MAX = 300;
const FILE_URL = /file:\/\/[^\s'"`,;()<>[\]{}]*/gi;
const QUOTED = /(['"`])(?:(?:~|\.{1,2})\/[^'"`\n]*|\/[^'"`\n/]+\/[^'"`\n]*)\1/g;
const BARE = /(?<![\w/.~-])(?:(?:~|\.{1,2})(?:\/[^\s/'"`,;()<>[\]{}]+)+|(?:\/[^\s/'"`,;()<>[\]{}]+){2,})\/?/g;
const RUN = '[^\\s\'"`,;()<>[\\]{}]*';
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HOME = homedir();

// The by-value rules for one home folder: the folder itself (any case: the disk is), its
// `-` spelling (a Claude Code project folder's name: every character but a letter or a
// digit made `-`) and `~name`, each with the rest of its run. None for a home too short to
// name an account (`/`, `/x`), which would take out every path; the `-` spelling only for a
// home of two parts or more (`-root` alone is too common a run of letters).
const homeCache = new Map();
export function homeRules(home) {
  if (typeof home !== 'string') return [];
  if (homeCache.has(home)) return homeCache.get(home);
  const parts = home.split('/').filter(Boolean);
  const rules = [];
  if (home.startsWith('/') && parts.length >= 1 && parts.join('/').length >= 2) {
    rules.push(new RegExp(`${escapeRe(home.replace(/\/+$/, ''))}${RUN}`, 'gi'));
    if (parts.length >= 2) rules.push(new RegExp(`${escapeRe(home.replace(/\/+$/, '').replace(/[^A-Za-z0-9]/g, '-'))}${RUN}`, 'gi'));
    const name = parts[parts.length - 1];
    if (name.length >= 2) rules.push(new RegExp(`~${escapeRe(name)}(?![\\w.-])${RUN}`, 'g'));
  }
  if (homeCache.size < 8) homeCache.set(home, rules);
  return rules;
}

// The text with every path taken out. Not a string: nothing. `home` is the folder the
// by-value rules take out (this account's, by default; tests give an invented one).
export function withoutPaths(text, home = HOME) {
  if (typeof text !== 'string') return '';
  let out = text.replace(FILE_URL, PATH_WORDS).replace(QUOTED, PATH_WORDS).replace(BARE, PATH_WORDS);
  for (const rule of homeRules(home)) out = out.replace(rule, PATH_WORDS);
  return out;
}

// How much of an error is cleaned and shown (Ultron's 12-06 low 6 on §79): a failed
// command's error can be about 1 MB, once a minute, and the page keeps PAGE_ERROR_MAX of it
// and the log HELD_LINE_MAX, so only the first CLEAN_MAX UTF-16 units are cleaned and cut
// (never half a surrogate pair), and the rest is counted into the cut by its length, with
// nothing read: a character outside the BMP past the head counts as two there. (Counting
// code points meant reading every unit, which cost most of what the slice saved.)
//
// A run cut at CLEAN_MAX is dropped whole (Ultron's 12-15 low 1 on §105): a path that
// straddles the cut could leave its first part in the head (`HD/Users/someo`, `-Users-so`,
// `~so`), which no rule matches, since each needs the home folder's whole name. So when
// anything is cut, the head ends at its last space or closing mark (RUN's stop
// characters, the same that end a path for the rules above), and the unfinished run goes
// into the count with the rest. A head with no such mark is dropped whole. That also never
// leaves half a surrogate pair: a lone high surrogate is no stop character, so it goes
// with its run.
export const CLEAN_MAX = 4000;
const STOP = /[\s'"`,;()<>[\]{}]/;
export function headOf(text) {
  if (text.length <= CLEAN_MAX) return { head: text, rest: 0 };
  let end = CLEAN_MAX;
  while (end > 0 && !STOP.test(text[end - 1])) end -= 1;
  return { head: text.slice(0, end), rest: text.length - end };
}

// The service log's cut (Ultron's L4 on §106): the log is the owner's file and gets the
// whole text, paths and all, so nothing there needs a run dropped, and dropping one only
// loses words (a one-run error would log as the count alone). A plain cut at CLEAN_MAX,
// never half a surrogate pair.
export function sliceOf(text) {
  if (text.length <= CLEAN_MAX) return { head: text, rest: 0 };
  let end = CLEAN_MAX;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { head: text.slice(0, end), rest: text.length - end };
}

// An error (or its text) as the page gets it: its message with no path, on one line
// (lib/chat-events.mjs, oneLine: a control or hidden character is shown as a marker), cut
// at PAGE_ERROR_MAX (the cut says how many characters went). Only its head is cleaned
// (headOf); past CLEAN_MAX the count is of the text as thrown, paths and all.
export function pageErrorText(error) {
  const { head, rest } = headOf(String(error?.message ?? error ?? ''));
  // A head with nothing left (one run longer than CLEAN_MAX) is the count alone.
  if (head === '') return rest > 0 ? `⋯ ${rest} more cut` : '';
  return oneLine(withoutPaths(head), PAGE_ERROR_MAX, rest);
}

// The whole of an error for the service log: its message, and `logDetail` when the
// thrower put the paths there and fixed words in the message (collectors/sessions.mjs).
export function logErrorText(error) {
  const text = String(error?.message ?? error ?? '');
  return typeof error?.logDetail === 'string' && error.logDetail !== '' ? `${text}: ${error.logDetail}` : text;
}

// How long one collector's same text is not said again, and how many lines an hour one
// collector may have: a text that differs every run (a pid, a time in it) must not write
// a line a minute for a day.
export const HELD_SAME_MS = 60 * 60 * 1000;
export const HELD_PER_HOUR = 6;
export const HELD_LINE_MAX = 600;

// The log's side of it. `note(name, error, now)` answers the line to log for a failed
// collector, or null: null when the page got the whole text (nothing was held back),
// when this collector said the same text within HELD_SAME_MS, or when it has had
// HELD_PER_HOUR lines in the last hour (those are counted into its next line).
export function createHeldErrors({ sameMs = HELD_SAME_MS, perHour = HELD_PER_HOUR } = {}) {
  const by = new Map(); // name -> { text, at, lines: [times], skipped }
  return function note(name, error, now = Date.now()) {
    const whole = logErrorText(error);
    if (pageErrorText(error) === whole) return null;
    const s = by.get(name) ?? { text: null, at: -Infinity, lines: [], skipped: 0 };
    by.set(name, s);
    if (s.text === whole && now - s.at < sameMs) return null;
    s.lines = s.lines.filter(t => now - t < 60 * 60 * 1000);
    if (s.lines.length >= perHour) { s.skipped += 1; return null; }
    const more = s.skipped > 0 ? ` (${s.skipped} more not shown in the last hour)` : '';
    s.text = whole; s.at = now; s.skipped = 0;
    s.lines.push(now);
    const { head, rest } = sliceOf(whole);
    return `collector: ${oneLine(name, 40)} failed, and the page got its error without the paths; the whole of it: ${oneLine(head, HELD_LINE_MAX, rest)}${more}`;
  };
}
