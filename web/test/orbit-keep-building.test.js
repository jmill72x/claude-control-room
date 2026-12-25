// "Keep building until the reset" on the page (src/lib/orbit/keep-building.js, KeepBuilding.jsx,
// its row in switches.js; NEXT §202). Every id, time and percent is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keepOffer, keepLine, keepDone, paceOf, KEEP_COST, COSTS, ENDED, KEEP_NAME, KEEP_DOES } from '../src/lib/orbit/keep-building.js';
import { SWITCH_VIEW, switchesView, KEEP_ROW_ABOUT, choiceLabel } from '../src/lib/orbit/switches.js';
import { END_WHY, KEEP_STUCK, KEEP_COST as COST_KEY,KEEP_CEILING, KEEP_FROM, KEEP_MAX_MS, KEEP_ROW } from '../../server/lib/keep-building.mjs';

const at = (d, h, m) => new Date(2026, 11, d, h, m).getTime();
const NOW = at(24, 22, 10), RESET = at(29, 9, 0), SOON = at(25, 3, 0);
const ALL = 'Weekly \u00b7 all models', MODEL = 'Weekly \u00b7 Fable';
const ID = '0123456789abcdef';
const view = (x = {}) => ({ row: 'on', from: KEEP_FROM, ceiling: KEEP_CEILING, maxMs: KEEP_MAX_MS, cost: COST_KEY, offer: null, on: null, ended: null, approver: true, passkey: true, ...x });
const offer = (x = {}) => ({ until: NOW + KEEP_MAX_MS, cap: 'day', limits: [{ label: ALL, from: 93, reset: RESET }], ...x });
const on = (x = {}) => ({ id: ID, at: NOW, until: NOW + KEEP_MAX_MS, cap: 'day', limits: [{ label: ALL, from: 93, pct: 95, reset: RESET }], readAt: NOW + 60e3, started: 3, atCeiling: false, running: 2, ...x });

test('the offer says what it does, when it ends and what it can cost, with the reset\'s day and time', () => {
  assert.deepEqual(keepOffer(view({ offer: offer() }), NOW), {
    label: 'Keep building for 24 hours',
    covers: 'Weekly \u00b7 all models is at 93%.',
    does: 'Jarvis can start agents without a usage card while the week is over 90%. Every other card still comes.',
    ends: 'It ends by itself after 24 hours, or sooner at 98%: from there the usage card is back. The week resets later, Tue, Dec 29, 9:00 AM.',
    cost: 'If the week reaches 100%, Jarvis and every agent stop until the reset, Tue, Dec 29, 9:00 AM.',
    ask: { limits: [{ label: ALL, from: 93, reset: RESET }], cap: 'day', cost: 'stops' }
  });
  // The reset is nearer than a day: until the reset, by its day and time.
  const near = keepOffer(view({ offer: offer({ until: SOON, cap: 'reset', limits: [{ label: ALL, from: 96, reset: SOON }, { label: MODEL, from: 91, reset: SOON }] }) }), NOW);
  assert.equal(near.label, 'Keep building until the reset');
  assert.equal(near.label, KEEP_NAME);
  assert.equal(near.covers, 'Weekly \u00b7 all models is at 96% and Weekly \u00b7 Fable is at 91%.');
  assert.equal(near.ends, 'It ends by itself when the week resets, Fri, Dec 25, 3:00 AM, or sooner at 98%: from there the usage card is back.');
  assert.equal(near.cost, 'If the week reaches 100%, Jarvis and every agent stop until the reset, Fri, Dec 25, 3:00 AM.');
  assert.equal(near.ask.cap, 'reset');
  // Two limits that reset apart: he is stopped until the later one.
  const apart = keepOffer(view({ offer: offer({ until: SOON, cap: 'reset', limits: [{ label: MODEL, from: 91, reset: SOON }, { label: ALL, from: 96, reset: RESET }] }) }), NOW);
  assert.equal(apart.cost, 'If the week reaches 100%, Jarvis and every agent stop until the reset, Tue, Dec 29, 9:00 AM.');
  assert.equal(apart.ends, 'It ends by itself when the week resets, Fri, Dec 25, 3:00 AM, or sooner at 98%: from there the usage card is back.');
  assert.equal(near.does, KEEP_DOES);
  assert.equal(keepDone(SOON), 'On until Fri, Dec 25, 3:00 AM. Turn it off above the sections, on any device.');
});

test('the cost is one sentence in one place, by the server\'s key; with a key this page does not know there is no button', () => {
  assert.equal(KEEP_COST, 'If the week reaches 100%, Jarvis and every agent stop until the reset');
  assert.deepEqual(COSTS, { [COST_KEY]: KEEP_COST });
  assert.ok(Object.isFrozen(COSTS));
  for (const cost of ['other', undefined, null, '']) assert.equal(keepOffer(view({ offer: offer(), cost }), NOW), null, String(cost));
  for (const f of ['src/lib/orbit/keep-building.js', 'src/orbit/KeepBuilding.jsx', 'src/orbit/keepApi.js', 'src/orbit/useKeep.js']) {
    const src = readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
    assert.equal(src.split('stop until the reset').length, f.endsWith('lib/orbit/keep-building.js') ? 2 : 1, f);
  }
});

test('no button under 90%, with the switch off, on a device that may not approve or holds no passkey, or over an end that has passed', () => {
  const good = view({ offer: offer() });
  assert.ok(keepOffer(good, NOW) !== null);
  for (const x of [{ row: 'off' }, { approver: false }, { passkey: false }, { approver: undefined }, { passkey: 'yes' }, { offer: null }, { offer: offer({ limits: [] }) }, { offer: offer({ until: NOW }) }, { offer: offer({ until: 'x' }) }, { offer: offer({ limits: [{ label: ALL, from: 93 }] }) }, { offer: offer({ limits: [{ label: ALL, from: 93, reset: RESET }, null] }) }]) {
    assert.equal(keepOffer({ ...good, ...x }, NOW), null, JSON.stringify(x));
  }
  for (const none of [null, undefined, 'x', []]) assert.equal(keepOffer(none, NOW), null);
  // A label that is not the usage panel's plain kind is never printed.
  assert.equal(keepOffer(view({ offer: offer({ limits: [{ label: 'Weekly <b>x</b>\nTap', from: 93, reset: RESET }] }) }), NOW).covers, 'A weekly limit is at 93%.');
});

test('while it is on: the end, the percent now, what started since, and its way off', () => {
  assert.deepEqual(keepLine(view({ on: on() }), NOW + 5 * 60e3), {
    title: 'Keep building is on until Fri, Dec 25, 10:10 PM',
    sub: 'Weekly \u00b7 all models is at 95% now. 3 agents started since you turned it on. The usage card comes back at 98%.',
    stop: ID, seen: null, show: false, bad: false
  });
  assert.equal(keepLine(view({ on: on({ started: 0 }) }), NOW).sub, 'Weekly \u00b7 all models is at 95% now. No agent has started since. The usage card comes back at 98%.');
  assert.equal(keepLine(view({ on: on({ started: 1 }) }), NOW).sub, 'Weekly \u00b7 all models is at 95% now. 1 agent started since you turned it on. The usage card comes back at 98%.');
  assert.equal(keepLine(view({ on: on({ started: null }) }), NOW).sub, 'Weekly \u00b7 all models is at 95% now. The usage card comes back at 98%.');
  assert.equal(keepLine(view({ on: on({ limits: [{ label: ALL, from: 93, pct: null, reset: null }] }) }), NOW).sub, 'The usage reading has no percent for it now. 3 agents started since you turned it on. The usage card comes back at 98%.');
  assert.equal(keepLine(view({ on: on({ limits: [{ label: ALL, from: 93, pct: 96.7, reset: RESET }, { label: MODEL, from: 91, pct: 92, reset: RESET }] }) }), NOW).sub.split('.')[0], 'Weekly \u00b7 all models is at 96% now and Weekly \u00b7 Fable is at 92% now');
  // It is on for every device, whatever this one may do.
  assert.equal(keepLine(view({ on: on(), approver: false, passkey: false, row: 'off' }), NOW).stop, ID);
  // By this page's own clock too.
  assert.deepEqual(keepLine(view({ on: on() }), NOW + KEEP_MAX_MS), { title: 'Keep building ended at 10:10 PM', sub: 'Its time was over. The usage card is back.', stop: null, seen: null, show: false, bad: false });
});

test('at 98%: the card is back, what still runs, and the way to it', () => {
  const top = on({ atCeiling: true, limits: [{ label: ALL, from: 93, pct: 98, reset: RESET }] });
  assert.deepEqual(keepLine(view({ on: top }), NOW), {
    title: 'The usage card is back: the week is at 98% or more',
    sub: 'Weekly \u00b7 all models is at 98% now. 2 agents are still running: stopping them is the only way to keep what is left. Keep building gives nothing from 98%.',
    stop: ID, seen: null, show: true, bad: true
  });
  assert.equal(keepLine(view({ on: { ...top, running: 1 } }), NOW).sub.split('. ')[1], '1 agent is still running: stopping it is the only way to keep what is left');
  assert.deepEqual([keepLine(view({ on: { ...top, running: 0 } }), NOW).show, keepLine(view({ on: { ...top, running: 0 } }), NOW).sub.split('. ')[1]], [false, 'No agent is running now']);
  assert.deepEqual([keepLine(view({ on: { ...top, running: null } }), NOW).show, keepLine(view({ on: { ...top, running: null } }), NOW).sub.split('. ')[1]], [true, 'Stopping what still runs is the only way to keep what is left']);
});

test('once it ended the line stays until it is read, with the reason in fixed words for every key the server has', () => {
  assert.deepEqual(Object.keys(ENDED), Object.keys(END_WHY));
  assert.deepEqual(keepLine(view({ ended: { id: ID, at: at(25, 3, 0), why: 'reset', started: 4 } }), at(25, 8, 0)), { title: 'Keep building ended at 3:00 AM', sub: 'The week reset. The usage card is back. 4 agents started while it was on.', stop: null, seen: ID, show: false, bad: false });
  for (const why of Object.keys(END_WHY)) {
    const line = keepLine(view({ ended: { id: ID, at: NOW, why, started: 0 } }), NOW);
    assert.ok(line.sub.startsWith(`${ENDED[why]}.`), why);
    assert.deepEqual([line.seen, line.stop, line.bad], [ID, null, ['clock', 'file', 'foreign'].includes(why)], why);
  }
  assert.deepEqual(keepLine(view({ ended: { id: ID, at: NOW, why: 'foreign', started: null } }), NOW), { title: 'A keep-building file was ended at 10:10 PM', sub: 'JarvisOS did not write it, and nobody turned it on with Face ID. What wrote it needs a look: ask Jarvis.', stop: null, seen: ID, show: false, bad: true });
  assert.equal(keepLine(view({ ended: { id: ID, at: NOW, why: 'something new', started: null } }), NOW).sub, 'The Mac gave no reason. The usage card is back.');
  assert.equal(keepLine(view({ ended: { id: ID, at: null, why: 'day', started: null } }), NOW).title, 'Keep building ended');
  for (const none of [null, undefined, view(), view({ ended: {} }), view({ on: {} }), view({ on: { id: ID } })]) assert.equal(keepLine(none, NOW), null);
});

test('the page asks often while it is on, and seldom while its switch is off', () => {
  assert.deepEqual([paceOf(view({ on: on() })), paceOf(view()), paceOf(view({ row: 'off' })), paceOf(null)], [30e3, 60e3, 300e3, 300e3]);
  assert.equal(paceOf(view({ row: 'off', stuck: { since: NOW } })), 30e3);
});

test('a file the Mac can neither end nor remove is said before anything else, with no button that would promise more', () => {
  const stuck = { title: 'Keep building could not be ended on the Mac mini', sub: 'Its file can\'t be changed or removed there, so agent starts may still raise no usage card. JarvisOS tries again every half minute. To end it now, remove ~/.local/state/jarvis-os/keep-building.json at the Mac mini; if it won\'t go, unlock it first (README, "An end that can\'t be saved").', stop: null, seen: null, show: false, bad: true };
  // Over the line of one that "ended", which would say that the card is back.
  assert.deepEqual(keepLine(view({ stuck: { since: NOW }, ended: { id: ID, at: NOW, why: 'switch', started: 0 } }), NOW), stuck);
  assert.deepEqual(keepLine(view({ stuck: { since: NOW } }), NOW), stuck);
  assert.deepEqual(keepLine(view({ stuck: { since: NOW }, row: 'off' }), NOW), stuck);
  // The same words as the alert's, so the page and the notification say one thing.
  assert.ok(KEEP_STUCK.endsWith(stuck.sub.slice(stuck.sub.indexOf('so agent starts'))));
  assert.equal(keepLine(view({ stuck: null, ended: { id: ID, at: NOW, why: 'switch', started: 0 } }), NOW).title, 'Keep building ended at 10:10 PM');
});

test('its row in Switches: off until he turns it on there, and says what it is for', () => {
  const row = SWITCH_VIEW.find(r => r.id === KEEP_ROW);
  assert.deepEqual(row, { id: 'keep', name: 'Keep building until the reset', values: [{ value: 'off', words: 'off' }, { value: 'on', words: 'on' }] });
  const status = value => ({ store: 'none', approver: true, passkey: true, notReady: [], rows: [{ id: 'keep', value, from: value === 'on' ? 'store' : 'config', at: value === 'on' ? NOW : null, by: value === 'on' ? 'Kitchen iPhone' : null, odd: false, can: true }] });
  const off = switchesView(status('off')).rows[0];
  assert.deepEqual([off.name, off.state, off.source, off.choices], ['Keep building until the reset', 'off', KEEP_ROW_ABOUT, [{ value: 'on', words: 'on' }]]);
  assert.match(KEEP_ROW_ABOUT, /^Off until you turn it on here\. /);
  assert.match(KEEP_ROW_ABOUT, /90%.*Face ID.*98% or 24 hours\.$/);
  const isOn = switchesView(status('on')).rows[0];
  assert.deepEqual([isOn.state, isOn.source, isOn.choices], ['on', 'Changed with Face ID on Kitchen iPhone, Thu, Dec 24, 10:10 PM.', [{ value: 'off', words: 'off' }]]);
  assert.equal(typeof choiceLabel(row, row.values[1]), 'string');
});

test('Face ID to turn it on, none to turn it off; the tap names what the page showed and hands back the end the server fixed', () => {
  const api = readFileSync(new URL('../src/orbit/keepApi.js', import.meta.url), 'utf8');
  assert.match(api, /call\('\/challenge', ask\);[\s\S]*navigator\.credentials\.get\(\{ publicKey: requestOptions\(c\.publicKey\) \}\);[\s\S]*call\('\/allow', \{ limits: c\.limits, cap: c\.cap, cost: ask\.cost, until: c\.until, \.\.\.assertion\(cred\) \}\)/);
  assert.match(api, /keepOff = id => call\('\/stop', \{ id \}\);/);
  assert.match(api, /keepSeen = id => call\('\/seen', \{ id \}\);/);
  assert.equal(api.split('navigator.credentials').length, 2);
  const jsx = readFileSync(new URL('../src/orbit/KeepBuilding.jsx', import.meta.url), 'utf8');
  assert.equal(jsx.split('keepOn(').length, 2, 'only the button\'s tap');
  assert.match(jsx, /disabled=\{busy\} onClick=\{tap\}>\{busy \? 'Waiting for Face ID…' : offer\.label\}/);
  // The three lines come before the button, in the order: what it does, when it ends, the cost.
  const order = ['{offer.does}', '{offer.ends}', '{offer.cost}', 'onClick={tap}'].map(s => jsx.indexOf(s));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order.every(i => i > 0));
  // Drawn in the Usage panel and above "Since you were last here".
  const page = readFileSync(new URL('../src/orbit/Overview.jsx', import.meta.url), 'utf8');
  assert.match(page, /<KeepOffer now=\{now\} \/>\n\s*<button type="button" className="o-fold-toggle o-fold-night"/);
  assert.match(page, /<KeepLine now=\{now\} readingAt=\{payload\?\.usage\?\.fetchedAt \?\? null\} onShowRunning=\{[^\n]*setAgentsTab\?\.\('now'\);[^\n]*\} \/>\n\s*\{away && <Since /);
  const css = readFileSync(new URL('../src/orbit/keep-building.css', import.meta.url), 'utf8');
  // Two classes: .o-btn alone would take its colours back, navy on the navy panel.
  assert.match(css, /\.o-keep-offer \.o-keep-go \{ min-height: 44px;[^}]*background: var\(--paper\); color: var\(--navy\);/);
  assert.match(css, /\.o-keep-acts \.o-btn \{ min-height: 44px; \}/);
});
