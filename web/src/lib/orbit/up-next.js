// "Up next" under the live runs on the Now tab (board 93133dbf): how many builds run, what
// stands in the way of another, and the items the lead marked as next. Plain functions over
// what the page has, checked by web/test/orbit-up-next.test.js. View only.
//
// The reasons are the server's (`builds` in GET /api/proactive, server/lib/build-room.mjs):
// the idle wake-up's own check. Without them (a server from before it, a device that isn't
// paired, an answer gone old) no reason is given and none is guessed. The titles come from
// the board the page has.
import { clock } from './page.js';
import { duration, isSent, okWaits, runKinds } from './live.js';
import { itemName } from './headsup.js';
import { envelopeOf } from '../format.js';

const FIVE_MIN = 5 * 60e3;
const HOUR = 60 * 60e3, DAY = 24 * HOUR;
// The page asks once a minute; an answer older than this is not about now.
export const ANSWER_OLD_MS = 5 * 60e3;
// What is left of the last answer when the next read fails: a refusal (not paired, not him, a
// server without it) ends it; the network, or a server that stumbled, leaves it until it is too
// old for anything here. So one failed read is not yet "could not be checked" (Before bed).
const REFUSED = [401, 403, 404];
export const afterFailure = (was, err, now) =>
  (!REFUSED.includes(err?.status) && Number.isFinite(was?.generatedAt) && Math.abs(now - was.generatedAt) < ANSWER_OLD_MS ? was : null);
// An order unchanged for this long says when it last changed.
export const ORDER_OLD_MS = 12 * HOUR;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const finite = Number.isFinite;

// "at 3:20 PM" on the same day, "Thu at 12:00 AM" within six days, else "Dec 12 at 9:05 AM".
export function atWords(at, now) {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return `at ${clock(at)}`;
  return `${Math.abs(at - now) < 6 * DAY ? DAYS[d.getDay()] : `${MONTHS[d.getMonth()]} ${d.getDate()}`} at ${clock(at)}`;
}

// The items marked `next` 1, 2 or 3, in that order: { items: [{ id, name, waits }], left }.
// A mark on a done item is over, and says nothing. Of the others, one with any other value,
// or with a number a second open item has too, is left out and counted in `left`: which of
// the two comes first is not the page's to guess. `waits` is an ask that waits on the owner.
export function nextItems(todos) {
  const marked = (Array.isArray(todos) ? todos : []).filter(t => isObject(t) && t.lane !== 'done' && t.next !== undefined && t.next !== null);
  const good = marked.filter(t => [1, 2, 3].includes(t.next) && marked.filter(o => o.next === t.next).length === 1);
  return {
    items: good.sort((a, b) => a.next - b.next).map(t => ({ id: String(t.id), name: itemName(String(t.id), new Map([[String(t.id), t]])), waits: ['word', 'decide', 'do'].includes(t.ask?.kind) })),
    left: marked.length - good.length
  };
}

// "2 builds running, both waiting on your OK." Null with no list of runs.
function countWords(k, live) {
  if (!k) return null;
  if (!k.known) return live.runs.length > 0 ? 'How many of these runs are builds is not known.' : null;
  if (k.build === 0) return 'No build is running.';
  const held = k.held.build;
  const who = held === 0 ? '' : held < k.build ? `, ${held} of them waiting on your OK` : k.build === 1 ? ', waiting on your OK' : `, ${k.build === 2 ? 'both' : 'all'} waiting on your OK`;
  return `${k.build} build${k.build === 1 ? '' : 's'} running${who}.`;
}

function resetWords(at, now) {
  if (!finite(at)) return '';
  return at > now ? ` It resets ${atWords(at, now)}.` : ` Its window ended ${atWords(at, now)}; the next reading will say.`;
}

const hourWords = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;

// What is in the way however many builds run, by the server's `hold`; null for any other. A
// limit is said as what the wake-up does, not as "no build starts": the lead can still start
// one over the line, when the owner told him to use it all or the reset is close.
function stopWords(h, name, now) {
  if (h?.why === 'session' && finite(h.pct) && finite(h.bar)) return `JarvisOS asks ${name} for no new build: the session is at ${h.pct}%, and the stop is ${h.bar}%.${resetWords(h.resetsAt, now)}`;
  if (h?.why === 'week' && finite(h.pct) && finite(h.bar)) return `JarvisOS asks ${name} for no new build: the week is at ${h.pct}%, and the stop is ${h.bar}%.${resetWords(h.resetsAt, now)}`;
  if (h?.why === 'card' && finite(h.since)) return `No new build starts: ${name} is waiting on your OK, ${duration(now - h.since)} so far.`;
  if (h?.why === 'usage') return `The usage limits can't be read now, so JarvisOS doesn't ask ${name} for a new build.`;
  return null;
}

// A time worked out from a pace, to the nearest five minutes, and never one after the session's end.
export const nearFive = (t, endsAt) => clock(Math.min(endsAt, Math.round(t / FIVE_MIN) * FIVE_MIN));

// Where the session is heading at its last hour's pace, by the server's `heading` (server/lib/
// pace.mjs, sessionHeading, which decides between a figure, a range and nothing); null without
// one, or once a time in it has passed. A figure is said to the nearest 5; one that is then not
// above what is used already reads as staying there. `resetSaid` is whether the line above gave
// the reset; `builds` how many run, or null: with none, the pace is of builds that are over.
export function headingWords(h, { now, builds = null, resetSaid = false }) {
  if (!isObject(h) || ![h.endsAt, h.pct, h.low, h.high].every(finite) || h.endsAt <= now) return null;
  if ([h.fullFrom, h.fullBy].some(t => finite(t) && t <= now)) return null;
  const at = t => nearFive(t, h.endsAt);
  const it = resetSaid ? 'the session' : 'it';
  const least = p => Math.max(h.pct, p);
  let goes;
  if (finite(h.fullBy)) {
    goes = h.endsAt - h.fullFrom < 2 * FIVE_MIN ? 'would be full just before it ends'
      : h.fullFrom < h.fullBy ? `would be full between ${at(h.fullFrom)} and ${at(h.fullBy)}` : `would be full at about ${at(h.fullBy)}`;
  } else if (h.low === h.high) {
    const to = Math.min(95, Math.round(h.low / 5) * 5);
    goes = h.low - h.pct < 1 || to <= h.pct ? `stays at about ${h.pct}%` : `gets to about ${to}%`;
  } else {
    goes = `gets to between ${least(Math.floor(h.low / 5) * 5)}% and ${Math.min(100, Math.ceil(h.high / 5) * 5)}%${finite(h.fullFrom) ? `, and could be full as early as ${at(h.fullFrom)}` : ''}`;
  }
  const less = builds === 0 && h.high - h.pct >= 1 && !goes.startsWith('stays') ? ' No build is running now, so it may end lower.' : '';
  return `${resetSaid ? '' : `This session ends ${atWords(h.endsAt, now)}. `}At the last hour's pace ${it} ${goes}.${less}`;
}

// What keeps only the wake-up from asking, said while fewer builds run than it keeps going.
function quietWords(h, name) {
  switch (h?.why) {
    case 'off': return `JarvisOS doesn't ask ${name} for a new build: the idle wake-up is off.`;
    case 'stopped': return `JarvisOS doesn't ask ${name} for a new build: a stop file is there.`;
    case 'quiet': return finite(h.until) ? `Quiet hours: JarvisOS doesn't ask ${name} for a new build until ${hourWords(h.until)}.` : null;
    case 'runs': return `The list of runs could not be read in full, so JarvisOS doesn't ask ${name} for a new build.`;
    case 'no-work': return `JarvisOS doesn't ask ${name} for a new build: no open item is free of a question for you.`;
    default: return null;
  }
}

// The part: { count, why, tone, heading, limits, next, note }, each a line or null; `next` is
// nextItems' or null while the board has not been read.
export function upNextView({ payload, answer = null, board, roster, now }) {
  const name = roster?.agents?.[0]?.name ?? 'the lead';
  const Name = `${name[0].toUpperCase()}${name.slice(1)}`;
  const live = envelopeOf(payload?.sessions).data?.liveAgents ?? null;
  const waits = okWaits(payload);
  const kinds = runKinds(live, roster, waits);
  const builds = kinds?.known ? kinds.build : null;
  const b = isObject(answer?.builds) && Math.abs(now - answer.generatedAt) < ANSWER_OLD_MS ? answer.builds : null;
  // A card answered since the server's answer, by the dashboard's newer read, waits no more.
  const hold = b?.hold?.why === 'card' && !waits.some(w => w.run === null && !isSent(w)) ? null : b?.hold ?? null;
  const health = envelopeOf(payload?.health);
  const down = health.status === 'ok' && (Array.isArray(health.data?.services) ? health.data.services : []).some(s => s?.kind === 'session' && s.state === 'down');
  const floor = finite(b?.floor) ? b.floor : null;
  let why = null, tone = 'idle';
  const stop = down ? `${Name} is offline, so no new build starts.` : stopWords(hold, name, now);
  if (stop) { why = stop; tone = 'warn'; }
  else if (b && builds !== null && builds < floor) {
    why = quietWords(hold, name);
    if (why) tone = 'warn';
    else if (b.hold === null) why = `Below ${floor}, JarvisOS asks ${name} to start another.${finite(b.askedAt) ? ` It last asked ${atWords(b.askedAt, now)}${finite(b.askAgainAt) && b.askAgainAt > now ? `, and asks again ${atWords(b.askAgainAt, now)} at the earliest` : ''}.` : ''}`;
  } else if (b && builds !== null && hold === null) why = `${Name} keeps at least ${floor} going while usage allows, and may start more.`;
  const l = b?.limits;
  const limits = !isObject(l) || ['session', 'week', 'usage'].includes(hold?.why) || ![l.session, l.week, l.sessionBar, l.weekBar].every(finite) ? null
    : `Session ${l.session}%, week ${l.week}%. JarvisOS stops asking at ${l.sessionBar}% and ${l.weekBar}%.`;
  const heading = b ? headingWords(b.heading, { now, builds, resetSaid: stop !== null && !down && hold?.why === 'session' && finite(hold.resetsAt) }) : null;
  const next = board?.loaded === true ? nextItems(board.todos) : null;
  const notes = [];
  if (next?.items.length > 0 && next.left > 0) notes.push(`${next.left} more ${next.left === 1 ? 'is' : 'are'} marked with a wrong or repeated number, so left out.`);
  if (next?.items.length > 0 && finite(b?.orderAt) && now - b.orderAt >= ORDER_OLD_MS) notes.push(`This order last changed ${atWords(b.orderAt, now)}.`);
  const none = !next || next.items.length > 0 ? null : next.left > 0 ? 'The next builds are marked with wrong or repeated numbers on the board, so none is shown.' : `${Name} hasn't picked the next builds.`;
  return { count: countWords(kinds, live), why, tone, heading, limits, items: next?.items ?? [], none, note: notes.length > 0 ? notes.join(' ') : null };
}
