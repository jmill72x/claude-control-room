// The heal ledger (design §5.6): one line per closed loop in data/heals.json, 0600,
// written to a temp file and renamed into place, keeping the last 30 days. The runner
// counts its rate limits from it, and the page's Loops panel lists its recent lines.
//
// A file that exists but can't be read as a list is never written over: `load` throws,
// and the runner keeps every heal off for the run (a ledger that can't count can't
// enforce the limits).
//
// Beside it, heals.json.page: one page owed for a tapped restart (lib/heal-restart.mjs). It is left
// at the tap and taken away by the page, so that a server that keeps starting on a full disk, where
// no line can say that it paged, does so once. It holds nothing.
import { readFile, writeFile, rename, mkdir, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { keptLines } from './heal.mjs';

export function createHealLedger({ path, now = () => Date.now() }) {
  const owed = `${path}.page`;
  let lines = [];
  let read = false; // the file was read, or there was none yet
  let queue = Promise.resolve();
  const serial = fn => {
    const run = queue.then(fn);
    queue = run.catch(() => {});
    return run;
  };

  async function save() {
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    const tmp = `${path}.tmp-${randomBytes(4).toString('hex')}`;
    // The temp file is made 0600, and the rename keeps its mode.
    try {
      await writeFile(tmp, JSON.stringify(lines, null, 1), { mode: 0o600 });
      await rename(tmp, path);
    } catch (err) {
      await unlink(tmp).catch(() => {});
      throw err;
    }
  }

  return {
    // The lines on file; 0 when there is no file yet. Throws when the file is there
    // but isn't a list.
    async load() {
      read = false;
      let raw;
      try {
        raw = await readFile(path, 'utf8');
      } catch (err) {
        if (err?.code === 'ENOENT') { lines = []; read = true; return 0; }
        throw err;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('the heal ledger is not a list');
      lines = keptLines(parsed, now());
      read = true;
      return lines.length;
    },
    lines: () => lines,
    // Whether `lines` is what the file held: false before a load, and after one that threw. No
    // lines is then not the same as nothing done (lib/without.mjs).
    readable: () => read,
    // Whether it could be left.
    async owePage() {
      try { await writeFile(owed, '', { mode: 0o600 }); return true; } catch { return false; }
    },
    // Whether the page may go out: false only when it was taken before. Any other failure says
    // nothing about that, and a page too many is better than none.
    async takePage() {
      try { await unlink(owed); return true; } catch (err) { return err?.code !== 'ENOENT'; }
    },
    // One closed loop. The line is kept in memory only once it is on disk.
    append(line) {
      return serial(async () => {
        const before = lines;
        lines = keptLines([...lines, line], now());
        try {
          await save();
        } catch (err) {
          lines = before;
          throw err;
        }
      });
    }
  };
}
