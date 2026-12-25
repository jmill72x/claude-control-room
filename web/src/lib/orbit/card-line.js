// What an approval card is, in three short lines above its command (NEXT §187): who asks
// and what for, whether it only reads, and what happens if it is left. The server sends
// the parts as the card's `line` (server/lib/card-line.mjs: typed fields, never words);
// this file checks them and words them with the page's own clock. Checked by
// test/orbit-card-line.test.js.
//
// A mark, never a guard: nothing here changes what Allow or Deny do, or what a verdict
// hashes (lib/orbit/chat.js, shownInput). A card with no `line` (an older server), or one
// this page can't read (a newer shape), draws as it always did.
import { clock } from './page.js';
import { AWAY_CAME } from './chat.js';

export const LINE_VERSION = 1;
// The same table as the server's (CHANGE_WORDS): what a sure sign of a change is called.
export const CHANGE_WORDS = Object.freeze({
  'restart-self': 'restarts the JarvisOS server',
  'restart-lead': 'restarts Jarvis',
  restart: 'restarts or stops a service',
  stop: 'stops a program',
  install: 'installs or updates software',
  commit: 'commits or pushes',
  delete: 'deletes something',
  release: 'runs a Jarvis release',
  board: 'writes the to-do board',
  write: 'writes a file',
  scratch: 'writes a scratch file'
});
export const KIND_WORDS = Object.freeze({ reads: 'Only reads', changes: 'Changes something', unknown: 'Can\'t tell from here' });
// What a card is called when it is one of a few things with a name of their own (NEXT §205;
// the server's NAMED_WORDS and AGENT_ONE): the start of an agent, with its roster name when
// the server gave one, and a line that is one named program as a whole. Fixed words: nothing
// of a command, a brief or a description is in them.
export const NAMED_WORDS = Object.freeze({ agent: 'Starts an agent', land: 'Lands and pushes a commit' });
export const AGENT_ONE = 'Starts one agent: ';
export const FOR_MAX = 100;
// The same as the server's: how many signs are named, and what follows them when the line
// holds more than they say.
export const SIGNS_MAX = 4;
export const MORE_WORDS = 'and more it can\'t tell from here';
// The asker's words stand between double quotes on the card, so none of their own may
// close that quote and start a line that looks like the card's: every kind of double quote
// becomes a single one. Two marks on a letter at most. (The server does the same; this is
// for a server that did not.)
const DOUBLE_QUOTES = /["\u201c\u201d\u201e\u201f\u00ab\u00bb\u2033\u2036\u301d\u301e\u301f\uff02]/gu;
export const plainSaid = s => String(s).normalize('NFD').replace(/(\p{M}{2})\p{M}+/gu, '$1').normalize('NFC').replace(/\s+/gu, ' ').replace(DOUBLE_QUOTES, '\'').trim();

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const SAFE_NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const nameOf = v => (typeof v === 'string' && SAFE_NAME.test(v) ? v : null);
const countOf = n => (Number.isSafeInteger(n) && n >= 0 && n <= 99 ? n : 0);
const own = name => `${name}'s`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// The card's line as this page takes it, or null: only version 1, only for a card still
// open. Anything it does not know reads as the cautious value (a kind off the list is
// "can't tell", a sign off the table is dropped, a name that is no plain name is no name).
export function readLine(p) {
  const l = p?.line;
  if (!isObject(l) || l.v !== LINE_VERSION || (p.view ?? p.state) !== 'open') return null;
  const given = l.kind === 'changes' && Array.isArray(l.what) ? l.what : [];
  const what = given.filter(k => typeof k === 'string' && Object.hasOwn(CHANGE_WORDS, k)).slice(0, SIGNS_MAX);
  // A name off the table is no name: the card reads "can't tell", as with an older page.
  const named = l.kind === 'named' && typeof l.name === 'string' && Object.hasOwn(NAMED_WORDS, l.name) ? l.name : null;
  const kind = named !== null ? 'named' : l.kind === 'reads' ? 'reads' : l.kind === 'changes' && what.length > 0 ? 'changes' : 'unknown';
  const lead = nameOf(l.lead);
  const who = lead !== null && (l.who === 'lead' || l.who === 'run') ? l.who : null;
  const text = typeof l.for === 'string' ? Array.from(plainSaid(l.for)) : [];
  return {
    kind, what, lead, who,
    // The name, and the roster name of the agent a start is for (a plain name or none).
    name: named, agent: named === 'agent' ? nameOf(l.agent) : null,
    // The line holds more than the named signs say: the server's word, or a sign this page dropped.
    more: kind === 'changes' && (l.more === true || what.length < given.length),
    run: who === 'run' ? nameOf(l.run) : null,
    runKind: who === 'run' && (l.runKind === 'build' || l.runKind === 'review') ? l.runKind : null,
    for: text.length === 0 ? null : text.length <= FOR_MAX ? text.join('') : `${text.slice(0, FOR_MAX - 1).join('').trimEnd()}…`,
    builds: who === 'lead' ? countOf(l.builds) : 0, reviews: who === 'lead' ? countOf(l.reviews) : 0
  };
}

// Who asks, as the "For" line names it.
function asker(l) {
  if (l.lead === null) return 'The lead or one of the agents';
  if (l.who === 'lead') return l.lead;
  if (l.who === 'run') return l.run ?? `One of ${own(l.lead)} agents`;
  return `${l.lead} or one of the agents`;
}
// Who waits, in the "If you leave it" line: null while that is not known.
function waiter(l) {
  if (l.who === 'lead') return l.lead;
  if (l.who !== 'run') return null;
  if (l.run === null) return `only one of ${own(l.lead)} agents`;
  return l.runKind === null ? `only ${l.run}` : `only ${own(l.run)} ${l.runKind}`;
}
// "2 builds and 1 review keep going", or '' when the server counted none (or could not).
// (readLine keeps the counts only for the lead's own card.)
function going(l) {
  const parts = [l.builds > 0 ? plural(l.builds, 'build') : null, l.reviews > 0 ? plural(l.reviews, 'review') : null].filter(Boolean);
  if (parts.length === 0) return '';
  return `; ${parts.join(' and ')} ${l.builds + l.reviews === 1 ? 'keeps' : 'keep'} going`;
}

// The three lines of an open card, or null when it has none to show:
//   { for: { who, text }, kind: { key, words }, leave, timed }
// `kind.key` is the kind, and 'land' for a landing: it changes something, so its words are in
// that kind's colour (card-line.css).
// `for.text` is the asker's own words (a text node on the card, in quotes), or null.
// `leave` follows the real rule: the time only while the card really refuses itself
// (`refusesAt`, lib/orbit/chat.js refusesLine), else that it waits until he answers.
// `timed` says the time is in `leave`, so the card does not say it twice.
export function cardLines(p, now = Date.now()) {
  const l = readLine(p);
  if (l === null) return null;
  const words = l.kind === 'named' ? (l.agent !== null ? `${AGENT_ONE}${l.agent}` : NAMED_WORDS[l.name])
    : l.kind === 'changes' ? `${KIND_WORDS.changes}: ${l.what.map(k => CHANGE_WORDS[k]).join(', ')}${l.more ? `, ${MORE_WORDS}` : ''}` : KIND_WORDS[l.kind];
  const timed = Number.isFinite(p.refusesAt) && p.refusesAt > now;
  // Still open past the time it was to refuse itself: it does not "wait until you answer".
  // The line under the request says the rest (refusesLine), so `timed` stays false.
  const past = Number.isFinite(p.refusesAt) && p.refusesAt <= now;
  const w = waiter(l);
  const up = s => s.charAt(0).toUpperCase() + s.slice(1);
  const leave = past ? `Its time ran out at ${clock(p.refusesAt)}.`
    : timed
      ? `${p.away === true ? AWAY_CAME : ''}Refuses itself at ${clock(p.refusesAt)} and nothing in it runs.${w === null ? '' : ` Until then ${w} waits${going(l)}.`}`
      : `It waits until you answer.${w === null ? '' : ` ${up(w)} waits with it${going(l)}.`}`;
  return { for: { who: asker(l), text: l.for }, kind: { key: l.name === 'land' ? 'land' : l.kind, words }, leave, timed };
}

// Beside a "leave" line that already says when the card refuses itself: only how long the
// page itself still takes the answer, when that ends sooner (the second half of refusesLine).
export function answerUntilLine(p, now = Date.now()) {
  if (!Number.isFinite(p?.refusesAt) || p.refusesAt <= now) return null;
  return Number.isFinite(p.expiresAt) && p.expiresAt < p.refusesAt ? `You can answer it here until ${clock(p.expiresAt)}.` : null;
}
