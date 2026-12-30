// The day's approval cards, by who asked and for what: the line under Before bed, and the time in
// Used it all?'s days. The figures are the server's (`cardCount` in /api/dashboard: each day's
// `asks`, server/lib/card-count.mjs): fixed words, a roster name and numbers, worded here. It
// counts and offers nothing: no button, and no word of what a card asked. Checked by
// web/test/orbit-card-asks.test.js.
import { minutesWords } from './filled.js';

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const list = words => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

// The server's FAMILIES (server/lib/card-family.mjs), in its order: all of an asker's cards, one
// of them, several of them.
export const FAMILY_WORDS = Object.freeze({
  land: ['landing', 'landing', 'landings'],
  restart: ['restarting', 'restart', 'restarts'],
  agent: ['starting agents', 'agent start', 'agent starts'],
  'git-change': ['changing git', 'change to git', 'changes to git'],
  tests: ['running tests', 'test run', 'test runs'],
  write: ['writing files', 'file write', 'file writes'],
  'git-read': ['reading git', 'git read', 'git reads'],
  read: ['reading files', 'file read', 'file reads'],
  script: ['running scripts', 'script run', 'script runs'],
  other: ['other steps', 'other step', 'other steps']
});
export const ENDS = Object.freeze(['allowed', 'denied', 'ranOut', 'elsewhere', 'closed']);
export const ASKERS_SAID = 4;
export const FAMILIES_SAID = 3;
const NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const isNumber = n => Number.isSafeInteger(n) && n >= 0;

// One day's rows, or null: none for that day (an older server, the figures turned off), one that
// can't be read, or fewer cards than the day's count by kind has (the day they began: a part of
// a day must not pass for all of it).
function rowsOf(cardCount, day) {
  const d = isObject(cardCount) && Array.isArray(cardCount.days) ? cardCount.days.find(x => isObject(x) && x.day === day) : null;
  if (!isObject(d?.counts) || !Array.isArray(d.asks) || d.asks.length === 0) return null;
  const rows = d.asks.map(r => (isObject(r) && [...ENDS, 'minutes'].every(k => isNumber(r[k])) && ['lead', 'run', 'unknown'].includes(r.who)
    ? { ...r, family: Object.hasOwn(FAMILY_WORDS, r.family) ? r.family : 'other', name: r.who === 'run' && typeof r.name === 'string' && NAME.test(r.name) ? r.name : null, cards: ENDS.reduce((sum, k) => sum + r[k], 0) } : null));
  if (rows.includes(null)) return null;
  const total = rows.reduce((sum, r) => sum + r.cards, 0);
  return total > 0 && total === Object.values(d.counts).reduce((sum, n) => sum + (isNumber(n) ? n : 0), 0) ? rows : null;
}
const sumOf = (rows, key) => rows.reduce((sum, r) => sum + r[key], 0);
const ORDER = Object.keys(FAMILY_WORDS);

// "(reading git)" when it was all one thing, "(3 landings, 2 restarts)" when it wasn't: the most
// first, and past FAMILIES_SAID the rest as a number.
function familiesOf(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.family, (by.get(r.family) ?? 0) + r.cards);
  const all = [...by].sort((a, b) => b[1] - a[1] || ORDER.indexOf(a[0]) - ORDER.indexOf(b[0]));
  if (all.length === 1) return `(${FAMILY_WORDS[all[0][0]][all[0][1] === 1 ? 1 : 0]})`;
  const shown = all.length > FAMILIES_SAID ? all.slice(0, FAMILIES_SAID - 1) : all;
  const rest = all.slice(shown.length).reduce((sum, [, n]) => sum + n, 0);
  return `(${[...shown.map(([f, n]) => `${n} ${FAMILY_WORDS[f][n === 1 ? 1 : 2]}`), ...(rest > 0 ? [`${rest} more`] : [])].join(', ')})`;
}

// "19 cards today. Reviewer asked for 8 (reading git), Builder for 6 (reading files) and Chief for
// 5 (3 landings, 2 restarts). You allowed 16. 3 ran out. Runs stood 1 h 5 min in all."
// `bed` is bedNight's, `lead` the lead's name. Null with no figures: countLine speaks then.
export function asksLine(cardCount, bed, lead) {
  const rows = rowsOf(cardCount, bed.night);
  if (rows === null) return null;
  const by = new Map();
  for (const r of rows.filter(x => x.who !== 'unknown')) {
    const who = r.who === 'lead' ? lead : r.name ?? 'agents not on the list';
    by.set(who, [...(by.get(who) ?? []), r]);
  }
  const askers = [...by].map(([who, of]) => ({ who, of, cards: sumOf(of, 'cards') })).sort((a, b) => b.cards - a.cards || (a.who < b.who ? -1 : 1));
  const shown = askers.length > ASKERS_SAID ? askers.slice(0, ASKERS_SAID - 1) : askers;
  const rest = askers.slice(shown.length);
  const said = shown.map(({ who, of, cards }, i) => `${i === 0 ? `${who[0].toUpperCase()}${who.slice(1)} asked` : who} for ${cards} ${familiesOf(of)}`);
  if (rest.length > 0) said.push(`others for ${sumOf(rest, 'cards')}`);
  // Never guessed: a card answered before the transcripts said who asked counts as not known, though the card
  // itself may have shown a name (server/lib/card-line.mjs, askOf).
  const lost = rows.filter(r => r.who === 'unknown'), n = sumOf(lost, 'cards');
  const total = sumOf(rows, 'cards');
  const [allowed, denied, ranOut, elsewhere, closed] = ENDS.map(end => sumOf(rows, end));
  const taps = list([allowed > 0 ? `allowed ${allowed}` : null, denied > 0 ? `denied ${denied}` : null].filter(Boolean));
  const ends = list([ranOut > 0 ? `${ranOut} ran out` : null, elsewhere > 0 ? `${elsewhere} ${elsewhere === 1 ? 'was' : 'were'} answered elsewhere` : null, closed > 0 ? `${closed} closed unanswered` : null].filter(Boolean));
  const minutes = sumOf(rows, 'minutes');
  return [
    `${total} card${total === 1 ? '' : 's'} ${bed.late ? 'yesterday' : 'today'}.`,
    said.length > 0 ? `${list(said)}.` : null,
    n > 0 ? `Who asked${said.length > 0 ? ` for ${n === 1 ? 'one' : n} more` : ''} isn't known ${familiesOf(lost)}.` : null,
    taps ? `You ${taps}.` : null,
    ends ? `${ends}.` : null,
    minutes > 0 ? `Runs stood ${minutesWords(minutes)} in all.` : null
  ].filter(Boolean).join(' ');
}

// "Runs stood 1 h 5 min on 19 cards." for a day of Used it all?, or null.
export function stoodLine(cardCount, day) {
  const rows = rowsOf(cardCount, day);
  const minutes = rows === null ? 0 : sumOf(rows, 'minutes'), cards = rows === null ? 0 : sumOf(rows, 'cards');
  return minutes > 0 ? `Runs stood ${minutesWords(minutes)} on ${cards} card${cards === 1 ? '' : 's'}.` : null;
}
