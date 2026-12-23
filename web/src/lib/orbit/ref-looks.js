// What the server says of the things chat messages were about (GET /api/refs/<type>/<id>), kept
// in the page's memory for a minute, so ten bubbles about one item ask once. One question at a
// time: a thread can hold many, and the chat's own requests go first. An answer that failed is
// not kept: the bubble says the type meanwhile, and the next look asks again. Plain, no DOM;
// checked by web/test/orbit-ask-about.test.js.
export const LOOK_KEPT_MS = 60_000;

export function createLooks(fetchOne, now = Date.now) {
  let known = new Map(); // key -> { at, body }
  let round = 0;         // a clear makes an answer on its way too old
  const waiting = new Set();
  const listeners = new Set();
  let busy = false;
  let flying = null; // the key being asked
  const tell = () => { for (const fn of [...listeners]) fn(); };

  async function run() {
    if (busy) return;
    busy = true;
    while (waiting.size > 0) {
      const [key] = waiting;
      waiting.delete(key);
      flying = key;
      const mine = round;
      const body = await Promise.resolve().then(() => fetchOne(key)).catch(() => null);
      if (body !== null && mine === round) { known = new Map(known).set(key, { at: now(), body }); tell(); }
    }
    flying = null;
    busy = false;
  }
  return {
    get: key => known.get(key)?.body ?? null,
    ask(key) {
      const was = known.get(key);
      if (flying === key || (was && now() - was.at < LOOK_KEPT_MS)) return;
      waiting.add(key);
      run();
    },
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    clear() { round += 1; known = new Map(); waiting.clear(); flying = null; tell(); }
  };
}
