// One run of "Check this iPhone" (device-check.js has the checks and their words): which step it
// is at, what ends it, and what is kept and told of it. The page's side comes in as functions
// (orbit/deviceCheck.js), so web/test/orbit-check-run.test.js can break one off anywhere.
//
//   idle -> walk -> type -> typing -> push -> sending -> sent -> telling -> done
//
// Two steps wait for his tap, because the browser asks for one: a page may open the keyboard, and
// a test notification is worth sending, only when he is there to see it. Anything that ends a run
// early leaves the checks it had not made "not finished", with why; the ones it had made stand. No
// tap for WAIT_MS ends it too: he may have been called away, and the cover lies over the cards
// that wait on him.
//
// The test notification can load the page again (iOS opens its address), so the run is kept on
// this device from before it is sent, and goes on from there. A run the page lost in any other
// step is over: the next load says so, as not finished.
import { EACH, SCREENS, bad, completed, isRef, not, ok, parseRun } from './device-check.js';

export const TYPE_MS = 90e3;
export const PUSH_MS = 120e3;
export const WAIT_MS = 5 * 60e3;
// A run lost with its page is still told, and shown, for this long.
export const LOST_MS = 10 * 60e3;
export const SENT_MS = 15 * 60e3;

// `reporting`: a result is on its way to Jarvis, also once he has closed it.
const IDLE = Object.freeze({ phase: 'idle', screen: null, results: {}, at: null, until: null, sentAt: null, told: null, why: null, refused: null, failed: false, reporting: false });
const each = (screen, make) => Object.fromEntries(EACH.map(c => [`${screen}.${c}`, make()]));

// `page`: what measures (orbit/checkPage.js, orbit/deviceCheck.js).
//   blocked()            why a check can't start now, in words, or null
//   begin(), end()       the guard on what the page may send, on and off
//   screen(key, over)    goes there, waits for it, measures: its seven results
//   alone()              the checks made once, but for the ones below
//   quiet()              whether the page tried to send something meanwhile
//   openBox()            the cursor in the check's own box, inside the tap
//   typed(over, ms)      waits for a letter, measures: type, keyboard, zoom, back; null for none
//   notify()             { can: true }, or { can: false, as } with what the test one then is
// `api`: push() -> { ref }, report(results) -> true when Jarvis has it.
// `keep`: get(), set(run) and drop() of the run under way; last(result) of the last one.
export function createCheckRun({ page, api, keep, now = () => Date.now(), newId, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = id => clearTimeout(id) }) {
  let state = IDLE;
  let mine = 0;       // which run this is: whatever an older one still waits for is dropped
  let latest = 0;     // whose result is the last one kept
  let early = null;   // a test notification tapped before the server's answer named it
  let timer = null;
  const heard = new Set();
  const put = next => { state = { ...state, ...next }; for (const fn of heard) fn(); };
  const saved = stage => keep.set({ run: state.run, stage, at: state.at, results: state.results, ref: state.ref ?? null, until: state.until });
  const add = more => { put({ results: { ...state.results, ...more } }); };
  const running = () => !['idle', 'telling', 'done'].includes(state.phase);

  // The end of a run, however it came: what was not measured is not finished, for `why`.
  async function finish(why = 'stopped') {
    if (!running()) return;
    mine += 1;
    const id = mine;
    clearTimer(timer);
    const measured = Object.keys(state.results).length > 0;
    // One gone on with after a reload has no guard, and leaves him on the screen he opened.
    if (state.guarded) { add({ quiet: page.quiet() }); page.end(); }
    const results = completed(state.results, why);
    put({ phase: 'telling', guarded: false, results, why, until: null, reporting: true });
    keep.drop();
    keep.last({ at: state.at, results, told: false });
    latest = id;
    await tell(id, measured);
  }
  async function tell(id, measured = true) {
    const { run, at, results } = state;
    let told = false;
    // Stopped before it measured anything: nothing to tell.
    if (measured) try { told = await api.report({ run, results }) === true; } catch { told = false; }
    // He may have closed it meanwhile: what is kept of it says so all the same.
    if (told && id === latest) keep.last({ at, results, told: true });
    if (id === mine) put({ phase: 'done', told: measured ? told : null, reporting: false });
    else if (id === latest) put({ reporting: false });
  }
  // He has not tapped: see WAIT_MS above. A new step, or his tap, ends the wait.
  function untapped() {
    clearTimer(timer);
    const id = mine, phase = state.phase, till = now() + WAIT_MS;
    const look = () => {
      if (id !== mine || state.phase !== phase) return;
      if (now() < till) timer = setTimer(look, till - now());
      else finish('slow');
    };
    timer = setTimer(look, WAIT_MS);
  }

  async function start() {
    if (running() || state.phase === 'telling') return;
    const refused = page.blocked();
    // (The last result may still be on its way to Jarvis: a new build waits for that.)
    if (refused !== null) { put({ ...IDLE, refused, reporting: state.reporting }); return; }
    mine += 1;
    const id = mine;
    const over = () => id !== mine;
    put({ ...IDLE, phase: 'walk', run: newId(), at: now(), guarded: true });
    page.begin();
    saved('walk');
    for (const [key] of SCREENS) {
      put({ screen: key });
      let got;
      try { got = await page.screen(key, over); } catch { got = null; }
      if (over()) return;
      add(got ?? each(key, () => not('slow')));
      saved('walk');
    }
    let alone = null;
    try { alone = await page.alone(over); } catch { /* not finished, below */ }
    if (over()) return;
    add(alone ?? {});
    saved('walk');
    put({ phase: 'type', screen: null });
    untapped();
  }

  // The tap itself: the cursor goes into the box before anything waits.
  async function type() {
    if (state.phase !== 'type') return;
    const id = mine;
    const over = () => id !== mine || state.phase !== 'typing';
    put({ phase: 'typing' });
    page.openBox();
    let got = null;
    try { got = await page.typed(over, TYPE_MS); } catch { got = null; }
    if (over()) return;
    typedIs(got ?? Object.fromEntries(['type', 'keyboard', 'zoom', 'back'].map(k => [k, not('slow')])));
  }
  function typedIs(got) {
    add(got);
    saved('walk');
    const n = page.notify();
    if (!n.can) { add({ push: n.as }); finish(); return; }
    put({ phase: 'push' });
    untapped();
  }
  // "It didn't work" while he types: that is a measurement too, his.
  const noLetter = () => { if (state.phase === 'typing') typedIs({ type: bad(), keyboard: not('skipped'), zoom: not('skipped'), back: not('skipped') }); };

  async function push() {
    if (state.phase !== 'push') return;
    const id = mine;
    early = null;
    put({ phase: 'sending', failed: false });
    let ref = null, status = null;
    try { ref = (await api.push())?.ref; } catch (err) { status = err?.status ?? null; }
    if (id !== mine || state.phase !== 'sending') return;
    if (!isRef(ref)) {
      // No answer at all says nothing about notifications: he can try again, or pass it over.
      if (status === null || [429, 502, 503, 504].includes(status)) { put({ phase: 'push', failed: true }); untapped(); return; }
      add({ push: bad(1, 'refused') });
      finish();
      return;
    }
    const at = now();
    // Before the page may go: a page that loads again has no guard to ask.
    if (state.guarded) add({ quiet: page.quiet() });
    put({ phase: 'sent', ref, sentAt: at, until: at + PUSH_MS });
    saved('sent');
    if (!arrived(early)) wait();
  }
  function wait() {
    clearTimer(timer);
    timer = setTimer(late, Math.max(0, state.until - now()));
  }
  // Nobody tapped in time: he may have been called away, so it is not "it did not come".
  function late() {
    if (state.phase !== 'sent') return;
    if (now() < state.until) { wait(); return; }
    add({ push: not('slow') });
    finish();
  }
  // The page is at the address only that notification has. A quick tap can come before the answer
  // that names it: remembered, and looked at when it does.
  function arrived(ref) {
    if (state.phase === 'sending') early = ref;
    if (state.phase !== 'sent' || ref !== state.ref) return false;
    add({ push: ok() });
    finish();
    return true;
  }
  const notHere = w => { if (state.phase === 'sent') { add({ push: bad(1, w) }); finish(); } };

  function pass() {
    if (state.phase === 'type' || state.phase === 'typing') typedIs(Object.fromEntries(['type', 'keyboard', 'zoom', 'back'].map(k => [k, not('skipped')])));
    else if (['push', 'sent'].includes(state.phase)) { add({ push: not('skipped') }); finish(); }
  }

  // The page went out of sight. Only while a notification is on its way is that part of the check.
  const hidden = () => { if (running() && !['sending', 'sent'].includes(state.phase)) finish('hidden'); };

  // The page has just loaded, at `ref` when a test notification opened it.
  function resume(ref = null) {
    if (state.phase !== 'idle') return false;
    const run = parseRun(keep.get());
    if (run === null) { keep.drop(); return false; }
    const age = now() - run.at;
    if (run.stage === 'sent' && age >= 0 && age < SENT_MS) {
      put({ ...IDLE, phase: 'sent', run: run.run, at: run.at, results: run.results, ref: run.ref, sentAt: run.until - PUSH_MS, until: run.until });
      if (!arrived(ref)) { if (now() >= run.until) late(); else wait(); }
      return true;
    }
    if (run.stage === 'walk' && age >= 0 && age < LOST_MS) {
      put({ ...IDLE, phase: 'walk', run: run.run, at: run.at, results: run.results });
      finish('closed');
      return true;
    }
    keep.drop();
    keep.last({ at: run.at, results: completed(run.results, 'closed'), told: false });
    return false;
  }

  return {
    get: () => state,
    subscribe: fn => { heard.add(fn); return () => heard.delete(fn); },
    start, type, noLetter, push, arrived, notHere, pass, hidden, resume, running,
    stop: () => finish('stopped'),
    // Jarvis didn't get it: once more, by his tap.
    again: () => { if (state.phase === 'done' && state.told === false) { put({ phase: 'telling', reporting: true }); tell(mine); } },
    // At once, also while the result is still on its way to Jarvis.
    close: () => { if (['telling', 'done'].includes(state.phase)) { mine += 1; put({ ...IDLE, reporting: state.reporting }); } },
    // Why it can't start here, found out before it was asked to (another tab has one going).
    refuse: refused => { if (state.phase === 'idle') put({ refused }); }
  };
}
