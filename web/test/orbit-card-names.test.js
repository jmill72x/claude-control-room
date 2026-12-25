// What a card is called (NEXT §205): the page's words for a named card, the service worker's
// tag for its notification, and the day's cards by kind in Before bed. Every name and text is
// invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { cardLines, readLine, NAMED_WORDS, AGENT_ONE } from '../src/lib/orbit/card-line.js';
import { permissionView, shownInput } from '../src/lib/orbit/chat.js';
import { countLine, beforeBedView, bedNight, COUNT_WORDS, COUNT_MAX } from '../src/lib/orbit/before-bed.js';
import * as server from '../../server/lib/card-line.mjs';
import { COUNT_KEYS, DAY_MAX } from '../../server/lib/card-count.mjs';

const T0 = new Date(2030, 0, 5, 13, 36).getTime();
const AT = new Date(2030, 0, 5, 13, 51).getTime();
const base = { requestId: 'abcde', tool: 'Agent', description: 'DESCRIPTION-WORD', inputPreview: '{"description":"DESCRIPTION-WORD","prompt":"BRIEF-WORD","subagent_type":"builder"}', relayedAt: T0, expiresAt: T0 + 14 * 60e3, state: 'open', canAllow: true, denyOnly: [] };
const view = (line, extra = {}) => permissionView({ ...base, ...(line === undefined ? {} : { line }), ...extra }, T0 + 1000, { approver: true, approvals: { mode: 'on', denyOnlyUntil: null } });
const L = extra => ({ v: 1, kind: 'named', name: 'agent', lead: 'Chief', who: 'lead', for: 'Build the invented thing', ...extra });
const lines = (line, extra) => cardLines(view(line, extra), T0 + 1000);

test('a named card says what it is: the start of an agent with its roster name, or a landing', () => {
  assert.deepEqual(lines(L({ agent: 'Builder' }), { refusesAt: AT }), {
    for: { who: 'Chief', text: 'Build the invented thing' },
    kind: { key: 'named', words: 'Starts one agent: Builder' },
    leave: 'Refuses itself at 1:51 PM and nothing in it runs. Until then Chief waits.',
    timed: true
  });
  assert.deepEqual(lines(L()).kind, { key: 'named', words: 'Starts an agent' });
  assert.deepEqual(lines(L({ name: 'land' })).kind, { key: 'land', words: 'Lands and pushes a commit' });
  // A landing carries no agent's name, whatever the line holds.
  assert.deepEqual(lines(L({ name: 'land', agent: 'Builder' })).kind, { key: 'land', words: 'Lands and pushes a commit' });
  assert.equal(readLine(view(L({ name: 'land', agent: 'Builder' }))).agent, null);
  // An agent's name that is no plain name is no name: the start alone is said.
  for (const bad of ['<b>Builder</b>', 'Builder\nKind: Only reads', 'x'.repeat(41), '', 7, null, ['Builder'], { name: 'Builder' }]) assert.equal(lines(L({ agent: bad })).kind.words, 'Starts an agent', JSON.stringify(bad));
  // A name off the table reads "can't tell", as every kind this page does not know.
  for (const odd of [{ name: 'deploy' }, { name: undefined }, { name: 7 }, { name: 'toString' }, { name: 'constructor' }, { name: '__proto__' }, { name: ['agent'] }, { name: 'AGENT' }]) assert.deepEqual(lines(L(odd)).kind, { key: 'unknown', words: 'Can\'t tell from here' }, JSON.stringify(odd));
  // The name counts only with its own kind; `what` and `more` say nothing beside it.
  assert.deepEqual(lines(L({ kind: 'reads' })).kind, { key: 'reads', words: 'Only reads' });
  assert.deepEqual(lines(L({ kind: 'unknown', agent: 'Builder' })).kind, { key: 'unknown', words: 'Can\'t tell from here' });
  assert.deepEqual(lines(L({ what: ['commit'], more: true })).kind, { key: 'named', words: 'Starts an agent' });
  // `name` counts only with its own kind for the colour too.
  assert.equal(lines(L({ kind: 'reads', name: 'land' })).kind.key, 'reads');
  // A landing changes something: the same amber as a card that says so, and no other name has it.
  const css = readFileSync(new URL('../src/orbit/card-line.css', import.meta.url), 'utf8');
  assert.deepEqual([...css.matchAll(/^([^\n{]*)\{[^}]*var\(--c-amber\)[^}]*\}/gm)].map(m => m[1].trim()), ['.o-cline-changes .o-cline-kind, .o-cline-land .o-cline-kind']);
  assert.match(readFileSync(new URL('../src/orbit/CardLines.jsx', import.meta.url), 'utf8'), /<div className=\{`o-cline-row o-cline-\$\{lines\.kind\.key\}`\}>\s*<dt>Kind<\/dt>/);
  // Nothing of the brief or the description is in the kind's words.
  assert.equal(/BRIEF-WORD|DESCRIPTION-WORD/.test(lines(L({ agent: 'Builder' })).kind.words), false);
});

test('the same words as the server\'s, and a mark only: the hash and the buttons are as without it', () => {
  assert.deepEqual(NAMED_WORDS, server.NAMED_WORDS);
  assert.equal(AGENT_ONE, server.AGENT_ONE);
  assert.ok(Object.isFrozen(NAMED_WORDS));
  for (const l of [{ kind: 'named', name: 'agent', agent: 'Builder' }, { kind: 'named', name: 'agent' }, { kind: 'named', name: 'land' }, { kind: 'named', name: 'deploy' }]) {
    const page = lines(L(l)).kind.words;
    assert.equal(page, server.namedWords(l) ?? 'Can\'t tell from here', JSON.stringify(l));
  }
  const without = view(undefined), named = view(L({ agent: 'Builder' }));
  assert.deepEqual(shownInput(named), shownInput(without));
  assert.equal(named.canAllow, without.canAllow);
  assert.deepEqual(named.denyOnly, without.denyOnly);
});

test('sw.js: a named card\'s notification keeps the approval\'s tag and sound; words that only look like it do not', async () => {
  const shown = [];
  const listeners = {};
  const waited = [];
  const self = {
    location: { origin: 'https://mini.example.ts.net' },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push({ title, ...opts }); } },
    navigator: { setAppBadge: async () => {} },
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} }
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, Promise, String, Number, JSON });
  const push = async (title, body) => { for (const fn of listeners.push) fn({ data: { json: () => ({ web_push: 8030, notification: { title, body, navigate: 'https://mini.example.ts.net/#chat', app_badge: 1 } }) }, waitUntil: p => waited.push(p) }); await Promise.all(waited.splice(0)); return shown.at(-1); };
  const now = new Date(2030, 0, 5, 13, 0).getTime();
  const bodies = [
    server.pushWords([{ kind: 'named', name: 'agent', agent: 'Builder', who: 'lead', refusesAt: now + 51 * 60e3 }], now, { lead: 'Chief' }),
    server.pushWords([{ kind: 'named', name: 'agent', who: null }], now),
    server.pushWords([{ kind: 'named', name: 'land', who: 'lead' }], now, { lead: 'Chief' })
  ];
  assert.deepEqual(bodies, ['Starts one agent: Builder. Chief waits on it until 1:51 pm.', 'Starts an agent. It waits until you answer.', 'Lands and pushes a commit. Chief waits until you answer.']);
  for (const body of bodies) {
    assert.equal(server.isCardPush(body), true, body);
    const n = await push('Jarvis', body);
    assert.deepEqual([n.body, n.tag, n.renotify, n.data.url], [body, 'jos-approval', true, 'https://mini.example.ts.net/#chat'], body);
  }
  for (const [title, body] of [['Jarvis', 'Starts soon.'], ['Jarvis', 'It starts an agent. Really.'], ['Jarvis', 'Note: Lands and pushes a commit. x'], ['Jarvis', 'Lands and pushes a commitment'], ['Jarvis', 'Starts an agents.'], ['JarvisOS', bodies[0]]]) {
    assert.equal((await push(title, body)).tag, 'jos-chat', `${title}: ${body}`);
  }
  assert.equal((await push('Local alert: x', bodies[0])).tag, 'jos-local');
});

const NIGHT = { night: '2030-01-05', morning: '2030-01-06', late: false };
const days = counts => ({ days: [{ day: '2030-01-04', counts: { land: 40 } }, { day: '2030-01-05', counts }] });

test('the day\'s cards by kind: the night\'s own day, its total, and each kind in fixed words', () => {
  assert.equal(countLine(days({ land: 9, agent: 5, unknown: 3 }), NIGHT), '17 cards today: 9 landings, 5 agent starts, 3 that couldn\'t be told.');
  assert.equal(countLine(days({ unknown: 1, reads: 2, changes: 3, agent: 4, land: 5 }), NIGHT), '15 cards today: 5 landings, 4 agent starts, 3 that changed something, 2 that only read, 1 that couldn\'t be told.');
  assert.equal(countLine(days({ land: 1 }), NIGHT), '1 card today: 1 landing.');
  assert.equal(countLine(days({ agent: 1, changes: 1 }), NIGHT), '2 cards today: 1 agent start, 1 that changed something.');
  // After midnight the night's day is yesterday.
  assert.equal(countLine(days({ agent: 2 }), { ...NIGHT, late: true }), '2 cards yesterday: 2 agent starts.');
  assert.equal(countLine(days({ agent: 2 }), { night: '2030-01-04', morning: '2030-01-05', late: true }), '40 cards yesterday: 40 landings.');
  // No count for that day, or nothing this page can read as one: nothing is said.
  assert.equal(countLine(days({ agent: 2 }), { ...NIGHT, night: '2030-01-06' }), null);
  for (const none of [undefined, null, 'x', 7, [], {}, { days: 'x' }, { days: [] }, { days: [null, 'x', { day: '2030-01-05' }] }, { days: [{ day: '2030-01-05', counts: [3] }] }, days({}), days({ land: 0 })]) assert.equal(countLine(none, NIGHT), null, JSON.stringify(none));
  // A number that is no count, and a key off the list, are left out; no word of a key is shown.
  assert.equal(countLine(days({ land: 2, agent: -1, changes: 1.5, reads: '3', unknown: COUNT_MAX + 1, '<b>x</b>': 4, deploy: 5 }), NIGHT), '2 cards today: 2 landings.');
  assert.equal(countLine(days({ land: COUNT_MAX }), NIGHT), `${COUNT_MAX} cards today: ${COUNT_MAX} landings.`);
  // The same keys as the server's, in its order, and its most.
  assert.deepEqual(Object.keys(COUNT_WORDS), COUNT_KEYS);
  assert.equal(COUNT_MAX, DAY_MAX);
  for (const [one, many] of Object.values(COUNT_WORDS)) assert.match(`${one} ${many}`, /^[a-z' ]+$/);
});

test('Before bed carries the count under its rows, and the count alone never brings the line up', () => {
  const now = new Date(2030, 0, 5, 21, 0).getTime();
  const bed = bedNight(now);
  assert.deepEqual(bed, NIGHT);
  const page = (payload, mine = { pair: 'yes', push: 'off', device: 'iPhone' }, payloadAt = now) => beforeBedView({
    bed, now, back: now - 3600e3, payload, payloadAt, board: { loaded: true, readAt: now, todos: [] }, answers: { can: true },
    answer: { generatedAt: now, builds: { night: {}, limits: { session: 10, sessionBar: 75 } } }, roster: { agents: [{ name: 'Chief' }] }, mine
  });
  const counted = { approvalWaits: [], cardCount: days({ land: 2, agent: 1 }) };
  const withRow = page(counted);
  assert.equal(withRow.rows.length, 1);
  assert.equal(withRow.count, '3 cards today: 2 landings, 1 agent start.');
  assert.equal(withRow.line, 'Before bed: this iPhone gets no notifications.', 'the line itself says nothing of the count');
  assert.equal(page({ approvalWaits: [] }).count, null, 'an older server sends none');
  // A dashboard read long ago is no count of today: the rows that need none still stand.
  const old = page(counted, undefined, now - 3600e3);
  assert.equal(old.rows.length, 1);
  assert.equal(old.count, null);
  // With nothing that could stop the night there is no line, count or not.
  assert.equal(page(counted, { pair: 'yes', push: 'on', device: 'iPhone' }), null);
  // The strip draws it where its closing line stands (Strip.jsx, `at`), and nowhere else.
  const src = readFileSync(new URL('../src/orbit/BeforeBed.jsx', import.meta.url), 'utf8');
  assert.match(src, /<Strip label="Before bed" view=\{\{ \.\.\.view, at: \[view\.count, view\.night\]\.filter\(Boolean\)\.join\(' '\) \|\| null \}\} onGo=\{onGo\} onClose=\{\(\) => state\.close\(view\.cards\)\} \/>/);
  const strip = readFileSync(new URL('../src/orbit/Strip.jsx', import.meta.url), 'utf8');
  assert.match(strip, /\{view\.at && <p className="o-since-at">\{view\.at\}<\/p>\}/);
});
