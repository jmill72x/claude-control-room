// What went without him today (GET /api/without; docs/readme/what-went-without-you.md): the updates
// that went in by a standing yes, the cards that refused themselves, what landed, whether an update
// was taken back, and the standing words this server holds, each with the id its own way off takes.
//
// It only reads. Nothing here gives a word, starts, stops or changes anything: the page stops one
// through the route that word already has (lib/updates-routes.mjs, lib/keep-building-routes.mjs).
// Counts, times, limits and a yes's id leave here: no commit, title, card, path or device.
//
// "Today" is this Mac's own day, from its midnight. Each count is one of
//   { state: 'ok', n, part }   counted; `part` when some of it could not be seen ("at least n")
//   { state: 'unread' }        could not be read: the page leaves it out, and never shows a zero
//   { state: 'off' }           not set up on this server: left out too
//
// What landed is only that. A commit on origin/main says nothing of whose word it landed on, so
// the count stands apart from what went by itself, and under no word.
import { CLASS } from './heal-restart.mjs';
import { NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR } from './night-card.mjs';

// `false`, and a restart, takes the line off every page.
export const WITHOUT_ON = true;
// How long one read of what landed is good for: each is a program started.
export const LANDED_FRESH_MS = 60e3;

export const UNREAD = Object.freeze({ state: 'unread' });
export const OFF = Object.freeze({ state: 'off' });
const codeOf = err => String(err?.code ?? (err?.timedOut ? 'timed out' : err?.name ?? 'error')).slice(0, 40);

// The day `at` is in, by this Mac's clock: its first moment and the next day's (23 or 25 hours on
// where the clocks change).
export function dayOfClock(at) {
  const d = new Date(at);
  return { from: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(), until: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() };
}

// The updates of [from, to] that nobody tapped for, from the heal ledger's lines: how many came up
// clean, how many needed a look, and how many came up clean by each yes. A restart's last line
// counts, when it was closed; the yes is on the line that began it (lib/heal-restart.mjs).
export function updatesByYes(lines, from, to) {
  const mine = lines.filter(l => l.class === CLASS && typeof l.ref === 'string');
  const begun = new Map(mine.filter(l => l.outcome === 'verifying' && typeof l.yes === 'string').map(l => [l.ref, l.yes]));
  const by = new Map();
  let n = 0, trouble = 0;
  for (const l of mine) {
    if (!begun.has(l.ref) || l.at < from || l.at > to) continue;
    if (l.outcome === 'escalated') trouble++;
    if (l.outcome !== 'healed') continue;
    n++;
    by.set(begun.get(l.ref), (by.get(begun.get(l.ref)) ?? 0) + 1);
  }
  return { n, trouble, by };
}

// When each commit of origin/main's newest was made, read at most once in LANDED_FRESH_MS and one at
// a time. `git` is a checkout reader (lib/heal-programs.mjs), or null where none is set up.
export function createLanded({ git, now = Date.now, log = console.error }) {
  let last = null;    // { at, times, whole }, or { at, times: null } for a read that failed
  let reading = null;
  let said = '';
  async function read() {
    const at = now();
    try {
      last = { at, ...await git.landed() };
      said = '';
    } catch (err) {
      const why = codeOf(err);
      if (why !== said) log(`without: what landed could not be read (${why})`);
      said = why;
      last = { at, times: null };
    }
  }
  return async (from, to) => {
    if (git === null) return OFF;
    // (A clock that was set back makes the last read look newer than now: read again.)
    if (last === null || !(now() - last.at < LANDED_FRESH_MS && now() >= last.at)) {
      reading ??= read().finally(() => { reading = null; });
      await reading;
    }
    if (last.times === null) return UNREAD;
    return { state: 'ok', n: last.times.filter(t => t >= from && t <= to).length, part: !last.whole && last.times.every(t => t >= from) };
  };
}

// `ledger`: { lines(), readable() } (lib/heal-ledger.mjs); `day` and `night` the two yeses to
// updates (look(), current()); `keep` lib/keep-building.mjs's; `cards()` the chat's store, or null
// while the chat is off; `landed` as above; `back(from)` lib/starts.mjs's wentBack. One that fails
// costs its own part alone.
export function createWithout({ ledger, day, night, keep, cards = () => null, landed, back, now = Date.now, log = console.error }) {
  let failSaid = '';

  async function make() {
    const to = now();
    const { from, until } = dayOfClock(to);
    const failed = [];
    const guard = async (name, fn, instead) => {
      try { return await fn(); } catch (err) { failed.push(`${name} (${codeOf(err)})`); return instead; }
    };

    // Before anything is counted: a look ends a yes whose time or device is over.
    const yesNow = async (name, y) => guard(name, () => { const on = y.look() !== 'off'; return { on, yes: y.current() }; }, null);
    const byDay = await yesNow('the day\'s yes', day);
    const byNight = await yesNow('the night\'s yes', night);
    const kept = await guard('keep building', () => keep.view(), null);
    const store = await guard('the chat', () => cards(), null);

    const seen = await guard('the ledger', () => (ledger.readable() ? updatesByYes(ledger.lines(), from, to) : UNREAD), UNREAD);
    const read = seen.state === undefined;
    const refused = await guard('the cards', () => (store === null ? OFF : store.refusedCount(from, to)), UNREAD);

    const words = [];
    // A yes to updates: while it stands, when it was used today, and when something other than
    // his own tap or its night's end stopped it today.
    const update = (key, w) => {
      if (w === null || w.yes === null) return;
      const { id, at, until: end = null, ended } = w.yes;
      const today = read ? seen.by.get(id) ?? 0 : null;
      const endedToday = ended !== null && ended.at >= from && !['owner', 'time'].includes(ended.why);
      if (!w.on && !(today > 0) && !endedToday) return;
      words.push({ key, stop: w.on ? id : null, at, until: end, ended: w.on || ended === null ? null : { at: ended.at, why: ended.why }, today });
    };
    update('day', byDay);
    update('night', byNight);
    // (One that JarvisOS did not write was never his word; the Overview's own line says that one.)
    if (kept?.on) words.push({ key: 'keep', stop: kept.on.id, at: kept.on.at, until: kept.on.until, ended: null, started: kept.on.started ?? null });
    else if (kept?.ended && kept.ended.why !== 'foreign' && kept.ended.at >= from) words.push({ key: 'keep', stop: null, at: null, until: null, ended: { at: kept.ended.at, why: kept.ended.why }, started: kept.ended.started ?? null });
    // The channel's two limits, as its hello said them. Neither has a way off here.
    await guard('the limits', () => {
      if (store === null) return;
      const n = k => (refused.state === 'ok' ? { today: refused[k], part: refused.part } : { today: null, part: false });
      if (Number.isFinite(store.cardLimit)) words.push({ key: 'cards', limitMs: store.cardLimit, ...n('n') });
      if (Number.isFinite(store.awayLimit)) words.push({ key: 'nightcards', limitMs: store.awayLimit, hours: [NIGHT_FROM_HOUR, NIGHT_UNTIL_HOUR], ...n('away') });
    }, null);

    const answer = {
      from, to, until,
      updates: read ? { state: 'ok', n: seen.n, trouble: seen.trouble, part: false } : seen,
      refused,
      landed: await guard('what landed', () => landed(from, to), UNREAD),
      back: await guard('the starts', () => back(from), UNREAD),
      words
    };
    const said = failed.join(', ');
    if (said !== failSaid && said !== '') log(`without: could not read ${said}`);
    failSaid = said;
    return answer;
  }
  return { make };
}
