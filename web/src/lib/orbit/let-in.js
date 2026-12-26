// "Let updates in until 7 AM" (NEXT §196): the words of the update card's second button, of the
// card while the yes counts, and of the one line above the sections: that updates go in by
// themselves, with its way off, and in the morning what went in and when. Plain functions over
// the server's `loops.night` (server/lib/heal-restart.mjs, nightView) and the card's own fields;
// checked by web/test/orbit-let-in.test.js. Nothing here allows anything: the server does, after
// Face ID (server/lib/updates-routes.mjs).
import { clock } from './page.js';

const list = v => (Array.isArray(v) ? v : []);
const finite = Number.isFinite;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const joined = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);
// "7 AM" for a full hour, else "7:30 AM".
export const hourOf = t => clock(t).replace(/:00(?=\s)/, '');

// Why it ended, by the server's keys (server/lib/updates-yes.mjs, END_WHY). The night's own end
// needs no reason, and a key this page doesn't know is said as that.
export const STOPPED = Object.freeze({
  trouble: 'an update had trouble, or JarvisOS did not stay up',
  owner: 'it was turned off',
  'heals-off': 'updates by the card were off',
  device: 'the device that allowed it may no longer approve',
  clock: "the Mac's clock went back",
  file: "the Mac's note of it was gone or changed",
  unsaved: 'the Mac could not write an update down'
});
const stoppedWhy = why => (typeof why === 'string' && Object.hasOwn(STOPPED, why) ? STOPPED[why] : 'the Mac gave no reason');

// What went in, in the commits' own first lines, quoted: whoever wrote the commit wrote them.
export function inside(updates, merges) {
  const said = list(updates).filter(u => typeof u === 'string' && u.trim() !== '').map(u => `“${u}”`);
  if (said.length === 0) return null;
  const more = Number.isInteger(merges) ? Math.max(0, merges - said.length) : 0;
  return `In it: ${said.join(', ')}${more > 0 ? `, and ${plural(more, 'more change', 'more changes')}` : ''}.`;
}

const times = went => (went.length > 3 ? `${went.length} times, the last at ${clock(went.at(-1).at)}` : `at ${joined(went.map(w => clock(w.at)))}`);

// Whether the other of the two yeses still lets updates in, for a line that says one is over. The
// night's counts by this page's own clock too.
const nightOn = (night, now) => night !== null && typeof night === 'object' && night.on === true && finite(night.until) && now < night.until;
const dayOn = day => day !== null && typeof day === 'object' && day.on === true;
const STILL_BY_DAY = 'By day, from 7 AM to 11 PM, they still go in by themselves.';

// The line, or null: { title, sub, stop, bad }. `stop` is the yes's id while it can be turned off.
// `day`: the day's part of the same answer, which may still let updates in.
export function nightLine(night, now, day = null) {
  if (night === null || typeof night !== 'object' || typeof night.id !== 'string' || !finite(night.until)) return null;
  const went = list(night.went).filter(w => finite(w?.at));
  const inIt = inside(night.updates, night.merges);
  const sub = (...parts) => parts.filter(Boolean).join(' ');
  // By this page's own clock too: a page that lost the server never goes on saying it is on.
  if (night.on === true && now < night.until) {
    const until = hourOf(night.until);
    // One it began and called off, because Jarvis would not have known: nothing goes in meanwhile.
    const waits = typeof night.waits === 'string' && night.waits ? `The last try was called off: ${night.waits}. It tries again about every ten minutes.` : null;
    return went.length > 0
      ? { title: `Updated ${times(went)}`, sub: sub(inIt, waits ?? `More may go in by themselves until ${until}.`), stop: night.id, bad: false }
      : { title: `Updates go in by themselves until ${until}`, sub: waits ?? 'JarvisOS updates itself at quiet moments, with no tap. It stops at the first trouble.', stop: night.id, bad: false };
  }
  const why = night.ended?.why ?? 'time', at = finite(night.ended?.at) ? night.ended.at : night.until;
  const bad = why === 'trouble';
  const over = why === 'time' ? null : dayOn(day) ? `They are no longer let in for the night since ${clock(at)}: ${stoppedWhy(why)}. ${STILL_BY_DAY}` : `Since ${clock(at)} they wait for your tap again: ${stoppedWhy(why)}.`;
  if (went.length > 0) return { title: `${now >= night.until ? 'Overnight: updated' : 'Updated'} ${times(went)}`, sub: sub(inIt, over), stop: null, bad };
  if (why === 'time') return { title: 'No update went in overnight', sub: 'None was ready at a quiet moment.', stop: null, bad: false };
  // Turned off again with nothing in it: nothing to tell him.
  if (why === 'owner') return null;
  if (dayOn(day)) return { title: 'Updates are no longer let in for the night', sub: `Since ${clock(at)}: ${stoppedWhy(why)}. ${STILL_BY_DAY}`, stop: null, bad };
  return { title: 'Updates wait for your tap again', sub: `Since ${clock(at)}: ${stoppedWhy(why)}.`, stop: null, bad };
}

// The card's second button, or null: { until, label, note }.
export function letInOffer(p, now) {
  if (!finite(p?.letIn) || !(p.letIn > now)) return null;
  const until = hourOf(p.letIn);
  return { until: p.letIn, label: `Let updates in until ${until}`, note: `Until ${until}, with one Face ID: this and later updates go in by themselves at quiet moments. It stops at the first trouble.` };
}

// What the card says while the yes counts, in place of "tap it when it suits you". Update now is
// named only while it can be tapped.
export const letInWhat = p => `This goes in by itself at a quiet moment, with no tap${typeof p?.timedWaits === 'string' && p.timedWaits ? `. It waits for now: ${p.timedWaits}` : ''}.${p?.canAct === true ? ' Update now puts it in at once.' : ''}`;
export const LET_IN_META = 'goes in by itself tonight';

export const letInDone = until => `Allowed until ${hourOf(until)}. Jarvis is told, and the line at the top of this page turns it off.`;

// ---- Updates go in by themselves, by day (server/lib/updates-day.mjs; the row in Switches) ----

// The card's small line while the day's yes is what it goes by.
export const BY_DAY_META = 'goes in by itself today';
export const DAY_HOW = 'JarvisOS updates itself at quiet moments, with no tap. It stops at the first trouble.';
// True with the night's yes on as well (Ultron's low 7 of 12-25): this line does not know of it.
export const DAY_REST = 'Until then an update waits for your tap, unless you let updates in for the night.';
// Why the day's ended, where it says more than the night's words: an update's trouble is only
// that, and a start that no update explains says what it was (server/lib/updates-day.mjs,
// DAY_END_WHY). A planned fire drill and the Mac starting are no trouble, and not said as one.
// `unsteady`: an update that came back and did not stay up at first; it may be checked clean since.
export const DAY_STOPPED = Object.freeze({
  trouble: 'an update had trouble',
  unsteady: 'an update went in, and JarvisOS then stopped and started once more before the update was checked',
  start: 'JarvisOS stopped and started again with no update under way',
  drill: 'a fire drill took JarvisOS down and brought it back, and every start like that turns this off',
  reboot: 'the Mac mini started up again, and every start like that turns this off'
});
// An update that is due and not in (the server's `held`): since when, and what it waits for. One
// that has waited since an earlier day (it lasted the night) says which.
function heldWords(held, now) {
  if (held === null || typeof held !== 'object' || typeof held.why !== 'string' || !held.why) return null;
  if (held.off === true) return `The last try was called off: ${held.why}. It tries again about every ten minutes.`;
  if (!finite(held.since)) return `An update waits: ${held.why}.`;
  const days = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(held.since).setHours(0, 0, 0, 0)) / 86400e3);
  const on = !(days > 0) ? '' : days === 1 ? ' yesterday' : days < 7 ? ` on ${WEEKDAYS[new Date(held.since).getDay()]}` : ` on ${MONTHS[new Date(held.since).getMonth()]} ${new Date(held.since).getDate()}`;
  return `An update has waited since ${clock(held.since)}${on}: ${held.why}.`;
}
export const DAY_BACK = 'Back on lets them go in by themselves again, with Face ID. Leave off keeps the card.';
export const DAY_BACK_NIGHT = 'Back on lets them go in by day again too, with Face ID. Leave off keeps the card by day.';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const todayOf = went => (went.length === 0 ? null : went.length === 1 ? `1 went in today, at ${clock(went[0].at)}.` : `${went.length} went in today, the last at ${clock(went.at(-1).at)}.`);

// The day's line, from the server's `loops.day` (server/lib/heal-restart.mjs, dayView), or null:
// { title, sub, stop, back, bad }. `stop` is the yes's id while Turn off (or, once something
// stopped it, Leave off) can be tapped; `back` says that Back on is offered. Nothing here turns
// anything on: Back on is the row in Switches, with Face ID (server/lib/switches-routes.mjs).
// `night`: the night's part of the same answer, which may still let updates in.
export function dayLine(day, now, night = null) {
  if (day === null || typeof day !== 'object' || typeof day.id !== 'string') return null;
  const sub = (...parts) => parts.filter(Boolean).join(' ');
  if (day.on === true) {
    const today = todayOf(list(day.went).filter(w => finite(w?.at)));
    const waits = heldWords(day.held, now) ?? (typeof day.waits === 'string' && day.waits ? `The last try was called off: ${day.waits}. It tries again about every ten minutes.` : null);
    // By this page's own clock too: a page that lost the server never goes on saying its hours are on.
    const ahead = finite(day.next) && now < day.next;
    if (day.hours === true && ahead) return { title: `Updates go in by themselves until ${hourOf(day.next)}`, sub: sub(today, waits ?? (today ? null : DAY_HOW)), stop: day.id, back: false, bad: false };
    if (day.hours !== true && ahead) return { title: `Updates go in by themselves again at ${hourOf(day.next)}`, sub: sub(today, DAY_REST), stop: day.id, back: false, bad: false };
    return { title: 'Updates go in by themselves by day', sub: sub(today, 'Outside its hours an update waits for your tap, unless you let updates in for the night.'), stop: day.id, back: false, bad: false };
  }
  const why = day.ended?.why;
  // Turned off by him, or nothing known of an end: nothing to tell him.
  if (typeof why !== 'string' || why === 'owner') return null;
  const at = day.ended.at, said = Object.hasOwn(DAY_STOPPED, why) ? DAY_STOPPED[why] : stoppedWhy(why);
  // A day that is not today is named, and one a week or more back is dated.
  const days = finite(at) ? Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400e3) : null;
  const on = days === null || days <= 0 ? '' : days < 7 ? ` on ${WEEKDAYS[new Date(at).getDay()]}` : ` on ${MONTHS[new Date(at).getMonth()]} ${new Date(at).getDate()}`;
  const head = finite(at) ? `Since ${clock(at)}${on}: ${said}` : `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
  // Alarm colour for what he should look at: an update's trouble, one that did not stay up at
  // first, and a start nobody can explain.
  const bad = why === 'trouble' || why === 'unsteady' || why === 'start';
  if (nightOn(night, now)) return { title: 'Updates no longer go in by themselves by day', sub: `${head}. Until ${hourOf(night.until)} they still do, as you let them in for the night. ${DAY_BACK_NIGHT}`, stop: day.id, back: true, bad };
  return { title: 'Updates wait for your tap again', sub: `${head}. ${DAY_BACK}`, stop: day.id, back: true, bad };
}
// What Back on says once it is done, and Leave off.
export const DAY_BACK_DONE = 'Back on. Jarvis is told, and this line turns it off.';
