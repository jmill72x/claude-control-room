// Heads up on the Overview (the proactive check, board a77b4757;
// docs/design/2026-11-18-proactive-check.md): what the page makes of GET /api/proactive
// (server/lib/proactive.mjs, view). Read-only. The answer is checked again here, hit
// by hit, so one bad entry is left out rather than shown broken. A board hit carries
// the item's id only; its title comes from the board the page already has. Checked
// by web/test/orbit-headsup.test.js.
import { ago } from './page.js';
import { cardTitle } from './board.js';
import { brokeRow } from './broke.js';
import { tapsRow } from './taps-refused.js';

export const HEADS_POLL_MS = 60_000;
// `bundle` and `bundle-soon` are Run B's (board 2f194102; server/lib/bundle-due.mjs).
export const RULE_ORDER = ['due', 'bundle', 'bundle-soon', 'ask', 'stale', 'fails', 'heals', 'week', 'session', 'expiry'];
// A board title longer than this is cut on the row (the board has the rest).
export const TITLE_CHARS = 90;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const whole = v => Number.isInteger(v) && v >= 0;
const text = v => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const cut = s => { const c = Array.from(s); return c.length > TITLE_CHARS ? `${c.slice(0, TITLE_CHARS - 1).join('')}…` : s; };

// The rules' numbers the server sent, or the ones it was built with.
const DEFAULT_RULES = { staleDays: { P0: 2, P1: 7 }, askDays: 3, repeatCount: 3, repeatDays: 14, sessionPct: 75, expiryDays: 7 };
const rulesOf = answer => ({ ...DEFAULT_RULES, ...(isObject(answer?.rules) ? answer.rules : {}) });

// "Nov 17" from "2026-11-17", read as a plain date (never through Date's UTC parse).
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayWords(day) {
  const m = typeof day === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(day) : null;
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return null;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`;
}

// A board item's name on a row: its title from the board, else "Item <id>".
export function itemName(id, byId) {
  const item = id !== null ? byId.get(id) : undefined;
  if (item) {
    const t = cardTitle(item).text;
    if (text(t)) return cut(text(t));
  }
  return id !== null ? `Item ${id}` : 'A board item';
}

// Where a hit stands: sent, waiting for 07:00, or not sent (no events path, the events'
// caps or kill switch). "Sent" is handed to the events path, not read by Jarvis.
export function stateWords(h, now) {
  if (h.silent && Number.isFinite(h.toldAt)) return 'sent by the limit warning';
  if (Number.isFinite(h.toldAt)) return `sent ${ago(now - h.toldAt)}`;
  if (Number.isFinite(h.heldAt)) return 'waits for 07:00';
  return 'not sent yet';
}

// A hit whose source the server could not read on its last check: the row is from an
// earlier read, and says so. Only an explicit false marks it (an older server sends none).
export function staleWords(h, now) {
  if (h.current !== false) return null;
  return Number.isFinite(h.readAt) ? `as of ${ago(now - h.readAt)}, not read since` : 'not current';
}

// Run B's bundle check (server/lib/bundle-due.mjs, view; `bundle` in the answer): its
// mode, whether its breaker is tripped, and which kill files stop it, as one line under
// the section's head. Null with no check or with the mode off. `stop` is true when the
// breaker is tripped or a kill file is there: the section then shows even with no hit,
// so a stop is never invisible. Only names this page knows are shown.
const BUNDLE_MODES = { soak: 'soak (it records what it would offer and starts nothing)', on: 'on' };
const STOP_FILES = ['events-off', 'proactive-off', 'idle-off', 'heal-off', 'autonomy-off'];
export function bundleNote(answer) {
  const b = isObject(answer) ? answer.bundle : null;
  if (!isObject(b) || !Object.hasOwn(BUNDLE_MODES, b.mode)) return null;
  const stops = Array.isArray(b.stops) ? b.stops.filter(n => STOP_FILES.includes(n)) : [];
  const unread = Array.isArray(b.stops) && b.stops.length > stops.length;
  const parts = [`Bundle check: ${BUNDLE_MODES[b.mode]}`];
  if (b.tripped === true) parts.push('breaker tripped: nothing is offered or claimed until the file bundle-tripped is removed');
  if (stops.length > 0 || unread) parts.push(`stopped by ${[...stops, ...(unread ? ['a kill file that could not be read'] : [])].join(', ')}`);
  return { text: parts.join(' · '), stop: b.tripped === true || stops.length > 0 || unread };
}

// What a bundle hit is about, in the page's words.
const BUNDLE_LINES = {
  'owner-mismatch': 'bundle held for an owner mismatch: not offered again',
  stuck: 'bundle offered four times with no claim: not offered again',
  'claimed-not-run': 'bundle claimed on an earlier day and still due: no run finished it'
};
const TRIP_LINES = {
  ledger: 'its ledger could not be read or written',
  'event-without-offer': 'a stored bundle event matches no line of its ledger',
  'unknown-claims': 'two claims in a day named no bundle event',
  token: "the board's write token was removed, replaced or broken",
  redo: 'a third redo was asked for one item'
};

// One row, or null for a hit this page doesn't know or can't read.
export function rowOf(h, { byId = new Map(), rules = DEFAULT_RULES, now }) {
  // An unknown rule falls to the switch's default (null).
  if (!isObject(h) || typeof h.id !== 'string') return null;
  const item = typeof h.item === 'string' && h.item !== '' ? h.item : null;
  const old = staleWords(h, now);
  const base = { key: h.id, rule: h.rule, itemId: null, stale: old !== null, state: old !== null ? `${old} · ${stateWords(h, now)}` : stateWords(h, now) };
  switch (h.rule) {
    case 'due': {
      const day = dayWords(h.due);
      if (!day || !whole(h.late)) return null;
      return { ...base, mark: '!', tone: 'bad', itemId: item, name: itemName(item, byId), line: `past due: due ${day}, ${plural(h.late, 'day')} late${h.priority ? ` · ${h.priority}` : ''}` };
    }
    case 'ask':
      if (!whole(h.days)) return null;
      return { ...base, mark: '?', tone: 'warn', itemId: item, name: itemName(item, byId), line: `an ask${h.kind ? ` (${h.kind === 'word' ? 'your word' : h.kind})` : ''} waiting ${plural(h.days, 'day')}${h.priority ? ` · ${h.priority}` : ''}` };
    case 'stale':
      if (!whole(h.days) || typeof h.priority !== 'string') return null;
      return { ...base, mark: '~', tone: 'warn', itemId: item, name: itemName(item, byId), line: `${h.priority} unchanged for ${plural(h.days, 'day')}${h.lane ? ` · ${h.lane}` : ''}` };
    case 'fails':
      if (!whole(h.count)) return null;
      return { ...base, mark: '×', tone: 'bad', name: text(h.job) ?? 'A launchd job', line: `failed ${h.count} times in ${rules.repeatDays} days` };
    case 'heals':
      if (!whole(h.count)) return null;
      return { ...base, mark: '↻', tone: 'warn', name: text(h.target) ?? 'A heal target', line: `healed ${h.count} times in ${rules.repeatDays} days: a lasting fix is due` };
    case 'week':
      if (!whole(h.projected) || !text(h.limit)) return null;
      // `rateHours`: the span of the recent rate the projection rests on, when it does.
      return { ...base, mark: '%', tone: 'warn', name: `Claude ${h.limit}`, line: `projected at ${h.projected}% by its reset${whole(h.rateHours) && h.rateHours > 0 ? ` at the last ${h.rateHours} h rate` : ''}` };
    case 'session':
      if (!whole(h.pct)) return null;
      return { ...base, mark: '%', tone: 'warn', name: 'Claude session', line: `at ${h.pct}%` };
    case 'expiry':
      if (!whole(h.days)) return null;
      return { ...base, mark: '◔', tone: 'warn', name: `Shortcut key ${text(h.name) ?? '(unnamed)'}`, line: `stops working in ${plural(h.days, 'day')} unless used` };
    case 'bundle-soon': {
      const day = dayWords(h.due);
      if (!day || !text(h.owner)) return null;
      return { ...base, mark: '◷', tone: 'warn', itemId: item, name: itemName(item, byId), line: `bundle due tomorrow, ${day} · owner ${text(h.owner)}` };
    }
    case 'bundle': {
      if (h.what === 'tripped') return { ...base, mark: '!', tone: 'bad', name: 'Bundle breaker', line: `tripped${Object.hasOwn(TRIP_LINES, h.why ?? '') ? ` (${TRIP_LINES[h.why]})` : ''}: remove the file bundle-tripped to clear it` };
      if (h.what === 'cap-two-days') return { ...base, mark: '~', tone: 'warn', name: 'Bundle offers', line: "the day's six were used up two days running" };
      const day = dayWords(h.due);
      if (!Object.hasOwn(BUNDLE_LINES, h.what ?? '') || !day || !text(h.owner)) return null;
      return { ...base, mark: '!', tone: 'bad', itemId: item, name: itemName(item, byId), line: `${BUNDLE_LINES[h.what]} · owner ${text(h.owner)}, due ${day}` };
    }
    default:
      return null;
  }
}

// The section, or null when there is nothing to show: the check off, killed or unset,
// no hits (and no bundle stop to say, bundleNote), or an answer that isn't one. Rows in the rules' order, as the server sent.
// Taps of his that were refused (`taps`; taps-refused.js, tapsRow) and what a page of his could not draw
// (`broke`; broke.js, brokeRow) are a row more each, over the others: they need no check to be on, so they
// can stand here alone.
export function headsUpView(answer, { todos = [], now }) {
  const own = isObject(answer) ? [tapsRow(answer.taps, now), brokeRow(answer.broke, now)].filter(r => r !== null) : [];
  const view = checkView(answer, { todos, now, more: own.length });
  if (own.length === 0) return view;
  return view === null ? { rows: own, sub: plural(own.length, 'heads-up'), note: null } : { ...view, rows: [...own, ...view.rows] };
}
// `more`: rows that are not the check's own and count in its line.
function checkView(answer, { todos, now, more }) {
  if (!isObject(answer)) return null;
  // The check stopped by its kill file (proactive-off, or the all-stop autonomy-off): no
  // hits are sent, but the stop itself is shown, by the bundle check's line.
  if (answer.status === 'killed') {
    const stopped = bundleNote(answer);
    return stopped?.stop === true ? { rows: [], sub: 'the proactive check is stopped by a kill file', note: stopped } : null;
  }
  if (answer.status !== 'on' || !Array.isArray(answer.hits)) return null;
  const byId = new Map((Array.isArray(todos) ? todos : []).filter(isObject).map(t => [String(t.id), t]));
  const rules = rulesOf(answer);
  const order = new Map(RULE_ORDER.map((r, i) => [r, i]));
  const rows = answer.hits.map(h => rowOf(h, { byId, rules, now })).filter(Boolean)
    .sort((a, b) => order.get(a.rule) - order.get(b.rule));
  // The bundle check's line: with no hit, the section shows only for a stop.
  const note = bundleNote(answer);
  if (rows.length === 0 && note?.stop !== true) return null;
  const parts = [rows.length + more === 0 ? 'no heads-up' : plural(rows.length + more, 'heads-up')];
  if (Number.isFinite(answer.checkedAt)) parts.push(`checked ${ago(now - answer.checkedAt)}`);
  if (answer.quiet?.now === true) parts.push('quiet hours: new ones wait for 07:00');
  if (answer.events === false) parts.push('Jarvis is not told while the chat is off');
  return { rows, sub: parts.join(' · '), note };
}
