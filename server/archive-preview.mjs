// What the done-lane archive (board 17924110) would move, without moving anything.
//
//   node server/archive-preview.mjs --days 14
//   node server/archive-preview.mjs --days 14 --file /path/to/a/copy.json
//
// It reads the board file (server/todos.json, or --file) and prints counts and sizes
// only, never an item's text: how many Done items are 14 or more days old by the
// archive's clock (todos.mjs, archiveClock), how many of those have no doneAt, and
// the save body before and after against the 1 MiB limit, and how many more the size
// guard would move (board 4a5bcb4d) when the board would otherwise stay over 80% of it.
// It writes nothing: the move
// itself runs only inside the server, under the board's lock (config's
// board.archiveDays).
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pickArchivable, pickUnderPressure, PRESSURE_HIGH_SHARE, BOARD_MAX_BODY } from './todos.mjs';
import { ARCHIVE_DAYS_MAX } from './lib/board-archive.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// `early` is what the size guard (todos.mjs, pickUnderPressure; board 4a5bcb4d) would take
// on top, while what stays is over 80% of the limit: `after` counts it.
export function preview(list, { days, now = Date.now(), cap = BOARD_MAX_BODY }) {
  const due = pickArchivable(list, { days, now });
  const early = pickUnderPressure(list, { now, maxBytes: cap, taken: due });
  const going = new Set([...due, ...early]);
  const stay = list.filter(t => !going.has(t));
  const body = l => Buffer.byteLength(JSON.stringify(l));
  return {
    items: list.length,
    done: list.filter(t => t?.lane === 'done').length,
    moving: due.length,
    early: early.length,
    undated: due.filter(t => !t.doneAt).length,
    before: body(list),
    after: body(stay),
    cap
  };
}

const pct = (n, cap) => `${Math.round((n / cap) * 100)}%`;
const kb = n => `${Math.round(n / 1024)} KB`;

export function previewLines(p, days) {
  const early = Number.isInteger(p.early) ? p.early : 0;
  return [
    `${p.moving} of ${p.done} done items are ${days} or more days old (${p.undated} of them finished before doneAt existed)`,
    ...(early > 0 ? [`the size guard would move ${early} more, finished at least a day ago, oldest first: the board would be over ${Math.round(PRESSURE_HIGH_SHARE * 100)}% of the limit without them`] : []),
    `save body ${kb(p.before)} (${pct(p.before, p.cap)} of the limit) -> ${kb(p.after)} (${pct(p.after, p.cap)}); ${p.items - p.moving - early} items stay on the board`
  ];
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = process.argv.slice(2);
  const at = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const days = Number(at('--days'));
  const file = at('--file') ?? join(HERE, 'todos.json');
  if (!Number.isInteger(days) || days < 1 || days > ARCHIVE_DAYS_MAX) {
    console.error(`usage: node archive-preview.mjs --days N [--file board.json]   (N from 1 to ${ARCHIVE_DAYS_MAX})`);
    process.exit(2);
  }
  try {
    const list = JSON.parse(await readFile(file, 'utf8'));
    if (!Array.isArray(list)) throw new Error('the file does not contain a list');
    for (const line of previewLines(preview(list, { days }), days)) console.log(line);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
