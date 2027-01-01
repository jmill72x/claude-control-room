// Remind me on an open board item (board 54b42be4): at a time he picks his devices get "A reminder
// you set", and Needs you shows the item with Clear reminder and Remind me in 1 hour. The server keeps and sends them and
// has all the rules (server/lib/reminders.mjs); this file says which times to offer, words them,
// and holds what the page knows (createReminderDesk). Times here are this device's own clock's,
// which is the one he picks by. Checked by web/test/orbit-reminders.test.js.
import { OPAQUE_ID } from './answers.js';
import { HOUR, MAX_DAYS, MIN, dayLabel, dayTime, laterTimes, whyNot } from './day-times.js';

export { MAX_DAYS, boxValue, dayTime, pickedAt } from './day-times.js';

export const REMINDERS_POLL_MS = 30_000;
export const REMINDERS_TIMEOUT_MS = 15_000;
// After a tap every reminder button of the page waits this long: another one stands in its place
// then, on the same card or on the next one, which moves up when the first is cleared. The second
// tap of a double tap must land on none of them.
export const HOLD_MS = 700;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const minute = t => t - (t % MIN);

// ---- times ----

// The times with a button of their own, each { label, at }, the soonest first.
export const quickTimes = now => [{ label: 'In 1 hour', at: minute(now + HOUR) }, ...laterTimes(now).map(t => ({ label: dayLabel(t, now), at: t.at }))];

// The last time that can be picked: this time of day, MAX_DAYS on.
export const lastAt = now => { const d = new Date(minute(now)); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + MAX_DAYS, d.getHours(), d.getMinutes()).getTime(); };
// Why a picked time can't be set, or null.
export function pickProblem(t, now) {
  const why = whyNot(t, now, lastAt(now));
  return why && `${why}.`;
}

// The night, by this device's clock: the server's hours (server/lib/night.mjs), and about those a Sleep Focus is on.
export const NIGHT_FROM_HOUR = 23, NIGHT_UNTIL_HOUR = 7;
export const isNight = t => { const h = new Date(t).getHours(); return h >= NIGHT_FROM_HOUR || h < NIGHT_UNTIL_HOUR; };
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
// `failed`: the last read said nothing, and none before it did either.
export const NO_REMINDERS = Object.freeze({ can: null, failed: false, items: {}, to: [], lost: null, held: false, notes: {}, lostBusy: false });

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
  const take = body => { const got = cleanReminders(body?.reminders); if (got) set({ ...got, can: true, failed: false }); return got !== null; };

  async function read() {
    const from = saves;
    try {
      const body = await api.list();
      if (from === saves && !take(body)) set({ can: false, failed: true });
      return true;
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) set({ ...NO_REMINDERS, held: state.held, can: false });
      else if (state.can === null) set({ failed: true });
      return false;
    }
  }
  // One read at a time; who asks while one runs waits for that one. Answers whether it was read.
  const load = () => (reading ??= read().finally(() => { reading = null; }));

  // `was` is the time his tap was about, null for none.
  async function send(item, at, was = state.items[item]?.at ?? null, quiet = false) {
    saves += 1;
    holds += 1;
    set({ held: true, notes: drop(state.notes, item) });
    let went = false;
    try {
      const body = await api.send({ item, at, zone: zone(), was });
      saves += 1;
      take(body);
      went = true;
    } catch (err) {
      saves += 1;
      take(err?.body);
      const words = typeof err?.body?.error === 'string' ? err.body.error : 'The server did not answer.';
      if (!(quiet && err?.status === 409)) set({ notes: { ...state.notes, [item]: `Not saved: ${words}` } });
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
  // it has gone through, so no hold of a reminder button stops this. Only the one he saw at the tap
  // (`was`, its time): one moved meanwhile, here or on another device, stands, and nothing is said.
  const end = (item, was) => (state.items[item]?.at === was ? send(item, null, was, true) : false);
  // A read begun now, after the one under way: for a change just made elsewhere, which that one may
  // have missed. Answers the state then, or null when it could not be read.
  const look = async () => {
    if (reading !== null) await reading;
    return (await load()) ? state : null;
  };

  async function readLost() {
    if (state.lost === null || state.lostBusy) return;
    saves += 1;
    set({ lostBusy: true });
    try { take(await api.send({ lost: state.lost })); } catch { /* the line stays */ }
    saves += 1;
    set({ lostBusy: false });
  }

  return { load, look, save, end, readLost, state: () => state };
}

// The answers' desk as Needs you hands it to its cards and to the run: Not now that went through on
// an item whose reminder has come (`reminded`, dueReminders) ends that too.
export const answersEnding = (answers, reminded, reminders) => ({
  ...answers,
  notNow: async (card, until) => {
    const was = reminded.get(card.item)?.at ?? null;
    const went = await answers.notNow(card, until);
    if (went && was !== null) reminders.end(card.item, was);
    return went;
  }
});
