// Question of the day (board 4ecc6e0d, NEXT §178): one "tell me about a time" question each weekday,
// answered by dictating. It stands at the end of the Chat now (story-row.js), and on the card in Needs
// you while story-place.js says so; both draw from this file. The server has the rules of when it
// comes (server/lib/story-question.mjs); this file words the card, cuts a long answer in parts and
// holds what he typed (createStoryDesk). Checked by web/test/orbit-story-question.test.js.
//
// His words are never lost here:
// - Every change of the box is in this device's storage before the next one, with the question it
//   answers, so a reload, a closed tab or a new build has them. A page that can't store says so.
//   The box takes them whatever else is on its way, but for the send of that same answer.
// - The storage is the device's, not the page's: another page of it may have written since. So it is
//   read again when the card comes in sight and before each write, Send and Discard, and only what
//   this page could not store there stands against it.
// - They leave the box only when the server has said that it stored them, or when he taps Discard
//   twice. Whatever becomes of the question meanwhile (another day, a swap, an answer from another
//   device), words not sent stay in sight with a Send of their own.
// - A send that had no answer goes again under the same id, so it is stored once.
// - An answer longer than one message goes in parts, one after another, each taken out of the box
//   as it is stored. Put together again they are what he wrote, to the letter.
import { clock } from './page.js';
import { newClientId } from './chat.js';
import { earlier } from './chat-draft.js';

export const PART_MAX = 5000;          // the server's STORY_PART_MAX and STORY_PARTS_MAX (a test holds them equal)
export const PARTS_MAX = 8;
export const SKIPS_MAX = 5;
export const STORY_POLL_MS = 60_000;
export const STORY_TIMEOUT_MS = 15_000;
export const STORY_KEY = 'jos-story-1';
// After a tap, and when what stands on the card changes, its buttons wait this long: another one
// may stand under his finger then.
export const HOLD_MS = 700;
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/, PRINT = /^[0-9a-f]{16}$/, DAY = /^\d{4}-\d\d-\d\d$/, TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// ---- an answer in parts ----

// Cut at the end of a paragraph, else of a sentence, else between two words, in the last third of
// what fits; a text with none of those is cut where it must be, never inside a character. The
// parts joined are the text. A part of nothing but blanks is left out.
//
// `left` is how many parts there may still be. Short parts could need more of them than that, so a
// part is never shorter than what the ones after it, all full, could not hold: a text that fits in
// full parts fits. A cut hangs on nothing but the text from there on and the parts left, so an
// answer sent on after a failure is cut where it was the first time.
function chunks(whole, left = PARTS_MAX) {
  const text = String(whole), out = [];
  let at = 0;
  const add = end => { if (text.slice(at, end).trim() !== '') out.push({ text: text.slice(at, end), end }); at = end; };
  while (text.length - at > PART_MAX) {
    const must = text.length - at - (left - 1 - out.length) * PART_MAX;
    const from = Math.max(Math.floor(PART_MAX * 2 / 3), must <= PART_MAX ? must : 0);
    const room = text.slice(at + from, at + PART_MAX);
    let cut = -1;
    for (const at of [/\n\s*\n/g, /[.!?…]["'”’)]*\s+/g, /\s+/g]) {
      for (const m of room.matchAll(at)) cut = from + m.index + m[0].length;
      if (cut !== -1) break;
    }
    if (cut === -1) cut = /[\uD800-\uDBFF]/.test(text[at + PART_MAX - 1]) ? PART_MAX - 1 : PART_MAX;
    add(at + cut);
  }
  add(text.length);
  if (out.length > 0) out.at(-1).end = text.length;
  return out;
}
export const splitParts = (text, left) => chunks(text, left).map(c => c.text);

// ---- what the server says ----

const sentOf = s => (isObject(s) && Number.isSafeInteger(s.at) ? { at: s.at, queued: s.queued === true } : null);
const MODES = new Set(['ask', 'answered', 'skipped', 'filing', 'swapping', 'empty', 'unread', 'stopped', 'closed', 'none']);
// GET /api/story's `story`, checked field by field; null for anything else.
export function cleanStory(raw) {
  if (!isObject(raw) || !MODES.has(raw.mode) || !DAY.test(raw.day) || !Array.isArray(raw.to)) return null;
  const q = raw.question;
  const question = isObject(q) && ID.test(q.id) && PRINT.test(q.shown) && typeof q.text === 'string' && q.text !== '' ? { id: q.id, shown: q.shown, text: q.text.slice(0, 500) } : null;
  if (raw.mode === 'ask' && question === null) return null;
  return {
    mode: raw.mode, day: raw.day, question: raw.mode === 'ask' ? question : null, sent: sentOf(raw.sent), kept: raw.kept === true,
    next: DAY.test(raw.next) ? raw.next : null, why: raw.why === 'skips' ? 'skips' : 'off',
    time: TIME.test(raw.time) ? raw.time : null, zone: typeof raw.zone === 'string' ? raw.zone.slice(0, 64) : null,
    skips: Number.isSafeInteger(raw.skips) ? raw.skips : 0, online: raw.online === true,
    to: raw.to.filter(n => typeof n === 'string').map(n => n.slice(0, 40))
  };
}

// ---- the words ----

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const dayNumber = day => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400e3);
export const dayWord = (day, today) => (dayNumber(day) - dayNumber(today) === 1 ? 'tomorrow' : `on ${DAYS[new Date(`${day}T00:00:00Z`).getUTCDay()]}`);
export const timeWord = time => { const [h, m] = time.split(':').map(Number); return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const names = to => (to.length < 2 ? to.join('') : `${to.slice(0, -1).join(', ')} and ${to.at(-1)}`);
export const FIRST_TIME = '09:00';
export const TIME_FROM = '07:00', TIME_TO = '20:59';
export const timeProblem = time => (!TIME.test(time) ? 'Pick a time.' : time < TIME_FROM || time > TIME_TO ? 'Pick a time between 7 AM and 9 PM.' : null);
export const goesTo = to => (to.length === 0
  ? 'No device gets notifications now, so the question will only stand here. Turn them on in the chat\'s settings.'
  : `The notification goes to ${names(to)}. It says "Today's question" and nothing else.`);
const nextWords = said => `The next question comes ${dayWord(said.next, said.day)}${said.time ? ` at ${timeWord(said.time)}` : ''}.`;
const waits = said => (said.sent?.queued && !said.online ? ' Jarvis is away and gets it when he is back.' : '');

// The one line of a card with no question on it, with the word of its button; null for nothing.
export function storyLine(said, here = null) {
  switch (said.mode) {
    case 'stopped': return { line: said.why === 'skips' ? `The question of the day is paused, after ${SKIPS_MAX} times "Not today" in a row.` : 'The question of the day is off.', act: 'on' };
    case 'answered': return { line: `Your answer went to Jarvis at ${clock(said.sent?.at)}.${waits(said)} ${said.next ? nextWords(said) : ''}`.trim(), time: true };
    case 'skipped': return { line: `Not today. ${said.next ? nextWords(said) : ''}`.trim(), act: 'back', time: true };
    case 'filing': return { line: `Jarvis still has to save your answer from ${sentDay(said, here)}. The next question comes after that.${waits(said) || ' If this stays here, tell him in the Chat.'}`, time: true };
    case 'swapping': return { line: `Jarvis is picking another question.${waits(said)}` };
    case 'empty': return { line: 'There is no question yet today. Jarvis puts the next one here.' };
    case 'unread': return { line: 'Today\'s question can\'t be read just now.' };
    default: return null;
  }
}
const sentDay = (said, here) => { const d = new Date(said.sent?.at ?? here ?? 0); return DAYS[d.getDay()]; };

export const LONG_NOTE = 'Talk as long as you like, up to about 45 minutes. Your words stay on this device until Jarvis has them.';
export const TOO_LONG = `This is longer than one answer can be (${(PART_MAX * PARTS_MAX).toLocaleString('en-US')} characters). Nothing is lost: move the end to another place, then send.`;
export const NOT_KEPT = 'This page can\'t keep your words if it closes. Send them before you leave it.';
export const LEFT_NOTE = 'You have not sent this yet. Send still saves it with that question.';
export const OFF_NOTE = 'The question of the day is off on the server, so this can\'t be sent. Your words are still here.';
export const UNSURE = 'No answer came back, so this may have gone or not. Tap Send again before you change anything: it is saved only once.';
export const INTERRUPTED = 'The page closed while this was being sent. Tap Send again before you change anything: it is saved only once.';
export const LATE = 'This took too long on its way, so it was not sent. Tap Send again.';
export const wordCount = text => (String(text).match(/\S+/g) ?? []).length;

// Under his message's bubble in the Chat, or null for one that is no answer to a question.
export function storyMark(m) {
  const r = m?.meta?.ref;
  if (!isObject(r) || r.type !== 'story') return null;
  return r.swap === true ? 'question of the day' : `answered the question of the day${r.parts > 1 ? `, part ${r.part} of ${r.parts}` : ''}`;
}

// ---- the card ----

const partsLeft = d => chunks(d.text, PARTS_MAX - d.done).length;
function boxOf(d, q, { today, off, busy, held }) {
  const text = d?.text ?? '';
  const blank = text.trim() === '';
  const n = blank ? 0 : partsLeft(d);
  const tooLong = (d?.done ?? 0) + n > PARTS_MAX;
  const sending = busy === (d?.id ?? q.id);
  const total = (d?.done ?? 0) + n;
  return {
    id: q.id, question: q.text, shown: q.shown, today, text, blank, sending, tooLong,
    // `any`: there is something in the box, so Swap and Not today are not there.
    any: !blank || (d?.done ?? 0) > 0, words: wordCount(text),
    canSend: !blank && !tooLong && !off && busy === null && !held,
    label: sending ? (d.parts > 1 ? `Sending ${d.done + 1} of ${d.parts}…` : 'Sending…') : 'Send',
    note: off ? OFF_NOTE : tooLong ? TOO_LONG : d?.note ?? null,
    more: !sending && !tooLong && total > 1 ? (d.done > 0 ? `${d.done} of ${total} parts are with Jarvis. The rest is here.` : `This is long, so it goes to Jarvis in ${total} parts, one after another.`) : null,
    left: !today && !off ? LEFT_NOTE : null
  };
}

// The same for the Chat's message box while he answers there (story-row.js). `ref` is the draft's, with
// the question's words as he read them.
export const answerBox = (state, ref) => boxOf(state.drafts[ref.id] ?? null, { id: ref.id, text: ref.title, shown: ref.shown }, {
  today: state.can === true && state.said?.question?.id === ref.id, off: state.off === true, busy: state.busy, held: state.held
});

// What stands in Needs you, or null for nothing. `boxes` first the question of today, then words
// for other questions that have not gone.
export function storyView(state, now = Date.now()) {
  if (state.can !== true && state.off !== true) return null;
  const said = state.can === true ? state.said : null;
  const q = said?.question ?? null;
  const env = { off: state.off === true, busy: state.busy, held: state.held };
  const drafts = Object.values(state.drafts);
  const boxes = [
    ...(q ? [boxOf(state.drafts[q.id] ?? null, q, { ...env, today: true })] : []),
    ...drafts.filter(d => d.id !== q?.id).sort((a, b) => b.edited - a.edited).map(d => boxOf(d, { id: d.id, text: d.question, shown: d.shown }, { ...env, today: false }))
  ];
  const line = said ? storyLine(said, now) : null;
  if (boxes.length === 0 && line === null) return null;
  return {
    boxes, line, held: state.held || state.busy !== null, note: state.note, unkept: !state.saved && drafts.length > 0,
    again: q !== null && said.kept ? 'Jarvis has not put another question here yet, so this one is back.' : null,
    pause: q !== null && said.skips >= SKIPS_MAX - 1 ? 'One more "Not today" pauses the questions.' : null,
    time: said === null ? null : { value: said.time, first: said.time === null, show: q !== null || line?.time === true, to: said.to, line: said.time === null ? null : `Weekdays at ${timeWord(said.time)}` }
  };
}

// ---- the desk ----

const TAP = '*'; // `busy` while a tap other than Send is on its way; else it is the id of the answer being sent
export const NO_STORY = Object.freeze({ can: null, off: false, said: null, drafts: Object.freeze({}), saved: true, busy: null, held: false, note: null, mine: 0 });

// A draft as it is kept, or null for one that is not whole.
function draftOf(d) {
  if (!isObject(d) || !ID.test(d.id) || !PRINT.test(d.shown) || typeof d.question !== 'string' || typeof d.text !== 'string' || d.text === '') return null;
  const whole = v => Number.isSafeInteger(v) && v >= 0;
  return {
    id: d.id, shown: d.shown, question: d.question.slice(0, 500), text: d.text, edited: whole(d.edited) ? d.edited : 0,
    done: whole(d.done) && d.done < PARTS_MAX ? d.done : 0, parts: whole(d.parts) ? d.parts : 0,
    key: typeof d.key === 'string' && /^p_[0-9a-z]+_[0-9a-z]{6}$/.test(d.key) ? d.key : null, at: whole(d.at) ? d.at : null,
    tried: d.tried === true, note: typeof d.note === 'string' ? d.note.slice(0, 300) : null
  };
}

// `api` is { get, set, send }, an error of theirs with `status` and `body`; `store` a Storage;
// `zone` this device's zone. One for the page: it outlives the card, which goes with its tab.
export function createStoryDesk({ api, store, now = Date.now, zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = NO_STORY;
  let taps = 0, holds = 0, reading = null;
  let hidden = true; // no word of his is drawn until the server has said that this device is paired
  let gone = 0;      // moves on at each hide(): a send or a read from before it changes nothing
  const unkept = new Set(); // ids whose last change here is not in the storage
  const listeners = new Set();
  const set = patch => { state = { ...state, ...patch }; for (const fn of [...listeners]) fn(); };
  const hold = () => { holds += 1; set({ held: true }); setTimer(() => { holds -= 1; set({ held: holds > 0 }); }, HOLD_MS); };

  // What the storage has: {} for nothing, null when it can't be read or is damaged.
  function kept() {
    try {
      const text = store().getItem(STORY_KEY);
      if (text === null) return {};
      const raw = JSON.parse(text);
      if (!isObject(raw) || raw.v !== 1 || !Array.isArray(raw.drafts)) return null;
      return Object.fromEntries(raw.drafts.map(draftOf).filter(Boolean).map(d => [d.id, d]));
    } catch { return null; }
  }
  // The drafts as they are now: the storage's, with this page's own where it could not store, and
  // of the answer it is sending. A note that stands here on the same words stays.
  function current() {
    const there = kept();
    if (there === null) return { ...state.drafts };
    const out = Object.fromEntries(Object.entries(there).map(([id, d]) => {
      const was = state.drafts[id];
      return [id, d.note === null && was?.note && was.text === d.text && was.key === d.key ? { ...d, note: was.note } : d];
    }));
    for (const id of state.busy === null ? unkept : [...unkept, state.busy]) {
      if (state.drafts[id]) out[id] = state.drafts[id]; else delete out[id];
    }
    return out;
  }
  // One draft, or null to take it out. The box and the storage together, every time.
  function put(id, draft, patch = {}) {
    const drafts = current();
    if (draft === null) delete drafts[id]; else drafts[id] = draft;
    let saved = true;
    try {
      const list = Object.values(drafts);
      if (list.length === 0) store().removeItem(STORY_KEY);
      else {
        const text = JSON.stringify({ v: 1, drafts: list });
        store().setItem(STORY_KEY, text);
        saved = store().getItem(STORY_KEY) === text;
      }
    } catch { saved = false; }
    if (saved) unkept.clear(); else unkept.add(id);
    set({ drafts, saved, ...patch });
  }
  const change = (id, patch, more) => put(id, { ...state.drafts[id], ...patch }, more);

  function take(raw, { own = false } = {}) {
    const said = cleanStory(raw);
    if (said === null) return false;
    const was = state.said;
    if (hidden) { hidden = false; set({ drafts: interrupted(kept() ?? {}) }); }
    set({ can: true, off: false, said, ...(own ? { mine: state.mine + 1 } : {}) });
    if (was !== null && (was.mode !== said.mode || was.question?.id !== said.question?.id)) hold();
    return true;
  }
  // What a page that closed in the middle of a send left behind.
  const interrupted = drafts => Object.fromEntries(Object.entries(drafts).map(([id, d]) => [id, d.tried && d.note === null ? { ...d, note: INTERRUPTED } : d]));

  // Unpaired, or not known to be paired any more: nothing is drawn. The words stay in this device's
  // storage and come back with the pairing, since a damaged list of devices on the server looks
  // the same from here.
  function hide() { gone += 1; hidden = true; unkept.clear(); set({ ...NO_STORY, can: false, mine: state.mine, held: state.held }); }
  // Taken off the list of devices by the owner: they go for good.
  function forget() { try { store().removeItem(STORY_KEY); } catch { /* nothing kept */ } hide(); }

  // Words that have not gone stay in sight.
  const switchedOff = () => set({ can: false, off: !hidden, said: null });
  // Answers whether what stands here now is the server's word of this moment, or a newer tap's.
  async function read() {
    const from = taps, begun = gone;
    try {
      const body = await api.get();
      if (from !== taps || begun !== gone) return true;
      if (body?.story === null) switchedOff();
      else if (!take(body?.story)) set({ can: false });
      return true;
    } catch (err) {
      if (begun !== gone) return true;
      if (err?.status === 401 || err?.status === 403) hide();
      else if (err?.status === 404) switchedOff(); // a server from before this
      else return false;
      return true;
    }
  }
  const load = () => (reading ??= read().finally(() => { reading = null; }));

  // Another page of this device may have changed the words, now or while this one was out of sight.
  function sync() {
    if (hidden) return;
    const drafts = current();
    if (JSON.stringify(drafts) !== JSON.stringify(state.drafts)) set({ drafts });
  }
  // Whether the box still shows what the device has; if not it does now, and the tap was for other
  // words than those, so nothing happens on it.
  function stands(id) {
    const text = state.drafts[id]?.text;
    if (text === undefined) return false;
    sync();
    if (state.drafts[id]?.text === text) return true;
    hold();
    return false;
  }

  // `q` is the box: { id, shown, question }. Answers whether it was taken. `written`: when he said them,
  // for a voice note that had failed; the draft is as old as that until he writes on.
  function write(q, text, written = null) {
    if (state.busy === q.id || hidden) return false;
    const was = state.drafts[q.id] ?? null;
    if (text === '' && !(was?.done > 0)) { put(q.id, null); return true; }
    // Other words are another message: a new id, and no note about the last try.
    const fresh = was === null || was.text !== text ? { key: null, at: null, tried: false, note: null } : {};
    const base = was ?? { id: q.id, shown: q.shown, question: q.question, done: 0, parts: 0 };
    put(q.id, { ...base, text, edited: earlier(now(), written), ...fresh });
    return true;
  }

  async function send(id) {
    if (state.busy !== null || state.held || !stands(id)) return;
    let d = state.drafts[id];
    const whole = d.text, parts = chunks(whole, PARTS_MAX - d.done);
    if (parts.length === 0 || d.done + parts.length > PARTS_MAX) return;
    const begun = gone, again = d.tried;
    const at = d.at ?? now();
    taps += 1;
    change(id, { key: d.key ?? newClientId(at), at, tried: true, note: null, parts: d.done + parts.length }, { busy: id, note: null, mine: state.mine + 1 });
    try {
      for (let i = 0; i < parts.length; i++) {
        d = state.drafts[id];
        await api.send({
          clientId: `${d.key}_${d.done + 1}`, text: parts[i].text, composedAt: at, confirmed: again,
          ref: { type: 'story', id, shown: d.shown, ...(d.parts > 1 ? { part: d.done + 1, parts: d.parts } : {}) }
        });
        const rest = whole.slice(parts[i].end);
        if (begun !== gone) { dropStored(d, rest); return; }
        if (rest === '') put(id, null);
        else change(id, { text: rest, done: d.done + 1 });
      }
      // Today's has its answer: the question is not asked again while the server is read for the rest.
      set({ busy: null, ...(state.said?.question?.id === id ? { said: { ...state.said, mode: 'answered', question: null, kept: false, next: null, sent: { at: now(), queued: false } } } : {}) });
    } catch (err) {
      if (begun !== gone) return;
      if (err?.status === 401) { hide(); return; }
      const words = typeof err?.body?.error === 'string' ? err.body.error : null;
      change(id, { note: !err?.status ? UNSURE : err.body?.stale === true ? LATE : words !== null ? `Not sent. ${words[0].toUpperCase()}${words.slice(1)}` : `Not sent: the server answered ${err.status}. Your words are still here.` }, { busy: null });
    }
    taps += 1;
    hold();
    await load();
  }
  // A part that was stored although the page was hidden meanwhile: it must not come back.
  function dropStored(d, rest) {
    const all = kept();
    if (!all?.[d.id]) return;
    const { [d.id]: was, ...others } = all;
    const list = Object.values(rest === '' ? others : { ...others, [d.id]: { ...was, text: rest, done: d.done + 1 } });
    try { if (list.length === 0) store().removeItem(STORY_KEY); else store().setItem(STORY_KEY, JSON.stringify({ v: 1, drafts: list })); } catch { /* it is stored once all the same */ }
  }

  const discard = id => { if (state.busy === null && !state.held && stands(id)) { put(id, null, { mine: state.mine + 1 }); hold(); } };

  // His other taps: { time }, { on }, { skip }, { swap }. Answers whether it went.
  async function tap(what) {
    if (state.busy !== null || state.held || state.said === null) return false;
    const begun = gone;
    taps += 1;
    set({ busy: TAP, note: null, mine: state.mine + 1 });
    let went = false;
    try {
      const at = now();
      const q = state.said.question;
      const body = what.swap
        ? await api.send({ clientId: newClientId(at), text: '', composedAt: at, ref: { type: 'story', id: q?.id, swap: true } })
        : await api.set(what.time ? { time: what.time, zone: zone() } : what.on !== undefined ? { on: what.on } : { skip: what.skip, day: state.said.day });
      if (begun !== gone) return false;
      went = true;
      set({ busy: null });
      take(body?.story, { own: true });
    } catch (err) {
      if (begun !== gone) return false;
      if (err?.status === 401) { hide(); return false; }
      take(err?.body?.story, { own: true });
      set({ busy: null, note: `Not saved. ${typeof err?.body?.error === 'string' ? err.body.error : 'The server did not answer.'}` });
    }
    taps += 1;
    hold();
    if (what.swap || !went) await load();
    return went;
  }

  return { get: () => state, subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); }, load, sync, write, send, discard, tap, hide, forget };
}
