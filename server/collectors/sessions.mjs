import { open, readdir, readFile, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { basename, dirname, join, sep } from 'node:path';
import { TRANSCRIPT_ROOTS, parseTranscriptFile, dropCopiedRequests } from '../lib/parse-transcript.mjs';
import { parseCoworkSession } from '../lib/cowork.mjs';
import { MISSED_RECENT_MS, FUTURE_MAX_MS } from '../lib/live-agents.mjs';

// `failures` collects every directory we could not list. Swallowing these
// silently is what let an unreadable tree look like an empty one: stat()
// succeeding proves nothing, since a chmod 311 directory stats fine and then
// throws EACCES on readdir.
//
// Cowork transcripts already sit ~6 levels below their root, so a cap of 8 was
// uncomfortably close to legitimate depth. Truncation is recorded rather than
// silent: a tree we stopped short of is not a tree we found nothing in.
//
// Only regular files are listed. A FIFO named like a transcript would block
// the read that opens it, and the collector would then never finish a pass
// again (the registry skips a run while the last one is still going); a
// socket, device or symlink isn't a transcript either (the 2026-10-21 security review).
const MAX_DEPTH = 12;

async function walk(dir, match, out = [], failures = [], depth = 0) {
  if (depth > MAX_DEPTH) {
    failures.push(dir);
    return out;
  }
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    failures.push(dir);
    return out;
  }
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) await walk(full, match, out, failures, depth + 1);
    else if (e.isFile() && match(e.name)) out.push(full);
  }
  return out;
}

// A subagent's transcript is <session>/subagents/agent-<id>.jsonl, and Claude
// Code writes a .meta.json beside it naming the agent (`agentType`, such as an
// agent file's slug, or general-purpose) and the one-line brief it was given
// (`description`). Only those two fields are kept. No meta file is no meta,
// not a failure: the run just can't be put to an agent. One that can't be read
// or parsed throws, and the caller reports it, and so does one that isn't a
// regular file: it is opened without following a symlink and without waiting
// on a FIFO, then checked, as the avatar route does (lib/avatars.mjs).
const MAX_META_BYTES = 64 * 1024;
const META_FLAGS = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
// (Any depth under `subagents` counts: a helper's file in a folder of its own there must never read as
// the session's own thread.)
export const isSubagentFile = file => basename(file).startsWith('agent-') && dirname(file).split(sep).includes('subagents');
const field = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);
export async function readSubagentMeta(file) {
  const path = file.replace(/\.jsonl$/, '.meta.json');
  let handle;
  try {
    handle = await open(path, META_FLAGS);
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
  let text;
  try {
    const info = await handle.stat();
    if (!info.isFile()) throw new Error(`${path} is not a regular file`);
    if (info.size > MAX_META_BYTES) throw new Error(`${path} is larger than a meta file should be`);
    text = await handle.readFile('utf8');
  } finally {
    await handle.close().catch(() => {});
  }
  const d = JSON.parse(text);
  if (d === null || typeof d !== 'object' || Array.isArray(d)) throw new Error(`${path} is not an object`);
  // requestShape: "background" or not; only a background run can be stopped (lib/live-agents.mjs).
  return { agentType: field(d.agentType, 200), description: field(d.description, 1000), requestShape: field(d.requestShape, 40) };
}

// Each transcript is read as a stream, a line at a time (parseTranscriptFile),
// never whole: one string can't hold more than about 512 MiB, and a long-running
// session's file grows past that within a week.
//
// `cache` is a Map the caller keeps from one pass to the next (server.mjs holds
// one) so that a pass reads only the transcripts that changed since the last. Of
// the week's files on 2026-10-20, 174 carried usage and 2,000 more were the
// dashboard's own /usage polls, and nearly all of them were finished. An entry
// keeps the file's size, mtime and inode as stat gave them before the read, plus
// what the read found, and any difference in the three reads the file again.
// Taking the stat before the read means a file written to during the read is
// read again on the next pass, never kept short. A file that fails to read is not
// kept, so it is tried and reported again every pass. With no cache, every file
// is read every pass, as before.
//
// A subagent's meta file is read along with its transcript, so only when the
// transcript is. One that fails is reported and its entry not kept, so it is
// tried and reported again next pass, as a failed transcript is.
//
// `sessionNames` maps each top-level session's id to its latest `agent-name`
// (a session started as `claude -n <name>`), from every transcript read,
// including those with no usage. A subagent's lines carry its parent's
// sessionId, so this is how a subagent finds the session that started it.
// `closedSessions` holds the ids of the top-level sessions whose transcript ends with the
// exit line Claude Code writes (`closed`, lib/parse-transcript.mjs), from the same files:
// a subagent of a session that exited can't still be waiting on a background child
// (lib/live-agents.mjs, backgroundLive).
//
// `unreadableRecentPaths` (Ultron's 12-07 L1): of `unreadablePaths`, the ones that could hide a
// run live now, for the idle wake-up (lib/live-agents.mjs, sessionsMayHideRun): every
// folder that could not be listed and every transcript that could not be stat'd (its age
// is unknown), and a transcript or .meta.json that could not be read, or was read only in
// part, when the transcript was written within MISSED_RECENT_MS of `now`. A Cowork
// session file (local_*.json) never counts: no live run is read from one.
export async function collectSessions({
  roots = TRANSCRIPT_ROOTS,
  maxAgeMs = 7 * 24 * 3600 * 1000,
  cache = null,
  readTranscript = parseTranscriptFile,
  readMeta = readSubagentMeta,
  statFile = stat,
  now = Date.now()
} = {}) {
  const cutoff = now - maxAgeMs;
  const recentFrom = now - MISSED_RECENT_MS;
  const transcripts = [];
  const coworkSessions = [];
  const unavailableRoots = [];
  const unreadablePaths = [];
  const recentMissed = new Set();
  const sessionNames = new Map();
  const closedSessions = new Set();
  const seen = new Set();

  for (const { root, surface } of roots) {
    const failures = [];
    // The folders the walks could not list (or cut at MAX_DEPTH).
    const dirs = [];
    const jsonlFiles = await walk(root, n => n.endsWith('.jsonl'), [], dirs);
    // The root itself being unlistable means this whole surface is unreadable,
    // not empty. A failure deeper in the tree costs us one project's sessions,
    // which understates totals — reported, but not fatal.
    if (dirs.includes(root)) {
      unavailableRoots.push(root);
      continue;
    }
    failures.push(...dirs);
    // A failure that could hide a live run, by its transcript's mtime.
    const missed = (path, mtimeMs) => {
      failures.push(path);
      if (mtimeMs >= recentFrom) recentMissed.add(path);
    };
    for (const file of jsonlFiles) {
      let info;
      try { info = await statFile(file); } catch { missed(file, Infinity); continue; }
      // Listed as a regular file, but it could have been swapped since.
      if (!info.isFile()) continue;
      if (info.mtimeMs < cutoff) continue;
      seen.add(file);
      let entry = cache?.get(file);
      if (!entry || entry.size !== info.size || entry.mtimeMs !== info.mtimeMs || entry.ino !== info.ino) {
        // One unreadable file must cost us that file, not the whole panel.
        let read;
        try {
          read = await readTranscript(file, surface);
        } catch {
          cache?.delete(file);
          missed(file, info.mtimeMs);
          continue;
        }
        const { oversizedLines = 0, ...parsed } = read;
        const subagent = isSubagentFile(file);
        let meta = null, metaFailed = false;
        if (subagent) {
          try {
            meta = await readMeta(file);
          } catch {
            metaFailed = true;
            missed(file.replace(/\.jsonl$/, '.meta.json'), info.mtimeMs);
          }
        }
        // Claude Code writes one transcript FILE per parent session plus one
        // more per sub-agent it spawns, and every one of those files carries
        // the SAME sessionId. collectSessions emits one entry per file, so
        // sessionId alone cannot key these entries uniquely downstream — the
        // file path can: readdir never yields the same path twice in a walk,
        // and it is stable across polls (same file, same path) so a session
        // row does not needlessly remount while nothing about it changed.
        entry = { size: info.size, mtimeMs: info.mtimeMs, ino: info.ino, oversizedLines, transcript: { ...parsed, filePath: file, subagent, meta } };
        if (metaFailed) cache?.delete(file);
        else cache?.set(file, entry);
      }
      if (!entry.transcript.subagent && entry.transcript.sessionId && entry.transcript.agentName) {
        sessionNames.set(entry.transcript.sessionId, entry.transcript.agentName);
      }
      if (!entry.transcript.subagent && entry.transcript.sessionId && entry.transcript.closed === true) {
        closedSessions.add(entry.transcript.sessionId);
      }
      // A line too long to decode is a part of this file that went unread.
      if (entry.oversizedLines > 0) missed(file, info.mtimeMs);
      if (entry.transcript.records.length === 0) continue;
      transcripts.push(entry.transcript);
    }
    if (surface === 'Cowork') {
      // It lists the same folders as the first walk, so this adds only one that went
      // unreadable between the two (the dedupe below drops the rest).
      const listed = dirs.length;
      const sessionFiles = await walk(root, n => n.startsWith('local_') && n.endsWith('.json'), [], dirs);
      failures.push(...dirs.slice(listed));
      for (const file of sessionFiles) {
        // A malformed session file and one we are not allowed to open are
        // different problems with the same consequence — a project missing from
        // the panel — so both are recorded, exactly as the .jsonl path does.
        // The single catch swallowed EACCES as if it were bad JSON and reported
        // neither, which is how a whole unreadable Cowork tree looked empty.
        let text;
        try {
          text = await readFile(file, 'utf8');
        } catch {
          failures.push(file);
          continue;
        }
        try {
          coworkSessions.push(parseCoworkSession(JSON.parse(text)));
        } catch {
          failures.push(file);
        }
      }
    }
    // Captured after both walks for this root so Cowork-walk failures are
    // included, not just the jsonl walk's. Deduped: the jsonl and Cowork
    // walks both traverse the whole tree (only file selection differs), so
    // an unreadable subdirectory under a Cowork root is hit by readdir
    // twice and would otherwise be double-counted.
    // Every folder either walk could not list may hold a live run (L1); a Cowork session
    // file it could not read can't.
    for (const dir of dirs) recentMissed.add(dir);
    for (const path of failures) {
      if (!unreadablePaths.includes(path)) unreadablePaths.push(path);
    }
  }

  // Forget the files that are gone or have aged out, so the cache never holds
  // more than the week's files. Not after a pass that couldn't list a root: its
  // files went unseen, not missing, and dropping them would mean reading them all
  // again once the root is back.
  if (cache && unavailableRoots.length === 0) {
    for (const file of cache.keys()) if (!seen.has(file)) cache.delete(file);
  }

  if (roots.length > 0 && unavailableRoots.length === roots.length) {
    // Fixed words for the page (the panel's `error` goes to every device on the tailnet);
    // which roots is the log's (collectors/registry.mjs logs `logDetail`). Board d057ed73,
    // Ultron's 12-05 L3: the roots, under the owner's home, used to be in the message.
    throw Object.assign(new Error(`no transcript root is readable (${unavailableRoots.length} tried; the service log names ${unavailableRoots.length === 1 ? 'it' : 'them'})`), { logDetail: unavailableRoots.join(', ') });
  }
  // A request copied into a second file (a forked subagent's transcript opens
  // with the parent's launching line) counts once, so this runs over every
  // file read, not per file. lastTs comes after it, from the records kept, and
  // a file left with no request of its own drops out as an empty one does.
  // lastTs is a time the file was written, so a record dated further ahead than
  // FUTURE_MAX_MS is not taken and one within it is now (Ultron's 12-06 low 5 on §79):
  // a single line dated next year made its project "edited" in the future, first on
  // the list, for as long as it stood ahead of the clock. The records stay as read;
  // each reader drops the far-ahead ones itself (lib/agent-work.mjs, lib/aggregate.mjs).
  const until = now + FUTURE_MAX_MS;
  const counted = dropCopiedRequests(transcripts)
    .filter(t => t.records.length > 0)
    .map(t => ({ ...t, lastTs: Math.min(now, t.records.reduce((max, r) => (r.ts <= until ? Math.max(max, r.ts) : max), -Infinity)) }));
  // A partially-read set understates every total, so say so rather than
  // presenting the remainder as complete.
  return { transcripts: counted, coworkSessions, unavailableRoots, unreadablePaths, unreadableRecentPaths: unreadablePaths.filter(p => recentMissed.has(p)), sessionNames, closedSessions };
}
