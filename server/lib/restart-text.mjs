// What the lead is told of a tapped restart of this server (loop 3, lib/heal-restart.mjs), in
// fixed words. A tag he reads is data to him, so nothing here can be written by anyone else:
// the fields are two commits (hashes), whole-number times, a count and keys on frozen lists.
// Never a commit's message, a branch, a file, a device's name or a collector's.
// They call it an update, as the owner's page does, and never a restart: that word is for the
// lead himself (NEXT §206).
//
// Four lines, each told once for a tap (`ref`, the tap's one-time id):
//   going    just before launchd is asked to restart it. The one line that can reach him if the
//            server never comes back, so it says by when the next one is due.
//   back     the new process checked itself: on which commit, and whether the page now waits
//            for a build (the restart builds nothing).
//   off      it was called off after `going` was told: the server never stopped.
//   trouble  it needs a look, and why. No restart is offered until the server has started cleanly.
// `timed` on any of them: nobody tapped for it, it was the owner's yes to a night of updates
// (lib/updates-yes.mjs). And two for that yes itself, `ref` its id:
//   open     given, and until when: what lands on main goes live by itself while it lasts.
//   shut     over, when and why.
import { shortCommit } from './heal.mjs';
import { clockTime } from './chat-socket.mjs';
import { END_WHY } from './updates-yes.mjs';

export const RESTART_KINDS = Object.freeze(['going', 'off', 'back', 'trouble', 'open', 'shut']);
const REF = /^[0-9a-f]{16}$/;
// Why it needs a look, by the loop's own keys (heal.mjs, WHY_WORDS), said for him.
const TROUBLE = Object.freeze({
  'wrong-commit': 'it came back on another commit than the one the tap was for',
  'first-pass': 'it came back, but something it reads failed on its first pass that worked before',
  'slow-start': 'it came back, but its first pass did not end in time',
  'not-checked': 'it was not back and checked within 10 minutes of the tap',
  'git-unreadable': "it came back, but its checkout's commit could not be read",
  'heals-off-unchecked': 'it came back, but heals were off, so nothing checked it',
  'not-main': 'it came back on a checkout that is not on main',
  'dirty-tree': 'it came back on a checkout with changes that are not committed',
  'not-ancestor': 'it came back on a checkout that does not follow from the commit it ran before',
  'not-pushed': "it came back on commits that GitHub's main does not have",
  'no-restart': 'launchd said yes, but the same process was still running a minute later, so the update is not in',
  'restart-failed': 'launchd would not do it, so the update is not in and the earlier process still runs',
  'not-self': 'this server is not running as its launchd job, so the update is not in and the earlier process still runs'
});
// The same for an update nobody tapped for, where the words name the tap.
const TROUBLE_TIMED = Object.freeze({
  'wrong-commit': 'it came back on another commit than the one it was for',
  'not-checked': 'it was not back and checked within 10 minutes of its start'
});
// Why one was called off that late.
const OFF = Object.freeze({
  sending: 'something was still being sent',
  release: 'a release was running',
  'card-open': 'an approval card opened, and the update would have taken its Allow away',
  moved: 'main moved before it ran',
  'git-unreadable': 'the checkout could not be read',
  'not-main': 'the checkout is not on main',
  'dirty-tree': 'the checkout has changes that are not committed',
  'not-ancestor': 'the checkout does not follow from the commit this server runs',
  'not-pushed': "the checkout has commits that GitHub's main does not have",
  'heals-off': 'updates by the card were switched off',
  'heals-unready': 'updates by the card stopped working',
  'yes-over': 'the timed yes had ended',
  drill: 'a fire drill is under way or announced',
  recover: 'Restart Jarvis was running',
  'no-channel': "the lead's channel was not connected, so he would not have heard of it",
  'not-told': 'the line that says so did not reach the lead in time, so he might not have watched it come back',
  'face-id': 'a pairing or a Face ID check was open, and the update would have lost it',
  'not-level': "the checkout is not exactly GitHub's main as this Mac last saw it",
  'not-known': 'what is open or being sent could not be told'
});
// The page's build against main (lib/whats-live.mjs), which no restart changes.
const PAGE = Object.freeze({
  current: () => 'The page needs no build.',
  behind: n => `The page waits for a build${n === null ? '' : ` (${n} change${n === 1 ? '' : 's'} on main since the one served)`}.`,
  elsewhere: () => 'The page served was built from files that are not on main.',
  unknown: () => 'Whether the page waits for a build is not known.'
});
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

// The fields a line may carry, each checked, or null for anything that is not one: `tappedAt`
// and `at` times (`at` when it happened), `from`, `to` and `got` full hashes, kept short.
export function checkRestart(f, now) {
  if (f === null || typeof f !== 'object' || !RESTART_KINDS.includes(f.kind) || typeof f.ref !== 'string' || !REF.test(f.ref)) return null;
  const { tappedAt, at, by } = f;
  if (f.kind === 'open' || f.kind === 'shut') {
    const { until } = f;
    if (!Number.isFinite(at) || at > now || !Number.isFinite(until) || (f.kind === 'open' ? !(until > at) : !own(END_WHY, f.why))) return null;
    return { kind: f.kind, ref: f.ref, at, until, from: null, to: null, ...(f.kind === 'shut' ? { why: f.why } : {}) };
  }
  if (!Number.isFinite(tappedAt) || !Number.isFinite(at) || tappedAt > at || at > now) return null;
  const from = shortCommit(f.from), to = shortCommit(f.to), got = shortCommit(f.got);
  if (from === null || to === null) return null;
  const base = { kind: f.kind, ref: f.ref, tappedAt, at, from, to, got, timed: f.timed === true };
  if (f.kind === 'going') return Number.isFinite(by) && by > at ? { ...base, by } : null;
  if (f.kind === 'off') return own(OFF, f.why) ? { ...base, why: f.why } : null;
  if (f.kind === 'trouble') return own(TROUBLE, f.why) ? { ...base, why: f.why } : null;
  const n = Number.isSafeInteger(f.page?.behind) && f.page.behind > 0 ? f.page.behind : null;
  return { ...base, page: own(PAGE, f.page?.state) ? f.page.state : 'unknown', pageBehind: n };
}

export function restartText(f, now) {
  const c = checkRestart(f, now);
  if (c === null) return null;
  if (c.kind === 'open') return `JarvisOS updates: at ${clockTime(c.at)} the owner let updates in without a tap on each, with Face ID, until ${clockTime(c.until)}. Until then a server change that is on GitHub's main goes in by itself at a quiet moment, a minute or two after it lands, and the JarvisOS server is gone for a few seconds; each commit once, and the first trouble ends it. So land only server code whose start you have rehearsed. The page is still yours to build. It approves no commit, push or landing: the usual rules stand.`;
  if (c.kind === 'shut') return `JarvisOS updates: since ${clockTime(c.at)} they wait for the owner's tap again: ${END_WHY[c.why]}.`;
  const tapped = c.timed ? `by the owner's timed yes and no tap, begun at ${clockTime(c.tappedAt)}` : `tapped at ${clockTime(c.tappedAt)}`;
  if (c.kind === 'going') return `JarvisOS update: the JarvisOS server goes down now and comes back on commit ${c.to} (from ${c.from}), ${tapped}${c.timed ? '' : ' on its card'}. A line says when it is back and checked, by ${clockTime(c.by)} at the latest; with none by then, it did not come back.`;
  if (c.kind === 'off') return `JarvisOS update: the update ${tapped} (from ${c.from} to ${c.to}) was called off at the last moment: ${OFF[c.why]}. The server never stopped and still runs commit ${c.from}. While an update is due its card comes back to Needs you.`;
  if (c.kind === 'trouble') return `JarvisOS update: the update ${tapped} (from ${c.from} to ${c.to}) needs a look: ${c.timed && own(TROUBLE_TIMED, c.why) ? TROUBLE_TIMED[c.why] : TROUBLE[c.why]}.${c.got === null ? '' : ` It runs commit ${c.got}.`} Seen at ${clockTime(c.at)}.${c.timed ? ' The timed yes is over: updates wait for a tap.' : ''} No update card is offered until the server has started cleanly again; the JarvisOS log and the Loops panel have the rest.`;
  return `JarvisOS update: the update is in, and the JarvisOS server is back on commit ${c.got ?? c.to} (was ${c.from}), ${tapped}, checked at ${clockTime(c.at)}. ${PAGE[c.page](c.pageBehind)}`;
}
