// Remind me on an open board item (board 54b42be4): at a time he picks his devices get "A reminder
// you set", and Needs you shows the item with Clear reminder and Remind me in 1 hour. The server keeps and sends them and
// has all the rules (server/lib/reminders.mjs); this file says which times to offer, words them,
// and holds what the page knows (createReminderDesk). Times here are this device's own clock's,
// which is the one he picks by. Checked by web/test/orbit-reminders.test.js.
import { clock } from './page.js';
import { OPAQUE_ID } from './answers.js';

const MIN = 60e3;
const HOUR = 60 * MIN;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MAX_DAYS = 30;
export const REMINDERS_POLL_MS = 30_000;
export const REMINDERS_TIMEOUT_MS = 15_000;
// After a tap every reminder button of the page waits this long: another one stands in its place
// then, on the same card or on the next one, which moves up when the first is cleared. The second
// tap of a double tap must land on none of them.
export const HOLD_MS = 700;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = n => String(n).padStart(2, '0');
const minute = t => t - (t % MIN);

// ---- times ----

// "Tue, Dec 22, 7:00 PM": the day beside every word like Tomorrow, since that is what is saved.
export function dayTime(at) {
  const d = new Date(at);
  return `${DAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}, ${clock(at)}`;
}

const MORNING = 8, EVENING = 19;
const at = (now, days, h) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h).getTime(); };

// The times with a button of their own, each { label, at }, the soonest first. "This evening" is
// 7 PM while that is over an hour away, and then "Tomorrow evening". The morning is the next one he
// wakes to: after midnight, until 5, that is this one.
export function quickTimes(now) {
  const evening = at(now, 0, EVENING) - now > HOUR;
  return [
    { label: 'In 1 hour', at: minute(now + HOUR) },
    { label: evening ? 'This evening' : 'Tomorrow evening', at: at(now, evening ? 0 : 1, EVENING) },
    new Date(now).getHours() < 5 ? { label: 'This morning', at: at(now, 0, MORNING) } : { label: 'Tomorrow morning', at: at(now, 1, MORNING) }
  ].sort((a, b) => a.at - b.at);
}

// The last time that can be picked: this time of day, MAX_DAYS on.
export const lastAt = now => { const d = new Date(minute(now)); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + MAX_DAYS, d.getHours(), d.getMinutes()).getTime(); };
// A time as the date and time box holds it, and back: null for an empty or half-typed one. A time
// that a change of the clocks skips comes back as the one an hour on, which is what is shown.
export const boxValue = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function pickedAt(value) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(value ?? ''));
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const t = new Date(y, mo - 1, d, h, mi).getTime();
  return Number.isFinite(t) ? t : null;
}
// Why a picked time can't be set, or null.
export function pickProblem(t, now) {
  if (t === null) return 'Pick a day and a time.';
  if (t <= now) return 'That time has passed.';
  return t > lastAt(now) ? `${MAX_DAYS} days ahead at most.` : null;
}

// The hours a Sleep Focus is likely on.
export const isNight = t => { const h = new Date(t).getHours(); return h >= 22 || h < 7; };
export const NIGHT_NOTE = 'Sleep Focus can hide it at night.';

// ---- what the server says ----

const REF = /^[0-9a-f]{16}$/;
// GET /api/reminders's `reminders`, checked field by field; null for anything else. `items` by the
// item's id; `to` the devices a notification goes to; `lost` when a damaged file was found.
export function cleanReminders(raw) {
  if (!isObject(raw) || !Array.isArray(raw.items) || !Array.isArray(raw.to)) return null;
  const items = {};
  for (const e of raw.items) {
    if (!isObject(e) || typeof e.item !== 'string' || !OPAQUE_ID.test(e.item) || !Number.isSafeInteger(e.at) || !REF.test(e.ref)) continue;
    items[e.item] = { at: e.at, ref: e.ref, due: e.due === true, told: e.told === true, trying: e.trying === true };
  }
  return { items, to: raw.to.filter(n => typeof n === 'string').map(n => n.slice(0, 40)), lost: Number.isFinite(raw.lost) ? raw.lost : null };
}

// The state before a word from the server. `can`: null until then, false on a device that can't
// have any (not paired, not him, a server from before this).
export const NO_REMINDERS = Object.freeze({ can: null, items: {}, to: [], lost: null, held: false, notes: {}, lostBusy: false });

// Whether an item can have one here: an open one, with an id the server takes.
export const canRemind = (state, t) => state?.can === true && t?.lane !== 'done' && typeof t?.id === 'string' && OPAQUE_ID.test(t.id);
// Its reminder as the page has it, `due` by this clock too: null for none.
export function reminderOf(state, id, now) {
  const e = state?.can === true && Object.hasOwn(state.items, id) ? state.items[id] : null;
  return e && { ...e, due: e.due || now >= e.at };
}
// The items whose time has come, by id, for Needs you.
export const dueReminders = (state, now) => new Map(Object.keys(state?.can === true ? state.items : {}).map(id => [id, reminderOf(state, id, now)]).filter(([, e]) => e.due));

// ---- the words ----

const names = to => (to.length < 2 ? to.join('') : `${to.slice(0, -1).join(', ')} and ${to.at(-1)}`);
export const NO_DEVICE = 'No device gets notifications now, so it would only show in Needs you. Turn them on in the chat\'s settings.';
// Where the notification goes, before he relies on it.
export const goesTo = state => (state.to.length === 0 ? NO_DEVICE : `It goes to ${names(state.to)}.`);
// A due one whose notification no device took, once nothing more is tried.
export const NOT_TOLD = 'No device took the notification.';
export const lostLine = at => `Reminders set before ${dayTime(at)} could not all be read, and some may be gone. Look at the ones you need.`;
// On the Board, once an item with a reminder was marked done there, also when it is opened again.
export const WENT_LINE = 'Its reminder went with it when it was marked done.';
export const GONE_LINE = 'That reminder is done with: it was cleared or moved, or its item is finished.';

// The item a tapped notification is about (its address, #reminder/<ref>), or null.
export const itemOfRef = (state, ref) => Object.keys(state.items).find(id => state.items[id].ref === ref) ?? null;

// ---- the desk ----

// What useReminders.js wires to the page: `api` is { list, send }, both answering with the server's
// body; errors carry `status` and `body`.
export function createReminderDesk({ api, onState = () => {}, zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = NO_REMINDERS;
  let saves = 0;   // taps sent or answered: a read begun before one doesn't put the old list back
  let holds = 0;   // taps on their way, and the moment after each
  let reading = null;
  const set = patch => { state = { ...state, ...patch }; onState(state); };
  const drop = (o, k) => { const { [k]: gone, ...rest } = o; void gone; return rest; };
  const take = body => { const got = cleanReminders(body?.reminders); if (got) set({ ...got, can: true }); return got !== null; };

  async function read() {
    const from = saves;
    try {
      const body = await api.list();
      if (from === saves && !take(body)) set({ can: false });
      return true;
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) set({ ...NO_REMINDERS, held: state.held, can: false });
      return false;
    }
  }
  // One read at a time; who asks while one runs waits for that one. Answers whether it was read.
  const load = () => (reading ??= read().finally(() => { reading = null; }));

  async function send(item, at) {
    saves += 1;
    holds += 1;
    set({ held: true, notes: drop(state.notes, item) });
    let went = false;
    try {
      const body = await api.send({ item, at, zone: zone(), was: state.items[item]?.at ?? null });
      saves += 1;
      take(body);
      went = true;
    } catch (err) {
      saves += 1;
      take(err?.body);
      const words = typeof err?.body?.error === 'string' ? err.body.error : 'The server did not answer.';
      set({ notes: { ...state.notes, [item]: `Not saved: ${words}` } });
      // It may have landed all the same.
      if (!err?.status) load();
    }
    setTimer(() => { holds -= 1; set({ held: holds > 0 }); }, HOLD_MS);
    return went;
  }
  // A reminder button: sets the item's reminder to `at`, or takes it away with null. Answers
  // whether it went.
  const save = async (item, at) => (state.held ? false : send(item, at));
  // Not now on an item whose reminder has come takes that away too. Its button is an answer's and
  // it has gone through, so no hold of a reminder button stops this.
  const end = item => send(item, null);

  async function readLost() {
    if (state.lost === null || state.lostBusy) return;
    saves += 1;
    set({ lostBusy: true });
    try { take(await api.send({ lost: state.lost })); } catch { /* the line stays */ }
    saves += 1;
    set({ lostBusy: false });
  }

  return { load, save, end, readLost, state: () => state };
}

// The answers' desk as Needs you hands it to its cards and to the run: Not now that went through on
// an item whose reminder has come (`reminded`, dueReminders) ends that too.
export const answersEnding = (answers, reminded, reminders) => ({
  ...answers,
  notNow: async (card, until) => {
    const went = await answers.notNow(card, until);
    if (went && reminded.has(card.item)) reminders.end(card.item);
    return went;
  }
});
