// Used on this device (2026-12-25; docs/readme/used-on-this-device.md): which of the page's things
// the owner has used to their end, on which kind of device. Try it once says it on a row ("Used on the
// iPhone today."), and the line about a new thing in Chat passes over what he uses already.
//
// What is kept, and nothing else: a name from the table below, a kind of device (iPhone, iPad,
// Mac), and the first and the last day. No time of day, no count, no title, no text, no device's
// id or name. lib/used.mjs counts what is opened and keeps no device; this is another file.
//
// What holds:
// - One place sees an answer go out: `watch`, called in server.mjs before any route. For a request that
//   ends nothing in the table it looks one word up and is done. For the others it waits until the
//   answer is out, and only then notes it, so it can neither delay nor change nor fail one.
// - Only an answer that says yes (2xx) counts, to a paired device of the owner's.
// - An approval card's Allow or Deny is not in the table, and neither is anything with Face ID.
// - The kind of device is the page's own word, in a cookie beside the pairing's (`jos-on`,
//   web/src/orbit/proven.js): an iPad's browser calls itself a Mac, so no header tells them apart.
// - What only the page can see (a result opened, a voice that read to its end) the page says itself
//   (lib/proven-routes.mjs), by a name that is in the table for that.
// - It says "used", never "worked": Worked and Something's off stay his own taps, and nothing here
//   answers a row, closes an item or tells the lead. Something that should act on it (a row used on
//   every device it lists, some days ago, with nothing reported) would read `view()` in
//   lib/tried.mjs's `pass`, which makes the event for Worked. Not built: it is his to decide.
// - The file is data/proven.json. One that can't be read is kept beside it and it starts again.
import { readCookie } from './chat-devices.mjs';
import { deviceReadGuard } from './feed-routes.mjs';
import { BODY_READ } from '../routes.mjs';
import { localDay } from './put-off.mjs';
import { isDevice } from './tried-text.mjs';

// THE ONE SWITCH: false and a restart, and nothing is noted or said anywhere.
export const PROVEN_ON = true;

export const PROVEN_FILE_MAX_BYTES = 64 * 1024;
export const KIND_COOKIE = 'jos-on';
const VERSION = 1;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- the table ----

// The things whose end is a request: the name, or a function that finds it in the body's shape. It
// looks at which fields are there and at fixed words, never at what he wrote.
const PAPER = 'GET /api/papers/';
const ENDS = new Map(Object.entries({
  'POST /api/device-check/report': () => 'check',
  'POST /api/reminders': b => (Number.isFinite(b.at) ? 'remind' : null),
  'POST /api/tell-when': b => (b.on === true ? 'bell' : null),
  'POST /api/ready': b => (['yes', 'no', 'plan'].includes(b.do) ? 'ready' : null),
  'POST /api/chat/choice': b => (b.do === 'tap' ? 'choice' : null),
  'POST /api/chat/messages': b => {
    if (isObject(b.about)) return ['steps', 'drop'].includes(b.about.choice) ? null : 'answer';
    if (!isObject(b.ref)) return null;
    if (b.ref.type === 'story') return b.ref.swap === true ? null : 'story';
    if ((b.plain ?? null) !== null) return 'plain';
    return ['item', 'post', 'file'].includes(b.ref.type) ? 'ask' : null;
  },
  [PAPER]: () => 'paper'
}));
export const SERVER_THINGS = Object.freeze(['check', 'remind', 'bell', 'ready', 'choice', 'answer', 'story', 'plain', 'ask', 'paper']);
// The things whose end only the page sees. Its own list (web/src/lib/orbit/proven.js) is this one: a test.
export const PAGE_THINGS = Object.freeze(['find', 'listen', 'out', 'stand', 'desks', 'names', 'there', 'outside', 'moved', 'newhere']);
const THINGS = new Set([...SERVER_THINGS, ...PAGE_THINGS]);
// Rows of Try it once whose end nothing here can see, so they never say "Used": the keyboard's own
// microphone, a page that could not be reached, a Shortcut (its key names no kind of device), and a
// ring that is only looked at. A new row is in the table or here: a test.
export const NO_END = Object.freeze(['speak', 'away', 'share', 'ring']);

// What a request would prove, or null. Its address is compared, never logged.
function endOf(req) {
  const path = req.url.split('?', 1)[0];
  return ENDS.get(`${req.method} ${path}`) ?? (req.method === 'GET' && path.startsWith('/api/papers/') ? ENDS.get(PAPER) : null);
}

// The kind of device a request says it is from, or null.
export function kindOf(req) {
  const kind = readCookie(req.headers?.cookie, KIND_COOKIE);
  return isDevice(kind) ? kind : null;
}

// ---- what is kept ----

const isDays = d => isObject(d) && DAY.test(d.first) && DAY.test(d.last) && d.first <= d.last;

// `store` is lib/reminders.mjs's createReminderFile over data/proven.json; `devices` and `login` as
// the Feed's routes have them.
export function createProven({ store, devices = null, login = null, now = Date.now, log = line => console.log(line), enabled = PROVEN_ON }) {
  const requireOwner = deviceReadGuard({ devices, login });
  let kept = {};            // name -> { iphone?, ipad?, mac? }, each { first, last }
  let dirty = false, waiting = false, failSaid = false;
  let queue = Promise.resolve();

  // The file is behind what is known: written soon, once for all that came meanwhile. One that
  // can't be written is said once, and tried again with the next thing used.
  function save() {
    if (waiting) return;
    waiting = true;
    queue = queue.then(async () => {
      waiting = false;
      dirty = false;
      try {
        await store.write({ v: VERSION, things: kept });
        failSaid = false;
      } catch (err) {
        dirty = true;
        if (!failSaid) log(`used on this device: the file could not be written (${err?.code ?? err?.name ?? 'error'}); it is kept in memory until it can be`);
        failSaid = true;
      }
    });
  }

  // Once, before the server listens. A name this server does not know, from a newer one, is left out.
  async function load() {
    if (!enabled) return;
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    if (raw.v !== VERSION || !isObject(raw.things) || !Object.values(raw.things).every(on => isObject(on) && Object.entries(on).every(([kind, d]) => isDevice(kind) && isDays(d)))) {
      log('used on this device: the file could not be read as written; it is set aside as proven.json.damaged and starts again');
      try { await store.setAside(); } catch { /* the next write replaces it */ }
      return;
    }
    kept = Object.fromEntries(Object.entries(raw.things).filter(([name]) => THINGS.has(name))
      .map(([name, on]) => [name, Object.fromEntries(Object.entries(on).map(([kind, { first, last }]) => [kind, { first, last }]))]));
  }

  // Counts at once; the file follows. The same day again changes nothing.
  function note(names, on) {
    if (!enabled || !isDevice(on)) return;
    const day = localDay(now());
    for (const name of names) {
      const was = kept[name]?.[on];
      if (!THINGS.has(name) || was?.last === day) continue;
      // A clock that went back never leaves a last day that is still to come.
      kept = { ...kept, [name]: { ...kept[name], [on]: { first: was && was.first < day ? was.first : day, last: day } } };
      dirty = true;
    }
    if (dirty) save();
  }

  // ---- the one place that sees an answer go out ----

  function watch(req, res) {
    if (!enabled) return;
    try {
      const end = endOf(req);
      if (end === null) return;
      let name = null;
      if (req.method === 'GET') name = end();
      else req[BODY_READ] = body => { if (isObject(body)) name = end(body); };
      res.once('finish', () => {
        try {
          if (name === null || res.statusCode < 200 || res.statusCode > 299 || req.headers.authorization !== undefined) return;
          const on = kindOf(req);
          if (on === null) return;
          requireOwner(req);
          note([name], on);
        } catch { /* not a paired device of his, or nothing to note: the answer is out already */ }
      });
    } catch { /* the request goes on as if this were not here */ }
  }

  // For the page: { today, things: { <name>: { iphone: { first, last }, … } } }, or null when off.
  // `today` is this server's, since the days are.
  const view = () => (enabled ? { today: localDay(now()), things: kept } : null);

  return { on: enabled, load, watch, note, view, idle: () => queue };
}
