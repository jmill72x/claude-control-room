// "Tell the device in my hand first" (NEXT §193; server/lib/front.mjs has the rules), the page's
// half: when this page says that it is in use, and what Switches says of it. Plain functions, no
// DOM; checked by web/test/orbit-front.test.js, tied to the page by orbit/inHand.js.
//
// What holds, since a page that says too much keeps a card from another device for a minute:
// - Only his own touch makes a mark, and only while the page is on screen. One goes with the first
//   touch, then at most every EVERY_MS for as long as the last touch is under TOUCH_MS old. A page
//   left open says nothing.
// - Put away (hidden, closed), it says so at once, if it had said that it was in use.
// - While the switch is off the server answers `{ on: false }`, and nothing is asked for REST_MS.
//   The same for a device that is not paired. A tap in Switches here ends the rest at once.
// - While "Check this iPhone" runs it is silent: the check counts anything the page sends.
// - A mark that fails is no matter: with no word from here, every device hears of a card at once.
export const EVERY_MS = 20e3;
export const TOUCH_MS = 120e3;
export const REST_MS = 10 * 60e3;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// The server's answer, checked: null for one that is none.
export function readFront(body) {
  if (!isObject(body) || typeof body.on !== 'boolean') return null;
  if (!body.on) return { on: false };
  return { on: true, first: body.first === true, night: body.night === true, waits: Array.isArray(body.waits) ? body.waits.filter(n => typeof n === 'string' && n !== '') : [] };
}

// `send(body, { last })` posts one mark and resolves to its answer, or throws with `status`; `last`
// is the one that goes as the page is put away. `shown()` is whether the page is on screen,
// `quiet()` whether it must say nothing now.
export function createHand({ send, shown, quiet = () => false, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
  let touchedAt = null;   // his last touch
  let sentAt = null;      // when the last mark went
  let restUntil = -Infinity;
  let up = false;         // a mark went since it was last put away
  let timer = null;
  let turn = 0;           // only the newest mark's answer counts
  let said = null;        // readFront's
  const heard = new Set();
  const put = next => { said = next; for (const fn of heard) fn(); };
  const stop = () => { if (timer !== null) clearTimer(timer); timer = null; };

  function look() {
    stop();
    const t = now();
    // A clock set back must not keep the page silent, nor in use.
    if (touchedAt === null || t < touchedAt || t - touchedAt >= TOUCH_MS || !shown()) { if (said !== null) put(null); return; }
    const wait = Math.max(restUntil - t, sentAt === null || t < sentAt ? 0 : sentAt + EVERY_MS - t);
    if (wait > 0) { timer = setTimer(look, Math.min(wait, EVERY_MS)); return; }
    if (quiet()) { timer = setTimer(look, EVERY_MS); return; }
    mark(t);
    timer = setTimer(look, EVERY_MS);
  }
  function mark(t) {
    sentAt = t;
    up = true;
    turn += 1;
    const mine = turn;
    const rest = next => { restUntil = now() + REST_MS; up = false; put(next); };
    Promise.resolve().then(() => send({ sent: t, ago: t - touchedAt }, { last: false })).then(body => {
      if (mine !== turn) return;
      const answer = readFront(body);
      if (answer === null || !answer.on) rest(answer); else put(answer);
    }, err => {
      if (mine !== turn) return;
      // Refused (not paired, not his, a server from before this): it won't change by asking again.
      if (err?.status >= 400 && err.status < 500) rest(null); else put(null);
    });
  }

  return {
    touched() { touchedAt = now(); if (timer === null || sentAt === null || touchedAt - sentAt >= EVERY_MS) look(); },
    seen: () => look(),
    away() {
      stop();
      turn += 1;
      if (said !== null) put(null);
      if (!up || quiet()) return;
      up = false;
      sentAt = null;
      Promise.resolve(send({ sent: now(), down: true }, { last: true })).catch(() => {});
    },
    // A switch was just changed here: ask afresh.
    again() { restUntil = -Infinity; sentAt = null; look(); },
    get: () => said,
    subscribe(fn) { heard.add(fn); return () => heard.delete(fn); }
  };
}

// ---- what Switches says under the row ----

export const FRONT_ABOUT = 'On: an approval card buzzes the device you are using, and the others a minute later if it is still open. Everything else, and everything at night, goes to all of them at once.';
const and = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// `value` is the row's, `said` the hand's, `device` this device's kind in words. Null while the
// row is off or nothing is known.
export function handLine(value, said, device) {
  if (value !== 'on' || said === null || !said.on) return null;
  if (!said.first) return `This ${device} doesn't count as in your hand now, so no card waits because of it.`;
  if (said.night) return `In your hand now: this ${device}. At night nothing waits: every device hears of a card at once.`;
  if (said.waits.length === 0) return `In your hand now: this ${device}. No other device has to wait for a card.`;
  return `In your hand now: this ${device}. Your ${and(said.waits)} ${said.waits.length === 1 ? 'waits' : 'wait'} one minute for a card.`;
}
