// "Discord: what is left" on the page (src/lib/orbit/retire.js, Retire.jsx, useLandOn.js; NEXT §210):
// the one line, each row's words in each state, and what a button does. Everything is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { briefName, cleanRetire, retireView, dayWords, STATE_WORDS, PLACES, FOOT, NO_STEPS, OFF_LINE, RETIRE_OLD_MS, countLines, SENT_MEANS, CANT_COUNT } from '../src/lib/orbit/retire.js';
import { ROWS } from '../../server/lib/retire.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const at = (d, h = 9) => new Date(2031, 5, d, h).getTime();
const NOW = at(18, 14); // Wed, June 18
const DONE = {
  backup: { at: at(12) }, iphone: { name: 'A phone' }, feeds: { at: at(17) }, drill: { at: at(15), alert: 'yes' }, days: { of: 7, day: 7, clean: 7, alerts: 23, critical: 2, ntfy: 0, late: 0, lost: 0, miss: null, stop: null, today: false }, channel: { version: '9.8.7' }, agents: { of: 3, quietest: { name: 'Quill', at: at(8), since: at(1) } },
  'step-1': { name: 'The kiln runs alone', of: 2, ready: 2, missing: 0 }
};
const row = (id, o = {}) => ({ id, state: 'done', ...DONE[id], ...o });
const answer = (over = {}, o = {}) => ({ state: 'left', at: NOW, switch: 'none', steps: true, rows: [...ROWS, 'step-1'].map(id => row(id, over[id])), ...o });
const view = (over, o) => retireView(cleanRetire(answer(over, o)), NOW);
const say = (id, o) => view({ [id]: o }).rows.find(r => r.key === id);

test('the one line: what is done, and the first thing that is not', () => {
  const v = view({ drill: { state: 'open', why: 'none' }, agents: { state: 'open', why: 'never', never: ['Moss'] }, 'step-1': { state: 'open' } });
  assert.equal(v.line, 'Switching Discord off: 5 of 8 done. Next: the fire drill, 15 minutes on your phone.');
  assert.deepEqual(v.rows.map(r => r.mark), ['Done', 'Done', 'Done', 'Not yet', 'Done', 'Done', 'Not yet', 'Not yet']);
});
test('a row that can\'t be read is never counted, and never named as the next step', () => {
  const v = view({ backup: { state: 'unknown' }, 'step-1': { state: 'open' } });
  assert.equal(v.line, 'Switching Discord off: 6 of 8 done. Next: Jarvis\'s step, "The kiln runs alone".');
  assert.equal(view({ backup: { state: 'unknown' }, feeds: { state: 'unknown' } }).line, 'Switching Discord off: 6 of 8 done. Can\'t tell now: Backup alerts and Feeds and alerts in JarvisOS only.');
  assert.equal(view({ backup: { state: 'unknown' }, feeds: { state: 'unknown' }, drill: { state: 'unknown' } }).line, 'Switching Discord off: 5 of 8 done. Can\'t tell about 3 of them now.');
  // A state this page does not know, or none, is not a tick either.
  for (const state of ['ready', 'toString', undefined, true]) assert.match(view({ backup: { state } }).line, /7 of 8 done\. Can't tell now/, String(state));
});
test('all done says no more than that: when to switch is his, and nothing says that it is enough', () => {
  assert.equal(view().line, 'Switching Discord off: 8 of 8 done. When to switch is yours to say.');
  assert.equal(view({}, { switch: 'waits' }).line, 'Switching Discord off: 8 of 8 done. Next: Jarvis\'s next start.');
  // No all-clear for a list without its steps, or a switch that is odd, unread, unknown here or not counted.
  const all = 'Switching Discord off: 8 of 8 done.';
  assert.equal(view({}, { steps: false }).line, `${all} Jarvis's own steps are not in this list yet.`);
  assert.deepEqual(view({}, { steps: false }).notes, [FOOT], 'said once');
  for (const [s, end] of [
    ['odd', 'Something is in the place of Discord\'s own switch, and it does not count as one.'],
    ['unknown', 'Whether Discord\'s own switch is made can\'t be read right now.'], ['toString', 'Whether Discord\'s own switch is made can\'t be read right now.'], [undefined, 'Whether Discord\'s own switch is made can\'t be read right now.'],
    ['unsaid', 'Discord\'s switch is made and Jarvis has started since. Check that the bot shows offline.'],
    ['kept', 'Discord\'s switch is made, but Jarvis\'s last start kept Discord on.']
  ]) for (const steps of [true, false]) {
    const v = view({}, { switch: s, steps });
    assert.equal(v.line, `${all} ${end}`, String(s));
    assert.deepEqual(v.notes, steps ? [FOOT] : [NO_STEPS, FOOT]);
  }
  assert.equal(/yours to say/.test(view({}, { steps: false, switch: 'waits' }).line), false);
  assert.equal(view({}, { switch: 'again' }).line, 'Switching Discord off: 8 of 8 done. Discord\'s own switch was made again. Jarvis\'s last start had already left Discord out.');
  const words = [src('lib/orbit/retire.js'), src('orbit/Retire.jsx')].join('\n').replace(/^\s*\/\/.*$/gm, '');
  assert.equal(/proven|condition|safe to|ready to switch|enough/i.test(words), false);
});

test('each row in words, and where it was read', () => {
  assert.deepEqual(view().rows.map(r => [r.name, r.line]), [
    ['Backup alerts', 'Set up, and your test arrived on Thu 06-12.'],
    ['Your iPhone counts for notifications', 'A phone is counted.'],
    ['Feeds and alerts in JarvisOS only', 'They left Discord yesterday.'],
    ['Fire drill', 'Passed on Sun 06-15. The backup alert arrived.'],
    ['Seven days with every alert sent', '7 days with every alert sent. On them and today: 23 alerts, all sent, 2 critical.'],
    ['Jarvis connected through JarvisOS', 'Connected, channel 9.8.7.'],
    ['Every agent\'s posts arrive in JarvisOS', 'All 3 have posted here. The quietest, Quill, last posted on Sun 06-08.'],
    ['The kiln runs alone', '2 of its 2 items on the board are done.']
  ]);
  for (const over of [{}, Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'unknown' }])), Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'open', why: 'new' }]))])
    for (const r of view(over).rows) assert.ok(r.from.length > 3 && r.line.endsWith('.') && !/undefined|null|NaN/.test(JSON.stringify([r.line, r.name, r.from, r.next ?? ''])), JSON.stringify(r));
  assert.ok(view(Object.fromEntries(ROWS.map(id => [id, { state: 'unknown' }]))).rows.slice(0, 7).every(r => r.mark === 'Can\'t tell' && r.button === null && r.next === null));
});
test('the seven days: how far they are, and what spoiled one', () => {
  const clock = (d, h, m) => new Date(2031, 5, d, h, m).getTime(), miss = { at: clock(17, 17, 35), critical: true, source: 'jarvis' };
  const said = o => { const v = view({ days: { state: 'open', day: 3, alerts: 6, critical: 1, ...o } }); return [v.rows[4].line, v.line.split('Next: ')[1]]; };
  assert.deepEqual(said({ why: 'days' }), ['Day 3 of 7. 6 alerts so far, all sent, 1 critical.', 'seven days with every alert sent, day 3 of 7.']);
  assert.equal(said({ why: 'days', day: 1, alerts: 0, critical: 0 })[0], 'Day 1 of 7. No alert so far.');
  assert.equal(said({ why: 'days', alerts: 1, critical: 0 })[0], 'Day 3 of 7. 1 alert so far, sent.');
  assert.equal(said({ why: 'days', day: 1, alerts: 1, critical: 0, miss })[0], 'Day 1 of 7. 1 alert so far, sent. They began again: a critical alert was not sent to a device yesterday at 5:35 PM.');
  assert.equal(said({ why: 'days', critical: 0, lost: 1, stop: { from: clock(16, 15, 10), to: clock(16, 15, 31) } })[0], 'Day 3 of 7. 6 alerts so far, all sent. One day did not count: the count did not run Mon 06-16 from 3:10 PM to 3:31 PM.');
  assert.match(said({ why: 'days', lost: 2, today: true, stop: { from: clock(18, 9, 0), to: clock(18, 9, 0) } })[0], / 2 days did not count, today among them: whether every alert was counted can't be told\.$/);
  assert.match(said({ why: 'days', lost: 1, today: true, stop: null })[0], /, 1 critical\. Today does not count: whether/);
  assert.match(said({ why: 'days', lost: 2, stop: null })[0], / 2 days did not count: whether/);
  assert.deepEqual(said({ why: 'again', day: 1, alerts: 0, critical: 0, miss: { ...miss, at: clock(18, 9, 5), critical: false } }), ['They begin again tomorrow: an alert was not sent to a device today at 9:05 AM. A script\'s own ntfy is not counted here.', 'seven days with every alert sent, from tomorrow.']);
  assert.deepEqual(said({ why: 'late' }), ['They begin tomorrow. The count itself began only today.', 'seven days with every alert sent, from tomorrow.']);
  assert.deepEqual(said({ why: 'few', critical: 0, least: 10 }), ['The days are there, but too few alerts: 6, 0 critical. It takes 10, one of them critical.', 'more alerts, 10 with a critical one among them.']);
  assert.deepEqual(said({ why: 'few', alerts: 14, critical: 0, least: 10 }), ['The days are there, but none of the 14 alerts was critical. It takes one that is.', 'a critical alert that is sent.']);
  assert.match(briefName({ id: 'days', state: 'open', why: 'few', alerts: 10, critical: 0, least: 10 }), /\(no critical alert yet\)$/);
  assert.deepEqual(said({ why: 'feeds' }), ['They begin the day the feeds and alerts leave Discord.', 'seven days with every alert sent.']);
  assert.equal(view({ days: { state: 'unknown' } }).line, 'Switching Discord off: 7 of 8 done. Can\'t tell now: Seven days with every alert sent.', 'can\'t tell is no tick');
  assert.deepEqual([['days', 3], ['few', 7], ['again', 1], ['late', 1], ['feeds', 1], ['new', 1]].map(([why, day]) => briefName({ id: 'days', state: 'open', why, day, of: 7 }).replace('Seven days with every alert sent', '')), [' (day 3 of 7)', ' (too few alerts)', ' (from tomorrow)', ' (from tomorrow)', '', '']);
  assert.deepEqual([briefName({ id: 'days', state: 'unknown' }), briefName({ id: 'toString', state: 'open' })], ['Seven days with every alert sent', 'Something this page doesn\'t know']);
});
test('the seven days done: how many there are, which did not count, and what went by ntfy alone or late', () => {
  const done = o => say('days', o).line, stop = { from: new Date(2031, 5, 16, 15, 10).getTime(), to: new Date(2031, 5, 16, 15, 31).getTime() };
  assert.equal(done({ clean: 12, ntfy: 3, late: 1, lost: 2, stop }), '12 days with every alert sent. On them and today: 23 alerts, 20 sent to a device and 3 by ntfy alone, 2 critical. 1 alert was sent more than an hour late. 2 days did not count: the count did not run Mon 06-16 from 3:10 PM to 3:31 PM.');
  assert.equal(done({ ntfy: 23, late: 2 }), '7 days with every alert sent. On them and today: 23 alerts, all by ntfy alone, 2 critical. 2 alerts were sent more than an hour late.');
  assert.match(done({ lost: 1, today: true, stop: null }), /^7 days with every alert sent\. On them: 23 alerts, .+ Today does not count: /);
  // The critical ones by ntfy alone, only when there are any and the line does not say it of all.
  assert.deepEqual([{ criticalNtfy: 0 }, { criticalNtfy: 1 }, { criticalNtfy: 2 }, { critical: 1, criticalNtfy: 1 }, { critical: 3, criticalNtfy: 3 }].map(o => done({ ntfy: 3, ...o }).split(' by ntfy alone, ').slice(1).join(' | ')),
    ['2 critical.', '2 critical, 1 of them by ntfy alone.', '2 critical, both by ntfy alone.', '1 critical, by ntfy alone.', '3 critical, all by ntfy alone.']);
  assert.match(done({ ntfy: 23, criticalNtfy: 2 }), /all by ntfy alone, 2 critical\.$/);
  assert.match(done({ clean: undefined, ntfy: undefined, criticalNtfy: undefined, late: undefined }), /^7 days .+: 23 alerts, all sent, 2 critical\.$/, 'a server that does not say');
  const so = o => say('days', { state: 'open', why: 'days', day: 3, critical: 0, ...o }).line;
  assert.equal(so({ alerts: 6, ntfy: 1, late: 6 }), 'Day 3 of 7. 6 alerts so far, 5 sent to a device and 1 by ntfy alone. 6 alerts were sent more than an hour late.');
  assert.equal(so({ alerts: 1, ntfy: 1, late: 1 }), 'Day 3 of 7. 1 alert so far, by ntfy alone. 1 alert was sent more than an hour late.');
  assert.equal(so({ alerts: 2, miss: { at: null, critical: false } }), 'Day 3 of 7. 2 alerts so far, all sent. They began again: an alert was not sent to a device.');
});
test('a server from before the seven days sends no row of them: "can\'t tell", in its place, and never all done', () => {
  const old = o => cleanRetire({ ...answer(), rows: answer().rows.filter(r => r.id !== 'days'), ...o }), v = retireView(old(), NOW);
  assert.equal(v.line, 'Switching Discord off: 7 of 8 done. Can\'t tell now: Seven days with every alert sent.');
  assert.deepEqual([old().rows.map(r => r.id), v.rows[4].mark], [[...ROWS, 'step-1'], 'Can\'t tell']);
  assert.deepEqual(cleanRetire({ ...answer(), rows: [row('backup')] }).rows.map(r => r.id), ['days', 'backup']);
  assert.deepEqual(old({ state: 'off' }).rows, []);
});
test('the drill\'s row is its record: the day, the result, and the backup alert only when the record says', () => {
  assert.equal(say('drill', { alert: null }).line, 'Passed on Sun 06-15.');
  assert.equal(say('drill', { state: 'open', why: 'failed', alert: 'no' }).line, 'Not passed on Sun 06-15. The backup alert did not arrive.');
  assert.equal(say('drill', { state: 'open', why: 'old', at: at(1) }).line, 'The last one passed on Sun 06-01, more than 14 days ago. The backup alert arrived.');
  assert.equal(say('drill', { state: 'open', why: 'practice', alert: 'yes' }).line, 'A practice run on Sun 06-15, which does not count as passed. The backup alert arrived.');
  assert.equal(say('drill', { state: 'open', why: 'unfinished', at: NOW, alert: null }).line, 'One ran today, and not all of its questions were answered.');
  assert.equal(say('drill', { state: 'open', why: 'short', at: NOW, alert: 'yes' }).line, 'One ran today, but it was cut short, so it does not count.');
  assert.equal(say('drill', { state: 'open', why: 'none' }).line, 'None has run yet.');
  const wait = view({ drill: { state: 'open', why: 'answers', at: NOW } });
  assert.match(wait.line, /Next: your answers to the fire drill\.$/);
  assert.equal(wait.rows[3].line, 'One ran today. Its result is not final yet.');
});
test('the other rows, not done', () => {
  assert.equal(say('backup', { state: 'open', why: 'untested' }).line, 'Set up, but no test has arrived yet.');
  assert.equal(say('iphone', { state: 'open', why: 'push' }).line, 'A phone is counted, but its notifications are off.');
  assert.match(view({ iphone: { state: 'open', why: 'push' } }).line, /Next: notifications on, on your iPhone\.$/);
  assert.match(say('feeds', { state: 'open', why: 'odd' }).line, /still go to Discord/);
  assert.equal(say('channel', { state: 'open', why: 'away' }).line, 'Not connected now.');
  assert.equal(say('channel', { version: null }).line, 'Connected. He did not say which version of the channel.');
  assert.equal(say('agents', { quietest: { name: 'Moss', at: null, since: at(1) } }).line, 'All 3 have posted here. The quietest, Moss, was first seen on Sun 06-01 and has no post left to show.');
  for (const quietest of [null, undefined, {}, { name: 'Moss', at: null, since: null }]) assert.equal(say('agents', { quietest }).line, 'All 3 have posted here.');
  const never = names => ({ state: 'open', why: 'never', never: names, quietest: undefined });
  assert.equal(say('agents', never(['Moss'])).line, 'Moss has not posted in JarvisOS yet.');
  assert.equal(say('agents', never(['Moss', 'Quill'])).line, 'Moss and Quill have not posted in JarvisOS yet.');
  assert.match(view({ agents: never(['Moss']) }).line, /Next: a first post from Moss\.$/);
  assert.equal(say('agents', { state: 'open', why: 'silent' }).line, 'Nothing from any agent has arrived in the last 7 days.');
  assert.match(view({ agents: { state: 'open', why: 'silent' } }).line, /Next: a post in the Feed from any agent\.$/);
  assert.equal(say('agents', { state: 'unknown' }).line, 'The Feed, or who posted in it before, could not be read whole.');
  assert.equal(say('step-1', { state: 'open', ready: 1 }).line, '1 of its 2 items on the board is done.');
  assert.equal(say('step-1', { state: 'unknown', ready: 1, missing: 1 }).line, '1 of its 2 items on the board is done. 1 is not on it.');
  assert.equal(say('step-1', { of: 1, ready: 1 }).line, 'Its item on the board is done.');
  assert.equal(say('step-1', { state: 'unknown', name: null, of: undefined }).name, 'A step on Jarvis\'s list');
});

test('off: said once and with no rows; gone, taken out or not an answer: no card', () => {
  assert.deepEqual(retireView(cleanRetire({ state: 'off', at: NOW, rows: [] }), NOW), { off: true, line: OFF_LINE, rows: [], notes: [] });
  assert.equal(OFF_LINE, 'Discord is off. Jarvis started without it, and the feeds and alerts stay in JarvisOS.', 'only what was read');
  assert.equal(retireView(cleanRetire({ state: 'gone', at: NOW, rows: [] }), NOW), null);
  for (const v of [null, undefined, 'x', [], {}, { state: 'left', at: NOW }, { state: 'left', at: NOW, rows: [] }, { state: 'left', at: 'x', rows: [row('backup')] }, { state: 'left', at: NOW, rows: [row('backup'), null] }, { state: 'done', at: NOW }]) assert.equal(cleanRetire(v), null, JSON.stringify(v));
  assert.equal(retireView(null, NOW), null);
});
// ---- the count of the alerts ----

const C = o => ({ off: true, since: at(15, 13), whole: true, phone: true, alerts: 11, sent: 11, ntfy: 0, held: 0, none: 0, critical: 0, criticalSent: 0, criticalNtfy: 0, criticalHeld: 0, criticalNone: 0, again: 0, gaps: [], stops: 0, other: false, last: null, ...o });
const counted = o => retireView(cleanRetire({ state: 'off', at: NOW, rows: [], count: C(o) }), NOW).notes;
test('since the switch: all sent, some not, and never more than that', () => {
  assert.deepEqual(counted({ again: 2 }), ['Since Discord went off (3 days): 11 alerts, all sent to your iPhone or iPad.', '2 repeats were sent because nobody had opened an alert.', SENT_MEANS]);
  assert.deepEqual(counted({ sent: 10, none: 1, last: { at: new Date(2031, 5, 17, 21, 14).getTime(), source: 'jarvis', critical: true }, critical: 2, criticalSent: 1, criticalNone: 1 }), [
    'Since Discord went off (3 days): 11 alerts, 10 sent to your iPhone or iPad and 1 not sent to a device. Critical ones: 2, 1 sent and 1 taken by no device.',
    'Not sent to a device: 1 taken by no device. The last was yesterday at 9:14 PM, an alert about Jarvis, critical. A script\'s own ntfy is not counted here.', SENT_MEANS]);
  assert.deepEqual(counted({ alerts: 5, sent: 1, ntfy: 1, held: 2, none: 1, last: { at: at(16), source: 'project' }, critical: 1, criticalSent: 1 }).slice(0, 2), [
    'Since Discord went off (3 days): 5 alerts, 1 sent to your iPhone or iPad, 1 by ntfy alone and 3 not sent to a device. Critical ones: 1, sent.',
    'Not sent to a device: 2 held by a push limit and 1 taken by no device. The last was Mon 06-16 at 9:00 AM, a project\'s alert. A script\'s own ntfy is not counted here.']);
  assert.deepEqual(counted({ since: NOW - 60e3, alerts: 1, sent: 0, held: 1, last: { at: NOW, source: 'constructor' }, critical: 1, criticalHeld: 1 }).slice(0, 2), [
    'Since Discord went off (less than a day): 1 alert, not sent to a device. Critical ones: 1, held by a push limit.',
    'Not sent to a device: 1 held by a push limit. The last was today at 2:00 PM, an alert. A script\'s own ntfy is not counted here.']);
  const critical = o => counted(o)[0].match(/Critical ones: .*$/)[0];
  assert.deepEqual([{ critical: 3, criticalSent: 3 }, { critical: 3, criticalNtfy: 3 }, { critical: 7, criticalSent: 3, criticalNtfy: 1, criticalHeld: 2, criticalNone: 1 }].map(critical),
    ['Critical ones: 3, all sent.', 'Critical ones: 3, all by ntfy alone.', 'Critical ones: 7, 3 sent, 1 by ntfy alone, 2 held by a push limit and 1 taken by no device.']);
  assert.equal(counted({ alerts: 1, sent: 1 })[0], 'Since Discord went off (3 days): 1 alert, sent to your iPhone or iPad.');
  assert.equal(counted({ alerts: 1, sent: 1, late: 1 })[0], 'Since Discord went off (3 days): 1 alert, sent to your iPhone or iPad. 1 alert was sent more than an hour late.');
  assert.match(counted({ sent: 9, held: 2, late: 2, critical: 1, criticalSent: 1 })[0], / and 2 not sent to a device\. 2 alerts were sent more than an hour late\. Critical ones: 1, sent\.$/);
  assert.match(counted({ phone: false })[0], /all sent to one of your devices\.$/);
  assert.match(SENT_MEANS, /^Sent means that Apple took the notification, not that you saw it\./);
  assert.deepEqual(counted({ alerts: 0, sent: 0 }), [], 'a stretch with nothing says nothing');
  for (const lines of [counted(), counted({ sent: 0, none: 11 }), counted({ whole: false })]) assert.equal(/reached|proven|arrived|you got/i.test(lines.join(' ')), false);
});
test('a count that did not run the whole time, or can\'t be read, never says all', () => {
  assert.equal(counted({ whole: false })[0], 'Since Discord went off (3 days): can\'t tell whether every alert was sent, the count is not complete. It has 11 alerts, 11 sent to your iPhone or iPad.');
  assert.match(counted({ whole: false, critical: 2, criticalSent: 2 })[0], / Critical ones in it: 2, 2 sent\.$/, 'nor of the critical ones');
  assert.match(counted({ whole: false, alerts: 1, sent: 1 })[0], / It has 1 alert, sent to your iPhone or iPad\.$/);
  assert.match(counted({ whole: false, alerts: 0, sent: 0 })[0], /the count is not complete\.$/);
  assert.doesNotMatch(counted({ whole: 'yes' }).join(), /\ball\b/);
  // When it did not run, so that a person can judge it.
  const t = (d, h, m) => new Date(2031, 5, d, h, m).getTime(), one = { from: t(17, 15, 10), to: t(17, 15, 31) };
  const why = o => counted({ whole: false, ...o }).at(-2);
  assert.equal(why({ gaps: [one], stops: 1 }), 'The count did not run yesterday from 3:10 PM to 3:31 PM.');
  assert.equal(why({ gaps: [one, { from: t(17, 23, 0), to: t(18, 7, 5) }], stops: 4 }), 'The count did not run yesterday from 3:10 PM to 3:31 PM, yesterday from 11:00 PM to today at 7:05 AM and 2 more times.');
  assert.match(why({ gaps: [one], stops: 1, other: true }), /3:31 PM\. It is not complete for another reason too\.$/);
  assert.match(why({ gaps: [one], stops: 1, other: undefined }), /another reason too/, 'not said is not known');
  for (const o of [{}, { other: true }, { gaps: 'x' }, { gaps: [{ from: 1 }], stops: 1 }]) assert.equal(why(o), 'What the count missed, and when, is not known.', JSON.stringify(o));
  for (const bad of [{ alerts: 12 }, { sent: -1 }, { again: 'x' }, { stops: null }, { since: null }, { off: 1 }, { critical: 1, criticalSent: 2 }, { critical: 2, criticalSent: 1 }, { criticalNtfy: null }, { critical: 12, criticalSent: 12 }]) assert.deepEqual(counted(bad), [CANT_COUNT], JSON.stringify(bad));
  assert.deepEqual(retireView(cleanRetire({ state: 'off', at: NOW, rows: [], count: 'x' }), NOW).notes, [CANT_COUNT]);
  assert.deepEqual(retireView(cleanRetire({ state: 'off', at: NOW, rows: [], count: null }), NOW).notes, [], 'switched off by config');
  assert.match(retireView(cleanRetire({ state: 'off', at: NOW - RETIRE_OLD_MS - 1, rows: [], count: C() }), NOW).notes[0], / As of 1:54 PM\.$/);
});
test('an old answer with no count has no line of its own; the card shows the numbers closed, and the rest behind them', () => {
  assert.deepEqual(retireView(cleanRetire({ state: 'off', at: NOW - RETIRE_OLD_MS - 1, rows: [] }), NOW).notes, []);
  const card = src('orbit/Retire.jsx');
  for (const line of ['const [sum, ...rest] = view.notes;', '{rest.length > 0 ? head : <p className="o-retire-off">{view.line}</p>}', '{sum && <p className="o-retire-sum">{sum}</p>}',
    '{rest.length > 0 && <div id={id} hidden={!open}>{rest.map(n => <p key={n} className="o-retire-foot">{n}</p>)}</div>}']) assert.ok(card.includes(line), line);
});
test('before the switch: a line in the open card, and none on the closed one', () => {
  const since = o => view({}, { count: C({ off: false, ...o }) }), v = since({ since: at(15, 0) });
  assert.equal(v.notes[0], 'Before the switch, since Sun 06-15: 11 alerts, all sent to your iPhone or iPad. JarvisOS\'s own alerts are counted only once the feeds have left Discord.');
  assert.match(since().notes[0], /^Before the switch, since Sun 06-15 at 1:00 PM: 11 alerts/, 'begun in the middle of a day');
  assert.equal(counted().join().includes('own alerts'), false, 'not once Discord is off');
  assert.deepEqual(v.notes.slice(1), [SENT_MEANS, FOOT]);
  assert.equal(v.line, view().line);
});
test('the notes: the switch only when there is something to say, no steps said, an old reading dated', () => {
  assert.deepEqual(view().notes, [FOOT]);
  const some = { drill: { state: 'open', why: 'none' } };
  assert.deepEqual(view(some, { steps: false }).notes, [NO_STEPS, FOOT]);
  for (const s of ['waits', 'feeds', 'odd', 'unknown', 'toString']) assert.equal(view(some, { switch: s }).notes.length, 2, s);
  assert.equal(view({}, { switch: 'waits' }).notes.length, 2);
  // Made, and he has started since: on the closed card too, whatever is open, and once.
  const v = view(some, { switch: 'unsaid' });
  assert.equal(v.line, 'Switching Discord off: 7 of 8 done. Next: the fire drill, 15 minutes on your phone. Discord\'s switch is made and Jarvis has started since. Check that the bot shows offline.');
  assert.deepEqual([v.notes, v.rows.length], [[FOOT], 8]);
  assert.match(view({ drill: { state: 'unknown' } }, { switch: 'kept' }).line, /Can't tell now: Fire drill\. Discord's switch is made, but Jarvis's last start kept Discord on\.$/);
  const old = answer({}, { at: NOW - RETIRE_OLD_MS - 1 });
  assert.match(retireView(cleanRetire(old), NOW).line, / As of 1:54 PM\.$/);
  assert.equal(/As of/.test(retireView(cleanRetire({ ...old, at: old.at + 1 }), NOW).line), false);
});
test('the day beside a time', () => {
  assert.deepEqual([NOW, at(17), at(9)].map(t => dayWords(t, NOW)), ['today', 'yesterday', 'Mon 06-09']);
});

test('two buttons, only where the real one stands, and only while its row is not done', () => {
  const v = view(Object.fromEntries([...ROWS, 'step-1'].map(id => [id, { state: 'open', why: 'none' }])));
  assert.deepEqual(v.rows.filter(r => r.button).map(r => [r.key, r.button.label, r.button.to]), [['backup', 'Set up backup alerts', PLACES.backup], ['drill', 'Start the drill', PLACES.drill]]);
  assert.equal(view().rows.some(r => r.button), false);
  assert.deepEqual(say('drill', { state: 'open', why: 'answers' }).button, { label: 'Answer the drill', to: PLACES.drill });
  assert.match(say('agents').from, /^the Feed, which the agents write themselves,/);
  assert.match(src('orbit/BackupAlerts.jsx'), new RegExp(`id="${PLACES.backup}"`));
  assert.match(src('orbit/BackupAlerts.jsx'), /make: 'Set up backup alerts'/);
  assert.match(src('orbit/FireDrill.jsx'), new RegExp(`id="${PLACES.drill}"`));
});
test('the card reads and opens Chat\'s settings, and does nothing else', () => {
  const card = src('orbit/Retire.jsx');
  assert.deepEqual([...card.matchAll(/fetch\('([^']+)', \{ ([^}]*)\}/g)].map(m => [m[1], /method|body/.test(m[2])]), [['/api/retire', false]]);
  assert.deepEqual([...card.matchAll(/onClick=\{([^}]*)\}/g)].map(m => m[1]), ['() => setOpen(!open)', '() => onSettings(r.button.to)']);
  assert.match(card, /\[401, 403, 404\]\.includes\(res\.status\)/);
  const over = src('orbit/Overview.jsx');
  assert.equal(over.split('<Retire ').length, 2);
  assert.match(over, /<Fragment key="usage">\s*<Retire now=\{now\} onSettings=\{onSettings\} \/>\s*<div className="o-row">\s*<Usage /, 'one line takes it out, and Usage keeps its place');
  const app = src('orbit/OrbitApp.jsx');
  assert.match(app, /const goSettings = part => \{ setChatSettings\(part\); go\(\{ tab: 'chat' \}\); \};/);
  assert.match(app, /onTry=\{goTry\} onSettings=\{goSettings\}/);
  assert.match(src('orbit/Chat.jsx'), /<SettingsSheet chat=\{chat\} now=\{now\} part=\{settings\} /);
  assert.match(src('orbit/Chat.jsx'), /onSettings=\{\(\) => setSettings\(true\)\}/, 'by the menu it opens at its top');
  assert.match(src('orbit/Chat.jsx'), /function SettingsSheet\(\{ chat, now, part = null, onClose \}\) \{\s*useLandOn\(part\);/);
  const land = src('orbit/useLandOn.js');
  assert.match(land, /grown\.observe\(sheet, \{ childList: true, subtree: true \}\);\s*land\(\);\s*late = true;\s*return \(\) => \{ end\(\); dark\(\); \};/);
  assert.match(land, /const touches = \['pointerdown', 'touchmove', 'wheel', 'keydown'\];/, 'his own scroll ends it, a swipe too while the taps are held');
  assert.match(land, /lit = part;\s*if \(late\) holdTaps\(\);/, 'a row that came late moves the sheet: no tap for a moment');
  assert.equal(Object.keys(STATE_WORDS).length, 3);
});
