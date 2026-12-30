// A message's files on their way (board 3076dfea; NEXT §166). The server keeps an upload that
// no message carries for an hour, and only until it restarts, so a message held longer has
// photos the server no longer knows. Its Send now uploads them again from this page and then
// sends. What must hold:
// - never without its files: with one missing here too, nothing is sent; the bubble says so,
//   keeps the words, and asks for the photos again (`lost`);
// - never twice: every try carries the bubble's own clientId, which the server dedups on
//   before anything else, and one try runs at a time (useChat.js, `sendingRef`);
// - still late: `composedAt` stays the time of the first Send, so his copy says when it was written.
// Plain functions over what useChat.js hands in, checked by web/test/orbit-send-files.test.js.
import { sendBody, unsentWords, isOldSend, writtenAt, writtenOf, MAX_FILES } from './chat.js';
import { isPaste, pasteBlob } from './long-paste.js';

export const GONE_AGAIN = 'the Mac let go of its files again before it was sent. Try once more.';
// Refused by the upload itself: the file is too big, or of a kind the Mac doesn't take. The
// same file would be refused again, so another one is asked for.
const REFUSED = new Set([413, 415]);

// The server's answer that it does not hold some of the message's uploads. A server from
// before `gone` says it in words only.
export const uploadsGone = err => err?.status === 400 && (Array.isArray(err.body?.gone) || /attachment id is unknown/.test(String(err.body?.error ?? err.message ?? '')));

// The ids without those it named: null is a file still to upload. When it named none that is
// here, none can be trusted.
export function withoutGone(ids, gone) {
  const left = ids.map(id => (Array.isArray(gone) && gone.includes(id) ? null : id));
  return left.some((id, i) => id !== ids[i]) ? left : ids.map(() => null);
}

const lostFile = (indexes, words = null) => Object.assign(new Error(words ?? 'files are not here any more'), { lost: indexes, words });

// Making a file ready may never end (a photo still on its way from the cloud, a browser that hangs on
// one), and Send waits for it: past this long it is given up and said, like one that can't be read.
export const READY_MS = 30e3;
export function inTime(work, ms = READY_MS) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error(`it took longer than ${ms / 1000} seconds. Add it again`)), ms); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// The file's bytes, held by this page: what goes up is this copy, so an upload can't fail
// halfway because the phone took the picked file back. null when they can't be read.
export async function bytesOf(blob) {
  try { return new Blob([await blob.arrayBuffer()], { type: blob.type }); } catch { return null; }
}

// One try: uploads what is not up yet, then sends; once more, when the server no longer holds
// an upload. `patch({ attachmentIds, voice })` keeps each id on the bubble as it comes, so a
// later try uploads only what failed. Answers the server's answer, or throws: an error with
// `lost` (indexes into the files) when a file has to be picked again. `heard(id)` waits for a
// voice note's transcript, since the server takes the note as one only then: true when it is
// there.
export async function sendWithFiles(pending, { confirmed = false, upload, send, patch = () => {}, heard = async () => false }) {
  const files = pending.files ?? [];
  let ids = files.map((_, i) => pending.attachmentIds?.[i] ?? null);
  let voice = pending.voice ?? null;
  for (let again = false; ; again = true) {
    // Every file is read before the first goes up: with one missing, none is uploaded.
    const todo = files.map((f, i) => i).filter(i => ids[i] === null);
    const blobs = new Map();
    for (const i of todo) blobs.set(i, isPaste(files[i]) ? pasteBlob(files[i].text) : files[i]?.blob ? await bytesOf(files[i].blob) : null);
    const lost = todo.filter(i => blobs.get(i) === null);
    if (lost.length > 0) throw lostFile(lost);
    for (const i of todo) {
      let up;
      try { up = await upload(blobs.get(i), files[i].name); } catch (err) {
        // (Never a paste: another file in its place would be the end of what he pasted.)
        if (REFUSED.has(err?.status) && !isPaste(files[i])) throw lostFile([i], String(err.message));
        throw err;
      }
      ids = ids.map((id, j) => (j === i ? up.id : id));
      // A voice note is heard anew under its new id. Not heard this time, it goes as the audio
      // and the words he has read already.
      if (voice && files[i].kind === 'audio') voice = (await heard(up.id)) ? { id: up.id } : null;
      patch({ attachmentIds: ids, voice });
    }
    try {
      return await send(sendBody({ ...pending, attachmentIds: ids, voice }, { confirmed }));
    } catch (err) {
      if (files.length === 0 || !uploadsGone(err)) throw err;
      ids = withoutGone(ids, err.body?.gone);
      patch({ attachmentIds: ids, voice });
      if (again) throw Object.assign(new Error(GONE_AGAIN), { status: 400 });
    }
  }
}

// ---- photos to add again ----

const NOT_PHOTOS = new Set(['pdf', 'audio']);
const isLost = m => Array.isArray(m?.lost) && m.lost.length > 0;

// What a bubble that didn't go says, and its button (`unsentWords`), or with a file missing
// what is missing: then there is no Send now, only the picker (`pick`).
export function unsentLine(m, now = Date.now()) {
  const written = isOldSend(m, now) ? `Written ${writtenAt(writtenOf(m), now)}` : null;
  if (!isLost(m) && m.picked === true) return { line: `${written ? `${written}. ` : ''}Ready to send.`, action: 'Send now', pick: false };
  if (!isLost(m)) return { ...unsentWords(m, now), pick: false };
  const n = m.files?.length ?? 0;
  const gone = m.lost.length;
  const noun = m.lost.every(i => !NOT_PHOTOS.has(m.files?.[i]?.kind)) ? 'photo' : 'file';
  const what = `${noun}${gone === 1 ? '' : 's'}`;
  const why = m.error ?? (gone === n ? `this page no longer has its ${what}` : `this page no longer has ${gone} of its ${n} files`);
  return {
    line: `${written ? `${written}, not sent` : 'Not sent'}: ${why.replace(/[.\s]+$/, '')}.${m.text ? ' Your words are kept.' : ''}`,
    action: m.error ? `Choose another ${noun}` : `Add the ${what} again`, pick: true
  };
}

// The bubble with newly picked files in the places of the lost ones, in order; more than were
// lost go after the others, up to the message's limit. Places still empty stay lost. With a
// voice note's audio gone the message is no voice note any more.
export function withPicked(m, ready) {
  const files = [...(m.files ?? [])];
  const ids = files.map((_, i) => (m.lost?.includes(i) ? null : m.attachmentIds?.[i] ?? null));
  const rest = [...ready];
  const lost = [];
  const voice = (m.lost ?? []).some(i => files[i]?.kind === 'audio') ? null : m.voice ?? null;
  for (const i of m.lost ?? []) {
    const next = rest.shift();
    if (next) files[i] = next; else lost.push(i);
  }
  for (const f of rest.slice(0, Math.max(0, MAX_FILES - files.length))) { files.push(f); ids.push(null); }
  return { files, attachmentIds: ids, voice, lost, picked: true, error: null, attachments: shownFiles(files, ids) };
}

// A pending bubble's files, as it draws them. One from before the page was opened again has its bytes no
// more, unless it is a paste (paste-keep.js): it says what it was.
export const shownFiles = (files, ids = []) => files.map((f, i) => ({ id: ids[i] ?? null, name: f.name, type: f.blob?.type ?? f.type, bytes: f.blob?.size ?? f.bytes }));
