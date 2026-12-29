// "Always something ready" (single-pane build 46; NEXT §207; server/lib/ready.mjs has the rules):
// the builds that are ready to start, under Up next, with "Yes, build it" and "Not now" on the ones
// that wait on him, and "Plan the next five". Every word is this file's: the server hands over ids,
// names of a plain shape, states and times, and the titles come from the board the page has. Plain
// functions, checked by web/test/orbit-ready.test.js; Ready.jsx draws it and useReady.js reads it.
//
// A yes says that a build may start. It approves no commit, landing, restart, card or release, and
// the page says so beside the button. Who made an entry ready is always said: his own yes, or
// Jarvis's list. Nothing here starts anything.
import { MIN } from './day-times.js';
import { itemName } from './headsup.js';
import { atWords } from './up-next.js';

export const READY_POLL_MS = 60e3;
export const READY_TIMEOUT_MS = 10e3;
export const REST_MS = 10 * MIN;      // after a refusal: not paired, or a server without the list
export const OLD_MS = 5 * MIN;        // what was read longer ago than this is not said
export const SHOWN = 5;               // entries drawn before "Show all"; one that waits on him always is
export const AFTER_TAP_MS = 700;      // how long after a tap's wait the page looks again

export const YES_BUTTON = 'Yes, build it';
// Fewer than this could start: the list ran low (server/lib/ready.mjs, LOW_UNDER; a test holds them together).
export const READY_LOW = 2;
export const NO_BUTTON = 'Not now';
export const UNDO_BUTTON = 'Undo';
export const PLAN_BUTTON = 'Plan the next five';
export const YES_NOTE = 'A yes lets Jarvis start this build, and nothing more. Its commit, landing, restart and every approval card are still asked.';
export const PLAN_NOTE = 'This sends Jarvis your message asking for a plan of the next five builds. It starts nothing.';
export const NOT_SENT = 'That did not go, so nothing was sent. Try again.';
export const OFFLINE_NOTE = 'Jarvis isn’t connected now. He reads it when he is back.';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0 && !Number.isNaN(new Date(v).getTime());
const ITEM = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]{13}-[a-z0-9]{6,12})$/;
const KEY = /^[0-9a-f]{16}$/;
const REPO = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,59}$/;
const STANDS = ['start', 'yes', 'held', 'not-yet'];
const one = (v, list) => (list.includes(v) ? v : 'unknown');
const noted = v => (isObject(v) && time(v.at) ? v : null);
const count = v => (Number.isSafeInteger(v) && v >= 0 && v <= 20 ? v : 0);
const tapIn = (t, whats) => (isObject(t) && whats.includes(t.what) && Number.isFinite(t.left) && t.left >= 0 && t.left <= 60e3 ? { what: t.what, left: t.left } : null);

function entryIn(e) {
  if (!isObject(e) || typeof e.id !== 'string' || !ITEM.test(e.id) || typeof e.key !== 'string' || !KEY.test(e.key) || !STANDS.includes(e.stands)) return null;
  if (typeof e.repo !== 'string' || !REPO.test(e.repo) || typeof e.worktree !== 'string' || !NAME.test(e.worktree) || typeof e.design !== 'string' || !NAME.test(e.design) || !time(e.setAt)) return null;
  const c = isObject(e.checks) ? e.checks : {};
  const lifted = noted(e.lifted);
  return {
    id: e.id, key: e.key, stands: e.stands, repo: e.repo, worktree: e.worktree, design: e.design, setAt: e.setAt,
    after: typeof e.after === 'string' && ITEM.test(e.after) ? e.after : null,
    yes: noted(e.yes) && { at: e.yes.at }, no: noted(e.no) && { at: e.no.at },
    lifted: lifted && { at: lifted.at, no: time(lifted.no) ? lifted.no : null },
    checks: {
      item: one(c.item, ['open', 'done', 'gone']), ask: c.ask === true, worktree: one(c.worktree, ['there', 'missing']), design: one(c.design, ['there', 'missing', 'changed']),
      after: c.after === null || c.after === undefined ? null : one(c.after, ['done', 'waits', 'gone'])
    },
    tap: tapIn(e.tap, ['yes', 'no'])
  };
}

// The server's answer, each part checked: an entry that isn't whole is not shown. Null for no answer.
export function readReady(body) {
  const r = body?.ready;
  if (!isObject(r) || !Array.isArray(r.entries)) return null;
  const entries = r.entries.map(entryIn).filter(Boolean);
  return {
    entries, start: entries.filter(e => e.stands === 'start').length, yes: entries.filter(e => e.stands === 'yes').length,
    used: r.used === true,
    gone: (Array.isArray(r.gone) ? r.gone : []).filter(g => isObject(g) && typeof g.id === 'string' && ITEM.test(g.id) && ['done', 'old'].includes(g.why)).map(g => ({ id: g.id, why: g.why })),
    plan: { tap: tapIn(r.plan?.tap, ['plan']), sentAt: time(r.plan?.sentAt) ? r.plan.sentAt : null, again: time(r.plan?.again) ? r.plan.again : null },
    online: r.online === true, max: count(r.max)
  };
}

const builds = n => `${n} ${n === 1 ? 'build' : 'builds'}`;
// "Ready to start: 4 builds. 2 wait on your yes."
export function headWords(start, yes) {
  const waits = yes === 0 ? '' : ` ${yes} ${yes === 1 ? 'waits' : 'wait'} on your yes.`;
  return `${start === 0 ? 'No build is ready to start.' : `Ready to start: ${builds(start)}.`}${waits}`;
}

// What stands in the way of an entry, in one line, or null. Said for one that counts as ready and,
// beside the buttons, for one that waits on him: he should know it before he says yes.
function inTheWay(e, nameOf) {
  const c = e.checks;
  if (c.item === 'gone') return 'Its board item can’t be found, so it is not offered to Jarvis.';
  if (c.item === 'unknown') return 'The board can’t be read now, so it is not offered to Jarvis.';
  if (e.stands !== 'yes' && e.lifted !== null && e.lifted.no !== null) return 'So it is not offered to Jarvis.';
  if (c.ask) return 'Its board item waits on your answer, so it is not offered to Jarvis.';
  if (c.after === 'waits') return `It comes after “${nameOf(e.after)}”, which is still open.`;
  if (c.after === 'gone') return 'The item it comes after is no longer on the board, so it is not offered to Jarvis.';
  if (c.after === 'unknown') return 'The item it comes after can’t be checked now.';
  if (c.design === 'missing') return 'Its design file is not there, so it is not offered to Jarvis.';
  if (c.design === 'changed') return 'Its design file changed since it was listed, so it is not offered to Jarvis.';
  if (c.design === 'unknown') return 'Its design file can’t be checked now, so it is not offered to Jarvis.';
  return null;
}
const NO_TREE = ' No worktree yet: Jarvis makes it first.';
// A yes is for the design file that was listed. With none there, or another one, the server takes
// no yes, so the page offers none and says why. Null when a yes can be said.
const noYes = e => (e.checks.design === 'missing' ? 'Its design file is not there, so you can’t say yes until Jarvis lists it again.'
  : e.checks.design === 'changed' ? 'Its design file changed since it was listed, so you can’t say yes until Jarvis lists it again.' : null);

// How an entry stands, and by whose word: his yes, or Jarvis's list. Never a rule.
function standWords(e, now, nameOf) {
  if (e.stands === 'held') return 'On hold, by Jarvis’s list.';
  if (e.stands === 'yes') {
    const way = noYes(e) ?? inTheWay(e, nameOf);
    return `Waits on your yes.${e.no !== null ? ` You said Not now ${atWords(e.no.at, now)}.` : ''}${way === null ? (e.checks.worktree === 'missing' ? NO_TREE : '') : ` ${way}`}`;
  }
  const by = e.yes !== null ? `You said yes ${atWords(e.yes.at, now)}.`
    : e.lifted !== null ? `Jarvis marked this ready ${atWords(e.lifted.at, now)}, not you. It had waited on your yes${e.lifted.no !== null ? `, and you had said Not now ${atWords(e.lifted.no, now)}` : ''}.`
      : 'Ready, by Jarvis’s list.';
  if (e.stands === 'not-yet') return `${by} ${inTheWay(e, nameOf) ?? 'Something is in its way.'}`;
  return `${by}${e.checks.worktree === 'missing' ? NO_TREE : ''}`;
}

// What to draw, or null: nothing of it shows on a server that was never fed. `kept` is the desk's
// state, `board` the page's board ({ loaded, todos }), `now` this device's clock.
export function readyView(kept, board, now) {
  const d = kept?.data ?? null;
  if (d === null || !Number.isFinite(kept.readAt) || now - kept.readAt >= OLD_MS || (d.entries.length === 0 && !d.used)) return null;
  const byId = new Map((board?.loaded === true && Array.isArray(board.todos) ? board.todos : []).filter(t => isObject(t)).map(t => [String(t.id), t]));
  const nameOf = id => itemName(id, byId);
  // A tap's wait, by this device's clock from when the answer was read.
  const waiting = t => (t !== null && now < kept.readAt + t.left ? 'wait' : t !== null ? 'going' : null);
  let plain = 0;
  const rows = d.entries.map(e => {
    const pending = waiting(e.tap);
    const asks = e.stands === 'yes' && pending === null;
    if (e.stands !== 'yes') plain += 1;
    return {
      key: e.key, id: e.id, name: nameOf(e.id), where: `${e.repo} · ${e.worktree} · ${e.design}`, words: standWords(e, now, nameOf), tone: e.stands,
      yes: asks && noYes(e) === null, no: asks && e.no === null,
      pending: pending === null ? null : { undo: pending === 'wait', words: pending === 'wait' ? `“${e.tap.what === 'yes' ? YES_BUTTON : NO_BUTTON}” goes to Jarvis in a few seconds.` : 'Sending to Jarvis…' },
      folded: e.stands !== 'yes' && plain > SHOWN
    };
  });
  const gone = d.gone.length === 0 ? null : (() => {
    const done = d.gone.filter(g => g.why === 'done').length, old = d.gone.length - done;
    return `${d.gone.length} left the list in the last day: ${[done > 0 ? `${done} ${done === 1 ? 'is' : 'are'} done` : null, old > 0 ? `${old} had not changed for 14 days` : null].filter(Boolean).join(', ')}.`;
  })();
  const p = d.plan, planWait = waiting(p.tap);
  const asked = p.sentAt !== null && p.again !== null && now < p.again;
  const plan = planWait !== null ? { button: false, undo: planWait === 'wait', words: planWait === 'wait' ? `“${PLAN_BUTTON}” goes to Jarvis in a few seconds.` : 'Sending to Jarvis…' }
    : asked ? { button: false, undo: false, words: `You asked Jarvis for a plan ${atWords(p.sentAt, now)}.` }
      : { button: true, undo: false, words: null };
  return {
    shape: rows.map(r => `${r.key}${r.yes ? 'y' : ''}${r.no ? 'n' : ''}${r.pending?.undo ? 'u' : ''}`).join(' ') + ` ${plan.button ? 'p' : ''}${plan.undo ? 'u' : ''}`,
    head: headWords(d.start, d.yes), rows, folded: rows.filter(r => r.folded).length, gone, plan,
    offline: d.online ? null : OFFLINE_NOTE
  };
}

// What this page keeps of it. `api` has `read()` and `send(body)`, each resolving to the server's
// body or throwing with `status` and `body`.
export function createReadyDesk({ api, onState, now = () => Date.now(), setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = { data: null, readAt: null, busy: false, problem: null };
  let restUntil = -Infinity;
  let turn = 0; // the newest answer counts
  const put = next => { state = { ...state, ...next }; onState(state); };
  // After a tap's wait the server sends it: look again just after, so the row says what came of it.
  const lookAfter = data => {
    const lefts = [...data.entries.map(e => e.tap), data.plan.tap].filter(Boolean).map(t => t.left);
    if (lefts.length > 0) setTimer(() => { load(); }, Math.max(...lefts) + AFTER_TAP_MS);
  };
  const taken = (body, more = {}) => {
    const data = readReady(body);
    if (data === null) return false;
    put({ data, readAt: now(), ...more });
    lookAfter(data);
    return true;
  };
  async function load() {
    const t = now();
    if (state.busy || (t < restUntil && restUntil - t <= REST_MS)) return;
    const mine = ++turn;
    try {
      const body = await api.read();
      if (mine === turn) taken(body);
    } catch (err) {
      if (mine !== turn) return;
      // Refused: asking again soon changes nothing, and nothing of it is known.
      if (err?.status >= 400 && err.status < 500) { restUntil = now() + REST_MS; put({ data: null, readAt: null }); }
    }
  }
  async function send(body) {
    if (state.busy) return;
    turn += 1;
    put({ busy: true, problem: null });
    try {
      const got = await api.send({ ...body, composedAt: now() });
      if (!taken(got, { busy: false, problem: null })) put({ busy: false, problem: NOT_SENT });
    } catch (err) {
      const said = [403, 409, 503].includes(err?.status) && typeof err.body?.error === 'string' ? err.body.error : NOT_SENT;
      if (!taken(err?.body, { busy: false, problem: said })) put({ busy: false, problem: said });
    }
  }
  // Asked at once, whatever a refusal before said (its switch just changed).
  const again = () => { restUntil = -Infinity; return load(); };
  const on = (what, key) => { if (state.data?.entries.some(e => e.key === key)) return send({ do: what, key }); return undefined; };
  return { load, again, yes: key => on('yes', key), no: key => on('no', key), undo: key => on('undo', key), plan: () => send({ do: 'plan' }), undoPlan: () => send({ do: 'undo-plan' }), get: () => state };
}
