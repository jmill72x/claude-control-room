// A file's path as the page may have it: a short hash, never the path (board 5057beb8,
// Ultron's 11-13 L5, first flagged 2026-10-21). `/api/dashboard` goes to every device on
// the tailnet, and an absolute path under the owner's home names the account, the
// projects and the sessions. Three things in the `sessions` panel still carried one:
//
//   recentSessions[].id   the transcript's path (a stable key for a list row)
//   unreadablePaths       each transcript, meta file or folder a pass could not read
//   unavailableRoots      each transcript root it could not list
//
// The page and the mod read the first as a key and the other two as a count (`.length`),
// so each entry becomes its hash: the key stays stable from poll to poll, the counts stay
// the counts, and a page built before this change reads them as it always did. The live
// agents panel's row id is the same hash of the same path (lib/live-agents.mjs), which the
// lead recomputes over its own subagent files to find the run a stop names, so the hash
// itself must never change.
//
// What could not be read is said in the service log instead (unreadLine), once each time
// the set changes: the log is the owner's file on this machine, where a path is no secret.
//
// The two "could not read" lists are hashed with a salt of this process's own (board
// d057ed73, Ultron's 12-05 L4). What they hash is a folder path, and a folder path under a
// home is a short list of likely spellings: with the plain hash, anyone on the tailnet
// could try `/Users/<name>/.claude/projects` and its neighbours and learn which is right.
// With 16 random bytes, made at the start and kept nowhere, a guess can't be checked, and
// the entries still differ from one another and stay the same from poll to poll. The salt
// is for those two lists only: a row's id and a recent session's id hash a path with a
// random session id in it, and the lead recomputes the row's, so those are never salted.
import { createHash, randomBytes } from 'node:crypto';
import { oneLine } from './chat-events.mjs';

export const PATH_ID = /^[0-9a-f]{16}$/;
export const pathId = file => (typeof file === 'string' ? createHash('sha256').update(file).digest('hex').slice(0, 16) : null);
// A list of paths as their hashes, one each, in order (so its length is the count); anything
// that is no list is an empty one, and an entry that is no path is dropped. With `salt` (a
// Buffer of SALT_BYTES or more, newSalt's), each hash is of the salt and the path, so it
// can't be recomputed from a guessed path; a salt that is anything else throws, since a
// caller that meant to salt must never fall back to the plain hash without a word.
export const SALT_BYTES = 16;
export const newSalt = () => randomBytes(SALT_BYTES);
const saltedId = (salt, file) => (typeof file === 'string' ? createHash('sha256').update(salt).update('\0').update(file).digest('hex').slice(0, 16) : null);
export function pathIds(list, salt = undefined) {
  if (salt !== undefined && !(Buffer.isBuffer(salt) && salt.length >= SALT_BYTES)) throw new TypeError('pathIds: the salt must be a Buffer of 16 bytes or more');
  if (!Array.isArray(list)) return [];
  return list.map(salt === undefined ? pathId : file => saltedId(salt, file)).filter(id => id !== null);
}

// How many paths one log line names; the rest are a number.
export const UNREAD_NAMES_MAX = 5;
// The log line for what a sessions pass could not read, or null when nothing changed since
// `before` (the last call's `key`). Answers { key, line }: `key` goes into the next call.
// A path is another program's text (a folder under the transcripts root can be named
// anything), so each is shown through the one-line guard.
export function unreadLine(before, roots, paths) {
  const strings = v => (Array.isArray(v) ? v.filter(p => typeof p === 'string') : []);
  const all = [...strings(roots).map(p => `root ${p}`), ...strings(paths).map(p => `path ${p}`)];
  const key = JSON.stringify(all);
  if (key === before) return { key, line: null };
  if (all.length === 0) return { key, line: before === null || before === undefined ? null : 'sessions: every transcript root and path was read again' };
  const named = all.slice(0, UNREAD_NAMES_MAX).map(p => oneLine(p, 300)).join('; ');
  const more = all.length > UNREAD_NAMES_MAX ? ` and ${all.length - UNREAD_NAMES_MAX} more` : '';
  return { key, line: `sessions: ${all.length} transcript root${all.length === 1 ? '' : 's'} or path${all.length === 1 ? '' : 's'} could not be read (the page gets the count, never the path): ${named}${more}` };
}
