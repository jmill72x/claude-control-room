// The approval cards the channel refused because nobody answered them (single-pane build 26,
// NEXT §180; channel 0.4.16 on). The channel writes Claude Code a Deny once a card has waited its
// limit, and then tells this server (POST /v1/permission-refused, lib/chat-socket.mjs). This keeps
// what it said, so that one line in Needs you says it until the owner taps it.
//
// What holds:
// - A card is called refused only on the channel's word for its id and time. Nothing here works
//   it out from a clock: a card past its time with no word is only that.
// - The channel can't know of an answer given at the terminal, so it reports those cards too. One
//   this server had closed as answered elsewhere gets no line (`closed`, kept on file while the
//   rule is on, so a restart knows it too). For any other the line says "unless you had already
//   answered it" until the transcripts bear the word out (`sure`: the call's own result is the
//   channel's Deny; lib/answered-elsewhere.mjs, judgeRefused). When they show the call still open a while later (`open`: it was allowed there and
//   runs, or the Deny never reached it and it waits), the line goes and the wait is back in its place.
// - The channel says a thing again until it is taken, for up to 12 hours: a repeat changes nothing,
//   also after the line was answered. So a finished record stays KEEP_MS.
// - The first tap on a line ends it on every device.
// - None that is taken here is dropped unsaid. The page lists the newest LINES_MAX; the older ones are counted, with
//   the first and the last time (`older`), and stand on file like the others. Past OPEN_MAX a word is
//   not taken at all: the log says so and the channel says it again later, for 12 hours and
//   50 words at most; any more are dropped there and never reach this server.
// It holds no command and no words of the card: the tool, who asked, times and the ids. In
// `refused-cards.json` (0600) in the chat folder, which nothing else reads.
import { createHash } from 'node:crypto';
import { lstat } from 'node:fs/promises';
import { createSentStore } from './sent-store.mjs';
import { toolLabel } from './approval-wait.mjs';

const MIN = 60e3, HOUR = 60 * MIN;
export const REFUSED_FILE = 'refused-cards.json';
export const REFUSED_VERSION = 1;
export const KEEP_MS = 24 * HOUR;
export const LINES_MAX = 50;
export const OPEN_MAX = 5000;
// Far more than that many records take, with a day's finished ones: a file past it would read as empty.
const FILE_MAX_BYTES = 16 * 1024 * 1024;
export const CLOSED_MAX = 500;
// Two clock readings of one card: the same number, but for a relay time this server moved back
// to its own clock.
export const SAME_CARD_MS = 5e3;

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const time = v => Number.isSafeInteger(v) && v > 0;
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const TOOL = /^[^\p{Cc}]{1,200}$/u;
const NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const HOWS = new Set(['ask', 'leave', 'open']);

// ---- the rule, from the channel's hello ----

// The channel's limit in ms, or null when it refuses no card. 0.4.16 is the first that can, and
// it says the limit as the time it holds a card, in whole minutes; with the rule off it says the 12
// hours and 3 minutes 0.4.15 does. Anything else, an older channel's word included, is no rule.
export const REFUSES_FROM = Object.freeze([0, 4, 16]);
export const LIMIT_MIN_MS = 5 * MIN;
export const LIMIT_MAX_MS = 240 * MIN;
export function cardLimit(version, holdMs) {
  const m = /^(\d{1,4})\.(\d{1,4})\.(\d{1,4})$/.exec(typeof version === 'string' ? version : '');
  if (!m || !Number.isSafeInteger(holdMs) || holdMs < LIMIT_MIN_MS || holdMs > LIMIT_MAX_MS || holdMs % MIN !== 0) return null;
  const at = m.slice(1).map(Number);
  const i = at.findIndex((n, k) => n !== REFUSES_FROM[k]);
  return i === -1 || at[i] > REFUSES_FROM[i] ? holdMs : null;
}

// ---- the channel's word ----

// The call's body, checked: { ok, word } or { ok: false, error }. A reason other than
// "unanswered" is one this server doesn't know, and the line then gives none.
export function readRefusal(body, now) {
  const bad = error => ({ ok: false, error });
  if (!isObject(body)) return bad('the body must be an object');
  if (typeof body.requestId !== 'string' || !ID.test(body.requestId)) return bad('requestId must be an id of at most 64 characters');
  if (!time(body.refusedAt) || !time(body.relayedAt)) return bad('refusedAt and relayedAt must be times in ms');
  if (!time(body.limitMs) || body.limitMs > 7 * 24 * HOUR) return bad('limitMs must be a length in ms');
  const refusedAt = Math.min(body.refusedAt, now);
  return { ok: true, word: { id: body.requestId, relayedAt: Math.min(body.relayedAt, refusedAt), refusedAt, limitMs: body.limitMs, unanswered: body.reason === 'unanswered', restored: body.restored === true } };
}

// A record as the file gives it back, checked, or null.
function readRecord(r) {
  if (!isObject(r) || typeof r.id !== 'string' || !ID.test(r.id) || !time(r.relayedAt) || !time(r.refusedAt) || !time(r.limitMs)) return null;
  const done = isObject(r.done) && HOWS.has(r.done.how) && time(r.done.at) ? { how: r.done.how, at: r.done.at, by: typeof r.done.by === 'string' ? r.done.by.slice(0, 40) : null } : null;
  return {
    id: r.id, relayedAt: r.relayedAt, refusedAt: r.refusedAt, limitMs: r.limitMs, unanswered: r.unanswered === true, restored: r.restored === true, sure: r.sure === true, open: r.open === true,
    tool: typeof r.tool === 'string' && TOOL.test(r.tool) ? r.tool : null, run: typeof r.run === 'string' && NAME.test(r.run) ? r.run : null,
    tapped: r.tapped === 'allow' || r.tapped === 'deny' ? r.tapped : null, done,
    ...(r.away === true ? { away: true } : {}) // it had the shorter limit (lib/night-card.mjs)
  };
}
const same = (a, b) => a.id === b.id && Math.abs(a.relayedAt - b.relayedAt) <= SAME_CARD_MS;

// ---- the records ----

export function createRefusedCards({ path, now = () => Date.now(), log = () => {} }) {
  const file = createSentStore(path, { maxBytes: FILE_MAX_BYTES });
  let cards = [];   // oldest first
  let closed = [];  // { id, relayedAt, at }: cards answered elsewhere, while the rule is on
  let lost = null;  // when a file was there and could not be read: what it held is in no count
  let dirty = false, said = false;
  let writing = Promise.resolve();

  function prune() {
    const at = now();
    cards = cards.filter(r => r.done === null || at - Math.max(r.refusedAt, r.done.at) < KEEP_MS);
    closed = closed.filter(c => at - c.at < KEEP_MS).slice(-CLOSED_MAX);
    if (lost !== null && at - lost >= 2 * KEEP_MS) lost = null;
  }

  // Writes what stands now; false when it could not. One write at a time, the newest state last.
  function save() {
    dirty = true;
    const next = writing.then(async () => {
      if (!dirty) return true;
      dirty = false;
      prune();
      try { await file.write({ version: REFUSED_VERSION, cards, closed, ...(lost === null ? {} : { lost }) }); said = false; return true; } catch (err) {
        dirty = true;
        if (!said) log(`chat: the cards that refused themselves could not be written (${err?.code ?? err?.name ?? 'error'})`);
        said = true;
        return false;
      }
    });
    writing = next;
    return next;
  }

  async function load() {
    await file.sweep();
    const raw = await file.read();
    if (raw.version !== REFUSED_VERSION) {
      if (await lstat(path).then(() => true, err => err?.code !== 'ENOENT')) lost = now();
      return;
    }
    if (time(raw.lost)) lost = raw.lost;
    cards = (Array.isArray(raw.cards) ? raw.cards : []).map(readRecord).filter(Boolean);
    closed = (Array.isArray(raw.closed) ? raw.closed : []).filter(c => isObject(c) && typeof c.id === 'string' && ID.test(c.id) && time(c.relayedAt) && time(c.at)).map(c => ({ id: c.id, relayedAt: c.relayedAt, at: c.at }));
    prune();
  }

  const find = (id, relayedAt) => cards.findLast(r => same(r, { id, relayedAt })) ?? null;

  // Cards answered elsewhere while the rule is on: the channel will report each of them.
  function noteClosed(list) {
    const fresh = list.filter(c => !closed.some(x => same(x, c)));
    if (fresh.length === 0) return;
    closed.push(...fresh.map(c => ({ id: c.id, relayedAt: c.relayedAt, at: now() })));
    void save();
  }

  // The channel's word, with what this server knew of the card (`tool`, `run`, `tapped`: an answer
  // tapped here that came too late). Answers at once 'new', 'repeat', 'closed' or 'full', so that the caller
  // can end the card before any tap; and `saved`, a promise of false when it is not on file, so
  // that the channel is asked for it again.
  function add(word, { tool = null, run = null, tapped = null, away = false } = {}) {
    if (closed.some(c => same(c, word))) return { is: 'closed', saved: Promise.resolve(true) };
    const had = find(word.id, word.relayedAt);
    if (had) return { is: 'repeat', saved: dirty ? save() : writing.then(() => !dirty) };
    if (cards.filter(r => r.done === null).length >= OPEN_MAX) {
      log(`chat: ${OPEN_MAX} cards that refused themselves wait for a tap on their line, so card ${word.id} was not added to it`);
      return { is: 'full', saved: Promise.resolve(false) };
    }
    cards.push(readRecord({ ...word, tool, run, tapped, away, sure: false, open: false, done: null }));
    return { is: 'new', saved: save() };
  }

  // What the transcripts showed of it: `sure`, or `open` (its call was still open well after), which
  // ends its line: the wait says what is known of it (lib/chat-store.mjs, requestStates).
  function settle(id, relayedAt, what) {
    const r = find(id, relayedAt);
    if (!r) return;
    if (what === 'sure') r.sure = true;
    else { r.open = true; r.done ??= { how: 'open', at: now(), by: null }; }
    void save();
  }

  // The open ones: `listed`, the newest LINES_MAX, and those before them.
  function split() {
    const up = cards.filter(r => r.done === null);
    if (up.length <= LINES_MAX) return { listed: up, older: [] };
    const late = new Set(up.toSorted((a, b) => a.refusedAt - b.refusedAt).slice(-LINES_MAX));
    return { listed: up.filter(r => late.has(r)), older: up.filter(r => !late.has(r)) };
  }
  const keyOf = list => createHash('sha256').update(JSON.stringify(list.map(r => [r.id, r.relayedAt]).sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : 1)))).digest('hex').slice(0, 16);

  // A tap on the line: the ones of `keys` ([{ id, relayedAt }]) it still stood for, ended. The
  // first tap has them; a second gets none. `before` ({ key, last }, from `older`) is what the line
  // only counted: those end too, but only while they are exactly the ones it counted. Else they
  // stay, and are listed next.
  function open(keys, before = null) {
    const up = cards.filter(r => r.done === null);
    const named = up.filter(r => keys.some(k => same(r, k)));
    if (before === null) return named;
    const rest = up.filter(r => !named.includes(r) && r.refusedAt <= before.last);
    return keyOf(rest) === before.key ? [...rest, ...named].sort((a, b) => a.refusedAt - b.refusedAt) : named;
  }
  function finish(list, how, by) {
    for (const r of list) r.done = { how, at: now(), by };
    return save();
  }

  // The lines, oldest first, for a paired page. `as` is how sure the words may be.
  const asOf = r => (r.restored ? 'restart' : !r.unanswered ? 'other' : r.sure ? 'sure' : 'unless');
  const lines = () => split().listed.map(r => ({
    id: r.id, relayedAt: r.relayedAt, refusedAt: r.refusedAt, minutes: Math.max(1, Math.round(r.limitMs / MIN)), tool: r.tool === null ? null : toolLabel(r.tool), run: r.run, tapped: r.tapped,
    as: asOf(r),
    ...(r.away === true ? { away: true } : {})
  }));

  // Those before the listed ones, or null for none: how many, the first and the last time, and what
  // is true of every one of them (`away`; `plain`: refused for want of an answer and no more; `sure`).
  function older() {
    const list = split().older;
    if (list.length === 0) return null;
    const at = list.map(r => r.refusedAt);
    return {
      count: list.length, first: at.reduce((a, b) => Math.min(a, b)), last: at.reduce((a, b) => Math.max(a, b)), key: keyOf(list),
      away: list.every(r => r.away === true), plain: list.every(r => ['sure', 'unless'].includes(asOf(r)) && r.tapped === null), sure: list.every(r => asOf(r) === 'sure')
    };
  }

  // For the store's requestStates (lib/chat-store.mjs), with what the transcripts said. One the
  // channel could not vouch for (`restored`) says nothing here.
  const states = since => cards.filter(r => !r.restored && r.refusedAt >= since).map(r => ({ requestId: r.id, tool: r.tool, relayedAt: r.relayedAt, refusedAt: r.refusedAt, sure: r.sure, open: r.open }));

  // How many refused themselves in [from, to], whether or not he has seen to their line, and how
  // many of them by the shorter limit (lib/without.mjs). Not one whose call turned out open. One that
  // he may have answered at the terminal (not `sure`: not judged yet, or never to be known), or that
  // the channel could not vouch for, is not counted and makes it "at least"; so does a day longer
  // than a record is kept.
  function count(from, to) {
    if (lost !== null && from <= lost) return { state: 'unread' };
    const day = cards.filter(r => r.refusedAt >= from && r.refusedAt <= to && !r.open);
    const sure = day.filter(r => r.sure && !r.restored);
    const part = sure.length < day.length || to - from >= KEEP_MS;
    return sure.length === 0 && part ? { state: 'unread' } : { state: 'ok', n: sure.length, away: sure.filter(r => r.away === true).length, part };
  }

  return { load, noteClosed, add, settle, open, finish, lines, older, states, find, count, flush: () => writing };
}
