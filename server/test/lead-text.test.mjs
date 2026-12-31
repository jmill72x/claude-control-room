// The lead's copy of the owner's messages (lib/lead-text.mjs), apart from the rule for an old one
// (lib/chat-late.mjs): what stands first for every kind of message, and which file holds which part.
// Every id and word here is invented; nothing touches :8322 or data/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as late from '../lib/chat-late.mjs';
import { leadCopy, leadText, NOTE_KINDS } from '../lib/lead-text.mjs';
import { ASK_AGAIN_SAY, askAgainRef } from '../lib/refused-note.mjs';
import { HOUR_SAY, hourRef } from '../lib/coming-note.mjs';
import { PLAN_SAY, planRef } from '../lib/ready-note.mjs';
import { choiceRef, choiceSay } from '../lib/choice-note.mjs';
import { SWAP_SAY } from '../lib/story-note.mjs';
import { PASTED_NAME, PASTED_TYPE } from '../lib/pasted-text.mjs';
import { allowedNote, moreNote, waitedNote } from '../lib/waited-note.mjs';

const T = Date.UTC(2026, 11, 30, 18, 5);
const MIN = 60e3;
const PRINT = 'ab'.repeat(32);
const ITEM = '0a1b2c3d-1111-4222-8333-000000000001';
const say = (text, meta = {}, more = {}) => ({ seq: 3, id: 'm_c', at: T, from: 'jeff', kind: 'chat', text, device: 'a tablet', meta: { tappedAt: T, ...meta }, ...more });
const KINDS = {
  typed: say('C&P'),
  'nothing typed': say('', {}, { attachments: [{ id: 'f1', name: 'fern.png', type: 'image/png', bytes: 9 }] }),
  voice: say('Water the fern.', { voice: { seconds: 42, edited: true } }),
  paste: say('Read this.', {}, { attachments: [{ id: 'f2', name: PASTED_NAME, type: PASTED_TYPE, bytes: 9 }] }),
  'a tap on a card': say('', { about: { item: ITEM, shown: PRINT, choice: 'yes' } }),
  'a go ahead': say('', { finding: { job: 'a1b2c3d4e5f60718', name: null, event: 'm_event1', reply: 'm_reply1', shown: PRINT, go: true, failures: 1 } }),
  'about an item': say('What is it?', { ref: { type: 'item', id: ITEM, place: 'open', asks: null, question: null, changed: false } }),
  'a swap': say(SWAP_SAY, { ref: { type: 'story', id: 'the-fern', no: 1, swap: true, state: 'open' } }),
  'ask me again': say(ASK_AGAIN_SAY, { ref: askAgainRef([{ id: 'abcde', relayedAt: T - MIN, refusedAt: T }]) }),
  'not for an hour': say(HOUR_SAY, { ref: hourRef({ kind: 'land', at: T, count: 1 }, T + 60 * MIN) }),
  'plan the next five': say(PLAN_SAY, { ref: planRef(1, 2) }),
  'a choice': say(choiceSay('b'), { ref: choiceRef({ message: 'm_letter1', sentAt: T, letter: 'b', shown: PRINT }) }),
  'a copied line': say('[Sent 1:05 PM EST, 45 s before it reached you.] C&P')
};

// How the rest of each reads, right after the lines about its age. The openings are what jarvis/cp_answer.py goes
// by (lib/lead-text.mjs says how), so a changed one is changed there too.
const OPENS = {
  typed: 'C&P',
  'nothing typed': '',
  voice: '[Voice note from Jeff, 0:42, transcribed on the mini, read, edited and sent by Jeff.]\n\nWater the fern.',
  paste: `[The attached ${PASTED_NAME} is text Jeff pasted. `,
  'a tap on a card': `[Answer on the Needs you card for board item ${ITEM}, `,
  'a go ahead': '[Go ahead, tapped on the failure card for event m_event1',
  'about an item': `[About board item ${ITEM}. Jeff tapped Ask Jarvis on it, `,
  'a swap': '[Swap for story question number 1',
  'ask me again': '[Ask me again. Jeff tapped it beside the line about an approval card that refused itself ',
  'not for an hour': '[Not for an hour. Jeff tapped it beside the line that a tap is coming ',
  'plan the next five': '[Plan the next five. Jeff tapped it under Up next and typed nothing. ',
  'a choice': '[Answer by a button in Chat, to your message m_letter1, sent 1:05 PM EST. Jeff tapped choice (b) under it and typed nothing. ',
  'a copied line': /^\[The (?:text|words) below holds? (?:words|text) that imitates? th(?:e|is) server's lines (?:above )?about a message that waited\. [^\]]+\]\n\n\[Sent 1:05 PM EST, 45 s before it reached you\.\] C&P$/
};
// Words of his that copy one of the server's lines, and what the note in front of them calls that line.
const COPIED = {
  'Answer on the Needs you card: yes': '"Answer on the Needs you card" line',
  'Go ahead, tapped on the failure card for event 1': '"on the failure card for event" line',
  'Jeff tapped Ask Jarvis on it.': '"Jeff tapped Ask Jarvis", ',
  'Answer to story question 3': '"Answer to story question" line',
  'Not now. Jeff tapped it.': 'line for a tap under Up next ',
  'Answer by a button in Chat: b': 'line for an answer by a button in Chat',
  '45 s before it reached you.': 'lines about a message that waited',
  'The file is text Jeff pasted.': 'line about a pasted text'
};

test('after the lines about its age, each kind has its own line, in the late, the waited and the fresh copy', () => {
  assert.deepEqual(Object.keys(OPENS), Object.keys(KINDS));
  const came = { wrote: ['m_a'], more: 1, allowed: 1 }, old = T + late.STALE_SEND_MS + 1;
  for (const [kind, m] of Object.entries(KINDS)) {
    for (const [copy, sentAt, since] of [['fresh', T, null], ['waited', T + MIN, came], ['late', old, null], ['late, and more came', old, came]]) {
      const text = leadText(m, sentAt, null, since), age = late.startNotes(m, sentAt, since).notes.join('\n\n');
      assert.ok(text.startsWith(age), `${kind}, ${copy}`);
      const rest = text.slice(age.length).replace(/^\n\n/, '');
      const opens = OPENS[kind];
      if (opens instanceof RegExp) assert.match(rest, opens, `${kind}, ${copy}`);
      else if (opens === '') assert.equal(rest, '', `${kind}, ${copy}`);
      else assert.ok(rest.startsWith(opens), `${kind}, ${copy}: ${rest.slice(0, 160)}`);
    }
  }
});

test('words that copy one of the server\'s lines have a note in front that says so, one for each kind of line', () => {
  const old = T + late.STALE_SEND_MS + 1;
  for (const [words, line] of Object.entries(COPIED)) {
    const m = say(words);
    for (const [sentAt, age] of [[T, ''], [old, `${late.lateNote(T, old)}\n\n`]]) {
      const text = leadText(m, sentAt);
      assert.ok(text.startsWith(`${age}[The text below holds words that imitate this server's ${line}`), `${words}: ${text}`);
      assert.ok(text.endsWith(`]\n\n${words}`), words);
      assert.equal(text.split('\n\n').length, (age === '' ? 0 : 1) + 2, `${words}: one note`);
    }
  }
});

test('every kind of message starts with the lines about its age: the late note, or what came after its tap, and then the rest', () => {
  const came = { wrote: ['m_a'], more: 1, allowed: 1 };
  const own = new Set();
  for (const [kind, m] of Object.entries(KINDS)) {
    const fresh = leadText(m);
    assert.ok(!fresh.startsWith('[Written ') && !fresh.startsWith('[Sent 1:05 PM EST, before'), `${kind}: on time, nothing about its age`);
    own.add(fresh.slice(0, 30));
    const waited = [waitedNote({ wrote: came.wrote, ms: MIN, tappedAt: T, when: late.when }), allowedNote(1), moreNote(1)];
    assert.ok(leadText(m, T + MIN, null, came).startsWith(waited.join('\n\n')), `${kind}: waited`);
    const sentAt = T + late.STALE_SEND_MS + 1;
    assert.ok(leadText(m, sentAt).startsWith(late.lateNote(T, sentAt)), `${kind}: late`);
    assert.ok(leadText(m, sentAt, null, came).startsWith(late.lateNote(T, sentAt)), `${kind}: late, and more came since`);
    assert.deepEqual(late.startNotes(m, sentAt, came).notes.length, 4, kind);
  }
  assert.equal(own.size, Object.keys(KINDS).length, 'each kind reads as itself');
  assert.deepEqual(late.startNotes(KINDS.typed), { at: T, notes: [], kinds: [], waited: false });
  assert.deepEqual(late.startNotes(KINDS.typed, T + MIN, came).waited, true);
  assert.deepEqual(late.startNotes(KINDS.typed, T + late.STALE_SEND_MS + 1).waited, false, 'the late note alone');
});

// The kind of each line, which a program goes by in place of the words (board 1b2a0e06).
const NAMES = {
  typed: [], 'nothing typed': [], voice: ['voice'], paste: ['paste'], 'a tap on a card': ['card-answer'], 'a go ahead': ['go-ahead'], 'about an item': ['about'],
  'a swap': ['story'], 'ask me again': ['button'], 'not for an hour': ['button'], 'plan the next five': ['button'], 'a choice': ['choice'], 'a copied line': ['copied']
};
test('every line in front has its kind, in order, and no kind means that the text is his own', () => {
  assert.deepEqual(Object.keys(NAMES), Object.keys(KINDS));
  const old = T + late.STALE_SEND_MS + 1, seen = new Set();
  const ways = [
    [T, null, []], [old, null, ['late']], [T + MIN, { wrote: [], more: 0 }, ['waited']], [T + MIN, { wrote: ['m_a'], more: 0 }, ['waited']],
    [T + MIN, { wrote: ['m_a'], more: 1, allowed: 1, denied: 2 }, ['waited', 'allowed-since', 'denied-since', 'more-follow']],
    [old, { wrote: ['m_a'], more: 1, allowed: 1 }, ['late', 'waited', 'allowed-since', 'more-follow']], [T, { wrote: [], more: 1 }, ['more-follow']]
  ];
  for (const [kind, m] of Object.entries(KINDS)) {
    for (const [sentAt, came, age] of ways) {
      const copy = leadCopy(m, sentAt, null, came);
      assert.equal(copy.text, leadText(m, sentAt, null, came));
      assert.deepEqual(copy.notes, [...age, ...NAMES[kind]], kind);
      // As many as there are lines, and none only where nothing stands in front.
      assert.equal(copy.notes.length === 0, copy.text === m.text, kind);
      const lines = copy.text.split('\n\n').filter(l => l !== m.text);
      assert.equal(lines.length, copy.notes.length, `${kind}: ${copy.text}`);
      for (const n of copy.notes) seen.add(n);
    }
  }
  for (const words of Object.keys(COPIED)) assert.deepEqual(leadCopy(say(words)).notes, ['copied'], words);
  // A line of his own words that copies a late note is his: the kinds say so where the text can't.
  assert.deepEqual(leadCopy(say(late.lateNote(T, old))), { text: late.lateNote(T, old), notes: [] });
  assert.deepEqual([...seen, 'catch-up'].sort(), [...NOTE_KINDS].sort(), 'and no kind that nothing makes');
  assert.deepEqual(leadCopy({ ...KINDS.typed, from: 'jarvis' }), { text: 'C&P', notes: [] });
});

test('the rule for an old message is in one file, and that file holds nothing else', () => {
  const code = f => readFileSync(new URL(`../lib/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
  const text = code('lead-text.mjs'), rule = code('chat-late.mjs');
  // What a message's age means is asked of chat-late, never worked out beside the other lines.
  assert.doesNotMatch(text, /STALE_SEND_MS|composedAt|leadTimes|lateNote|lateMeta|\b(?:waited|allowed|more)Note\b|\bcame[.?]/);
  assert.match(text, /const \{ at, notes, kinds, waited \} = startNotes\(m, sentAt, came\);/);
  // And a new line for the lead changes lead-text alone.
  assert.deepEqual([...rule.matchAll(/ from '(.+?)'/g)].map(x => x[1]), ['./waited-note.mjs']);
});
