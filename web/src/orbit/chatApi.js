// The Chat tab's requests (server/lib/chat-routes.mjs). Every call carries the
// device cookie by itself (same origin, `credentials` defaults to same-origin), so
// nothing here holds a credential. A refusal's words become the error's message
// and its status its `status`: 401 means "not paired", which the hook turns into
// the pairing screen.
import { PASTED_TYPE, revokePath } from '../lib/orbit/chat.js';

const JSON_HEADERS = { 'Content-Type': 'application/json' };

export class ChatError extends Error {
  constructor(status, message, body = null) { super(message); this.status = status; this.body = body; }
}

async function answer(res) {
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ChatError(res.status, body?.error ?? `HTTP ${res.status}`, body);
  return body;
}
const get = url => fetch(url, { cache: 'no-store' }).then(answer);
const post = (url, body) => fetch(url, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body) }).then(answer);

// ---- pairing (§2.2) ----
export const pairStart = name => post('/api/pair/start', { name });
export const pairStatus = () => get('/api/pair/status');
export const pairApprove = code => post('/api/pair/approve', { code });

// ---- devices ----
export const listDevices = () => get('/api/devices');
// `{ again: true }`: Revoke again, which only tries a held revoke's write (revokePath).
export const revokeDevice = (id, opts) => fetch(revokePath('device', id, opts), { method: 'DELETE' }).then(answer);

// ---- Shortcut keys (server/lib/shortcut-routes.mjs): the page makes the one-time
// code for a new key, lists the keys and revokes; the key itself goes only to the
// Shortcut that enters the code. A 404 means they are off. ----
export const listShortcutKeys = () => get('/api/shortcut/keys');
export const newShortcutCode = name => post('/api/shortcut/keys', { name });
export const revokeShortcutKey = (id, opts) => fetch(revokePath('key', id, opts), { method: 'DELETE' }).then(answer);

// ---- the thread (§2.3) ----
export const chatStatus = () => get('/api/chat/status');
export const latestMessages = limit => get(`/api/chat/messages?limit=${limit}`);
export const messagesAfter = (seq, limit) => get(`/api/chat/messages?after=${seq}&limit=${limit}`);
export const messagesBefore = (id, limit) => get(`/api/chat/messages?before=${encodeURIComponent(id)}&limit=${limit}`);
// Search (server/lib/chat-search.mjs): newest first, each with a snippet and its marks.
export const searchMessages = (q, limit = 20) => get(`/api/chat/search?q=${encodeURIComponent(q)}&limit=${limit}`);
// The body comes from lib/orbit/chat.js sendBody: it also says when the message was
// written (`composedAt`) and whether this attempt is the owner's tap (`confirmed`).
export const sendMessage = body => post('/api/chat/messages', body);
// `shown` is the sha256 of what the card showed (lib/orbit/chat.js, shownInput).
// Its card stays up until the answer comes, so this waits 20 seconds at most: then it is one that
// got no answer, which is not one that was not taken (failedTap).
export const ANSWER_TIMEOUT_MS = 20_000;
export const answerPermission = (requestId, behavior, shown) => fetch(`/api/chat/permission/${encodeURIComponent(requestId)}`,
  { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ behavior, shown }), signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) }).then(answer);
// A tap on the line about cards that refused themselves (server/lib/refused-cards.mjs): `act` is
// ask or leave, `cards` the ones it named, `older` what it only counted, or null. Not an answer to a card, and never one.
export const answerRefused = (act, cards, older = null) => post('/api/chat/refused', { act, cards, ...(older === null ? {} : { older }), composedAt: Date.now() });
// A tap on a choice under Jarvis's newest message, or its Undo (server/lib/chat-choices.mjs; the body
// is lib/orbit/chat-choices.js's). It waits for an answer as a card's does.
export const sendChoice = body => fetch('/api/chat/choice',
  { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(body), signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS) }).then(answer);

// A photo's bytes, raw, with its type and name; the answer is `{id, name, type, bytes}`.
// Text goes up only as a paste (lib/orbit/long-paste.js), and says so (server/lib/pasted-text.mjs).
export const uploadAttachment = (blob, name, signal) =>
  fetch(`/api/chat/attachments?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': blob.type, ...(blob.type === PASTED_TYPE ? { 'X-Jos-Paste': '1' } : {}) }, body: blob, signal }).then(answer);

export const attachmentUrl = id => `/api/chat/attachments/${encodeURIComponent(id)}`;
// A sent file's bytes (lib/orbit/sent-file.js), and an error with the status alone.
export const PASTED_TEXT_MS = 20_000;
export async function attachmentBytes(id, { over = null, ms = PASTED_TEXT_MS } = {}) {
  const late = AbortSignal.timeout(ms);
  // (`over`: nobody waits for it any more. A browser from before AbortSignal.any reads on, and the asker drops it.)
  const res = await fetch(attachmentUrl(id), { cache: 'no-store', signal: over ? AbortSignal.any?.([over, late]) ?? late : late });
  if (!res.ok) throw new ChatError(res.status, `HTTP ${res.status}`);
  return res.arrayBuffer();
}
// The text of a paste he sent, for his clipboard (lib/orbit/paste-chip.js): every character of it.
export const pastedText = async (id, over = null) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(await attachmentBytes(id, { over }));

// A voice note's transcript (server/lib/chat-voice.mjs): `{state, text, seconds, problem}`.
export const voiceStatus = id => get(`/api/chat/voice/${encodeURIComponent(id)}`);

// The stream's address: EventSource sends Last-Event-ID on its own reconnects; a
// stream the page opens anew (after a sleep) says where to resume with `after`. `holds=1`: this page
// knows that a message may wait for his turn to end (HELD_WORDS, lib/orbit/chat.js). While a page that
// doesn't say so is open, the server holds one for less than the two minutes after which that page
// says it is stuck (server lib/busy-hold.mjs, OLD_PAGE_MAX_MS).
export const streamUrl = after => `/api/chat/stream?holds=1${Number.isInteger(after) && after > 0 ? `&after=${after}` : ''}`;
