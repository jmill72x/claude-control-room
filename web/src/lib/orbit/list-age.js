// Whether Needs you may say that nothing waits (NEXT §166). A re-read that fails leaves the old
// list on the page, so a zero, or "Your list is empty.", may only mean that nothing was read
// lately. So with a read that is old, or being made again as the page comes back:
// - a zero that came from it is a dash, in the count and on its tile;
// - an empty list says that it isn't known, with the time of the last read, or that it is being
//   checked;
// - cards still show, under one line that says as of when.
// The times and the limits are the top line's (awake.js, your-word.js, wordLine).
// Plain functions, checked by web/test/orbit-list-age.test.js; waiting.js uses them.
import { readState } from './awake.js';
import { readWords } from './your-word.js';

// Which read each tile's number comes from. The post drafts have a read and words of their own.
const FROM = { word: ['board'], due: ['board'], decide: ['board'], push: ['dash'], alerts: ['dash'], heals: ['dash'], posts: [] };
const NAMES = { board: 'the board', dash: 'the alerts' };
const BOTH = ['board', 'dash'];

// Both reads as they stand: `at` when each last began, `state` from awake.js. An answer that has
// not come at all (null) is being checked.
export const listAge = ({ boardAt, dashAt, since, now }) => ({
  now,
  board: { at: boardAt, state: readState(boardAt, { now, since }) },
  dash: { at: dashAt, state: readState(dashAt, { now, since }) }
});

// The reads behind a filter: a tile's, a place's (the board's asks), or both for the whole list.
const readsOf = filter => (filter === null ? BOTH : FROM[filter] ?? ['board']);

// 'ok', 'checking' or 'old' for a filter. No age at all is 'ok': a caller that doesn't ask.
export function ageState(age, filter = null) {
  if (!age) return 'ok';
  const states = readsOf(filter).map(k => age[k].state);
  return states.includes('old') ? 'old' : states.includes('checking') ? 'checking' : 'ok';
}

const lastRead = (age, filter) => readWords(readsOf(filter).filter(k => age[k].state === 'old').map(k => ({ name: NAMES[k], at: age[k].at })), age.now);

// A number that may be shown: a zero from a read that isn't good is null, drawn as a dash.
export const sureCount = (n, age, filter) => (n === 0 && ageState(age, filter) !== 'ok' ? null : n);

// What an empty list says in place of "nothing", or null when it may say so.
export function unsureEmpty(age, filter = null) {
  const state = ageState(age, filter);
  if (state === 'ok') return null;
  if (state === 'checking') return filter === null ? 'Checking your list…' : 'Checking…';
  return `${filter === null ? "Your list isn't known" : 'Not known'}: ${lastRead(age, filter).words}.`;
}

// The line over the cards of an old list, or null.
export function asOfLine(age) {
  if (ageState(age) !== 'old') return null;
  const { time, names, verb } = lastRead(age, null);
  return `This list is as of ${time}, when ${names} ${verb} last read.`;
}
