// "Your dates in Calendar" in Chat's settings (lib/orbit/dates.js, orbit/DatesRow.jsx). The address is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ABOUT, addressOf, CARE, datesView, DATES_PATH, LOOPBACK, NOT_NOW, OLDER, SEEN, TITLE } from '../src/lib/orbit/dates.js';
import { placeOf } from '../src/lib/orbit/go-there.js';

const ORIGIN = 'https://mini.example.test';
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const src = f => read(f).replace(/^\s*(?:\/\/|\{\/\*).*$/gm, '');
const view = (status, kind = 'iphone', origin = ORIGIN) => datesView({ status, kind, origin });

test('the address is the page\'s own server\'s', () => {
  assert.equal(addressOf(ORIGIN), 'https://mini.example.test/api/dates.ics');
  assert.match(read('../server/lib/dates-routes.mjs'), new RegExp(`DATES_PATH = '${DATES_PATH.replace('.', '\\.')}'`));
});

test('each device is told where to paste it', () => {
  for (const kind of ['iphone', 'ipad']) assert.match(view(200, kind).how, /Calendars, Add Calendar, Add Subscription Calendar/);
  assert.match(view(200, 'mac').how, /File, New Calendar Subscription/);
  for (const kind of ['other', 'gadget', 'constructor', null]) assert.deepEqual(view(200, kind), { state: 'ready', address: addressOf(ORIGIN), how: 'Paste it in your calendar app, where it adds a calendar by its address.' });
});

test('copying is the one way: no webcal address anywhere in the row', () => {
  for (const f of ['src/lib/orbit/dates.js', 'src/orbit/DatesRow.jsx']) assert.doesNotMatch(src(f), /webcal|<a |href/, f);
});

test('no address is handed out until the server has given the calendar: an older one says so, any other answer to look again', () => {
  assert.deepEqual(view(null), { state: 'asking' });
  assert.deepEqual(view(404), { state: 'none', line: OLDER, again: true });
  for (const status of [0, 401, 421, 500, 502, 503]) assert.deepEqual(view(status), { state: 'none', line: NOT_NOW, again: true }, String(status));
});

test('opened on the Mac mini by a loopback name: no address, whatever the server says, and what to open instead', () => {
  for (const origin of ['http://127.0.0.1:8322', 'http://localhost:8322', 'http://[::1]:8322', 'https://localhost', 'http://LOCALHOST:8322']) {
    for (const status of [null, 200, 404, 0]) assert.deepEqual(view(status, 'mac', origin), { state: 'none', line: LOOPBACK, again: false }, origin);
  }
  for (const origin of [ORIGIN, 'https://localhost.example.test', 'https://mini-127-0-0-1.example.test']) assert.equal(view(200, 'mac', origin).state, 'ready', origin);
  assert.match(LOOPBACK, /tailnet name/);
});

test('the row says what the calendar holds, and who else on the device sees it', () => {
  assert.match(ABOUT, /title and where it is done/);
  assert.match(SEEN, /widgets/);
  assert.match(SEEN, /any app you let read your calendars/);
  for (const words of ['{ABOUT}', '{SEEN}', '{CARE}']) assert.ok(src('src/orbit/DatesRow.jsx').includes(words), words);
  assert.match(CARE, /iCloud/);
});

test('the row: it reads the address and no more, copies in the tap itself, and Take me there names it by its heading', () => {
  const row = src('src/orbit/DatesRow.jsx');
  assert.equal(row.match(/fetch\(/g).length, 1);
  assert.match(row, /fetch\(DATES_PATH, \{ cache: 'no-store', signal: /);
  assert.doesNotMatch(row, /method:|localStorage|sessionStorage|dangerously|console\./);
  assert.match(row, /const copy = async \(\) => \{\s*const ok = await writeClip\(window\.navigator, view\.address\);/, 'nothing waits before the clipboard');
  assert.deepEqual(placeOf('open:calendar'), { word: 'calendar', name: TITLE, part: 'o-dates-title', near: null });
  assert.match(src('src/orbit/Chat.jsx'), /<NewHereRow \/>\s*<DatesRow \/>/);
});
