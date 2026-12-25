// Question of the day (board 4ecc6e0d, NEXT §178): one "tell me about a time" question each
// weekday, on a card in Needs you that he answers by dictating. Off without config's
// `storyQuestion`.
//
// What holds:
// - The queue is another program's file (`storyQuestion.queue`), and this only reads it. The lead
//   files each answer and opens the next question with that program's own commands. A queue that
//   is missing, empty or damaged gives no question and never an error; the log says so once.
// - The questions and his answers go to paired devices alone. No log line, notification or
//   dashboard answer has a word of either, or a question's id.
// - One question a day, Monday to Friday, never between NIGHT_FROM and NIGHT_TO, whatever time he
//   picked. Until he picks one the card comes at NIGHT_TO and nothing is sent. The times are the
//   wall clock's in the zone of the device he picked on, so a change of the clocks moves nothing.
// - One notification a day at the most, with no word of the question. The day is on disk before
//   the push goes, so no restart, second device or clock set back can bring it again. A stop in
//   between loses that day's: the card is still there. A device that missed it is tried again
//   (AGAIN_MS), and nothing is sent more than LATE_MS after the time.
// - "Not today" puts the card away for the day. SKIPS_MAX of those with no answer in between stop
//   it until he turns it on again. A day without a tap counts for nothing.
// - An answer and a tap on Swap are chat messages of his (lib/chat-routes.mjs, lib/story-note.mjs):
//   the chat's store is the only place they are kept here, and what they mean for the card is
//   worked out from it. An answer is taken for any question of the queue, also one that is not open
//   any more, or has an answer: his words are never refused for being late or second.
// - The file (server/data/story.json, 0600, lib/sent-store.mjs) holds the time, its zone, the last
//   day a notification went and the days put away. One that is damaged is set aside, and he is
//   asked for the time again.
// - Since "single pane" build 60 the question is a row at the end of the Chat, there from NIGHT_TO
//   whenever he comes (STORY_TIMED false): a time in the file is read past and left as it is, and
//   no notification goes. All said above of the time holds again with STORY_TIMED true.
import { constants } from 'node:fs';
import { open as openFile } from 'node:fs/promises';
import { isAbsolute, normalize } from 'node:path';
import { createHash } from 'node:crypto';
import { STORY_ID, STORY_PARTS_MAX, storyOf } from './story-note.mjs';

const MIN = 60e3;
// Whether it comes at a time he picks, with a notification: the opposite of the page's STORY_IN_CHAT
// (web/src/lib/orbit/story-place.js), and a test holds them so. Both turn together, by a restart and
// a build of the page, and the card in Needs you is back.
export const STORY_TIMED = false;
export const STORY_WORDS = 'Today\'s question';   // all the notification says
export const STORY_TAG = 'jos-question';          // read again in web/public/sw.js
export const NIGHT_FROM = 21 * 60, NIGHT_TO = 7 * 60; // minutes of the day
export const SKIPS_MAX = 5;
export const LATE_MS = 2 * 60 * MIN;
export const SWAP_WAIT_MS = 30 * MIN;
export const STORY_PASS_MS = 20e3;
export const AGAIN_MS = Object.freeze([1, 5, 15].map(m => m * MIN));
export const QUEUE_MAX_BYTES = 512 * 1024;
export const STORY_FILE_MAX_BYTES = 16 * 1024;
const VERSION = 1;
const STATES = new Set(['queued', 'open', 'swapped', 'answered']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const errorOf = err => err?.code ?? err?.name ?? 'error';

// Config's `storyQuestion`: { queue: "/absolute/path/questions.json" }. Null for none, and for one
// that can't be used, with the line to log.
export function readStoryConfig(config) {
  const raw = config?.storyQuestion;
  if (raw === undefined || raw === null) return { queue: null, problems: [] };
  const queue = isObject(raw) ? raw.queue : null;
  if (typeof queue !== 'string' || !isAbsolute(queue) || normalize(queue) !== queue || queue.includes('\0') || !queue.endsWith('.json')) {
    return { queue: null, problems: ['storyQuestion.queue must be the absolute path of a .json file; the question of the day stays off'] };
  }
  return { queue, problems: [] };
}

// ---- the queue ----

export const questionPrint = text => createHash('sha256').update(String(text)).digest('hex').slice(0, 16);
// A question as it is drawn: no character that shows as nothing, on one line.
const shownText = s => s.replace(/[\r\n\t\u2028\u2029]+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim();

// The file's questions, or null for anything that is not a whole version 1 list with at most one
// open. Fields this does not use are not looked at.
export function queueOf(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!isObject(raw) || raw.version !== 1 || !Array.isArray(raw.questions)) return null;
  const all = new Map();
  let open = null;
  for (const [i, q] of raw.questions.entries()) {
    if (!isObject(q) || typeof q.id !== 'string' || !STORY_ID.test(q.id) || all.has(q.id) || !STATES.has(q.state) || typeof q.text !== 'string') return null;
    const words = shownText(q.text);
    if (words === '' || words.length > 500) return null;
    const asked = Date.parse(q.askedAt ?? '');
    const e = { id: q.id, no: i + 1, text: words, print: questionPrint(words), state: q.state, askedAt: Number.isFinite(asked) ? asked : null };
    all.set(e.id, e);
    if (e.state !== 'open') continue;
    if (open !== null) return null;
    open = e;
  }
  return { all, open, waiting: [...all.values()].filter(q => q.state === 'queued' || q.state === 'swapped').length };
}

// { is: 'ok', all, open, waiting }, 'missing', or 'damaged'. A regular file only, never through a
// link at its own name, and never one that waits (a FIFO) or is too long.
export async function readQueue(path) {
  let fh = null;
  try {
    fh = await openFile(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const st = await fh.stat();
    if (!st.isFile() || st.size > QUEUE_MAX_BYTES) return { is: 'damaged' };
    const buf = Buffer.alloc(st.size);
    const { bytesRead } = await fh.read(buf, 0, st.size, 0);
    const q = queueOf(buf.subarray(0, bytesRead).toString('utf8'));
    return q === null ? { is: 'damaged' } : { is: 'ok', ...q };
  } catch (err) {
    return { is: err?.code === 'ENOENT' ? 'missing' : 'damaged' };
  } finally { await fh?.close().catch(() => {}); }
}

// ---- the clock ----

const ZONE = /^[A-Za-z0-9_+/-]{1,64}$/;
const formats = new Map();
function clockIn(zone) {
  if (typeof zone !== 'string' || !ZONE.test(zone)) return null;
  if (!formats.has(zone)) {
    let f = null;
    try { f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { /* no such zone */ }
    if (formats.size >= 50) formats.clear();
    formats.set(zone, f);
  }
  return formats.get(zone);
}
// That zone's day ('2026-12-28') and minute of the day at `at`.
export function wallOf(at, zone) {
  const p = Object.fromEntries(clockIn(zone).formatToParts(at).map(x => [x.type, x.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const dayNumber = day => Math.round(Date.parse(`${day}T00:00:00Z`) / 86400e3);
export const isWeekday = day => { const d = new Date(`${day}T00:00:00Z`).getUTCDay(); return d >= 1 && d <= 5; };
// The next weekday after `day`.
export function nextWeekday(day) {
  let n = dayNumber(day);
  do n += 1; while (!isWeekday(new Date(n * 86400e3).toISOString().slice(0, 10)));
  return new Date(n * 86400e3).toISOString().slice(0, 10);
}
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const minutesOf = time => { const m = typeof time === 'string' ? TIME.exec(time) : null; return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
export const timeFits = time => { const m = minutesOf(time); return m !== null && m >= NIGHT_TO && m < NIGHT_FROM; };

// ---- his settings ----

const DAY = /^\d{4}-\d\d-\d\d$/;
const isDay = v => typeof v === 'string' && DAY.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`));
const FRESH = Object.freeze({ time: null, zone: null, setOn: null, told: null, skips: Object.freeze([]), stopped: null });
// The file's words, or null when it is not whole.
function settingsOf(raw) {
  if (raw.v !== VERSION) return null;
  const { time, zone, setOn, told, skips, stopped } = raw;
  if (!(time === null ? zone === null : timeFits(time) && clockIn(zone) !== null)) return null;
  if (![setOn, told].every(d => d === null || isDay(d)) || ![null, 'off', 'skips'].includes(stopped)) return null;
  if (!Array.isArray(skips) || skips.length > SKIPS_MAX || !skips.every(s => isObject(s) && isDay(s.day) && Number.isSafeInteger(s.at))) return null;
  return { time, zone, setOn, told, skips: skips.map(s => ({ day: s.day, at: s.at })), stopped };
}

export const STORY_GONE = 'This question is not in the list any more. Your words are still here: copy them, or send them in the Chat.';
export const STORY_UNREAD = 'The list of questions could not be read just now. Your words are still here. Try again in a minute.';
export const STORY_BUSY = 'Another send for this question is on its way. Try again in a moment.';
export const STORY_MOVED = 'The question changed since. Look again.';
export const STORY_PAUSED = 'The question of the day is paused in Switches, so this was not sent.';

// What the chat's send route asks of `service`: take(), and only while `on()`. A page that was open
// already draws the question until its next read, so the pause in Switches is asked here, at each
// send, and once more after the list was read.
export const whileOn = (service, on) => ({
  async take(story) {
    const paused = { ok: false, status: 409, why: 'paused', body: { error: STORY_PAUSED } };
    if (!on()) return paused;
    const taken = await service.take(story);
    if (!taken.ok || on()) return taken;
    taken.release();
    return paused;
  }
});

// `file` is a createReminderFile-like store ({ read, write, there, setAside }); `read()` readQueue's
// answer; `chat` the chat's store; `push(body, { only })` the push service's `question` ({ tried,
// reached, missed }), `targets()` the devices it would go to; `zone()` this machine's own zone.
export function createStoryQuestion({ file, read, chat, push = async () => ({ tried: 0, reached: 0, missed: [] }), targets = () => [], online = () => true, now = () => Date.now(), zone: home = () => Intl.DateTimeFormat().resolvedOptions().timeZone, log = console.log, timed = STORY_TIMED }) {
  let s = FRESH;
  let failSaid = false, queueSaid = null, passing = false;
  let again = null;             // { day, n, at, only }: devices that missed today's notification, in memory
  const taking = new Set();     // question ids with a send between its check and its write
  const answers = new Map();    // question id -> his answers' messages, the oldest first
  const swaps = new Map();      // question id -> his newest swap's message
  let last = null;              // his newest answer to any question
  const note = m => {
    const st = storyOf(m);
    if (st === null) return;
    if (st.swap) { swaps.set(st.id, m); return; }
    answers.set(st.id, [...(answers.get(st.id) ?? []), m]);
    last = m;
  };
  for (const m of chat.newest(chat.size)) note(m);
  chat.subscribe(e => { if (e?.type === 'message') note(e.message); });

  let queue = Promise.resolve();
  const serial = fn => { const next = queue.then(fn, fn); queue = next.catch(() => {}); return next; };
  // On disk first: a setting that could not be kept is refused, and an unkept day sends nothing.
  async function keep(patch) { const next = { ...s, ...patch }; await file.write({ v: VERSION, ...next }); s = next; }

  // Once, before the server listens.
  const load = () => serial(async () => {
    const raw = await file.read();
    if (raw.v === undefined && !await file.there()) return;
    const got = settingsOf(raw);
    if (got) { s = got; return; }
    log('story question: its settings could not be read, so the time is to be picked again; the old file is kept as story.json.damaged');
    try { await file.setAside(); } catch (err) { log(`story question: the damaged file could not be set aside (${errorOf(err)})`); }
  });

  async function questions() {
    const q = await read();
    if (q.is !== queueSaid && (q.is !== 'ok' || queueSaid !== null)) log(`story question: the list of questions ${q.is === 'ok' ? 'can be read again' : q.is === 'missing' ? 'is not there' : 'could not be read'}`);
    queueSaid = q.is === 'ok' ? null : q.is;
    return q;
  }

  // ---- how today stands ----

  const zoneNow = () => (s.zone !== null ? s.zone : clockIn(home()) ? home() : 'UTC');
  const skipsNow = () => s.skips.filter(k => last === null || k.at > last.at);
  const startOf = day => (!timed || s.time === null || s.setOn === day ? NIGHT_TO : minutesOf(s.time));
  const sentOf = m => ({ at: m.at, queued: m.state === 'queued' });

  // One word for the card, and what goes with it.
  function stand(q, at) {
    const { day, min } = wallOf(at, zoneNow());
    if (q.is === 'missing' || (q.is === 'ok' && q.open === null && q.waiting === 0)) return { mode: 'none' };
    if (s.stopped !== null) return { mode: 'stopped', why: s.stopped };
    if (!isWeekday(day) || min < startOf(day) || min >= NIGHT_FROM) return { mode: 'closed' };
    if (last !== null && wallOf(last.at, zoneNow()).day === day) return { mode: 'answered', sent: sentOf(last), next: nextWeekday(day) };
    if (s.skips.some(k => k.day === day)) return { mode: 'skipped', next: nextWeekday(day) };
    if (q.is !== 'ok') return { mode: 'unread' };
    if (q.open === null) return { mode: 'empty' };
    const had = (answers.get(q.open.id) ?? []).at(-1);
    if (had) return { mode: 'filing', sent: sentOf(had) };
    const swap = swaps.get(q.open.id);
    const mine = swap && (q.open.askedAt === null || swap.at >= q.open.askedAt) ? swap : null;
    if (mine && (mine.state === 'queued' || at - mine.at < SWAP_WAIT_MS)) return { mode: 'swapping', sent: sentOf(mine) };
    return { mode: 'ask', kept: Boolean(mine) };
  }

  function view(q, at = now()) {
    const st = stand(q, at);
    const ask = st.mode === 'ask' ? { id: q.open.id, text: q.open.text, shown: q.open.print } : null;
    return { day: wallOf(at, zoneNow()).day, ...st, question: ask, time: timed ? s.time : null, zone: s.zone, skips: skipsNow().length, to: targets().map(t => t.name), online: online() === true };
  }
  const get = async () => view(await questions());

  // ---- his taps ----

  // { time, zone } sets the time and turns it on; { on } turns it on or off; { skip, day } is Not
  // today on the day the page shows, or takes that back. Answers { ok, status, did, body }.
  const set = body => serial(async () => {
    const bad = (status, error, more = {}) => ({ ok: false, status, body: { error, ...more } });
    const keys = isObject(body) ? Object.keys(body).sort().join() : '';
    const done = async did => ({ ok: true, status: 200, did, body: { ok: true, story: await get() } });
    if (keys === 'time,zone') {
      if (minutesOf(body.time) === null || clockIn(body.zone) === null) return bad(400, 'time must be HH:MM, and zone a time zone');
      if (!timeFits(body.time)) return bad(409, 'Nothing comes between 9 PM and 7 AM. Pick a time in the day.');
      await keep({ time: body.time, zone: body.zone, setOn: wallOf(now(), body.zone).day, ...(s.stopped === null ? {} : { stopped: null, skips: [] }) });
      again = null;
      return done(`set for ${body.time}`);
    }
    if (keys === 'on' && typeof body.on === 'boolean') {
      if (body.on === (s.stopped === null)) return done('same');
      await keep(body.on ? { stopped: null, skips: [] } : { stopped: 'off' });
      again = null;
      return done(body.on ? 'turned on' : 'turned off');
    }
    if (keys === 'day,skip' && typeof body.skip === 'boolean' && isDay(body.day)) {
      const at = now();
      const q = await questions();
      const { day } = wallOf(at, zoneNow());
      const had = s.skips.some(k => k.day === day);
      if (body.day !== day) return bad(409, STORY_MOVED, { story: view(q, at) });
      if (body.skip === had) return done('same');
      if (!body.skip) { await keep({ skips: s.skips.filter(k => k.day !== day), stopped: s.stopped === 'skips' ? null : s.stopped }); return done('brought back'); }
      if (stand(q, at).mode !== 'ask') return bad(409, STORY_MOVED, { story: view(q, at) });
      const skips = [...skipsNow(), { day, at }].slice(-SKIPS_MAX);
      await keep({ skips, stopped: skips.length >= SKIPS_MAX ? 'skips' : null });
      again = null;
      return done(s.stopped === null ? 'put away for today' : `put away for today, and stopped after ${SKIPS_MAX} in a row`);
    }
    return bad(400, 'the body must be { time, zone }, { on } or { skip, day }');
  });

  // ---- an answer, or Swap, on its way into the chat (lib/chat-routes.mjs) ----

  // `story` is the send's `ref`, checked by badStory. { ok, ref, release }, or the refusal. An
  // answer is refused only when there is no such question, or the queue can't be read: he keeps his
  // words then. `release()` is called once it is stored, or was not.
  async function take(story) {
    const no = (status, error, why, more = {}) => ({ ok: false, status, why, body: { error, ...more } });
    if (taking.has(story.id)) return no(409, STORY_BUSY, 'another is on its way');
    taking.add(story.id);
    const release = () => { taking.delete(story.id); };
    try {
      const q = await questions();
      if (q.is !== 'ok') { release(); return no(503, STORY_UNREAD, 'the list can\'t be read'); }
      const it = q.all.get(story.id);
      if (!it) { release(); return no(409, STORY_GONE, 'no such question', { storyGone: true }); }
      const state = it.state === 'open' ? 'open' : it.state === 'answered' ? 'filed' : 'other';
      if (story.swap === true) {
        if (stand(q, now()).mode !== 'ask' || it !== q.open) { release(); return no(409, STORY_MOVED, 'not today\'s question any more', { story: view(q) }); }
        return { ok: true, release, ref: { type: 'story', id: it.id, no: it.no, swap: true, state } };
      }
      const part = story.part ?? 1, parts = story.parts ?? 1;
      const had = answers.has(it.id);
      return { ok: true, release, ref: { type: 'story', id: it.id, no: it.no, swap: false, state, changed: story.shown !== it.print, more: part === 1 && had, part, parts } };
    } catch (err) { release(); throw err; }
  }

  // ---- the notification ----

  function due(q, at) {
    if (s.time === null || s.stopped !== null) return null;
    const { day, min } = wallOf(at, s.zone);
    const past = (min - minutesOf(s.time)) * MIN;
    if (past < 0 || past >= LATE_MS || min < NIGHT_TO || min >= NIGHT_FROM) return null;
    // Told today, or, once the clock was set back or the zone moved, on a day still ahead. A day a
    // week ahead is a clock that was wrong.
    const ahead = s.told === null ? -1 : dayNumber(s.told) - dayNumber(day);
    const retry = again !== null && again.day === day && ahead === 0 && at >= again.at ? again : null;
    if (ahead >= 0 && ahead <= 7 && retry === null) return null;
    return stand(q, at).mode === 'ask' ? { day, retry, left: (NIGHT_FROM - min) * 60 } : null;
  }

  async function pass() {
    if (!timed || passing || s.time === null || s.stopped !== null) return;
    passing = true;
    try {
      // The queue is read only when the time and the day fit.
      if (due({ is: 'ok', open: { id: '', askedAt: null }, waiting: 1 }, now()) === null) return;
      const q = await questions();
      const job = await serial(async () => {
        const d = due(q, now());
        if (d === null || targets().length === 0) return null;
        if (d.retry) { again = null; return d; }
        try { await keep({ told: d.day }); failSaid = false; } catch (err) {
          if (!failSaid) log(`story question: the day could not be kept (${errorOf(err)}), so no notification goes`);
          failSaid = true;
          return null;
        }
        again = null;
        return d;
      });
      if (job === null) return;
      let r;
      try { r = await push({ left: job.left }, { only: job.retry?.only ?? null }); } catch { r = null; }
      const n = job.retry ? job.retry.n + 1 : 0;
      const missed = r === null ? targets().map(t => t.id) : Array.isArray(r.missed) ? r.missed : [];
      if (missed.length > 0 && AGAIN_MS[n] !== undefined) again = { day: job.day, n, at: now() + AGAIN_MS[n], only: missed };
    } finally { passing = false; }
  }

  return { load, get, set, take, pass };
}

// Why a send's `ref` of the type story is refused, or null: { type, id, shown }, with { part,
// parts } for a long answer in parts, or { type, id, swap: true }.
export function badStory(v) {
  if (!isObject(v) || typeof v.id !== 'string' || !STORY_ID.test(v.id)) return 'story must name a question by its id';
  const keys = Object.keys(v).sort().join();
  if (keys === 'id,swap,type') return v.swap === true ? null : 'swap must be true';
  if (keys !== 'id,shown,type' && keys !== 'id,part,parts,shown,type') return 'a story\'s ref must be { type, id, shown }, { type, id, shown, part, parts } or { type, id, swap }';
  if (typeof v.shown !== 'string' || !/^[0-9a-f]{16}$/.test(v.shown)) return 'shown must be the question\'s hash';
  if (v.part === undefined) return null;
  return Number.isSafeInteger(v.part) && Number.isSafeInteger(v.parts) && v.part >= 1 && v.part <= v.parts && v.parts <= STORY_PARTS_MAX ? null : `an answer is sent in ${STORY_PARTS_MAX} parts at most`;
}
