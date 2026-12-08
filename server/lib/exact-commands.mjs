// The exact text of a Bash command, for approvals (docs/design/2026-11-11-jarvis-os-
// approvals.md, sections 0.2 and 9.2). Claude Code's relayed preview folds each run of
// spaces to one (line breaks and tabs stay; Claude Code 2.1.323, the scratch test of
// 2026-11-13), so the preview alone can't say how a command was spaced. A
// PermissionRequest hook (README "Approvals as buttons", report-only: it prints nothing
// and decides nothing) posts the tool's real input to the loopback ingest about 20-25 ms
// after the prompt is relayed (same test). This file checks such a report and keeps it,
// in memory only, for two minutes; lib/approvals.mjs matches a relayed request to one by
// content, when the card opens and again when a report comes in after it. Nothing here
// is logged or written to disk. Checked by test/exact-commands.test.mjs.

// A report is forgotten after this.
export const EXACT_TTL_MS = 2 * 60e3;
// A report counts for a request when it arrived up to this long after the channel got
// the prompt (the hook runs about 20-25 ms after the relay), or this little before (the
// slack is for clocks and for the order the two posts reach the server in). A report from
// well before the relay belongs to an earlier prompt, so it is never this card's text;
// it still counts as a rival (below).
export const EXACT_WINDOW_BEFORE_MS = 1e3;
export const EXACT_WINDOW_AFTER_MS = 2e3;
// Claude Code elides a preview field over 3,500 code points, and an elided preview is
// Deny-only, so a longer command could never be allowed here anyway.
export const EXACT_MAX_CHARS = 4000;
// At most this many reports are kept; the oldest go first. A report dropped this way
// can't be compared any more, so until it would have been forgotten anyway every match
// counts as a conflict (Ultron, 11-11): the hook reports only permission prompts in the
// lead's session, which come at a person's pace, so over 40 in two minutes is a flood, and a
// flood must not push the real text out and leave a forged copy alone in the window.
export const EXACT_KEEP = 40;

// The service log's line for each report (routes.mjs): what became of it, never the
// command. At most EXACT_LOG_MAX of them an hour (lib/line-cap.mjs, Ultron's 11-11 low,
// board ddb2abf7): a person answers prompts at a person's pace, so past that the hook
// or a loop is misbehaving, and the rest are counted into one line at the hour's end.
export const EXACT_LOG_MAX = 30;
const EXACT_OUTCOME_WORDS = Object.freeze({
  kept: 'from the lead\'s session, kept for 2 minutes',
  other: 'not from the lead\'s session, dropped',
  off: 'dropped (approvals for Bash are not in "exact" mode)'
});
const outcomeOf = took => (took === 'kept' || took === 'other' ? took : 'off');
export const exactLogLine = took => `exact-command: a Bash report, ${EXACT_OUTCOME_WORDS[outcomeOf(took)]}`;
export const exactOutcome = outcomeOf;
const SHORT_OUTCOME = Object.freeze({ kept: 'kept', other: 'not the lead\'s, dropped', off: 'dropped, not in "exact" mode' });
export const exactHeldLine = (counts, windowMs) => {
  const parts = Object.entries(counts).map(([k, n]) => `${n} ${SHORT_OUTCOME[k] ?? k}`);
  const total = Object.values(counts).reduce((a, n) => a + n, 0);
  return `exact-command: ${total} more Bash ${total === 1 ? 'report' : 'reports'} in the last ${Math.round(windowMs / 60e3)} minutes, past the ${EXACT_LOG_MAX} lines logged one by one (${parts.join(', ')})`;
};

const SESSION_ID = /^[A-Za-z0-9_-]{1,80}$/;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = error => ({ ok: false, error });

// This server's own fold, the relay's: each run of spaces becomes one space, nothing
// trimmed, and nothing else touched (line breaks, tabs and other whitespace stay). It
// must give what Claude Code's relay gives for the same text, or nothing matches (which
// is the safe side); the scratch test (design 9.2, bin/exact-hook-check.mjs) checks.
export const foldWhitespace = s => String(s ?? '').replace(/ {2,}/g, ' ');
// The fold the channels reference describes, and this server used until the scratch test
// of 2026-11-13: every run of any whitespace to one space. A report that matches a preview
// only under this fold says the relay has changed to it (a Claude Code update; Ultron's
// L4, board f9e44a19): no Bash card then gains its exact text, so it is alerted
// (`drift`, below), never used to match.
export const oldFoldWhitespace = s => String(s ?? '').replace(/\s+/gu, ' ');

// Text the card can show in full: printable ASCII, line breaks and tabs, nothing else
// (no carriage return, no other control, nothing a disk or a font could fold).
export function exactTextOk(s) {
  if (typeof s !== 'string' || s === '') return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (!((c >= 0x20 && c <= 0x7e) || c === 0x0a || c === 0x09)) return false;
  }
  return true;
}

// The hook's post, down to what is read: { sessionId, command }. Only a Bash
// PermissionRequest counts (a Bash matcher also fires for Monitor commands).
export function checkExactReport(body) {
  if (!isObject(body)) return fail('the body must be the hook\'s JSON object');
  if (body.hook_event_name !== 'PermissionRequest') return fail('hook_event_name must be PermissionRequest');
  if (body.tool_name !== 'Bash') return fail('tool_name must be Bash');
  if (typeof body.session_id !== 'string' || !SESSION_ID.test(body.session_id)) return fail('session_id must be an id of at most 80 letters, digits, hyphens and underscores');
  if (typeof body.command !== 'string' || body.command === '') return fail('command must be the command\'s text');
  if (body.command.length > EXACT_MAX_CHARS) return fail(`command is over ${EXACT_MAX_CHARS} characters`);
  return { ok: true, value: { sessionId: body.session_id, command: body.command } };
}

// The reports, newest last. `candidates(previewCommand, relayedAt)` answers what a
// relayed request can be matched to: the distinct usable texts whose fold equals the
// preview's command character for character (or that equal it outright, for a relay
// that did not fold), among the reports inside the window, and whether a report there
// that matched can't be shown (`unusable`). One text and nothing unusable is a match.
// It is a `conflict` when there is a match and any other kept report for the same
// preview differs from it, inside the window or outside it (Ultron, 11-11: the window
// is a guess about clocks, so a rival just outside it still counts), or when a report
// was dropped by the cap in the last two minutes (`evicted`). The caller treats a
// conflict as Deny-only and alerts. `disputes(previewCommand, exact)` is the same
// question for a card that already shows `exact`: is any kept report for its preview
// different from it, or unusable, or was one dropped?
export function createExactCommands({ now = () => Date.now() } = {}) {
  let list = []; // { at, text, fold, usable }
  // Until this time a dropped report would still have been kept (see EXACT_KEEP).
  let evictedUntil = 0;
  const prune = () => { const at = now(); list = list.filter(e => at - e.at < EXACT_TTL_MS); };
  const evicted = () => now() < evictedUntil;
  const matches = (e, previewCommand) => e.fold === previewCommand || e.text === previewCommand;
  return {
    note(command) {
      prune();
      const text = String(command);
      list.push({ at: now(), text, fold: foldWhitespace(text), usable: exactTextOk(text) });
      if (list.length > EXACT_KEEP) {
        const dropped = list.slice(0, list.length - EXACT_KEEP);
        evictedUntil = Math.max(evictedUntil, ...dropped.map(e => e.at + EXACT_TTL_MS));
        list = list.slice(list.length - EXACT_KEEP);
      }
    },
    candidates(previewCommand, relayedAt) {
      prune();
      const texts = [];
      let unusable = false;
      if (typeof previewCommand !== 'string' || !Number.isFinite(relayedAt)) return { texts, unusable, conflict: false, evicted: false };
      const all = [];
      let anyUnusable = false;
      let drift = false;
      for (const e of list) {
        const inWindow = e.at >= relayedAt - EXACT_WINDOW_BEFORE_MS && e.at <= relayedAt + EXACT_WINDOW_AFTER_MS;
        if (!matches(e, previewCommand)) {
          // Only the old fold makes it match: the relay may have changed (oldFoldWhitespace).
          if (inWindow && oldFoldWhitespace(e.text) === previewCommand) drift = true;
          continue;
        }
        if (!e.usable) anyUnusable = true;
        else if (!all.includes(e.text)) all.push(e.text);
        if (!inWindow) continue;
        if (!e.usable) unusable = true;
        else if (!texts.includes(e.text)) texts.push(e.text);
      }
      const matched = texts.length > 0 || unusable;
      const dropped = matched && evicted();
      // `drift: true` only when nothing matched (the shape is otherwise as before).
      return { texts, unusable, conflict: matched && (dropped || all.length + (anyUnusable ? 1 : 0) > 1), evicted: dropped, ...(drift && !matched ? { drift: true } : {}) };
    },
    disputes(previewCommand, exact) {
      prune();
      if (evicted()) return 'evicted';
      if (typeof previewCommand !== 'string') return false;
      return list.some(e => matches(e, previewCommand) && (!e.usable || e.text !== exact)) ? 'differs' : false;
    },
    size() { prune(); return list.length; }
  };
}
