// Whether a prompt the hooks told of was answered in JarvisOS (board 383b8656). Pure; used by
// lib/needs-you.mjs. Checked by test/after-allow.test.mjs.
//
// The hooks say "a prompt waits" and never which card it is, so a prompt is matched to the
// chat's cards by time (and an ask by its tool too). The rule leans one way: a prompt that may
// still wait is never read as answered, and one that was answered may read as waiting until its
// call ends, as all did before. So a prompt is answered only when
//   - every card it can be (relayed up to NEAR_MS before it) was answered here and the channel
//     took each of those answers in time (`taken`); one that is still open, that only the
//     terminal can answer, or whose answer may not have reached the prompt, keeps it;
//   - one of those cards is not already another prompt's: two prompts and one card, and the
//     second prompt has no card here, so nobody has answered it here;
//   - its Notification came before the answer: one that comes after an answer is another
//     prompt's;
//   - that card was relayed at most CLOSE_MS before its Notification, and the prompt is not
//     known to have no card (`bare`). Some prompts get none, and a card's own Notification may be
//     missing from the list (a live hook of any call ends the whole wait; a queued card can be
//     answered before its own came), so an older card proves nothing (Ultron's M1).
// Read again before hooks that name the tool are installed (`byAsk`; Ultron's L3): an ask with no
// card can still take another's by its tool and time, since neither of the last two is asked there.
import { EXACT_WINDOW_AFTER_MS, EXACT_WINDOW_BEFORE_MS } from './exact-commands.mjs';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// How long before a prompt's hook its card may have been relayed, and how far after (two
// clocks). lib/approval-wait.mjs's CARD_NEAR_MS and CARD_SKEW_MS.
export const NEAR_MS = 2 * 60e3;
export const SKEW_MS = 5e3;
// How long before a Notification the card or the command report of its own prompt may have come:
// Claude Code sends it 6 s after the prompt shows (in the log to 2026-12-22, 360 of 375 came 4 to
// 12 s after a card's push). A card that was queued behind another is later than that, and so
// reads as waiting until its call ends.
export const CLOSE_MS = 15e3;

// The cards a prompt can be. An ask (PermissionRequest) comes before its card is relayed, a
// Notification some seconds after, while the prompt still shows.
const canBe = (p, byAsk) => c => {
  if (!Number.isFinite(c.relayedAt)) return false;
  if (byAsk) return (p.tool === null || c.tool === p.tool) && c.relayedAt >= p.at - SKEW_MS && c.relayedAt <= p.at + NEAR_MS;
  return c.relayedAt >= p.at - NEAR_MS && c.relayedAt <= p.at + SKEW_MS && !(Number.isFinite(c.answeredAt) && p.at > c.answeredAt);
};

// `prompts` are a wait's asks or Notifications, oldest first; `cards` the chat's
// (lib/answered-here.mjs, `cards`): [{ id, tool, label, run, relayedAt, state, answeredAt, how }].
// Answers { prompts, fresh, card, answer, noCard }: the prompts with `ans` on each answered one,
// the marks made now, and for the first prompt left the one card it can be (its id; null when
// none or several), when that card was answered here but the answer may not have reached the
// prompt, `answer` { at, how, state: 'sent' | 'unsure' }, and `noCard`, whether it has none: it is
// `bare`, or no card is near it and none is open that may be its own from longer ago.
// `ans` is { card, at, how, tool, run }: the card's id, when and how it was answered, the
// tool's label and the subagent's roster name, or null.
export function judgeWait(prompts, cards, { byAsk = false } = {}) {
  const used = new Set(prompts.map(p => p.ans?.card).filter(Boolean));
  const fresh = [];
  let first = null;
  const out = prompts.map(p => {
    if (p.ans) return p;
    if (p.bare === true) { first ??= { card: null, noCard: true }; return p; }
    const may = cards.filter(canBe(p, byAsk));
    const left = may.filter(c => c.state !== 'taken');
    const close = c => byAsk || c.relayedAt >= p.at - CLOSE_MS;
    const mine = left.length > 0 ? undefined : may.filter(c => close(c) && !used.has(c.id)).sort((a, b) => a.answeredAt - b.answeredAt)[0];
    if (mine === undefined) {
      first ??= { card: left.length === 1 && (left[0].state === 'open' || close(left[0])) ? left[0] : null, noCard: may.length === 0 && !cards.some(c => c.state === 'open') };
      return p;
    }
    used.add(mine.id);
    const ans = { card: mine.id, at: mine.answeredAt, how: mine.how, tool: mine.label ?? null, run: mine.run ?? null };
    fresh.push(ans);
    return { ...p, ans };
  });
  const c = first?.card ?? null;
  return { prompts: out, fresh, card: c?.id ?? null, answer: c !== null && Number.isFinite(c.answeredAt) ? { at: c.answeredAt, how: c.how, state: c.state } : null, noCard: first?.noCard === true };
}

// Whether the prompt whose Notification came `at` has no card: a Bash prompt's command report
// (lib/exact-commands.mjs) comes within a second or two of its card's relay, so a report with no
// Bash card beside it is a prompt the relay never sent. `reports` are the reports' times and
// `relays` the Bash cards' (closed ones too); a card goes with one report. With one such report in
// the CLOSE_MS before it, a Notification may be that prompt's.
export function bareAt(reports, relays, at) {
  const free = [...relays].sort((a, b) => a - b);
  const lone = [...reports].sort((a, b) => a - b).filter(r => {
    const i = free.findIndex(c => c >= r - EXACT_WINDOW_AFTER_MS && c <= r + EXACT_WINDOW_BEFORE_MS);
    if (i >= 0) free.splice(i, 1);
    return i < 0;
  });
  return lone.some(r => r >= at - CLOSE_MS && r <= at + SKEW_MS);
}

// A mark as data/needs-you.json gives it back, checked, or null.
const CARD = /^card:[A-Za-z0-9_-]{1,64}:\d{1,16}$/;
const LABEL = /^[A-Za-z ]{1,20}$/;
const NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
export function checkAnswer(a, until) {
  if (!isObject(a) || typeof a.card !== 'string' || !CARD.test(a.card) || !Number.isSafeInteger(a.at) || a.at > until || !['allow', 'deny', 'refused'].includes(a.how)) return null;
  return { card: a.card, at: a.at, how: a.how, tool: typeof a.tool === 'string' && LABEL.test(a.tool) ? a.tool : null, run: typeof a.run === 'string' && NAME.test(a.run) ? a.run : null };
}
