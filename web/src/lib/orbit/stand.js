// "On the desk" (NEXT §200): what the screen that stands in a room says, and when it dims, lights up
// and ends. Plain functions over what the page already has; orbit/Stand.jsx draws them, and
// web/test/orbit-stand.test.js checks them.
//
// The screen can be read by anyone in the room. So it says counts, agents' names and the names of
// the scheduled jobs, never an item's title, an alert's text or a run's task: those are a tap away,
// on the page itself. The one exception is an open approval card, which is drawn in full: he can't
// answer what he can't read.
import { waitingView } from './waiting.js';
import { clock, headerDate } from './page.js';
import { kindLine } from './live.js';
import { headingWords, atWords, ANSWER_OLD_MS } from './up-next.js';
import { isNight } from './reminders.js';
import { ringOf } from './filled.js';
import { envelopeOf } from '../format.js';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// ---- how long it stands ----

// It ends itself after this long: a screen forgotten on does not burn for days.
export const STAND_MS = 12 * 60 * 60e3;
export const STAND_KEY = 'jos-stand-at';
// When this stand began. A new build reloads the page under it (buildWatch.js), and that is the same
// stand, so the time is kept for the tab; anything else in its place starts a new one.
export function standStart(kept, now) {
  const at = typeof kept === 'string' && /^\d{1,16}$/.test(kept) ? Number(kept) : null;
  return at !== null && at <= now && now - at < STAND_MS ? at : now;
}
// Never under an open card: it would go from under his finger.
export const standOver = (startedAt, now, card) => card === null && now - startedAt >= STAND_MS;

// ---- what a tap opens ----

// The places on the Overview a tap can name; anywhere else on the screen is the page as it is.
export const STAND_PLACES = Object.freeze(['needs', 'now', 'next', 'session']);
export const standPlace = to => (STAND_PLACES.includes(to) ? to : 'page');

// ---- what it says ----

// `cards` is needsOf's, `age` its age (null while the board has not loaded). `n` is Needs you's own
// number, null where that one is a dash. Never "nothing" from a list that is old or half read.
export function countView(cards, age) {
  if (!cards || age === null) return { n: null, words: 'Checking…', note: null };
  const v = waitingView(cards, { filter: null, all: true, age });
  if (v.sure === null) return { n: null, words: v.unsure ? v.empty : 'Nothing was found, but not everything could be read.', note: null };
  if (v.sure === 0) return { n: 0, words: cards.stillOpen === true ? 'Checking…' : 'Nothing needs you.', note: null };
  return { n: v.sure, words: v.sure === 1 ? '1 thing needs you.' : `${v.sure} things need you.`, note: v.asOf };
}

export const AGENTS_SHOWN = 6;
// Who is at it: the builders and the reviewers, then anyone else at work. Names and what for, no task.
function agentsAt(chip, roster) {
  const list = [];
  const add = (name, what, held = false) => {
    if (list.some(a => a.name === name)) return;
    const index = (roster?.agents ?? []).findIndex(a => a.name === name);
    list.push({ name, what: held ? 'waits on you' : what, held, index, key: roster?.agents?.[index]?.key ?? null });
  };
  for (const [kind, what] of [['build', 'building'], ['review', 'reviewing']]) {
    for (const name of chip.kinds?.names[kind] ?? []) add(name, what, chip.kinds.held.names[kind].some(h => h.name === name));
  }
  for (const w of chip.working) add(w.name, 'working');
  return { agents: list.slice(0, AGENTS_SHOWN), more: Math.max(0, list.length - AGENTS_SHOWN) };
}

// `chip` is nowFromPayload's. "2 builds, 1 review"; with none of either, who works at all.
export function nowView(chip, roster, now) {
  if (!chip) return null;
  const who = agentsAt(chip, roster);
  if (chip.lead.state === 'down') return { words: `${chip.lead.name} is offline`, tone: 'bad', ...who };
  const k = chip.kinds;
  const line = k && k.build + k.review > 0 ? kindLine(k, now).replace(/^no builds, /, '') : null;
  const held = k ? k.held.build + k.held.review > 0 : false;
  return { words: line ?? (chip.count > 0 ? `${chip.count} working` : 'Nobody is working'), tone: held ? 'warn' : 'ok', ...who };
}

// When the session ends, and where it heads by the server's own reckoning (`answer`, the proactive
// check's). Without that, the end alone, from a reading that is current; else nothing.
export function sessionWords({ payload, answer, chip, now }) {
  const fresh = isObject(answer?.builds) && Math.abs(now - answer.generatedAt) < ANSWER_OLD_MS;
  const heading = fresh ? headingWords(answer.builds.heading, { now, builds: chip?.kinds?.build ?? null }) : null;
  if (heading) return heading;
  const usage = envelopeOf(payload?.usage);
  const limits = usage.status === 'ok' && Array.isArray(usage.data?.limits) ? usage.data.limits : [];
  const ends = Date.parse(limits.find(l => l?.label === 'Current session')?.resetsAt ?? '');
  return ends > now ? `This session ends ${atWords(ends, now)}.` : null;
}

// The whole screen. `card` is home-card.js's (or null), `refused` the cards that refused themselves
// and wait for his word, `fresh` the header's freshness. Dim from 10 PM to 7 AM, but for as long as a
// card is up: that is what lights it. One that refused itself stands until he taps it, so it lights
// nothing, or the room would be bright until morning: it is one dim line (`ended`).
export function standView({ needs, chip, roster, payload, answer, fresh, card, refused = [], older = null, now }) {
  const dim = isNight(now) && card === null;
  return {
    dim,
    ended: !dim || refused.length === 0 ? null : refused.length === 1 && older === null ? 'A card refused itself.' : `${refused.length + (older?.count ?? 0)} cards refused themselves.`,
    clock: clock(now),
    date: headerDate(now).split(' · ')[0],
    count: countView(needs?.cards ?? null, needs?.age ?? null),
    now: nowView(chip, roster, now),
    next: chip?.next ? { at: chip.next.at, name: chip.next.name } : null,
    session: sessionWords({ payload, answer, chip, now }),
    ring: ringOf({ payload, answer, builds: chip?.kinds?.build ?? null, now }),
    // Said when what is on the screen may not be so any more.
    old: fresh?.tone === 'down' || fresh?.tone === 'stale' ? fresh.label : null
  };
}

// In place of that line while the screen can't be kept on but the browser could: a button that asks
// again inside its own tap, and what it says when the answer is still no.
export const AWAKE_BUTTON = 'Keep this screen on';
export const AWAKE_REFUSED = 'This device said no, so it will sleep as usual. Low Power Mode can do that.';
// The line about the screen itself; null until it is known.
export const awakeLine = (state, startedAt) => (state === 'on' ? `This screen stays on until ${clock(startedAt + STAND_MS)}.` : state === 'none' ? 'This screen will sleep as usual.' : null);
