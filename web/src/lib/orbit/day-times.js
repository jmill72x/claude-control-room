// The times offered by Remind me (reminders.js) and Stepping out (stepping-out.js), and the date and
// time box both have. Times here are this device's own clock's, which is the one he picks by.
// Checked by web/test/orbit-day-times.test.js.
import { localToday } from '../due.js';
import { clock } from './page.js';
import { shortDay } from './put-off.js';

export const MIN = 60e3;
export const HOUR = 60 * MIN;
export const MAX_DAYS = 30;
const MORNING = 8, EVENING = 19;
const pad = n => String(n).padStart(2, '0');
const onDay = (now, days, h) => { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h).getTime(); };

// The evening and the morning, each { key, at }, the soonest first. The evening is 7 PM while that
// is over an hour away, and then tomorrow's. The morning, 8 AM, is the next one he wakes to: after
// midnight, until 5, that is this one.
export function laterTimes(now) {
  const evening = onDay(now, 0, EVENING);
  return [
    { key: 'evening', at: evening - now > HOUR ? evening : onDay(now, 1, EVENING) },
    { key: 'morning', at: onDay(now, new Date(now).getHours() < 5 ? 0 : 1, MORNING) }
  ].sort((a, b) => a.at - b.at);
}
// "This evening", "Tomorrow morning", by the day it is now. One whose day is over is just "Evening",
// beside its date.
export function dayLabel({ key, at }, now) {
  const day = localToday(new Date(at));
  const word = day === localToday(new Date(now)) ? 'This' : day === localToday(new Date(onDay(now, 1, 12))) ? 'Tomorrow' : null;
  return word === null ? `${key[0].toUpperCase()}${key.slice(1)}` : `${word} ${key}`;
}

// The clock's time, with the zone beside it in the hour that comes twice when the clocks go back.
export function clockWords(at) {
  if (clock(at) !== clock(at - HOUR) && clock(at) !== clock(at + HOUR)) return clock(at);
  const zone = new Intl.DateTimeFormat('en-US', { hour: 'numeric', timeZoneName: 'short' }).formatToParts(at).find(p => p.type === 'timeZoneName')?.value;
  return zone ? `${clock(at)} ${zone}` : clock(at);
}
// "Tue, Dec 22, 7:00 PM": the day beside every word like Tomorrow, since that is what is meant.
export const dayTime = at => `${shortDay(localToday(new Date(at)))}, ${clockWords(at)}`;

// A time as the date and time box holds it, and back: null for an empty or half-typed one. A time
// that a change of the clocks skips comes back as the one an hour on, which is what is shown.
export const boxValue = t => { const d = new Date(t); return `${localToday(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export function pickedAt(value) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(String(value ?? ''));
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}
// Why a picked time can't be taken, or null; `last` is the latest one that can.
export function whyNot(t, now, last) {
  if (t === null) return 'Pick a day and a time';
  if (t <= now) return 'That time has passed';
  return t > last ? `${MAX_DAYS} days ahead at most` : null;
}
