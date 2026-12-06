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
import { oneLine } from './chat-events.mjs';

export const PATH_WORDS = '(a path)';
export const PAGE_ERROR_MAX = 300;
const FILE_URL = /file:\/\/[^\s'"`,;()<>[\]{}]*/gi;
const QUOTED = /(['"`])(?:(?:~|\.{1,2})\/[^'"`\n]*|\/[^'"`\n/]+\/[^'"`\n]*)\1/g;
const BARE = /(?<![\w:/.~-])(?:(?:~|\.{1,2})(?:\/[^\s/'"`,;()<>[\]{}]+)+|(?:\/[^\s/'"`,;()<>[\]{}]+){2,})\/?/g;

// The text with every path taken out. Not a string: nothing.
export function withoutPaths(text) {
  if (typeof text !== 'string') return '';
  return text.replace(FILE_URL, PATH_WORDS).replace(QUOTED, PATH_WORDS).replace(BARE, PATH_WORDS);
}

// An error (or its text) as the page gets it: its message with no path, on one line
// (lib/chat-events.mjs, oneLine: a control or hidden character is shown as a marker), cut
// at PAGE_ERROR_MAX (the cut says how many characters went).
export function pageErrorText(error) {
  const text = String(error?.message ?? error ?? '');
  return oneLine(withoutPaths(text), PAGE_ERROR_MAX);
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
    return `collector: ${oneLine(name, 40)} failed, and the page got its error without the paths; the whole of it: ${oneLine(whole, HELD_LINE_MAX)}${more}`;
  };
}
