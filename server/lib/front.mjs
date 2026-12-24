// "Tell the device in my hand first" (NEXT §193): an approval card's push goes at once to the
// device the owner is using, and to his others only if the card is still open a minute later.
// Off unless its row in Switches is on (lib/switches.mjs, `front`, asked at each use).
//
// Three parts, all pure of the push itself (lib/chat-push.mjs sends):
// - createFront: which devices are in use. A page that is on screen and was touched in the last
//   TOUCH_MS says so at most every MARK_EVERY_MS (lib/front-routes.mjs). Only the newest mark of
//   each device is kept, in memory: no list, no file, no log line.
// - createCardHold: the wait itself, for one card at a time.
// - createOwedFile: which devices still wait, on disk while any does, so that a restart in that
//   minute sends their push instead of losing it. Device ids and one time, nothing of a card.
//
// What holds, since a held push is a card he might miss:
// - A device is in use only while all of it is true: a paired approver device, its mark under
//   FRESH_MS old, its last touch under TOUCH_MS, and a way for the card to be seen there: it
//   takes pushes, or its Chat is open now. A page left open and untouched sends no mark.
// - Ages are measured on this process's own running clock, so a wall clock that jumps can't keep
//   a device in use. A mark says when it was sent, and one that took FRESH_MS to arrive, or comes
//   from a clock that is off by more than that, counts for nothing.
// - A push waits HOLD_MS at most, once a card, and only by day (`quiet`: at night every device at
//   once). It goes sooner the moment no device that was told first is in use any more, the push
//   to it failed, or the switch went off: the page says when it is put away, and the hold looks
//   every LOOK_MS besides.
// - Whatever can't be asked, read or saved means no hold: every device at once, as with it off.
// - Only what is asked of it waits: an approval card's push and its reminder. Nothing here is
//   asked for an alert, a limit, a failure, a chat message or a re-send.
//
// Who else asks whether a card's push landed (NEXT §193 has the reading):
// - lib/repush.mjs counts from pushes that reached a device. A waiting one is not told to it as
//   missed; an entry already there moves as the push itself would have moved it (`onHeld`).
// - The alert "N sessions are waiting on you" is left off the devices when each was told of the
//   card (approvalReached). A device whose push waits here is one that is about to be: `owes`.
// - `pushed` in data/approval-waits.json, which holds back the owner's backup ping, is true only
//   once a counted device really took it. Its reader first looks when the card is three minutes
//   old, long after any wait here is over.
import { openSync, fstatSync, readSync, closeSync, writeFileSync, renameSync, unlinkSync, constants } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const MARK_EVERY_MS = 20e3;
export const FRESH_MS = 45e3;
export const TOUCH_MS = 120e3;
export const HOLD_MS = 60e3;
export const LOOK_MS = 5e3;
// How far a device's clock may be ahead of this one before its marks count for nothing.
export const SKEW_MS = 5e3;
// A push still being sent (or tried again) this long after its hold ended is let go.
export const GIVE_UP_MS = 3 * HOLD_MS;
// The cards that had their one hold, remembered; far more than can be open at once.
export const USED_MAX = 500;
// Owed since longer than this at a start: the card is over whatever became of it.
export const OWED_KEEP_MS = 24 * 3600e3;
export const OWED_MAX_BYTES = 4096;
export const OWED_FILE = 'owed-pushes.json';
const DEVICE_ID = /^[0-9a-f]{16}$/;
const NONE = Object.freeze(new Set());
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const monotonic = () => performance.now();

// ---- which devices are in use ----

// `devices` is the chat's device store, `lastStream(id)` the chat routes' ('open' while that
// device's Chat is in view), `enabled()` the switch (anything but true, or a throw, is off).
// `quiet(now)` is only for what a page is told of itself (`said`): the wait asks its own.
export function createFront({ devices, lastStream = () => null, enabled = () => false, quiet = () => false, now = () => Date.now(), mono = monotonic } = {}) {
  const marks = new Map(); // device id -> { at, touched }, on the running clock
  const away = new Map();  // device id -> when it said it was put away, by its own clock
  const watchers = new Set();
  const on = () => { try { if (enabled() === true) return true; } catch { /* off */ } marks.clear(); away.clear(); return false; };
  const tell = () => { for (const fn of watchers) { try { fn(); } catch { /* the watcher's own trouble */ } } };

  // A mark: `sent` is the device's clock as it went, `ago` how long before that the touch was.
  // Answers whether it counts.
  function note(id, { sent, ago } = {}) {
    if (!on() || !Number.isFinite(sent) || !Number.isFinite(ago) || ago < 0) return false;
    const lag = now() - sent;
    if (lag < -SKEW_MS || lag >= FRESH_MS || sent <= (away.get(id) ?? -Infinity)) return false;
    const at = mono() - Math.max(0, lag);
    // An older one that overtook nothing: the newer stays.
    if ((marks.get(id)?.at ?? -Infinity) > at) return false;
    marks.set(id, { at, touched: at - ago });
    tell();
    return true;
  }
  // The device was put away (its page is hidden or closed). A mark it sent before that and that
  // arrives after it counts for nothing.
  function down(id, { sent } = {}) {
    if (!on()) return;
    if (Number.isFinite(sent) && Math.abs(now() - sent) < FRESH_MS) away.set(id, sent);
    if (marks.delete(id)) tell();
  }

  const fresh = id => {
    const m = marks.get(id), t = mono();
    return m !== undefined && t - m.at < FRESH_MS && t - m.touched < TOUCH_MS;
  };
  // The devices in use now, `[{ id, name, push }]`; none when anything can't be asked.
  function inUse() {
    if (!on() || marks.size === 0) return [];
    try {
      return devices.list()
        .filter(d => !d.revokedAt && d.approver === true && fresh(d.id) && (d.push === true || lastStream(d.id) === 'open'))
        .map(d => ({ id: d.id, name: d.name, push: d.push === true }));
    } catch { return []; }
  }
  const night = () => { try { return quiet(now()) !== false; } catch { return true; } };
  // What a page that sent a mark may say of itself: whether it is in use, and the names of the
  // devices that would wait for a card now (none at night, which it is told: `night`).
  function said(id) {
    const using = inUse();
    if (!using.some(d => d.id === id)) return { first: false, waits: [] };
    if (night()) return { first: true, waits: [], night: true };
    return { first: true, waits: devices.pushTargets().filter(t => !using.some(d => d.id === t.id)).map(t => t.name) };
  }

  return { on, note, down, inUse, said, watch: fn => { watchers.add(fn); return () => watchers.delete(fn); } };
}

// ---- which devices are owed a push, over a restart ----

// Written at once and whole (a temp file, then a rename), before the wait begins: a hold that
// can't be saved is no hold. Read like any file here: never through a link, only a small regular
// one. Nothing in it is of a card or of where he was.
export function createOwedFile(path, { now = () => Date.now() } = {}) {
  return {
    write(ids) {
      if (ids.length === 0) {
        try { unlinkSync(path); } catch (err) { if (err?.code !== 'ENOENT') throw err; }
        return;
      }
      const tmp = `${path}.tmp-${process.pid}-${randomBytes(4).toString('hex')}`;
      try {
        writeFileSync(tmp, JSON.stringify({ v: 1, at: now(), owed: ids }), { mode: 0o600, flag: 'wx' });
        renameSync(tmp, path);
      } catch (err) {
        try { unlinkSync(tmp); } catch { /* never made */ }
        throw err;
      }
    },
    // The ids that were owed when the last process stopped.
    read() {
      let fd = null;
      try {
        fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        const st = fstatSync(fd);
        if (!st.isFile() || st.size > OWED_MAX_BYTES) return [];
        const buf = Buffer.alloc(st.size);
        const raw = JSON.parse(buf.toString('utf8', 0, readSync(fd, buf, 0, st.size, 0)));
        // One dated ahead of the clock is taken: the clock was set back, and the push is owed.
        if (!isObject(raw) || raw.v !== 1 || !Array.isArray(raw.owed) || !Number.isFinite(raw.at) || now() - raw.at >= OWED_KEEP_MS) return [];
        return [...new Set(raw.owed.filter(id => typeof id === 'string' && DEVICE_ID.test(id)))];
      } catch { return []; } finally { if (fd !== null) try { closeSync(fd); } catch { /* nothing to do */ } }
    }
  };
}

// ---- the wait ----

const and = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const plural = (names, one, many) => (names.length === 1 ? one : many);

// `openIds()` are the open cards' ids (lib/approval-wait.mjs, cardId); one that throws reads as
// "still open". `onHeld()` hears of each hold as it begins.
export function createCardHold({ front, openIds, file, quiet = () => false, onHeld = () => {}, now = () => Date.now(), mono = monotonic, setTimer = setTimeout, clearTimer = clearTimeout, log = console.log }) {
  // Each: { kind: 'card' | 'reminder', cards: [id], since, at, first: Map id -> name (told at
  // once), names: the same names, owed: Map id -> { name, flying, wait }, send(id), released }.
  let holds = [];
  const used = new Set();
  const resumed = new Set(); // device ids of the last process, until their push is through
  let timer = null;
  let saveSaid = false;

  function save() {
    try {
      file.write([...new Set([...resumed, ...holds.flatMap(h => [...h.owed.keys()])])]);
      saveSaid = false;
      return true;
    } catch (err) {
      if (!saveSaid) log(`push: which devices wait for a card could not be saved (${err?.code ?? err?.name ?? 'error'}); no push is held until it can`);
      saveSaid = true;
      return false;
    }
  }
  const isOpen = h => { try { const open = openIds(); return h.cards.some(c => open.includes(c)); } catch { return true; } };
  const night = () => { try { return quiet(now()) !== false; } catch { return true; } };
  const finish = h => { holds = holds.filter(x => x !== h); save(); plan(); };
  function plan() {
    if (holds.length === 0) { if (timer !== null) clearTimer(timer); timer = null; return; }
    if (timer !== null) return;
    // To the moment the next wait is up, or LOOK_MS.
    const left = Math.min(...holds.filter(h => !h.released).map(h => Math.ceil(HOLD_MS - (mono() - h.at))), LOOK_MS);
    timer = setTimer(() => { timer = null; look(); }, Math.max(1, left));
    timer?.unref?.();
  }

  // The one line a card's hold writes.
  function say(h, how) {
    const what = h.kind === 'reminder' ? 'an approval reminder' : 'a card';
    const others = [...h.owed.values()].map(o => o.name);
    const seen = `${Math.round((mono() - h.at) / 1000)} s`;
    const [they, were] = [and(others), plural(others, 'was', 'were')];
    log(`push: ${what} went to ${and(h.names)} first; ${{
      closed: `${they} ${were} not needed (it was over within ${seen})`,
      told: `the others were told with a later card`,
      open: `it was still open ${seen} later, so ${they} ${were} told too`,
      away: `no longer in use after ${seen}, so ${they} ${were} told then`,
      failed: `the push there failed, so ${they} ${were} told at once`,
      off: `the switch went off, so ${they} ${were} told at once`
    }[how]}`);
  }

  // The wait is over: each device still owed gets its push, unless one that tells of this card
  // is on its way to it.
  function release(h, how) {
    if (h.released) return;
    h.released = true;
    say(h, how);
    for (const [id, o] of [...h.owed]) {
      if (o.flying > 0) { o.wait = true; continue; }
      if (h.send(id) === false) h.owed.delete(id); // it takes no push any more
    }
    if (h.owed.size === 0) finish(h);
  }

  function look() {
    for (const h of [...holds]) {
      const age = mono() - h.at;
      if (!isOpen(h)) {
        if (!h.released) say(h, 'closed');
        if (!h.released || ![...h.owed.values()].some(o => o.flying > 0)) { finish(h); continue; }
      }
      if (h.released) { if (age >= GIVE_UP_MS) finish(h); continue; }
      if (!front.on()) { release(h, 'off'); continue; }
      if (age >= HOLD_MS) { release(h, 'open'); continue; }
      const using = front.inUse().map(d => d.id);
      if (![...h.first.keys()].some(id => using.includes(id))) { release(h, 'away'); continue; }
      // A device that waits was picked up: it is one in use now, so it is told now.
      for (const [id, o] of [...h.owed]) if (using.includes(id) && !h.first.has(id) && o.flying === 0) { h.first.set(id, o.name); h.send(id); }
    }
    plan();
  }
  const unwatch = front.watch(() => look());

  // Which of `targets` ([{ id, name }]) wait for this push: a Set of ids, empty for "send to all
  // now". `cards` are the ids it tells of, `send(id)` its push to one device (false when that
  // device takes none any more). A reminder is held only beside a device that takes pushes.
  function start({ kind = 'card', cards, since = null, targets, send }) {
    const going = holds.find(h => kind === 'card' && h.kind === 'card' && !h.released && h.cards[0] === cards[0]);
    if (going) return new Set(going.owed.keys());
    if (!front.on() || cards.length === 0 || cards.some(c => used.has(c)) || night()) return NONE;
    try { const open = openIds(); if (!cards.every(c => open.includes(c))) return NONE; } catch { return NONE; }
    const using = front.inUse().filter(d => kind === 'card' || d.push);
    const later = targets.filter(t => !using.some(d => d.id === t.id));
    if (using.length === 0 || later.length === 0) return NONE;
    const h = { kind, cards: [...cards], since, at: mono(), first: new Map(using.map(d => [d.id, d.name])), names: using.map(d => d.name), owed: new Map(later.map(t => [t.id, { name: t.name, flying: 0, wait: false }])), send, released: false };
    holds.push(h);
    if (!save()) { holds.pop(); return NONE; }
    for (const c of cards) { used.add(c); if (used.size > USED_MAX) used.delete(used.values().next().value); }
    try { onHeld(); } catch { /* the hook's own trouble */ }
    plan();
    return new Set(h.owed.keys());
  }

  // Whether a push that tells of `cards` tells of this hold's too.
  const covers = (h, cards) => h.cards.some(c => cards.includes(c));
  // A push that tells of `cards` is on its way to a device...
  function queued(id, cards) {
    for (const h of holds) if (covers(h, cards) && h.owed.has(id)) h.owed.get(id).flying++;
  }
  // ...and what came of it. One that failed was the first device's: the others are told now. One
  // that failed for a device whose wait ended meanwhile gets the push it was spared.
  function settled(id, cards, ok) {
    if (resumed.delete(id)) save();
    for (const h of [...holds]) {
      if (!covers(h, cards)) continue;
      const o = h.owed.get(id);
      if (o) {
        o.flying = Math.max(0, o.flying - 1);
        if (ok) h.owed.delete(id);
        else if (h.released && o.wait) { o.wait = false; if (h.send(id) === false) h.owed.delete(id); } else if (h.released) h.owed.delete(id);
        if (h.owed.size === 0) { if (!h.released) say(h, 'told'); finish(h); continue; }
      }
      if (!ok) firstFailed(h, id);
    }
  }
  function firstFailed(h, id) {
    if (h.first.delete(id) && !h.released && h.first.size === 0) release(h, 'failed');
  }

  return {
    start, queued, settled,
    // The queue had no room for a push to this device.
    dropped: (id, cards) => { for (const h of [...holds]) if (covers(h, cards)) firstFailed(h, id); },
    // A reminder none of whose first devices took it: the ids that waited, for the caller to send
    // to now, and the hold is over. None when it ended by itself meanwhile.
    cancel(cards) {
      const h = holds.find(x => x.kind === 'reminder' && !x.released && x.cards.length === cards.length && covers(x, cards));
      if (!h) return NONE;
      say(h, 'failed');
      const ids = new Set(h.owed.keys());
      finish(h);
      return ids;
    },
    // Whether a card's push to this device waits here now. One picked up meanwhile waits no more.
    waits: (card, id) => holds.some(h => h.kind === 'card' && !h.released && h.cards.includes(card) && h.owed.has(id) && !h.first.has(id)),
    // Whether a push for a card relayed at `since` or later is still to come for this device.
    owes: (id, since) => holds.some(h => h.kind === 'card' && h.owed.has(id) && Number.isFinite(h.since) && h.since >= since),
    // At a start: the devices the last process still owed. Each is sent to by the caller, and
    // stays on file until that push is through.
    resume() {
      const ids = file.read();
      for (const id of ids) resumed.add(id);
      return ids;
    },
    forget: id => { if (resumed.delete(id)) save(); },
    size: () => holds.length,
    stop: () => { unwatch(); if (timer !== null) clearTimer(timer); timer = null; holds = []; }
  };
}
