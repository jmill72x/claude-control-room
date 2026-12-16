// The done-lane archive's setting and its timer (board 17924110). The move itself is
// the store's (todos.mjs, archiveDone): it runs in the same queue as every PUT, so it
// never interleaves with a save, and it changes the board's revision like any write.
//
// config.json:
//   "board": { "archiveDays": 14 }   Done items finished 14 or more days ago move out
//   no "board" block, or null        off: nothing is ever moved (the default)
//
// Off by default, so archiving starts only when Jeff picks it over a higher save limit.
// While it is on, each move also runs the size guard (todos.mjs, pickUnderPressure; board
// 4a5bcb4d): over 80% of the save limit, Done items go before their day, oldest first.

export const ARCHIVE_DAYS_MAX = 365;
// The first run waits a little after a start, then one an hour: an item crosses its
// day at most an hour late, and a busy board (one written in the last two minutes,
// ARCHIVE_QUIET_MS) is simply tried again next hour.
export const ARCHIVE_FIRST_MS = 2 * 60 * 1000;
export const ARCHIVE_EVERY_MS = 60 * 60 * 1000;
// How many ids one restore may name: a page tap names one, and a script that wants
// more makes more calls.
export const RESTORE_MAX_IDS = 50;

import { ARCHIVE_WARN_BYTES } from '../todos.mjs';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function readBoardArchiveConfig(config) {
  const problems = [];
  const off = state => ({ on: false, state, days: null, problems });
  const raw = config?.board;
  if (raw === undefined || raw === null) return off('unset');
  if (!isObject(raw)) {
    problems.push('board is not an object; the done-lane archive stays off');
    return off('off');
  }
  for (const k of Object.keys(raw)) if (k !== 'archiveDays') problems.push(`board.${k} is not a setting (only "archiveDays"); it is ignored`);
  const days = raw.archiveDays;
  if (days === undefined || days === null) return off('off');
  if (!Number.isInteger(days) || days < 1 || days > ARCHIVE_DAYS_MAX) {
    problems.push(`board.archiveDays must be a whole number of days from 1 to ${ARCHIVE_DAYS_MAX}, or null for off; the done-lane archive stays off`);
    return off('off');
  }
  return { on: true, state: 'on', days, problems };
}

const kb = n => `${Math.round(n / 1024)} KB`;

// The log line for a move that took something. Counts and sizes only: no item text.
// A move the size guard added to (todos.mjs, pickUnderPressure) says how many it took
// before their day and the save body's share of the limit before and after. One that
// kept an archived copy beside a moved item with its id written the other way says how
// many (todos.mjs, `clashing`; board 3f219dfa).
export function archiveLogLine(result, days) {
  const early = Number.isInteger(result.early) && result.early > 0 ? result.early : 0;
  const n = result.moved - early;
  const items = k => `${k} done item${k === 1 ? '' : 's'}`;
  const dueWords = `${items(n)} finished ${days} or more days ago`;
  const earlyWords = `${n === 0 ? items(early) : `and ${early} more`} finished less than ${days} days ago,` +
    ` because the board was at ${result.share?.before ?? '?'}% of its save limit (now ${result.share?.after ?? '?'}%)`;
  const words = early === 0 ? dueWords : n === 0 ? earlyWords : `${dueWords}, ${earlyWords}`;
  return `board: archived ${words}` +
    ` (board file ${kb(result.before)} -> ${kb(result.after)}; the archive holds ${result.archived})` +
    (Number.isInteger(result.clashing) && result.clashing > 0
      ? `; ${result.clashing} archived item${result.clashing === 1 ? ' holds the id of a moved item' : 's hold the ids of moved items'} written the other way (7 and "7"), so both are in the archive: change one id by hand`
      : '') +
    (result.first ? '; the board before this first move is kept in todos-history/ as todos-pre-archive-*.json' : '');
}

// Runs the move on a timer. `status()` is what the board panel shows: whether it is
// on, its days, and the last run's outcome.
export function createArchiveSweeper({
  store, days, log = console.log, now = () => Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout,
  firstMs = ARCHIVE_FIRST_MS, everyMs = ARCHIVE_EVERY_MS
}) {
  let timer = null;
  let running = null;
  let last = null;
  let failing = false;

  const run = async () => {
    if (running) return running;
    running = (async () => {
      const at = now();
      try {
        const result = await store.archiveDone({ days, now: at });
        last = { at, moved: result.moved, ...(result.early > 0 ? { early: result.early } : {}), ...(result.held ? { held: result.held } : {}) };
        if (result.moved > 0) log(archiveLogLine(result, days));
        // Said on each move past it (Ultron L5): the file is read whole on every move.
        if (result.moved > 0 && result.archiveBytes > ARCHIVE_WARN_BYTES) {
          log(`board: the archive file is ${Math.round(result.archiveBytes / (1024 * 1024))} MB, over ${ARCHIVE_WARN_BYTES / (1024 * 1024)} MB; it is read whole on every move and bring-back`);
        }
        if (failing) log('board: the archive move works again');
        failing = false;
      } catch (err) {
        last = { at, moved: 0, error: err?.message ?? String(err) };
        // Said once per failing spell, not every hour.
        if (!failing) log(`board: the archive move failed, nothing was moved (${last.error})`);
        failing = true;
      }
      return last;
    })();
    try {
      return await running;
    } finally {
      running = null;
    }
  };

  const schedule = ms => {
    timer = setTimer(async () => {
      await run();
      if (timer !== null) schedule(everyMs);
    }, ms);
    timer?.unref?.();
  };

  return {
    run,
    start() {
      if (timer === null) schedule(firstMs);
    },
    stop() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
    // For the dashboard payload, which every paired device reads: no error text (it
    // can name a path), only that the last run failed. The log has the words.
    status() {
      if (!last) return { on: true, days, last: null };
      const { error, ...rest } = last;
      return { on: true, days, last: error ? { ...rest, failed: true } : rest };
    }
  };
}
