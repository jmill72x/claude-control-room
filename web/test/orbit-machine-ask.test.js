// The card for what the Mac mini asks an approver's Face ID for, and the pairing
// screen's "who approves this code" (src/lib/orbit/machine-ask.js; board 14c24c04).
// The server's side is server/test/machine-asks.test.mjs. Every name is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { askCard, askLeft, noteAsk, pairHow, ASK_CHECK_WORDS, ASK_DONE_WORDS } from '../src/lib/orbit/machine-ask.js';
import { createMachineAsks, ASK_KINDS, ASK_TTL_MS } from '../../server/lib/machine-asks.mjs';

const NOW = 1794380000000;
const ask = (over = {}) => ({ id: 'a1b2c3d4e5f60718', kind: 'approver-on', check: 'KQTM', left: 300e3, device: 'iPad', name: null, ...over });

test('the card for an approver mark: what is asked, the check word, the time left, and buttons only on an approver device', () => {
  const card = askCard(ask(), { approver: true });
  assert.deepEqual(card, {
    id: 'a1b2c3d4e5f60718', kind: 'approver-on',
    title: 'Let “iPad” allow permissions?',
    detail: 'The Mac mini was asked (bin/chat-pair approver) to mark iPad as an approver: it could then answer Jarvis\'s permission requests with Allow, and set up Face ID for stops and restarts.',
    check: 'KQTM', left: '5 minutes left', canConfirm: true, why: null
  });
  const other = askCard(ask(), { approver: false });
  assert.equal(other.canConfirm, false);
  assert.equal(other.why, 'Only an approver device with Face ID can confirm or refuse this. Open JarvisOS on one.');
  assert.equal(askCard(ask()).canConfirm, false, 'not an approver unless said');
  assert.equal(askCard(ask(), { approver: 'yes' }).canConfirm, false);
  assert.equal(askCard(ask({ device: null })).title, 'Let “a device” allow permissions?');
  assert.equal(askCard(ask({ device: '  ' })).title, 'Let “a device” allow permissions?');
});

test('the card for a Shortcut code says what the key can do', () => {
  const card = askCard(ask({ kind: 'shortcut-code', device: null, name: 'Phone' }), { approver: true });
  assert.equal(card.title, 'Make a code for the Shortcut key “Phone”?');
  assert.match(card.detail, /bin\/chat-pair shortcut-code/);
  assert.match(card.detail, /sends messages to Jarvis as you\.$/);
  assert.equal(askCard(ask({ kind: 'shortcut-code', name: null })).title, 'Make a code for the Shortcut key “unnamed”?');
});

test('no card: no ask, a kind or a field this page can\'t read, or one whose time has run out', () => {
  for (const none of [null, undefined, 'x', 7]) assert.equal(askCard(none), null);
  assert.equal(askCard(ask({ kind: 'something-new' }), { approver: true }), null, 'an unknown ask is never drawn as a known one');
  assert.equal(askCard(ask({ id: 'A1B2' })), null);
  assert.equal(askCard(ask({ id: undefined })), null);
  assert.equal(askCard(ask({ check: 'kqtm' })), null);
  assert.equal(askCard(ask({ check: 'KQTMX' })), null);
  assert.equal(askCard(ask({ check: null })), null);
  assert.equal(askCard(ask({ left: '5' })), null);
  assert.equal(askCard(ask({ left: 0 })), null);
  assert.equal(askCard(ask(), { elapsed: 300e3 }), null, 'at its end');
  assert.equal(askCard(ask(), { elapsed: 300e3 - 1 }).left, '1 s left');
});

test('the time left counts from when the page got the status, never from the device\'s clock against the server\'s', () => {
  assert.equal(askLeft(300e3), '5 minutes left');
  assert.equal(askLeft(241e3), '5 minutes left');
  assert.equal(askLeft(240e3), '4 minutes left');
  assert.equal(askLeft(61e3), '2 minutes left');
  assert.equal(askLeft(60e3), '60 s left');
  assert.equal(askLeft(500), '1 s left');
  assert.equal(askLeft(0), null);
  assert.equal(askLeft(-1), null);
  assert.equal(askLeft(Number.NaN), null);
  // A fresh 5-minute ask reads 5 minutes, whatever the device's clock says.
  assert.equal(askCard(ask()).left, '5 minutes left');
  assert.equal(askCard(ask(), { elapsed: 60e3 }).left, '4 minutes left');
  // A tick a moment behind the status's arrival, or no number at all, gains no time.
  assert.equal(askCard(ask(), { elapsed: -5000 }).left, '5 minutes left');
  assert.equal(askCard(ask(), { elapsed: Number.NaN }).left, '5 minutes left');
  // The note: the first sight of a status starts the count, the same status keeps it,
  // the next status (a new object, its own `left`) starts again, and no ask clears it.
  const a = ask();
  const first = noteAsk(null, a, NOW);
  assert.deepEqual(first, { ask: a, at: NOW });
  assert.equal(noteAsk(first, a, NOW + 5000), first);
  const b = ask({ left: 280e3 });
  assert.deepEqual(noteAsk(first, b, NOW + 20e3), { ask: b, at: NOW + 20e3 });
  assert.equal(noteAsk(first, null, NOW + 20e3), null);
  assert.equal(noteAsk(first, undefined, NOW), null);
});

test('every kind the server can ask has a card, drawn from the fields its status carries', () => {
  const devices = { list: () => [{ id: 'd1', name: 'iPhone', approver: true, revokedAt: null }] };
  for (const kind of ASK_KINDS) {
    const asks = createMachineAsks({ stepUp: { has: () => true }, devices, now: () => NOW, setTimer: () => {} });
    const opened = asks.open({ kind, device: kind === 'approver-on' ? { id: 'd2', name: 'iPad' } : null, name: kind === 'shortcut-code' ? 'Phone' : null, run: async () => ({ ok: true }) });
    assert.equal(opened.ok, true, kind);
    const view = asks.view();
    assert.deepEqual(Object.keys(view).sort(), ['check', 'device', 'id', 'kind', 'left', 'name']);
    assert.equal(view.left, ASK_TTL_MS);
    const card = askCard(view, { approver: true });
    assert.ok(card, kind);
    assert.equal(card.check, opened.check);
    assert.equal(card.left, `${ASK_TTL_MS / 60e3} minutes left`);
    assert.ok(card.title.includes(kind === 'approver-on' ? 'iPad' : 'Phone'), card.title);
  }
});

test('who approves a pairing code: the Mac mini for the first device only, a paired device after that, both said when unknown', () => {
  assert.deepEqual(pairHow(true), { text: 'Nothing is paired yet, so this first device is approved at the Mac mini. In its terminal run', command: true });
  const later = pairHow(false);
  assert.equal(later.command, false, 'no chat-pair line: the Mac refuses a later code');
  assert.match(later.text, /^Approve it from a device that is already paired: .* Approve another device, and enter this code\.$/);
  for (const unknown of [null, undefined, 'true', 1]) {
    const how = pairHow(unknown);
    assert.equal(how.command, true);
    assert.match(how.text, /already paired .* Only the very first device is approved at the Mac mini instead, with$/);
  }
});

test('the card\'s fixed words, and where the page draws it', async () => {
  assert.match(ASK_CHECK_WORDS, /^Confirm only if you just ran that command yourself and the terminal shows the same check word\. If not, refuse/);
  assert.deepEqual(Object.keys(ASK_DONE_WORDS), ['confirm', 'refuse']);
  const chat = await readFile(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(chat, /const machineAsk = chat\.status\?\.machineAsk \?\? null;/);
  assert.match(chat, /\{askShown && <MachineAskCard ask=\{machineAsk\} approver=\{approvalContext\.approver\} elapsed=\{askElapsed\} \/>\}/);
  assert.match(chat, /askSeenRef\.current = noteAsk\(askSeenRef\.current, machineAsk, now\);\n\s*const askElapsed = askSeenRef\.current \? now - askSeenRef\.current\.at : 0;/);
  // With the permission cards, above the composer, and there with no permission card too.
  assert.match(chat, /\{\(cards\.length > 0 \|\| askShown\) && \(/);
  // The pairing screen's bin/chat-pair line shows only where pairHow says so.
  assert.equal(chat.split('bin/chat-pair').length - 1, chat.split('how.command && <> <code className="o-mono o-chat-cmd">bin/chat-pair').length - 1);
  const hook = await readFile(new URL('../src/orbit/useChat.js', import.meta.url), 'utf8');
  assert.match(hook, /first: typeof r\.first === 'boolean' \? r\.first : null/);
  // Confirm is Face ID then the confirm, for this ask's own id; Refuse needs none.
  const api = await readFile(new URL('../src/orbit/machineAskApi.js', import.meta.url), 'utf8');
  assert.match(api, /post\(`\$\{pathOf\(id\)\}\/challenge`\)/);
  assert.match(api, /navigator\.credentials\.get\(\{ publicKey: requestOptions\(publicKey\) \}\)/);
  assert.match(api, /post\(`\$\{pathOf\(id\)\}\/confirm`, assertion\(cred\)\)/);
  assert.match(api, /export const refuseAsk = id => post\(`\$\{pathOf\(id\)\}\/refuse`\);/);
});
