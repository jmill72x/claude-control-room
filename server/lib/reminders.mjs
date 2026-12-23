// Remind me (board 54b42be4): a time the owner picks on an open board item. At that time his
// devices get one notification, "A reminder you set", and Needs you shows the item until he taps
// Clear reminder or Remind me in 1 hour. A due date sends him nothing, and Not now brings a card back without a sound.
//
// What holds:
// - One reminder an item, at most MAX_DAYS ahead and MAX_REMINDERS on the board's open items, at the
//   minute he chose, at night too. It is kept as a moment and the time zone of the device it was set on, so
//   a change of the clocks in between leaves the time on the wall he chose.
// - It is sent once. "Tried" is on disk before the push goes and "sent" right after it, so a
//   restart before the time, or while the server was down at it, loses nothing: the next start
//   sends it, with when it was due. The one gap is a stop between the two, in the moment a push
//   is on its way: then it goes again, under the same notification tag, so the second takes the
//   first one's place on the device without a sound. Losing it there would be the other choice.
// - A push that no device took is tried again (AGAIN_MS), a device that missed one that another
//   took is tried alone. After the last try the card says that no device took it.
// - An item that is finished drops its reminder. One that is not on the board (deleted, archived)
//   has none that shows or goes; it is kept a day past its time, so a board written without its
//   items by mistake and put back has not lost them. When there are MAX_STORED with those, one of
//   them makes room, the first set: never one of an item on the board.
// - Nothing here changes the board, answers a question, or tells the lead. The notification
//   never names the item (lib/chat-push.mjs), and no log line has an id or a word of it.
// - The file (server/data/reminders.json, 0600, through lib/sent-store.mjs) holds for each item
//   its id, the time, the zone, the device's name and how the sending went. One that is there and
//   can't be read whole never stops the server: it is set aside beside itself, what can be read
//   is kept, and Needs you says so until he taps it away.
// - The kill file `reminders-off` beside the sockets holds every push while it is there.
import { createHash } from 'node:crypto';
import { lstat, rename } from 'node:fs/promises';
import { OPAQUE_ID } from './opaque-id.mjs';
import { createSentStore } from './sent-store.mjs';

const MIN = 60e3;
const DAY = 24 * 60 * MIN;
export const MAX_DAYS = 30;
// The same time of day MAX_DAYS on, with an hour for a change of the clocks in between.
export const MAX_AHEAD_MS = MAX_DAYS * DAY + 60 * MIN;
export const MAX_REMINDERS = 30;
export const MAX_STORED = 2 * MAX_REMINDERS; // those of missing items too: a start reads no more
export const PASS_MS = 10e3;           // how often what is due is looked for
export const BOARD_EVERY_MS = MIN;     // how often the board is read for finished items with nothing due
export const AGAIN_MS = Object.freeze([1, 5, 15, 60, 60, 60].map(m => m * MIN));
export const TRIES_MAX = AGAIN_MS.length + 1;
export const LATE_MS = 2 * MIN;        // from here on the notification says when it was due
export const GONE_KEEP_MS = DAY;
export const REMINDERS_KILL_FILE = 'reminders-off';
export const REMINDERS_FILE_MAX_BYTES = 64 * 1024;
const VERSION = 1;

// What the notification says, all of it: these words, and for a late one when it was due.
export const REMIND_WORDS = 'A reminder you set';
export const WAS_DUE = /^(?:(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) [1-3]?\d, )?1?\d:[0-5]\d [AP]M$/;
// Its tag, read again in web/public/sw.js; its last part is the address a tap opens (#reminder/…).
export const REMIND_TAG = /^jos-remind-([0-9a-f]{16})$/;
export const refOf = (item, at) => createHash('sha256').update(`remind-1\n${item}\n${at}`).digest('hex').slice(0, 16);

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const ZONE = /^[A-Za-z0-9_+/-]{1,64}$/;
const formats = new Map();
// The zone's own clock, or null for a name this machine doesn't know.
function clockIn(zone) {
  if (typeof zone !== 'string' || !ZONE.test(zone)) return null;
  if (!formats.has(zone)) {
    let f = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { /* no such zone */ }
    if (formats.size >= 50) formats.clear();
    formats.set(zone, f);
  }
  return formats.get(zone);
}
function wall(at, zone) {
  const p = Object.fromEntries(clockIn(zone).formatToParts(at).map(x => [x.type, x.value]));
  const h = Number(p.hour);
  return { day: `${p.weekday}, ${p.month} ${p.day}`, time: `${h % 12 === 0 ? 12 : h % 12}:${p.minute} ${h < 12 ? 'AM' : 'PM'}` };
}
// "Tue, Dec 22, 3:00 PM" on that zone's clock, as the page words it (web/src/lib/orbit/reminders.js).
export const dayTime = (at, zone) => { const w = wall(at, zone); return `${w.day}, ${w.time}`; };
// When a late one was due, without the day when it is still that day there. Null while on time.
export function wasDue(at, zone, now) {
  if (now - at < LATE_MS) return null;
  const w = wall(at, zone);
  return w.day === wall(now, zone).day ? w.time : `${w.day}, ${w.time}`;
}

// ---- the file ----

// lib/sent-store.mjs reads a damaged file as an empty one. Here the two must be told apart.
export function createReminderFile(path, opts = {}) {
  return {
    ...createSentStore(path, { maxBytes: REMINDERS_FILE_MAX_BYTES, ...opts }),
    there: () => lstat(path).then(() => true, err => err?.code !== 'ENOENT'),
    setAside: () => rename(path, `${path}.damaged`)
  };
}

// One entry as it is kept, or null for one that is not whole. `sent` is when a device first took
// it, `tries` how often it was tried before that.
function entryOf(e) {
  if (!isObject(e) || !Number.isSafeInteger(e.at) || e.at <= 0 || clockIn(e.zone) === null) return null;
  if (!Number.isSafeInteger(e.tries) || e.tries < 0 || !(e.sent === null || Number.isFinite(e.sent))) return null;
  return { at: e.at, zone: e.zone, device: typeof e.device === 'string' ? e.device.slice(0, 40) : null, tries: e.tries, sent: e.sent };
}

const errorOf = err => err?.code ?? err?.name ?? 'error';

// `store` is createReminderFile's; `board` reads the board ({ todos }) and throws when it can't;
// `push(body, { only })` is the push service's remind ({ tried, reached, missed }) and `targets()`
// the devices it would go to now ([{ id, name }]); `killed()` the kill file's.
export function createReminders({ store, board, push = async () => ({ tried: 0, reached: 0, missed: [] }), targets = () => [], killed = () => false, now = Date.now, log = console.log }) {
  let kept = new Map();      // item id -> its entry
  let lost = null;           // when the file was found damaged, until he has been told
  let dirty = false;         // the file is behind `kept`
  let failSaid = false;
  let boardSaid = false;
  let boardAt = -Infinity;
  let passing = false;
  const again = new Map();   // item id -> { n, at, only }: the next try, in memory: a restart tries at once
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  const view = (entries, gone) => ({ v: VERSION, ...(gone === null ? {} : { lost: gone }), items: Object.fromEntries(entries) });
  // A change of his own: on disk first, or it is refused.
  async function keep(entries, gone = lost) {
    await store.write(view(entries, gone));
    kept = entries;
    lost = gone;
    dirty = false;
  }
  // What the server itself notes (tried, sent, dropped) counts at once, and a file that can't be
  // written is tried again at each look.
  async function note(entries) {
    kept = entries;
    dirty = true;
    try {
      await store.write(view(kept, lost));
      dirty = false;
      failSaid = false;
    } catch (err) {
      if (!failSaid) log(`reminders: the file could not be written (${errorOf(err)}); a restart now could send one again`);
      failSaid = true;
    }
  }

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await store.read();
    if (raw.v === undefined && !await store.there()) return;
    const whole = raw.v === VERSION && isObject(raw.items);
    const all = whole ? Object.entries(raw.items) : [];
    const good = all.map(([item, e]) => [item, OPAQUE_ID.test(item) ? entryOf(e) : null]).filter(([, e]) => e !== null).slice(0, MAX_STORED);
    kept = new Map(good);
    lost = whole && Number.isFinite(raw.lost) ? raw.lost : null;
    if (whole && good.length === all.length) return;
    lost = now();
    log(`reminders: the file could not be read ${whole ? `whole (${all.length - good.length} of ${all.length} entries)` : 'at all'}; Needs you says so, and the old file is kept as reminders.json.damaged`);
    try { await store.setAside(); } catch (err) { log(`reminders: the damaged file could not be set aside (${errorOf(err)})`); }
    await note(kept);
  });

  // ---- against the board ----

  async function lanes() {
    const { todos } = await board();
    if (!Array.isArray(todos)) throw new Error('the board could not be read');
    boardAt = now();
    return new Map(todos.filter(isObject).map(t => [t.id, t.lane === 'done' ? 'done' : 'open']));
  }
  // Drops the finished ones, and the missing ones a day past their time.
  async function tidy(lane) {
    const at = now();
    const next = new Map([...kept].filter(([item, e]) => lane.get(item) === 'open' || (!lane.has(item) && at < e.at + GONE_KEEP_MS)));
    for (const item of again.keys()) if (!next.has(item)) again.delete(item);
    if (next.size !== kept.size || dirty) await note(next);
  }
  const off = () => { try { return killed() !== false; } catch { return true; } };
  const publicList = lane => {
    const at = now();
    return {
      days: MAX_DAYS, lost, to: off() ? [] : targets().map(t => t.name),
      items: [...kept].filter(([item]) => lane.get(item) === 'open')
        .map(([item, e]) => ({ item, at: e.at, ref: refOf(item, e.at), due: e.at <= at, told: e.sent !== null, trying: e.sent === null && e.tries < TRIES_MAX }))
    };
  };

  // What a paired device's page gets.
  const list = () => serial(async () => {
    const lane = await lanes();
    await tidy(lane);
    return publicList(lane);
  });

  // A tap: { item, at, zone, was } sets or moves one, `at` null takes it away (Remove, and Clear
  // reminder on one that is due). `was` is the time the page showed there, or null for none, so a tap on an
  // old page never undoes another device's. { lost } is his word that he read the damaged file's
  // line. Answers { ok, status, body }, `body.reminders` the list as it is then.
  const set = (body, device = null) => serial(async () => {
    const bad = (status, error, more = {}) => ({ ok: false, status, body: { error, ...more } });
    if (!isObject(body)) return bad(400, 'the body must be an object');
    const keys = Object.keys(body);
    if (keys.length === 1 && keys[0] === 'lost') {
      if (!Number.isFinite(body.lost)) return bad(400, 'lost must be the time the list gave');
      const lane = await lanes();
      if (body.lost === lost) await keep(kept, null);
      return { ok: true, status: 200, did: 'read', body: { ok: true, reminders: publicList(lane) } };
    }
    if (keys.some(k => !['item', 'at', 'zone', 'was'].includes(k))) return bad(400, 'the body must be { item, at, zone, was }');
    const { item, at, zone, was } = body;
    if (typeof item !== 'string' || !OPAQUE_ID.test(item)) return bad(400, 'item must be a board item id');
    if (at !== null && !(Number.isSafeInteger(at) && at % MIN === 0)) return bad(400, 'at must be a whole minute as milliseconds, or null to take the reminder away');
    if (at !== null && clockIn(zone) === null) return bad(400, 'zone must be a time zone');
    if (was !== null && !Number.isSafeInteger(was)) return bad(400, 'was must be the time the page showed, or null');
    const lane = await lanes();
    await tidy(lane);
    const now_ = now();
    const reply = () => ({ reminders: publicList(lane) });
    const had = kept.get(item) ?? null;
    const done = did => ({ ok: true, status: 200, did, body: { ok: true, ...reply() } });
    if (at === null ? had === null : had?.at === at && had.at > now_) return done('same');
    if ((had?.at ?? null) !== was) return bad(409, 'This reminder was changed on another device. Look again.', reply());
    const next = new Map(kept);
    if (at === null) next.delete(item);
    else {
      if (lane.get(item) !== 'open') return bad(409, 'This item is done or no longer on the board, so nothing was set.', reply());
      if (at <= now_) return bad(409, 'That time has passed. Pick a later one.', reply());
      if (at - now_ > MAX_AHEAD_MS) return bad(409, `A reminder can be ${MAX_DAYS} days ahead at most.`, reply());
      if (had === null && [...kept.keys()].filter(id => lane.get(id) === 'open').length >= MAX_REMINDERS) return bad(409, `You have ${MAX_REMINDERS} reminders, and that is the most there can be. Take one away first.`, reply());
      if (had === null) for (const id of kept.keys()) if (next.size >= MAX_STORED && !lane.has(id)) next.delete(id);
      next.set(item, { at, zone, device: typeof device === 'string' ? device.slice(0, 40) : null, tries: 0, sent: null });
    }
    await keep(next);
    again.delete(item);
    return done(at === null ? 'gone' : `set for ${dayTime(at, zone)}`);
  });

  // ---- sending ----

  // Whether this one is to be tried now: again once its wait is over; for the first time, or the
  // first in this process, as soon as it is due.
  function wants(item, at) {
    const e = kept.get(item);
    if (!e || at < e.at) return false;
    const more = again.get(item);
    return more ? at >= more.at : e.sent === null && e.tries < TRIES_MAX;
  }

  async function send(item) {
    const job = await serial(async () => {
      const at = now();
      if (!wants(item, at)) return null;
      const e = { ...kept.get(item) };
      e.tries += 1;
      await note(new Map([...kept, [item, e]]));
      const more = again.get(item) ?? { n: 0, only: null };
      again.delete(item);
      return { e, n: more.n, only: more.only, body: { tag: `jos-remind-${refOf(item, e.at)}`, was: wasDue(e.at, e.zone, at) } };
    });
    if (job === null) return;
    let r;
    try { r = await push(job.body, { only: job.only }); } catch { r = null; }
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    const missed = Array.isArray(r?.missed) ? r.missed : [];
    await serial(async () => {
      // Taken away or moved while it was on its way: that stands.
      if (kept.get(item) !== job.e) return;
      const at = now();
      const told = job.e.sent !== null || reached > 0;
      if (told && job.e.sent === null) await note(new Map([...kept, [item, { ...job.e, sent: at }]]));
      if (told && missed.length === 0) return;
      const wait = AGAIN_MS[job.n];
      if (wait === undefined || (!told && job.e.tries >= TRIES_MAX)) {
        log(`reminders: ${told ? `${missed.length} device${missed.length === 1 ? '' : 's'} did not take one` : 'no device took one'} in ${job.n + 1} tries; it stays in Needs you`);
        return;
      }
      again.set(item, { n: job.n + 1, at: at + wait, only: told ? missed : null });
    });
  }

  // One look, every PASS_MS and once at the start. The board is read when something is due, and
  // once a minute while there are any, so a finished item drops its reminder also if it is opened
  // again later. A board that can't be read holds what is due until it can.
  async function pass() {
    if (passing || kept.size === 0) return;
    passing = true;
    try {
      const at = now();
      const isDue = [...kept.keys()].some(item => wants(item, at));
      if (!isDue && Math.abs(at - boardAt) < BOARD_EVERY_MS) return;
      let lane;
      try { lane = await lanes(); boardSaid = false; } catch (err) {
        if (!boardSaid) log(`reminders: the board could not be read (${errorOf(err)}); what is due waits for it`);
        boardSaid = true;
        return;
      }
      await serial(() => tidy(lane));
      if (off()) return;
      // One after another: the push queue would drop part of a pile.
      for (const [item] of [...kept].sort((a, b) => a[1].at - b[1].at)) if (lane.get(item) === 'open' && wants(item, now())) await send(item);
    } finally { passing = false; }
  }

  return { load, list, set, pass };
}
