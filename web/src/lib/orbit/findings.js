// What Jarvis found, on a failure's card in Needs you (board 72f95f18; server/lib/findings.mjs
// has the rules). The card of a failed job or a service that is down says whether he was told
// and when, shows his reply, and takes a Go ahead on it or typed words. What goes out is a
// chat message that names the alert and carries the sha256 of the reply as this page showed
// it (findingText); the server refuses it when the reply changed or the failure is over, and
// the words stay here.
//
// Plain functions and a small controller (createFindingsDesk) with the page's calls passed
// in, checked by web/test/orbit-findings.test.js; useFindings.js and Finding.jsx only wire and
// draw. The server's copies of findingText and proposalLines are held to these by
// server/test/findings.test.mjs.
import { REF_TEXT_MAX } from './ask-about.js';
import { sendBody, isStaleRefusal, newClientId, sha256Hex, writtenAt } from './chat.js';
import { HIDDEN_CHAR } from './markdown.js';

export const FINDINGS_POLL_MS = 30_000;
export const FINDINGS_TIMEOUT_MS = 15_000;
// The most that is read back, the chat's own cap (server MAX_PAGE_TEXT); the box takes REF_TEXT_MAX (answers.js).
export const WORDS_MAX = 8000;
export const FINDING_CHANGED = 'What Jarvis found changed. Read it again.';
// What an open card says above its buttons once something a tap would act on has changed
// (findingChange): his reply, a first one, or which failure it is about. The button under it.
export const CHANGED_WORDS = Object.freeze({ reply: FINDING_CHANGED, first: 'Jarvis has answered. Read it first.', run: 'This failure changed. Read it again.' });
export const SHOW_CHANGE = 'Show what changed';
export const FINDING_OVER = 'This failure is over, so nothing was sent.';
// The two buttons of a card whose finding is about an earlier failure (board d6cc41df).
export const LOOK_AGAIN = 'Look again';
export const GO_IF_FITS = 'Go ahead if it still fits';
// How long a card's buttons are held after its finding appears or changes while the page is
// open, and after he has been shown what changed: a finger already on its way answers nothing.
export const FINDING_HOLD_MS = 1000;
// Two `since` values this close are one failure (server/lib/findings.mjs, SAME_RUN_MS).
export const SAME_RUN_MS = 60e3;
// How long after he was told a failure with no known start takes a Go ahead (server/lib/findings.mjs).
export const UNDATED_GO_MS = 24 * 3600e3;
const MESSAGE_ID = /^m_[a-z0-9]{6,24}$/;
const STATES = new Set(['told', 'waiting', 'undelivered', 'earlier', 'off', 'held', 'soon', 'never']);
const CHECKS = new Set(['ok', 'old', 'code']);
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isId = v => typeof v === 'string' && MESSAGE_ID.test(v);
const without = (o, k) => { const { [k]: gone, ...rest } = o; void gone; return rest; };

// ---- the finding ----

// The finding as its card shows it, as one string: the reply's id and its whole text, or,
// before there is a reply, the event's id; and whether the card said it was about an earlier
// failure. Hashed here and on the server.
export const findingText = f => JSON.stringify(['finding-1', ...(f?.reply ? [f.reply.id, f.reply.text] : [f?.event ?? '', null]), ...(f?.state === 'earlier' ? ['earlier'] : [])]);
// Whether he was told of it, or of an earlier failure of the same job: words can go to him.
// An `earlier` with no event is an older server's, which sent nothing else about it.
const wasTold = f => f.state === 'told' || (f.state === 'earlier' && f.event !== null);

// What is different, for a tap on `f`, from the finding `was` he was shown: 'reply' (another one,
// or other words), 'first' (there was none), 'run' (which failure it is about, how sure that is,
// how many it answered, or whether the newest one ended alike), or null. Not how long ago
// anything was, or a time that moved by less than a run's (a job's is rounded). Nor, once the
// card says that the finding is about an earlier failure, when the newest one was: a job that
// fails every minute would keep its buttons off for good, and no tap there acts on that time
// (board 1e666903). There is no plain Go ahead, Look again is sent for the failure the server
// reads as the newest at the tap, and Go ahead if it still fits has him look at that one first.
// Nothing he could tap acts on a first finding with no reply, or on one he was not told of.
const endedAlike = f => (f.check === 'old' ? 'ok' : f.check);
export function findingChange(was, f) {
  if (!f || !wasTold(f)) return null;
  if (!was || !wasTold(was)) return f.reply ? 'first' : null;
  if (was.reply && f.reply && (was.reply.id !== f.reply.id || was.reply.text !== f.reply.text)) return 'reply';
  if (!was.reply && f.reply) return 'first';
  const same = was.event === f.event && was.state === f.state && was.maybe === f.maybe && was.asked === f.asked && was.others === f.others && was.unread === f.unread
    && (was.reply === null) === (f.reply === null) && endedAlike(was) === endedAlike(f) && sameFailure(was.failedAt, f.failedAt) && (f.state === 'earlier' || sameFailure(was.since, f.since));
  return same ? null : 'run';
}

// A reply's three lines, or null in any other shape: what broke, what he checked, and what he
// would do, after its "Would do:" (server/lib/finding-note.mjs). Only plain spaces, tabs and returns are cut from a line's ends, so a character
// that shows as nothing is still there to be shown.
export const WOULD_DO = 'Would do:';
const BLANK = new Set([' ', '\t', '\r']);
function cutBlank(line) {
  let from = 0, to = line.length;
  while (from < to && BLANK.has(line[from])) from++;
  while (to > from && BLANK.has(line[to - 1])) to--;
  return line.slice(from, to);
}
export function proposalLines(text) {
  const lines = (typeof text === 'string' ? text : '').split('\n').map(cutBlank).filter(l => l !== '');
  if (lines.length !== 3 || !lines[2].startsWith(WOULD_DO)) return null;
  const would = cutBlank(lines[2].slice(WOULD_DO.length));
  return would === '' ? null : { broke: lines[0], checked: lines[1], would };
}

// A text in pieces for drawing: plain runs, and each character that would show as nothing as
// its marker (⟦U+202E⟧). A finding may quote a log, so nothing in it is markup. Line ends and
// tabs are plain, and so are the joiners inside an emoji. The emoji pattern needs a newer
// engine than the rest of the page; without it, an emoji's joiners are marked too.
const EMOJI = (() => { try { return new RegExp('\\p{RGI_Emoji}\\ufe0f?', 'gv'); } catch { return null; } })();
const PLAIN = new Set(['\n', '\r', '\t']);
export function shownPieces(text) {
  const out = [];
  const plain = s => { if (s === '') return; const last = out[out.length - 1]; if (last && !last.hidden) last.text += s; else out.push({ text: s, hidden: false }); };
  const scan = s => {
    for (const ch of s) {
      if (PLAIN.has(ch) || !HIDDEN_CHAR.test(ch)) plain(ch);
      else out.push({ text: `⟦U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}⟧`, hidden: true });
    }
  };
  const s = typeof text === 'string' ? text : '';
  let at = 0;
  for (const m of EMOJI ? s.matchAll(EMOJI) : []) { scan(s.slice(at, m.index)); plain(m[0]); at = m.index + m[0].length; }
  scan(s.slice(at));
  return out;
}

// ---- what the server says ----

const cleanSent = s => (isObject(s) && Number.isFinite(s.at)
  ? { at: s.at, text: typeof s.text === 'string' && s.text.trim() ? s.text.slice(0, WORDS_MAX) : null, queued: s.state === 'queued' } : null);

// One failure from GET /api/findings, checked field by field; null for anything else.
export function cleanFinding(f) {
  if (!isObject(f) || typeof f.key !== 'string' || f.key === '' || !STATES.has(f.state)) return null;
  const out = { key: f.key, since: Number.isFinite(f.since) ? f.since : null, state: f.state, at: Number.isFinite(f.at) ? f.at : null, exact: f.exact === true, failedAt: Number.isFinite(f.failedAt) ? f.failedAt : null, maybe: f.state === 'earlier' && f.maybe === true, event: null, others: 0, reply: null, go: null, said: null, asked: null, check: null, unread: false, looks: false, noLook: false, noNumber: false, look: null };
  if (f.state === 'earlier' && out.at === null) return null;
  if (f.state !== 'told' && (f.state !== 'earlier' || (f.event ?? null) === null)) return out;
  if (!isId(f.event) || out.at === null) return null;
  const r = f.reply;
  if (r !== null && r !== undefined && !(isObject(r) && isId(r.id) && typeof r.text === 'string' && Number.isFinite(r.at))) return null;
  const l = isObject(f.look) && Number.isFinite(f.look.at) ? f.look : null;
  return {
    ...out, event: f.event, others: Number.isSafeInteger(f.others) && f.others > 0 ? f.others : 0,
    reply: r ? { id: r.id, at: r.at, text: r.text, editedAt: Number.isFinite(r.editedAt) ? r.editedAt : null, files: Number.isSafeInteger(r.files) && r.files > 0 ? r.files : 0 } : null,
    go: cleanSent(f.go), said: cleanSent(f.said),
    // `asked`: the reply is to a Look again. `looks`: the server takes one at all (an older one
    // says nothing of it). `look`: the newest one, and when the next may be sent; `noLook`: none
    // can be now, whatever it says, and `noNumber`: nor later, for the job has no run number at
    // all. `check`: 'ok', 'old' or 'code'. `unread`: something that was
    // known of the failure he was told of can't be read now.
    check: CHECKS.has(f.check) ? f.check : null, unread: f.unread === true, noLook: f.noLook === true, noNumber: f.noLook === true && f.noNumber === true,
    asked: r && isId(f.asked) ? f.asked : null, looks: f.look === null || l !== null,
    look: l && { at: l.at, queued: l.queued === true, answered: l.answered === true, next: Number.isFinite(l.next) ? l.next : null }
  };
}

// Whether the card offers Look again now, and whether his reply, to an earlier Look again that
// a newer failure overtook, takes a Go ahead that has him check first (server/lib/findings.mjs).
const canLook = (f, now) => f.state === 'earlier' && f.looks && !f.noLook && (f.look === null || (f.look.next !== null && now >= f.look.next));
const checkable = f => f.state === 'earlier' && f.asked !== null && f.go === null && f.reply !== null && proposalLines(f.reply.text) !== null;
const canCheck = f => checkable(f) && f.check === 'ok';
const NO_CHECK = {
  old: 'He was asked to look over 24 hours ago, so his answer is too old to go ahead on.',
  code: 'The newest failure has another exit code, or none, so there is no Go ahead on this finding.'
};

// The send's body: the chat's own (sendBody) plus `finding`.
// `kind`: words, or a button: go, check (Go ahead if it still fits) or look (Look again, which
// never carries words: the server writes the whole line Jarvis reads).
const KINDS = { words: {}, go: { go: true }, check: { go: true, check: true }, look: { again: true } };
export function findingBody({ key, shown, clientId, at, text, kind = 'words' }, { confirmed = false } = {}) {
  return { ...sendBody({ clientId, text: kind === 'look' ? '' : text, at }, { confirmed }), finding: { key, shown, ...KINDS[kind] } };
}

// A chat bubble sent from a failure's card (the server's `meta.finding` on one of the owner's
// messages), in the shape of answers.js's answerMark. Null otherwise.
export function findingMark(m) {
  const f = m?.meta?.finding;
  if (m?.from !== 'jeff' || m?.kind !== 'chat' || !isObject(f) || typeof f.go !== 'boolean') return null;
  return { tap: f.again === true ? LOOK_AGAIN : f.go ? (f.check === true ? GO_IF_FITS : 'Go ahead') : null, again: false };
}

// ---- the words ----

const sameFailure = (a, b) => (Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) <= SAME_RUN_MS : !Number.isFinite(a) && !Number.isFinite(b));

// For each way he was not told: the line on the card, and what the open card adds.
function notTold(f, now, online) {
  if (f.state === 'waiting') {
    return online ? { line: 'On its way to Jarvis', more: null }
      : { line: 'Jarvis is away and has not been told yet', more: 'He is told when he is back, if that is within 2 hours.' };
  }
  if (f.state === 'undelivered') return { line: 'Jarvis never got this one', more: 'He was away too long, or events to him were switched off in between.' };
  if (f.state === 'earlier') return { line: 'Jarvis was told of an earlier failure, not this one', more: `That was ${writtenAt(f.at, now)}. He is told again only after it recovers and fails again.` };
  if (f.state === 'off') return { line: 'Jarvis was not told: events are off', more: 'Events to him are switched off on the Mac, so he hears of no failures.' };
  if (f.state === 'held') return { line: 'Jarvis was not told of this one', more: 'It was held back: too many failures came at once, or events to him were off when it failed.' };
  if (f.state === 'soon') return { line: 'Jarvis has not been told yet', more: 'JarvisOS looks for new failures every 5 minutes.' };
  return { line: 'Jarvis is not told about this one', more: 'Failures of this kind make no event for him.' };
}

// No known start: why his finding takes no Go ahead (server/lib/findings.mjs, noGo), or null.
// It ends 24 hours after he was told; and when he was told with a known start, there is none
// until the start is known again.
const noRun = f => f.unread && !(f.since === null && f.failedAt !== null);
const noStartGo = (f, now) => (noRun(f) ? 'There is no Go ahead until it can.' : f.since !== null ? null
  : f.failedAt !== null ? 'There is no Go ahead until it is known.'
    : now - f.at >= UNDATED_GO_MS ? 'He was told over 24 hours ago, so there is no Go ahead. Type to him instead.' : null);

const sentLine = (word, s, now, online, then = 'waiting for Jarvis') => `${word} ${writtenAt(s.at, now)}, ${s.queued && !online ? 'queued until Jarvis is back' : then}`;

// What the card says of a finding about an earlier failure than its own (state `earlier`):
// which one, and why there is no Go ahead. A reply written or edited after the card's failure
// began may be about either. `maybe` (the server's, for a job): only its log's time moved, and
// another job may have written there, so nothing here says that it ran again. Where the
// newer failure's own start is not known (the server knew it by its run count or exit code,
// and the log says nothing new), nothing says which side of it a reply is on. A `maybe` whose
// start did not move is a job loaded or unloaded since. A reply to a Look again (`asked`) is
// about the failure that one named, so the card says he was asked, not told, and its Go ahead
// is the one that has him check first.
function earlierWords(f, start, now) {
  const verb = f.asked ? 'asked' : 'told';
  const none = canCheck(f) ? 'no plain Go ahead' : 'no Go ahead';
  const again = `He is told again only after it recovers and fails again${f.looks && !f.noNumber ? ', or when you ask him to look again' : ''}.`;
  const when = `${f.exact ? '' : 'after '}${writtenAt(f.at, now)}`;
  const dated = Number.isFinite(start) && (f.failedAt !== null ? Math.abs(start - f.failedAt) > SAME_RUN_MS : start > f.at);
  if (f.maybe) {
    const since = `Jarvis was ${f.asked ? 'asked about' : 'told of'} a failure${f.failedAt !== null ? ` from ${writtenAt(f.failedAt, now)}` : ''}. ${dated ? 'The job\'s log has changed' : 'The job was loaded or unloaded'} since, so`;
    const told = f.asked ? `Asked Jarvis to look again ${when}` : `Told Jarvis ${when}`;
    return f.reply ? { told, line: `Jarvis answered ${writtenAt(f.reply.at, now)}, maybe about an earlier run`, note: `${since} this may be about an earlier run, and there is ${none}.` }
      : { told, line: 'Jarvis was told of a failure, maybe not this one', note: `${since} that may have been an earlier run. ${again}` };
  }
  const service = f.key.startsWith('service:');
  const it = `an earlier ${service ? 'outage' : 'run'}`;
  const of = f.asked ? 'about' : 'of';
  const which = f.failedAt !== null ? `${it}, from ${writtenAt(f.failedAt, now)}` : `${it}, the one he was ${verb} ${of} ${when}`;
  const told = f.asked ? `Asked Jarvis to look again ${when}` : `Told Jarvis of ${it} ${when}`;
  if (!dated) {
    const what = `He was ${verb} ${of} ${it} ${when}.`;
    return f.reply ? { told, line: `Jarvis answered ${writtenAt(f.reply.at, now)}, maybe about ${it}`, note: `${what} The job has run again since, and when is not known, so this may be about either run, and there is ${none}.` }
      : { told, line: 'Jarvis was told of an earlier failure, not this one', note: `${what} ${again}` };
  }
  if (!f.reply) return { told, line: 'Jarvis was told of an earlier failure, not this one', note: `He was told of ${which}. ${again}` };
  const after = Math.max(f.reply.at, f.reply.editedAt ?? 0) >= start - SAME_RUN_MS;
  return {
    told, line: `Jarvis answered ${writtenAt(f.reply.at, now)}, ${after ? 'maybe ' : ''}about ${it}`,
    note: after ? `Jarvis was ${verb} ${of} ${which}, and wrote this after the latest one began. It may be about either, so there is ${none}.`
      : `This is about ${which}. Jarvis was not ${verb} ${of} the latest one, so there is ${none}.`
  };
}

// The Look again that waits for his reply, or null.
function lookLine(f, now, online) {
  if (f.look === null || f.look.answered) return null;
  return `Asked Jarvis to look again ${writtenAt(f.look.at, now)}, ${!f.look.queued ? 'no reply yet' : online ? 'waiting for Jarvis' : 'queued until Jarvis is back'}`;
}

// What a card draws, or null for nothing: not a paired device, a card this does not cover, or
// one whose failure is newer than the last read (the next read, within 30 s, has it).
// `line` is the one the closed card shows too. `box`: he was told, so words can go to him.
// `offer`: his reply has its three lines and no Go ahead was given for it yet. `undated`: when
// it failed is not known, so nothing says which run a finding is about. `earlier`: he was told
// of an earlier failure, and which; it takes words and no Go ahead, and stays on the card when
// the job fails once more before the next read, since it is no less about an earlier one. Such
// a card offers Look again (`again`; `asking` is the one that waits, `nextLook` says when the
// next can go), and a reply to one that a newer failure overtook offers `check`. `unsent`: his
// last send from this card did not go, which the closed card says too.
export function findingView(state, alert, now) {
  const f = state?.can === true && alert ? state.findings[alert.key] ?? null : null;
  if (!f) return null;
  const old = f.state === 'earlier' && wasTold(f);
  if (!sameFailure(f.since, alert.since) && !(old && Number.isFinite(alert.since))) return null;
  const online = state.online;
  const draft = state.drafts[f.key] ?? '';
  const said = state.notes[f.key] ?? null;
  const unsent = said?.unsent === true;
  const note = said && { text: said.text, ...(said.action ? { action: said.action } : {}) };
  const stale = state.failed === true;
  if (!wasTold(f)) return { told: false, stale, box: false, offer: false, draft, note, unsent, chat: f.state !== 'waiting' && f.state !== 'soon', ...notTold(f, now, online) };
  const before = old ? earlierWords(f, alert.since, now) : null;
  const told = before?.told ?? `${f.asked ? 'Asked Jarvis to look again' : 'Told Jarvis'} ${f.exact ? '' : 'after '}${writtenAt(f.at, now)}`;
  const asking = old ? lookLine(f, now, online) : null;
  const busy = state.busy[f.key] === true;
  const changed = state.reworded[f.key] ?? null;
  const hold = changed !== null || state.held[f.key] === true;
  const lines = f.reply ? proposalLines(f.reply.text) : null;
  const went = f.go ? sentLine('You said go ahead', f.go, now, online, old ? `on this ${f.maybe ? '' : 'earlier '}finding` : undefined) : null;
  const ended = noStartGo(f, now);
  return {
    told: true, stale, toldLine: told, earlier: before?.note ?? null,
    asking, again: canLook(f, now), check: canCheck(f),
    nextLook: old && asking === null && !f.noLook && f.look !== null && f.look.next !== null && now < f.look.next ? `You can ask him to look again after ${writtenAt(f.look.next, now)}.` : null,
    line: asking ?? before?.line ?? went ?? (f.reply ? `Jarvis answered ${writtenAt(f.reply.at, now)}` : `${told}, no reply yet`),
    more: null, lines, text: f.reply && !lines ? f.reply.text : null,
    answered: f.reply ? `Jarvis answered ${writtenAt(f.reply.at, now)}${f.reply.editedAt !== null ? `, edited ${writtenAt(f.reply.editedAt, now)}` : ''}` : null,
    files: f.reply?.files > 0 ? `${f.reply.files} file${f.reply.files === 1 ? '' : 's'} came with it. Open the Chat tab to see ${f.reply.files === 1 ? 'it' : 'them'}.` : null,
    shared: f.reply && f.others > 0 ? `Jarvis was told of ${f.others + 1} things at once, so this may be about another one.` : null,
    noCheck: checkable(f) ? NO_CHECK[f.check] ?? null : null,
    noLook: old && asking === null && f.looks && f.noLook ? (f.noNumber ? 'JarvisOS has no run number for this job. Type to him instead.' : 'JarvisOS can\'t read which run failed right now, so he can\'t be asked to look again yet.') : null,
    undated: old || (f.since !== null && !noRun(f)) ? null : `${noRun(f) ? 'JarvisOS can\'t read which run failed right now' : 'When this failed is not known'}, so this may be about an earlier run.${lines !== null && f.go === null && ended !== null ? ` ${ended}` : ''}`,
    went, wentWords: f.go?.text ?? null,
    said: f.said ? sentLine('You wrote', f.said, now, online) : null, saidWords: f.said?.text ?? null,
    offer: lines !== null && f.go === null && !old && ended === null, box: true, draft, busy, hold, canSend: !busy && !hold && draft.trim() !== '',
    // Said right above the buttons, once, with a tap that was lost to the change named.
    reworded: changed === null ? null : said?.changed === true ? said.text : CHANGED_WORDS[changed],
    note: changed !== null && said?.changed === true ? null : note, unsent
  };
}

// What was typed, or a Go ahead that did not go, for a card that has left the list: said above
// the list until discarded. A note that says all is settled goes with its card. `keys` is every alert with a card now.
export function lostFindings(state, keys) {
  const here = new Set(keys);
  const all = new Set([...Object.keys(state?.drafts ?? {}).filter(k => state.drafts[k].trim() !== ''), ...Object.keys(state?.notes ?? {}).filter(k => state.notes[k].settled !== true)]);
  return [...all].filter(k => !here.has(k)).map(k => ({
    key: k, title: state.titles[k] ?? null, text: (state.drafts[k] ?? '').trim() !== '' ? state.drafts[k] : null,
    note: state.notes[k]?.text ?? 'This failure is no longer on the list, so your words were not sent.'
  }));
}

// ---- the controller ----

// `can`: null until the first read answers, true on a paired device, false where findings
// can't be read (not paired, not the owner, a server from before the route): the cards then
// look as they did. `findings` by alert key; `drafts` the words typed and not sent; `titles`
// the card's title for each; `notes` what a send came back with; `busy` a send on its way;
// `held` a finding that appeared or changed a moment ago; `reworded` what changed since he was
// last shown it (findingChange), which keeps its buttons off until he has been (hold()).
export const NO_FINDINGS = Object.freeze({ can: null, online: true, failed: false, findings: {}, drafts: {}, titles: {}, notes: {}, busy: {}, held: {}, reworded: {} });

// `api`: { list(), send(body) }, each rejecting with an error that carries `status` and the
// answer's `body`. `onChanged` is called when the server says the failure is over (the page
// reads the dashboard again). A send belongs to the finding it was made for: Send now and Try
// again send nothing once the card shows another.
export function createFindingsDesk({ api, hash = sha256Hex, clock = () => Date.now(), newId = newClientId, onState = () => {}, onChanged = () => {}, setTimer = (fn, ms) => setTimeout(fn, ms) }) {
  let state = NO_FINDINGS;
  let loading = false;
  let sends = 0;
  const pending = new Map();   // key -> { clientId, at, text, kind, source, finding }: the last send not yet through
  const shown = new Map();     // key -> the finding he was last shown
  const holds = new Map();     // key -> the number of its newest hold, while its buttons wait
  let holdCount = 0;
  const set = patch => { state = { ...state, ...patch }; onState(state); };
  const lost = kind => `Your ${kind === 'words' ? 'words were' : kind === 'look' ? 'Look again was' : 'Go ahead was'} not sent.`;
  // What a send `p` that did not go leaves on its card: which button it was, and the newest Look
  // again the card knew then, for settle() to tell when nothing waits to be sent any more.
  const unsentNote = (p, text, more = {}) => ({ text, ...more, unsent: true, kind: p.kind, look: p.finding.look?.at ?? null, about: { event: p.finding.event, since: p.finding.since } });
  // Whether what the card shows now is another failure than the one a send was made for: it
  // began at another time, and Jarvis was not told of both as one.
  const another = (about, f) => !sameFailure(about.since, f.since) && (about.event === null || about.event !== f.event);
  const changedNote = p => unsentNote(p, `${FINDING_CHANGED} ${lost(p.kind)}`, { changed: true });
  const ALREADY = 'Go ahead was already given, so these words were not sent.';

  // A send that did not go, on a card that has it now: a Go ahead or a Look again from another
  // device, or that very send, which landed while the server's word on it was lost. The "Not
  // sent" goes then, with what a retry held. Words typed with a Go ahead that lost to another
  // one still did not go, and the card says so. `f` is the finding as it was just read.
  function settle(key, f) {
    const n = state.notes[key];
    if (!n) return;
    const p = pending.get(key) ?? null;
    const draft = state.drafts[key] ?? '';
    const same = sent => p?.text.trim() === (sent.text ?? '').trim();
    const go = (n.kind === 'go' || n.kind === 'check') && f.go !== null;
    const look = n.kind === 'look' && f.look !== null && f.look.at !== n.look;
    const words = n.kind === 'words' && f.said !== null && f.said.at !== p?.finding.said?.at && same(f.said);
    if (!go && !look && !words) return;
    const went = words || (go && same(f.go));
    pending.delete(key);
    set({
      notes: go && !went && draft.trim() !== '' ? { ...state.notes, [key]: { text: ALREADY, settled: true, unsent: true } } : without(state.notes, key),
      ...(went && draft === p.text ? { drafts: without(state.drafts, key), titles: without(state.titles, key) } : {})
    });
  }

  // By a number and not by the time, as on the answer cards (answers.js, startHold).
  function startHold(key) {
    const mine = (holdCount += 1);
    holds.set(key, mine);
    set({ held: { ...state.held, [key]: true } });
    setTimer(() => { if (holds.get(key) === mine) { holds.delete(key); set({ held: without(state.held, key) }); } }, FINDING_HOLD_MS);
  }
  // The page has just put this finding before him, from its top ("Show what changed", or a closed
  // card opened): that settles a change, and the buttons wait the same second.
  function hold(key) {
    if (state.findings[key]) shown.set(key, state.findings[key]);
    set({ reworded: without(state.reworded, key) });
    startHold(key);
  }

  // One read at a time. A read that began before a send went through may not hold it, so its
  // answer is dropped and read again.
  async function load() {
    if (loading) return;
    loading = true;
    try {
      for (;;) {
        const before = sends;
        const body = await api.list();
        if (before !== sends) continue;
        const findings = {};
        for (const raw of Array.isArray(body?.findings) ? body.findings : []) { const f = cleanFinding(raw); if (f) findings[f.key] = f; }
        const was = state.findings;
        const known = state.can === true;
        for (const [key, f] of Object.entries(findings)) settle(key, f);
        const notes = { ...state.notes };
        const reworded = {};
        const moved = [];
        for (const [key, f] of Object.entries(findings)) {
          // Against what he was last shown, not the last read: a change in small steps counts,
          // and one that is taken back leaves nothing to read.
          const before = shown.get(key) ?? null;
          const what = before === null && !known ? null : findingChange(before, f);
          if (what !== null) reworded[key] = what;
          else if (before === null || !wasTold(before)) shown.set(key, f);
          // A send that did not go was for the failure before: not a word of this one's, and
          // nothing here can send it any more. What he typed stays in the box.
          if (!state.busy[key] && notes[key]?.about && another(notes[key].about, f)) { pending.delete(key); delete notes[key]; }
          if (!known || (was[key] && findingText(was[key]) === findingText(f) && findingChange(was[key], f) === null)) continue;
          moved.push(key);
          // One held for a retry was for the finding he read; it is dropped, and said.
          const had = state.busy[key] ? null : pending.get(key) ?? null;
          if (had) { pending.delete(key); notes[key] = changedNote(had); }
        }
        set({ can: true, failed: false, online: body?.online !== false, findings, notes, reworded });
        moved.forEach(startHold);
        break;
      }
    } catch (err) {
      if ([401, 403, 404].includes(err?.status)) set({ can: false, failed: false, findings: {} });
      else set({ failed: true });
    } finally {
      loading = false;
    }
  }

  function setDraft(key, text, title = null) {
    if (typeof key !== 'string' || typeof text !== 'string') return;
    set({ drafts: { ...state.drafts, [key]: text.slice(0, REF_TEXT_MAX) }, titles: typeof title === 'string' ? { ...state.titles, [key]: title } : state.titles });
  }

  function discard(key) {
    pending.delete(key);
    set({ drafts: without(state.drafts, key), titles: without(state.titles, key), notes: without(state.notes, key) });
  }

  // `kind`: words (the Send button), or go, check or look, the three buttons; the first two take
  // anything typed with them, and Look again leaves it in the box. `confirmed`: a tap on Send now
  // or Try again. `title` is the card's, kept so a send that does not go can name it.
  async function send(key, { kind: tapped = 'words', confirmed = false, title = null } = {}) {
    const f = state.findings[key];
    if (!f || !wasTold(f) || state.busy[key] === true || holds.has(key) || key in state.reworded) return;
    const source = findingText(f);
    const had = pending.get(key) ?? null;
    if (confirmed && !had) { set({ notes: without(state.notes, key) }); return; }
    // The finding changed while that attempt was on its way: it was for the one he read.
    if (confirmed && findingChange(had.finding, f) !== null) {
      pending.delete(key);
      set({ notes: { ...state.notes, [key]: changedNote(had) } });
      return;
    }
    const kind = confirmed ? had.kind : tapped;
    if (!Object.hasOwn(KINDS, kind)) return;
    const go = kind === 'go' || kind === 'check';
    const look = kind === 'look';
    // One that did land (its answer was lost) is on the card by now: nothing to try again.
    if ((go && f.go !== null) || (look && !canLook(f, clock()))) { pending.delete(key); set({ notes: without(state.notes, key) }); return; }
    if (kind === 'go' && (f.state === 'earlier' || noStartGo(f, clock()) !== null || !f.reply || proposalLines(f.reply.text) === null)) return;
    if (kind === 'check' && !canCheck(f)) return;
    const text = look ? '' : state.drafts[key] ?? '';
    if (kind === 'words' && text.trim() === '') return;
    const at = clock();
    const p = had && had.text === text && had.kind === kind && findingChange(had.finding, f) === null ? had : { clientId: newId(at), at, text, kind, source, finding: f };
    pending.set(key, p);
    set({ busy: { ...state.busy, [key]: true }, notes: without(state.notes, key), titles: typeof title === 'string' ? { ...state.titles, [key]: title } : state.titles });
    let note = null;
    try {
      const shown = await hash(p.source);
      await api.send(findingBody({ key, shown, clientId: p.clientId, at: p.at, text: p.text, kind }, { confirmed }));
      pending.delete(key);
      sends += 1;
      const mine = { at: p.at, text: p.text.trim() ? p.text : null, queued: true };
      const cur = state.findings[key];
      const now = look ? { look: { at: p.at, queued: true, answered: false, next: null } } : go ? { go: mine } : { said: mine };
      set({
        busy: without(state.busy, key), ...(look ? {} : { drafts: without(state.drafts, key), titles: without(state.titles, key) }),
        findings: cur && findingText(cur) === p.source ? { ...state.findings, [key]: { ...cur, ...now } } : state.findings
      });
      load();
      return;
    } catch (err) {
      const body = err?.body;
      if (err?.status === 409 && body?.over === true) {
        pending.delete(key);
        note = unsentNote(p, FINDING_OVER);
        try { onChanged(); } catch { /* the page's own */ }
      } else if (err?.status === 409 && body?.changed === true) {
        pending.delete(key);
        note = changedNote(p);
        load();
      } else if (err?.status === 409 && body?.asked === true) {
        pending.delete(key);
        note = { text: 'Jarvis was asked to look again a moment ago, so nothing was sent.', settled: true };
        sends += 1;
        load();
      } else if (err?.status === 409 && body?.answered === true) {
        pending.delete(key);
        note = p.text.trim() ? { text: ALREADY, settled: true, unsent: true } : { text: 'Go ahead was already given on another device.', settled: true };
        sends += 1; // a read already on its way may be older than that one
        load();
      } else if (isStaleRefusal(err)) {
        note = unsentNote(p, `Written ${writtenAt(p.at, clock())}, not sent.`, { action: 'Send now' });
      } else if (err?.status === 401) {
        pending.delete(key);
        note = unsentNote(p, 'Not sent: this device is not paired any more.');
      } else if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
        pending.delete(key);
        note = unsentNote(p, `Not sent: ${err.message}.`);
      } else {
        note = unsentNote(p, 'Not sent: the server did not answer.', { action: 'Try again' });
      }
    }
    set({ busy: without(state.busy, key), notes: { ...state.notes, [key]: note } });
    // A read may have brought it to the card while this was on its way.
    if (state.findings[key]) settle(key, state.findings[key]);
  }

  return { load, send, setDraft, discard, hold, get state() { return state; } };
}
