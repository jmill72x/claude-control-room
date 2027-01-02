// Approval cards on the home screen (board e7427be1): Needs you names the card, its tool
// and the subagent that asked, and the Agents card's Now tab says the lead waits on one
// instead of "No agents running."; sw.js gives a reminder the approval's tag and lets it
// sound when it takes an older one's place. Every name and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { approvalTitle, waitCard, okCard, alertCards, waitingCards } from '../src/lib/orbit/waiting.js';
import { approvalNote, okWaits } from '../src/lib/orbit/live.js';

const NOW = new Date(2026, 10, 26, 15, 0).getTime();
const MIN = 60e3;
const wait = (extra = {}) => ({ who: 'Inventlead', kind: 'permission', since: NOW - 42 * MIN, key: 'needs-you:aaaaaaaaaaaa', tool: 'Bash', run: null, ...extra });

test('the card\'s title: whose, its tool and session; a word that is not plain is left out', () => {
  assert.equal(approvalTitle(wait()), 'Inventlead is waiting on an approval card (Bash)');
  assert.equal(approvalTitle(wait({ run: 'Inventrun', tool: 'Edit' })), 'Inventrun is waiting on an approval card (Edit, in Inventlead\'s session)');
  assert.equal(approvalTitle(wait({ tool: null })), 'Inventlead is waiting on an approval card');
  assert.equal(approvalTitle(wait({ who: null, tool: '<img src=x>', run: 'a\nb' })), 'A session is waiting on an approval card');
  assert.equal(approvalTitle(wait({ tool: 'an MCP tool' })), 'Inventlead is waiting on an approval card (an MCP tool)');
});

test('Needs you: a permission wait is the named card with where to answer; an idle wait of the lead\'s is answered on the Chat tab, any other in the terminal', () => {
  const c = waitCard(wait(), NOW);
  assert.equal(c.title, 'Inventlead is waiting on an approval card (Bash)');
  assert.equal(c.what, 'Answer it on the Chat tab while its card is open, else in the Claude app or at the Mac mini. Waiting 42 min ago.');
  assert.equal(c.chip, 'Waiting');
  const idle = waitCard(wait({ kind: 'idle' }), NOW, 'Inventlead');
  assert.deepEqual([idle.title, idle.what, idle.chatHref], ['Inventlead is waiting on an idle prompt', 'Write to Inventlead on the Chat tab. Waiting 42 min ago.', '#chat']);
  for (const c2 of [waitCard(wait({ kind: 'idle' }), NOW), waitCard(wait({ kind: 'idle', who: 'Other' }), NOW, 'Inventlead'), waitCard(wait({ kind: 'question' }), NOW, 'Inventlead')]) assert.deepEqual([c2.what, c2.chatHref], ['Answer it in the terminal at the Mac mini. Waiting 42 min ago.', null], c2.title);
});

test('the Now tab, from a server that sends no approvalWaits: the oldest card in needsYou and how long it has waited; none, and the old line stands', () => {
  const from = needsYou => approvalNote(okWaits({ needsYou }), NOW);
  assert.equal(from([wait({ since: NOW - 5 * MIN }), wait({ since: NOW - 91 * MIN, run: 'Inventrun' })]),
    'Inventrun is waiting on your OK (Bash) 1 h 31 min. Needs you has it. 1 more card waits too.');
  assert.equal(from([wait()]), 'Inventlead is waiting on your OK (Bash) 42 min. Needs you has it.');
  assert.equal(from([wait({ tool: null, who: null })]), 'A session is waiting on your OK 42 min. Needs you has it.');
  assert.equal(from([wait({ kind: 'idle' })]), null);
  assert.equal(from([wait({ since: 'soon' })]), null);
  assert.equal(from(null), null);
  assert.equal(approvalNote(null, NOW), null);
  // needsYou names no row and doesn't know the chat.
  assert.deepEqual(okWaits({ needsYou: [wait({ row: 'abcdef0123456789', chat: true })] }).map(w => [w.row, w.chat]), [[null, null]]);
});

// ---- the Alerts tile reads the merged waits (board 3e5ab5f8) ----

// A wait as the server's `approvalWaits` sends it: no key, no kind, no id.
const ok = (extra = {}) => ({ who: 'Inventlead', run: 'Inventrun', tool: 'Bash', since: NOW - 3 * 60 * MIN, row: 'abcdef0123456789', chat: true, ...extra });

test('Needs you: a run stuck on a card has an Alerts card from the server\'s approvalWaits, though the hooks\' wait closed long ago', () => {
  // The hooks say nothing (their wait closed seconds in); the merged list has the card.
  const { cards } = alertCards({ alerts: [], acked: [], needsYou: [], approvalWaits: [ok()], now: NOW });
  assert.equal(cards.length, 1);
  const [c] = cards;
  assert.equal(c.title, 'Inventrun is waiting on an approval card (Bash, in Inventlead\'s session)');
  assert.equal(c.what, 'Answer it on the Chat tab. Waiting 3 h ago.');
  assert.equal(c.why, 'Until you answer, that run sits idle.');
  assert.deepEqual([c.group, c.look, c.chip, c.itemId, c.alert, c.fallback], ['alerts', 'hot', 'Waiting', null, null, 'I']);
  // The same shape a hooks wait's card has, so the panel draws it the same way.
  assert.deepEqual(Object.keys(c).sort(), Object.keys(waitCard(wait(), NOW)).sort());
  // With its card closed on the Chat tab, the words send nobody there.
  assert.equal(okCard(ok({ chat: false }), NOW).what, 'It can\'t be allowed on this page, so answer it in the Claude app or at the Mac mini. Waiting 3 h ago.');
  assert.equal(okCard(ok({ chat: undefined }), NOW).what, okCard(ok({ chat: false }), NOW).what, 'not known is not open');
  // The lead's own prompt: his name, and "session".
  const own = okCard(ok({ run: null, row: null }), NOW);
  assert.deepEqual([own.title, own.why], ['Inventlead is waiting on an approval card (Bash)', 'Until you answer, that session sits idle.']);
  // Only plain words are shown, and the key holds no id: none is sent.
  const odd = okCard(ok({ who: '<img src=x>', run: 'a\nb', tool: 'x'.repeat(50) }), NOW);
  assert.equal(odd.title, 'A session is waiting on an approval card');
  assert.equal(odd.what, 'Answer it on the Chat tab. Waiting 3 h ago.');
  assert.equal(c.key, `wait:ok:${NOW - 3 * 60 * MIN}:Inventlead:Inventrun:Bash`);
  assert.ok(!c.key.includes('abcdef0123456789'));
});

test('Needs you: with approvalWaits, each prompt is one card (the hooks\' permission waits are in that list already); other kinds of wait still come from needsYou', () => {
  const hooks = [wait({ since: NOW - 10 * MIN }), wait({ kind: 'idle', key: 'needs-you:bbbbbbbbbbbb', since: NOW - 5 * MIN }), wait({ kind: 'question', key: 'needs-you:cccccccccccc', who: 'Other', since: NOW - 4 * MIN })];
  const merged = [ok({ run: null, row: null, since: NOW - 10 * MIN }), ok({ since: NOW - 60 * MIN })];
  const { cards } = alertCards({ alerts: [{ text: 'Tunnel is not running', kind: 'service', key: 'service:launchd:Tunnel' }], acked: [], needsYou: hooks, approvalWaits: merged, now: NOW });
  assert.deepEqual(cards.map(c => c.title), [
    'Inventrun is waiting on an approval card (Bash, in Inventlead\'s session)',
    'Inventlead is waiting on an approval card (Bash)',
    'Inventlead is waiting on an idle prompt',
    'Other is waiting on a question',
    'Tunnel is not running'
  ], 'the approval cards oldest first, then the other waits, then the alerts');
  assert.equal(new Set(cards.map(c => c.key)).size, cards.length);
  // An empty list from the server is a list: the hooks' permission wait is not shown on its own word.
  assert.deepEqual(alertCards({ alerts: [], acked: [], needsYou: hooks, approvalWaits: [], now: NOW }).cards.map(c => c.title), ['Inventlead is waiting on an idle prompt', 'Other is waiting on a question']);
  // The lead at rest after a turn asked nothing, so it has no card (server lib/needs-you.mjs, `rest`).
  const rest = hooks.map(w => (w.kind === 'idle' ? { ...w, rest: true } : w));
  for (const approvalWaits of [[], null]) assert.ok(!alertCards({ alerts: [], acked: [], needsYou: rest, approvalWaits, now: NOW }).cards.some(c => c.title.includes('idle prompt')));
  assert.deepEqual(alertCards({ alerts: [], acked: [], needsYou: rest, approvalWaits: [], now: NOW }).cards.map(c => c.title), ['Other is waiting on a question']);
  // A server from before it (no list): every wait from needsYou, as before.
  for (const none of [null, undefined, 'nope', {}]) {
    assert.deepEqual(alertCards({ alerts: [], acked: [], needsYou: hooks, approvalWaits: none, now: NOW }).cards.map(c => c.key), ['wait:needs-you:aaaaaaaaaaaa', 'wait:needs-you:bbbbbbbbbbbb', 'wait:needs-you:cccccccccccc'], String(none));
  }
  // Waits with no time, or that are nothing, are dropped; two with the same time and words get keys of their own.
  const twins = alertCards({ alerts: [], acked: [], needsYou: [], approvalWaits: [ok(), null, ok({ since: 'x' }), ok(), 'x'], now: NOW }).cards;
  assert.deepEqual(twins.map(c => c.key), [`wait:ok:${NOW - 3 * 60 * MIN}:Inventlead:Inventrun:Bash`, `wait:ok:${NOW - 3 * 60 * MIN}:Inventlead:Inventrun:Bash#1`]);
  // waitingCards hands the list on, and the tile counts the card.
  const all = waitingCards({ items: [], today: '2026-11-26', roster: { agents: [] }, toPushEnv: null, needsYou: [], approvalWaits: [ok()], now: NOW });
  assert.equal(all.alerts.length, 1);
  assert.equal(waitingCards({ items: [], today: '2026-11-26', roster: { agents: [] }, toPushEnv: null, needsYou: [wait()], now: NOW }).alerts[0].key, 'wait:needs-you:aaaaaaaaaaaa', 'left out, the hooks\' waits');
});

test('the Needs you panel hands the page\'s approvalWaits to its cards, less the one the open card stands for', () => {
  const src = readFileSync(new URL('../src/lib/orbit/needs.js', import.meta.url), 'utf8');
  assert.match(src, /const beside = besideCard\(payload\?\.approvalWaits \?\? null, card, now, home\?\.state\?\.answered\);/);
  assert.match(src, /needsYou: payload\?\.needsYou, approvalWaits: beside\.waits, openCard: beside\.count, stillOpen: stillOpen\(home\?\.state\), loops: payload\?\.loops, posts, now/);
});

test('a wait the Chat tab can answer has a button there; any other has none, and nothing sends him to Discord', () => {
  assert.equal(okCard(ok(), NOW).chatHref, '#chat');
  for (const chat of [false, undefined, 'yes']) assert.equal(okCard(ok({ chat }), NOW).chatHref, null, String(chat));
  assert.equal(waitCard(wait(), NOW).chatHref, null);
  const src = readFileSync(new URL('../src/orbit/Waiting.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /Discord|answerUrl/);
  assert.match(src, /\{card\.chatHref && \([^]{0,120}Open the Chat tab/);
});

test('sw.js: a reminder shares the approval\'s tag, and either sounds when it replaces one; a chat push does not renotify', async () => {
  const shown = [];
  const listeners = {};
  const self = {
    location: { origin: 'https://mini.example.ts.net' },
    addEventListener: (type, fn) => { (listeners[type] ??= []).push(fn); },
    skipWaiting: () => {},
    registration: { showNotification: async (title, opts) => { shown.push({ title, ...opts }); } },
    navigator: { setAppBadge: async () => {} },
    clients: { claim: async () => {}, matchAll: async () => [], openWindow: async () => {} }
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, URL, Promise, String, Number, JSON });
  const push = async notification => { const waited = []; for (const fn of listeners.push) fn({ data: { json: () => ({ web_push: 8030, notification }) }, waitUntil: p => waited.push(p) }); await Promise.all(waited); };
  await push({ title: 'Jarvis', body: 'Inventlead has waited 10 min on an approval card. Answer it in Needs you in JarvisOS.' });
  await push({ title: 'Jarvis', body: 'Jarvis needs an approval' });
  await push({ title: 'Jarvis', body: 'New message' });
  await push({ title: 'Local alert: x', body: 'Inventlead has waited 10 min on an approval card.' });
  assert.deepEqual(shown.map(n => [n.tag, n.renotify]), [['jos-approval', true], ['jos-approval', true], ['jos-chat', undefined], ['jos-local', undefined]]);
});
