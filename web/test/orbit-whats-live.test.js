// The line under the Now chip that says what is live (src/lib/orbit/whats-live.js; board
// c151649b). Local dates, so it holds in any time zone. Everything here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { whatsLiveView, builtAt, LOOK_OLD_MS } from '../src/lib/orbit/whats-live.js';

const MIN = 60e3, HOUR = 60 * MIN;
const NOW = new Date(2026, 10, 10, 15, 0).getTime();
const roster = { agents: [{ key: 'atlas', name: 'Atlas' }] };
const OK = { tone: 'ok', label: 'Updated just now' };
const id = (t, x = '00000001') => `${t.toString(36)}-${x}`;
const MINE = id(NOW - 2 * HOUR);
const session = (over = {}) => ({ status: 'ok', fetchedAt: NOW - 40e3, data: { services: [{ kind: 'session', name: 'Atlas', state: 'up', startedAt: NOW - HOUR - MIN, ...over }] } });
const sessions = (on = {}, over = {}) => ({ status: 'ok', fetchedAt: NOW - 30e3, data: { agentWork: { leadModel: 'opus', leadOn: on === null ? null : { model: 'claude-opus-5-6', version: '2.1.354', at: NOW - 5 * MIN, ...on } } }, ...over });
const live = (server = 'current', page = 'current', over = {}) => ({ at: NOW - 20e3, server: { state: server, behind: server === 'behind' ? 2 : 0 }, page: { state: page, behind: page === 'behind' ? 3 : 0, build: MINE }, ...over });
const payload = (over = {}) => ({ serverTime: NOW, health: session(), sessions: sessions(), whatsLive: live(), loops: { proposals: [] }, ...over });
const view = (over = {}, more = {}) => whatsLiveView({ payload: payload(over), roster, fresh: OK, mine: MINE, now: NOW, ...more });
const line = v => [...v.parts.map(p => `${p.label}: ${p.text}.`), v.asOf].filter(Boolean).join(' ');
const part = (key, over, more) => view(over, more).parts.find(p => p.key === key);

test('all well: one quiet line, with the time of its oldest reading', () => {
  const v = view();
  assert.equal(line(v), 'Atlas: Opus 5.6, Claude Code 2.1.354, up 1 h. Server: up to date. Page: up to date. As of 2:59 PM.');
  assert.ok(v.parts.every(p => p.waits === false));
  assert.equal(whatsLiveView({ payload: null, roster, fresh: OK, now: NOW }), null);
  assert.equal(view({ whatsLive: live('current', 'current', { at: NOW - 4 * MIN }) }).asOf, 'As of 2:56 PM.');
});

test('the lead: only an answer of this session names the model', () => {
  const start = NOW - HOUR - MIN;
  const lead = (over, more) => part('lead', over, more).text;
  assert.equal(lead({ sessions: sessions({ at: start - 1 }) }), 'model not known before the first answer, up 1 h');
  assert.equal(lead({ sessions: sessions({ at: start }) }), 'Opus 5.6, Claude Code 2.1.354 (last answer 1:59 PM), up 1 h', 'an old answer says when');
  assert.equal(lead({ sessions: sessions({ version: null }) }), 'Opus 5.6, Claude Code not known, up 1 h');
  assert.equal(lead({ sessions: sessions({ model: 'claude-mythos-1' }) }), 'claude-mythos-1, Claude Code 2.1.354, up 1 h');
  for (const s of [sessions(null), sessions({}, { status: 'stale' }), sessions({}, { status: 'unavailable', data: null }), undefined]) assert.equal(lead({ sessions: s }), 'model not known, up 1 h');
  assert.equal(lead({ health: session({ state: 'down', startedAt: null }) }), 'offline');
  const loose = 'last answered 2:55 PM on Opus 5.6, Claude Code 2.1.354; up time not known';
  assert.equal(lead({ health: session({ startedAt: null }) }), loose);
  assert.equal(lead({ health: { ...session(), status: 'stale' } }), loose);
  assert.equal(lead({ health: { ...session({ state: 'down' }), status: 'stale' } }), loose, 'an old reading is not "offline"');
  assert.equal(lead({ health: { status: 'ok', data: { services: null } } }), loose);
  assert.equal(lead({ health: session({ state: 'unknown' }) }), loose, 'a session not known to be up has no up time');
  assert.equal(lead({ health: null, sessions: null }), 'not known');
  assert.equal(lead({ health: session({ startedAt: NOW - 90 * HOUR }), sessions: sessions({ at: NOW - 30 * HOUR }) }), 'Opus 5.6, Claude Code 2.1.354 (last answer Nov 9, 9:00 AM), up 3 d');
  assert.equal(part('lead', {}, { roster: { agents: [] } }).label, 'The lead');
});

test('the Server: behind says a restart is due, and points to the card only when there is one', () => {
  const server = over => part('server', over);
  assert.deepEqual(server({ whatsLive: live('behind') }), { key: 'server', label: 'Server', text: '2 changes behind, restart due', waits: true });
  assert.equal(server({ whatsLive: live('behind'), loops: { proposals: [{ class: 'restart-due' }] } }).text, '2 changes behind, restart due (its card is in Needs you)');
  assert.equal(server({ whatsLive: live('behind'), loops: { proposals: [{ class: 'missed-run' }] } }).text, '2 changes behind, restart due');
  assert.equal(server({ whatsLive: live('behind', 'current', { server: { state: 'behind', behind: 1 } }) }).text, '1 change behind, restart due');
  assert.deepEqual([server({ whatsLive: live('elsewhere') }).text, server({ whatsLive: live('elsewhere') }).waits], ["runs code that isn't on main", true]);
  assert.deepEqual([server({ whatsLive: live('unknown') }).text, server({ whatsLive: live('unknown') }).waits], ['not known', false]);
});

test('the Server, up to date after a tapped restart: when, for a day, and never after one that needs a look', () => {
  const server = (recent, w = live()) => part('server', { whatsLive: w, loops: { recent } }).text;
  const done = { class: 'restart-due', outcome: 'healed', at: NOW - 18 * MIN };
  assert.equal(server([done]), 'up to date (updated at 2:42 PM)');
  assert.equal(server([{ ...done, at: NOW - 23 * HOUR }]), 'up to date (updated at Nov 9, 4:00 PM)');
  assert.equal(server([{ ...done, at: NOW - 24 * HOUR }]), 'up to date');
  for (const other of [{ ...done, outcome: 'cleared' }, { ...done, outcome: 'declined' }, { ...done, class: 'missed-run' }]) assert.equal(server([other, done]), 'up to date (updated at 2:42 PM)', 'the last restart that ended');
  assert.equal(server([{ ...done, outcome: 'escalated' }, done]), 'up to date');
  for (const recent of [undefined, null, 'x', [null], [{ ...done, at: null }]]) assert.equal(server(recent), 'up to date');
  assert.equal(server([done], live('behind')), '2 changes behind, restart due', 'behind again: when it was updated is no news');
});

test('the page: what waits for a build, and a page that is itself an old one', () => {
  const page = (w, mine = MINE) => { const p = part('page', { whatsLive: w }, { mine }); return [p.text, p.waits]; };
  assert.deepEqual(page(live('current', 'behind')), ['3 changes waiting for a build', true]);
  assert.deepEqual(page(live('current', 'behind', { page: { state: 'behind', behind: 1, build: MINE } })), ['1 change waiting for a build', true]);
  assert.deepEqual(page(live('current', 'elsewhere')), ["built from files that aren't on main", true]);
  assert.deepEqual(page(live('current', 'unknown')), ['not known', false]);
  const other = (t, state = 'current') => live('current', 'current', { page: { state, behind: 0, build: id(t, '0000000f') } });
  assert.deepEqual(page(other(NOW - HOUR)), ['a newer build is out, reload this page', true], 'main is served, but not shown here');
  assert.deepEqual(page(other(NOW - 3 * HOUR)), ['not known', false], 'the look is from before the build this page is from');
  assert.deepEqual(page(live('current', 'current', { page: { state: 'current', behind: 0, build: 'scratch' } })), ['not known', false]);
  assert.deepEqual(page(live(), 'x-1'), ['not known', false], 'an id with no time in it');
  assert.deepEqual(page(live(), null), ['up to date', false], 'the dev server has no id');
  assert.equal(builtAt(MINE), NOW - 2 * HOUR);
  for (const bad of [null, 7, 'x-1', 'scratch']) assert.equal(builtAt(bad), null);
});

test('never "up to date" from an old look, a missing one or a page out of touch', () => {
  const both = (over, more) => view(over, more).parts.slice(1).map(p => p.text);
  assert.deepEqual(both({ whatsLive: live('current', 'current', { at: NOW - LOOK_OLD_MS }) }), ['up to date', 'up to date']);
  for (const w of [live('current', 'current', { at: NOW - LOOK_OLD_MS - 1 }), live('behind', 'behind', { at: NOW - LOOK_OLD_MS - 1 }), live('current', 'current', { at: null }), live('current', 'current', { at: NOW + HOUR }), undefined, null, {}]) {
    assert.deepEqual(both({ whatsLive: w }), ['not known', 'not known'], JSON.stringify(w));
  }
  // The server's own clock dates the look, so a device's wrong clock can't age it.
  assert.deepEqual(both({}, { now: NOW + 20 * MIN }), ['up to date', 'up to date']);
  for (const tone of ['stale', 'down', 'waiting']) {
    const v = view({}, { fresh: { tone } });
    assert.equal(line(v), 'Atlas: not known. Server: not known. Page: not known.');
    assert.ok(v.parts.every(p => !p.waits));
  }
  assert.equal(view({ health: null, sessions: null, whatsLive: undefined }).asOf, null, 'nothing read, no time');
});

test('the line is words alone: no button, link or command', () => {
  const src = readFileSync(new URL('../src/orbit/Now.jsx', import.meta.url), 'utf8');
  const from = src.indexOf('export function WhatsLive('), body = src.slice(from, src.indexOf('export function NowDetail('));
  assert.ok(from > 0);
  assert.doesNotMatch(body, /<button|<a |onClick|npm|CodeBlock/);
  assert.match(readFileSync(new URL('../src/orbit/OrbitApp.jsx', import.meta.url), 'utf8'), /\{nowChip && <WhatsLive payload=\{payload\} roster=\{roster\} fresh=\{fresh\} now=\{now\} \/>\}/);
});
