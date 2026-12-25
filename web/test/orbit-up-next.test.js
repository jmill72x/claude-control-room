import test from 'node:test';
import assert from 'node:assert/strict';
import { nextItems, upNextView, headingWords, atWords, ANSWER_OLD_MS, ORDER_OLD_MS } from '../src/lib/orbit/up-next.js';

const MIN = 60e3, HOUR = 60 * MIN;
const now = new Date(2026, 11, 22, 13, 0).getTime();
const roster = { agents: [{ key: 'lead', name: 'Inventlead' }, { key: 'quill', name: 'Quill' }] };
const item = (id, next, more = {}) => ({ id, title: `Invented thing ${id}`, lane: 'idea', next, ...more });
const run = (id, kind, more = {}) => ({ id, agent: 'quill', type: 'quill', kind, start: now - HOUR, last: now, ...more });
const payloadOf = ({ runs = [], more = 0, waits = [], health = null } = {}) => ({
  sessions: { status: 'ok', data: { liveAgents: { runs, more } } }, approvalWaits: waits,
  ...(health ? { health: { status: health.status ?? 'ok', data: { services: [{ kind: 'session', state: health.state }] } } } : {})
});
const room = (more = {}) => ({ floor: 2, enough: false, hold: null, limits: { session: 41, week: 63, sessionBar: 75, weekBar: 90 }, askedAt: null, askAgainAt: null, orderAt: null, ...more });
const view = ({ todos = [], loaded = true, builds = room(), at = now, answer, ...rest } = {}) => upNextView({
  payload: payloadOf(rest), answer: answer === undefined ? { generatedAt: at, builds } : answer, board: { todos, loaded }, roster, now
});

const HEAD = { endsAt: now + 3 * HOUR + 50 * MIN, pct: 22, low: 44.2, high: 44.2, fullFrom: null, fullBy: null };
const said = (h = {}, o = {}) => headingWords({ ...HEAD, ...h }, { now, builds: 2, ...o });
const at = min => now + min * MIN;

test('where the session is heading: its end, one figure to the nearest 5, and what it rests on', () => {
  assert.equal(said(), "This session ends at 4:50 PM. At the last hour's pace it gets to about 45%.");
  assert.match(said({ low: 98, high: 98 }), /about 95%\.$/, 'about 100% is a claim of its own');
  assert.match(said({ pct: 46, low: 47.1, high: 47.1 }), /pace it stays at about 46%\.$/, 'never under what is used, nor getting to it');
  assert.match(said({ pct: 61, low: 62.3, high: 62.3 }), /pace it stays at about 61%\.$/);
  assert.match(said({ pct: 61, low: 62.5, high: 62.5 }), /pace it gets to about 65%\.$/);
  assert.equal(said({ low: 22, high: 22 }), "This session ends at 4:50 PM. At the last hour's pace it stays at about 22%.");
  assert.match(said({ endsAt: new Date(2026, 11, 23, 0, 30).getTime() }), /^This session ends Wed at 12:30 AM\./);
});

test('an uneven hour is a range, rounded outward, and never under what is used', () => {
  assert.match(said({ low: 36, high: 58.5 }), /it gets to between 35% and 60%\.$/);
  assert.match(said({ low: 22, high: 41 }), /between 22% and 45%\.$/);
  assert.match(said({ low: 68, high: 100, fullFrom: at(162) }), /between 65% and 100%, and could be full as early as 3:40 PM\.$/);
});

test('100% or more says when it would be full, to five minutes; just before the end only when all of it is there', () => {
  const full = (from, by) => said({ low: 100, high: 100, fullFrom: at(from), fullBy: at(by) });
  assert.match(full(131, 131), /pace it would be full at about 3:10 PM\.$/);
  assert.match(full(100, 175), /pace it would be full between 2:40 PM and 3:55 PM\.$/);
  assert.match(full(224, 224), /pace it would be full just before it ends\.$/);
  assert.match(full(100, 224), /pace it would be full between 2:40 PM and 4:45 PM\.$/, 'the first of the two is hours away');
  assert.match(full(200, 224), /pace it would be full between 4:20 PM and 4:45 PM\.$/);
});

test('no time in the line is after the session\'s end, whatever minute it ends on', () => {
  const minutes = s => [...s.matchAll(/(\d+):(\d\d) (AM|PM)/g)].map(([, h, m]) => (Number(h) % 12) * 60 + Number(m));
  let ran = 0;
  for (let ends = 180; ends < 190; ends++) for (let by = ends - 40; by <= ends; by++) for (const from of [by, by - 25, by - 60]) {
    const line = said({ endsAt: at(ends) + 20e3, low: 100, high: 100, fullFrom: at(from), fullBy: at(by) });
    const [end, ...times] = minutes(line);
    assert.ok(times.every(t => t <= end), line);
    ran += times.length;
  }
  assert.ok(ran > 1000);
  assert.match(said({ endsAt: at(178), low: 100, high: 100, fullFrom: at(145), fullBy: at(178) }), /ends at 3:58 PM\. .* between 3:25 PM and 3:58 PM\.$/);
  assert.match(said({ endsAt: at(178), high: 100, fullFrom: at(178) }), /as early as 3:58 PM\.$/);
});

test('with no build running, the pace is of builds that are over, and it says so; not when nothing rises, or the count is not known', () => {
  assert.match(said({}, { builds: 0 }), /about 45%\. No build is running now, so it may end lower\.$/);
  assert.match(said({ low: 100, high: 100, fullFrom: at(131), fullBy: at(131) }, { builds: 0 }), /3:10 PM\. No build is running now/);
  assert.doesNotMatch(said({ low: 22, high: 22 }, { builds: 0 }), /No build/);
  assert.match(said({ pct: 61, low: 62.3, high: 62.3 }, { builds: 0 }), /stays at about 61%\.$/, 'it can\'t end under what is used');
  assert.match(said({ pct: 61, low: 61, high: 68 }, { builds: 0 }), /between 61% and 70%\. No build/);
  assert.doesNotMatch(said({}, { builds: null }), /No build/);
});

test('nothing without a heading, with half of one, or once a time in it has passed', () => {
  assert.equal(headingWords(undefined, { now }), null);
  for (const h of [{ pct: null }, { low: 'x' }, { endsAt: now }, { low: 100, fullFrom: at(-1), fullBy: at(-1) }, { high: 100, fullFrom: at(-1) }]) assert.equal(said(h), null, JSON.stringify(h));
});

test('the part has the line from a current answer alone, and does not say the reset twice', () => {
  const builds = room({ heading: HEAD });
  assert.equal(view({ builds }).heading, "This session ends at 4:50 PM. At the last hour's pace it gets to about 45%. No build is running now, so it may end lower.");
  assert.equal(view({ builds, runs: [run('1', 'build')] }).heading, "This session ends at 4:50 PM. At the last hour's pace it gets to about 45%.");
  assert.equal(view({ builds, runs: [run('1', undefined)] }).heading, "This session ends at 4:50 PM. At the last hour's pace it gets to about 45%.");
  assert.equal(view().heading, null, 'an older server');
  assert.equal(view({ answer: { generatedAt: now - ANSWER_OLD_MS, builds } }).heading, null);
  const high = { heading: { ...HEAD, pct: 78, low: 90, high: 90 }, hold: { why: 'session', pct: 78, bar: 75, resetsAt: HEAD.endsAt } };
  const two = [run('1', 'build'), run('2', 'build')];
  assert.equal(view({ builds: room(high), runs: two }).heading, "At the last hour's pace the session gets to about 90%.");
  assert.match(view({ builds: room({ ...high, hold: { ...high.hold, resetsAt: null } }), runs: two }).heading, /^This session ends at 4:50 PM\./);
  assert.match(view({ builds: room(high), runs: two, health: { state: 'down' } }).heading, /^This session ends at 4:50 PM\./, 'the line above says he is offline');
});

test('the marked items, in order, however the board lists them', () => {
  const v = nextItems([item('c', 3), item('x'), item('a', 1), item('b', 2, { lane: 'doing' })]);
  assert.deepEqual(v, { items: [{ id: 'a', name: 'Invented thing a', waits: false }, { id: 'b', name: 'Invented thing b', waits: false }, { id: 'c', name: 'Invented thing c', waits: false }], left: 0 });
});

test('a done item is left out without a word, and its number is free for another', () => {
  assert.deepEqual(nextItems([item('a', 1, { lane: 'done' }), item('b', 1)]), { items: [{ id: 'b', name: 'Invented thing b', waits: false }], left: 0 });
});

test('two with one number are both left out, and so is a number that is none', () => {
  const v = nextItems([item('a', 2), item('b', 2), item('c', 1), item('d', '3'), item('e', 0), item('f', 4), item('g', 1.5), item('h', null), null, 'x']);
  assert.deepEqual(v.items.map(i => i.id), ['c']);
  assert.equal(v.left, 6);
  assert.deepEqual(nextItems(null), { items: [], left: 0 });
});

test('an ask of his words, a choice or a step waits on him; another kind does not', () => {
  const v = nextItems([item('a', 1, { ask: { kind: 'word', what: 'x' } }), item('b', 2, { ask: { kind: 'decide', what: 'x' } }), item('c', 3, { ask: { kind: 'do', what: 'x' } })]);
  assert.deepEqual(v.items.map(i => i.waits), [true, true, true]);
  assert.equal(nextItems([item('a', 1, { ask: { kind: 'other' } })]).items[0].waits, false);
});

test('builds are counted, reviews and helpers are not', () => {
  assert.equal(view({ runs: [run('1', 'build'), run('2', 'review'), run('3', 'other')] }).count, '1 build running.');
  assert.equal(view({ runs: [run('2', 'review')] }).count, 'No build is running.');
  assert.equal(view({ runs: [run('1', 'build'), run('2', 'build')] }).count, '2 builds running.');
});

test('a run of unknown kind, or a list cut short: the count is not given, and nothing rests on it', () => {
  for (const v of [view({ runs: [run('1', 'build'), run('2', undefined)] }), view({ runs: [run('1', 'build')], more: 2 })]) {
    assert.equal(v.count, 'How many of these runs are builds is not known.');
    assert.equal(v.why, null);
  }
});

test('a build stopped on a card is said to wait', () => {
  const waits = [{ who: 'Inventlead', run: 'Quill', tool: 'Bash', since: now - 40 * MIN, row: '1', chat: true }];
  assert.equal(view({ runs: [run('1', 'build'), run('2', 'build')], waits }).count, '2 builds running, 1 of them waiting on your OK.');
  assert.equal(view({ runs: [run('1', 'build')], waits }).count, '1 build running, waiting on your OK.');
});

test('below the floor and nothing in the way: what the wake-up does, and when it last did', () => {
  const v = view({ runs: [run('1', 'build')], builds: room({ askedAt: now - 10 * MIN, askAgainAt: now + 50 * MIN }) });
  assert.equal(v.why, 'Below 2, JarvisOS asks Inventlead to start another. It last asked at 12:50 PM, and asks again at 1:50 PM at the earliest.');
  assert.equal(v.limits, 'Session 41%, week 63%. JarvisOS stops asking at 75% and 90%.');
  assert.equal(v.tone, 'idle');
  assert.equal(view().why, 'Below 2, JarvisOS asks Inventlead to start another.');
});

test('at the floor or over: never a number of free places', () => {
  const v = view({ runs: [run('1', 'build'), run('2', 'build')] });
  assert.equal(v.why, 'Inventlead keeps at least 2 going while usage allows, and may start more.');
  assert.doesNotMatch(JSON.stringify(v), /room/);
});

test('a limit stops every new build, also with two running, and says its reset', () => {
  const session = room({ hold: { why: 'session', pct: 78, bar: 75, resetsAt: now + 2 * HOUR } });
  const v = view({ runs: [run('1', 'build'), run('2', 'build')], builds: session });
  assert.equal(v.why, 'JarvisOS asks Inventlead for no new build: the session is at 78%, and the stop is 75%. It resets at 3:00 PM.');
  assert.equal(v.limits, null);
  assert.equal(v.tone, 'warn');
  const week = room({ hold: { why: 'week', pct: 91, bar: 90, resetsAt: new Date(2026, 11, 24, 0, 0).getTime() } });
  assert.equal(view({ builds: week }).why, 'JarvisOS asks Inventlead for no new build: the week is at 91%, and the stop is 90%. It resets Thu at 12:00 AM.');
});

test('a reset that has passed is not said to come; one not known is not said', () => {
  const at = resetsAt => view({ builds: room({ hold: { why: 'session', pct: 78, bar: 75, resetsAt } }) }).why;
  assert.match(at(now - 3 * MIN), /Its window ended at 12:57 PM; the next reading will say\.$/);
  assert.match(at(null), /the stop is 75%\.$/);
});

test("the lead's own card stops it while the dashboard still has the card open", () => {
  const builds = room({ hold: { why: 'card', since: now - 12 * MIN, tool: 'Bash' } });
  const own = { who: 'Inventlead', run: null, tool: 'Bash', since: now - 12 * MIN, chat: true };
  assert.equal(view({ builds, waits: [own] }).why, 'No new build starts: Inventlead is waiting on your OK, 12 min so far.');
  // Answered since: by its answer, or gone from the list, or only another run's card is left.
  for (const waits of [[], [{ ...own, answer: { at: now, how: 'allow', state: 'sent' } }], [{ ...own, run: 'Quill' }]]) assert.equal(view({ builds, waits }).why, null);
});

test('the wake-up held: said while it would have asked, not with enough builds live', () => {
  const said = { off: /the idle wake-up is off/, stopped: /a stop file is there/, quiet: /^Quiet hours: .* until 7 AM\.$/, runs: /could not be read in full/, 'no-work': /no open item is free/ };
  for (const [why, words] of Object.entries(said)) {
    const builds = room({ hold: { why, asks: false, until: 7 } });
    const v = view({ builds });
    assert.match(v.why, words);
    assert.doesNotMatch(v.why, /No new build starts/);
    assert.equal(view({ builds, runs: [run('1', 'build'), run('2', 'build')] }).why, null);
  }
  assert.equal(view({ builds: room({ hold: { why: 'something new' } }) }).why, null);
});

test('limits that were not read are named as that, with no percent', () => {
  const v = view({ builds: room({ hold: { why: 'usage' }, limits: null }) });
  assert.equal(v.why, "The usage limits can't be read now, so JarvisOS doesn't ask Inventlead for a new build.");
  assert.equal(v.limits, null);
});

test('offline goes before any other reason, and only on a health reading that is current', () => {
  const builds = room({ hold: { why: 'usage' } });
  assert.equal(view({ builds, health: { state: 'down' } }).why, 'Inventlead is offline, so no new build starts.');
  assert.match(view({ builds, health: { state: 'down', status: 'stale' } }).why, /usage limits/);
  assert.match(view({ builds, health: { state: 'up' } }).why, /usage limits/);
});

test('no answer, an old one, or a server from before it: the count and the items, no reason', () => {
  const todos = [item('a', 1)];
  const answers = [null, { generatedAt: now, idle: { state: 'session-high' } }, { generatedAt: now - ANSWER_OLD_MS, builds: room({ hold: { why: 'usage' } }) }, { builds: room({ hold: { why: 'usage' } }) }];
  for (const answer of answers) {
    const v = view({ answer, todos, runs: [run('1', 'build')] });
    assert.equal(v.count, '1 build running.');
    assert.equal(v.why, null);
    assert.equal(v.limits, null);
    assert.equal(v.items.length, 1);
  }
});

test('nothing marked says who has not picked; marks that are all wrong say that; an unread board says nothing', () => {
  assert.equal(view({ todos: [item('a')] }).none, "Inventlead hasn't picked the next builds.");
  assert.equal(view({ todos: [item('a', 1, { lane: 'done' })] }).none, "Inventlead hasn't picked the next builds.");
  assert.match(view({ todos: [item('a', 1), item('b', 1)] }).none, /wrong or repeated numbers/);
  assert.equal(view({ todos: [], loaded: false }).none, null);
  assert.equal(view({ todos: [item('a', 1)] }).none, null);
});

test('an order 12 hours old says when it changed; a younger one, or an empty one, does not', () => {
  const at = now - ORDER_OLD_MS;
  assert.equal(view({ todos: [item('a', 1)], builds: room({ orderAt: at }) }).note, 'This order last changed at 1:00 AM.');
  assert.equal(view({ todos: [item('a', 1)], builds: room({ orderAt: at + 1 }) }).note, null);
  assert.equal(view({ builds: room({ orderAt: at }) }).note, null);
  assert.equal(view({ todos: [item('a', 1), item('b', 2), item('c', 2)] }).note, '2 more are marked with a wrong or repeated number, so left out.');
});

test('a time says its day when it is not today', () => {
  assert.equal(atWords(now + HOUR, now), 'at 2:00 PM');
  assert.equal(atWords(new Date(2026, 11, 20, 9, 5).getTime(), now), 'Sun at 9:05 AM');
  assert.equal(atWords(new Date(2026, 11, 2, 9, 5).getTime(), now), 'Dec 2 at 9:05 AM');
});

test('a hostile title is cut and stays one plain string', () => {
  const v = nextItems([item('a', 1, { title: `<b>${'x'.repeat(300)}` })]).items[0];
  assert.equal(Array.from(v.name).length, 90);
});
