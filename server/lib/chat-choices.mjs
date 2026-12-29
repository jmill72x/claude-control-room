// "Answer here" (single-pane build 52): a tap on a choice under the lead's newest Chat message.
// Which choices a message has is choice-rule.mjs's; the message a tap sends, and the line the lead
// reads for it, choice-note.mjs's.
//
// What holds:
// - A tap says which message, which letter, and the hash of the message's text as the page drew it.
//   It never carries the choice's words. This server looks at its own copy of the thread, and takes
//   the tap only while that message is the lead's newest, reads the same, is under twelve hours old,
//   has that choice (choicesOf), nobody has written since, no approval card is open, and the row in
//   Switches is on. Anything else is refused in fixed words, and nothing is sent.
// - It waits UNDO_MS here, so it does not matter whether the page stays open. Undo drops it. All of
//   it is looked at again as anything comes into the thread, and once more in the store's own queue
//   as the message is written, where nothing can come in between. An approval card that opens
//   meanwhile stops nothing: the tap was made before it, and answers no card.
// - One tap waits at a time, on every device: each open page is told at once (`subscribe`, the
//   chat's status), and the first answer is the only one.
// - Nothing of it is on disk while it waits. A stop of this server drops it, and nothing is sent; a
//   page that saw it wait says so.
// - What was dropped is said to the page (`lost`) until he writes, taps again, or twelve hours went by.
// - Only a paired device of the owner's taps, never a Shortcut key, and the log has no words of the
//   message or of its choices.
import { createHash, randomBytes } from 'node:crypto';
import { json, readBody, guardWrite, HttpError } from '../routes.mjs';
import { badTime, composedAtOf, sendMeta, staleSend } from './chat-late.mjs';
import { CHOICE_ID_PREFIX } from './chat-store.mjs';
import { choiceOf, choiceRef, choiceSay, isLetter, isPrint } from './choice-note.mjs';
import { choicesOf } from './choice-rule.mjs';
import { isMessageId } from './finding-note.mjs';
import { isRoutineMessage } from './routine-chat.mjs';

export const CHOICE_PATH = '/api/chat/choice';
export const UNDO_MS = 10e3;
export const CHOICE_AGE_MS = 12 * 3600e3;
// How far back the lead's newest message is looked for: events and notices may stand after it.
const SCAN = 500;
const BODY_MAX = 512;
export const TAPS_PER_MINUTE = 20;
// The taps that are over, remembered so that a second copy of one starts nothing.
const OVER_MAX = 200;
const NO_STORE = { 'Cache-Control': 'no-store' };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// Why a tap is not taken, or did not go. The page puts "Your (b) was not sent." in front.
export const WHY = Object.freeze({
  moved: 'Jarvis has written since. Read it again.',
  changed: 'Jarvis changed that message. Read it again.',
  answered: 'You have written to Jarvis since.',
  already: 'You answered that already.',
  busy: 'Another answer is on its way. Tap Undo there first.',
  old: 'That message is over 12 hours old. Type your answer.',
  none: 'That message has no such button. Type your answer.',
  card: 'An approval card is open. Answer it first.',
  off: 'Answer buttons in Chat are turned off in Switches.',
  device: 'The device it was tapped on is not paired any more.',
  failed: 'The Mac could not store it. Tap again.',
  late: 'The tap reached JarvisOS too late. Tap again.',
  over: 'That tap was undone or dropped before. Tap again.',
  many: 'Too many taps in a minute. Wait a moment, then tap again.'
});
export const WENT = 'That went to Jarvis already, so it can\'t be undone here. Tell him in the chat.';
export const NOTHING_WAITS = 'Nothing was waiting, so nothing was sent.';
const SHAPE = 'the body must be { do: "tap", message, letter, shown, composedAt } or { do: "undo", message }';

export const printOf = text => createHash('sha256').update(text).digest('hex');

// The newest message either of them wrote in the chat: not an event, a notice, an approval card or
// the answer to one. Null when there is none in reach.
export function newestSaid(store) {
  const list = store.newest(SCAN);
  for (let i = list.length - 1; i >= 0; i--) if (list[i].kind === 'chat' && (list[i].from === 'jarvis' || list[i].from === 'jeff')) return list[i];
  return null;
}

// `store` is the chat store, `on()` whether the row in Switches is on, `paired(id)` whether a device
// still is.
export function createChoices({ store, on = () => true, paired = () => true, now = () => Date.now(), log = console.log, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let tap = null;  // { message, sentAt, letter, shown, goesAt, tappedAt, composedAt, device, deviceId, writing, timer }
  let lost = null; // { message, letter, why, at }
  const taps = new Map(); // each device's: { came, told }, when its taps of the last minute came, and whether the log has it as too many
  const over = new Set();
  const run = randomBytes(8).toString('hex');
  let n = 0;
  const listeners = new Set();
  const tell = () => { n += 1; for (const fn of [...listeners]) try { fn(); } catch { /* one page's trouble is not another's */ } };

  // Why this tap can't go now, or null. `cards`: an open approval card counts too, at the tap itself.
  function judge({ message, letter, shown }, { cards = false } = {}) {
    if (!on()) return 'off';
    const m = newestSaid(store);
    if (m?.from === 'jeff') return choiceOf(m)?.message === message ? 'already' : 'answered';
    if (m === null || m.id !== message || isRoutineMessage(m)) return 'moved';
    if (printOf(m.text) !== shown) return 'changed';
    if (now() - m.at > CHOICE_AGE_MS) return 'old';
    if (!choicesOf(m.text).some(c => c.letter === letter)) return 'none';
    return cards && store.openPermissions().length > 0 ? 'card' : null;
  }
  const judgeTap = t => (paired(t.deviceId) ? judge(t) : 'device');

  const keyOf = t => `${t.message} ${t.letter} ${t.composedAt}`;
  // The tap that waits ends without having gone: its timer too, and a copy of it that comes later.
  function end() {
    clearTimer(tap.timer);
    over.add(keyOf(tap));
    if (over.size > OVER_MAX) over.delete(over.values().next().value);
    tap = null;
  }

  function drop(why) {
    lost = { message: tap.message, letter: tap.letter, why, at: now() };
    log(`chat: an answer by button was dropped before it went (${why})`);
    end();
    tell();
  }

  async function go(t) {
    if (tap !== t || t.writing) return;
    // A timer that ran early (the clock was set back): the wait is never cut short.
    const left = t.goesAt - now();
    if (left > 0 && left <= UNDO_MS) { arm(t, left); return; }
    let m = null;
    try {
      m = await store.append({
        from: 'jeff', kind: 'chat', text: choiceSay(t.letter), device: t.device, clientId: `${CHOICE_ID_PREFIX}${t.message}`, state: 'queued',
        meta: { ...sendMeta(t.tappedAt, now()), ref: choiceRef(t) },
        // Asked in the store's queue, right before the line is written: from then on Undo is too late.
        when: () => { if (tap !== t || judgeTap(t) !== null) return false; t.writing = true; return true; }
      });
    } catch (err) {
      log(`chat: an answer by button could not be stored (${err?.code ?? err?.name ?? 'error'})`);
      if (tap === t) drop('failed');
      return;
    }
    if (tap !== t) return; // undone or dropped while it waited in the queue
    if (m === null) { drop(judgeTap(t) ?? 'failed'); return; }
    tap = null;
    lost = null;
    tell();
  }
  const arm = (t, ms) => { t.timer = setTimer(() => { go(t).catch(() => {}); }, ms); };

  // What comes into the thread ends a tap that waits, at once.
  store.subscribe(event => {
    if (event.type !== 'message' && event.type !== 'edit') return;
    if (tap !== null) {
      if (!tap.writing) { const why = judgeTap(tap); if (why !== null) drop(why); }
    } else if (lost !== null && event.type === 'message' && event.message.from === 'jeff' && event.message.kind === 'chat') { lost = null; tell(); }
  });

  // For the chat's status: whether there are buttons at all, the tap that waits, and the last one
  // that did not go. `run` is this start of the server's, so a page that saw a tap wait knows when
  // that wait ended with a stop; `n` says which of two views is the newer one.
  function view() {
    const at = now();
    return {
      run, n, on: on(),
      tap: tap === null ? null : { message: tap.message, letter: tap.letter, left: Math.min(UNDO_MS, Math.max(0, tap.goesAt - at)) },
      lost: lost === null || at - lost.at > CHOICE_AGE_MS ? null : { message: lost.message, letter: lost.letter, at: lost.at, say: WHY[lost.why] }
    };
  }

  // One more tap of this device's: null, or the refusal when it has had its twenty. `same`: the log has it already.
  function count(deviceId) {
    const at = now();
    for (const [id, had] of taps) { had.came = had.came.filter(t => t <= at && at - t < 60e3); if (had.came.length === 0) taps.delete(id); }
    const mine = taps.get(deviceId) ?? { came: [], told: false };
    if (mine.came.length >= TAPS_PER_MINUTE) { const same = mine.told; mine.told = true; return { ok: false, why: 'many', same }; }
    taps.set(deviceId, { came: [...mine.came, at], told: false });
    return null;
  }

  // `composedAt` is the time as the device sent it, which a copy of the same request has too. `late`: it took too
  // long to get here; it is refused, and counts as a tap all the same. (Not a copy of the one that waits:
  // that one came in time and still goes, so "too late" would be untrue.)
  function take({ message, letter, shown, tappedAt, composedAt = tappedAt, device, deviceId, late = false }) {
    if (tap !== null && tap.message === message && tap.letter === letter) return { ok: true, same: true };
    const many = count(deviceId);
    if (many !== null) return many;
    if (late) return { ok: false, why: 'late' };
    const why = judge({ message, letter, shown }, { cards: true }) ?? (over.has(keyOf({ message, letter, composedAt })) ? 'over' : tap !== null ? 'busy' : null);
    if (why !== null) return { ok: false, why };
    const at = now();
    lost = null;
    tap = { message, sentAt: store.get(message).at, letter, shown, goesAt: at + UNDO_MS, tappedAt: Math.min(tappedAt, at), composedAt, device, deviceId, writing: false };
    arm(tap, UNDO_MS);
    tell();
    return { ok: true, same: false };
  }

  function undo(message) {
    if (tap !== null && tap.message === message && !tap.writing) { end(); tell(); return { ok: true }; }
    const m = newestSaid(store);
    return { ok: false, error: tap?.message === message || choiceOf(m)?.message === message ? WENT : NOTHING_WAITS };
  }

  const owns = path => path === CHOICE_PATH;
  async function handle(req, res, path, { requireDevice, requireLogin }) {
    requireLogin(req);
    if (req.method !== 'POST') throw new HttpError(405, 'POST only');
    guardWrite(req);
    if (req.headers?.authorization !== undefined) throw new HttpError(403, 'a Shortcut key can\'t send this');
    const device = requireDevice(req);
    const body = await readBody(req, BODY_MAX);
    const keys = isObject(body) ? Object.keys(body).sort().join() : '';
    if (keys === 'do,message' && body.do === 'undo' && isMessageId(body.message)) {
      const r = undo(body.message);
      if (r.ok) log(`chat: an answer by button was undone on ${device.name}`);
      return json(res, r.ok ? 200 : 409, { ...(r.ok ? { ok: true } : { error: r.error }), choice: view() }, NO_STORE);
    }
    if (keys !== 'composedAt,do,letter,message,shown' || body.do !== 'tap' || !isMessageId(body.message) || !isLetter(body.letter) || !isPrint(body.shown)) throw new HttpError(400, SHAPE);
    const at = now();
    const tappedAt = badTime(body) ? null : composedAtOf(body, at);
    if (tappedAt === null) throw new HttpError(400, 'composedAt must be a time in ms, from 2020 on');
    const r = take({ message: body.message, letter: body.letter, shown: body.shown, tappedAt, composedAt: body.composedAt, device: device.name, deviceId: device.id, late: staleSend({ composedAt: tappedAt }, at) });
    if (!r.same) log(r.ok ? `chat: an answer by button was tapped on ${device.name}` : `chat: an answer by button from ${device.name} was refused (${r.why})`);
    return json(res, r.ok ? 200 : r.why === 'many' ? 429 : 409, { ...(r.ok ? { ok: true } : { error: WHY[r.why] }), choice: view() }, NO_STORE);
  }

  return { view, take, undo, owns, handle, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); } };
}
