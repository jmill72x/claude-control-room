// The Loops panel's logic (docs/design/2026-11-12-self-healing-loops.md, §6): the
// server's `loops` view (server/lib/heal-runner.mjs, server/lib/heal-missed.mjs) turned
// into words. The panel itself has no buttons: the T2 cards (loop 2's missed runs and
// loop 3's restart), the only ones that act, sit in Needs you (healCards, below), and the
// kill switch is a file the page can't
// touch. Checked by web/test/orbit-loops.test.js.
import { when } from './health.js';
import { clock } from './page.js';
import { letInOffer, letInWhat, LET_IN_META, BY_DAY_META } from './let-in.js';

export const STEPS = ['detect', 'diagnose', 'act', 'verify'];
const STEP_INDEX = { detected: 0, diagnosing: 1, acting: 2, verifying: 3 };
const list = v => (Array.isArray(v) ? v : []);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

// The status chip: what the runner is doing at all.
export function statusChip(loops) {
  switch (loops?.status) {
    case 'on': return { label: 'Heals on', tone: 'ok' };
    case 'killed': return { label: 'Heals off', tone: 'idle', why: 'the kill switch is on' };
    case 'off': return { label: 'Heals off', tone: 'idle', why: loops.why ?? null };
    default: return { label: 'Not set up', tone: 'idle', why: loops?.why ?? null };
  }
}

// Each step's mark: done, the current one, or still ahead.
export function stepMarks(step) {
  const at = STEP_INDEX[step] ?? 0;
  return STEPS.map((name, i) => ({ name, mark: i < at ? 'done' : i === at ? 'now' : 'ahead' }));
}

const RECENT_TONE = { healed: 'ok', escalated: 'bad', relapsed: 'bad', cleared: 'idle', declined: 'idle', expired: 'idle', acked: 'idle' };
// Outcomes whose why only repeats what was tapped.
const SAID_BY_TAP = new Set(['healed', 'acked', 'declined']);

// An open loop's second line: loop 1's next reading, loop 2's wait for a tap and its
// check of the run a tap started, or loop 3's restart and the new server's check of it.
// A tap is known here only when it is made on the loop's own card: a restart the owner allowed on
// an approval card, or one made in a terminal, shows only once it is done (board 383b8656). So
// the line says where the loop's card is, never that he is waited on.
function openWhen(o, now) {
  if (o.waiting === true) return 'its card is in Needs you';
  if (o.restarting === true) return 'updating now';
  if (o.restarted === true && Number.isFinite(o.checkBy)) return `updated, checked by ${when(o.checkBy, now)}`;
  if (Number.isFinite(o.checkBy)) return `run started, checked by ${when(o.checkBy, now)}`;
  return Number.isFinite(o.nextCheckAt) ? `second reading ${when(o.nextCheckAt, now)}` : 'checking';
}

// Loop 3's closed loops carry the commit it ran and the one it came back on (7 hex).
const SHORT = /^[0-9a-f]{7}$/;
const commits = r => (SHORT.test(r?.from ?? '') && SHORT.test(r?.to ?? '') ? `, ${r.from} → ${r.to}` : '');
// And the collectors whose first run failed after it, by their code names.
const COLLECTOR = /^[A-Za-z][A-Za-z0-9]{0,39}$/;
const failedNames = r => {
  const n = list(r?.failed).filter(x => typeof x === 'string' && COLLECTOR.test(x));
  return n.length ? `; failed: ${n.join(', ')}` : '';
};

// When a quiet mark ends at the latest (the server's `endsBy`, the quiet ceiling: board
// 08469021 and 0b0dcf81): the log's write plus min(max(24 h, 4x its allowance), 7 days).
// It can end sooner (the log is written again, or a re-check fails); at `endsBy` the job
// goes red again, which the server's next pass does, so a moment already past says so.
// A server from before the ceiling sends none, and the line is as it was.
const quietEnds = (endsBy, now) => {
  if (!Number.isFinite(endsBy)) return '';
  return endsBy > now ? `; the quiet ends by ${when(endsBy, now)}` : '; the quiet ends at the next check';
};

// Whether a loop is open: the phone shows the panel above the fold only then.
export const hasOpen = loops => list(loops?.open).length > 0;

// What the panel shows. `null` from a server without the loops (no `loops` at all).
export function loopsView(loops, now) {
  if (!loops || typeof loops !== 'object') return null;
  const open = list(loops.open).map(o => ({
    key: `open-${o.name}-${o.detectedAt}`,
    name: o.name,
    tier: o.tier,
    what: o.classLabel ?? o.class,
    steps: stepMarks(o.step),
    when: openWhen(o, now),
    held: Number.isFinite(o.holdUntil) && o.holdUntil > now ? `alert held until ${when(o.holdUntil, now)}` : null
  }));
  const quiet = list(loops.quiet).map(q => ({
    key: `quiet-${q.name}`,
    name: q.name,
    tier: q.tier,
    line: `quiet, ran clean${Number.isFinite(q.checkedAt) ? ` (checked ${when(q.checkedAt, now)})` : ''}: its log is old${quietEnds(q.endsBy, now)}`
  }));
  const held = list(loops.held).map((h, i) => ({ key: `held-${h.name}-${i}`, name: h.name, line: h.why ? `held: ${h.why}` : 'held' }));
  const recent = list(loops.recent).map((r, i) => ({
    key: `recent-${r.at}-${i}`,
    name: r.name,
    tier: r.tier,
    tone: RECENT_TONE[r.outcome] ?? 'idle',
    mark: r.outcome === 'healed' ? '✓' : RECENT_TONE[r.outcome] === 'bad' ? '✕' : '·',
    line: `${r.classLabel ?? r.class}: ${r.words ?? r.outcome}${commits(r)}${r.why && !SAID_BY_TAP.has(r.outcome) ? ` (${r.why})` : ''}${failedNames(r)}`,
    when: when(r.at, now)
  }));
  const weeks = list(loops.weeks).map(w => ({ key: w.class, label: w.label ?? w.class, counts: list(w.counts) }));
  const healedWeek = list(loops.recent).filter(r => r.outcome === 'healed').length;
  const sub = [
    open.length ? `${plural(open.length, 'loop', 'loops')} open` : 'nothing open',
    quiet.length ? `${quiet.length} quiet` : null,
    `${healedWeek} healed this week`
  ].filter(Boolean).join(' · ');
  return { chip: statusChip(loops), open, quiet, held, recent, weeks, sub, empty: !open.length && !quiet.length && !held.length && !recent.length };
}

// ---- the T2 cards, for Needs you ----

// The buttons' words, in the order the card shows them. Not now is always there.
export const HEAL_ACTIONS = [
  { action: 'rerun-job', label: 'Run it now' },
  { action: 'ack-until-next-run', label: 'Ack until its next run' }
];
// Loop 3's: what he reads is an update, and "Restart Jarvis" is another thing (recover.js; NEXT
// §206). The action's id and class are the server's, and stay.
export const UPDATE_TITLE = 'Update JarvisOS';
export const RESTART_ACTION = { action: 'restart-control-room', label: 'Update now' };
const RESTART_CLASS = 'restart-due';
// After an Update now tap the page waits this long before it reloads: the server is gone
// for a few seconds (it restarts 3 s after its answer).
export const RESTART_RELOAD_MS = 12e3;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayTime = ts => `${WEEKDAYS[new Date(ts).getDay()]} ${clock(ts)}`;
const capital = s => (typeof s === 'string' && s ? s[0].toUpperCase() + s.slice(1) : s);

// One card per proposal (the server's `loops.proposals`): what was missed and why, the
// buttons it offers, and whether they work now. A server from before loop 2 sends none.
export function healCards(loops, now) {
  return list(loops?.proposals).filter(p => typeof p?.id === 'string' && typeof p.name === 'string').map(p => {
    if (p.class === RESTART_CLASS) return restartCard(p, now);
    const offered = HEAL_ACTIONS.filter(a => list(p.actions).includes(a.action));
    const runs = offered.some(a => a.action === 'rerun-job');
    const more = Number.isInteger(p.missedCount) && p.missedCount > 1 ? ` (${p.missedCount - 1} more before it)` : '';
    const what = runs
      ? 'Run it now starts it once, the way launchd would have; the card checks the run within 10 minutes. Ack until its next run keeps its alert quiet until then. Not now leaves it as it is.'
      : "A late run of this one is no use, so the card offers no run. Ack until its next run keeps its alert quiet until then, or Not now leaves it as it is.";
    const next = Number.isFinite(p.nextRunAt) ? ` Its next run is ${when(p.nextRunAt, now)}.` : '';
    const meta = p.state === 'acting' ? 'answering…'
      : Number.isFinite(p.expiresAt) ? `card open until ${clock(p.expiresAt)}`
      : 'no push at night: it waits for the morning';
    return {
      key: `heal:${p.id}`,
      group: 'heals',
      look: 'alert',
      chip: 'Missed run',
      title: `${p.name}: missed ${Number.isFinite(p.missedAt) ? dayTime(p.missedAt) : 'a run'}${more}`,
      what: `${what}${next}`,
      why: p.fingerprint ? `${capital(p.fingerprint)} when it was due, and it hasn't run since.` : "It hasn't run since.",
      owner: null,
      fallback: '⟳',
      meta: `${p.tier ?? 'T2'} · ${meta}`,
      itemId: null,
      alert: null,
      heal: {
        id: p.id,
        name: p.name,
        actions: offered,
        canAct: p.canAct === true,
        blocked: p.canAct === true ? null : (typeof p.blocked === 'string' && p.blocked ? p.blocked : 'heals are off')
      }
    };
  });
}

// Why an update card wasn't pushed (the server's `pushWait`).
const RESTART_WAIT = {
  timed: LET_IN_META,
  'by-day': BY_DAY_META,
  night: 'no push at night: it waits for the morning',
  cap: 'not pushed: update pushes are capped at 1 an hour and 3 a day',
  blocked: 'not pushed: its button is off for now'
};

// What the update says it is: its commits' first lines, quoted, and how many more there are.
// They are the words of whoever wrote the commit, so they are only ever shown as that.
function inIt(updates, n) {
  const said = list(updates).filter(u => typeof u === 'string' && u.trim() !== '').map(u => `“${u}”`);
  const more = n === null ? 0 : Math.max(0, n - said.length);
  if (said.length === 0) return n === null ? 'Changes to the files the server runs.' : `${plural(n, 'change', 'changes')} to the files the server runs.`;
  return `In it: ${said.join(', ')}${more > 0 ? `, and ${plural(more, 'more change', 'more changes')}` : ''}.`;
}

// Loop 3's card: a restart of this server, due after merges that change server/. It says what
// the update is and when it was put in; the lead works on whether it is tapped or not.
function restartCard(p, now) {
  const n = Number.isInteger(p.merges) && p.merges > 0 ? p.merges : null;
  const short = v => (typeof v === 'string' && /^[0-9a-f]{7}$/.test(v) ? v : null);
  const from = short(p.from), to = short(p.to);
  const going = p.state === 'restarting';
  const since = Number.isFinite(p.putInAt) ? `Ready since ${when(p.putInAt, now)}` : null;
  const span = from && to ? `from ${from} to ${to}` : null;
  const facts = since && span ? ` ${since} (${span}).` : since || span ? ` ${capital(since ?? span)}.` : '';
  const meta = p.state === 'acting' ? 'answering…'
    : going ? 'updating…'
    : Number.isFinite(p.announcedAt) ? `pushed ${clock(p.announcedAt)}`
    : Object.hasOwn(RESTART_WAIT, p.pushWait ?? '') ? RESTART_WAIT[p.pushWait] : 'not pushed yet';
  return {
    key: `heal:${p.id}`,
    group: 'heals',
    look: 'alert',
    chip: going ? 'Updating' : 'Update ready',
    title: going ? 'Updating JarvisOS' : UPDATE_TITLE,
    what: p.timed === true && p.state === 'waiting' ? letInWhat(p) : `${going ? '' : 'Tap Update now when it suits you. '}The page drops for a few seconds, and Jarvis carries on working. Anything being sent goes first.${p.page === true ? ' The page has an update too: Jarvis puts that in afterwards, with no tap.' : ''}${going ? '' : ' Not now leaves it until the next change.'}`,
    why: `${inIt(p.updates, n)}${facts}`,
    owner: null,
    fallback: '⟳',
    meta: `${p.tier ?? 'T2'} · ${meta}`,
    itemId: null,
    alert: null,
    // It waits on him until he has tapped (your-word.js counts it then), and not at all while
    // updates go in by themselves.
    restart: p.state !== 'acting' && p.state !== 'restarting' && p.timed !== true,
    heal: {
      id: p.id,
      name: p.name,
      // The commit this drawing is of, for the tap (healApi.js); undefined sends none.
      to: to ?? undefined,
      actions: list(p.actions).includes(RESTART_ACTION.action) ? [RESTART_ACTION] : [],
      canAct: p.canAct === true,
      canDecline: p.canDecline === true,
      // "Let updates in until 7 AM", also while the restart itself is held.
      letIn: p.state === 'waiting' ? letInOffer(p, now) : null,
      // While it goes in, the line under the buttons says that in place of "Update off".
      ...(going ? { going: 'Updating' } : {}),
      blocked: p.canAct === true ? null : going ? (p.sending === true ? 'it goes in once what is being sent is in' : 'the page drops for a few seconds') : (typeof p.blocked === 'string' && p.blocked ? p.blocked : 'heals are off')
    }
  };
}

// A tap's answer in words, for the line under the buttons.
export function tapDone(action, answer, now) {
  if (action === RESTART_ACTION.action) return `Updating${typeof answer?.to === 'string' && /^[0-9a-f]{7}$/.test(answer.to) ? ` to ${answer.to}` : ''}. The page drops for a few seconds; the Loops panel then shows the check.`;
  if (action === 'rerun-job') return Number.isFinite(answer?.checkBy) ? `Started. The Loops panel shows the check, done by ${when(answer.checkBy, now)}.` : 'Started.';
  if (action === 'ack-until-next-run') return Number.isFinite(answer?.until) ? `Acked until ${when(answer.until, now)}.` : 'Acked.';
  return 'Left as it is.';
}
