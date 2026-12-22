// When the lead last changed the order of the next builds (the board items' `next`; board
// 93133dbf), so the page can say that a list is old. It keeps one time and a hash of the
// order in data/next-order.json (lib/sent-store.mjs): no title, no id, no history. It reads
// the board's file and never writes it.
import { createHash } from 'node:crypto';

// The order as it is marked: each item not done with a `next`, sorted. Any value counts here;
// which marks are shown is the page's to say (web/src/lib/orbit/up-next.js).
export function orderOf(todos) {
  const marks = todos.filter(t => t !== null && typeof t === 'object' && t.lane !== 'done' && t.next !== undefined && t.next !== null)
    .map(t => JSON.stringify([t.next, String(t.id)])).sort();
  return createHash('sha256').update(marks.join('\n')).digest('hex').slice(0, 16);
}

export function createNextOrder({ readBoard, store, clock = () => Date.now(), log = console.error }) {
  let kept = null;
  let failSaid = false;
  let queue = Promise.resolve();
  // One look. The first ever has nothing to compare with, so it keeps no time: `at` is null
  // until a change is seen. The time is of the look that saw it, so late by up to its spacing.
  async function look() {
    let todos;
    // A board that can't be read says nothing about the order.
    try { todos = JSON.parse(await readBoard()); } catch { return; }
    if (!Array.isArray(todos)) return;
    if (kept === null) {
      const was = await store.read();
      kept = { order: typeof was.order === 'string' ? was.order : null, at: Number.isFinite(was.at) ? was.at : null };
    }
    const order = orderOf(todos);
    if (order === kept.order) return;
    kept = { order, at: kept.order === null ? null : clock() };
    try { await store.write(kept); failSaid = false; } catch (err) {
      if (!failSaid) log(`next order: its time was not saved (${err?.code ?? err?.name ?? 'error'})`);
      failSaid = true;
    }
  }
  return {
    pass() { queue = queue.then(look).catch(() => {}); return queue; },
    at: () => kept?.at ?? null
  };
}
