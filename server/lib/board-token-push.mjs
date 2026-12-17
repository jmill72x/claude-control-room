// The board write token's removal, pushed to the owner's phone (board a56680f6; Ultron's
// 12-17 M1 on §120, which replaces his 12-15 L7).
//
// Removing the token file is how the token is switched off (README, "The board's write
// token"), and it stays that: nothing here keeps writes closed, and nothing is kept on
// disk. But a removal used to be told only to the lead, as the `board-token-off` event
// (lib/events.mjs), and the lead and the agents under him are who the token guards
// against. So each spell of the token being off also goes to the owner's phone, once, in
// fixed words. Only the owner removes the file, so every such push is either his own
// rollback or an alarm.
//
// A spell starts with one of lib/board-token.mjs's two words for it: `token-off` (a token
// was on, and its file is now gone) or `token-off-down` (a start found the marker with no
// file: removed while the server was down). board-token.mjs says each once a spell
// (`token-off` again only after a token was on again; `token-off-down` only at a start,
// and never with `token-off` for the same spell), so one word heard is one push owed. A
// word heard while the last spell's push is still owed adds nothing; and at most
// BOARD_OFF_DAILY spells are pushed in any 24 hours, so a file that flaps, or a start
// that keeps finding a marker it can't remove, can't flood the phone (the log says each
// one not pushed).
//
// The push has three halves, each sent once and tracked on its own, so a retry never
// sends one that already went:
// - ntfy: the fixed title NTFY.boardTokenOff (lib/ntfy-note.mjs), so ntfy shows "Board
//   write token removed: details are in JarvisOS.", at high priority. No ntfy topic set is
//   nothing to try.
// - the paired devices' Web Push (lib/chat-push.mjs, boardTokenOff): BOARD_OFF_WORDS,
//   urgent. Tried once server.mjs has set the chat's push up (`ready`); with the chat or
//   push off, nothing to try. One device that takes it is the phone reached.
// - #pepper: BOARD_OFF_WORDS, titled like every alert. Not a way to the phone; it keeps
//   the feed's record whole, as for every other alert.
// Nothing in them comes from a request, the file or the marker: the words are constants.
// No quiet hours, and no kill switch: the folder that holds the token also holds the
// alert switches (events-off, local-alerts-off), so whoever could remove the file could
// make one of those too.
//
// A half that fails is tried again BOARD_OFF_RETRY_MS on, BOARD_OFF_TRIES times in all,
// then given up with the spell's one log line. What is owed lives in memory: a restart
// loses it (the run that saw the removal also removed the marker, so the next start has
// nothing to tell; the lead's event and the log line are there either way).
import { NTFY } from './ntfy-note.mjs';

export const BOARD_OFF_WHATS = Object.freeze(['token-off', 'token-off-down']);
export const BOARD_OFF_WORDS = 'Board write token removed: board writes are open to any program on this machine until a token file is put back. Details are in JarvisOS.';
export const BOARD_OFF_NTFY_TITLE = NTFY.boardTokenOff;
export const BOARD_OFF_PRIORITY = 'high';
export const BOARD_OFF_DAILY = 6;
export const BOARD_OFF_RETRY_MS = 15 * 60 * 1000;
export const BOARD_OFF_TRIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const HALVES = Object.freeze(['ntfy', 'devices', 'feed']);

// What each half's outcome says in the spell's log line.
const SAID = Object.freeze({
  ntfy: { sent: 'ntfy sent', none: 'ntfy not set up', gaveUp: 'ntfy not sent' },
  feed: { sent: '#pepper sent', none: '#pepper not set up', gaveUp: '#pepper not sent' }
});
export const boardOffCappedLine = daily => `board: a removal of the write token was not pushed to the phone: ${daily} went in the last 24 hours`;

// `ntfy()` posts the ntfy half and resolves to publish's `{ sent, reason }`; `feed()` the
// #pepper half (sendFeedAlert's `{ sent, maybe }`). `ready(devices)` hands over the
// devices' half: a function resolving to `{ tried, reached }`, or null when the chat or
// its push is off. Any of them may throw: that is a failed try. `note(what)` resolves to
// `{ status }`: 'owed' (a new spell), 'joined' (one is still owed), 'capped', or
// 'ignored' (not one of BOARD_OFF_WHATS).
export function createBoardOffPush({
  ntfy, feed, clock = () => Date.now(), log = console.log,
  daily = BOARD_OFF_DAILY, retryMs = BOARD_OFF_RETRY_MS, tries = BOARD_OFF_TRIES
}) {
  let devices; // undefined until ready(): the devices' half waits for it
  let spell = null; // { halves: { name: { done, said, tries, nextAt } } }
  const pushed = []; // when each spell of the last 24 hours was taken
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };

  const devicesSaid = r => (r === null ? 'push off' : `${r.reached} of ${r.tried} device${r.tried === 1 ? '' : 's'}`);
  async function tryHalf(name) {
    if (name === 'ntfy') {
      const r = await ntfy();
      if (r?.sent === true) return { done: true, said: SAID.ntfy.sent };
      if (r?.reason === 'no topic configured') return { done: true, said: SAID.ntfy.none };
      return { done: false, said: SAID.ntfy.gaveUp };
    }
    if (name === 'feed') {
      const r = await feed();
      if (r?.sent === true || r?.maybe === true) return { done: true, said: SAID.feed.sent };
      return { done: false, said: SAID.feed.gaveUp };
    }
    if (devices === null) return { done: true, said: devicesSaid(null) };
    const r = await devices();
    const tried = Number.isInteger(r?.tried) ? r.tried : 0;
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    return { done: tried === 0 || reached > 0, said: devicesSaid({ tried, reached }) };
  }

  // One look at what is owed: each half that is due is tried. Once every half is done
  // (sent, nothing to try, or its tries used up), the spell's one line is logged.
  function pass() {
    return serial(async () => {
      if (spell === null) return;
      const now = clock();
      for (const name of HALVES) {
        const h = spell.halves[name];
        if (h.done || now < h.nextAt || (name === 'devices' && devices === undefined)) continue;
        let r;
        try { r = await tryHalf(name); } catch { r = { done: false, said: name === 'devices' ? 'devices failed' : SAID[name].gaveUp }; }
        h.tries += 1;
        h.said = r.said;
        if (r.done || h.tries >= tries) h.done = true;
        else h.nextAt = now + retryMs;
      }
      if (HALVES.every(name => spell.halves[name].done)) {
        log(`board: the write token's removal was pushed: ${HALVES.map(name => spell.halves[name].said).join(', ')}`);
        spell = null;
      }
    });
  }

  function note(what) {
    // (includes is strict: an object that prints as a word is not one.)
    if (!BOARD_OFF_WHATS.includes(what)) return Promise.resolve({ status: 'ignored' });
    return serial(async () => {
      const now = clock();
      if (spell !== null) return { status: 'joined' };
      // Only spells within the last day count: older ones go, and so do any ahead of the
      // clock (it stepped back), since their place in the day can't be known.
      while (pushed.length > 0 && !(now - pushed[0] < DAY_MS && pushed[0] <= now)) pushed.shift();
      if (pushed.length >= daily) {
        log(boardOffCappedLine(daily));
        return { status: 'capped' };
      }
      pushed.push(now);
      spell = { halves: Object.fromEntries(HALVES.map(name => [name, { done: false, said: null, tries: 0, nextAt: now }])) };
      return { status: 'owed' };
    }).then(r => {
      if (r.status === 'owed') pass().catch(() => {});
      return r;
    });
  }

  // The devices' half, once server.mjs knows whether the chat's push is on.
  function ready(fn) {
    devices = typeof fn === 'function' ? fn : null;
    return pass();
  }

  return { note, pass, ready, owed: () => spell !== null };
}
