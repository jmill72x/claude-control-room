// The card for what waits for an approver's Face ID (the Mac mini's asks, and a paired
// page's: a passkey once a device has one, the last holder's revoke), and the pairing
// screen's "who approves this code" (src/lib/orbit/machine-ask.js; boards 14c24c04,
// 0a4fdfbb, 5cf02159). The server's side is server/test/machine-asks.test.mjs. Every
// name is invented.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { askId, askEnded, askCard, askLeft, noteAsk, pairHow, orList, askedNote, revokeAsked, askCheckWordsFrom, askAfterWords, askNamedWords, askFailure, askLostWords, ASK_ARM_MS, ASK_CHECK_WORDS, ASK_DONE_WORDS, ASK_DONE_WORDS_PAGE } from '../src/lib/orbit/machine-ask.js';
import { createMachineAsks, ASK_KINDS, ASK_TTL_MS, ASK_REFUSED_WAIT_MS, ASK_AFTER_NOTE_MS, NOTED_AFTER, NAMED_ENDS } from '../../server/lib/machine-asks.mjs';

const NOW = 1794380000000;
const PHONE = '1111aaaa2222bbbb';
const PAD = '3333cccc4444dddd';
const ask = (over = {}) => ({ id: 'a1b2c3d4e5f60718', kind: 'approver-on', check: 'KQTM', left: 300e3, device: 'iPad', deviceId: PAD.slice(0, 6), name: null, from: null, holders: [{ id: PHONE, name: 'iPhone' }], ...over });
// This page's device: an approver that holds a Face ID passkey.
const HOLDER = { approver: true, deviceId: PHONE };

test('the card for an approver mark: what is asked, the device and its short id, the check word, the time left', () => {
  const card = askCard(ask(), HOLDER);
  assert.deepEqual(card, {
    id: 'a1b2c3d4e5f60718', kind: 'approver-on',
    title: 'Let “iPad” allow permissions?',
    detail: 'The Mac mini was asked (bin/chat-pair approver) to mark iPad as an approver: it could then answer Jarvis\'s permission requests with Allow, and set up Face ID for stops and restarts.',
    check: 'KQTM', left: '5 minutes left',
    heading: 'The Mac mini asks', subject: 'iPad (id 3333cc…)',
    checkLabel: 'Check word (the terminal shows the same)', checkWords: ASK_CHECK_WORDS, doneWords: ASK_DONE_WORDS,
    canConfirm: true, canRefuse: true, after: null, named: null, why: null
  });
  // The short id is the id's first 6 hex characters, or it is left out; a Shortcut code names no device.
  for (const bad of [null, undefined, '3333c', '3333ccc', 'XYZ123', 333333, PAD]) assert.equal(askCard(ask({ deviceId: bad }), HOLDER).subject, 'iPad', String(bad));
  assert.equal(askCard(ask({ device: null }), HOLDER).subject, null);
  assert.equal(askCard(ask({ device: '  ' }), HOLDER).subject, null);
  assert.equal(askCard(ask({ device: null })).title, 'Let “a device” allow permissions?');
  assert.equal(askCard(ask({ device: '  ' })).title, 'Let “a device” allow permissions?');
});

test('who gets which button: Confirm only on a device that holds a Face ID passkey, Refuse on any approver, neither elsewhere (Ultron\'s 12-08 L8)', () => {
  // An approver with no passkey: it could only fail at Face ID, so it is told where to confirm.
  const noKey = askCard(ask(), { approver: true, deviceId: PAD });
  assert.deepEqual([noKey.canConfirm, noKey.canRefuse], [false, true]);
  assert.equal(noKey.why, 'This device has no Face ID set up, so it can refuse this but not confirm it. To confirm, open JarvisOS on iPhone.');
  // No approver: no buttons at all.
  const other = askCard(ask(), { approver: false, deviceId: PAD });
  assert.deepEqual([other.canConfirm, other.canRefuse], [false, false]);
  assert.equal(other.why, 'Only an approver device with Face ID can confirm or refuse this. Open JarvisOS on iPhone.');
  // A holder's id without the approver mark confirms nothing, and nothing is assumed.
  assert.deepEqual([askCard(ask(), { approver: false, deviceId: PHONE }).canConfirm, askCard(ask(), { approver: false, deviceId: PHONE }).canRefuse], [false, false]);
  assert.equal(askCard(ask()).canConfirm, false, 'not an approver unless said');
  assert.equal(askCard(ask()).canRefuse, false);
  assert.equal(askCard(ask(), { approver: 'yes', deviceId: PHONE }).canConfirm, false);
  assert.equal(askCard(ask(), { approver: true }).canConfirm, false, 'no device id, no Confirm');
  assert.equal(askCard(ask(), { approver: true, deviceId: PHONE.slice(0, 6) }).canConfirm, false, 'the whole id, not its start');
  // The holders as the status lists them; anything else in the list is dropped.
  const two = ask({ holders: [{ id: PHONE, name: 'iPhone' }, null, 'x', { id: 'short', name: 'bad' }, { id: PAD, name: ' ' }] });
  assert.equal(askCard(two, { approver: true, deviceId: PAD }).canConfirm, true);
  assert.equal(askCard(two, { approver: false }).why, 'Only an approver device with Face ID can confirm or refuse this. Open JarvisOS on iPhone or a device.');
  // A list with nobody in it: nobody here can confirm.
  const empty = askCard(ask({ holders: [] }), HOLDER);
  assert.equal(empty.canConfirm, false);
  assert.equal(empty.why, 'This device has no Face ID set up, so it can refuse this but not confirm it. To confirm, open JarvisOS on an approver device with Face ID.');
  // No list at all is a server from before the list (the page and the server go live
  // moments apart): any approver may try, as before, and the server's Face ID check decides.
  for (const none of [undefined, null, 'iPhone', {}]) {
    const old = { ...ask(), holders: none };
    if (none === undefined) delete old.holders;
    assert.deepEqual([askCard(old, { approver: true, deviceId: PAD }).canConfirm, askCard(old, { approver: true, deviceId: PAD }).why], [true, null], String(none));
    assert.equal(askCard(old, { approver: true }).canConfirm, true, String(none));
    assert.deepEqual([askCard(old, { approver: false, deviceId: PHONE }).canConfirm, askCard(old, { approver: false, deviceId: PHONE }).canRefuse], [false, false], String(none));
  }
  assert.equal(orList([]), 'an approver device with Face ID');
  assert.equal(orList(['iPhone']), 'iPhone');
  assert.equal(orList(['iPhone', 'iPad']), 'iPhone or iPad');
  assert.equal(orList(['iPhone', 'iPad', 'Mac']), 'iPhone, iPad or Mac');
});

test('the last holder\'s mark off (the Mac mini) and revoke (a page): the card says what goes with it', () => {
  const off = askCard(ask({ kind: 'approver-off', device: 'iPhone', deviceId: PHONE.slice(0, 6) }), HOLDER);
  assert.equal(off.heading, 'The Mac mini asks');
  assert.equal(off.title, 'Take the approver mark and Face ID from “iPhone”?');
  assert.equal(off.detail, 'The Mac mini was asked (bin/chat-pair approver, off) to take the approver mark from iPhone; its Face ID passkey goes with the mark. It is the last device with Face ID set up. After this nothing could confirm a Stop, a Jarvis restart or a card like this one, and the Mac mini alone could make approvers again.');
  assert.equal(off.subject, 'iPhone (id 1111aa…)');
  assert.equal(off.checkWords, ASK_CHECK_WORDS);
  const revoke = askCard(ask({ kind: 'revoke', device: 'iPhone', deviceId: PHONE.slice(0, 6), from: 'iPad' }), HOLDER);
  assert.equal(revoke.heading, 'iPad asks');
  assert.equal(revoke.title, 'Revoke “iPhone”?');
  assert.match(revoke.detail, /^iPad asked \(Chat settings, Revoke\) to revoke iPhone; its Face ID passkey goes with it\. It is the last device with Face ID set up\. /);
  assert.equal(revoke.checkLabel, 'Check word (iPad shows the same)');
  assert.equal(revoke.checkWords, 'Confirm only if you just did that yourself on iPad and it shows the same check word. If not, refuse.');
  assert.equal(revoke.checkWords, askCheckWordsFrom('iPad'));
  assert.equal(revoke.doneWords, ASK_DONE_WORDS_PAGE);
  assert.equal(ASK_DONE_WORDS_PAGE.confirm, 'Confirmed.', 'no terminal waits for a page\'s ask');
  // A page's ask whose asker is missing still never reads as the Mac mini's.
  assert.equal(askCard(ask({ kind: 'revoke', from: null }), HOLDER).heading, 'A paired device asks');
  // And the Mac mini's ask never takes a name from `from`.
  assert.equal(askCard(ask({ kind: 'approver-off', from: 'iPad' }), HOLDER).heading, 'The Mac mini asks');
});

test('a Face ID passkey once a device has one: a new one and a replacement, asked by the device that made it', () => {
  const made = askCard(ask({ kind: 'passkey-new', from: 'iPad' }), HOLDER);
  assert.equal(made.heading, 'iPad asks');
  assert.equal(made.title, 'Let “iPad” set up Face ID?');
  assert.equal(made.detail, 'iPad made a Face ID passkey (its Stop or Restart Jarvis sheet). Once confirmed, iPad can stop runs, restart Jarvis and confirm cards like this one.');
  assert.equal(made.subject, 'iPad (id 3333cc…)');
  assert.equal(made.checkLabel, 'Check word (iPad shows the same)');
  // The device that made it holds no passkey yet: it may refuse its own ask, not confirm it.
  const own = askCard(ask({ kind: 'passkey-new', from: 'iPad' }), { approver: true, deviceId: PAD });
  assert.deepEqual([own.canConfirm, own.canRefuse], [false, true]);
  // A replacement: the device still holds its old passkey, which may confirm it.
  const swap = ask({ kind: 'passkey-replace', device: 'iPhone', deviceId: PHONE.slice(0, 6), from: 'iPhone' });
  const again = askCard(swap, HOLDER);
  assert.equal(again.title, 'Replace the Face ID passkey of “iPhone”?');
  assert.match(again.detail, /^iPhone made a new Face ID passkey in place of the one it has\. Once confirmed, the old one stops working /);
  assert.equal(again.canConfirm, true);
});

test('the page that asked: where to confirm a set-up or a revoke, and the check word its card shows', () => {
  assert.deepEqual(askedNote({ ask: { id: 'x', check: 'KQTM', confirmOn: ['iPhone', ' iPad '] }, expiresAt: NOW }), { check: 'KQTM', where: 'iPhone or iPad' });
  assert.deepEqual(askedNote({ ask: { check: 'KQTM' } }), { check: 'KQTM', where: 'an approver device with Face ID' });
  assert.deepEqual(askedNote({ ask: { check: 'KQTM', confirmOn: [7, '', null, 'iPhone'] } }), { check: 'KQTM', where: 'iPhone' });
  // The very first passkey answers a code, never an ask.
  for (const none of [{ code: 'ABCDEF', expiresAt: NOW }, { ask: null }, { ask: 'KQTM' }, { ask: { check: 'kqtm' } }, { ask: { check: 'KQTMX' } }, null, undefined]) assert.equal(askedNote(none), null);
  assert.deepEqual(revokeAsked({ pending: true, device: { id: PHONE, name: 'iPhone' }, ask: { id: 'x', check: 'KQTM', expiresAt: NOW, confirmOn: ['iPhone'] } }), {
    text: 'iPhone is the last device with Face ID set up, so it is not revoked yet. Confirm the card in the Chat tab on iPhone with Face ID, within 5 minutes. The card shows this check word:',
    check: 'KQTM'
  });
  assert.deepEqual(revokeAsked({ pending: true }), { text: 'That device is the last device with Face ID set up, so it is not revoked yet. Confirm the card in the Chat tab on that device with Face ID, within 5 minutes. The card shows this check word:', check: null });
  // A plain revoke is no ask.
  for (const done of [{ ok: true }, { pending: 'true', ask: { check: 'KQTM' } }, null, undefined, 'x']) assert.equal(revokeAsked(done), null);
});

test('the card for a Shortcut code says what the key can do', () => {
  const card = askCard(ask({ kind: 'shortcut-code', device: null, deviceId: null, name: 'Phone' }), HOLDER);
  assert.equal(card.subject, null);
  assert.equal(card.title, 'Make a code for the Shortcut key “Phone”?');
  assert.match(card.detail, /bin\/chat-pair shortcut-code/);
  assert.match(card.detail, /sends messages to Jarvis as you\.$/);
  assert.equal(askCard(ask({ kind: 'shortcut-code', name: null })).title, 'Make a code for the Shortcut key “unnamed”?');
});

test('no card: no ask, a kind or a field this page can\'t read, or one whose time has run out', () => {
  for (const none of [null, undefined, 'x', 7]) assert.equal(askCard(none), null);
  assert.equal(askCard(ask({ kind: 'something-new' }), HOLDER), null, 'an unknown ask is never drawn as a known one');
  for (const inherited of ['constructor', 'toString', '__proto__']) assert.equal(askCard(ask({ kind: inherited }), HOLDER), null, inherited);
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
  const devices = { list: () => [{ id: PHONE, name: 'iPhone', approver: true, revokedAt: null }, { id: PAD, name: 'iPad', approver: true, revokedAt: null }] };
  assert.deepEqual(ASK_KINDS, ['approver-on', 'shortcut-code', 'approver-off', 'revoke', 'passkey-new', 'passkey-replace']);
  const fromPage = new Set(['revoke', 'passkey-new', 'passkey-replace']);
  for (const kind of ASK_KINDS) {
    // A server that started ten minutes ago: a start's own wait and note are over.
    let t = NOW - ASK_AFTER_NOTE_MS;
    const asks = createMachineAsks({ stepUp: { has: id => id === PHONE }, devices, now: () => t, setTimer: () => {} });
    t = NOW;
    const opened = asks.open({ kind, device: kind === 'shortcut-code' ? null : { id: PAD, name: 'iPad' }, name: kind === 'shortcut-code' ? 'Phone' : null, from: fromPage.has(kind) ? { id: PAD, name: 'iPad' } : null, run: async () => ({ ok: true }) });
    assert.equal(opened.ok, true, kind);
    const view = asks.view();
    assert.deepEqual(Object.keys(view).sort(), ['after', 'check', 'device', 'deviceId', 'from', 'holders', 'id', 'kind', 'left', 'name', 'named']);
    assert.equal(view.after, null, 'nothing was refused before it');
    assert.equal(view.named, null);
    assert.equal(view.left, ASK_TTL_MS);
    assert.deepEqual(view.holders, [{ id: PHONE, name: 'iPhone' }]);
    const card = askCard(view, HOLDER);
    assert.ok(card, kind);
    assert.equal(card.check, opened.check);
    assert.equal(card.left, `${ASK_TTL_MS / 60e3} minutes left`);
    assert.ok(card.title.includes(kind === 'shortcut-code' ? 'Phone' : 'iPad'), card.title);
    assert.equal(card.heading, fromPage.has(kind) ? 'iPad asks' : 'The Mac mini asks', kind);
    assert.equal(card.subject, kind === 'shortcut-code' ? null : 'iPad (id 3333cc…)', kind);
    assert.equal(card.canConfirm, true, kind);
    // The other approver holds no passkey: Refuse only.
    assert.deepEqual([askCard(view, { approver: true, deviceId: PAD }).canConfirm, askCard(view, { approver: true, deviceId: PAD }).canRefuse], [false, true], kind);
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
  // Keyed by the ask's id, so a new ask is a new component (Ultron's 12-09 M1): the one place the card is drawn.
  assert.match(chat, /<MachineAskCard key=\{machineAsk\.id\} ask=\{machineAsk\} approver=\{approvalContext\.approver\} deviceId=\{chat\.device\?\.id \?\? null\} elapsed=\{askElapsed\} onLost=\{setAskLost\} hold=\{held \|\| moved\} \/><\/Net>\}/);
  assert.equal(chat.split('<MachineAskCard ').length, 2);
  // The card: Refuse for any approver, Confirm inside it only where the passkey is; the device row; the page's own done words.
  const cardSrc = await readFile(new URL('../src/orbit/MachineAsk.jsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /const card = askCard\(ask, \{ elapsed, approver, deviceId \}\);/);
  assert.match(cardSrc, /\{!done && card\.canRefuse && \(/);
  // Confirm waits ASK_ARM_MS after the card appears; both wait as things move (usePlace.js).
  assert.match(cardSrc, /const place = usePlace\(SETTLE_MS\);\n\s*const off = hold \|\| place\.held \|\| busy !== null;/);
  assert.match(cardSrc, /const act = async how => \{\n\s*if \(!place\.free\(\)\) return;/);
  assert.match(cardSrc, /className="o-chat-card-actions" ref=\{place\.row\}>/);
  assert.match(cardSrc, /\{card\.canConfirm && <button type="button" className="o-cbtn o-cbtn-allow" disabled=\{off \|\| !armed\} onClick=\{\(\) => act\('confirm'\)\}>/);
  assert.match(cardSrc, /const \[armed, setArmed\] = useState\(false\);\n\s*useEffect\(\(\) => \{\n\s*const t = setTimeout\(\(\) => setArmed\(true\), ASK_ARM_MS\);\n\s*return \(\) => clearTimeout\(t\);\n\s*\}, \[\]\);/);
  assert.match(cardSrc, /className="o-cbtn o-cbtn-deny" disabled=\{off\} onClick=\{\(\) => act\('refuse'\)\}>/);
  assert.ok(ASK_ARM_MS >= 2000 && ASK_ARM_MS <= 3000, 'two to three seconds');
  // How the last card ended, above what this one asks.
  assert.ok(cardSrc.indexOf('{card.after && <p className="o-chat-card-why" role="note">{card.after}</p>}') > 0 && cardSrc.indexOf('{card.after && ') < cardSrc.indexOf('>{card.title}</h3>'));
  // And the last refusal or taking back, when another end came after it: right under that, above the title too.
  assert.match(cardSrc, /\{card\.after && <p className="o-chat-card-why" role="note">\{card\.after\}<\/p>\}\n\s*\{card\.named && <p className="o-chat-card-why" role="note">\{card\.named\}<\/p>\}\n\s*<h3 className="o-chat-card-tool">\{card\.title\}<\/h3>/);
  assert.equal(cardSrc.split('Confirm with Face ID').length, 2, 'one Confirm button');
  assert.match(cardSrc, /\{card\.subject && \(/);
  assert.match(cardSrc, /\{card\.doneWords\[done\]\}/);
  // A revoke the server only asked for is said in Settings, and revokes nothing on this page.
  assert.match(chat, /const waits = revokeAsked\(r\);\n\s*if \(waits\) \{ setAsked\(waits\); return; \}/);
  const hookSrc = await readFile(new URL('../src/orbit/useChat.js', import.meta.url), 'utf8');
  assert.match(hookSrc, /const r = await api\.revokeDevice\(id, opts\);\n\s*if \(r\?\.pending === true\) return r;\n\s*if \(device && id === device\.id\) \{ story\.forget\(\); pasteKeep\.forget\(\); unpaired\(\); \}/);
  assert.match(chat, /askSeenRef\.current = noteAsk\(askSeenRef\.current, machineAsk, now\);\n\s*const askElapsed = askSeenRef\.current \? now - askSeenRef\.current\.at : 0;/);
  // With the permission cards, above the composer, and there with no permission card too.
  assert.match(chat, /const cardsUp = cards\.length > 0 \|\| askShown \|\| Boolean\(askLostText\);/);
  assert.match(chat, /\{cardsUp && \(\s+<div className="o-chat-cards"/);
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

test('the card after a refusal says how the last one ended, on who and how long ago; nothing when the status has none (Ultron\'s 12-09 M1)', () => {
  const said = after => askCard(ask({ after }), HOLDER).after;
  assert.equal(said({ outcome: 'refused', by: 'Mac', ago: 31e3 }), 'The last card was refused on Mac 31 s ago. If you did not refuse it, something else did: read this one with care, and refuse it unless it is what you just asked for.');
  assert.equal(said({ outcome: 'withdrawn', by: 'iPad', ago: 40e3 }), 'The last card was taken back 40 s ago: iPad was revoked or lost its approver mark. Read this one with care, and refuse it unless it is what you just asked for.');
  // Seconds up to a minute and a half, then minutes; never "0 s".
  assert.match(askAfterWords({ outcome: 'refused', by: 'Mac', ago: 0 }), / on Mac 1 s ago\. /);
  assert.match(askAfterWords({ outcome: 'refused', by: 'Mac', ago: 89.4e3 }), / on Mac 89 s ago\. /);
  assert.match(askAfterWords({ outcome: 'refused', by: 'Mac', ago: 90e3 }), / on Mac 2 minutes ago\. /);
  assert.match(askAfterWords({ outcome: 'refused', by: 'Mac', ago: 9 * 60e3 }), / on Mac 9 minutes ago\. /);
  // A name the status lost is still said as a device.
  assert.match(askAfterWords({ outcome: 'refused', by: null, ago: 5e3 }), /^The last card was refused on an approver device 5 s ago\. /);
  assert.match(askAfterWords({ outcome: 'refused', by: '  ', ago: 5e3 }), / on an approver device /);
  assert.match(askAfterWords({ outcome: 'withdrawn', by: null, ago: 5e3 }), / ago: its device was revoked /);
  // No note: no field (an older server), another outcome, or a field this page can't read.
  for (const none of [undefined, null, 'refused', 7, [], {}, { outcome: 'refused', by: 'Mac' }, { outcome: 'refused', by: 'Mac', ago: '5' }, { outcome: 'refused', by: 'Mac', ago: -1 }, { outcome: 'refused', by: 'Mac', ago: NaN }, { outcome: 'done', by: 'Mac', ago: 5e3 }, { outcome: 'failed', by: 'Mac', ago: 5e3 }]) {
    assert.equal(said(none), null, JSON.stringify(none));
    assert.ok(askCard(ask({ after: none }), HOLDER), 'the card is still drawn');
  }
  // Said to every device that draws the card, whatever it may tap.
  for (const me of [HOLDER, { approver: true, deviceId: PAD }, { approver: false, deviceId: PAD }]) assert.match(askCard(ask({ after: { outcome: 'refused', by: 'Mac', ago: 31e3 } }), me).after, /^The last card was refused on Mac 31 s ago\./);
});

test('the card after a cancel at the Mac, a timeout or a restart says so too (board d047203e, Ultron\'s 12-09 lows); every end the server notes has its words', () => {
  const said = after => askCard(ask({ after }), HOLDER).after;
  assert.equal(said({ outcome: 'cancelled', by: null, ago: 31e3 }), 'The last card was cancelled at the Mac mini 31 s ago. If you did not cancel it there (Ctrl-C in its terminal), something else did: read this one with care, and refuse it unless it is what you just asked for.');
  assert.equal(said({ outcome: 'expired', by: null, ago: 3 * 60e3 }), 'The last card timed out unanswered 3 minutes ago. If you did not ask for that one, something else did: read this one with care, and refuse it unless it is what you just asked for.');
  assert.equal(said({ outcome: 'restarted', by: null, ago: 45e3 }), 'JarvisOS restarted on the Mac mini 45 s ago, so it no longer knows how the last card ended. Read this one with care, and refuse it unless it is what you just asked for.');
  // The server's own list of the ends it notes: none of them leaves the card without its words.
  assert.deepEqual([...NOTED_AFTER].sort(), ['cancelled', 'expired', 'refused', 'restarted', 'withdrawn']);
  for (const outcome of NOTED_AFTER) assert.match(askAfterWords({ outcome, by: 'Mac', ago: 5e3 }), / 5 s ago[.:,] /, outcome);
});

test('the last refusal or taking back is said beside how the last card ended, when the status carries it apart (Ultron\'s low on the ask hold, board 66782e2b)', () => {
  const said = named => askCard(ask({ named }), HOLDER).named;
  assert.equal(said({ outcome: 'refused', by: 'iPhone', ago: 61e3 }), 'An earlier card was refused on iPhone 61 s ago. If you did not refuse it, something else did: read this one with care.');
  assert.equal(said({ outcome: 'withdrawn', by: 'iPad', ago: 4 * 60e3 }), 'An earlier card was taken back 4 minutes ago: iPad was revoked or lost its approver mark.');
  // The same clock words as `after`, and a name the status lost is still said as a device.
  assert.match(askNamedWords({ outcome: 'refused', by: 'Mac', ago: 0 }), / on Mac 1 s ago\. /);
  assert.match(askNamedWords({ outcome: 'refused', by: 'Mac', ago: 89.4e3 }), / on Mac 89 s ago\. /);
  assert.match(askNamedWords({ outcome: 'refused', by: 'Mac', ago: 90e3 }), / on Mac 2 minutes ago\. /);
  assert.match(askNamedWords({ outcome: 'refused', by: null, ago: 5e3 }), /^An earlier card was refused on an approver device 5 s ago\. /);
  assert.equal(askNamedWords({ outcome: 'withdrawn', by: ' ', ago: 5e3 }), 'An earlier card was taken back 5 s ago: its device was revoked or lost its approver mark.');
  // Both notes on one card: each says its own end.
  const card = askCard(ask({ after: { outcome: 'cancelled', by: null, ago: 30e3 }, named: { outcome: 'refused', by: 'iPhone', ago: 60e3 } }), HOLDER);
  assert.match(card.after, /^The last card was cancelled at the Mac mini 30 s ago\. /);
  assert.match(card.named, /^An earlier card was refused on iPhone 60 s ago\. /);
  // Nothing: no field (an older server), an end that names nobody, or a field this page can't read.
  for (const none of [undefined, null, 'refused', 7, [], {}, { outcome: 'refused', by: 'Mac' }, { outcome: 'refused', by: 'Mac', ago: '5' }, { outcome: 'refused', by: 'Mac', ago: -1 }, { outcome: 'refused', by: 'Mac', ago: NaN }, { outcome: 'cancelled', by: null, ago: 5e3 }, { outcome: 'restarted', by: null, ago: 5e3 }, { outcome: 'expired', by: null, ago: 5e3 }, { outcome: 'done', by: 'Mac', ago: 5e3 }]) {
    assert.equal(said(none), null, JSON.stringify(none));
    assert.ok(askCard(ask({ named: none }), HOLDER), 'the card is still drawn');
  }
  // The server's own list of the ends it keeps apart: each has its words, on every device that draws the card.
  assert.deepEqual([...NAMED_ENDS].sort(), ['refused', 'withdrawn']);
  for (const outcome of NAMED_ENDS) assert.match(askNamedWords({ outcome, by: 'Mac', ago: 5e3 }), /^An earlier card was .* 5 s ago[.:] .*\.$/, outcome);
  for (const me of [HOLDER, { approver: true, deviceId: PAD }, { approver: false, deviceId: PAD }]) assert.match(askCard(ask({ named: { outcome: 'refused', by: 'Mac', ago: 31e3 } }), me).named, /^An earlier card was refused on Mac 31 s ago\./);
});

test('an answer that came after its card ended is said in the chat once the card is off the page (Ultron\'s 12-09 low)', async () => {
  const ID = 'a1b2c3d4e5f60718';
  const gone = (message, ...status) => Object.assign(new Error(message), { status: status.length ? status[0] : 404 });
  // The server's 404 says how the card ended; the chat says which answer it was that came late.
  const late = askFailure(ID, 'confirm', gone('that card was refused on Mac'));
  assert.deepEqual(late, { id: ID, late: true, how: 'confirm', text: 'that card was refused on Mac' });
  assert.equal(askLostWords(late), 'Your Confirm came too late: that card was refused on Mac.');
  assert.equal(askLostWords(late, null), 'Your Confirm came too late: that card was refused on Mac.');
  assert.equal(askLostWords(askFailure(ID, 'refuse', gone('that card was already confirmed on iPad'))), 'Your Refuse came too late: that card was already confirmed on iPad.');
  assert.equal(askLostWords(askFailure(ID, 'confirm', gone('that ask is no longer waiting (answered, refused or timed out)'))), 'Your Confirm came too late: that ask is no longer waiting (answered, refused or timed out).');
  // Face ID passed and the server could not do it: the card went with that too.
  const failed = askFailure(ID, 'confirm', gone('Face ID passed, but it could not be done: that device is not paired.', 409));
  assert.deepEqual(failed, { id: ID, late: false, how: 'confirm', text: 'Face ID passed, but it could not be done: that device is not paired' });
  assert.equal(askLostWords(failed), 'Face ID passed, but it could not be done: that device is not paired.');
  assert.equal(askLostWords(askFailure(ID, 'confirm', gone('could not be done', 409))), 'Could not be done.');
  // Face ID passed and it holds for this run only (507, board 70cb9658): the card went too, and the chat says the server's words.
  const held = askFailure(ID, 'confirm', gone('Face ID passed: revoked for this run only; the device list could not be written (EACCES), so the device is paired again after a restart: revoke it again to try the write once more', 507));
  assert.deepEqual([held.late, held.how], [false, 'confirm']);
  assert.equal(askLostWords(held), 'Face ID passed: revoked for this run only; the device list could not be written (EACCES), so the device is paired again after a restart: revoke it again to try the write once more.');
  // While that card is still on the page it says so itself; another card being there changes nothing.
  assert.equal(askLostWords(late, ID), null);
  assert.equal(askLostWords(late, 'ffffffffffffffff'), 'Your Confirm came too late: that card was refused on Mac.');
  // Nothing to say: no failure, a refusal that leaves the card where it is, a Face ID sheet put away, no words, no id.
  for (const none of [null, undefined, 'x', 7]) assert.equal(askLostWords(none), null, String(none));
  for (const status of [400, 401, 403, 429, 500, 503, undefined, '404']) assert.equal(askFailure(ID, 'confirm', gone('no', status)), null, String(status));
  assert.equal(askFailure(ID, 'confirm', Object.assign(new Error('The operation was cancelled'), { name: 'NotAllowedError' })), null);
  for (const err of [null, undefined, { status: 404 }, { status: 404, message: '  ' }, { status: 404, message: ' . ' }, { status: 404, message: 7 }]) assert.equal(askFailure(ID, 'confirm', err), null, JSON.stringify(err));
  for (const id of [null, undefined, '', 'A1B2C3D4E5F60718', 'a1b2', 7]) assert.equal(askFailure(id, 'confirm', gone('that card timed out')), null, String(id));
  assert.equal(askFailure(ID, 'anything else', gone('that card timed out')).how, 'refuse');
  // The card hands it up from its one catch, and the chat keeps it until dismissed.
  const cardSrc = await readFile(new URL('../src/orbit/MachineAsk.jsx', import.meta.url), 'utf8');
  assert.match(cardSrc, /export function MachineAskCard\(\{ ask, approver, deviceId, elapsed, onLost, hold = false \}\) \{/);
  assert.match(cardSrc, /\} catch \(err\) \{\n\s*setError\(err\?\.status \? err\.message : faceIdError\(err\)\);\n(\s*\/\/[^\n]*\n)*\s*const lost = askFailure\(card\.id, how, err\);\n\s*if \(lost\) onLost\?\.\(lost\);\n\s*\} finally \{/);
  const chat = await readFile(new URL('../src/orbit/Chat.jsx', import.meta.url), 'utf8');
  assert.match(chat, /const \[askLost, setAskLost\] = useState\(null\);\n\s*const askLostText = askLostWords\(askLost, askShown \? machineAsk\.id : null\);/);
  assert.match(chat, /\{askLostText && \(\n\s*<section className="o-chat-card o-chat-card-expired" aria-label="An answer that came too late">\n\s*<div className="o-chat-card-expired-note">\n\s*<span role="alert">\{askLostText\}<\/span>\n\s*<button type="button" className="o-cbtn o-cbtn-small" onClick=\{\(\) => setAskLost\(null\)\}>Dismiss<\/button>/);
});

test('the server\'s own status in a start\'s first minutes: nothing opens for 30 s, and the first card says JarvisOS restarted', () => {
  let t = NOW;
  const devices = { list: () => [{ id: PHONE, name: 'iPhone', approver: true, revokedAt: null }, { id: PAD, name: 'iPad', approver: true, revokedAt: null }] };
  const asks = createMachineAsks({ stepUp: { has: id => id === PHONE }, devices, now: () => t, setTimer: () => {} });
  const open = () => asks.open({ kind: 'approver-on', device: { id: PAD, name: 'iPad' }, run: async () => ({ ok: true }) });
  assert.deepEqual([open().status, asks.view()], [429, null]);
  t += ASK_REFUSED_WAIT_MS;
  assert.equal(open().ok, true);
  t += 2e3;
  assert.equal(askCard(asks.view(), HOLDER).after, 'JarvisOS restarted on the Mac mini 32 s ago, so it no longer knows how the last card ended. Read this one with care, and refuse it unless it is what you just asked for.');
});

test('the server\'s own status after an ask was taken back: the next card, opened once the wait is over, carries the note for ten minutes', () => {
  // The asks of a server that started ten minutes ago: a start's own wait and note are over.
  let t = NOW - ASK_AFTER_NOTE_MS;
  const devices = { list: () => [{ id: PHONE, name: 'iPhone', approver: true, revokedAt: null }, { id: PAD, name: 'iPad', approver: true, revokedAt: null }] };
  const asks = createMachineAsks({ stepUp: { has: id => id === PHONE }, devices, now: () => t, setTimer: () => {} });
  t = NOW;
  const open = () => asks.open({ kind: 'approver-on', device: { id: PAD, name: 'iPad' }, run: async () => ({ ok: true }) });
  const first = open();
  assert.equal(asks.withdraw(first.id), true);
  assert.equal(asks.view(), null, 'the card is gone');
  t += ASK_REFUSED_WAIT_MS;
  const next = open();
  assert.equal(next.ok, true, next.error);
  t += 4e3;
  const view = asks.view();
  assert.deepEqual(view.after, { outcome: 'withdrawn', by: 'iPad', ago: ASK_REFUSED_WAIT_MS + 4e3 });
  assert.equal(askCard(view, HOLDER).after, 'The last card was taken back 34 s ago: iPad was revoked or lost its approver mark. Read this one with care, and refuse it unless it is what you just asked for.');
  // Cancelled at the Mac: the card after that one says so, and one opened ten minutes on says nothing.
  assert.equal(asks.cancel(next.id, next.ticket).ok, true);
  t += ASK_REFUSED_WAIT_MS;
  const third = open();
  assert.equal(third.ok, true, third.error);
  assert.match(askCard(asks.view(), HOLDER).after, /^The last card was cancelled at the Mac mini 30 s ago\. /);
  // The taking back is still said, apart: the cancel after it did not re-word it (Ultron's low on the ask hold, board 66782e2b).
  assert.deepEqual(asks.view().named, { outcome: 'withdrawn', by: 'iPad', ago: 2 * ASK_REFUSED_WAIT_MS + 4e3 });
  assert.equal(askCard(asks.view(), HOLDER).named, 'An earlier card was taken back 64 s ago: iPad was revoked or lost its approver mark.');
  assert.equal(asks.cancel(third.id, third.ticket).ok, true);
  t += ASK_AFTER_NOTE_MS;
  assert.equal(open().ok, true);
  assert.equal(asks.view().after, null);
  assert.equal(askCard(asks.view(), HOLDER).after, null);
  assert.deepEqual([asks.view().named, askCard(asks.view(), HOLDER).named], [null, null]);
});

// Board 880d0333: the page read its own approver mark only at load, so a phone given the
// mark kept its cards Deny-only until reloaded. It reads its record again when an ask ends.
test('an ask ends for the page when the next status has none, or another: the page then reads its own record again', () => {
  const st = id => ({ state: 'online', machineAsk: id === null ? null : { id, kind: 'approver-on' } });
  assert.equal(askId(st('a1')), 'a1');
  for (const s of [st(null), {}, null, undefined, 'x', { machineAsk: { id: '' } }, { machineAsk: { id: 3 } }, { machineAsk: 'a1' }]) assert.equal(askId(s), null, JSON.stringify(s));
  assert.equal(askEnded('a1', st(null)), true, 'gone');
  assert.equal(askEnded('a1', st('a2')), true, 'another in its place');
  assert.equal(askEnded('a1', st('a1')), false, 'the same ask');
  assert.equal(askEnded(null, st(null)), false, 'none before, none now');
  assert.equal(askEnded(null, st('a1')), false, 'one opens: nothing has changed yet');
  assert.equal(askEnded(undefined, st(null)), false);
});
