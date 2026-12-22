// What the idle wake-up's usage gate reads from the usage panel (lib/proactive.mjs,
// idleCheck), and the alert for a panel that is read but can't free the gate
// (lib/alerts.mjs, buildAlerts). One reading for both (board 01c73164, Ultron's low of
// 12-03): the alert says exactly what holds the gate, so the two can't drift apart, and
// a panel that would hold the wake-up every pass is never silent.
//
// readGate(usage) is one of:
//   { state: 'not-read' }        the panel is not current (`status` not 'ok') or has no
//                                list of limits: the panel's own error says that
//   { state: 'no-session' }      read, but no session limit with a percent
//   { state: 'no-all-models', session }
//                                read, with a session limit, but no all-models weekly
//                                limit with a percent (a model's own never stands in)
//   { state: 'ok', session, all, models }
// `session` is the session limit's entry; `all` is { name, pct } for the all-models
// weekly limit (the highest, should the panel ever print two); `models` is { name, pct }
// for each model's own weekly limit, in the panel's order. Names are ruleFor's
// (lib/limit-warnings.mjs), never a label from the panel. An entry that is not an
// object, or has no finite percent, is skipped.
//
// staleAlert(usage) is the third alert of the kind: the panel is not read at all, twice in
// a row or more (board 4a8037e0). On 2026-12-21 a new Claude Code changed /usage's words,
// the reader threw for 23 minutes and only the panel said so, on a page nobody had open.
import { ruleFor, NOT_READ_TEXT } from './limit-warnings.mjs';

const finite = v => typeof v === 'number' && Number.isFinite(v);

export function readGate(usage) {
  const limits = usage?.status === 'ok' && Array.isArray(usage.data?.limits) ? usage.data.limits : null;
  if (!limits) return { state: 'not-read' };
  const read = limits.filter(l => l !== null && typeof l === 'object' && finite(l.pct));
  const session = read.find(l => ruleFor(l.label)?.name === 'session');
  if (!session) return { state: 'no-session' };
  // `full` marks the weekly limit whose 100% stops the lead: the one for all models.
  let all = null;
  const models = [];
  for (const l of read) {
    const rule = ruleFor(l.label);
    if (!rule || rule.name === 'session') continue;
    if (rule.full === 'weekly') { if (all === null || l.pct > all.pct) all = { name: rule.name, pct: l.pct }; }
    else models.push({ name: rule.name, pct: l.pct });
  }
  if (all === null) return { state: 'no-all-models', session };
  return { state: 'ok', session, all, models };
}

// The alert (lib/alerts.mjs) for each state that holds the gate on a panel that was
// read. Its own kind (Ultron's low of 12-03): lib/push-alerts.mjs quotes an alert of
// this kind by its key alone, in these words, never the alert's own text, so a later
// alert can't borrow the kind to send panel text to #pepper. Fixed words: no label, no
// percent. Both keys start `usage:`, so they are kept while the panel can't be read and
// forgotten once it reads without them (lib/push-alerts.mjs, observableSources).
export const GATE_KIND = 'usage-gate';
export const NO_ALL_MODELS_KEY = 'usage:no-all-models-week';
export const NO_SESSION_KEY = 'usage:no-session';
export const NOT_READ_KEY = 'usage:not-read';
export const GATE_WORDS = Object.freeze({
  [NO_ALL_MODELS_KEY]: 'The usage panel has no weekly limit for all models, so the idle wake-up holds until one is read',
  [NO_SESSION_KEY]: 'The usage panel has no session limit, so the idle wake-up holds until one is read',
  [NOT_READ_KEY]: NOT_READ_TEXT
});
// The states of a panel that was read (NOT_READ_KEY is staleAlert's, below).
const KEY_OF = { 'no-all-models': NO_ALL_MODELS_KEY, 'no-session': NO_SESSION_KEY };

// The alert for this reading, or null when the gate can read the panel (or the panel
// was not read at all).
export function gateAlert(usage) {
  const key = KEY_OF[readGate(usage).state];
  return key ? { text: GATE_WORDS[key], kind: GATE_KIND, key } : null;
}

// The readings have stopped: the last two runs of the reader failed, or more (cache.mjs,
// `failedRuns`), so nothing on the panel is about now. One failed run says nothing: the
// next is five minutes on, and most recover. The key is pushed to the paired devices too
// (lib/push-alerts.mjs), once an outage, over a cap (lib/limit-warnings.mjs,
// mayTellNotRead).
export function staleAlert(usage) {
  if (usage?.status === 'ok' || !(Number.isInteger(usage?.failedRuns) && usage.failedRuns >= 2)) return null;
  return { text: GATE_WORDS[NOT_READ_KEY], kind: GATE_KIND, key: NOT_READ_KEY };
}
