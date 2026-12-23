// What the lead is told of a tapped restart of this server (loop 3, lib/heal-restart.mjs), in
// fixed words. A tag he reads is data to him, so nothing here can be written by anyone else:
// the fields are two commits (hashes), whole-number times, a count and keys on frozen lists.
// Never a commit's message, a branch, a file, a device's name or a collector's.
//
// Four lines, each told once for a tap (`ref`, the tap's one-time id):
//   going    just before launchd is asked to restart it. The one line that can reach him if the
//            server never comes back, so it says by when the next one is due.
//   back     the new process checked itself: on which commit, and whether the page now waits
//            for a build (the restart builds nothing).
//   off      it was called off after `going` was told: the server never stopped.
//   trouble  it needs a look, and why. No restart is offered until the server has started cleanly.
import { shortCommit } from './heal.mjs';
import { clockTime } from './chat-socket.mjs';

export const RESTART_KINDS = Object.freeze(['going', 'off', 'back', 'trouble']);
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
  'no-restart': 'launchd said yes, but the same process was still running a minute later',
  'restart-failed': 'launchd would not restart it, so the earlier process still runs',
  'not-self': "this server is not running as its launchd job, so it can't restart itself"
});
// Why one was called off that late.
const OFF = Object.freeze({
  sending: 'something was still being sent',
  'card-open': 'an approval card opened, and a restart would have taken its Allow away',
  moved: 'main moved before it ran',
  'git-unreadable': 'the checkout could not be read',
  'not-main': 'the checkout is not on main',
  'dirty-tree': 'the checkout has changes that are not committed',
  'not-ancestor': 'the checkout does not follow from the commit this server runs',
  'not-pushed': "the checkout has commits that GitHub's main does not have",
  'heals-off': 'restarts by the card were switched off',
  'heals-unready': 'restarts by the card stopped working'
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
  if (!Number.isFinite(tappedAt) || !Number.isFinite(at) || tappedAt > at || at > now) return null;
  const from = shortCommit(f.from), to = shortCommit(f.to), got = shortCommit(f.got);
  if (from === null || to === null) return null;
  const base = { kind: f.kind, ref: f.ref, tappedAt, at, from, to, got };
  if (f.kind === 'going') return Number.isFinite(by) && by > at ? { ...base, by } : null;
  if (f.kind === 'off') return own(OFF, f.why) ? { ...base, why: f.why } : null;
  if (f.kind === 'trouble') return own(TROUBLE, f.why) ? { ...base, why: f.why } : null;
  const n = Number.isSafeInteger(f.page?.behind) && f.page.behind > 0 ? f.page.behind : null;
  return { ...base, page: own(PAGE, f.page?.state) ? f.page.state : 'unknown', pageBehind: n };
}

export function restartText(f, now) {
  const c = checkRestart(f, now);
  if (c === null) return null;
  const tapped = `tapped at ${clockTime(c.tappedAt)}`;
  if (c.kind === 'going') return `Server restart: the JarvisOS server is being restarted now onto commit ${c.to} (from ${c.from}), ${tapped} on its card. A line says when it is back and checked, by ${clockTime(c.by)} at the latest; with none by then, it did not come back.`;
  if (c.kind === 'off') return `Server restart: the restart ${tapped} (from ${c.from} onto ${c.to}) was called off at the last moment: ${OFF[c.why]}. The server never stopped and still runs commit ${c.from}. While an update is due its card comes back to Needs you.`;
  if (c.kind === 'trouble') return `Server restart: the restart ${tapped} (from ${c.from} onto ${c.to}) needs a look: ${TROUBLE[c.why]}.${c.got === null ? '' : ` It runs commit ${c.got}.`} Seen at ${clockTime(c.at)}. No restart card is offered until the server has started cleanly again; the JarvisOS log and the Loops panel have the rest.`;
  return `Server restart: the JarvisOS server is back on commit ${c.got ?? c.to} (was ${c.from}), ${tapped}, checked at ${clockTime(c.at)}. ${PAGE[c.page](c.pageBehind)}`;
}
