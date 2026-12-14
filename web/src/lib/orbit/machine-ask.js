// What waits for an approver's Face ID (server/lib/machine-asks.mjs; boards 14c24c04,
// 0a4fdfbb, 5cf02159): the card's words, from the typed fields every chat status carries
// as `machineAsk` ({ id, kind, check, left, device, deviceId, name, from, holders, after,
// named }).
//
// Two things can ask. The Mac mini's admin socket, which any program running there can
// reach: turning a device into an approver, making the code for a Shortcut key, or
// taking the approver mark from the last device with Face ID. And a paired device's
// page (`from` names it): a new or replacement Face ID passkey once a device has one,
// or the revoke of the last device with Face ID. Each happens only when a device that
// holds a Face ID passkey (`holders`) confirms it here.
//
// A card is answered by a thumb, so it must not change under one (Ultron's 12-09 M1: a
// refusal needs no Face ID, and a program holding an approver device's cookie could
// refuse the real card and ask for something of its own). The server opens nothing for
// 30 s after a refusal, a taking back, a cancel or its own restart, and says on the next
// card how the last one ended (`after`; a timeout is said too), and of the last refusal
// or taking back apart from that (`named`), so no later end re-words it; the page draws each ask
// as a new card (keyed by the ask's id, Chat.jsx) whose Confirm waits ASK_ARM_MS before
// it can be tapped. An answer that comes after its card ended is said in the chat.
// Checked by web/test/orbit-machine-ask.test.js.

const ID = /^[a-f0-9]{16}$/;
const SHORT_ID = /^[a-f0-9]{6}$/;
const CHECK = /^[A-Z]{4}$/;
// A name as the card shows it: one line, never empty.
const shown = (v, fallback) => (typeof v === 'string' && v.trim() ? v.trim() : fallback);

// How long is left, in words that only get shorter; null once nothing is.
export function askLeft(ms) {
  const s = Math.ceil(ms / 1000);
  if (!(s > 0)) return null;
  return s > 60 ? `${Math.ceil(s / 60)} minutes left` : `${s} s left`;
}

// When this page got a status's ask, on this device's own clock: `left` is the
// server's count of what remained as it made the status, so the card counts down from
// the moment the status arrived and never compares this device's clock with the
// server's. A status is a new object each time, so a later one starts the count again
// from its own `left`. `prev` is the last answer ({ ask, at }), or null.
export function noteAsk(prev, ask, at) {
  if (ask === null || typeof ask !== 'object') return null;
  return prev && prev.ask === ask ? prev : { ask, at };
}

// The id of a status's ask, or null; and whether a status ends the ask the page last
// saw (`prevId`, or null): gone, or another in its place. An ask's end may have changed
// this device's own marks (the approver mark set or taken off, a passkey confirmed),
// which the page reads only with /api/chat/status, so it reads them again then (board
// 880d0333: a phone given the mark kept showing Deny alone until it was reloaded).
export const askId = status => {
  const a = status !== null && typeof status === 'object' ? status.machineAsk : null;
  return a !== null && typeof a === 'object' && typeof a.id === 'string' && a.id ? a.id : null;
};
export const askEnded = (prevId, status) => typeof prevId === 'string' && askId(status) !== prevId;

// How long a card must have been on this page before its Confirm can be tapped: a tap
// on its way to the card before it lands on nothing.
export const ASK_ARM_MS = 2500;

// How the card before this one ended, in words, when the status says it (`after`:
// { outcome, by, ago }); null otherwise. `ago` is the server's own count as it made the
// status, said roughly: seconds up to a minute and a half, then minutes. The outcomes
// are the ends no Face ID made (the server's NOTED_AFTER): a refusal, a taking back, a
// cancel at the Mac mini (which a signal from any program there brings about), a
// timeout, and the server's own restart, which forgets how the card before it ended.
const CARE = 'Read this one with care, and refuse it unless it is what you just asked for.';
const care = `r${CARE.slice(1)}`;
const agoWords = ms => (ms < 90e3 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${Math.round(ms / 60e3)} minutes`);
export function askAfterWords(after) {
  if (after === null || typeof after !== 'object' || !Number.isFinite(after.ago) || after.ago < 0) return null;
  const ago = agoWords(after.ago);
  if (after.outcome === 'refused') return `The last card was refused on ${shown(after.by, 'an approver device')} ${ago} ago. If you did not refuse it, something else did: ${care}`;
  if (after.outcome === 'withdrawn') return `The last card was taken back ${ago} ago: ${shown(after.by, 'its device')} was revoked or lost its approver mark. ${CARE}`;
  if (after.outcome === 'cancelled') return `The last card was cancelled at the Mac mini ${ago} ago. If you did not cancel it there (Ctrl-C in its terminal), something else did: ${care}`;
  if (after.outcome === 'expired') return `The last card timed out unanswered ${ago} ago. If you did not ask for that one, something else did: ${care}`;
  if (after.outcome === 'restarted') return `JarvisOS restarted on the Mac mini ${ago} ago, so it no longer knows how the last card ended. ${CARE}`;
  return null;
}

// The last refusal or taking back, when another end came after it (`named`, the same
// fields; the server's NAMED_ENDS): a cancel, a restart or a card that Face ID answered
// in between used to re-word or clear a refusal's note (Ultron's low on the ask hold, board 66782e2b). Said beside
// `after`'s words, for an ask opened within ten minutes of it; null otherwise. Shorter
// than `after`'s: the card is read on a phone, and what to do is said once already.
export function askNamedWords(named) {
  if (named === null || typeof named !== 'object' || !Number.isFinite(named.ago) || named.ago < 0) return null;
  const ago = agoWords(named.ago);
  if (named.outcome === 'refused') return `An earlier card was refused on ${shown(named.by, 'an approver device')} ${ago} ago. If you did not refuse it, something else did: read this one with care.`;
  if (named.outcome === 'withdrawn') return `An earlier card was taken back ${ago} ago: ${shown(named.by, 'its device')} was revoked or lost its approver mark.`;
  return null;
}

// An answer that reached the server after its card had ended: a Confirm that was at Face
// ID while another device refused the card, say. By then the status has taken the card
// off this page, and the card's own error line with it, so the answer used to fail with
// nothing said (Ultron's 12-09 low). The card hands the server's refusal up to the chat
// (`askFailure`), which says it while no card of that id is on the page (`askLostWords`).
// Only the two refusals that mean the card is over: 404, whose words say how it ended
// ("that card was refused on iPad"), 409 (Face ID passed, but it could not be done), and
// 507 (Face ID passed, and it holds for this run only: its file could not be written;
// board 70cb9658). Any other refusal leaves the card where it is, with the error on it.
export function askFailure(id, how, err) {
  if (!ID.test(String(id ?? '')) || (err?.status !== 404 && err?.status !== 409 && err?.status !== 507)) return null;
  // Said as one sentence with its own full stop, so the server's is dropped.
  const text = shown(err.message, '').replace(/[.\s]+$/, '');
  if (!text) return null;
  return { id, late: err.status === 404, how: how === 'confirm' ? 'confirm' : 'refuse', text };
}
// The chat's line for it, or null: nothing failed, or that card is still on the page
// (`shownId`) and says so itself.
export function askLostWords(failure, shownId = null) {
  if (failure === null || typeof failure !== 'object' || failure.id === shownId) return null;
  if (!failure.late) return `${failure.text[0].toUpperCase()}${failure.text.slice(1)}.`;
  return `Your ${failure.how === 'confirm' ? 'Confirm' : 'Refuse'} came too late: ${failure.text}.`;
}

// The devices that can confirm, as the status lists them: [{ id, name }], anything else dropped.
const holdersOf = ask => (Array.isArray(ask.holders) ? ask.holders.filter(h => h !== null && typeof h === 'object' && ID.test(String(h.id ?? ''))).map(h => ({ id: h.id, name: shown(h.name, 'a device') })) : []);
// "iPhone", "iPhone or iPad", "iPhone, iPad or Mac".
export function orList(names) {
  if (names.length === 0) return 'an approver device with Face ID';
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} or ${names.at(-1)}`;
}

const LAST = 'It is the last device with Face ID set up. After this nothing could confirm a Stop, a Jarvis restart or a card like this one, and the Mac mini alone could make approvers again.';
// What each kind asks: `title`, `detail`. `device` is the device it is about, `asker` the
// paired device whose page asked.
const WORDS = {
  'approver-on': ({ device }) => ({
    title: `Let “${device}” allow permissions?`,
    detail: `The Mac mini was asked (bin/chat-pair approver) to mark ${device} as an approver: it could then answer Jarvis's permission requests with Allow, and set up Face ID for stops and restarts.`
  }),
  'shortcut-code': ({ name }) => ({
    title: `Make a code for the Shortcut key “${name}”?`,
    detail: `The Mac mini was asked (bin/chat-pair shortcut-code) for the one-time code of a new Shortcut key. Whoever enters that code gets a key that sends messages to Jarvis as you.`
  }),
  'approver-off': ({ device }) => ({
    title: `Take the approver mark and Face ID from “${device}”?`,
    detail: `The Mac mini was asked (bin/chat-pair approver, off) to take the approver mark from ${device}; its Face ID passkey goes with the mark. ${LAST}`
  }),
  revoke: ({ device, asker }) => ({
    title: `Revoke “${device}”?`,
    detail: `${asker} asked (Chat settings, Revoke) to revoke ${device}; its Face ID passkey goes with it. ${LAST}`
  }),
  'passkey-new': ({ device }) => ({
    title: `Let “${device}” set up Face ID?`,
    detail: `${device} made a Face ID passkey (its Stop or Restart Jarvis sheet). Once confirmed, ${device} can stop runs, restart Jarvis and confirm cards like this one.`
  }),
  'passkey-replace': ({ device }) => ({
    title: `Replace the Face ID passkey of “${device}”?`,
    detail: `${device} made a new Face ID passkey in place of the one it has. Once confirmed, the old one stops working and the new one stops runs, restarts Jarvis and confirms cards like this one.`
  })
};
// The kinds a paired device's page opens; the rest come from the Mac mini's admin socket.
const PAGE_KINDS = new Set(['revoke', 'passkey-new', 'passkey-replace']);

export const ASK_CHECK_WORDS = 'Confirm only if you just ran that command yourself and the terminal shows the same check word. If not, refuse: something else on the Mac mini asked.';
export const askCheckWordsFrom = asker => `Confirm only if you just did that yourself on ${asker} and it shows the same check word. If not, refuse.`;
// After the answer, for a moment, before the server's next status takes the card away.
export const ASK_DONE_WORDS = Object.freeze({ confirm: 'Confirmed. The terminal has the result.', refuse: 'Refused. Nothing was done.' });
export const ASK_DONE_WORDS_PAGE = Object.freeze({ confirm: 'Confirmed.', refuse: 'Refused. Nothing was done.' });

// The card for a status's ask, or null: no ask, one this page can't read, or one whose
// time has run out. `elapsed` is the ms since this page got that status (noteAsk);
// `approver` is whether this device is marked approver and `deviceId` its own id (the
// status route's `device`). Confirm is offered only on a device that holds a Face ID
// passkey (the status's `holders`): an approver without one could only fail at Face ID
// (Ultron's 12-08 L8). Any approver may refuse.
export function askCard(ask, { elapsed = 0, approver = false, deviceId = null } = {}) {
  if (ask === null || typeof ask !== 'object') return null;
  if (!ID.test(String(ask.id ?? '')) || !CHECK.test(String(ask.check ?? '')) || !Number.isFinite(ask.left)) return null;
  // A tick that is a moment behind the status's arrival is no time gained.
  const left = askLeft(ask.left - Math.max(0, Number.isFinite(elapsed) ? elapsed : 0));
  if (left === null) return null;
  if (!Object.hasOwn(WORDS, ask.kind)) return null;
  const fromPage = PAGE_KINDS.has(ask.kind);
  const asker = fromPage ? shown(ask.from, 'A paired device') : null;
  const device = shown(ask.device, 'a device');
  const { title, detail } = WORDS[ask.kind]({ device, name: shown(ask.name, 'unnamed'), asker });
  const holders = holdersOf(ask);
  const isApprover = approver === true;
  // A server from before 2026-12-09 lists no holders: then any approver may try, as the
  // card always let it, and the server's Face ID check decides. (The page and the server
  // go live moments apart, in either order.)
  const listed = Array.isArray(ask.holders);
  const canConfirm = isApprover && (!listed || (typeof deviceId === 'string' && holders.some(h => h.id === deviceId)));
  const where = orList(holders.map(h => h.name));
  return {
    id: ask.id, kind: ask.kind, title, detail, check: ask.check, left,
    heading: fromPage ? `${asker} asks` : 'The Mac mini asks',
    // The device it is about, with its id's first 6 characters when the status has them:
    // two devices of one name are told apart (`bin/chat-pair --devices` lists the ids).
    subject: typeof ask.device === 'string' && ask.device.trim() ? `${device}${typeof ask.deviceId === 'string' && SHORT_ID.test(ask.deviceId) ? ` (id ${ask.deviceId}…)` : ''}` : null,
    checkLabel: fromPage ? `Check word (${asker} shows the same)` : 'Check word (the terminal shows the same)',
    checkWords: fromPage ? askCheckWordsFrom(asker) : ASK_CHECK_WORDS,
    doneWords: fromPage ? ASK_DONE_WORDS_PAGE : ASK_DONE_WORDS,
    canConfirm, canRefuse: isApprover,
    // How the card before this one ended, when no Face ID ended it and that was not long ago.
    after: askAfterWords(ask.after ?? null),
    // And the last refusal or taking back before that, when the status says it apart.
    named: askNamedWords(ask.named ?? null),
    // Said on a device that can't confirm, in place of the Confirm button.
    why: canConfirm ? null
      : isApprover ? `This device has no Face ID set up, so it can refuse this but not confirm it. To confirm, open JarvisOS on ${where}.`
        : `Only an approver device with Face ID can confirm or refuse this. Open JarvisOS on ${where}.`
  };
}

// The pairing screen's "how to approve this code". The Mac mini approves only the first
// device (`first` true: nothing is paired yet); a later one is approved from a device
// already paired, and the Mac refuses its code. `first` comes with the code; after a
// reload it is unknown (null) and both ways are said. `command` is whether to show the
// bin/chat-pair line after the words.
export function pairHow(first) {
  if (first === true) return { text: 'Nothing is paired yet, so this first device is approved at the Mac mini. In its terminal run', command: true };
  if (first === false) return { text: 'Approve it from a device that is already paired: in its Chat tab open the menu, then Settings, then Approve another device, and enter this code.', command: false };
  return { text: 'Approve it from a device that is already paired (its Chat tab, the menu, Settings, Approve another device). Only the very first device is approved at the Mac mini instead, with', command: true };
}

// A revoke the server only asked for (202, `pending: true`): the last device with Face
// ID is revoked with its own Face ID. The Settings sheet's words, and the check word
// its card shows; null when the answer is a plain revoke.
export function revokeAsked(answer) {
  if (answer === null || typeof answer !== 'object' || answer.pending !== true) return null;
  const note = askedNote(answer);
  const name = shown(answer.device?.name, 'That device');
  return {
    text: `${name} is the last device with Face ID set up, so it is not revoked yet. Confirm the card in the Chat tab on ${note?.where ?? 'that device'} with Face ID, within 5 minutes. The card shows this check word:`,
    check: note?.check ?? null
  };
}

// A Face ID set-up or a revoke that the server only asked for (its answer carries
// `ask: { check, confirmOn }`): the words for the page that asked, or null when the
// answer is not one. The card itself is in every paired device's Chat tab.
export function askedNote(answer) {
  const a = answer?.ask;
  if (a === null || typeof a !== 'object' || !CHECK.test(String(a.check ?? ''))) return null;
  const names = Array.isArray(a.confirmOn) ? a.confirmOn.filter(n => typeof n === 'string' && n.trim()).map(n => n.trim()) : [];
  return { check: a.check, where: orList(names) };
}
