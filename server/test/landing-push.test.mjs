// The push for the list of builds that are ready to land (lib/landing-push.mjs, lib/ask-push.mjs, payloadFor in
// lib/chat-push.mjs): which message is one, what the lock screen says and no word more, where a tap goes, the
// minute rule, and when the notification may go (lib/card-notices.mjs). The lists are helpers/landing-lists.mjs's,
// every build in them invented. Nothing touches :8322 or data/, and no push leaves the test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { LANDINGS_ON, LIST_LIFE_MS, LIST_MAX, answerWords, isLandingPush, landingAt, landingPush, landingTag, landingTitle, landingWords, landingsOf, landingsOver } from '../lib/landing-push.mjs';
import { ASK_BODIES, askLine } from '../lib/ask-push.mjs';
import { payloadFor, BODIES, CHAT_QUIET_MS, CHAT_REPEAT_MS, TOPICS } from '../lib/chat-push.mjs';
import { listLines } from '../../web/src/lib/orbit/landing-over.js';
import { ASKED_MAX, UNASKED_MAX, sizeOf } from '../lib/one-screen.mjs';
import { createCardNotices, PLAIN } from '../lib/card-notices.mjs';
import { createRoutineChat } from '../lib/routine-chat.mjs';
import { REPUSH_BODIES } from '../lib/repush.mjs';
import { makePushEnv } from './helpers/push-env.mjs';
import { LISTS } from './helpers/landing-lists.mjs';
import { guardLivePort } from './helpers/no-live-port.mjs';

const NEW = BODIES.chat, SEC = 1e3, SITE = 'https://mini.example.ts.net';
const TITLE = { 1: '1 build is ready to land', 2: '2 builds are ready to land', 3: '3 builds are ready to land', 4: '4 builds are ready to land', 9: '9 builds are ready to land' };
const ASKS = 'Which colour?\n\n(a) The blue one\n(b) The green one';
const hashOf = id => landingTag(id).slice(-16);

async function make(t, over = {}) {
  const at = { seen: null, buttons: true };
  const p = await makePushEnv({ ...over, more: env => ({ lastStream: () => at.seen, chatWords: () => askLine({ store: env.store, buttons: () => at.buttons }) }) });
  t.after(() => p.close());
  let n = 0;
  const say = async (text, more = {}) => { const m = await p.env.store.append({ from: 'jarvis', kind: 'chat', text, clientId: `r${++n}`, ...more }); await p.svc.idle(); return m; };
  const jeff = (text = 'C&P all', more = {}) => p.env.store.append({ from: 'jeff', kind: 'chat', text, clientId: `j${++n}`, state: 'queued', ...more });
  const over_ = m => landingsOver(p.env.store, [hashOf(m.id)], p.env.clock.t).has(hashOf(m.id));
  return { ...p, at, say, jeff, isOver: over_, said: d => d.opened().map(x => [x.notification.title, x.notification.body]) };
}

// ---- which message is a list ----

test('every kind of list is known, by the number of its rows, with or without the line end after it', () => {
  for (const [name, { n, text }] of Object.entries(LISTS)) {
    assert.equal(landingsOf(text), n, name);
    assert.equal(landingsOf(text.trim()), n, name);
  }
});

test('a message that only looks like one is none: loose words, a word more, a row or a letter changed', () => {
  const { text } = LISTS.two, all = text.trim();
  for (const [what, no] of [
    ['loose words', 'Two builds are ready to land. "C&P all" lands both.'],
    ['a report of one', 'Ready to land, 8:05 PM: both builds. Say C&P all.'],
    ['a word in front', `Here it is.\n\n${all}`], ['a word on the same line', `So: ${all}`], ['a word after it', `${all}\n\nTell me.`], ['more in its last line', `${all} Tell me.`],
    ['the head alone', all.split('\n')[0]], ['no last line', all.split('\n\n').slice(0, 2).join('\n\n')], ['no rows', `${all.split('\n\n')[0]}\n\n${all.split('\n\n')[2]}`],
    ['quoted', all.split('\n').map(l => `> ${l}`).join('\n')], ['in a block of code', `\`\`\`\n${all}\n\`\`\``],
    ['no id', all.replace(' (S0102a)', '')], ['an odd id', all.replace('S0102a', 'S102a')], ['no time', all.replace(', 8:05 PM', '')], ['an odd time', all.replace('8:05', '13:05')],
    ['another row than the last line names', all.replace('5. ', '6. ')], ['rows out of order', all.replace('2. ', '7. ')], ['a row that is no row', all.replace('2. Garden', '- Garden')],
    ['more on the head line', all.replace('(S0102a)', '(S0102a) for you')],
    ['rows out of order, with a last line to match', `${all.split('\n')[0]}\n\n5. One: It is new.\n2. Two: It is new.\n\n${answerWords([5, 2], [], [5, 2])}`],
    ['a row too many', all.replace('\n5. ', '\n4. One more: It is new.\n5. ')], ['a row with no end', all.replace('at six.', 'at six')],
    ['another count', all.replace('lands both', 'lands all three')], ['a letter', all.replace('keeps one back', 'keep one back')],
    ['more than a list can have', all.replace('at six', `at six${' and seven'.repeat(120)}`)]
  ]) { assert.notEqual(no, all, what); assert.equal(landingsOf(no), 0, what); }
  for (const odd of [null, undefined, 7, '', [text], { text }]) assert.equal(landingsOf(odd), 0);
  // What "all" takes is on the line itself, and must come out the same from the rows' numbers.
  assert.equal(landingsOf(LISTS.mixed.text.replace('only 1 and 3: 2 needs', 'only 1 and 2: 3 needs')), 4, 'the other two are a list too');
  assert.equal(landingsOf(LISTS.mixed.text.replace('only 1 and 3: 2 needs', 'only 1 and 3: 3 needs')), 0);
  assert.equal(landingsOf(LISTS.mixed.text.replace('"C&P 1 2 3" lands 1, 2 and 3', '"C&P 1 2 3 4" lands 1, 2, 3 and 4')), 0);
});

test('the last line in every shape the program gives it', () => {
  assert.equal(answerWords([2, 5], [], [2, 5]), '"C&P all" lands both. "C&P 2" lands one, "C&P all but 5" leaves one out. "hold 5" keeps one back.');
  assert.equal(answerWords([1, 2], [2], [1]), '"C&P all" lands 1. 2 deploys the live site, so it needs its own number: "C&P 2". "hold 2" keeps one back.');
  assert.equal(answerWords([1, 2], [], []), '"C&P 1 2" lands both. "hold 2" keeps one back.');
  assert.equal(answerWords([3], [3], []), '3 deploys the live site, so it needs its own number: "C&P 3". "hold 3" keeps it back.');
  assert.equal(answerWords([1, 2, 4], [], [1]), '"C&P 1 2 4" lands all three. "C&P all" lands only 1: 2 and 4 need the number. "hold 4" keeps one back.');
});

// ---- what the lock screen says ----

test('the push: the number and fixed words, the Chat at that message, a tag of its own, and nothing of the list', async t => {
  assert.equal(LANDINGS_ON, true);
  const p = await make(t);
  const phone = await p.device('phone');
  for (const { n, text } of Object.values(LISTS)) {
    await p.advance(2 * CHAT_REPEAT_MS);
    const m = await p.say(text);
    const { headers, ...payload } = phone.opened().at(-1);
    assert.deepEqual(payload, { web_push: 8030, notification: { title: TITLE[n], body: n === 1 ? 'One answer lands it' : 'One answer lands them', navigate: `/#chat/${m.seq}/${m.id}`, app_badge: 1, tag: landingTag(m.id) } });
    assert.deepEqual([headers.Topic, headers.TTL, headers.Urgency], ['jos-landings', '3600', 'normal'], 'as any chat message, under a Topic of its own');
  }
  assert.equal(p.sent.length, Object.keys(LISTS).length);
  const all = JSON.stringify([phone.opened().map(x => x.notification), p.logs]);
  for (const word of ['Garden', 'ferns', 'shed', 'S0102', 'C&P', 'JarvisOS']) assert.ok(!all.includes(word), word);
});

test('the payload takes a number, a place and an id in their shape, for a chat push alone; anything else says "New message"', () => {
  const ok = { landings: 3, seq: 12, id: 'm_abc123def' };
  assert.equal(payloadFor('chat', SITE, ok).notification.navigate, `${SITE}/#chat/12/m_abc123def`);
  assert.match(landingTag(ok.id), /^jos-landings-[0-9a-f]{16}$/);
  assert.ok(!landingTag(ok.id).includes('abc123'));
  assert.notEqual(landingTag(ok.id), landingTag('m_abc123deg'));
  const plain = { web_push: 8030, notification: { title: 'Jarvis', body: NEW, navigate: `${SITE}/#chat`, app_badge: 1 } };
  for (const odd of [{ landings: 0 }, { landings: 10 }, { landings: 2.5 }, { landings: '3' }, { landings: 'MARKER' }, { seq: 0 }, { seq: '12' }, { id: 'MARKER' }, { id: 'm_abc123def/x' }, { id: null }]) {
    assert.equal(isLandingPush({ ...ok, ...odd }), false, JSON.stringify(odd));
    assert.deepEqual(payloadFor('chat', SITE, { ...ok, ...odd }), plain);
  }
  for (const odd of [null, undefined, 3, 'x', []]) assert.equal(isLandingPush(odd), false);
  // More that hangs on it goes nowhere.
  assert.deepEqual(payloadFor('chat', SITE, { ...ok, title: 'MARKER', body: 'MARKER', tag: 'MARKER' }), payloadFor('chat', SITE, ok));
  assert.equal(payloadFor('approval', SITE, ok).notification.body, BODIES.approval);
  assert.equal(payloadFor('offline', SITE, ok).notification.body, BODIES.offline);
  assert.deepEqual([landingTitle(1), landingWords(1), landingTitle(3), landingWords(3)], [TITLE[1], 'One answer lands it', TITLE[3], 'One answer lands them']);
  assert.equal(landingAt(ok), '#chat/12/m_abc123def');
});

test('"New message" for one that only looks like a list, a routine\'s, one he answered before the push went, and with the switch off', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  const said = () => p.said(phone).at(-1);
  await p.say(`${LISTS.two.text}\nTell me.`);
  assert.deepEqual(said(), ['Jarvis', NEW]);
  await p.advance(2 * CHAT_REPEAT_MS);
  assert.equal((await createRoutineChat({ store: p.env.store, now: p.env.now, log: () => {} }).post({ kind: 'brief', text: LISTS.two.text, id: 'one' })).ok, true);
  await p.svc.idle();
  assert.deepEqual([p.sent.length, said()], [2, ['Jarvis', NEW]]);
  const kept = meta => ({ store: { newest: () => [{ from: 'jarvis', kind: 'chat', seq: 1, id: 'm_abc123def', text: LISTS.two.text, meta }] } });
  assert.equal(askLine(kept({ routine: 'brief' })), null);
  assert.equal(askLine(kept(undefined)).landings, 2);
  await p.advance(2 * CHAT_REPEAT_MS);
  p.at.seen = p.env.clock.t - 3 * SEC;
  const m = await p.say(LISTS.two.text);
  await p.jeff();
  await p.advance(CHAT_QUIET_MS);
  assert.deepEqual([p.sent.length, said()], [3, ['Jarvis', NEW]]);
  assert.equal(landingPush(m, { on: false }), null, 'THE WAY BACK');
  assert.deepEqual(landingPush(m), { landings: 2, seq: m.seq, id: m.id });
});

test('it goes as chat pushes go: not to a device that is looking, and without asking for the buttons\' row in Switches', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  p.at.seen = 'open';
  await p.say(LISTS.two.text);
  assert.equal(p.sent.length, 0);
  p.at.seen = null;
  p.at.buttons = false;
  await p.say(LISTS.two.text);
  assert.deepEqual(p.said(phone), [[TITLE[2], 'One answer lands them']]);
  await p.svc.resend('chat');
  assert.deepEqual(p.said(phone).at(-1), ['Jarvis', REPUSH_BODIES.chat], 'a re-send has its own words');
});

test('the minute: a list gets through once after a "New message", as a question does, and nothing follows it inside its own', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  await p.say('A report.');
  await p.advance(10 * SEC);
  await p.say(LISTS.two.text);
  await p.advance(10 * SEC);
  await p.say('A report.');
  await p.say(ASKS);
  assert.deepEqual(p.said(phone), [['Jarvis', NEW], [TITLE[2], 'One answer lands them']]);
  await p.advance(CHAT_REPEAT_MS);
  await p.say(ASKS);
  assert.deepEqual(p.said(phone).at(-1), ['Jarvis', ASK_BODIES[0]]);
});

test('the Topic of a list is its own: a "New message", a question, an offline line or an approval beside it has another', async t => {
  const p = await make(t);
  const phone = await p.device('phone');
  for (const text of [LISTS.two.text, 'A report.', ASKS, LISTS.mixed.text]) { await p.advance(2 * CHAT_REPEAT_MS); await p.say(text); }
  assert.deepEqual(phone.opened().map(x => x.headers.Topic), ['jos-landings', 'jos-chat', 'jos-chat', 'jos-landings']);
  assert.equal(Object.entries(TOPICS).filter(([, topic]) => topic === TOPICS.landings).length, 1);
});

// ---- when it may leave the lock screen ----

test('it is over once he wrote, a newer list came, its time ran out or it was edited; not before, and not by a Shortcut, a report or an event', async t => {
  const p = await make(t);
  const first = await p.say(LISTS.two.text);
  assert.equal(p.isOver(first), false);
  await p.say('A report.');
  await p.env.store.append({ from: 'system', kind: 'event', text: 'an invented event', meta: {} });
  await p.env.store.append({ from: 'jeff', kind: 'stop', text: 'stop', device: 'a tablet', meta: {} });
  await p.jeff('Bought the pots', { meta: { shortcut: { key: 'k', via: 'shortcut' } } });
  assert.equal(p.isOver(first), false);
  const second = await p.say(LISTS.mixed.text);
  assert.deepEqual([p.isOver(first), p.isOver(second)], [true, false]);
  await p.jeff('hold 4');
  assert.equal(p.isOver(second), true);
  const third = await p.say(LISTS.one.text);
  assert.equal(p.isOver(third), false, 'what he wrote before it is no answer to it');
  p.env.clock.t += LIST_LIFE_MS - 1;
  assert.equal(p.isOver(third), false);
  p.env.clock.t += 1;
  assert.equal(p.isOver(third), true);
  const fourth = await p.say(LISTS.one.text);
  assert.equal((await p.env.store.edit(fourth.id, 'That list is closed.')).ok, true);
  assert.equal(p.isOver(fourth), true);
  const fifth = await p.say(LISTS.one.text);
  assert.equal(p.isOver(fifth), false);
  assert.equal((await p.env.store.edit(fifth.id, LISTS.two.text)).ok, true);
  assert.equal(p.isOver(fifth), true, 'it still reads as a list, but an edited one takes no answer');
  assert.equal(landingPush(p.env.store.get(fifth.id)), null, 'nor is it announced as one');
  assert.equal(LIST_LIFE_MS, 12 * 3600e3);
});

test('the page\'s copy of the rule is the same file, letter for letter', async () => {
  const [mine, page] = await Promise.all(['../lib/landing-list.mjs', '../../web/src/lib/orbit/landing-list.js'].map(f => readFile(new URL(f, import.meta.url), 'utf8')));
  assert.equal(page, mine);
  assert.doesNotMatch(mine, /^import /m);
});

test('the page has a line under a list exactly when its notification may go, in 500 made-up threads', () => {
  let seed = 7;
  const pick = list => { seed = (seed * 1103515245 + 12345) % 2147483648; return list[Math.floor(seed / 65536) % list.length]; };
  const HOUR = 3600e3, T0 = Date.UTC(2027, 0, 2);
  const kinds = [
    { from: 'jarvis', text: LISTS.two.text }, { from: 'jarvis', text: LISTS.one.text.trim() }, { from: 'jarvis', text: LISTS.mixed.text }, { from: 'jarvis', text: 'A report.' }, { from: 'jarvis', text: 'A report.' },
    { from: 'jarvis', text: `${LISTS.two.text}\nClosed.`, editedAt: T0 }, { from: 'jarvis', text: LISTS.mixed.text, editedAt: T0 },
    { from: 'jeff', text: 'C&P all' }, { from: 'jeff', text: 'C&P' }, { from: 'jeff', text: 'hold 3' }, { from: 'jeff', text: 'What is 2?' }, { from: 'jeff', text: 'C&P 2', meta: { about: { item: 'x' } } }, { from: 'jeff', text: 'C&P all', state: 'undelivered' },
    { from: 'jeff', text: 'C&P all', meta: { shortcut: { key: 'k' } } }, { from: 'jeff', kind: 'stop', text: 'stop' }, { from: 'system', kind: 'event', text: 'x' }, { from: 'jarvis', kind: 'permission', text: LISTS.two.text }
  ];
  let over = 0, open = 0;
  for (let n = 0; n < 500; n++) {
    let at = T0;
    const all = Array.from({ length: pick([1, 2, 3, 5, 9]) }, (_, i) => { at += pick([0, 1, 5]) * HOUR; return { kind: 'chat', ...pick(kinds), seq: i + 1, id: `m_abc${n}def${i}`, at }; });
    const now = at + pick([0, 11, 12, 13]) * HOUR;
    const lines = listLines(all, now);
    for (const m of all.filter(x => x.kind === 'chat' && x.from === 'jarvis' && x.text !== 'A report.')) {
      const gone = landingsOver({ size: all.length, newest: () => all }, [hashOf(m.id)], now).size === 1;
      assert.equal(lines.has(m.id), gone, JSON.stringify([all.map(x => [x.from, x.text.slice(0, 9)]), m.seq]));
      if (gone) over++; else open++;
    }
  }
  assert.ok(over > 200 && open > 50, `${over} ${open}`);
});

test('the page\'s question about its notifications answers for a list too, and leaves the cards as they were', async t => {
  const p = await make(t);
  const n = createCardNotices({ store: () => p.env.store, waits: () => [{}], line: () => ({ connected: true, since: 0 }), now: p.env.now });
  const m = await p.say(LISTS.two.text), report = await p.say('A report.');
  await p.card('abcde');
  const ask = [hashOf(m.id), PLAIN, '0123456789abcdef'];
  assert.deepEqual(n.over(ask), []);
  await p.jeff();
  assert.deepEqual(n.over(ask), [hashOf(m.id)], 'the card that waits, and one nobody knows, stay');
  assert.deepEqual(n.over([hashOf(report.id)]), [hashOf(report.id)], 'a message that is no list has nothing that waits');
});

test('any fault makes nothing over, and costs no push', async t => {
  assert.equal(landingsOver({ size: 1, newest: () => { throw new Error('x'); } }, ['0123456789abcdef'], 0).size, 0);
  let reads = 0;
  landingsOver({ size: 1, newest: () => { reads++; return []; } }, [], 0);
  assert.equal(reads, 0, 'with none asked about, the thread is not read');
  assert.equal(landingsOver({ size: 1, newest: () => [null] }, ['0123456789abcdef'], 0).size, 0);
  const p = await make(t);
  const phone = await p.device('phone');
  await p.say(LISTS.nine.text);
  assert.deepEqual(p.said(phone), [[TITLE[9], 'One answer lands them']]);
});

test('a list is over the number of an unasked message, and the rule of one screen has room for the longest', () => {
  assert.ok(sizeOf(LISTS.nine.text) > UNASKED_MAX);
  assert.equal(LIST_MAX, ASKED_MAX);
});

test('server.mjs is as it was: the words come through the one line that asks the thread', async () => {
  const src = await readFile(new URL('../server.mjs', import.meta.url), 'utf8');
  assert.match(src, /chatWords: \(\) => askLine\(\{ store: chatStore,/);
});

guardLivePort(test, assert);
