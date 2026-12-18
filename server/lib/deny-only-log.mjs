// Why a permission card goes out Deny only, in fixed words for the log (board 135a8fd5).
//
// On 2026-12-18 a card opened ten seconds after a restart showed Jeff Deny only, and no
// line said why: the server's own view of it allowed it, and the reason was on the page
// (a status sent before the channel's first hello, still saying "deny"). So each time a
// card goes out (it opens, it is drawn again, it is sent again after the approvals
// change, or a page's stream opens with it), the log names each open page it is Deny
// only on, and why, the way the page itself works it out (web/src/lib/orbit/chat.js,
// permissionView): the server's reasons for the card, the status that page last got,
// and the device's approver mark. Words come only from the fixed list below, never from
// the request, so no command text or tool input reaches the log.
import { MOMENT_REASONS, INGEST_OFF, NO_EXACT, EXACT_LOST } from './approvals.mjs';

export const DENY_ONLY_WORDS = Object.freeze({
  relayUnsaid: 'the channel had not said it delivers Allow',
  relayDeny: 'the channel delivers Deny only',
  test: 'the channel runs in test mode',
  serverMode: 'approvals are Deny only by config or the kill file',
  pattern: 'a Deny-only pattern in config matches it',
  hidden: 'it carries hidden characters and config keeps those Deny only',
  ingest: 'the ingest socket is off',
  exactLost: 'its exact command was lost in a restart of this server',
  exact: 'no usable exact copy of its command came from the hook',
  block: 'auto mode blocked something in the last 15 minutes',
  flood: 'too many requests were open at once',
  rules: "the page's own rules for what it asks (guarded)",
  pageStatus: "the page's last status said approvals are Deny only",
  pageWindow: "the page's last status had a Deny-only window running",
  notApprover: 'the device has no approver mark'
});

// How the card went out, in the same fixed way.
export const DENY_ONLY_HOW = Object.freeze({
  opened: 'as it opened',
  changed: 'drawn again',
  resent: 'sent again after the approvals changed',
  replayed: 'to a page whose stream opened'
});

// Who gets a card when no page has the chat open: whichever opens it next (a push).
export const NO_PAGE_OPEN = 'any page (none had the chat open)';

// The order the words are listed in: the server's first, then the page's.
const ORDER = Object.keys(DENY_ONLY_WORDS);
const BY_REASON = new Map([
  [MOMENT_REASONS.relayUnsaid, 'relayUnsaid'],
  [MOMENT_REASONS.relayDeny, 'relayDeny'],
  [MOMENT_REASONS.test, 'test'],
  [MOMENT_REASONS.pattern, 'pattern'],
  [MOMENT_REASONS.hidden, 'hidden'],
  [MOMENT_REASONS.block, 'block'],
  [MOMENT_REASONS.flood, 'flood'],
  [MOMENT_REASONS.conflict, 'exact'],
  [MOMENT_REASONS.evicted, 'exact'],
  [INGEST_OFF, 'ingest'],
  [NO_EXACT, 'exact'],
  [EXACT_LOST, 'exactLost']
]);
const RELAY_KEYS = new Set(['relayUnsaid', 'relayDeny', 'test']);

// The keys of DENY_ONLY_WORDS for the server's reasons (approvals.view's `denyOnly`):
// any reason not in the list is one of the page's own rules for what the card asks.
export function serverKeys(reasons) {
  const keys = new Set();
  for (const r of Array.isArray(reasons) ? reasons : []) keys.add(BY_REASON.get(r) ?? 'rules');
  return ORDER.filter(k => keys.has(k));
}

// Why a page shows this card Deny only, as keys of DENY_ONLY_WORDS; empty means the page
// offers Allow. `view` is the card as the server sends it (mode, denyOnly, state),
// `approver` the device's mark, `status` the approvals part of the last status that
// page got ({ mode, denyOnlyUntil }, or null when none is known) and `at` the time.
export function pageDenyOnly({ view, approver = false, status = null, at = Date.now() } = {}) {
  const keys = new Set(serverKeys(view?.denyOnly));
  const serverOn = view?.mode === 'on';
  if (!serverOn && ![...keys].some(k => RELAY_KEYS.has(k))) keys.add('serverMode');
  // The page's own copy of the status (permissionView): "deny" there blocks Allow even
  // while the server would take one.
  if (serverOn && status?.mode === 'deny') keys.add('pageStatus');
  if (Number.isFinite(status?.denyOnlyUntil) && status.denyOnlyUntil > at && !keys.has('block') && !keys.has('flood')) keys.add('pageWindow');
  if (approver !== true) keys.add('notApprover');
  return ORDER.filter(k => keys.has(k));
}

// The line: `groups` is [{ names: [device names], keys }], one per set of reasons.
export function denyOnlyLine(requestId, how, groups) {
  const parts = groups.map(g => `${g.names.join(', ')}: ${g.keys.map(k => DENY_ONLY_WORDS[k] ?? DENY_ONLY_WORDS.rules).join('; ')}`);
  return `chat: request ${requestId} goes out Deny only (${DENY_ONLY_HOW[how] ?? DENY_ONLY_HOW.opened}) on ${parts.join(' | ')}`;
}

// The groups for one card over the open pages: `pages` is [{ name, approver, status }].
// With no page open, the server's own reasons alone, for whichever page opens it.
export function denyOnlyGroups(view, pages, at = Date.now()) {
  if (view?.state !== 'open') return [];
  if (!Array.isArray(pages) || pages.length === 0) {
    const keys = pageDenyOnly({ view, approver: true, status: null, at });
    return keys.length ? [{ names: [NO_PAGE_OPEN], keys }] : [];
  }
  const groups = new Map();
  for (const page of pages) {
    const keys = pageDenyOnly({ view, approver: page.approver === true, status: page.status ?? null, at });
    if (keys.length === 0) continue;
    const id = keys.join(',');
    if (!groups.has(id)) groups.set(id, { names: [], keys });
    const g = groups.get(id);
    if (!g.names.includes(page.name)) g.names.push(page.name);
  }
  return [...groups.values()];
}
