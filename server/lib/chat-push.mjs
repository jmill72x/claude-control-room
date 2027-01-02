// When the chat pushes to a paired device, and what it says (jarvis-os-chat-spec.md,
// §3). Three generic lines and a limit warning, never a message's text or a tool's name:
//
// - "New message": a chat message from the lead, to each device that has had no
//   stream open in the last 10 s. A device whose stream closed under 10 s ago is
//   checked again when the 10 s are up, and pushed only if no stream opened since
//   the message. At most one per device a minute while it stays away.
//   With `chatWords` (lib/ask-push.mjs) it says "Asks you: three choices wait in Chat" when that
//   message has answer buttons as the push is made: one of five fixed lines by their number
//   (isAskPush), else "New message". So that a plain message just before it doesn't swallow a
//   question, one such push goes inside a minute that a "New message" began, and begins one of its own.
//   When that message is the list of builds that are ready to land (lib/landing-push.mjs), the push says
//   "3 builds are ready to land", "One answer lands them": the number and fixed words. The same minute as
//   a question's; a tag and a Topic of its own, so that no later "New message" takes the place of a list
//   a phone has not had yet; and a tap opens the Chat at the list.
// - "Jarvis needs an approval": a permission request, to every device, urgent. At
//   most one per device each 15 s: a request inside that window is held, and pushed
//   at its end only if a request is still open then (a burst of requests is one
//   push). One the send queue drops (below) starts no window and is held the same
//   way, tried again every 15 s while a request is open, so a request left open
//   is announced as soon as the queue has room.
//   With `cardWords` (lib/card-line.mjs; NEXT §187) the body says what the open card is
//   instead: fixed words, a roster name and a time of day ("Only reads. It refuses itself
//   at 1:51 pm."), never a word of the command or its description; a body not in that
//   shape (isCardPush) goes as "Jarvis needs an approval". So that it can say the kind, a
//   new Bash card's push waits for the hook's exact text: until the card is drawn again
//   with it, and never past `cardWords.wait(card)` (2 s from the relay at most).
//   With `front` (lib/front.mjs; NEXT §193; off unless its row in Switches is on) the push goes
//   to the device in use, and to the others a minute later at most, if the card is still open.
//   Its notification's tag names the cards it tells of by a hash each (lib/card-notices.mjs), and so
//   does the reminder's and an approval's re-send's: a page clears it once they are all over.
//   A card brought back by a restart never waits. The reminder below goes the same way when no
//   card it tells of has waited before. No other push here ever waits.
// - An approval reminder (lib/approval-wait.mjs; board e7427be1): "Jarvis has waited 10
//   min on an approval card. Answer it in ...", to every device at once, urgent, looking
//   or not, when a card of the lead's has waited 10 minutes, then each 30 (at most six,
//   held in quiet hours). Its body is the one other that is not a fixed line: a roster
//   name and whole minutes in one fixed shape (isReminderPush), never a tool's name; a
//   body not in that shape is not sent. A tap opens the Chat. The same Topic and tag as
//   the approval push, so a newer one takes an older one's place.
//   An approval push, its reminder and a limit warning are kept ALERT_TTL_S for a phone that
//   is away (ttlFor): with Discord switched off they stand in for an alert's device copy.
//   The service knows which cards its approval pushes told a counted device of (cardLanded),
//   card by card, for data/approval-waits.json's `pushed` (lib/approval-wait.mjs).
// - "Jarvis is offline": once, after 5 minutes without the channel's heartbeat;
//   once more only after it has come back. With the line that brings him back (the
//   page's Restart Jarvis, or the run sheet's command): fixed words too.
//
// - A limit warning (lib/limit-warnings.mjs; the notifier calls limitWarning): a line
//   such as "Claude session at 80%, resets 5:30 pm", to every device at once, urgent,
//   looking or not, at any hour. The one push whose body is not a fixed line: it is
//   the usage panel's own numbers in a fixed shape (WARNING_BODY), and a body that is
//   not in that shape is not sent. A tap opens the Overview. Titled "Control Room".
//   The same route carries the full line ("Jarvis is at the session limit until 5:30
//   pm", FULL_BODY) and the fixed back line ("Jarvis is back under the limit",
//   BACK_TEXT): isLimitPush is the check, and nothing else passes it.
//   So does the fixed line that the usage readings have stopped (NOT_READ_TEXT; board
//   4a8037e0), under a Topic of its own: it must not take the place of a limit warning
//   that a phone has not had yet, nor a warning its.
// - A re-send (lib/repush.mjs; board a75fa56b; off unless config's `repush.enabled`): one
//   of three fixed lines (REPUSH_BODIES) for an approval card, a chat message or a local
//   alert that no device has opened, to every device at once. Never the first push's
//   words: an alert's re-send is titled "Local alert" and carries none of its text. An
//   approval's is urgent under the approval's Topic; a chat's is normal and an alert's as
//   its entry says, each under a Topic of its own (REPUSH_TOPICS: re-sends replace each
//   other at the push service, never another push). A tap goes where the first push's did. The service tells
//   `onPushed` of each approval, reminder and chat push that reached a device, which is
//   what the re-sends are counted from.
// - A local alert (lib/local-alerts.mjs; the ingest socket's local-alert route calls
//   localAlert): "Local alert: " and a script's own title, its body, already cleaned and bounded there, to
//   every device at once, looking or not, at any hour; urgent unless its severity is
//   "info". No Topic, so two alerts never replace each other at the push service, and
//   kept there ALERT_TTL_S for a phone that is away. The body is cut to fit one record
//   (ALERT_PAYLOAD_MAX). A tap opens the Overview, where the strip and Needs you hold it.
// - A project's alert (lib/project-alerts.mjs; board 30c7d80c; the ingest socket's
//   project-alert route calls projectAlert): "<agent's name>: <title>", both checked there,
//   and one of two fixed lines (PROJECT_BODIES), to every device at once, looking or not,
//   at any hour; urgent unless its severity is "info". No Topic, and a notification tag of
//   its own for each alert, so one never replaces another; kept ALERT_TTL_S. A tap opens
//   the Feed, which has the text.
// - A reminder (lib/reminders.mjs; board 54b42be4; it calls remind): "A reminder you set", and
//   for a late one when it was due (WAS_DUE), never the item it is about, titled "JarvisOS". To
//   every device at once, looking or not, at the time the owner chose, nights too, urgent, or
//   with `only` to the ones that missed it. No Topic, and a tag of its own for each reminder, so
//   it takes no other push's place; kept ALERT_TTL_S. A tap opens Needs you at the item, by the
//   tag's hash, which says nothing of it. It goes once: it is no kind of the re-sends' and tells
//   `onPushed` nothing, so it neither starts one nor moves another's.
// - The end of something he set a bell on (lib/tell-when.mjs; NEXT §199; it calls bell): one of its
//   fixed lines (isBellPush), with a roster name and a length of time at most, titled "JarvisOS",
//   to every device at once, looking or not; never from 23:00 to 07:00 (its own rule). Normal
//   urgency, no Topic, and a tag of its own for each, so it takes no other push's place; no badge;
//   kept ALERT_TTL_S. A tap opens the Overview, or for a board item that item: its id is in the
//   address, inside the encrypted push, and in nothing that is shown. It goes once and tells
//   `onPushed` nothing.
// - Something that has waited a day (lib/waited.mjs; NEXT §201; it calls waited): one of its fixed
//   lines with a count (isWaitedPush), titled "JarvisOS", to every device at once, at most once a
//   day and only from 08:00 to 21:00 (its own rule). Normal urgency, no Topic, one tag, so a later
//   one takes an unread one's place; no badge; kept ALERT_TTL_S. A tap opens the Overview. It goes
//   once and tells `onPushed` nothing.
// - The question of the day (lib/story-question.mjs; board 4ecc6e0d; it calls question): "Today's
//   question" and nothing of it, titled "JarvisOS", to every device at once, at the time the owner
//   picked, or with `only` to the ones that missed it. Urgent, under a Topic and a tag of its own,
//   so one never stands beside yesterday's, and kept no longer than until the evening (`left`). A
//   tap opens the card. It goes once and tells `onPushed` nothing.
// - "Check this iPhone" (lib/device-checks.mjs; it calls checkPush): one test notification to the
//   one device that asked for it by a tap, in fixed words (CHECK_BODY), titled "JarvisOS". Urgent,
//   since he waits for it on the page, and kept only CHECK_TTL_S. No Topic, and a tag of its own
//   for each, so it takes no other push's place; no badge. A tap opens the check where it stands,
//   at an address no other push has. It tells `onPushed` nothing and counts as no alert that
//   landed: it can't stand in for one.
// - A card that is about to come (lib/coming.mjs; NEXT §203; it calls coming): one fixed line
//   (COMING_WORDS), titled "JarvisOS", to every device at once, looking or not, about two minutes
//   before the time it was told; never from 23:00 to 07:00, and none while a device is in his hand
//   (its own rules). Urgent, no Topic, and a tag of the bell's form, so web/public/sw.js opens the
//   Overview for it and adds no badge; kept only until the card is due (`left`, in seconds). It goes
//   once, tells `onPushed` nothing and counts as no alert that landed.
// - Few builds are ready to start (lib/ready.mjs; NEXT §207; it calls ready): one of two fixed lines
//   by the count (lowWords), titled "JarvisOS", to every device, its own rules for when. Not urgent,
//   no Topic, a tag of the bell's form, so a tap opens the Overview with no badge. It tells
//   `onPushed` nothing and counts as no alert that landed.
// - The board write token's removal (lib/board-token-push.mjs; board a56680f6; it calls
//   boardTokenOff): its fixed words alone (BOARD_OFF_WORDS), to every device at once,
//   urgent, looking or not, at any hour, titled "JarvisOS". No Topic, and kept there
//   ALERT_TTL_S like a local alert. A tap opens the Overview (the strip's Board token chip).
//   Its file replaced or written (board 53607d86, L6; boardTokenChanged) goes the same
//   way, with BOARD_CHANGED_WORDS.
// - An alert's device copy (board e5157761, Retire Discord Phase 1, Ultron's 12-15 M5;
//   notify.mjs, sendAlert's device leg, which calls alertCopy): when the Discord switch is
//   on (lib/discord-switch.mjs) or the poster kept a post in the feed instead of sending
//   it, the server's own alert goes to every device at once, looking or not, at any hour,
//   in the fixed words ntfy gets (lib/ntfy-note.mjs, ntfyNote: its known title, then
//   "details are in JarvisOS."), never the alert's own text, titled "JarvisOS". Urgent
//   unless its ntfy priority is low or min. No Topic, kept ALERT_TTL_S, like a local
//   alert. A tap opens the Feed tab, where the poster kept the whole text: at that post when it
//   is known which (`post`, its id alone: lib/feed-post.mjs), as a project's alert does.
//
// `notice`s (the channel's restart line), verdicts, edits and the owner's own
// messages never push. A subscription the push service calls gone (404 or 410) is
// deleted; a 403 (the key or the JWT refused) is an alert, at most one per window. A
// push the service refuses is logged with its status and the service's own reason
// (`failed (400 BadWebPushTopic)`), when it gave one.
// At most 4 sends are in flight at once; the rest wait in a queue of at most 16,
// past which a push is dropped with a log line. A dropped push starts none of the
// windows above, so the next message or request pushes as if it never happened.
import { sendPush, vapidKeys, PUSH_TTL_S } from './webpush.mjs';
import { readStoredKey, runSecurity, keychainReadable, LOGIN_KEYCHAIN } from './vapid-store.mjs';
import { isLimitPush, NOT_READ_TEXT } from './limit-warnings.mjs';
import { RECOVER_LINE } from './recover-command.mjs';
import { isReminderPush, cardId } from './approval-wait.mjs';
import { isCardPush } from './card-line.mjs';
import { isAskPush } from './ask-push.mjs';
import { isLandingPush, landingTag, landingTitle, landingWords } from './landing-push.mjs';
import { cardTag, CARD_TAG, PLAIN_TAG } from './card-notices.mjs';
import { REPUSH_BODIES } from './repush.mjs';
import { BOARD_OFF_WORDS, BOARD_CHANGED_WORDS } from './board-token-push.mjs';
import { ntfyNote, NTFY_HEADER_TITLE } from './ntfy-note.mjs';
import { REMIND_WORDS, REMIND_TAG, WAS_DUE } from './reminders.mjs';
import { BELL_TAG, FALLBACK_WORDS, isBellPush } from './tell-when.mjs';
import { WAITED_TAG, WAITED_FALLBACK, isWaitedPush } from './waited.mjs';
import { OPAQUE_ID } from './opaque-id.mjs';
import { STORY_WORDS, STORY_TAG } from './story-question.mjs';
import { createCardHold } from './front.mjs';
import { COMING_WORDS } from './coming.mjs';
import { lowWords } from './ready.mjs';
import { goesQuiet, silenced } from './quiet-night.mjs';
import { PI_MESSAGES, PI_TAG } from './pi-words.mjs';
import { feedAt } from './feed-post.mjs';

export const CHAT_QUIET_MS = 10e3;
export const CHAT_REPEAT_MS = 60e3;
export const APPROVAL_REPEAT_MS = 15e3;
// A card with the night's shorter limit (lib/night-card.mjs) rings a device at most this often, however
// many come; any other card rings as if there were none.
export const SHORT_REPEAT_MS = 3600e3;
// How long after the time it refuses itself such a card still counts as short. If no word of the refusal has
// come by then, none may come (the channel died, say), and its prompt may still wait: it is a card like
// any other from there on, with its reminders.
export const SHORT_OVER_MS = 120e3;
// The longest an approval push ever waits for a card's exact text, whatever `cardWords.wait` says.
export const CARD_TEXT_MAX_MS = 2000;
// How many cards `cardLanded` remembers; far more than can be open at once.
export const LANDED_MAX = 500;
export const SEND_CONCURRENCY = 4;
export const SEND_QUEUE_MAX = 16;
export const OFFLINE_AFTER_MS = 5 * 60e3;
export const OFFLINE_CHECK_MS = 30e3;
// "Jarvis is offline" carries the one line that brings him back (lib/recover-command.mjs;
// board 98a30b15): every Jarvis-down push does.
export const BODIES = Object.freeze({ chat: 'New message', approval: 'Jarvis needs an approval', offline: `Jarvis is offline. ${RECOVER_LINE}` });
// A local alert: how long the push service keeps it for a device that is away, the
// most its JSON may take (one record is 4,096 bytes less the tag and the delimiter),
// and the words for an empty title or body.
export const ALERT_TTL_S = 6 * 3600;
export const ALERT_PAYLOAD_MAX = 3072;
// How long the push service keeps each push for a device that is away: ALERT_TTL_S for an
// alert, and for every push that can stand in for an alert's device copy while Discord is
// switched off (lib/alert-covered.mjs, collectors/notifier.mjs: an approval and a limit
// warning; Ultron's 12-21 M1), or the alert skipped for it would have outlived it. A push
// that shares such a push's Topic replaces an undelivered one, so it is kept as long too:
// the reminder and an approval's re-send. The rest get the hour (lib/webpush.mjs).
const KEPT_KINDS = new Set(['alert', 'alert-copy', 'project', 'token-off', 'token-changed', 'approval', 'reminder', 'limit', 'remind', 'bell', 'waited']);
// The device check's own (above): its words, its tag, and how long it is kept.
export const CHECK_BODY = 'A test. Tap it to go on with the check.';
export const CHECK_TAG = /^jos-check-([0-9a-f]{16})$/;
export const CHECK_TTL_S = 120;
export const ttlFor = (kind, body = null) => (kind === 'check' ? CHECK_TTL_S : kind === 'coming' ? Math.max(30, Math.min(CHECK_TTL_S, Number.isFinite(body?.left) ? Math.floor(body.left) : 30)) : kind === 'question' ? Math.max(60, Math.min(ALERT_TTL_S, Number.isFinite(body?.left) ? Math.floor(body.left) : 60)) : KEPT_KINDS.has(kind) || (kind === 'repush' && body?.item === 'approval') ? ALERT_TTL_S : PUSH_TTL_S);
// A project alert's second line, by whether the Feed has its whole text (`feed`).
export const PROJECT_BODIES = Object.freeze({ feed: 'Details are in the Feed tab in JarvisOS.', partial: 'Its details are not all in the Feed. Ask Jarvis for the rest.' });
// Its notification tag: this and 16 hex digits (lib/project-alerts.mjs), as web/public/sw.js
// reads it. The declarative push (iOS 18.4+) takes the same field.
export const PROJECT_TAG = /^jos-project-[0-9a-f]{16}$/;
// Every local alert's notification title starts with this fixed marker (Ultron's L1), so
// a script's words can never pass for one of the server's own lines ("Jarvis needs an
// approval"); sw.js keys its tag on it too.
export const ALERT_TITLE_PREFIX = 'Local alert: ';
export const ALERT_FALLBACK_TITLE = 'Local alert';
export const ALERT_FALLBACK_BODY = 'Open JarvisOS for the details.';
const ELLIPSIS = String.fromCodePoint(0x2026);
// Each push's Topic (RFC 8030: a newer push replaces an undelivered one with the same
// Topic). Every Topic's length is a multiple of 4 (board a75fa56b, Ultron's 12-15 S1 and
// L6): the limit warning's was `jos-limit`, 9 characters, and Apple's push service
// answered 400 to every push that carried it (so no limit warning reached a device until
// it was renamed), while the 8- and 12-character Topics went through. The suspected
// cause is that Apple decodes the Topic as base64, where a length of 4n+1 is no length
// at all. That is a reading of the pattern, not Apple's word: the log kept only the
// status (a refusal now logs the service's reason too, send below). A multiple of 4 is
// right under either reading. A test holds every Topic here to that, to the base64url
// letters and to 32 characters.
// `landings`: a chat push that is the list of builds (isLandingPush); a newer list replaces an older one's.
export const TOPICS = Object.freeze({ chat: 'jos-chat', landings: 'jos-landings', approval: 'jos-approval', reminder: 'jos-approval', offline: 'jos-chat', limit: 'jos-at-limit', question: 'jos-question', 'not-read': 'jos-no-usage' });
// A re-send's Topic, by the item it is for (lib/repush.mjs). The chat's and the alert's
// are their own (Ultron's 12-15 M2): under `jos-chat` a re-send would have replaced an
// undelivered "Jarvis is offline", which shares it. An approval's re-send says what the
// approval push and its reminder say, so it shares theirs.
export const REPUSH_TOPICS = Object.freeze({ approval: 'jos-approval', chat: 'jos-chat-re-send', alert: 'jos-re-alert' });
// What a limit warning says when its body is not in the fixed shape (payloadFor is
// exported; limitWarning refuses such a body before it gets here).
export const LIMIT_FALLBACK = 'Claude limit warning';
// An origin a tap may go to: https, a DNS name (lowercase, as URL writes it) and an
// optional port; nothing after it. The last label starts with a letter, so an IPv4
// literal is no DNS name. The routes store only the Serve name's origin.
const NAV_ORIGIN = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?\.)*[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?(?::\d{1,5})?$/;
const MAILTO = /^mailto:[^\s@<>()"',;:]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

// Config's `push` block: `subject` must be a mailto: address (Apple refuses a
// localhost one). Anything else keeps push off, with a problem line to log.
export function readPushConfig(config) {
  const push = config?.push;
  if (push === undefined || push === null) return { subject: null, problems: [] };
  if (typeof push !== 'object' || Array.isArray(push)) return { subject: null, problems: ['push must be an object; notifications stay off'] };
  const subject = typeof push.subject === 'string' ? push.subject.trim() : '';
  if (!MAILTO.test(subject)) return { subject: null, problems: ['push.subject must be a mailto: address; notifications stay off'] };
  return { subject, problems: [] };
}

// Config's `push.countedDevices` (board 9d5a7f83): the id of the owner's phone, as
// `bin/chat-pair --devices` lists it, and never his iPad's: any one counted device is enough,
// so an iPad at home would hold back the ntfy meant for the phone. Every paired device gets
// every push; these alone count where another program asks whether the owner was reached (a
// project alert's answer, and `pushed` in data/approval-waits.json). An iPhone can also be
// counted from its own page ("Count this iPhone", lib/backup-routes.mjs), which marks its row
// in the device list (lib/chat-devices.mjs, setCounted); server.mjs counts both. A device
// paired again is counted by neither (it has a new id): with none counted, the asker uses its
// own way too.
const DEVICE_ID = /^[0-9a-f]{16}$/;
export function readCountedDevices(config) {
  const raw = config?.push?.countedDevices;
  if (raw === undefined || raw === null) return { ids: [], problems: [] };
  if (!Array.isArray(raw)) return { ids: [], problems: ['push.countedDevices must be a list of device ids; no device is counted'] };
  const ids = [...new Set(raw.filter(id => typeof id === 'string' && DEVICE_ID.test(id)))];
  const bad = raw.filter(id => typeof id !== 'string' || !DEVICE_ID.test(id)).length;
  return { ids, problems: bad > 0 ? [`push.countedDevices: ${bad} of its entries ${bad === 1 ? 'is' : 'are'} not a device id (16 lower-case hex digits) and ${bad === 1 ? 'is' : 'are'} left out`] : [] };
}

// The VAPID private key from the login Keychain (service claude-control-room,
// account vapid-private-key; bin/vapid-keygen puts it there), named by its file
// and read into memory by lib/vapid-store.mjs under the service's own user. Null
// when the item is missing (security's exit 44, with the keychain file there to read:
// keychainReadable); any other failure throws, so the log says the Keychain could not
// be read rather than that no key exists. Never logged.
export async function readVapidKey({ run = runSecurity, keychain = LOGIN_KEYCHAIN, readable = keychainReadable } = {}) {
  return readStoredKey({ run, keychain, readable });
}

// The VAPID keys and subject push sends with, or null with the reason to log.
export async function loadVapid({ config, read = readVapidKey } = {}) {
  const settings = readPushConfig(config);
  if (!settings.subject) return { vapid: null, problems: settings.problems.length ? settings.problems : ['no push.subject in config; notifications stay off'] };
  let priv;
  try { priv = await read(); } catch (err) { return { vapid: null, problems: [`the Keychain could not be read (${String(err?.message ?? err)}); notifications stay off`] }; }
  if (!priv) return { vapid: null, problems: ['no VAPID key in the Keychain (run bin/vapid-keygen); notifications stay off'] };
  try {
    return { vapid: { ...vapidKeys(priv), subject: settings.subject }, problems: [] };
  } catch {
    return { vapid: null, problems: ['the Keychain\'s VAPID key is not a P-256 private key; notifications stay off'] };
  }
}

// A local alert's message: its title and body, the body cut (by code points, with an
// ellipsis) until the JSON fits ALERT_PAYLOAD_MAX bytes. No badge: it counts chat messages.
// `tail` (the server's own fixed words, such as a "jarvis-down" alert's way back) goes
// after the body on a paragraph of its own and is never cut: the body is cut first.
export function alertPayload(site, alert) {
  const title = typeof alert?.title === 'string' && alert.title !== '' ? `${ALERT_TITLE_PREFIX}${alert.title}` : ALERT_FALLBACK_TITLE;
  const text = typeof alert?.body === 'string' && alert.body !== '' ? alert.body : ALERT_FALLBACK_BODY;
  const tail = typeof alert?.tail === 'string' && alert.tail !== '' ? `\n\n${alert.tail}` : '';
  const make = body => ({ web_push: 8030, notification: { title, body: body + tail, navigate: `${site}/#overview` } });
  const chars = [...text];
  let n = chars.length;
  let payload = make(text);
  while (n > 0 && Buffer.byteLength(JSON.stringify(payload)) > ALERT_PAYLOAD_MAX) {
    n = Math.max(0, n - 16);
    payload = make(chars.slice(0, n).join('').trimEnd() + ELLIPSIS);
  }
  return payload;
}

// Where a tap on an alert about a message goes: the Chat at its newest message (web/src/lib/orbit/page.js,
// parseRoute). Not plain #chat: iOS opens the address by itself, and a page that is at it already hears nothing.
const CHAT_NEW = '#chat/new';
// The declarative Web Push message (iOS 18.4+; sw.js shows the same for older
// iOS): a title, a fixed body, where a tap goes, and the badge. `tag`: which cards an
// approval, its reminder or its re-send tells of (cardTag); any other kind has none of it.
export function payloadFor(kind, origin, body = null, tag = null) {
  const site = typeof origin === 'string' && NAV_ORIGIN.test(origin) ? origin : '';
  if (kind === 'alert') return alertPayload(site, body);
  const cards = tag === PLAIN_TAG || (typeof tag === 'string' && CARD_TAG.test(tag)) ? { tag } : {};
  // A re-send (lib/repush.mjs): `body` is `{ item }`, and the words are that item's fixed
  // line alone. An item with no line reads as the chat's (resend refuses one first).
  if (kind === 'repush') {
    const item = Object.hasOwn(REPUSH_BODIES, body?.item) ? body.item : 'chat';
    if (item === 'alert') return { web_push: 8030, notification: { title: ALERT_FALLBACK_TITLE, body: REPUSH_BODIES.alert, navigate: `${site}/#overview` } };
    return { web_push: 8030, notification: { title: 'Jarvis', body: REPUSH_BODIES[item], navigate: item === 'chat' ? `${site}/${CHAT_NEW}` : `${site}/#chat`, app_badge: 1, ...(item === 'approval' ? cards : {}) } };
  }
  // A limit warning: its own title, the Overview on a tap, and no badge (the badge
  // counts unseen chat messages).
  if (kind === 'limit') {
    return { web_push: 8030, notification: { title: 'JarvisOS', body: isLimitPush(body) ? body : LIMIT_FALLBACK, navigate: `${site}/#overview` } };
  }
  // The board write token's removal: its fixed words, whatever `body` holds.
  if (kind === 'token-off') return { web_push: 8030, notification: { title: 'JarvisOS', body: BOARD_OFF_WORDS, navigate: `${site}/#overview` } };
  if (kind === 'token-changed') return { web_push: 8030, notification: { title: 'JarvisOS', body: BOARD_CHANGED_WORDS, navigate: `${site}/#overview` } };
  // An alert's device copy: ntfy's fixed words for its title (an unknown one gets the
  // fallback's), whatever else `body` holds.
  if (kind === 'alert-copy') return { web_push: 8030, notification: { title: NTFY_HEADER_TITLE, body: ntfyNote(body?.ntfyTitle), navigate: `${site}/${feedAt(body?.post)}` } };
  // A project's alert: its checked title, a fixed body, and its own tag.
  if (kind === 'project') return { web_push: 8030, notification: { title: String(body?.title ?? ''), body: body?.feed === true ? PROJECT_BODIES.feed : PROJECT_BODIES.partial, navigate: `${site}/${feedAt(body?.post)}`, ...(PROJECT_TAG.test(body?.tag) ? { tag: body.tag } : {}) } };
  // A reminder of the owner's: fixed words, and when a late one was due.
  if (kind === 'remind') {
    const ref = REMIND_TAG.exec(body?.tag)?.[1];
    const was = typeof body?.was === 'string' && WAS_DUE.test(body.was) ? ` (was due ${body.was})` : '';
    return { web_push: 8030, notification: { title: 'JarvisOS', body: `${REMIND_WORDS}${was}`, navigate: `${site}/#${ref ? `reminder/${ref}` : 'overview'}`, ...(ref ? { tag: body.tag } : {}) } };
  }
  // The end of something he set a bell on: its fixed words, and where to look.
  if (kind === 'bell') {
    const at = typeof body?.item === 'string' && OPAQUE_ID.test(body.item) ? `board/${body.item}` : 'overview';
    return { web_push: 8030, notification: { title: 'JarvisOS', body: isBellPush(body?.body) ? body.body : FALLBACK_WORDS, navigate: `${site}/#${at}`, ...(BELL_TAG.test(body?.tag) ? { tag: body.tag } : {}) } };
  }
  // Something that has waited a day: its fixed words with a count, and the Overview.
  if (kind === 'waited') return { web_push: 8030, notification: { title: 'JarvisOS', body: isWaitedPush(body?.body) ? body.body : WAITED_FALLBACK, navigate: `${site}/#overview`, tag: WAITED_TAG } };
  // The device check's test: fixed words, and the address that says it was this one that was tapped.
  if (kind === 'check') {
    const ref = CHECK_TAG.exec(body?.tag)?.[1];
    return { web_push: 8030, notification: { title: 'JarvisOS', body: CHECK_BODY, navigate: `${site}/#${ref ? `check/${ref}` : 'chat'}`, ...(ref ? { tag: body.tag } : {}) } };
  }
  // One of the five the Pi sends by itself (lib/pi-pack.mjs; never sent from here): `body` is its name, and a name
  // that is none of them is the test's.
  if (kind === 'pi') {
    const m = PI_MESSAGES[Object.hasOwn(PI_MESSAGES, body) ? body : 'test'];
    return { web_push: 8030, notification: { title: m.title, body: m.body, navigate: `${site}/${m.at}`, tag: PI_TAG } };
  }
  // A card that is about to come: fixed words, whatever `body` holds.
  if (kind === 'coming') return { web_push: 8030, notification: { title: 'JarvisOS', body: COMING_WORDS, navigate: `${site}/#overview`, ...(BELL_TAG.test(body?.tag) ? { tag: body.tag } : {}) } };
  // Few builds are ready to start: one of two fixed lines, whatever else `body` holds.
  if (kind === 'ready') return { web_push: 8030, notification: { title: 'JarvisOS', body: lowWords(body?.n === 0 ? 0 : 1), navigate: `${site}/#overview`, ...(BELL_TAG.test(body?.tag) ? { tag: body.tag } : {}) } };
  // The question of the day: fixed words, whatever `body` holds.
  if (kind === 'question') return { web_push: 8030, notification: { title: 'JarvisOS', body: STORY_WORDS, navigate: `${site}/#question`, tag: STORY_TAG } };
  const navigate = `${site}/#chat`;
  // An approval reminder: its body only in the fixed shape, else the approval's line.
  if (kind === 'reminder') return { web_push: 8030, notification: { title: 'Jarvis', body: isReminderPush(body) ? body : BODIES.approval, navigate, app_badge: 1, ...cards } };
  // An approval: what the card is, only in the fixed shape (lib/card-line.mjs), else its old line.
  if (kind === 'approval') return { web_push: 8030, notification: { title: 'Jarvis', body: isCardPush(body) ? body : BODIES.approval, navigate, app_badge: 1, ...cards } };
  // The list of builds that are ready to land: fixed words and their number.
  if (kind === 'chat' && isLandingPush(body)) return { web_push: 8030, notification: { title: landingTitle(body.landings), body: landingWords(body.landings), navigate: `${site}/${CHAT_NEW}`, app_badge: 1, tag: landingTag(body.id) } };
  // A chat message: that it asks him something, only in the fixed words (lib/ask-push.mjs), else its old line.
  return { web_push: 8030, notification: { title: 'Jarvis', body: kind === 'chat' && isAskPush(body) ? body : BODIES[kind], navigate: kind === 'chat' ? `${site}/${CHAT_NEW}` : navigate, app_badge: 1 } };
}

export function createPushService({
  devices, store, socket, lastStream, vapid = null,
  now = () => Date.now(), fetchImpl = fetch, log = console.log, onEvent = () => {},
  testHosts = null, startedAt = now(), setTimer = setTimeout, clearTimer = clearTimeout,
  checkMs = OFFLINE_CHECK_MS, sendConcurrency = SEND_CONCURRENCY, sendQueueMax = SEND_QUEUE_MAX,
  onPushed = () => {}, countedDevices = [], cardWords = null, chatWords = null, front = null, owedFile = null, quiet = () => false, mono
}) {
  // What the approval push says of the cards open now, and how long a new card's push may
  // wait for its exact text (lib/card-line.mjs). Either one failing costs the new words or
  // the wait, never the push.
  const cardBody = () => { try { return cardWords?.body?.() ?? null; } catch { return null; } };
  const cardWait = p => { try { const ms = cardWords?.wait?.(p); return Number.isFinite(ms) && ms > 0 ? Math.min(ms, CARD_TEXT_MAX_MS) : 0; } catch { return 0; } };
  // What a chat push says as it is made: that the message asks him something, or null for "New message".
  const askBody = () => { try { const body = chatWords?.(); return isAskPush(body) || isLandingPush(body) ? body : null; } catch { return null; } };
  const heldForText = new Map();      // card id -> the timer of a push that waits for the card's exact text, or who asked
  // A list, or a function asked at each send: a device counted from its own page counts at once.
  const countedIds = typeof countedDevices === 'function' ? countedDevices : () => countedDevices;
  // An approval, reminder or chat push reached a device (`{ kind: 'approval' | 'reminder'
  // | 'chat', at }`): what lib/repush.mjs counts its re-sends from. A hook that throws
  // never fails a push.
  const pushed = (kind, at) => { try { onPushed({ kind, at }); } catch { /* the hook's own trouble */ } };
  const waiting = new Map();     // device id -> { timer, since }: a chat push held for the quiet window
  const lastChatPush = new Map(); // device id -> { at, asked }: when its last chat push went, and whether that said he is asked
  const lastApprovalPush = new Map(); // device id -> when its last approval push went
  const heldApproval = new Map();     // device id -> the timer for an approval held by the 15 s cap
  // The cards that have the shorter limit now, each with the devices it did not ring for the hour's
  // sake (LANDED_MAX of them at most), and when one last rang a device, on a clock that nobody sets. That is
  // not on file: until an hour after a start none of them rings.
  const running = mono ?? (() => performance.now());
  const startedRunning = running();
  const shortCards = new Map();       // card id -> { missed: Set of device ids, over, overMono }: until when, on both clocks
  // Over as soon as either clock says so: one that is set back, or a machine that slept, never makes it longer.
  const isShort = id => { const s = shortCards.get(id); return s !== undefined && now() < s.over && running() < s.overMono; };
  const lastShortRing = new Map();    // device id -> when
  const rings = (id, card) => !isShort(card) || running() - (lastShortRing.get(id) ?? startedRunning) >= SHORT_REPEAT_MS;
  const queued = [];                  // { target, kind, done } waiting for a free send
  const approvalLanded = new Map();   // device id -> when the last approval push it took was queued
  const landedCards = new Set();      // the cards whose approval push a counted device took, newest last
  const openIds = () => store.openPermissions().map(cardId);
  // The wait of the devices not in use (lib/front.mjs), or null: nothing ever waits. As one
  // begins, the re-sends hear what this push would have told them: an entry already there moves.
  const hold = front && owedFile && vapid ? createCardHold({ front, openIds, file: owedFile, quiet, onHeld: () => pushed('reminder', now()), now, mono, setTimer, clearTimer, log }) : null;
  const NOBODY = new Set();
  // The ids that wait for this push; a fault in the working out is nobody.
  const whoWaits = push => { try { return hold?.start(push) ?? NOBODY; } catch (err) { log(`push: who waits for a card could not be told (${err?.name ?? 'error'}), so nobody does`); return NOBODY; } };
  let inFlight = 0;
  let offlinePushed = false;
  const sending = new Set();

  // How many of `targets` are counted devices (readCountedDevices), and how many of those
  // took the push.
  const isCounted = target => countedIds().includes(target.id);
  const countedOf = (targets, results) => ({
    tried: targets.filter(isCounted).length,
    reached: targets.filter((target, i) => isCounted(target) && results[i]?.outcome === 'sent').length
  });

  // The push service's own reason for a refusal, when it gave one (lib/webpush.mjs,
  // pushReason: one checked word), for the log.
  const said = r => (typeof r?.reason === 'string' ? ` ${r.reason}` : '');
  async function send(target, kind, body = null, tag = null) {
    if (!vapid) return { outcome: 'off' };
    // At night an alert that can wait comes without a sound (lib/quiet-night.mjs).
    const quietly = goesQuiet(kind, body, now());
    const payload = payloadFor(kind, target.push.origin, body, tag);
    const tokenKind = kind === 'token-off' || kind === 'token-changed';
    const urgent = kind === 'approval' || kind === 'reminder' || kind === 'limit' || kind === 'remind' || kind === 'question' || kind === 'check' || kind === 'coming' || tokenKind || ((kind === 'alert' || kind === 'project') && body?.severity !== 'info') || (kind === 'repush' && body?.urgent === true) || (kind === 'alert-copy' && body?.urgent === true);
    const topic = kind === 'repush' ? REPUSH_TOPICS[body?.item] : TOPICS[kind === 'limit' && body === NOT_READ_TEXT ? 'not-read' : kind === 'chat' && isLandingPush(body) ? 'landings' : kind];
    const r = await sendPush({
      subscription: target.push, payload: quietly ? silenced(payload) : payload, vapid,
      urgency: urgent ? 'high' : 'normal', topic: topic ?? null, ttl: ttlFor(kind, body), now: now(), fetchImpl, testHosts
    });
    if (r.outcome === 'gone') {
      if (await devices.dropPush(target.id, target.push.endpoint)) log(`push: ${target.name}'s subscription is gone (${r.status}${said(r)}); removed`);
    } else if (r.outcome === 'forbidden') {
      log(`push: the push service refused the key for ${target.name} (403${said(r)})`);
      onEvent({ kind: 'push-forbidden', device: target.name });
    } else if (r.outcome !== 'sent') {
      log(`push: a ${kind} push to ${target.name} failed (${r.status || 'no answer'}${said(r)})`);
    } else if (quietly) log(`push: it is night, so the ${kind} push to ${target.name} went without a sound`);
    return r;
  }
  // Every send is tracked, so a test (and a shutdown) can wait for them.
  const track = p => { sending.add(p); p.finally(() => sending.delete(p)); return p; };

  // A push goes through a bounded queue: at most `sendConcurrency` in flight, at
  // most `sendQueueMax` waiting; one past that is dropped and logged. A queued push
  // returns the promise of its send's result; a dropped one returns null.
  function pump() {
    while (inFlight < sendConcurrency && queued.length) {
      const job = queued.shift();
      inFlight++;
      send(job.target, job.kind, job.body, job.tag)
        .catch(err => { log(`push: a ${job.kind} push to ${job.target.name} failed (${err?.message ?? err})`); return { outcome: 'failed' }; })
        .then(r => { inFlight--; job.done(r); pump(); });
    }
  }
  function enqueue(target, kind, body = null, tag = null) {
    if (queued.length >= sendQueueMax) {
      log(`push: ${queued.length} pushes are waiting; a ${kind} push to ${target.name} was dropped`);
      return null;
    }
    return track(new Promise(done => { queued.push({ target, kind, body, tag, done }); pump(); }));
  }

  // A limit warning to every paired device (the notifier's call), or with `only` (a
  // list of device ids) to those alone: the notifier's later try for the ones a first
  // send missed. Resolves to `{ tried, reached, missed }`: how many devices it was sent
  // to, how many the push service took it for, and the ids of the rest, so "nothing to
  // try" (push off, no device, a body not in the fixed shape: tried 0) and "tried and
  // failed" are told apart. A device whose subscription is gone is not missed: there is
  // nothing left to try.
  async function limitWarning(body, { only = null } = {}) {
    const none = { tried: 0, reached: 0, missed: [] };
    if (!vapid) return none;
    if (!isLimitPush(body)) {
      log('push: a limit warning that is not in the fixed shape was not sent');
      return none;
    }
    const targets = devices.pushTargets().filter(target => !Array.isArray(only) || only.includes(target.id));
    const results = await Promise.all(targets.map(target => enqueue(target, 'limit', body) ?? { outcome: 'dropped' }));
    const reached = results.filter(r => r?.outcome === 'sent').length;
    const missed = targets.filter((_, i) => results[i]?.outcome !== 'sent' && results[i]?.outcome !== 'gone').map(target => target.id);
    log(`push: a limit warning went to ${reached} of ${targets.length} device${targets.length === 1 ? '' : 's'}`);
    return { tried: targets.length, reached, missed };
  }

  // A reminder (lib/reminders.mjs) to every paired device, or with `only` to the ones an earlier
  // try missed: `{ tag, was }`, checked in payloadFor. Resolves as limitWarning does. The question
  // of the day goes the same way (`{ left }`, the seconds until the evening).
  async function toAll(kind, what, body, { only = null } = {}) {
    if (!vapid) return { tried: 0, reached: 0, missed: [] };
    const targets = devices.pushTargets().filter(target => !Array.isArray(only) || only.includes(target.id));
    const results = await Promise.all(targets.map(target => enqueue(target, kind, body) ?? { outcome: 'dropped' }));
    const reached = results.filter(r => r?.outcome === 'sent').length;
    const missed = targets.filter((_, i) => results[i]?.outcome !== 'sent' && results[i]?.outcome !== 'gone').map(target => target.id);
    log(`push: ${what} went to ${reached} of ${targets.length} device${targets.length === 1 ? '' : 's'}`);
    return { tried: targets.length, reached, missed };
  }
  const coming = body => toAll('coming', 'the word that a card is coming', body);
  const ready = body => toAll('ready', 'the word that few builds are ready', body);
  const remind = (body, opts) => toAll('remind', 'a reminder', body, opts);
  const bell = (body, opts) => toAll('bell', 'the end of something he waited for', body, opts);
  const question = (body, opts) => toAll('question', 'the question of the day', body, opts);
  const waited = (body, opts) => toAll('waited', 'the word that something waited a day', body, opts);

  // The device check's test notification, to the one device that asked. Resolves to { outcome }:
  // 'sent' once the push service took it, 'none' when that device has no subscription, or how it
  // failed.
  async function checkPush(deviceId, ref) {
    const target = vapid ? devices.pushTargets().find(t => t.id === deviceId) : null;
    if (!target) return { outcome: vapid ? 'none' : 'off' };
    const r = await (enqueue(target, 'check', { tag: `jos-check-${ref}` }) ?? { outcome: 'dropped' });
    return { outcome: r.outcome };
  }

  // A local alert (lib/local-alerts.mjs) to every paired device: `{ title, body,
  // severity }`, checked there. Resolves to `{ tried, reached }`, or `{ off: true }`
  // with zeros while push is off. A device the queue drops is not tried again here: the
  // page's strip still holds the alert, and the caller has its own Discord post.
  // `counted` is there while a counted device takes pushes: how many of those took it, by
  // which lib/local-alerts.mjs knows whether the owner was told. `countedOnly` sends it to
  // those alone, for a later try after another device had it.
  async function localAlert(alert, { countedOnly = false } = {}) {
    if (!vapid) return { tried: 0, reached: 0, off: true };
    const targets = devices.pushTargets().filter(t => !countedOnly || isCounted(t));
    const results = await Promise.all(targets.map(target => enqueue(target, 'alert', alert) ?? { outcome: 'dropped' }));
    const reached = results.filter(r => r?.outcome === 'sent').length;
    log(`push: a local alert went to ${reached} of ${targets.length} ${countedOnly ? 'counted ' : ''}device${targets.length === 1 ? '' : 's'}`);
    const own = countedOf(targets, results);
    return { tried: targets.length, reached, ...(own.tried > 0 ? { counted: own.reached } : {}) };
  }

  // A project's alert (lib/project-alerts.mjs) to every paired device: `{ title, feed,
  // severity, tag, post }`, made there. Resolves to `{ tried, reached, took }`, or `{ off: true }`
  // with zeros while push is off. The first two count the counted devices alone: the caller
  // sends its own ntfy unless one of them took it. `took` is how many of every kind did, for
  // the limits: a push that rang a phone nobody listed was still a push.
  async function projectAlert(alert) {
    if (!vapid) return { tried: 0, reached: 0, took: 0, off: true };
    const targets = devices.pushTargets();
    const results = await Promise.all(targets.map(target => enqueue(target, 'project', alert) ?? { outcome: 'dropped' }));
    return { ...countedOf(targets, results), took: results.filter(r => r?.outcome === 'sent').length };
  }

  // The board write token's removal (lib/board-token-push.mjs) to every paired device: no
  // body of the caller's, the words are payloadFor's. Resolves to `{ tried, reached }`,
  // zeros while push is off (tried 0 is "nothing to try" to the caller).
  // Its change (boardTokenChanged) the same way, in its own words.
  async function boardToken(kind, what) {
    if (!vapid) return { tried: 0, reached: 0 };
    const targets = devices.pushTargets();
    const results = await Promise.all(targets.map(target => enqueue(target, kind) ?? { outcome: 'dropped' }));
    const reached = results.filter(r => r?.outcome === 'sent').length;
    log(`push: the board token's ${what} went to ${reached} of ${targets.length} device${targets.length === 1 ? '' : 's'}`);
    return { tried: targets.length, reached };
  }
  // An alert's device copy (notify.mjs, sendAlert's device leg) to every paired device: the
  // fixed words for `ntfyTitle` (payloadFor), urgent unless `priority` is ntfy's low or min.
  // Resolves to `{ tried, reached }`, or `{ off: true }` with zeros while push is off.
  // `reached` counts the devices whose push service took it (a 2xx): a 429 or any other
  // refusal, a send the queue dropped and one still going are not reached.
  async function alertCopy(ntfyTitle, { priority = 'default', post = null } = {}) {
    if (!vapid) return { tried: 0, reached: 0, off: true };
    const targets = devices.pushTargets();
    const body = { ntfyTitle, urgent: priority !== 'low' && priority !== 'min', post };
    const results = await Promise.all(targets.map(target => enqueue(target, 'alert-copy', body) ?? { outcome: 'dropped' }));
    const reached = results.filter(r => r?.outcome === 'sent').length;
    log(`push: an alert's device copy went to ${reached} of ${targets.length} device${targets.length === 1 ? '' : 's'}`);
    return { tried: targets.length, reached };
  }

  const boardTokenOff = () => boardToken('token-off', 'removal');
  const boardTokenChanged = () => boardToken('token-changed', 'change');

  // An approval reminder (lib/approval-wait.mjs) to every paired device. Resolves to
  // `{ tried, reached, counted }`, zeros while push is off or for a body not in the fixed
  // shape; `counted` is how many of the `reached` are counted devices. `cards` are the ids of
  // the cards it tells of (cardId; null for a prompt with none here): with `hold` the devices not
  // in use wait, and one whose push comes later is not in these numbers.
  async function approvalReminder(body, { cards = [] } = {}) {
    if (!vapid) return { tried: 0, reached: 0, counted: 0 };
    if (!isReminderPush(body)) {
      log('push: an approval reminder that is not in the fixed shape was not sent');
      return { tried: 0, reached: 0, counted: 0 };
    }
    const all = devices.pushTargets();
    const later = whoWaits({ kind: 'reminder', cards, targets: all, send: id => lateReminder(id, body, cards) });
    const sendTo = list => Promise.all(list.map(target => enqueue(target, 'reminder', body, cardTag(cards)) ?? { outcome: 'dropped' }));
    const targets = all.filter(target => !later.has(target.id));
    const results = await sendTo(targets);
    // No device in use took it: the others wait for nothing.
    if (later.size > 0 && !results.some(r => r?.outcome === 'sent')) {
      const spared = hold.cancel(cards);
      const rest = all.filter(target => spared.has(target.id));
      results.push(...await sendTo(rest));
      targets.push(...rest);
    }
    const reached = results.filter(r => r?.outcome === 'sent').length;
    if (reached > 0) pushed('reminder', now());
    return { tried: all.length, reached, counted: countedOf(targets, results).reached };
  }
  // The reminder of a device whose wait is over. Taken by a counted device, it told him of those
  // cards (cardLanded). False for a device that takes no push any more, or with no room for it.
  function lateReminder(id, body, cards) {
    const target = devices.pushTargets().find(t => t.id === id);
    const sent = target ? enqueue(target, 'reminder', body, cardTag(cards)) : null;
    if (!sent) return false;
    hold.queued(id, cards);
    sent.then(r => {
      const ok = r?.outcome === 'sent';
      if (ok) { log(`push: an approval reminder went to ${target.name}`); noteLanded(target, cards); pushed('reminder', now()); }
      hold.settled(id, cards, ok);
    });
    return true;
  }

  // A re-send (lib/repush.mjs) of `item`'s fixed line to every paired device: an approval's
  // always urgent, an alert's with `urgent`, a chat's never. Resolves to `{ tried, reached }`, zeros for an item
  // with no fixed line. It tells `onPushed` nothing: a re-send is not a push to count
  // re-sends from. (server.mjs makes the ledger that calls this only while push is on.)
  async function resend(item, { urgent = false } = {}) {
    if (typeof item !== 'string' || !Object.hasOwn(REPUSH_BODIES, item)) {
      log('push: a re-send for an item with no fixed line was not sent');
      return { tried: 0, reached: 0 };
    }
    const targets = devices.pushTargets();
    const tag = item === 'approval' ? cardTag(openIds()) : null;
    const results = await Promise.all(targets.map(target => enqueue(target, 'repush', { item, urgent: item === 'approval' || (item === 'alert' && urgent === true) }, tag) ?? { outcome: 'dropped' }));
    return { tried: targets.length, reached: results.filter(r => r?.outcome === 'sent').length };
  }

  // Whether every device that takes pushes was reached by an approval push queued at `since`
  // or later: whether the owner has been told of a card relayed then (lib/alert-covered.mjs).
  // Kept in memory, so false for anything pushed before a restart. False with push off, with
  // no device, for a device whose push failed, and for one paired since. One whose push for such
  // a card waits its minute (`hold`) is about to be told, so it is no reason for another ping.
  function approvalReached(since) {
    if (!vapid || !Number.isFinite(since)) return false;
    const targets = devices.pushTargets();
    return targets.length > 0 && targets.every(t => (approvalLanded.get(t.id) ?? -Infinity) >= since || hold?.owes(t.id, since) === true);
  }

  // Whether a counted device took an approval push queued while this very card (`id`, its
  // cardId) was open: a tap on it opens the Chat, where the card is. One queued before the
  // card was relayed never counts for it. In memory, so false for a card pushed before a
  // restart.
  const cardLanded = id => landedCards.has(id);
  function noteLanded(target, cards) {
    if (!isCounted(target)) return;
    for (const id of cards) { landedCards.delete(id); landedCards.add(id); }
    for (const id of landedCards) { if (landedCards.size <= LANDED_MAX) break; landedCards.delete(id); }
  }

  // An approval held for `ms`: then pushed if the device is still paired and a
  // request is still open. One timer per device.
  function holdApproval(target, ms) {
    if (heldApproval.has(target.id)) return;
    const timer = setTimer(() => {
      heldApproval.delete(target.id);
      const fresh = devices.pushTargets().find(t => t.id === target.id);
      // A card this device waits for (`hold`) is none to tell it of here.
      if (fresh && openIds().some(card => hold?.waits(card, target.id) !== true && rings(target.id, card))) considerApproval(fresh);
    }, ms);
    timer?.unref?.();
    heldApproval.set(target.id, timer);
  }

  // The 15 s cap on approval pushes for one device. The window starts only when a
  // push is queued; one the queue drops is held for a window and tried again.
  function considerApproval(target) {
    const at = now();
    const last = lastApprovalPush.get(target.id);
    if (last !== undefined && at - last < APPROVAL_REPEAT_MS) {
      holdApproval(target, last + APPROVAL_REPEAT_MS - at);
      return;
    }
    // The cards this push tells of: every one open as it is queued (a burst held by the cap
    // is one push).
    const cards = openIds();
    const sent = enqueue(target, 'approval', cardBody(), cardTag(cards));
    if (sent) {
      lastApprovalPush.set(target.id, at);
      // One that tells of a short card starts that card's hour; one that never landed does not.
      const rang = cards.some(isShort) ? running() : null, before = lastShortRing.get(target.id);
      if (rang !== null) {
        lastShortRing.set(target.id, rang);
        sent.then(r => { if (r?.outcome === 'sent' || lastShortRing.get(target.id) !== rang) return; if (before === undefined) lastShortRing.delete(target.id); else lastShortRing.set(target.id, before); });
      }
      hold?.queued(target.id, cards);
      // Said when it lands (board e7427be1: on 11-26 nothing in the log could say whether
      // a card's push went); a failure has its own line in send().
      sent.then(r => { if (r?.outcome === 'sent') { log(`push: an approval push went to ${target.name}`); approvalLanded.set(target.id, Math.max(at, approvalLanded.get(target.id) ?? 0)); noteLanded(target, cards); pushed('approval', at); } hold?.settled(target.id, cards, r?.outcome === 'sent'); });
      // A retry still held from a drop is covered by this push.
      const held = heldApproval.get(target.id);
      if (held !== undefined) { clearTimer(held); heldApproval.delete(target.id); }
    } else {
      holdApproval(target, APPROVAL_REPEAT_MS);
      hold?.dropped(target.id, openIds());
    }
  }
  // The push of a device whose wait is over (`hold`), under the same cap. The cap's time may lie
  // ahead of a clock that was set back, and must not make it wait on. False for a device that
  // takes no push any more.
  function lateApproval(id) {
    const target = devices.pushTargets().find(t => t.id === id);
    if (!target) return false;
    if ((lastApprovalPush.get(id) ?? -Infinity) > now()) lastApprovalPush.delete(id);
    considerApproval(target);
    return true;
  }
  // At a start: a push the last process still held goes now, whatever became of its card. The
  // card itself comes back later or never (lib/chat-store.mjs), so it isn't asked.
  function sendOwed() {
    if (hold === null) return;
    const ids = hold.resume();
    if (ids.length > 0) log(`push: ${ids.length} device${ids.length === 1 ? '' : 's'} still waited for a card when the server stopped; told now`);
    for (const id of ids) if (!lateApproval(id)) hold.forget(id);
  }

  // The 10 s rule for one device, `since` being when the message arrived.
  function considerChat(target, since) {
    const seen = lastStream(target.id);
    if (seen === 'open') return;
    if (typeof seen === 'number' && seen >= since) return; // a stream was open after the message
    const at = now();
    if (typeof seen === 'number' && at - seen < CHAT_QUIET_MS) {
      if (!waiting.has(target.id)) {
        const timer = setTimer(() => {
          const w = waiting.get(target.id);
          waiting.delete(target.id);
          const fresh = devices.pushTargets().find(t => t.id === target.id);
          if (w && fresh) considerChat(fresh, w.since);
        }, seen + CHAT_QUIET_MS - at);
        timer?.unref?.();
        waiting.set(target.id, { timer, since });
      } else waiting.get(target.id).since = since; // a look between the two saw the first alone
      return;
    }
    const last = lastChatPush.get(target.id);
    const ask = askBody();
    if (last !== undefined && at - last.at < CHAT_REPEAT_MS && !(typeof seen === 'number' && seen > last.at) && (ask === null || last.asked)) return;
    const sent = enqueue(target, 'chat', ask);
    if (sent) {
      lastChatPush.set(target.id, { at, asked: ask !== null }); // a dropped one starts no minute
      sent.then(r => { if (r?.outcome === 'sent') pushed('chat', at); });
    }
  }

  // Which cards have the shorter limit: the store sends a card again when it goes back to the
  // ordinary one. Answers the devices that card did not ring while it was short, or null.
  function noteShort(event) {
    const p = event.request, id = cardId(p);
    if (p.away === true && (p.state === 'open' || p.state === 'expired')) {
      // Set once, as the card comes. (It is seconds old then; never more than its whole time from here.)
      if (!shortCards.has(id)) {
        const ms = p.refuses + SHORT_OVER_MS, over = p.relayedAt + ms;
        shortCards.set(id, { missed: new Set(), over, overMono: running() + Math.min(ms, over - now()) });
      }
      while (shortCards.size > LANDED_MAX) shortCards.delete(shortCards.keys().next().value);
      return null;
    }
    const missed = shortCards.get(id)?.missed ?? null;
    shortCards.delete(id);
    return missed;
  }

  function onStoreEvent(event) {
    const missed = event.type === 'permission' || event.type === 'permission-closed' ? noteShort(event) : null;
    if (event.type === 'message') {
      const m = event.message;
      if (m.from !== 'jarvis' || m.kind !== 'chat') return; // notices, permissions, verdicts and the owner's own
      for (const target of devices.pushTargets()) considerChat(target, m.at ?? now());
    } else if (event.type === 'permission') {
      // Only a request the page can answer: a late or repeated one is the terminal's.
      // A redraw of a card already pushed (lib/chat-store.mjs) pushes nothing more.
      const p = event.request;
      if (p?.state !== 'open') return;
      const id = cardId(p);
      const go = () => {
        const all = devices.pushTargets(), targets = all.filter(t => rings(t.id, id));
        if (targets.length < all.length) {
          for (const t of all) if (!targets.includes(t)) shortCards.get(id)?.missed.add(t.id);
          log(`push: a card with the night's shorter limit rang ${targets.length} of ${all.length} devices; the others had one within the hour, or the server only just started`);
        }
        const later = p.restored === true ? NOBODY : whoWaits({ cards: [id], since: p.relayedAt, targets, send: lateApproval });
        for (const target of targets) if (!later.has(target.id)) considerApproval(target);
      };
      const holdFor = ms => {
        const timer = setTimer(() => {
          heldForText.delete(id);
          // Still open: one answered or ended in the meantime needs no push.
          if (store.openPermissions().some(q => cardId(q) === id)) go();
        }, ms);
        timer?.unref?.();
        heldForText.set(id, timer);
      };
      if (event.redraw === true) {
        // The redraw of a card whose push waits for its exact text or for who asked: that is
        // here, or will not come. The push goes now, or waits on for the other of the two.
        const held = heldForText.get(id);
        if (held === undefined) {
          // Short until now, and some devices did not ring for it: it waits as long as any other
          // from here on, so they ring as for any other.
          if (missed?.size > 0) for (const target of devices.pushTargets()) if (missed.has(target.id)) considerApproval(target);
          return;
        }
        clearTimer(held);
        heldForText.delete(id);
        const more = cardWait(p);
        if (more > 0) holdFor(more);
        else go();
        return;
      }
      if (heldForText.has(id)) return;
      const ms = cardWait(p);
      if (ms === 0) go();
      else holdFor(ms);
    }
  }

  // The channel's heartbeat, read every 30 s: offline for 5 minutes pushes once.
  function checkOffline() {
    const st = socket.status();
    if (st.channelConnected) { offlinePushed = false; return; }
    if (offlinePushed) return;
    const since = st.lastHeartbeatAt ?? startedAt;
    if (now() - since < OFFLINE_AFTER_MS) return;
    offlinePushed = true;
    log('push: the channel has been offline for 5 minutes');
    for (const target of devices.pushTargets()) enqueue(target, 'offline');
  }

  const unsubscribe = store.subscribe(onStoreEvent);
  const offlineTimer = setInterval(checkOffline, checkMs);
  offlineTimer.unref?.();

  return {
    publicKey: () => vapid?.publicKey ?? null,
    on: () => vapid !== null,
    testHosts,
    checkOffline,
    limitWarning,
    coming,
    ready,
    remind,
    bell,
    question,
    waited,
    checkPush,
    localAlert,
    alertCopy,
    projectAlert,
    boardTokenOff,
    boardTokenChanged,
    approvalReminder,
    approvalReached,
    cardLanded,
    shortCard: isShort,
    isShort: p => isShort(cardId(p)),
    resend,
    sendOwed,
    // Whether a notification is on its way now: a fire drill lets it go out before it goes dark.
    sendingNow: () => sending.size > 0,
    idle: async () => { while (sending.size) await Promise.allSettled([...sending]); },
    stop: () => { unsubscribe(); hold?.stop(); clearInterval(offlineTimer); for (const w of waiting.values()) clearTimer(w.timer); waiting.clear(); for (const t of heldApproval.values()) clearTimer(t); heldApproval.clear(); for (const t of heldForText.values()) clearTimer(t); heldForText.clear(); }
  };
}
