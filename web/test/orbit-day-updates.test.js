// "Updates go in by themselves, by day" on the page: its row in Switches, the Overview's line
// with Turn off, Back on and Leave off (src/lib/orbit/let-in.js, LetIn.jsx), and the card's words
// while it counts (loops.js). Every commit, device and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dayLine, nightLine, BY_DAY_META, DAY_HOW, DAY_REST, DAY_BACK, DAY_BACK_DONE, DAY_BACK_NIGHT, DAY_STOPPED, LET_IN_META, STOPPED } from '../src/lib/orbit/let-in.js';
import { healCards } from '../src/lib/orbit/loops.js';
import { choiceLabel, doneNote, switchesView, DAY_ROW, DAY_ABOUT, DAY_ON_ABOUT, NOT_SET_UP, NOT_APPROVER, SWITCH_VIEW } from '../src/lib/orbit/switches.js';
import { DAY_END_WHY, DAY_START_WHY, DAY_FROM_HOUR, DAY_UNTIL_HOUR, DAY_ROW as SERVER_ROW } from '../../server/lib/updates-day.mjs';
import { WHY_WORDS } from '../../server/lib/heal.mjs';
import { timedWaitsWords } from '../../server/lib/heal-restart.mjs';
import { HELD_WHYS } from '../../server/lib/restart-text.mjs';

const at = (d, h, m = 0) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(23, 14, 30), ELEVEN = at(23, 23), SEVEN = at(24, 7);
const ID = '0123456789abcdef';
const day = (x = {}) => ({ id: ID, on: true, hours: true, next: ELEVEN, at: at(22, 9, 5), ended: null, waits: null, went: [], ...x });
const stopped = (why, when = at(23, 13, 12), x = {}) => day({ on: false, hours: false, ended: { at: when, why }, ...x });
const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const card = (x = {}) => healCards({ proposals: [{ id: 'b'.repeat(32), name: 'JarvisOS', class: 'restart-due', tier: 'T2', merges: 1, files: 1, from: 'a1a1a1a', to: 'b2b2b2b', updates: ['An invented fix'], putInAt: NOW - 60e3, actions: ['restart-control-room'], state: 'waiting', announcedAt: null, pushWait: 'night', canAct: true, canDecline: true, ...x }] }, NOW)[0];

test('with no day\'s yes there is no line: null, undefined, a list, a line with no id', () => {
  for (const none of [null, undefined, [], {}, 'on', true, { on: true }, { id: 7, on: true }]) assert.equal(dayLine(none, NOW), null, JSON.stringify(none));
});

test('on, in its hours: until when, what went in today, and its way off', () => {
  assert.deepEqual(dayLine(day(), NOW), { title: 'Updates go in by themselves until 11 PM', sub: DAY_HOW, stop: ID, back: false, bad: false });
  assert.equal(DAY_HOW, 'JarvisOS updates itself at quiet moments, with no tap. It stops at the first trouble.');
  assert.equal(dayLine(day({ went: [{ at: at(23, 9, 42), to: 'b2b2b2b' }] }), NOW).sub, '1 went in today, at 9:42 AM.');
  assert.equal(dayLine(day({ went: [{ at: at(23, 9, 42), to: 'b2b2b2b' }, { at: at(23, 13, 5), to: 'c3c3c3c' }, { at: at(23, 14, 1), to: 'd4d4d4d' }] }), NOW).sub, '3 went in today, the last at 2:01 PM.');
  // One it called off, for a reason in the server's words.
  const waits = 'an invented reason';
  assert.equal(dayLine(day({ waits }), NOW).sub, 'The last try was called off: an invented reason. It tries again about every ten minutes.');
  assert.equal(dayLine(day({ waits, went: [{ at: at(23, 9, 42), to: 'b2b2b2b' }] }), NOW).sub, '1 went in today, at 9:42 AM. The last try was called off: an invented reason. It tries again about every ten minutes.');
  for (const odd of [null, undefined, '', 7]) assert.equal(dayLine(day({ waits: odd }), NOW).sub, DAY_HOW);
  // One that is due and not in (12-25): since when, and what for; or what called the last try off.
  const held = { since: at(23, 13, 40), why: 'an invented reason', off: false };
  assert.equal(dayLine(day({ held }), NOW).sub, 'An update has waited since 1:40 PM: an invented reason.');
  assert.equal(dayLine(day({ held, went: [{ at: at(23, 9, 42), to: 'b2b2b2b' }] }), NOW).sub, '1 went in today, at 9:42 AM. An update has waited since 1:40 PM: an invented reason.');
  assert.equal(dayLine(day({ held: { ...held, off: true } }), NOW).sub, 'The last try was called off: an invented reason. It tries again about every ten minutes.');
  assert.equal(dayLine(day({ held, waits: 'another one' }), NOW).sub, 'An update has waited since 1:40 PM: an invented reason.', 'what it waits for now, said once');
  assert.equal(dayLine(day({ held: { ...held, since: 'x' } }), NOW).sub, 'An update waits: an invented reason.', 'no time made up');
  for (const off of [1, 'true', {}, null, undefined]) assert.match(dayLine(day({ held: { ...held, off } }), NOW).sub, /^An update has waited since/, String(off));
  // One that lasted the night keeps when it began, and says which day that was.
  const since = (d, h, m) => dayLine(day({ held: { ...held, since: at(d, h, m) } }), NOW).sub;
  assert.equal(since(22, 21, 10), 'An update has waited since 9:10 PM yesterday: an invented reason.');
  assert.equal(since(22, 23, 59), 'An update has waited since 11:59 PM yesterday: an invented reason.');
  assert.equal(since(23, 0, 1), 'An update has waited since 12:01 AM: an invented reason.', 'today has no day');
  assert.equal(since(21, 9, 5), 'An update has waited since 9:05 AM on Monday: an invented reason.');
  assert.equal(since(17, 9, 5), 'An update has waited since 9:05 AM on Thursday: an invented reason.');
  assert.equal(since(16, 9, 5), 'An update has waited since 9:05 AM on December 16: an invented reason.', 'a week back the weekday would be the wrong one');
  assert.equal(since(24, 9, 5), 'An update has waited since 9:05 AM: an invented reason.', 'a time ahead of this page\'s clock names no day');
  assert.equal(dayLine(day({ held: { ...held, since: at(22, 21, 10), off: true } }), NOW).sub, 'The last try was called off: an invented reason. It tries again about every ten minutes.');
  for (const odd of [null, undefined, 'x', 7, [], {}, { since: NOW }, { since: NOW, why: '' }, { since: NOW, why: 7 }]) assert.equal(dayLine(day({ held: odd }), NOW).sub, DAY_HOW, JSON.stringify(odd));
  // What is no time is not counted, and a list that is none is none.
  assert.equal(dayLine(day({ went: [{ at: 'x' }, null, {}] }), NOW).sub, DAY_HOW);
  assert.equal(dayLine(day({ went: 'many' }), NOW).sub, DAY_HOW);
});

test('on, outside its hours: when it begins again, and that the card waits until then', () => {
  const night = at(23, 23, 20);
  assert.deepEqual(dayLine(day({ hours: false, next: SEVEN }), night), { title: 'Updates go in by themselves again at 7 AM', sub: DAY_REST, stop: ID, back: false, bad: false });
  // True with the night's yes on too, which this line does not know of.
  assert.equal(DAY_REST, 'Until then an update waits for your tap, unless you let updates in for the night.');
  assert.equal(dayLine(day({ hours: false, next: SEVEN, went: [{ at: at(23, 9, 42), to: 'b2b2b2b' }] }), night).sub, `1 went in today, at 9:42 AM. ${DAY_REST}`);
  // Nothing that is called off or waits is said at night: nothing is tried then.
  assert.doesNotMatch(dayLine(day({ hours: false, next: SEVEN, waits: 'an invented reason', held: { since: NOW, why: 'an invented reason', off: false } }), night).sub, /invented/);
  // Only the plain true says that it is on, or in its hours.
  for (const hours of [1, 'true', 'yes', {}, null, undefined]) assert.equal(dayLine(day({ hours, next: SEVEN }), night).title, 'Updates go in by themselves again at 7 AM', String(hours));
  for (const on of [1, 'true', 'on', {}, null, undefined]) assert.equal(dayLine(day({ on }), NOW), null, String(on));
});

test('a page that lost the server never goes on saying its hours are on', () => {
  // The server said "until 11 PM"; the page's own clock is past it.
  const late = dayLine(day(), at(23, 23, 0));
  assert.deepEqual([late.title, late.sub, late.stop], ['Updates go in by themselves by day', 'Outside its hours an update waits for your tap, unless you let updates in for the night.', ID]);
  assert.doesNotMatch(dayLine(day({ held: { since: NOW, why: 'an invented reason', off: false } }), at(23, 23, 0)).sub, /invented/);
  assert.equal(dayLine(day({ hours: false, next: SEVEN }), at(24, 7, 0)).title, 'Updates go in by themselves by day');
  for (const next of [null, undefined, 'x', NaN]) assert.equal(dayLine(day({ next }), NOW).title, 'Updates go in by themselves by day', String(next));
});

test('stopped by something other than his tap: since when and why, with Back on and Leave off', () => {
  assert.deepEqual(dayLine(stopped('trouble'), NOW), { title: 'Updates wait for your tap again', sub: `Since 1:12 PM: an update had trouble. ${DAY_BACK}`, stop: ID, back: true, bad: true });
  assert.equal(DAY_BACK, 'Back on lets them go in by themselves again, with Face ID. Leave off keeps the card.');
  // Days later it is still there, and says which day.
  assert.match(dayLine(stopped('trouble', at(22, 13, 12)), NOW).sub, /^Since 1:12 PM on Tuesday: /);
  assert.match(dayLine(stopped('trouble', at(17, 13, 12)), NOW).sub, /^Since 1:12 PM on Thursday: /);
  assert.match(dayLine(stopped('trouble', at(16, 13, 12)), NOW).sub, /^Since 1:12 PM on December 16: /);
  assert.match(dayLine(stopped('trouble', at(23, 13, 12)), at(24, 0, 5)).sub, /^Since 1:12 PM on Wednesday: /, 'just past midnight is another day');
  // Every reason the server may give has words. Drawn as trouble: an update's, one that did not
  // stay up at first, and a start that nothing explains. A planned fire drill's return and the
  // Mac starting say so, calmly (12-25).
  for (const why of Object.keys(DAY_END_WHY).filter(w => w !== 'owner')) {
    const l = dayLine(stopped(why), NOW);
    assert.equal(l.sub, `Since 1:12 PM: ${DAY_STOPPED[why] ?? STOPPED[why]}. ${DAY_BACK}`, why);
    assert.deepEqual([l.back, l.stop, l.bad], [true, ID, why === 'trouble' || why === 'unsteady' || why === 'start'], why);
  }
  for (const why of Object.keys(DAY_END_WHY)) assert.ok(Object.hasOwn(DAY_STOPPED, why) || Object.hasOwn(STOPPED, why), why);
  assert.deepEqual(Object.keys(DAY_STOPPED), ['trouble', 'unsteady', ...DAY_START_WHY], "the server's own keys for a start, and for an update that did not stay up at first");
  assert.deepEqual(dayLine(stopped('unsteady'), NOW), { title: 'Updates wait for your tap again', sub: `Since 1:12 PM: an update went in, and JarvisOS then stopped and started once more before the update was checked. ${DAY_BACK}`, stop: ID, back: true, bad: true });
  assert.equal(Object.hasOwn(STOPPED, 'unsteady'), false, 'the night\'s yes has no such end');
  for (const words of Object.values(DAY_STOPPED)) assert.doesNotMatch(words, /restart/i);
  assert.equal(dayLine(stopped('drill'), NOW).sub, `Since 1:12 PM: a fire drill took JarvisOS down and brought it back, and every start like that turns this off. ${DAY_BACK}`);
  assert.equal(dayLine(stopped('reboot'), NOW).sub, `Since 1:12 PM: the Mac mini started up again, and every start like that turns this off. ${DAY_BACK}`);
  assert.equal(dayLine(stopped('start'), NOW).sub, `Since 1:12 PM: JarvisOS stopped and started again with no update under way. ${DAY_BACK}`);
  // The night's line keeps its own words: its yes ends as trouble for a start too.
  assert.equal(STOPPED.trouble, 'an update had trouble, or JarvisOS did not stay up');
  assert.match(dayLine(stopped('toString'), NOW).sub, /the Mac gave no reason/);
  assert.equal(dayLine(day({ on: false, ended: { at: null, why: 'trouble' } }), NOW).sub, `An update had trouble. ${DAY_BACK}`);
  // His own tap, or no end that can be read: nothing.
  assert.equal(dayLine(stopped('owner'), NOW), null);
  for (const ended of [null, undefined, {}, { at: NOW }, { at: NOW, why: 7 }]) assert.equal(dayLine(day({ on: false, ended }), NOW), null, JSON.stringify(ended));
});

test('the card while the day\'s yes counts: it goes in by itself today, and Update now is still there', () => {
  const c = card({ timed: true, byDay: true, pushWait: 'by-day' });
  assert.equal(c.what, 'This goes in by itself at a quiet moment, with no tap. Update now puts it in at once.');
  assert.match(c.meta, /goes in by itself today$/);
  assert.deepEqual([BY_DAY_META, LET_IN_META], ['goes in by itself today', 'goes in by itself tonight']);
  assert.ok(c.heal.actions.some(a => a.label === 'Update now'));
  // Each of the day's own two reasons, in the server's words.
  for (const why of ['upload', 'undo']) {
    const w = card({ timed: true, byDay: true, pushWait: 'by-day', timedWaits: WHY_WORDS[why] });
    assert.equal(w.what, `This goes in by itself at a quiet moment, with no tap. It waits for now: ${WHY_WORDS[why]}. Update now puts it in at once.`);
  }
  // With the row off the card is the one it was: these fields are not sent, and nothing reads them.
  assert.deepEqual(card(), card({ byDay: undefined }));
  assert.match(card().what, /^Tap Update now when it suits you\./);
});

test('its row in Switches: off until he turns it on, what it does in one line, and on with the day it was given', () => {
  assert.equal(DAY_ROW, SERVER_ROW);
  assert.deepEqual([DAY_FROM_HOUR, DAY_UNTIL_HOUR], [7, 23], 'the hours in these words are the server\'s');
  const view = row => switchesView({ store: 'none', approver: true, passkey: true, rows: [{ id: 'day', at: null, by: null, odd: false, can: true, from: 'own', ...row }], notReady: [] });
  const off = view({ value: 'off' }).rows[0];
  assert.deepEqual([off.id, off.name, off.state, off.source, off.choices.map(c => choiceLabel(off, c))], ['day', 'Updates go in by themselves, 7 AM to 11 PM', 'off', DAY_ABOUT, ['Turn it on']]);
  assert.match(DAY_ABOUT, /^Off until you turn it on here\. While it is on, a JarvisOS update that has landed goes in by itself between 7 AM and 11 PM, at a quiet moment, with no tap on Update now\./);
  assert.match(DAY_ABOUT, /The first trouble stops it until you turn it back on\. At night the card waits for you as before, unless you let updates in for the night\.$/);
  assert.match(DAY_ON_ABOUT, / At night the card waits for you as before, unless you let updates in for the night\.$/);
  const on = view({ value: 'on', at: at(22, 9, 5) }).rows[0];
  assert.deepEqual([on.state, on.choices.map(c => choiceLabel(on, c))], ['on', ['Turn it off']]);
  assert.match(on.source, /^Turned on with Face ID, .*9:05 AM\. It stays on until you turn it off, here or on the Overview's line, or until the first trouble stops it\./);
  assert.equal(view({ value: 'on' }).rows[0].source, DAY_ON_ABOUT, 'no time made up');
  // Not to be changed: said, and no button.
  const stuck = view({ value: 'off', can: false }).rows[0];
  assert.deepEqual([stuck.source, stuck.choices], [NOT_SET_UP, []]);
  const reader = switchesView({ store: 'none', approver: false, passkey: false, rows: [{ id: 'day', value: 'off', from: 'own', at: null, by: null, odd: false, can: true }], notReady: [] });
  assert.deepEqual([reader.no, reader.rows[0].choices], [NOT_APPROVER, []]);
  // A value this page does not know is not drawn at all.
  assert.deepEqual(view({ value: 'always' }).rows, []);
  assert.equal(doneNote('day', 'on'), 'Done: Updates go in by themselves, 7 AM to 11 PM is now "on". It counts from now.');
  assert.equal(SWITCH_VIEW.at(-1).id, 'day');
  assert.deepEqual(SWITCH_VIEW.at(-1).values, [{ value: 'off', words: 'off' }, { value: 'on', words: 'on' }], 'off first, as the server has it');
});

test('no word of it says restart; "Restart Jarvis" stays Jarvis\'s own', () => {
  const words = [BY_DAY_META, DAY_HOW, DAY_REST, DAY_BACK, DAY_BACK_DONE, DAY_ABOUT, DAY_ON_ABOUT, doneNote('day', 'on'), doneNote('day', 'off')];
  const states = [day(), day({ went: [{ at: NOW, to: 'b2b2b2b' }] }), day({ waits: WHY_WORDS.upload }), day({ waits: WHY_WORDS.undo }), day({ hours: false, next: SEVEN }), day({ next: null }), ...Object.keys(DAY_END_WHY).map(why => stopped(why)),
    // Every reason an update can wait for, in the words the server sends ("Restart Jarvis" is Jarvis's own).
    ...HELD_WHYS.filter(k => k !== 'recover').map(k => timedWaitsWords(k)).flatMap(why => [day({ held: { since: NOW, why, off: false } }), day({ held: { since: NOW, why, off: true } })])];
  assert.equal(timedWaitsWords('recover'), 'Restart Jarvis is running');
  for (const s of states) { const l = dayLine(s, NOW); if (l) words.push(l.title, l.sub); }
  for (const s of [{ timed: true, byDay: true, pushWait: 'by-day' }, { timed: true, byDay: true, pushWait: 'by-day', timedWaits: WHY_WORDS.upload }, { timed: true, byDay: true, pushWait: 'by-day', timedWaits: WHY_WORDS.undo }]) { const c = card(s); words.push(c.title, c.what, c.meta, ...c.heal.actions.map(a => a.label)); }
  assert.ok(words.length > 30);
  for (const w of words) { assert.equal(typeof w, 'string'); assert.doesNotMatch(w, /restart/i, w); }
  const jsx = src('LetIn.jsx');
  const part = jsx.slice(jsx.indexOf('export function DayLine'));
  assert.doesNotMatch(part.replace(/^\s*\/\/.*$/gm, ''), /restart/i);
});

test('one yes over while the other still lets updates in: the line says until when, or by day, and never that they wait now', () => {
  const EVENING = at(23, 21, 0), SEVEN_NEXT = at(24, 7, 0), ID2 = 'f'.repeat(16);
  const night = x => ({ id: ID2, on: true, at: at(23, 19, 0), until: SEVEN_NEXT, ended: null, went: [], updates: [], merges: null, ...x });
  assert.deepEqual(dayLine(stopped('trouble'), EVENING, night()), {
    title: 'Updates no longer go in by themselves by day', sub: `Since 1:12 PM: an update had trouble. Until 7 AM they still do, as you let them in for the night. ${DAY_BACK_NIGHT}`, stop: ID, back: true, bad: true
  });
  assert.equal(DAY_BACK_NIGHT, 'Back on lets them go in by day again too, with Face ID. Leave off keeps the card by day.');
  // Off, over by this page's own clock, or nothing that can be read: they do wait, as before.
  const plain = dayLine(stopped('trouble'), EVENING);
  assert.equal(plain.title, 'Updates wait for your tap again');
  for (const none of [night({ on: false }), night({ on: 'yes' }), night({ until: EVENING }), night({ until: 'x' }), null, undefined, 'on', {}]) assert.deepEqual(dayLine(stopped('trouble'), EVENING, none), plain, JSON.stringify(none));
  // While the day's is on its line needs none of it.
  assert.deepEqual(dayLine(day(), NOW, night()), dayLine(day(), NOW));
  // The other way round: the night's over, with the day's on.
  const over = (why, x = {}) => night({ on: false, ended: { at: at(24, 1, 12), why }, ...x }), MORNING = at(24, 8, 0);
  assert.deepEqual(nightLine(over('trouble'), MORNING, day()), {
    title: 'Updates are no longer let in for the night', sub: 'Since 1:12 AM: an update had trouble, or JarvisOS did not stay up. By day, from 7 AM to 11 PM, they still go in by themselves.', stop: null, bad: true
  });
  const went = nightLine(over('device', { went: [{ at: at(23, 23, 42), to: 'b2b2b2b' }] }), MORNING, day());
  assert.deepEqual([went.title, went.sub], ['Overnight: updated at 11:42 PM', 'They are no longer let in for the night since 1:12 AM: the device that allowed it may no longer approve. By day, from 7 AM to 11 PM, they still go in by themselves.']);
  for (const none of [day({ on: false }), day({ on: 1 }), null, undefined, 'on', {}]) assert.equal(nightLine(over('trouble'), MORNING, none).title, 'Updates wait for your tap again', JSON.stringify(none));
  assert.equal(nightLine(over('owner'), MORNING, day()), null, 'his own tap still needs no line');
  assert.deepEqual(nightLine(over('time'), MORNING, day()), nightLine(over('time'), MORNING), 'nor does its own end');
  const jsx = src('LetIn.jsx');
  assert.ok(jsx.includes('const line = nightLine(night, now, day);'));
});

test('LetIn.jsx: Turn off and Leave off are the stop route with the line\'s own id; Back on is the row\'s change, and nothing else turns it on', () => {
  const jsx = src('LetIn.jsx');
  const part = jsx.slice(jsx.indexOf('export function DayLine')).replace(/^\s*\/\/.*$/gm, '');
  assert.ok(part.includes('const line = dayLine(day, now, night);'));
  assert.ok(part.includes("stopUpdates(line.stop)"), 'the id the server sent');
  assert.ok(part.includes("setSwitch({ row: DAY_ROW, value: 'on', from: 'off' })"), 'the Switches change, with its Face ID');
  assert.equal(part.split('setSwitch(').length, 2, 'once');
  assert.equal(part.split('stopUpdates(').length, 2, 'once');
  assert.ok(!/letUpdatesIn|fetch\(|localStorage|sessionStorage/.test(part), 'no other request, and nothing kept on the device');
  assert.ok(part.includes("{line.back && <button type=\"button\" className=\"o-btn\" disabled={busy !== null || still.held} onClick={() => { if (still.free()) on(); }}>"), 'Back on only when the line offers it');
  assert.ok(part.includes("{line.stop && <button type=\"button\" className=\"o-btn\" disabled={busy !== null || still.held} onClick={() => { if (still.free()) off(); }}>"), 'the other button never turns anything on');
  assert.match(part, /line\.back \? 'Leave off' : 'Turn off'/);
  assert.equal(part.split('aria-label="Updates by day"').length, 3, 'the line, and what is said once it is gone');
  // The row's change is the Switches' own request: a challenge, Face ID, the set.
  const api = src('switchesApi.js');
  assert.ok(api.includes("const { publicKey } = await post('challenge', change);\n  const cred = await navigator.credentials.get({ publicKey: requestOptions(publicKey) });\n  return post('set', { ...change, touch: window.navigator.maxTouchPoints > 1, ...assertion(cred) });"));
  // The night's line is as it was.
  const night = jsx.slice(jsx.indexOf('export function NightLine'), jsx.indexOf('// "Updates go in by themselves, by day"'));
  assert.ok(!/DayLine|dayLine|setSwitch|DAY_ROW/.test(night));
  assert.deepEqual(nightLine(null, NOW), null);
});

test('Overview.jsx: the day\'s line sits under the night\'s, above Since, and reads only what the server sent', () => {
  const jsx = src('Overview.jsx');
  const a = jsx.indexOf('<NightLine night={payload?.loops?.night ?? null} day={payload?.loops?.day ?? null} now={now} onChanged={onChanged} />');
  const b = jsx.indexOf('<DayLine day={payload?.loops?.day ?? null} night={payload?.loops?.night ?? null} now={now} onChanged={onChanged} />');
  const c = jsx.indexOf('{away && <Since ');
  assert.ok(a > 0 && a < b && b < c, 'in that order');
  assert.equal(jsx.split('<DayLine ').length, 2);
  const css = src('let-in.css');
  assert.match(css, /\.o-night \.o-btn \{ min-height: 44px; \}/, 'a finger\'s height');
  assert.match(css, /\.o-night-btns \{ display: flex; flex-wrap: wrap; gap: 8px; min-width: 0; \}/, 'two buttons wrap on a phone');
});
