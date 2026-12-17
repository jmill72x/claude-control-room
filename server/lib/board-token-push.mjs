// The board write token's removal, and its change, pushed to the owner's phone (board
// a56680f6, Ultron's 12-17 M1 on §120, which replaces his 12-15 L7; the change since board
// 53607d86, his 12-17 L6 on §121).
//
// Removing the token file is how the token is switched off (README, "The board's write
// token"), and it stays that: nothing here keeps writes closed. But a removal used to be
// told only to the lead, as the `board-token-off` event (lib/events.mjs), and the lead and
// the agents under him are who the token guards against. So each spell of the token being
// off also goes to the owner's phone, once, in fixed words. Only the owner removes the
// file, so every such push is either his own rollback or an alarm. The same holds for a
// token file replaced or written (L6): whoever wrote it can write the board, and only the
// owner should; so a change is a push of its own, in its own fixed words.
//
// Two kinds of spell, each from lib/board-token.mjs's words for it:
// - `off`: `token-off` (a token was on, and its file is now gone) or `token-off-down` (a
//   start found the marker with no file: removed while the server was down).
// - `changed`: `token-changed` (a usable token other than the last one read) or
//   `token-written-down` (a start found another file, or the same one written, where the
//   marker's was).
// board-token.mjs says each once a spell, so one word heard is one push owed. A word heard
// while its kind's last push is still owed adds nothing (`joined`).
//
// The push has three halves, each tracked on its own, so a retry never sends one that
// already went:
// - ntfy: the fixed title (lib/ntfy-note.mjs: NTFY.boardTokenOff, NTFY.boardTokenChanged),
//   so ntfy shows "Board write token removed: details are in JarvisOS.", at high priority.
//   No ntfy topic in the Keychain is nothing to try; a Keychain lookup that failed is a
//   failed try (notify.mjs, lookupTopic; Ultron's 12-17 L5).
// - the paired devices' Web Push (lib/chat-push.mjs, boardTokenOff, boardTokenChanged):
//   the kind's words, urgent. Tried once server.mjs has set the chat's push up (`ready`);
//   with the chat or push off, nothing to try. One device that takes it is the phone
//   reached.
// - #pepper: the kind's words, titled like every alert. Not a way to the phone; it keeps
//   the feed's record whole, as for every other alert.
// A pass tries every half that is due at the same time (L4): a hung ntfy post or a slow
// #pepper poster never holds up the devices' half. Nothing in them comes from a request,
// the file or the marker: the words are constants. No quiet hours, and no kill switch: the
// folder that holds the token also holds the alert switches (events-off, local-alerts-off),
// so whoever could remove the file could make one of those too.
//
// A half that fails is tried again BOARD_OFF_RETRY_MS on, BOARD_OFF_TRIES times in all,
// then given up with the spell's one log line.
//
// Across a restart (Ultron's 12-17 L2 and L3). A removal's push survives one: the token's
// marker stays while its push is owed (board-token.mjs, `holdOff`), and holds what each
// half has done (`save`, written before each try, so a try that a crash or a restart cut
// off still counts). A start that finds that marker with the file still gone resumes the
// spell (`resume`): a half already done is not sent again, and a half keeps the tries it
// had. Once every half is done the marker goes (`settled`). A marker found with nothing
// left to try (the last run stopped after the last tries, before the look that removes
// it; Ultron's 12-17 B1) is not taken back: the start tells the removal anew and pushes it
// whole, marked `again` on the marker, and a second such marker is told but not pushed.
// So a server that restarts over and over (a crash loop) sends each half at most
// BOARD_OFF_TRIES times in all, or twice that when its restarts land between a spell's
// last tries and the marker's removal. Not covered: a state folder that can't be written.
// Then the marker can be neither rewritten nor removed, and each start finds it as it was
// and pushes again (each start also logs that the marker could not be kept). A change's
// push is kept in memory only: the marker is rewritten for the new file in the same look,
// so a restart before it settles loses it (the lead's event and the log line are there
// either way). With a state folder that can't be written, a change's push repeats at each
// start too (B4): the marker still holds the old file, so each start tells
// `token-written-down` again.
//
// The day's cap: at most BOARD_OFF_DAILY spells of each kind are pushed in any 24 hours,
// so a file that flaps can't flood the phone (the log says each one not pushed). It is
// kept in memory, so it holds within one run and starts again at each start; across starts
// it is the marker's count of tries above that bounds a removal's pushes.
import { NTFY } from './ntfy-note.mjs';

export const BOARD_OFF_WHATS = Object.freeze(['token-off', 'token-off-down']);
export const BOARD_CHANGED_WHATS = Object.freeze(['token-changed', 'token-written-down']);
export const BOARD_OFF_WORDS = 'Board write token removed: board writes are open to any program on this machine until a token file is put back. Details are in JarvisOS.';
export const BOARD_CHANGED_WORDS = 'Board write token changed: its file was replaced or written, and whoever wrote it can write the board. Details are in JarvisOS.';
export const BOARD_OFF_NTFY_TITLE = NTFY.boardTokenOff;
export const BOARD_CHANGED_NTFY_TITLE = NTFY.boardTokenChanged;
// Each kind's fixed words and ntfy title, for server.mjs's halves.
export const BOARD_PUSH = Object.freeze({
  off: Object.freeze({ words: BOARD_OFF_WORDS, ntfyTitle: BOARD_OFF_NTFY_TITLE }),
  changed: Object.freeze({ words: BOARD_CHANGED_WORDS, ntfyTitle: BOARD_CHANGED_NTFY_TITLE })
});
export const BOARD_OFF_PRIORITY = 'high';
export const BOARD_OFF_DAILY = 6;
export const BOARD_OFF_RETRY_MS = 15 * 60 * 1000;
export const BOARD_OFF_TRIES = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const KINDS = Object.freeze(['off', 'changed']);
const KIND_OF = new Map([...BOARD_OFF_WHATS.map(w => [w, 'off']), ...BOARD_CHANGED_WHATS.map(w => [w, 'changed'])]);
export const BOARD_PUSH_HALVES = Object.freeze(['ntfy', 'devices', 'feed']);
const HALVES = BOARD_PUSH_HALVES;

// What each half's outcome says in the spell's log line.
const SAID = Object.freeze({
  ntfy: { sent: 'ntfy sent', none: 'ntfy not set up', gaveUp: 'ntfy not sent' },
  feed: { sent: '#pepper sent', none: '#pepper not set up', gaveUp: '#pepper not sent' }
});
const EARLIER = name => `${name === 'feed' ? '#pepper' : name} settled before a restart`;
const WHAT_WENT = Object.freeze({ off: 'removal', changed: 'change' });
export const boardPushCappedLine = (kind, daily) => `board: a ${WHAT_WENT[kind] ?? 'removal'} of the write token was not pushed to the phone: ${daily} went in the last 24 hours`;
export const boardOffCappedLine = daily => boardPushCappedLine('off', daily);
export const boardPushedLine = (kind, said) => `board: the write token's ${WHAT_WENT[kind] ?? 'removal'} was pushed: ${said.join(', ')}`;
export const BOARD_OFF_RESUMED_LINE = "board: a removal's push of the write token was still owed when the last run stopped: the halves not yet done go now";
export const BOARD_OFF_SPENT_LINE = 'board: a removal of the write token was not pushed again: its tries were used up before a restart, twice';

// A removal's halves as the marker holds them: `{ ntfy: { done, tries }, devices: {...},
// feed: {...} }`, each `done` a boolean and `tries` a whole number from 0 to `tries`.
// Anything else is null (not one of ours: the removal is then pushed whole, as new).
export function carriedHalves(record, tries = BOARD_OFF_TRIES) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return null;
  const out = {};
  for (const name of HALVES) {
    const h = record[name];
    if (h === null || typeof h !== 'object' || typeof h.done !== 'boolean' || !Number.isInteger(h.tries) || h.tries < 0 || h.tries > tries) return null;
    out[name] = { done: h.done, tries: h.tries };
  }
  return out;
}

// `ntfy(kind)` posts the ntfy half and resolves to publish's `{ sent, reason }`; `feed(kind)`
// the #pepper half (sendFeedAlert's `{ sent, maybe }`). `ready(devices)` hands over the
// devices' half: a function of the kind resolving to `{ tried, reached }`, or null when the
// chat or its push is off. Any of them may throw: that is a failed try. `kind` is 'off' or
// 'changed', the only thing a half is given. `save(record)` keeps a removal's halves on
// the marker (above; it may fail: the push goes on), and `settled()` is told when a
// removal's spell is over, so the marker can go. `note(what)` resolves to `{ status }`:
// 'owed' (a new spell), 'joined' (one of its kind is still owed), 'capped', 'spent' (a
// removal told anew whose push already went again: above), or 'ignored' (not one of the
// four words). It takes the spell at once, before it resolves, so `owed()` is true as soon
// as it returns. `resume(record)` takes a removal's spell back from the marker at a start:
// true when the record is one of ours, a half in it is left to try, and no removal is owed
// already. The record is `{ ntfy, devices, feed }` (carriedHalves), with `again: true` on
// a spell pushed anew.
export function createBoardOffPush({
  ntfy, feed, clock = () => Date.now(), log = console.log,
  daily = BOARD_OFF_DAILY, retryMs = BOARD_OFF_RETRY_MS, tries = BOARD_OFF_TRIES,
  save = null, settled = null
}) {
  let devices; // undefined until ready(): the devices' half waits for it
  // kind -> null, or { halves: { name: { done, said, tries, nextAt } } }
  const spells = { off: null, changed: null };
  // Set by resume() when it turns down a marker's spent record, for the removal the start
  // then tells: 'again' (push it whole, marked `again`) or 'spent' (it was already pushed
  // again: not pushed). The next removal heard takes it.
  let renewal = null;
  const pushed = { off: [], changed: [] }; // when each spell of the last 24 hours was taken
  let queue = Promise.resolve();
  const serial = fn => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };

  const devicesSaid = r => (r === null ? 'push off' : `${r.reached} of ${r.tried} device${r.tried === 1 ? '' : 's'}`);
  async function tryHalf(kind, name) {
    if (name === 'ntfy') {
      const r = await ntfy(kind);
      if (r?.sent === true) return { done: true, said: SAID.ntfy.sent };
      if (r?.reason === 'no topic configured') return { done: true, said: SAID.ntfy.none };
      return { done: false, said: SAID.ntfy.gaveUp };
    }
    if (name === 'feed') {
      const r = await feed(kind);
      if (r?.sent === true || r?.maybe === true) return { done: true, said: SAID.feed.sent };
      return { done: false, said: SAID.feed.gaveUp };
    }
    if (devices === null) return { done: true, said: devicesSaid(null) };
    const r = await devices(kind);
    const tried = Number.isInteger(r?.tried) ? r.tried : 0;
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    return { done: tried === 0 || reached > 0, said: devicesSaid({ tried, reached }) };
  }
  const failedSaid = name => (name === 'devices' ? 'devices failed' : SAID[name].gaveUp);

  // A removal's halves to the marker. Its failure is board-token.mjs's to log.
  const record = spell => ({
    ...Object.fromEntries(HALVES.map(name => [name, { done: spell.halves[name].done, tries: spell.halves[name].tries }])),
    ...(spell.again === true ? { again: true } : {})
  });
  async function keep(kind, spell) {
    if (kind !== 'off' || typeof save !== 'function') return;
    try { await save(record(spell)); } catch { /* the push goes on */ }
  }
  const tellSettled = () => {
    try { Promise.resolve(typeof settled === 'function' ? settled() : null).catch(() => {}); } catch { /* the marker's own trouble */ }
  };

  // One look at one kind's spell: every half that is due is tried, at the same time. Once
  // every half is done (sent, nothing to try, or its tries used up), the spell's one line
  // is logged.
  async function passKind(kind) {
    const spell = spells[kind];
    if (spell === null) return;
    const now = clock();
    const due = HALVES.filter(name => {
      const h = spell.halves[name];
      return !h.done && now >= h.nextAt && !(name === 'devices' && devices === undefined);
    });
    if (due.length > 0) {
      // A try counts once it is started, and is on the marker before it is made.
      for (const name of due) spell.halves[name].tries += 1;
      await keep(kind, spell);
      const results = await Promise.all(due.map(name => tryHalf(kind, name).catch(() => ({ done: false, said: failedSaid(name) }))));
      due.forEach((name, i) => {
        const h = spell.halves[name];
        h.said = results[i].said;
        if (results[i].done || h.tries >= tries) h.done = true;
        else h.nextAt = now + retryMs;
      });
    }
    if (HALVES.every(name => spell.halves[name].done)) {
      log(boardPushedLine(kind, HALVES.map(name => spell.halves[name].said ?? EARLIER(name))));
      spells[kind] = null;
      if (kind === 'off') tellSettled();
    } else if (due.length > 0) {
      await keep(kind, spell);
    }
  }
  const pass = () => serial(() => Promise.all(KINDS.map(passKind)).then(() => {}));

  const fresh = now => ({ halves: Object.fromEntries(HALVES.map(name => [name, { done: false, said: null, tries: 0, nextAt: now }])) });

  function note(what) {
    // (a Map's own match: an object that prints as a word is not one.)
    const kind = typeof what === 'string' ? KIND_OF.get(what) : undefined;
    if (kind === undefined) return Promise.resolve({ status: 'ignored' });
    if (spells[kind] !== null) return Promise.resolve({ status: 'joined' });
    // A removal told anew after resume() turned down a spent record: pushed whole once
    // (marked `again` on the marker), and not a second time, so a crash loop still
    // sends each half at most twice BOARD_OFF_TRIES times in all.
    const renewed = kind === 'off' ? renewal : null;
    if (kind === 'off') renewal = null;
    if (renewed === 'spent') {
      log(BOARD_OFF_SPENT_LINE);
      return Promise.resolve({ status: 'spent' });
    }
    const now = clock();
    // Only spells within the last day count: older ones go, and so do any ahead of the
    // clock (it stepped back), since their place in the day can't be known.
    const list = pushed[kind];
    while (list.length > 0 && !(now - list[0] < DAY_MS && list[0] <= now)) list.shift();
    if (list.length >= daily) {
      log(boardPushCappedLine(kind, daily));
      return Promise.resolve({ status: 'capped' });
    }
    list.push(now);
    spells[kind] = fresh(now);
    if (renewed === 'again') spells[kind].again = true;
    pass().catch(() => {});
    return Promise.resolve({ status: 'owed' });
  }

  function resume(carried) {
    const halves = carriedHalves(carried, tries);
    if (halves === null || spells.off !== null) return false;
    // Nothing left to try (every half done, or its tries used): the last run stopped
    // between the spell's last tries and the look that removes the marker. Taking it would
    // log a push that may never have landed and tell the lead nothing, so it is not taken:
    // the start tells the removal anew, pushed whole, once (Ultron's 12-17 B1).
    if (HALVES.every(name => halves[name].done || halves[name].tries >= tries)) {
      renewal = carried.again === true ? 'spent' : 'again';
      return false;
    }
    const now = clock();
    // A half whose tries were all used is given up, and said so; one done before is not
    // tried again.
    const carry = name => {
      const h = halves[name];
      const spent = !h.done && h.tries >= tries;
      return { done: h.done || spent, said: spent ? failedSaid(name) : null, tries: h.tries, nextAt: now };
    };
    spells.off = { halves: Object.fromEntries(HALVES.map(name => [name, carry(name)])) };
    if (carried.again === true) spells.off.again = true;
    log(BOARD_OFF_RESUMED_LINE);
    pass().catch(() => {});
    return true;
  }

  // The devices' half, once server.mjs knows whether the chat's push is on.
  function ready(fn) {
    devices = typeof fn === 'function' ? fn : null;
    return pass();
  }

  return { note, resume, pass, ready, owed: (kind = 'off') => spells[kind] != null };
}
