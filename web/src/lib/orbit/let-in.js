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

// The line, or null: { title, sub, stop, bad }. `stop` is the yes's id while it can be turned off.
export function nightLine(night, now) {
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
  const over = why === 'time' ? null : `Since ${clock(at)} they wait for your tap again: ${stoppedWhy(why)}.`;
  if (went.length > 0) return { title: `${now >= night.until ? 'Overnight: updated' : 'Updated'} ${times(went)}`, sub: sub(inIt, over), stop: null, bad };
  if (why === 'time') return { title: 'No update went in overnight', sub: 'None was ready at a quiet moment.', stop: null, bad: false };
  // Turned off again with nothing in it: nothing to tell him.
  if (why === 'owner') return null;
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
