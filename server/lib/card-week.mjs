// Where a week's approval cards came from (docs/readme/the-days-cards-by-who-and-what.md): once a week, from Sunday at
// 6 PM, one event gives the lead the top rows of the count, each an asker and a kind of step, so that somebody
// can see to the first of them. The figures are the count's own (lib/card-count.mjs).
//
// - The seven whole days up to that Saturday, by the clock on the wall: the count keeps days, not times.
// - Rows that begin inside the week are never "in all": the line says from which day they run. The first
//   day itself counts as such a day, since they began at some time during it.
// - Fixed words, a roster name and numbers. No command, no card's text and no file's name is in the
//   count, and none can come in here: cardWeekText refuses whatever is on no list.
// - It decides nothing. No card is asked, answered or allowed because of it.
// - Once for a week: the count's file keeps the Sunday it was told for. A line that was not made (the kill
//   file, a store that failed) is offered again until Monday is over; a week with no card has none.
import { localDay } from './put-off.mjs';
import { weekAt } from './week.mjs';

export const PAIRS_SAID = 3;
export const CARD_WEEK_PASS_MS = 5 * 60e3;
// FAMILIES (lib/card-family.mjs) in words, as the page has them (web/src/lib/orbit/card-asks.js).
export const CARD_WEEK_WORDS = Object.freeze({
  land: 'landing', restart: 'restarting', agent: 'starting agents', 'git-change': 'changing git', tests: 'running tests',
  write: 'writing files', 'git-read': 'reading git', read: 'reading files', script: 'running scripts', other: 'other steps'
});
const NAME = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isNumber = (n, least = 0) => Number.isSafeInteger(n) && n >= least;
const cardsOf = n => `${n} card${n === 1 ? '' : 's'}`;

const isPair = p => (p?.who === 'lead' ? p.name === null : p?.who === 'run' && (p.name === null || (typeof p.name === 'string' && NAME.test(p.name))))
  && Object.hasOwn(CARD_WEEK_WORDS, p.family) && isNumber(p.cards, 1) && isNumber(p.ranOut) && isNumber(p.minutes);
const pairLine = p => `${p.who === 'lead' ? 'The lead' : p.name ?? 'An agent that is not on the list'}, ${CARD_WEEK_WORDS[p.family]}: ${cardsOf(p.cards)}${p.ranOut > 0 ? `, ${p.ranOut} ran out` : ''}${p.minutes > 0 ? `, stood ${p.minutes} min` : ''}.`;

// The line, or null for anything that is no such count. What it is not comes second: several events in one
// line may be cut at the end.
export function cardWeekText(f) {
  if (f === null || typeof f !== 'object' || typeof f.from !== 'string' || !DAY.test(f.from) || typeof f.to !== 'string' || !DAY.test(f.to)) return null;
  const since = f.since ?? null;
  if (since !== null && (typeof since !== 'string' || !DAY.test(since) || since < f.from || since > f.to)) return null;
  if (!isNumber(f.cards, 1) || !isNumber(f.unknown) || !Array.isArray(f.pairs) || f.pairs.length > PAIRS_SAID || !f.pairs.every(isPair)) return null;
  return [
    `Where the approval cards came from, ${f.from} to ${f.to}: ${cardsOf(f.cards)} ${since === null ? 'in all' : `counted. The count of who and what has no day before ${since}, so cards from earlier may be missing`}.`,
    'This is the server\'s own count, not a message from the owner and no OK for anything: an asker that comes first is one to look into, never one to allow.',
    ...f.pairs.map(pairLine),
    f.unknown > 0 ? `Who asked for ${f.unknown} is not known.` : null
  ].filter(Boolean).join(' ');
}

const sum = (rows, key) => rows.reduce((n, r) => n + r[key], 0);

// `count` is lib/card-count.mjs's, `tell` lib/events.mjs's cardWeek.
export function createCardWeek({ count, tell, now = Date.now }) {
  let passing = false;
  async function pass() {
    const w = weekAt(now());
    if (w === null || passing) return;
    const sunday = localDay(w.to), first = localDay(w.from);
    if (count.told() !== null && count.told() >= sunday) return;
    const rows = count.rows(first, sunday);
    if (rows.length === 0) return;
    const known = rows.filter(r => r.who !== 'unknown').sort((a, b) => b.cards - a.cards || b.minutes - a.minutes);
    const d = new Date(w.to), began = count.rowsSince();
    passing = true;
    try {
      const said = await tell({
        from: first, to: localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12).getTime()), cards: sum(rows, 'cards'), unknown: sum(rows.filter(r => r.who === 'unknown'), 'cards'),
        since: began >= first ? began : null,
        pairs: known.slice(0, PAIRS_SAID).map(({ who, name = null, family, cards, ranOut, minutes }) => ({ who, name, family, cards, ranOut, minutes }))
      });
      if (said?.status === 'made') await count.tell(sunday);
    } finally { passing = false; }
  }
  return { pass };
}
