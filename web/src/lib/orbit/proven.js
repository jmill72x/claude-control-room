// Used on this device (docs/readme/used-on-this-device.md; server/lib/proven.mjs has the rules), the
// page's half: what the server says he has used, and the things whose end only the page can see. Plain
// functions, no React and no DOM; checked by web/test/orbit-proven.test.js, tied to the page by
// orbit/proven.js.
//
// What holds:
// - The page says a name from PAGE_THINGS and nothing else: not what was tapped or opened, nor when.
// - A name goes once a day from one page. One that could not be sent waits in this page's memory and goes
//   with the next, or when he comes back to the page; it is lost with the page, and nobody is told.
// - A server that does not take it (not paired, switched off, from before this) ends it for this page.
// - While "Check this iPhone" runs nothing is said: the check walks the screens itself.

// The names the server takes from a page (PAGE_THINGS there): a test holds the two together.
//   find      a result opened            names    a name tapped, and its sheet came up
//   listen    This morning, heard to its end, or stopped by him while it read
//   out       the message that says he is out, sent
//   stand     On the desk, closed by his tap     desks   a chip tapped
//   there     a question answered on the Board's card or in a name's sheet
//   outside   a button under a project's own words
//   moved     Show them, on what moved on the Board     newhere   Show me, on the new thing in Chat
export const PAGE_THINGS = Object.freeze(['find', 'listen', 'out', 'stand', 'desks', 'names', 'there', 'outside', 'moved', 'newhere']);
export const KIND_COOKIE = 'jos-on';
// It ends with the browser's session, and goes with every request to this host name.
export const kindCookie = on => `${KIND_COOKIE}=${on}; Path=/; Secure; SameSite=Strict`;

const ENDS = [401, 403, 404];

// `send(names)` posts them, and throws with `status` on a refusal. `on` is tryDevice's kind of this
// device; on another one there is nothing to say. `quiet()`: nothing counts now. `day()`: today, here.
export function createTeller({ send, on, day, quiet = () => false }) {
  const said = new Map();     // name -> the day it was last said here
  let waiting = new Set();
  let busy = false, over = on === null;

  async function flush() {
    if (busy || over || waiting.size === 0) return;
    const names = [...waiting];
    waiting = new Set();
    busy = true;
    let went = false;
    try {
      await send(names);
      went = true;
    } catch (err) {
      if (ENDS.includes(err?.status)) over = true;
      else if (err?.status !== 400) for (const n of names) waiting.add(n);
    }
    busy = false;
    // What came meanwhile. After a failure the next word, or his coming back, tries again.
    if (went) await flush();
  }

  // He used it to its end. Never throws, and nothing waits for it.
  function say(name) {
    if (over || quiet() || !PAGE_THINGS.includes(name) || said.get(name) === day()) return;
    said.set(name, day());
    waiting.add(name);
    flush();
  }

  // What this page said today: a read of the server may be a moment older.
  const today = () => (over ? [] : [...said].filter(([, d]) => d === day()).map(([name]) => name));
  return { say, flush, today };
}

// ---- what the server says ----

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['iphone', 'ipad', 'mac'];
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// GET /api/tried's `used`, checked: { today, things: { <name>: { iphone: <last day>, … } } }, or null
// from a server without it.
export function cleanUsed(body) {
  const used = body?.used;
  if (!isObject(used) || !isObject(used.things) || !DAY.test(used.today)) return null;
  const things = {};
  for (const [name, on] of Object.entries(used.things)) {
    const days = KINDS.filter(k => isObject(on) && DAY.test(on[k]?.last)).map(k => [k, on[k].last]);
    if (days.length > 0) things[name] = Object.fromEntries(days);
  }
  return { today: used.today, things };
}

// With what this page said since, on this device.
export function withSaid(used, on, names) {
  if (used === null || on === null) return used;
  return { ...used, things: names.reduce((all, name) => ({ ...all, [name]: { ...all[name], [on]: used.today } }), used.things) };
}

export const lastOn = (used, name, on) => (used !== null && Object.hasOwn(used.things, name) ? used.things[name][on] ?? null : null);

// "today", "yesterday", else "Dec 23"; a day still to come (a clock was put right) is today.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayWord(day, today) {
  if (day >= today) return 'today';
  const [y, m, d] = day.split('-').map(Number), [ty, tm, td] = today.split('-').map(Number);
  return Date.UTC(ty, tm - 1, td) - Date.UTC(y, m - 1, d) === 24 * 3600e3 ? 'yesterday' : `${MONTHS[m - 1]} ${d}`;
}
