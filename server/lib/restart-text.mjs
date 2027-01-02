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
// (lib/updates-yes.mjs). Two more:
//   off with `once`   one that was called off before `going` was told, because the checkout
//            changed under it, by a yes or by a tap. Said once for a commit and a cause (`ref` is
//            made of both), however often it is tried or tapped.
//   held     by a yes only: an update that has waited a while to go in, since when and for what
//            (`tappedAt` is since when). Once for a wait.
// And two for that yes itself, `ref` its id:
//   open     given, and until when: what lands on main goes live by itself while it lasts.
//   shut     over, when and why.
// `day` beside `timed`, or on `open` and `shut`: it was the owner's standing yes to updates by
// day (lib/updates-day.mjs), which has hours and no end of its own. Only the plain true counts.
// And on `shut`, what the other yes still does, as it stands when the line is made: `night`
// beside `day`, until when updates are let in for the night; `byDay` on the night's, that they
// still go in by day. Without one, updates wait for the owner's tap.
import { shortCommit } from './heal.mjs';
import { clockTime } from './chat-socket.mjs';
import { END_WHY } from './updates-yes.mjs';
import { DAY_END_WHY, DAY_FROM_HOUR, DAY_UNTIL_HOUR } from './updates-day.mjs';

export const RESTART_KINDS = Object.freeze(['going', 'off', 'back', 'trouble', 'open', 'shut', 'held']);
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
  'not-known': 'what is open or being sent could not be told',
  upload: 'a photo, a file or a voice note was attached to a message the owner had not sent yet',
  undo: 'an answer of the owner was still inside its Undo'
});
// The same for one by the day's yes, where the words name the timed yes.
const OFF_DAY = Object.freeze({ 'yes-over': "the day's hours were over, or the owner had turned it off" });
// What an update that goes in by a yes has waited for, as it is now.
const HELD = Object.freeze({
  sending: 'something is still being sent',
  release: 'a release is running, or whether one is can not be told',
  'card-open': 'an approval card is open, and the update would take its Allow away',
  trouble: 'the last update needs a look first',
  moved: 'main moved just before it ran, at the last try',
  'git-unreadable': 'the checkout could not be read at the last try',
  'not-main': 'the checkout is not on main',
  'dirty-tree': 'the checkout has changes that are not committed',
  'not-ancestor': 'the checkout does not follow from the commit this server runs',
  'not-pushed': "the checkout has commits that GitHub's main does not have",
  'not-level': "the checkout is not exactly GitHub's main as this Mac last saw it",
  drill: 'a fire drill is under way or announced, or its questions are still open',
  recover: 'Restart Jarvis is running',
  'no-channel': 'your channel is not connected, so you would not hear of it',
  'not-told': 'the line that says it goes down did not reach you in time at the last try',
  'face-id': 'a pairing or a Face ID check is open, and the update would lose it',
  'not-known': 'what is open or being sent can not be told',
  upload: 'a photo, a file or a voice note is attached to a message the owner has not sent yet',
  undo: 'an answer of the owner is inside its Undo',
  'cap-restarts': "the day's updates are used up",
  'cap-timed': "the day's updates that go in by themselves are used up, and the rest are kept for the owner's taps",
  'cap-day': "the day's repairs and updates are used up"
});
// Every reason an update can wait for with words (lib/heal-restart.mjs, timedWaitsWords), for the tests.
export const HELD_WHYS = Object.freeze(Object.keys(HELD));
const hourWords = h => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
const DAY_HOURS = `${hourWords(DAY_FROM_HOUR)} to ${hourWords(DAY_UNTIL_HOUR)}`;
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
  if ((f.kind === 'open' || f.kind === 'shut') && f.day === true) {
    if (!Number.isFinite(at) || at > now || (f.kind === 'shut' && !own(DAY_END_WHY, f.why))) return null;
    return { kind: f.kind, ref: f.ref, at, day: true, from: null, to: null, ...(f.kind === 'shut' ? { why: f.why, ...(Number.isFinite(f.night) && f.night > now ? { night: f.night } : {}) } : {}) };
  }
  if (f.kind === 'open' || f.kind === 'shut') {
    const { until } = f;
    if (!Number.isFinite(at) || at > now || !Number.isFinite(until) || (f.kind === 'open' ? !(until > at) : !own(END_WHY, f.why))) return null;
    return { kind: f.kind, ref: f.ref, at, until, from: null, to: null, ...(f.kind === 'shut' ? { why: f.why, ...(f.byDay === true ? { byDay: true } : {}) } : {}) };
  }
  if (!Number.isFinite(tappedAt) || !Number.isFinite(at) || tappedAt > at || at > now) return null;
  const from = shortCommit(f.from), to = shortCommit(f.to), got = shortCommit(f.got);
  if (from === null || to === null) return null;
  const base = { kind: f.kind, ref: f.ref, tappedAt, at, from, to, got, timed: f.timed === true, ...(f.timed === true && f.day === true ? { day: true } : {}) };
  if (f.kind === 'going') return Number.isFinite(by) && by > at ? { ...base, by } : null;
  if (f.kind === 'off') return own(OFF, f.why) ? { ...base, why: f.why, ...(f.once === true ? { once: true } : {}) } : null;
  if (f.kind === 'held') return f.timed === true && own(HELD, f.why) ? { ...base, why: f.why } : null;
  if (f.kind === 'trouble') return own(TROUBLE, f.why) ? { ...base, why: f.why } : null;
  const n = Number.isSafeInteger(f.page?.behind) && f.page.behind > 0 ? f.page.behind : null;
  return { ...base, page: own(PAGE, f.page?.state) ? f.page.state : 'unknown', pageBehind: n };
}

export function restartText(f, now) {
  const c = checkRestart(f, now);
  if (c === null) return null;
  if (c.kind === 'open' && c.day) return `JarvisOS updates: at ${clockTime(c.at)} the owner turned on, with Face ID, updates that go in by themselves by day, with no tap on each: from ${DAY_HOURS} every day, until he turns it off or the first trouble stops it. In those hours a server change that is on GitHub's main goes in by itself at a quiet moment, a minute or two after it lands, and the JarvisOS server is gone for a few seconds; each commit once. So land only server code whose start you have rehearsed; land nothing in this repo between a line that says the server goes down and the line that says it is back; and start the server by no command of your own while this is on, at any hour, since a start that no update of the card or of this kind explains turns it off until the owner turns it back on. Outside those hours an update waits for the owner's tap, unless he lets updates in for the night. On each line that says the server goes down by this yes, wait until its "by" time and look for the line that says it is back. The page is still yours to build. It approves no commit, push or landing: the usual rules stand.`;
  if (c.kind === 'shut' && c.day) return `JarvisOS updates: since ${clockTime(c.at)} updates no longer go in by themselves by day${c.night === undefined ? ", and wait for the owner's tap again" : ''}: ${DAY_END_WHY[c.why]}.${c.night === undefined ? '' : ` Until ${clockTime(c.night)} they still go in by themselves, as the owner let them in for the night, and only after that wait for his tap.`}${c.why === 'drill' || c.why === 'reboot' ? ' That is as it is meant to be: every start of the server that no update explains turns it off.' : ''}${c.why === 'owner' || c.why === 'trouble' ? '' : c.why === 'unsteady' ? ' Once that update is checked, the owner is sent one push that says so, outside the quiet hours; if the update then needs a look, the page for that is the word he gets.' : ' The owner is sent one push that says so, outside the quiet hours.'} Only the owner turns it back on, with Face ID.`;
  if (c.kind === 'open') return `JarvisOS updates: at ${clockTime(c.at)} the owner let updates in without a tap on each, with Face ID, until ${clockTime(c.until)}. Until then a server change that is on GitHub's main goes in by itself at a quiet moment, a minute or two after it lands, and the JarvisOS server is gone for a few seconds; each commit once, and the first trouble ends it. So land only server code whose start you have rehearsed. The page is still yours to build. It approves no commit, push or landing: the usual rules stand.`;
  if (c.kind === 'shut' && c.byDay) return `JarvisOS updates: since ${clockTime(c.at)} they are no longer let in for the night: ${END_WHY[c.why]}. By day, from ${DAY_HOURS}, they still go in by themselves, by the owner's standing yes; outside those hours they wait for his tap.`;
  if (c.kind === 'shut') return `JarvisOS updates: since ${clockTime(c.at)} they wait for the owner's tap again: ${END_WHY[c.why]}.`;
  const tapped = c.day ? `by the owner's standing yes for the day and no tap, begun at ${clockTime(c.tappedAt)}` : c.timed ? `by the owner's timed yes and no tap, begun at ${clockTime(c.tappedAt)}` : `tapped at ${clockTime(c.tappedAt)}`;
  if (c.kind === 'going') return `JarvisOS update: the JarvisOS server goes down now and comes back on commit ${c.to} (from ${c.from}), ${tapped}${c.timed ? '' : ' on its card'}. A line says when it is back and checked, by ${clockTime(c.by)} at the latest; with none by then, ${c.timed ? 'GET /api/health on this Mac says which commit runs (server.commit), and no answer there means that it did not come back' : 'it did not come back'}.`;
  if (c.kind === 'off') return `JarvisOS update: the update ${tapped} (from ${c.from} to ${c.to}) was called off at the last moment: ${c.day && own(OFF_DAY, c.why) ? OFF_DAY[c.why] : OFF[c.why]}. The server never stopped and still runs commit ${c.from}. While an update is due its card comes back to Needs you.${c.once && !c.timed ? " The owner tapped Update now and it did not go in, and until the checkout is fit again the card's button stays off: find out what changed it, and clear the way if the change is yours. This is said once for this commit and cause, however often he taps." : c.once ? ' The checkout was fit to run a moment before, so something changed it in between: if that was not you, find out what before the next update goes in. It is tried again ten minutes on at the earliest, and this is said once for this commit and cause, however often it happens.' : ''}`;
  if (c.kind === 'held') return `JarvisOS update: an update (from ${c.from} to ${c.to}) has waited since ${clockTime(c.tappedAt)} to go in by ${c.day ? "the owner's standing yes for the day" : "the owner's timed yes"}: ${HELD[c.why]}. Nothing went down, and the server still runs commit ${c.from}. This is said once while it waits; the update's card, and by day the line at the top of the Overview, say what it waits for now.${c.day ? ' The owner gets one push if it has waited an hour, outside the quiet hours.' : ''}`;
  if (c.kind === 'trouble') return `JarvisOS update: the update ${tapped} (from ${c.from} to ${c.to}) needs a look: ${c.timed && own(TROUBLE_TIMED, c.why) ? TROUBLE_TIMED[c.why] : TROUBLE[c.why]}.${c.got === null ? '' : ` It runs commit ${c.got}.`} Seen at ${clockTime(c.at)}.${c.day ? ' Updates by day are stopped until the owner turns them back on: updates wait for a tap.' : c.timed ? ' The timed yes is over: updates wait for a tap.' : ''} No update card is offered until the server has started cleanly again; the JarvisOS log and the Loops panel have the rest.`;
  return `JarvisOS update: the update is in, and the JarvisOS server is back on commit ${c.got ?? c.to} (was ${c.from}), ${tapped}, checked at ${clockTime(c.at)}. ${PAGE[c.page](c.pageBehind)}`;
}
