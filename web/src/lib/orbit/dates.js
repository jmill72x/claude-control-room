// "Your dates in Calendar", a part of Chat's settings (docs/readme/your-dates-in-calendar.md): the address
// of the owner's dates and what to do with it on the device in his hand. Plain functions; checked by
// web/test/orbit-dates.test.js and drawn by orbit/DatesRow.jsx.
export const DATES_PATH = '/api/dates.ics';
export const TITLE = 'Your dates in Calendar';
export const ABOUT = 'What waits for you on a set day, as a calendar named Jarvis. It holds each question\'s title and where it is done. Calendar only reads it, and what is done leaves it at the next refresh.';
export const SEEN = 'Your widgets, and any app you let read your calendars, show these titles too.';
export const CARE = 'If Calendar asks for an account and you pick iCloud, your other devices get it too: look there before you add it again. It refreshes while Tailscale is on.';
export const COPIED = 'Copied';
export const NOT_COPIED = 'Not copied. The address is selected, so you can copy it by hand.';
export const OLDER = 'This comes with the next update of JarvisOS.';
export const NOT_NOW = 'JarvisOS can\'t give the calendar right now. Look again in a moment.';
export const LOOPBACK = 'To add this, open JarvisOS by its tailnet name. This page was opened by a name that works only on the Mac mini.';

export const addressOf = origin => `${origin}${DATES_PATH}`;

// Where the address is pasted, in the Calendar app's own words.
const TOUCH = 'Then, in the Calendar app: Calendars, Add Calendar, Add Subscription Calendar. Paste it there.';
const HOW = Object.assign(Object.create(null), { iphone: TOUCH, ipad: TOUCH, mac: 'Then, in the Mac\'s Calendar: File, New Calendar Subscription. Paste it there.', other: 'Paste it in your calendar app, where it adds a calendar by its address.' });

// Names that mean the machine asking: an address with one would send a phone, or an iCloud calendar, to itself.
const LOOPBACK_NAMES = ['127.0.0.1', 'localhost', '[::1]'];

// `status`: the address's own answer to this page (an HTTP status), 0 for none, null until it is there.
// A server from before this has no such address, and the page is there before the server is updated.
export function datesView({ status, kind, origin }) {
  if (LOOPBACK_NAMES.includes(new URL(origin).hostname)) return { state: 'none', line: LOOPBACK, again: false };
  if (status === null) return { state: 'asking' };
  if (status !== 200) return { state: 'none', line: status === 404 ? OLDER : NOT_NOW, again: true };
  return { state: 'ready', address: addressOf(origin), how: HOW[kind] ?? HOW.other };
}
