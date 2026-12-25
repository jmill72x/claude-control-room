// An approval card at night with nobody at JarvisOS (docs/next/2026-12-25-a-night-card-does-not-wait.md, which
// holds the contract with the channel). The channel refuses a card that nobody answers after its
// limit (lib/refused-cards.mjs). At night, with no device in use, it may do so after a shorter one,
// so that the work doesn't stand still each time. This says whether nobody is here; the channel
// does the refusing.
//
// What holds:
// - It can only make a card refuse itself sooner. Nothing here answers a card or lengthens a wait.
// - It rests on this server's clock and its own record of the paired devices, and on nothing that a
//   page, a message or the channel says.
// - Any doubt is "somebody may be here", and the card keeps the ordinary limit.
import { AWAKE_MS } from './approval-wait.mjs';

const MIN = 60e3;

// The hours, by this server's local time. (Not the quiet hours of lib/events.mjs, which begin at 22:00.)
export const NIGHT_FROM_HOUR = 23;
export const NIGHT_UNTIL_HOUR = 7;
export const isCardNight = at => {
  const h = new Date(at).getHours();
  return h >= NIGHT_FROM_HOUR || h < NIGHT_UNTIL_HOUR;
};

// The channel's second number, from its hello: `awayHoldMs`, in ms, whole minutes from 2 to 15. Null for
// none, for anything else, while the channel refuses no card at all (`refuses`, cardLimit's), and
// for one that is not under that limit: the smaller of the two always wins.
export const AWAY_MIN_MS = 2 * MIN;
export const AWAY_MAX_MS = 15 * MIN;
export function awayLimit(holdMs, refuses) {
  if (!Number.isSafeInteger(refuses) || !Number.isSafeInteger(holdMs)) return null;
  if (holdMs < AWAY_MIN_MS || holdMs > AWAY_MAX_MS || holdMs % MIN !== 0) return null;
  return holdMs < refuses ? holdMs : null;
}

// A card may be short only when it reaches this server at once: one that was held up has used some
// of its two minutes already, and its time might be over before a page could draw it.
export const FRESH_MS = 10e3;

// How long no device may have been in use. A device's `lastSeenAt` moves at most once a minute
// (lib/chat-devices.mjs), so the record can be that much older than the use: the minute is added.
export const SEEN_STEP_MS = MIN;
export const UNSEEN_MS = AWAKE_MS + SEEN_STEP_MS;
// The two clocks may drift apart by this much between two looks. More is a clock that was set.
export const CLOCK_STEP_MS = 5e3;

// `devices()` is the paired devices' list ([{ id, lastSeenAt, push, revokedAt }]) and `lastStream(id)`
// the chat routes' ('open', when its last stream closed, or null). As with the night's reminders
// (lib/approval-wait.mjs, ownerSeen) only a device that takes notifications counts, so a page left
// open on the Mac mini never reads as somebody. Unlike there, a part that fails, a time that can't
// be read and no such device at all are doubts, and the answer is false. So is a device that the
// owner counts as his phone (`counted()`: Count this iPhone, or config's push.countedDevices) and that takes no
// notifications now: they can end by themselves (chat-devices.mjs, dropPush), and he may be on it.
//
// What was seen before this server started is only partly on file (when a stream closed is not), and
// the times on file mean nothing across a clock that was set. So `nobodyHere` is false until
// UNSEEN_MS have passed, on a clock that nobody sets, since the start and since the wall clock last
// jumped. `look` compares the two clocks; server.mjs calls it each minute, and every question does. It logs
// a jump only while the channel offers the shorter limit (`offered()`): without it nothing depends on it.
export function createNightCard({ devices, lastStream, counted = () => [], offered = () => true, now = () => Date.now(), mono = () => performance.now(), log = () => {} }) {
  let base = { wall: now(), mono: mono() };
  let steadySince = base.mono;
  function look() {
    const next = { wall: now(), mono: mono() };
    // (Written so that a reading that is no number counts as a jump.)
    if (!(Math.abs((next.wall - base.wall) - (next.mono - base.mono)) <= CLOCK_STEP_MS)) {
      steadySince = next.mono;
      if (offered()) log(`chat: the clock was set, so for ${UNSEEN_MS / MIN} min no card is taken for one that nobody is here for`);
    }
    base = next;
    return next;
  }
  function nobodyHere() {
    try {
      const { wall, mono: at } = look();
      if (!isCardNight(wall)) return false;
      if (!(at - steadySince >= UNSEEN_MS)) return false;
      const paired = devices().filter(d => !d.revokedAt);
      const his = [...counted()];
      if (paired.some(d => d.push !== true && his.includes(d.id))) return false;
      const takers = paired.filter(d => d.push === true);
      if (takers.length === 0) return false;
      return takers.every(d => {
        const stream = lastStream(d.id);
        if (stream === 'open') return false;
        // A time ahead of the clock fails here too: it is under UNSEEN_MS ago.
        return (stream === null ? [d.lastSeenAt] : [d.lastSeenAt, stream]).every(t => Number.isFinite(t) && wall - t >= UNSEEN_MS);
      });
    } catch { return false; }
  }
  return { look, nobodyHere };
}
