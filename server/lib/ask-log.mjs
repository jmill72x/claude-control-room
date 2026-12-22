// When each question on the board was first seen there, so the page can say how many are new
// since the owner was last here (lib/since.mjs; board f2de89a1). The board has no time for
// this: `createdAt` is the item's, and a question is often put on an item that is weeks old.
//
// data/asks-seen.json (lib/sent-store.mjs): { began, seen: { item id: time } }. Ids and times
// only. It reads the board's file and never writes it.
import { asksOwner, needsWord } from './answers.mjs';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const asks = t => asksOwner(t) || needsWord(t);

// `putOff(item, now)` says he put the question off (lib/put-off.mjs): it is not on his list.
export function createAskLog({ readBoard, store, putOff = () => false, clock = () => Date.now(), log = console.error }) {
  let kept = null; // { began, seen: Map }
  let failSaid = false;
  let queue = Promise.resolve();

  // One look: the open questions, or null when the board can't be read. A time is of the look
  // that first saw the question, so late by up to their spacing. The first look ever can't
  // know when its questions came, but for an item made with one, so it takes `createdAt`, and
  // 0 without it. A question reworded, or put off and back, keeps its time; one that was taken
  // off the item and asked again gets a new one.
  async function look() {
    let todos;
    try { todos = JSON.parse(await readBoard()); } catch { return null; }
    if (!Array.isArray(todos)) return null;
    const now = clock();
    if (kept === null) {
      const was = await store.read();
      kept = Number.isFinite(was.began) && isObject(was.seen)
        ? { began: was.began, seen: new Map(Object.entries(was.seen).filter(([, at]) => Number.isFinite(at))) }
        : null;
    }
    const first = kept === null;
    if (first) kept = { began: now, seen: new Map() };
    const open = todos.filter(asks);
    const seen = new Map(open.map(t => {
      const made = Date.parse(t.createdAt ?? '');
      return [t.id, kept.seen.get(t.id) ?? (!first ? now : made <= now ? made : 0)];
    }));
    const changed = first || seen.size !== kept.seen.size || [...seen].some(([id, at]) => kept.seen.get(id) !== at);
    kept.seen = seen;
    if (changed) {
      try { await store.write({ began: kept.began, seen: Object.fromEntries(seen) }); failSaid = false; } catch (err) {
        if (!failSaid) log(`asks seen: not saved (${err?.code ?? err?.name ?? 'error'})`);
        failSaid = true;
      }
    }
    return { open, now };
  }
  const pass = () => { const next = queue.then(look); queue = next.catch(() => {}); return next; };

  return {
    pass,
    // The questions first seen after `from` that he hasn't answered or put off, looked at now.
    // `part` when the log is younger than `from`: an older item's question may be missing.
    async since(from) {
      const seen = await pass();
      if (seen === null) return { state: 'unread' };
      const n = seen.open.filter(t => kept.seen.get(t.id) > from && !putOff(t, seen.now)).length;
      const part = kept.began > from;
      return n === 0 && part ? { state: 'unread' } : { state: 'ok', n, part };
    }
  };
}
