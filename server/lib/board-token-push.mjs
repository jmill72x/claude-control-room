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
//   the feed's record whole, as for every other alert. A post the poster kept in the feed
//   because Discord is switched off has done just that, so it ends the half (`kept`, board
//   30c7d80c); tried again, each try would put one more copy in the Feed.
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
// had. Once every half is done, the last record is written and the marker goes, in one
// step of the token's queue (`settled`, board-token.mjs's `dropOff`; Ultron's 12-17 T1).
// A marker found with every half over and how each ended kept (below) is a push that was
// over (a stop between that step's two file calls, a removal that failed, or a run from
// before T1, whose removal came with the look after): taken, said in one line, nothing
// sent, and the marker goes. A marker found with nothing left to try but
// some half's end not known (the last run stopped after the last tries, before their
// answers were kept; Ultron's 12-17 B1) is not taken back: the start tells the removal anew and pushes it
// whole, marked `again` on the marker, and a second such marker is told but not pushed
// (its log line says how each half of that last push ended, from the marker: below).
// So a server that restarts over and over (a crash loop) sends each half of a removal's
// push at most BOARD_OFF_TRIES times in all, or twice that when its restarts land between
// a spell's last tries and the marker's removal. The bound is per removal, not per file: a
// token put back and removed again is another removal, with a bound of its own. The `again` mark belongs to the removal it was set
// for: a later removal that joins the spell (the token was put back and removed again
// while the push was owed) takes it off, and the marker is rewritten at once, so that
// removal can be pushed anew once in its turn (Ultron's 12-17 low 1 on board 95bd0117).
// How each half ended is on the marker too (`end`, once the half is done, written with
// the marker's removal by the pass that settles the spell as well; low 2): 'sent' (ntfy
// or #pepper took it, or one device did), 'maybe' (#pepper only: its poster failed after
// the request was out, so the post may have gone and is not sent again; Ultron's 12-17 T2),
// 'kept' (#pepper only: the post is in the Feed, and Discord is switched off),
// 'none' (nothing to try: no ntfy topic, the chat's push off or no device to push to),
// 'gave-up' (every try failed) or 'cut-off' (its tries used up, the last one cut off by a
// stop before its answer was kept, so whether it went is not known). A server from before
// 'maybe' (or 'kept') reads a marker that holds it as not one of its records, and pushes that
// removal whole, as new (carriedHalves turns down an end it does not know). A marker
// written before `end` existed is still read; its done halves' ends are then not known,
// and the lines say so. Not covered: a state folder that can't be written.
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
  feed: { sent: '#pepper sent', maybe: '#pepper sent (answer not seen)', kept: '#pepper kept in the Feed (Discord is switched off)', none: '#pepper not set up', gaveUp: '#pepper not sent' }
});
// How a done half ended (above, and the marker's `end`), in a line's words. Every half
// has the first four; 'maybe' and 'kept' are #pepper's alone (BOARD_PUSH_HALF_ENDS).
export const BOARD_PUSH_ENDS = Object.freeze(['sent', 'none', 'gave-up', 'cut-off', 'maybe', 'kept']);
const LABEL = Object.freeze({ ntfy: 'ntfy', devices: 'devices', feed: '#pepper' });
const CUT_OFF = name => `${LABEL[name]} last try cut off by a stop (whether it went is not known)`;
const ENDED = Object.freeze({
  ntfy: Object.freeze({ sent: 'ntfy sent', none: 'ntfy not set up', 'gave-up': 'ntfy not sent (tries used up)', 'cut-off': CUT_OFF('ntfy') }),
  devices: Object.freeze({ sent: 'devices reached', none: 'no device to push to', 'gave-up': 'devices not reached (tries used up)', 'cut-off': CUT_OFF('devices') }),
  feed: Object.freeze({ sent: '#pepper sent', maybe: SAID.feed.maybe, kept: SAID.feed.kept, none: '#pepper not set up', 'gave-up': '#pepper not sent (tries used up)', 'cut-off': CUT_OFF('feed') })
});
export const BOARD_PUSH_HALF_ENDS = Object.freeze(Object.fromEntries(Object.entries(ENDED).map(([name, ends]) => [name, Object.freeze(Object.keys(ends))])));
// Whether `end` is one this half can have ended with (a string the half's own list holds).
const endOf = (name, end) => typeof end === 'string' && BOARD_PUSH_HALF_ENDS[name].includes(end);
// A half the marker holds as done with no `end` (written before it existed).
const endedUnknown = name => `${LABEL[name]} settled (whether it was sent is not recorded)`;
// A half done before a restart, in the resumed spell's line.
const EARLIER = (name, end) => (endOf(name, end) ? `${ENDED[name][end]} before a restart` : `${LABEL[name]} settled before a restart`);
const WHAT_WENT = Object.freeze({ off: 'removal', changed: 'change' });
export const boardPushCappedLine = (kind, daily) => `board: a ${WHAT_WENT[kind] ?? 'removal'} of the write token was not pushed to the phone: ${daily} went in the last 24 hours`;
export const boardOffCappedLine = daily => boardPushCappedLine('off', daily);
export const boardPushedLine = (kind, said) => `board: the write token's ${WHAT_WENT[kind] ?? 'removal'} was pushed: ${said.join(', ')}`;
export const BOARD_OFF_RESUMED_LINE = "board: a removal's push of the write token was still owed when the last run stopped: the halves not yet done go now";
// A record whose halves are all over, each with its end (resume, below).
export const boardOffOverLine = halves => `board: a removal's push of the write token was over when the last run stopped, before its marker went (${HALVES.map(name => ENDED[name][halves[name].end]).join(', ')}): nothing is sent again`;
// `halves` is the spent record's (carriedHalves): a half not done there had its tries
// used up, the last one cut off before its answer was kept.
export const boardOffSpentLine = halves => {
  const ended = HALVES.map(name => {
    const h = halves?.[name];
    const end = h?.done === false ? 'cut-off' : h?.end;
    return endOf(name, end) ? ENDED[name][end] : endedUnknown(name);
  });
  return `board: a removal of the write token was not pushed again: its tries were used up before a restart, twice. How its last push ended: ${ended.join('; ')}`;
};

// A removal's halves as the marker holds them: `{ ntfy: { done, tries, end }, devices:
// {...}, feed: {...} }`, each `done` a boolean, `tries` a whole number from 0 to `tries`,
// and `end` one of that half's BOARD_PUSH_HALF_ENDS on a done half, or left out (a half
// not done, or a marker written before `end` existed). Anything else is null (not one of
// ours: the removal is then pushed whole, as new).
export function carriedHalves(record, tries = BOARD_OFF_TRIES) {
  if (record === null || typeof record !== 'object' || Array.isArray(record)) return null;
  const out = {};
  for (const name of HALVES) {
    const h = record[name];
    if (h === null || typeof h !== 'object' || typeof h.done !== 'boolean' || !Number.isInteger(h.tries) || h.tries < 0 || h.tries > tries) return null;
    if (h.end !== undefined && !(h.done === true && endOf(name, h.end))) return null;
    out[name] = { done: h.done, tries: h.tries, ...(h.end !== undefined ? { end: h.end } : {}) };
  }
  return out;
}

// `ntfy(kind)` posts the ntfy half and resolves to publish's `{ sent, reason }`; `feed(kind)`
// the #pepper half (sendFeedAlert's `{ sent, maybe, kept }`). `ready(devices)` hands over the
// devices' half: a function of the kind resolving to `{ tried, reached }`, or null when the
// chat or its push is off. Any of them may throw: that is a failed try. `kind` is 'off' or
// 'changed', the only thing a half is given. `save(record)` keeps a removal's halves on
// the marker (above; it may fail: the push goes on), and `settled(record)` is told when a
// removal's spell is over, with its last record, so the marker can keep it and go in one
// step (T1; waited for, and what it throws is dropped). `note(what)` resolves to `{ status }`:
// 'owed' (a new spell), 'joined' (one of its kind is still owed), 'capped', 'spent' (a
// removal told anew whose push already went again: above), or 'ignored' (not one of the
// four words). It takes the spell at once, before it resolves, so `owed()` is true as soon
// as it returns. `resume(record)` takes a removal's spell back from the marker at a start:
// true when the record is one of ours, no removal is owed already, and a half in it is
// left to try or every half is over with its end kept (then nothing is sent). The record is `{ ntfy, devices, feed }` (carriedHalves), with `again: true` on
// a spell pushed anew. A removal that joins a spell marked `again` takes the mark off and
// saves the record at once (above).
export function createBoardOffPush({
  ntfy, feed, clock = () => Date.now(), log = console.log,
  daily = BOARD_OFF_DAILY, retryMs = BOARD_OFF_RETRY_MS, tries = BOARD_OFF_TRIES,
  save = null, settled = null
}) {
  let devices; // undefined until ready(): the devices' half waits for it
  // kind -> null, or { halves: { name: { done, end, said, tries, nextAt } }, again? }
  const spells = { off: null, changed: null };
  // Set by resume() when it turns down a marker's spent record, for the removal the start
  // then tells: `{ as, halves }`, `as` 'again' (push it whole, marked `again`) or 'spent'
  // (it was already pushed again: not pushed, and its line says how each half of `halves`
  // ended). The next removal heard takes it.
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
      if (r?.sent === true) return { done: true, end: 'sent', said: SAID.ntfy.sent };
      if (r?.reason === 'no topic configured') return { done: true, end: 'none', said: SAID.ntfy.none };
      return { done: false, said: SAID.ntfy.gaveUp };
    }
    if (name === 'feed') {
      const r = await feed(kind);
      if (r?.sent === true) return { done: true, end: 'sent', said: SAID.feed.sent };
      // The poster failed after its request was out: the post may have gone. Not tried
      // again (a retry could post it twice), and its own end, never 'sent' (T2).
      if (r?.maybe === true) return { done: true, end: 'maybe', said: SAID.feed.maybe };
      // Switched off, so the poster kept it in the Feed: that is the record, and the half is
      // over. Its own end, never 'sent': the phone is ntfy's and the devices' to reach.
      if (r?.kept === true) return { done: true, end: 'kept', said: SAID.feed.kept };
      return { done: false, said: SAID.feed.gaveUp };
    }
    if (devices === null) return { done: true, end: 'none', said: devicesSaid(null) };
    const r = await devices(kind);
    const tried = Number.isInteger(r?.tried) ? r.tried : 0;
    const reached = Number.isInteger(r?.reached) ? r.reached : 0;
    if (reached > 0) return { done: true, end: 'sent', said: devicesSaid({ tried, reached }) };
    return { done: tried === 0, ...(tried === 0 ? { end: 'none' } : {}), said: devicesSaid({ tried, reached }) };
  }
  const failedSaid = name => (name === 'devices' ? 'devices failed' : SAID[name].gaveUp);

  // A removal's halves to the marker. Its failure is board-token.mjs's to log.
  const half = (name, h) => ({ done: h.done, tries: h.tries, ...(h.done && endOf(name, h.end) ? { end: h.end } : {}) });
  const record = spell => ({
    ...Object.fromEntries(HALVES.map(name => [name, half(name, spell.halves[name])])),
    ...(spell.again === true ? { again: true } : {})
  });
  async function keep(kind, spell) {
    if (kind !== 'off' || typeof save !== 'function') return;
    try { await save(record(spell)); } catch { /* the push goes on */ }
  }
  // A removal's spell is over: its last record, for the marker to keep and go with in one
  // step (T1). Waited for, as a save is, so the pass ends with the marker gone.
  async function tellSettled(spell) {
    try { if (typeof settled === 'function') await settled(record(spell)); } catch { /* the marker's own trouble */ }
  }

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
        if (results[i].done) {
          h.done = true;
          h.end = results[i].end;
        } else if (h.tries >= tries) {
          h.done = true;
          h.end = 'gave-up';
        } else {
          h.nextAt = now + retryMs;
        }
      });
    }
    // What the tries came to is on the marker too (low 2). The pass that settles a removal
    // hands its record to `settled` instead, which writes it and removes the marker in one
    // step of the token's queue (Ultron's 12-17 T1): a save here and a removal at a later
    // look left a gap in which a stop kept a marker that said the push was over.
    const over = HALVES.every(name => spell.halves[name].done);
    if (due.length > 0 && !over) await keep(kind, spell);
    if (over) {
      log(boardPushedLine(kind, HALVES.map(name => spell.halves[name].said ?? EARLIER(name, spell.halves[name].end))));
      spells[kind] = null;
      if (kind === 'off') await tellSettled(spell);
    }
  }
  const pass = () => serial(() => Promise.all(KINDS.map(passKind)).then(() => {}));

  const fresh = now => ({ halves: Object.fromEntries(HALVES.map(name => [name, { done: false, end: null, said: null, tries: 0, nextAt: now }])) });

  function note(what) {
    // (a Map's own match: an object that prints as a word is not one.)
    const kind = typeof what === 'string' ? KIND_OF.get(what) : undefined;
    if (kind === undefined) return Promise.resolve({ status: 'ignored' });
    if (spells[kind] !== null) {
      // A removal heard while one is owed is a later one: board-token.mjs tells a removal
      // only after a look saw the token on, so it was put back and removed again. (Its one
      // other way, a start that found the file still there beside the last run's marker,
      // usable or not, and then saw it gone, tells a removal no look saw on; but that comes
      // first in its run, before any spell there could be owed, so it never joins one.) The
      // `again` mark was the first removal's: it comes off, and the marker is rewritten at
      // once, so a restart that then finds the spell spent pushes this removal anew once
      // rather than telling it unpushed (Ultron's 12-17 low 1 on board 95bd0117). That
      // write lands after any older one still waiting in the token's queue.
      if (kind === 'off' && spells.off.again === true) {
        delete spells.off.again;
        void keep('off', spells.off);
      }
      return Promise.resolve({ status: 'joined' });
    }
    // A removal told anew after resume() turned down a spent record: pushed whole once
    // (marked `again` on the marker), and not a second time, so a crash loop still
    // sends each half of this removal's push at most twice BOARD_OFF_TRIES times in all.
    const renewed = kind === 'off' ? renewal : null;
    if (kind === 'off') renewal = null;
    if (renewed?.as === 'spent') {
      log(boardOffSpentLine(renewed.halves));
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
    if (renewed?.as === 'again') spells[kind].again = true;
    pass().catch(() => {});
    return Promise.resolve({ status: 'owed' });
  }

  function resume(carried) {
    const halves = carriedHalves(carried, tries);
    if (halves === null || spells.off !== null) return false;
    // Every half over, each with its end kept: the push was over, and only the marker's
    // removal was cut off or failed (the last record goes with it, in one step: low 2, T1;
    // a run from before T1 removed it at the look after).
    // Taken, so the start tells nothing anew; one line says how it ended, nothing is sent,
    // and the start's own look, with nothing owed, removes the marker.
    if (HALVES.every(name => halves[name].done && endOf(name, halves[name].end))) {
      log(boardOffOverLine(halves));
      return true;
    }
    // Nothing left to try (every half done, or its tries used), and some half's end not
    // known: the last run stopped between the spell's last tries and the save of their
    // answers (or wrote the marker before `end` existed). Taking it would log a push that
    // may never have landed and tell the lead nothing, so it is not taken: the start tells
    // the removal anew, pushed whole, once (Ultron's 12-17 B1).
    if (HALVES.every(name => halves[name].done || halves[name].tries >= tries)) {
      renewal = { as: carried.again === true ? 'spent' : 'again', halves };
      return false;
    }
    const now = clock();
    // A half whose tries were all used, the last cut off before its answer was kept, is
    // given up, and said so; one done before is not tried again, and its line says how it
    // ended when the marker kept that.
    const carry = name => {
      const h = halves[name];
      const spent = !h.done && h.tries >= tries;
      if (spent) return { done: true, end: 'cut-off', said: ENDED[name]['cut-off'], tries: h.tries, nextAt: now };
      return { done: h.done, end: h.end ?? null, said: h.done ? EARLIER(name, h.end) : null, tries: h.tries, nextAt: now };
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
