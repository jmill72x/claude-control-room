// Before bed (src/lib/orbit/before-bed.js, BeforeBed.jsx, useBeforeBed.js; single-pane build 18).
// Every card, item and percent is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { BED, BED_KEY, bedNight, parseBed, isClosed, closeBed, cardsUp, beforeBedView } from '../src/lib/orbit/before-bed.js';
import { questionText, NO_ANSWERS } from '../src/lib/orbit/answers.js';
import { clock } from '../src/lib/orbit/page.js';

const MIN = 60e3, HOUR = 60 * MIN;
const at = (h, m = 0, day = 14) => new Date(2026, 9, day, h, m).getTime();
const NOW = at(21);
const LEAD = 'Inventlead';
const ID = n => `0a1b2c3d-1111-4222-8333-${String(n).padStart(12, '0')}`;
const roster = { agents: [{ key: 'lead', name: LEAD }], tagOwners: {} };
const item = (n, extra = {}) => ({ id: ID(n), lane: 'idea', priority: 'P2', tag: 'Home', title: `Invented ${n}`, text: 'x', ...extra });
const ask = (extra = {}) => ({ kind: 'decide', what: 'Water the ferns?', ...extra });
const ownCard = (extra = {}) => ({ who: LEAD, run: null, tool: 'Bash', since: NOW - 12 * MIN, cardSince: NOW - 12 * MIN + 400, row: null, chat: true, ...extra });
const night = (extra = {}) => ({ reminders: 'hold', from: at(22), until: at(7, 0, 15), ...extra });
const heading = (extra = {}) => ({ endsAt: at(23, 50), pct: 40, low: 90, high: 90, fullFrom: null, fullBy: null, stopFrom: null, stopBy: null, ...extra });
const builds = (extra = {}) => ({ hold: null, limits: { session: 40, week: 20, sessionBar: 75, weekBar: 90 }, heading: null, night: night(), ...extra });

// Everything read, nothing found: each test says what is different.
const quiet = ({ now = NOW, ...o } = {}) => ({
  bed: bedNight(now), now, back: now - HOUR, roster, home: null, mark: null, answers: { ...NO_ANSWERS, can: true },
  payload: { approvalWaits: [] }, payloadAt: now - 5000, board: { loaded: true, readAt: now - 5000, todos: [item(1)] },
  answer: { generatedAt: now - 5000, builds: builds() }, mine: { pair: 'yes', push: 'on', device: 'iPhone' }, ...o
});
const view = o => beforeBedView(quiet(o));
const row = (v, key) => v?.rows.find(r => r.key === key) ?? null;

// ---- the hours ----

test('from 8 PM to 2 AM by this device\'s clock, and the night is one night over midnight', () => {
  assert.deepEqual(BED, { from: 20, until: 2 });
  assert.equal(bedNight(at(19, 59)), null);
  const one = { night: '2026-10-14', morning: '2026-10-15' };
  assert.deepEqual(bedNight(at(20)), { ...one, late: false });
  assert.deepEqual(bedNight(at(23, 59)), { ...one, late: false });
  assert.deepEqual(bedNight(at(0, 0, 15)), { ...one, late: true });
  assert.deepEqual(bedNight(at(1, 59, 15)), { ...one, late: true });
  assert.equal(bedNight(at(2, 0, 15)), null);
  assert.equal(bedNight(at(12)), null);
  assert.deepEqual(bedNight(new Date(2026, 11, 31, 22).getTime()), { night: '2026-12-31', morning: '2027-01-01', late: false }, 'a year\'s end');
});

test('both changes of the clocks: the hours and the days stay as the clock on the wall says', () => {
  // In a process of its own, so its zone is New York's whatever this one's is.
  const code = `import { bedNight } from ${JSON.stringify(new URL('../src/lib/orbit/before-bed.js', import.meta.url).href)};
    const say = iso => { const b = bedNight(Date.parse(iso)); return b && [b.night, b.morning, b.late].join(' '); };
    console.log(JSON.stringify([
      // Spring, 2027-03-14: 2:00 is skipped, so 1:59 is followed by 3:00.
      say('2027-03-13T19:59:00-05:00'), say('2027-03-13T20:00:00-05:00'), say('2027-03-14T01:59:00-05:00'), say('2027-03-14T03:00:00-04:00'), say('2027-03-14T20:00:00-04:00'),
      // Autumn, 2026-11-01: 1:00 to 2:00 comes twice.
      say('2026-10-31T20:00:00-04:00'), say('2026-11-01T01:30:00-04:00'), say('2026-11-01T01:30:00-05:00'), say('2026-11-01T02:00:00-05:00'), say('2026-11-01T20:00:00-05:00')
    ]));`;
  const got = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' }));
  assert.deepEqual(got, [
    null, '2027-03-13 2027-03-14 false', '2027-03-13 2027-03-14 true', null, '2027-03-14 2027-03-15 false',
    '2026-10-31 2026-11-01 false', '2026-10-31 2026-11-01 true', '2026-10-31 2026-11-01 true', null, '2026-11-01 2026-11-02 false'
  ]);
});

test('nothing found and everything read is no line, and no word anywhere says that all is well', () => {
  assert.equal(view(), null);
  assert.equal(view({ bed: null, payload: { approvalWaits: [ownCard()] } }), null, 'outside the hours');
  const src = readFileSync(new URL('../src/lib/orbit/before-bed.js', import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  assert.doesNotMatch(src, /all clear|nothing (?:could|will|is) |good night|all set|ready for/i);
});

// ---- a card that waits ----

test('his OK: who waits, how long, and what the night does to the reminders', () => {
  const v = view({ payload: { approvalWaits: [ownCard()] } });
  assert.equal(v.line, `Before bed: ${LEAD} is waiting on your OK.`);
  assert.deepEqual(row(v, 'card'), { key: 'card', line: `${LEAD} is waiting on your OK`, text: `${LEAD} is waiting on your OK (Bash) 12 min.`, sub: 'After 10 PM, no reminder comes until 7 AM.', to: { place: 'card' } });
  const sub = (n, now = NOW) => row(view({ now, payload: { approvalWaits: [ownCard()] }, answer: { generatedAt: now, builds: builds({ night: night(n) }) } }), 'card').sub;
  assert.equal(sub({}, at(23)), 'No reminder comes until 7 AM.');
  assert.equal(sub({ reminders: 'awake' }), 'After 10 PM, reminders come only while you use JarvisOS, until 7 AM.');
  assert.equal(sub({ reminders: 'awake' }, at(1, 0, 15)), 'Reminders come only while you use JarvisOS, until 7 AM.');
  for (const n of [{ reminders: 'always' }, { reminders: undefined }, { from: null }, { until: at(20) }]) assert.equal(sub(n), null, JSON.stringify(n));
});

test('the lead\'s own card before an older one of a run\'s, and how many more', () => {
  const run = ownCard({ run: 'Quill', since: NOW - 3 * HOUR, cardSince: NOW - 3 * HOUR + 1, row: 'r1' });
  assert.match(row(view({ payload: { approvalWaits: [run, ownCard()] } }), 'card').text, new RegExp(`^${LEAD} is waiting`));
  assert.match(row(view({ payload: { approvalWaits: [run, ownCard()] } }), 'card').sub, /^1 more card waits too\. After/);
  const two = view({ payload: { approvalWaits: [run, { ...run, run: 'Moss', since: run.since - 1 }, { ...run, run: 'Fern', since: run.since - 2 }] } });
  assert.match(two.line, /^Before bed: Fern is waiting on your OK\.$/, 'the oldest of them');
  assert.match(row(two, 'card').sub, /^2 more cards wait too\./);
});

test('one with no card in JarvisOS says where to answer it', () => {
  const sub = w => row(view({ payload: { approvalWaits: [ownCard(w)] } }), 'card').sub;
  assert.match(sub({ chat: false, noCard: 'terminal' }), /^It has no card here\. Answer it in the terminal at the Mac mini\. After/);
  assert.match(sub({ chat: false }), /^Answer it in the terminal at the Mac mini\. After/);
  assert.match(sub({ answer: { state: 'unsure', at: NOW - MIN, how: 'allow' } }), /^You allowed it at 8:59 PM, but it is not known that the answer reached/);
});

test('one answered in JarvisOS is none, and one answered on this page is none before the dashboard has heard', () => {
  assert.equal(view({ payload: { approvalWaits: [ownCard({ answer: { state: 'sent', at: NOW - 1000, how: 'allow' } })] } }), null);
  const w = ownCard();
  const card = { requestId: 'abcde', tool: 'Bash', description: 'x', inputPreview: '{"command":"ls"}', state: 'open', openedAt: w.cardSince, relayedAt: w.cardSince, expiresAt: NOW + HOUR };
  const home = s => ({ paired: true, card, gone: false, closedAt: null, shownAt: NOW - MIN, open: 1, approvals: { mode: 'on' }, device: { approver: true }, failed: false, ...s });
  const up = h => cardsUp({ payload: { approvalWaits: [w] }, home: h, now: NOW });
  assert.equal(up(home()).length, 1, 'the card on the page and its wait are one');
  assert.equal(up(home({ closedAt: NOW - 500, open: 0, card: { ...card, state: 'allowed', answeredAt: NOW - 500 } })).length, 0);
  const early = cardsUp({ payload: { approvalWaits: [] }, home: home(), now: NOW });
  assert.deepEqual([early.length, early[0].times], [1, [w.cardSince]], 'the chat has it, the dashboard not yet');
  assert.deepEqual(up(null)[0].times, [w.since, w.cardSince]);
});

// ---- the session's stop ----

const session = (h, more = {}, o = {}) => view({ answer: { generatedAt: NOW, builds: builds({ heading: h, ...more }) }, ...o });

test('the session: when it reaches the stop, at the last hour\'s pace and to the nearest five minutes', () => {
  const s = h => row(session(heading(h)), 'session')?.text ?? null;
  assert.equal(s({ stopFrom: at(22, 12), stopBy: at(22, 12) }), 'At the last hour\'s pace the session reaches its stop at about 10:10 PM.');
  assert.equal(s({ stopFrom: at(22, 12), stopBy: at(23, 3) }), 'At the last hour\'s pace the session reaches its stop between 10:10 PM and 11:05 PM.');
  assert.equal(s({ stopFrom: at(22, 12), stopBy: null }), 'At the last hour\'s pace the session could reach its stop as early as 10:10 PM.');
  const v = session(heading({ stopFrom: at(22, 12), stopBy: at(22, 12) }));
  assert.equal(v.line, 'Before bed: at the last hour\'s pace the session reaches its stop at about 10:10 PM.');
  assert.deepEqual([row(v, 'session').sub, row(v, 'session').to], [`From 75% JarvisOS asks ${LEAD} for no new build. It resets at 11:50 PM.`, { place: 'usage' }]);
});

test('the session: silent with no heading, with no stop before the reset, with one just before it, and once a time has passed', () => {
  for (const h of [null, undefined, heading(), heading({ stopFrom: at(23, 41), stopBy: at(23, 41) }), heading({ stopFrom: NOW, stopBy: at(23) }), heading({ endsAt: NOW, stopFrom: NOW + MIN, stopBy: NOW + MIN })]) assert.equal(session(h), null, JSON.stringify(h));
  assert.notEqual(session(heading({ stopFrom: at(23, 40), stopBy: at(23, 40) })), null);
  assert.match(session(heading({ endsAt: at(23, 38), stopFrom: at(23), stopBy: at(23, 38) })).line, /between 11:00 PM and 11:38 PM/, 'never a time after the reset');
});

test('the session at its stop is said without a pace, heading or not', () => {
  const at90 = { limits: { session: 75, week: 20, sessionBar: 75, weekBar: 90 } };
  const sub = v => row(v, 'session').sub;
  const v = session(null, { ...at90, hold: { why: 'session', pct: 75, bar: 75, resetsAt: at(23, 50) } });
  assert.equal(v.line, 'Before bed: the session is at its stop.');
  assert.equal(sub(v), `It is at 75%, and from 75% JarvisOS asks ${LEAD} for no new build. It resets at 11:50 PM.`);
  assert.equal(sub(session(null, { ...at90, hold: { why: 'card', since: NOW } })), `It is at 75%, and from 75% JarvisOS asks ${LEAD} for no new build.`, 'the card is the hold, and nobody says when it resets');
  assert.doesNotMatch(sub(session(null, { ...at90, hold: { why: 'week', pct: 91, bar: 90, resetsAt: at(9, 0, 16) } })), /resets/, 'the week\'s reset is not the session\'s');
  assert.match(sub(session(heading(), at90)), /It resets at 11:50 PM\.$/);
  assert.equal(session(heading({ endsAt: NOW + 9 * MIN }), at90), null, 'nearly over');
  assert.equal(session(heading({ endsAt: NOW - 1 }), at90), null, 'over');
});

// ---- the board ----

const onBoard = (todos, o = {}) => view({ board: { loaded: true, readAt: NOW, todos }, ...o });

test('everything marked next waits on him; nothing marked at all says nothing', () => {
  const v = onBoard([item(1, { next: 2, ask: ask() }), item(2, { next: 1, ask: ask({ kind: 'word' }) }), item(3)]);
  assert.deepEqual(row(v, 'next'), { key: 'next', line: 'everything marked next waits on you', text: 'Everything marked next waits on you.', sub: `Invented 2, and 1 more. ${LEAD} can still start other work.`, to: { place: 'item', id: ID(2) } });
  assert.match(row(onBoard([item(1, { next: 1, ask: ask() })]), 'next').sub, /^Invented 1\. /);
  assert.equal(onBoard([item(1, { next: 1, ask: ask() }), item(2, { next: 2 })]), null, 'one can start');
  assert.equal(onBoard([item(1), item(2, { ask: ask() })]), null, 'nothing marked');
  assert.equal(onBoard([item(1, { next: 1, lane: 'done', ask: ask() })]), null, 'a mark on a finished one is over');
  assert.equal(row(onBoard([item(1, { next: 1, lane: 'done' }), item(2, { next: 2, ask: ask() })]), 'next').to.id, ID(2));
  assert.equal(onBoard([item(1, { next: 1, ask: ask() }), item(2, { next: 1 })]), null, 'a repeated number is a mark all the same');
});

test('something of his due the day the night ends on, tomorrow before midnight and today after it', () => {
  const due = (n, day, extra = {}) => item(n, { due: day, ask: ask(extra) });
  const v = onBoard([due(1, '2026-10-15', { time: '10:00' }), due(2, '2026-10-14'), due(3, '2026-10-16'), item(4, { due: '2026-10-15' }), due(5, '2026-10-15', { what: ' ' })]);
  assert.equal(v.line, 'Before bed: one thing of yours is due tomorrow.');
  assert.deepEqual([row(v, 'due').text, row(v, 'due').sub, row(v, 'due').to], ['Yours tomorrow: Invented 1', 'At 10 AM.', { place: 'item', id: ID(1) }]);
  const late = view({ now: at(0, 30, 15), board: { loaded: true, readAt: at(0, 30, 15), todos: [due(1, '2026-10-15'), due(2, '2026-10-16')] } });
  assert.deepEqual([late.line, row(late, 'due').text, row(late, 'due').sub], ['Before bed: one thing of yours is due today.', 'Yours today: Invented 1', null]);
  const two = row(onBoard([due(1, '2026-10-15'), due(2, '2026-10-15', { time: '09:00' }), due(3, '2026-10-15')]), 'due');
  assert.deepEqual([two.text, two.sub, two.to], ['3 things of yours are due tomorrow.', 'Invented 2, and 2 more.', { place: 'due' }]);
  assert.deepEqual(row(onBoard([due(1, '2026-10-15', { kind: 'word' }), due(2, '2026-10-15', { kind: 'do' })]), 'due').to, { place: 'item', id: ID(1) }, 'the Due soon tile has no word asks');
  assert.equal(row(onBoard([item(1, { due: '2026-10-15', ask: ask(), title: '', text: '' })]), 'due').text, 'Yours tomorrow: (no text)');
});

test('what he answered waits on him no more, and what he put off is not brought up again', () => {
  const t = item(1, { next: 1, due: '2026-10-15', ask: ask() });
  const desk = quiet().answers, P = 'a'.repeat(64);
  const answered = { ...desk, prints: { [questionText(t)]: P }, answers: { [t.id]: { id: 'm_abcdef12', item: t.id, shown: P, at: NOW - MIN, choice: 'yes', text: null, state: 'delivered', device: 'A phone', again: false, reply: null } } };
  assert.deepEqual(onBoard([t]).rows.map(r => r.key), ['next', 'due']);
  assert.equal(onBoard([t], { answers: answered }), null);
  const away = { ...desk, prints: { [questionText(t)]: P }, away: { today: '2026-10-14', days: 14, items: { [t.id]: { shown: P, until: '2026-10-15', back: at(7, 0, 15), due: '2026-10-15', priority: 'P2' } } } };
  assert.equal(onBoard([t], { answers: away }), null);
  const both = onBoard([t, item(2, { next: 2, ask: ask() })], { answers: away });
  assert.deepEqual([both.rows.map(r => r.key), row(both, 'next').to, row(both, 'next').sub.startsWith('Invented 2. ')], [['next'], { place: 'item', id: ID(2) }, true], 'one put off, one not: still everything, and it opens the one in front of him');
});

// ---- this device's notifications ----

test('no notifications on this device, by why; a computer is not asked', () => {
  const push = (p, device = 'iPhone') => view({ mine: { pair: 'yes', push: p, device } });
  assert.deepEqual(row(push('off'), 'push'), { key: 'push', line: 'this iPhone gets no notifications', text: 'This iPhone gets no notifications.', sub: 'Turn them on in the chat\'s settings.', to: { place: 'push' } });
  assert.match(row(push('blocked', 'iPad'), 'push').sub, /blocked/);
  assert.equal(push('blocked', 'iPad').line, 'Before bed: this iPad gets no notifications.');
  assert.equal(push('home-screen').line, 'Before bed: this iPhone gets no notifications in this tab.');
  assert.equal(push('unsupported', 'device').line, 'Before bed: this device can\'t get notifications here.');
  assert.equal(push('server-off').line, 'Before bed: no device gets notifications now.');
  for (const p of ['on', 'skip', 'toString']) assert.equal(push(p), null, p);
});

// ---- what could not be read ----

test('each check that could not be made is named, and none of them hides the others', () => {
  const cases = [
    [{ payload: null }, 'the approval cards'], [{ payload: {} }, 'the approval cards'], [{ payloadAt: NOW - 4 * MIN }, 'the approval cards'], [{ payloadAt: null }, 'the approval cards'],
    [{ answer: null }, 'the session limit'], [{ answer: { generatedAt: NOW - 6 * MIN, builds: builds() } }, 'the session limit'], [{ answer: { generatedAt: NOW, builds: null } }, 'the session limit'],
    [{ answer: { generatedAt: NOW, builds: builds({ night: undefined }) } }, 'the session limit'], [{ answer: { generatedAt: NOW, builds: builds({ limits: null }) } }, 'the session limit'],
    [{ answer: { generatedAt: NOW, builds: builds({ limits: { session: 40 } }) } }, 'the session limit'],
    [{ board: { loaded: false, readAt: null, todos: [] } }, 'the board'], [{ board: { loaded: false, readAt: NOW, todos: [] } }, 'the board'], [{ board: { loaded: true, readAt: NOW - 4 * MIN, todos: [] } }, 'the board'],
    [{ mine: { pair: 'yes', push: 'unread', device: 'iPhone' } }, 'this device\'s notifications'], [{ mine: { pair: 'yes', push: null, device: 'iPhone' } }, 'this device\'s notifications'],
    [{ mine: { pair: 'unread', push: null, device: 'iPhone' } }, 'what could stop the night'], [{ mine: { pair: null, push: null, device: 'iPhone' } }, 'what could stop the night']
  ];
  for (const [o, name] of cases) {
    assert.deepEqual([view(o).line, view(o).rows], [`Before bed: couldn't check ${name}.`, []], JSON.stringify(o).slice(0, 90));
    // Only usage readings the server itself has none of are no matter of waiting.
    if (!o.answer?.builds?.night || Math.abs(NOW - o.answer.generatedAt) > MIN) assert.equal(view({ ...o, back: NOW - 10e3 }), null, `${name}: still on its way when the page has only just come back`);
  }
  const soon = { payload: { approvalWaits: [ownCard()] }, answer: null };
  assert.equal(view({ ...soon, back: NOW - 10e3 }), null, 'one line, said once: what is found waits for the rest');
  assert.equal(view(soon).line, `Before bed: ${LEAD} is waiting on your OK. Couldn't check the session limit.`);
  const all = view({ payload: null, answer: null, board: { loaded: false, readAt: null, todos: [] }, mine: { pair: 'yes', push: 'off', device: 'iPhone' } });
  assert.equal(all.line, 'Before bed: this iPhone gets no notifications. Couldn\'t check the approval cards, the session limit and the board.');
});

test('the answers are waited for a moment, and without them the board\'s word stands', () => {
  const t = item(1, { due: '2026-10-15', ask: ask() });
  const none = { ...quiet().answers, can: null };
  assert.equal(onBoard([t], { answers: none, back: NOW - 10e3 }), null);
  assert.equal(onBoard([t], { answers: none }).rows.length, 1);
  assert.equal(onBoard([t], { answers: null }).rows.length, 1);
});

test('a device that is not paired is shown nothing, whatever waits', () => {
  assert.equal(view({ payload: { approvalWaits: [ownCard()] }, mine: { pair: 'no', push: null, device: 'iPhone' } }), null);
});

// ---- the line ----

test('the line names what stops the most and counts the rest, in this order', () => {
  const t = item(1, { next: 1, due: '2026-10-15', ask: ask() });
  const v = view({ payload: { approvalWaits: [ownCard()] }, board: { loaded: true, readAt: NOW, todos: [t] }, mine: { pair: 'yes', push: 'off', device: 'iPhone' }, answer: { generatedAt: NOW, builds: builds({ heading: heading({ stopFrom: at(22), stopBy: at(22) }) }) } });
  assert.deepEqual(v.rows.map(r => r.key), ['card', 'session', 'next', 'push', 'due']);
  assert.equal(v.line, `Before bed: ${LEAD} is waiting on your OK, and 4 more things.`);
  assert.equal(onBoard([t]).line, 'Before bed: everything marked next waits on you, and 1 more thing.');
});

// ---- closed ----

test('one tap closes it for that night; a card that comes later brings it back, and only while it waits', () => {
  const w = ownCard(), v = o => view({ mine: { pair: 'yes', push: 'off', device: 'iPhone' }, ...o });
  const mark = closeBed(null, '2026-10-14', v({ payload: { approvalWaits: [w] } }).cards);
  assert.deepEqual(mark, { night: '2026-10-14', seen: [w.since, w.cardSince] });
  assert.equal(v({ mark, payload: { approvalWaits: [w] } }), null);
  assert.equal(v({ mark }), null, 'answered since');
  assert.equal(v({ mark, payload: { approvalWaits: [{ ...w, since: w.cardSince }] } }), null, 'the same card, told by its other time');
  assert.equal(v({ mark, payload: { approvalWaits: [{ ...w, since: w.since - 900 }] } }), null, 'one of the two is enough');
  assert.equal(v({ mark, payload: null }), null, 'a read that fails later is no reason to open it again');
  const newer = ownCard({ since: NOW - MIN, cardSince: NOW - MIN + 300 });
  const again = v({ mark, payload: { approvalWaits: [w, newer] } });
  assert.deepEqual(again.rows.map(r => r.key), ['card', 'push']);
  const closed = closeBed(mark, '2026-10-14', again.cards);
  assert.equal(closed.seen.length, 4);
  assert.deepEqual(closeBed(mark, '2026-10-14', cardsUp({ payload: { approvalWaits: [newer] }, now: NOW })), closed, 'the first one is still known, should it be listed again');
  assert.equal(v({ mark: closed, payload: { approvalWaits: [w, newer] } }), null);
  assert.notEqual(v({ mark: closed, bed: { night: '2026-10-15', morning: '2026-10-16', late: false } }), null, 'the next night starts over');
  assert.deepEqual(closeBed(mark, '2026-10-15', []), { night: '2026-10-15', seen: [] });
  assert.equal(isClosed(null, '2026-10-14', []), false);
});

test('the mark as it was stored, or nothing', () => {
  assert.deepEqual(parseBed('{"night":"2026-10-14","seen":[1,"2",null,3],"more":1}'), { night: '2026-10-14', seen: [1, 3] });
  for (const odd of [null, '', 'x', '[]', 'null', '{"night":5,"seen":[]}', '{"night":"2026-10-14"}']) assert.equal(parseBed(odd), null, String(odd));
});

// ---- how the page uses it ----

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');

test('it reads and never acts: no permission asked, no subscription changed, nothing sent, and its mark stays in this browser', () => {
  assert.equal(BED_KEY, 'jos.bed.closed');
  const hook = src('orbit/useBeforeBed.js');
  assert.doesNotMatch(hook, /fetch\(|sendBeacon|POST|turnOn|turnOff|resync|requestPermission/);
  assert.deepEqual([...new Set(hook.match(/push\.\w+\(/g))].sort(), ['push.currentSubscription(', 'push.permission(', 'push.pushKey(', 'push.support(']);
  assert.match(hook, /const on = active && visible && night !== null;/);
  assert.match(hook, /if \(!on\) return undefined;\n\s*let alive = true;/, 'nothing is read outside the hours');
  assert.match(hook, /if \(e\.key === BED_KEY \|\| e\.key === null\) setMark\(readMark\(\)\);/, 'closed in another tab');
  for (const f of ['orbit/OrbitApp.jsx', 'orbit/Overview.jsx', 'orbit/BeforeBed.jsx', 'orbit/Strip.jsx']) assert.doesNotMatch(src(f), /BED_KEY|jos\.bed|localStorage/);
  assert.doesNotMatch(src('lib/orbit/before-bed.js'), /fetch|localStorage|Notification\b/);
});

test('it stands over Since you were last here, and every place a row opens is on the page', () => {
  const page = src('orbit/Overview.jsx'), app = src('orbit/OrbitApp.jsx');
  assert.ok(page.indexOf('{bed && <BeforeBed ') > 0 && page.indexOf('{bed && <BeforeBed ') < page.indexOf('{away && <Since '));
  assert.match(app, /useBeforeBed\(\{ active: isOverview, night: bed\?\.night \?\? null \}\)/);
  assert.match(app, /settingsFirst=\{chatSettings\} onSettingsShown=\{\(\) => setChatSettings\(false\)\}/);
  assert.match(src('orbit/HomeCard.jsx'), /className="o-chat o-wait-ok"/);
  assert.equal(clock(at(22)).replace(':00', ''), '10 PM');
});
