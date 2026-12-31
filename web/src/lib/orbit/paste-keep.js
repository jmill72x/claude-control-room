// What he pasted is not lost with the page (docs/readme/a-long-paste.md). A phone may end the page while he is
// in another app, and what he copied may be gone from the clipboard by then. So a message that carries a paste
// (long-paste.js), and only such a one, is also kept in this device's own storage, from the paste until the
// server says it has the message, he takes the paste out, or he discards it:
//
// - one still in the box, or set aside: its words, what it is about and the pastes;
// - one that was sent and that the server has not said it has.
//
// Opened again, the first is back in the box (out-box.js, bring), and the second is a bubble that did not go,
// under the id it had: the server knows a message by that id, so sending it again can't make a second one.
// Nothing is ever sent by itself. A photo beside the paste is not kept, only that there was one.
//
// Two pages of one device must not both bring the same message back. Each keeps its own record, under a lock
// the browser lets go of when the page ends (navigator.locks), and only a record nobody holds is taken over.
// Unpaired, the page forgets and the storage keeps, since a damaged list of devices on the server looks the
// same from here. Revoked, all of it goes, at the latest when JarvisOS is next opened there (taken-off.js).
// So does a record a week old.
// Checked by web/test/orbit-paste-keep.test.js.
import { earlier } from './chat-draft.js';
import { writtenOf } from './chat.js';
import { shownFiles } from './send-files.js';
import { isPaste, pasteFile } from './long-paste.js';

export const KEEP_PREFIX = 'jos.paste.';
export const KEEP_MS = 7 * 86400e3;
export const SOON_MS = 400; // his typing beside a paste is stored this long after it stops

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => (typeof v === 'string' ? v : '');
const id = v => (typeof v === 'string' && v !== '' ? v : null);
const time = v => (Number.isSafeInteger(v) ? v : null);
const carries = files => (files ?? []).some(isPaste);

// ---- one message, as it is stored and as it comes back ----

// `had` is what was stored with the same words, if any: `at` stays the time of his newest ones.
export function packBox(d, had, now) {
  if (!d || !carries(d.files)) return null;
  const pastes = d.files.filter(isPaste).map(f => f.text);
  return { text: d.text, replyTo: d.replyTo, ref: d.ref, was: d.was, written: d.written, at: had?.at ?? now, pastes, others: d.files.length - pastes.length };
}
// { draft, others }. Words from before count as written then, so an old "yes" is not a new one (chat-draft.js).
export function openBox(b) {
  const words = text(b.text);
  return {
    draft: { text: words, files: b.pastes.map(pasteFile), replyTo: id(b.replyTo), ref: isObject(b.ref) ? b.ref : null, was: isObject(b.was) ? b.was : null, written: words.trim() === '' ? time(b.written) : earlier(time(b.written), time(b.at)) },
    others: Number.isSafeInteger(b.others) ? b.others : 0
  };
}
export function packSend(m) {
  if (!m || !carries(m.files)) return null;
  return {
    clientId: m.clientId, at: m.at, written: m.written ?? null, text: m.text, replyTo: m.replyTo ?? null, ref: m.ref ?? null, device: m.device ?? null, voice: m.voice ?? null, attachmentIds: m.attachmentIds ?? [],
    files: m.files.map(f => (isPaste(f) ? { paste: f.text } : { name: f.name, kind: f.kind ?? null, type: f.blob?.type ?? f.type ?? '', bytes: f.blob?.size ?? f.bytes ?? 0 }))
  };
}
export const CLOSED = 'JarvisOS closed before the Mac said it has this. A second try can\'t send it twice.';
export function openSend(s) {
  const files = s.files.map(f => (typeof f.paste === 'string' ? pasteFile(f.paste) : { name: text(f.name), kind: id(f.kind) ?? undefined, type: text(f.type), bytes: Number(f.bytes) || 0, blob: null }));
  const attachmentIds = files.map((_, i) => id(s.attachmentIds?.[i]));
  return {
    clientId: s.clientId, id: null, seq: null, at: s.at, from: 'jeff', kind: 'chat', text: text(s.text), replyTo: id(s.replyTo), device: id(s.device),
    attachments: shownFiles(files, attachmentIds), editedAt: null, state: null, failed: true, stale: false, error: CLOSED, lost: [], picked: false, files, attachmentIds,
    voice: id(s.voice?.id) ? { id: s.voice.id } : null, ref: isObject(s.ref) ? s.ref : null, written: time(s.written)
  };
}
// Whether the thread has it already: the server keeps the time of the tap (`tappedAt`) with a message.
export const inThread = (m, list) => (list ?? []).some(x => Number.isInteger(x?.seq) && x.from === 'jeff' && x.meta?.tappedAt === writtenOf(m) && x.attachments?.length === m.files.length);

const goodBox = (b, now) => isObject(b) && Array.isArray(b.pastes) && b.pastes.length > 0 && b.pastes.every(p => typeof p === 'string') && time(b.at) !== null && now - b.at < KEEP_MS;
const goodSend = (s, now) => isObject(s) && id(s.clientId) !== null && time(s.at) !== null && now - s.at < KEEP_MS && Array.isArray(s.files) && s.files.every(isObject) && s.files.some(f => typeof f.paste === 'string');
// A stored record, with what is damaged or too old left out; null when nothing of it is good.
export function readRecord(raw, now) {
  let r;
  try { r = JSON.parse(raw); } catch { return null; }
  if (!isObject(r) || r.v !== 1) return null;
  const boxes = (Array.isArray(r.boxes) ? r.boxes : []).filter(b => goodBox(b, now));
  const sends = (Array.isArray(r.sends) ? r.sends : []).filter(s => goodSend(s, now));
  return boxes.length + sends.length > 0 ? { boxes, sends } : null;
}
const written = ({ boxes, sends }) => JSON.stringify({ v: 1, boxes, sends });

// ---- the page's own record ----

export function createPasteKeep({ store, locks = null, now = Date.now, newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`, setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t) }) {
  let on = false;           // nothing is stored before the server has said that this device is paired
  let key = null, letGo = () => {};
  let box = null, aside = null;
  let sends = new Map();
  let saved = true, timer = null;
  let taken = new Set();    // records that came back and are still stored, since this page can't store them itself
  const listeners = new Set();

  // This page's name for its record, held for as long as the page lives.
  function begin() {
    key = `${KEEP_PREFIX}${newId()}`;
    if (!locks) return;
    const mine = new Promise(ok => { letGo = ok; });
    Promise.resolve().then(() => locks.request(key, () => mine)).catch(() => {});
  }
  function say(ok) {
    if (ok === saved) return;
    saved = ok;
    for (const fn of [...listeners]) fn();
  }
  function save() {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (!on) return;
    const boxes = [box, aside].filter(Boolean);
    try {
      if (boxes.length + sends.size === 0) store().removeItem(key);
      else store().setItem(key, written({ boxes, sends: [...sends.values()] }));
      say(true);
    } catch { say(false); }
  }
  const pastes = b => b?.pastes ?? [];
  const same = (a, b) => pastes(a).length === pastes(b).length && pastes(a).every((p, i) => p === pastes(b)[i]);

  // Runs `fn` on a record no living page holds. A browser with no locks can't tell, so it is taken.
  async function ifFree(name, fn) {
    if (!locks) return fn();
    let asked = false;
    try { return await locks.request(name, { ifAvailable: true }, lock => { asked = true; return lock ? fn() : undefined; }); } catch (err) { if (asked) throw err; return fn(); }
  }
  function others() {
    try { const s = store(); return Array.from({ length: s.length }, (_, i) => s.key(i)).filter(k => typeof k === 'string' && k.startsWith(KEEP_PREFIX) && k !== key); } catch { return []; }
  }
  begin();

  return {
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
    saved: () => saved,
    flush: () => { if (timer !== null) save(); },
    // The draft and the message set aside, at each change of either. A paste that comes or goes is stored
    // at once, his words a moment after he stops.
    boxes(draft, set) {
      // (Set aside or put back, a message keeps the time it had.)
      const had = d => [box, aside].find(b => b !== null && b.text === d?.text) ?? null;
      const nextBox = packBox(draft, had(draft), now()), nextAside = packBox(set, had(set), now());
      if (nextBox === null && nextAside === null && box === null && aside === null) return;
      const soon = same(box, nextBox) && same(aside, nextAside);
      box = nextBox;
      aside = nextAside;
      if (!soon) { save(); return; }
      if (timer !== null) clearTimer(timer);
      timer = setTimer(save, SOON_MS);
    },
    // A message with a paste on its way, or one whose files changed; the ids of its uploads; and the end of
    // it: the server has it, he discarded it, or it went back to the box.
    sending(m) { const s = packSend(m); if (s === null) return; sends.set(s.clientId, s); save(); },
    patch(clientId, { attachmentIds }) { const s = sends.get(clientId); if (!s || !attachmentIds) return; sends.set(clientId, { ...s, attachmentIds }); save(); },
    done(clientId) { if (sends.delete(clientId)) save(); },
    // This device is paired. What pages that have ended left behind comes back: each box to `bring(draft, others)`,
    // which answers whether it took it, each send to `back(message)`. What nobody took stays stored.
    async open({ bring, back }) {
      on = true;
      for (const name of others().filter(k => !taken.has(k))) {
        await ifFree(name, () => {
          let raw = null;
          try { raw = store().getItem(name); } catch { return; }
          if (raw === null || !on || taken.has(name)) return;
          const r = readRecord(raw, now());
          const left = [];
          for (const s of r?.sends ?? []) { sends.set(s.clientId, s); back(openSend(s)); }
          if ((r?.sends.length ?? 0) > 0) save();
          for (const b of r?.boxes ?? []) { const o = openBox(b); if (!bring(o.draft, o.others)) left.push(b); }
          // Stored again under this page's name before the old one goes. If that failed, the old one stays.
          if (!saved) { taken.add(name); return; }
          try { if (left.length > 0) store().setItem(name, written({ boxes: left, sends: [] })); else store().removeItem(name); } catch { /* it stays, and comes again */ }
        });
      }
    },
    // No longer known to be paired: the page has none of it, the storage keeps it for the next pairing.
    hide() {
      if (timer !== null) save();
      on = false;
      box = null;
      aside = null;
      sends = new Map();
      taken = new Set();
      say(true);
      letGo();
      begin();
    },
    // Taken off the list of devices: it goes for good.
    forget() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      on = false;
      for (const name of [key, ...others()]) try { store().removeItem(name); } catch { /* nothing kept */ }
    }
  };
}
