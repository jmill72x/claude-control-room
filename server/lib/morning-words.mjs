// The words the Listen button on This morning reads (GET /api/morning-words, then the
// Mac's voice at /api/chat/speech/w_<id>): what needs the owner today, what broke, what is
// due soon, in about a minute.
//
// The words are made here, from what this server already holds: the board, the alerts it
// raises now, and whether today's brief came. No model writes them, and nothing the page
// sends is in them. The page is handed the words with an id and can only ask for that id
// to be read, so a page can never have the Mac speak text of its own (chat-speech.mjs has
// the same rule for a chat message).
//
// The board and the alerts are read as they are now, not from the brief's own list: an item
// answered since 07:30 is left out, and the words are the same whichever of its two forms
// the brief is in. Of the brief only three things are read: that it came today, whether it
// says part of it is missing, and its count of post drafts (while the review page's own
// folder is not set up here).
//
// Two rules the words keep (Ultron's review of the first build):
// - They never say all is well over something they left out. Whatever Needs you shows is
//   named or counted, and a read that failed is said, before "That’s it". An approval card,
//   a session's question and a local script's alert are counts alone, never their words.
// - A title, a job's name and a service's name are the only words of others in them, so each
//   is one phrase (onePhrase), behind words that say whose it is ("On the board, …").
// Checked by test/morning-words.test.mjs.
import { createHash } from 'node:crypto';
import { stripHiddenChars } from './hidden-chars.mjs';
export const NAMED_MAX = 5;   // items said by title: the urgent ones first, then the next ones
export const SOON_MAX = 3;    // of the ones due soon
export const BROKEN_MAX = 4;  // failed jobs and services that are down
export const SOON_DAYS = 7;   // as Needs you counts it (web/src/lib/orbit/waiting.js)
export const TITLE_MAX = 90;  // characters of one title
export const KEEP_MAX = 40;   // texts kept to be read, newest last

const DAY = 24 * 3600e3;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RANKS = { P0: 0, P1: 1, P2: 2, P3: 3 };
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pad = n => String(n).padStart(2, '0');
export const dateOf = at => { const d = new Date(at); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

// ---- times and dates as a person says them ----

function ordinal(n) {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'}`;
}
export const monthDay = (month, day) => `${MONTHS[month - 1]} ${ordinal(day)}`;

// Days since 1970 for a real YYYY-MM-DD, or null.
function dayNumber(s) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s ?? ''));
  if (!m) return null;
  const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(at).toISOString().slice(0, 10) === s ? at / DAY : null;
}
const weekdayOf = n => WEEKDAYS[(n + 4) % 7]; // 1970-01-01 was a Thursday

export function saidTime(hhmm) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm ?? ''));
  if (!m) return null;
  const h = Number(m[1]);
  if (m[2] === '00' && h % 12 === 0) return h === 0 ? 'midnight' : 'noon';
  return `${h % 12 === 0 ? 12 : h % 12}${m[2] === '00' ? '' : `:${m[2]}`} ${h < 12 ? 'AM' : 'PM'}`;
}

// A day as said from `today` (both YYYY-MM-DD): "yesterday", "Friday", "November 13th".
function saidDay(day, today) {
  const n = dayNumber(day), diff = n - dayNumber(today);
  if (diff === -1) return 'yesterday';
  if (diff < 0 && diff > -7) return weekdayOf(n);
  return monthDay(Number(day.slice(5, 7)), Number(day.slice(8)));
}
// ", due today at 3:30 PM", or '' for an item with no date.
function dueWords(item, today) {
  const n = dayNumber(item.due);
  if (n === null) return '';
  const diff = n - dayNumber(today);
  if (diff < 0) return `overdue since ${saidDay(item.due, today)}`;
  const day = diff === 0 ? 'today' : diff === 1 ? 'tomorrow' : diff < 7 ? weekdayOf(n) : diff === 7 ? `next ${weekdayOf(n)}` : saidDay(item.due, today);
  const time = saidTime(item.ask?.time);
  return `due ${day}${time ? ` at ${time}` : ''}`;
}

// ---- a title as words ----

const FILE_ENDS = 'mjs|cjs|jsx?|tsx?|jsonl?|md|py|sh|zsh|css|html?|ya?ml|plist|toml|txt|log|sock|env|conf|pdf|png|jpe?g|csv|xlsx?|docx?';
const UNITS = 'percent|min|hour|h\\b|day|week|month|year|people|time|item|page|post|second|s\\b|%';
const RULES = [
  [/\b(?:https?:\/\/|www\.)\S+/gi, ' '],
  // What stands in brackets is a detail, an id or a source.
  [/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ' '],
  [/§+ ?\d+(?:[.-]\d+)*/g, ' '],
  // A hash or an id, with the word that introduces it: a run of 7 or more hex digits, both
  // letters and figures. "2026-12-22" and "1234567" are not one.
  [/(?:\b(?:board|commit|item|id|task|run|key) )?\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,64}\b/gi, ' '],
  // A path or a file's name.
  [new RegExp(`(?<![\\w.@/-])(?:(?:~|\\.{1,2})?/[\\w.@-]+/[\\w.@/-]*|~/[\\w.@/-]*|\\.[\\w-]+/[\\w.@/-]*|(?!(?:Node|Next|Vue|Three)\\.js\\b)[\\w.@/-]+\\.(?:${FILE_ENDS})(?![\\w-]))`, 'g'), ' a file '],
  [/\b(the|a|an|this|that|its|his|her|their|our|your|\w+['’]s|old|new) +a file\b/gi, '$1 file'],
  [/\bP[0-3]\b:?/g, ' '],
  // Dates and times in figures. A month and day alone is one only as MM-DD, and not in
  // front of a unit ("10-12 people").
  [/\b\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, (_, m, d) => monthDay(Number(m), Number(d))],
  [new RegExp(`(?<![\\d-])(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])(?![\\d-])(?!\\s*(?:${UNITS}))`, 'gi'), (_, m, d) => monthDay(Number(m), Number(d))],
  [/\b(?:[01]\d|2[0-3]):[0-5]\d\b(?!\s*[ap]\.?m\b)/gi, t => saidTime(t)],
  [/~ ?(?=\d)/g, 'about '],
  [/\b1 ?min\b/g, '1 minute'], [/(\d) ?mins?\b/g, '$1 minutes'], [/\b1 ?h\b/g, '1 hour'], [/(\d) ?h\b/g, '$1 hours'],
  [/ ?& ?/g, ' and '], [/ = /g, ' is '], [/ ?(?:→|⇒|->|=>) ?/g, ' to '], [/ ?\+ ?(?=\w)/g, ' plus '], [/(\d) ?%/g, '$1 percent'],
  [/\band\/or\b/gi, 'or'], [/(?<=\p{L}) ?\/ ?(?=\p{L})/gu, ' or '],
  [/(?<=\w)_(?=\w)/g, ' '],
  [/ ?(?:;|(?<!\d):|:(?!\d)|(?<!\w)-{1,3}(?!\w)|[—–]) ?/g, ', '],
  // Whatever symbol is left, but for the one in "9:30" and "24/7", and a name's leading dot.
  [/(?<!\d)[:/]|[:/](?!\d)|[^\p{L}\p{M}\p{N}\s.,!?'’$£€:/-]/gu, ' '],
  [/(?<![\w.])\.(?=\w)/g, '']
];
// One phrase of whatever is left: a voice drops and starts again at a full stop, and what
// follows one would sound like the reader's own next sentence. So every end of a sentence
// becomes a comma, with a space after it or not ("beds.Jarvis"); a dot inside a number or a
// name stays ("0.4.15", "Node.js"), and initials are said as letters ("U.S." is "U S").
const PHRASE = [
  [/\be\.g\.?/gi, 'for example'], [/\bi\.e\.?/gi, 'that is'], [/\b([ap])\.m\b\.?/gi, (_, l) => `${l.toUpperCase()}M`],
  [/(?<![\p{L}\p{N}.])(?:\p{L}\.){1,8}\p{L}(?![\p{L}\p{N}])\.?/gu, t => `${t.replaceAll('.', ' ')} `],
  [/(?<![\p{L}\p{N}.])(\p{L})\.(?=\s|$)/gu, '$1'],
  [/\b(mr|mrs|ms|dr|st|vs|jr|sr|inc|etc|approx)\.(?=\s|$)/gi, '$1'],
  [/[!?]+|\.{2,}|\.(?![\p{L}\p{N}])|(?<=[\p{L}\p{N}])\.(?=\p{Lu}(?:\p{Ll}|\p{L}{3}))|(?<=\p{L}{2})\.(?=\p{Lu}(?![\p{L}\p{N}]))/gu, ', ']
];
const LINE_ENDS = /[\n\r\v\f\u0085\u2028\u2029]+/g;
const OTHER_STOPS = /[\u3002\u061F\u06D4\u0964\u0965\u203D]/g; // full stops and question marks of other scripts
const STOPS = /[\s,.!?-]+$/;
// A word that can't end a title, where the cut left one.
const DANGLING = /[\s,.!?-]+(?:and|or|the|a|an|to|of|with|for|in|on|at|by|from|as|is|plus)$/i;

// Any text of the board's as words to say: no id, hash, file name, link or symbol, its dates and
// times as a person says them, one phrase of at most TITLE_MAX characters, and no full stop.
// '' when no letter is left. The text is read in its plain spelling (NFKC) first, so that no
// stop hides in another character ("⒈" is "1.").
export function saidTitle(text) {
  const plain = String(text ?? '').slice(0, 1000).normalize('NFKC').slice(0, 1000).replace(LINE_ENDS, ', ').replace(OTHER_STOPS, ', ');
  let s = stripHiddenChars(plain, { keep: new Set([9]) }).text.replace(/\s+/g, ' ');
  for (const [find, put] of RULES) s = s.replace(find, put);
  s = s.replace(/\s+/g, ' ');
  for (const [find, put] of PHRASE) s = s.replace(find, put);
  s = s.replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/,[, ]*,/g, ',').replace(/^[\s,.!?-]+/, '').trim();
  if ([...s].length > TITLE_MAX) {
    const cut = [...s].slice(0, TITLE_MAX + 1).join('');
    // At the last pause that leaves half of it, else at the last space.
    const pause = cut.lastIndexOf(', ');
    s = cut.slice(0, pause > TITLE_MAX / 2 ? pause : cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : TITLE_MAX);
    for (let was = null; was !== s;) { was = s; s = s.replace(DANGLING, ''); }
  }
  s = s.replace(STOPS, '');
  return /\p{L}/u.test(s) ? s : '';
}
// An item's own title, else the first sentence of its text.
function titleOf(item) {
  const own = typeof item.title === 'string' ? item.title.trim() : '';
  const text = own || (/^.+?[.!?](?=\s|$)/.exec(String(item.text ?? '').trim().slice(0, 1000))?.[0] ?? item.text);
  return saidTitle(text) || 'an item whose title I can’t read out';
}

// ---- the parts ----

// An open item that waits on the owner: the same rule as Needs you. One of kind `word` waits
// for his own words in the chat and is said by itself (wordWords), never among the others.
const asks = t => isObject(t) && t.lane !== 'done' && isObject(t.ask) && typeof t.ask.what === 'string' && t.ask.what.trim() !== '';
const waits = t => asks(t) && (t.ask.kind === 'decide' || t.ask.kind === 'do');
const wordAsks = todos => (Array.isArray(todos) ? todos.filter(t => asks(t) && t.ask.kind === 'word') : []);

const putAway = (board, putOff, now) => (Array.isArray(board) && putOff !== null ? board.filter(t => waits(t) && putOff(t, now)) : []);

// The asks in three groups, each in the order they are said, and each item in one of them:
// today's (a P0, overdue, or due today), the ones due in the next SOON_DAYS, and the rest.
export function sortAsks(todos, today) {
  const now = dayNumber(today);
  const rows = (Array.isArray(todos) ? todos : []).filter(waits).map((item, place) => {
    const n = dayNumber(item.due);
    return { item, place, diff: n === null ? Infinity : n - now, rank: RANKS[item.priority] ?? 9 };
  });
  const byDay = (a, b) => (a.diff === b.diff ? 0 : a.diff - b.diff) || a.rank - b.rank || a.place - b.place;
  const urgent = r => r.rank === 0 || r.diff <= 0;
  return {
    today: rows.filter(urgent).sort((a, b) => (a.rank > 0) - (b.rank > 0) || byDay(a, b)).map(r => r.item),
    soon: rows.filter(r => !urgent(r) && r.diff <= SOON_DAYS).sort(byDay).map(r => r.item),
    rest: rows.filter(r => !urgent(r) && r.diff > SOON_DAYS).sort((a, b) => a.rank - b.rank || a.place - b.place).map(r => r.item)
  };
}

const said = (item, today) => { const due = dueWords(item, today); return `${titleOf(item)}${due ? `, ${due}` : ''}`; };
const OPENERS = ['First, ', 'Then, ', 'Next, ', 'After that, ', 'And, '];
// The items after the words that introduce them, so that no title ever starts a sentence:
// "Intro: A." for one, "Intro. First, A. Then, B." for a list, and with `run` (a shorter
// list in passing) "Intro: A. Then, B."
function listOf(intro, items, today, { run = false } = {}) {
  const names = items.map(t => said(t, today));
  if (names.length === 0) return [`${intro}.`];
  if (names.length === 1 || run) return [`${intro}: ${names[0]}.`, ...names.slice(1).map((n, i) => `${OPENERS[i + 1] ?? 'And, '}${n}.`)];
  return [`${intro}.`, ...names.map((n, i) => `${OPENERS[i] ?? 'And, '}${n}.`)];
}

// What waits for his own words (a C&P, a restart), the longest asked first, after the open
// approval cards: how many, and their titles. Never which words to say.
function wordWords(todos, today) {
  const when = t => { const at = Date.parse(t.ask.asked ?? ''); return Number.isFinite(at) ? at : Infinity; };
  const list = wordAsks(todos).sort((a, b) => (when(a) === when(b) ? 0 : when(a) - when(b)));
  if (list.length === 0) return [];
  const out = listOf(`${plural(list.length, 'thing is', 'things are')} waiting for your word in the chat`, list.slice(0, NAMED_MAX), today);
  if (list.length > NAMED_MAX) out.push(`And ${list.length - NAMED_MAX} more for your word.`);
  return out;
}

// `away` is how many he has put off (lib/put-off.mjs): not in `todos`, and named only where
// the words would otherwise say that nothing waits.
function askWords(todos, today, away) {
  if (!Array.isArray(todos)) return ['I couldn’t read the board, so I can’t say what is waiting on you there.'];
  const { today: urgent, soon, rest } = sortAsks(todos, today);
  const nothing = wordAsks(todos).length > 0 ? 'Nothing else' : 'Nothing';
  if (urgent.length === 0 && rest.length === 0) return [soon.length > 0 ? `${nothing} on the board needs you today.` : `${nothing} on the board is waiting on you${away > 0 ? ` but the ${away === 1 ? 'one' : away} you put off` : ''}.`];
  const out = [];
  if (urgent.length > 0) {
    out.push(...listOf(`On the board, ${plural(urgent.length, 'thing needs', 'things need')} you today`, urgent.slice(0, NAMED_MAX), today));
    if (urgent.length > NAMED_MAX) out.push(`And ${urgent.length - NAMED_MAX} more for today.`);
    const named = rest.slice(0, Math.max(0, NAMED_MAX - urgent.length));
    if (rest.length > 0) out.push(...listOf(`Another ${rest.length} ${rest.length === 1 ? 'is' : 'are'} waiting on the board`, named, today, { run: true }));
    if (named.length > 0 && rest.length > named.length) out.push(`And ${rest.length - named.length} more on the board.`);
  } else {
    out.push(...listOf(`On the board, nothing is due today, but ${plural(rest.length, 'thing is', 'things are')} waiting on you`, rest.slice(0, NAMED_MAX), today));
    if (rest.length > NAMED_MAX) out.push(`And ${rest.length - NAMED_MAX} more on the board.`);
  }
  return out;
}

function soonWords(todos, today) {
  const { soon } = sortAsks(todos, today);
  if (soon.length === 0) return [];
  const out = listOf('Coming up on the board', soon.slice(0, SOON_MAX), today, { run: true });
  if (soon.length > SOON_MAX) out.push(`And ${soon.length - SOON_MAX} more in the next week.`);
  return out;
}

// "A", "A and B", "A, B, and 2 more".
function joined(names, max) {
  const shown = names.slice(0, max);
  if (names.length > max) shown.push(`${names.length - max} more`);
  return shown.length < 3 ? shown.join(' and ') : `${shown.slice(0, -1).join(', ')}, and ${shown.at(-1)}`;
}
// A failed job's name as the page has it: config's own for its label (`jobNames`), else the
// alert's text up to the word the server puts after it. A name that is only the label's last
// part ("friday" of "com.garden.alert.friday") says too little by itself, so then it is the
// label as words, without its first part: "garden alert Friday". `label` is that case.
function jobName(a, jobNames) {
  const label = /^cron:(?:launchd|ingest):(.+)$/s.exec(String(a.key ?? ''))?.[1] ?? '';
  const own = String(a.text ?? '').split(' cron ')[0];
  const entry = isObject(jobNames) && Object.hasOwn(jobNames, label) ? jobNames[label]?.name : null;
  const short = !entry && label !== '' && (own === label || label.endsWith(`.${own}`));
  const text = short ? label.replace(/^(?:com|net|org)\./i, '').replace(/[._-]+/g, ' ') : entry || own;
  const name = saidTitle(text).replace(/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/gi, d => d[0].toUpperCase() + d.slice(1).toLowerCase());
  return { name: name || 'a job', label: short && name !== '' };
}
// "garden alert Friday and Sunday": the names of labels that differ in the last word alone
// say the rest once.
function joinedJobs(jobs, max) {
  const cut = jobs.map(j => j.name.lastIndexOf(' ') + 1), start = jobs[0].name.slice(0, cut[0]);
  const alike = jobs.every((j, i) => j.label && j.name.slice(0, cut[i]) === start);
  return alike ? `${start}${joined(jobs.map((j, i) => j.name.slice(cut[i])), max)}` : joined(jobs.map(j => j.name), max);
}
const serviceName = a => saidTitle(String(a.text ?? '').replace(/ is not running$/, '')) || 'a service';

// The rest of what Needs you shows, each part this server's own read of it, null where that
// failed: `alerts` is { alerts, acked } as the page gets them, the local scripts' included;
// `panels` the dashboard's; `waits` { approvals, sessions }, lists of who waits; `heals` the
// loops' cards; `drafts` the review queue's answer.
const listIn = v => (Array.isArray(v) ? v : []);
const okPanel = p => p?.status === 'ok';
// The jobs that run elsewhere and report in (the ingest): their last report is old. With no
// report held there is nothing to go by, set up or not, and nothing is said.
const cloudOld = panels => (panels?.ingestCrons?.data ?? null) !== null && !okPanel(panels.ingestCrons);

// Who is waiting, first of all, because work stands still until he answers: how many, and
// never what is asked.
function waitWords(waits) {
  // (One just answered in JarvisOS, the answer on its way, asks for nothing.)
  const cards = listIn(waits?.approvals).filter(w => w?.answer?.state !== 'sent').length, sessions = listIn(waits?.sessions).length;
  return [
    ...(cards > 0 ? [cards === 1 ? 'An approval card is waiting for you.' : `${cards} approval cards are waiting for you.`] : []),
    ...(sessions > 0 ? [sessions === 1 ? 'A session is waiting for an answer from you.' : `${sessions} sessions are waiting for an answer from you.`] : [])
  ];
}

// What broke, by name: jobs and services. Every other alert is a count.
function brokenWords(now, panels, jobNames) {
  if (!Array.isArray(now?.alerts)) return [];
  const of = (list, ...kinds) => listIn(list).filter(a => kinds.includes(a?.kind));
  // Running now, and the run before it failed: nothing is known to be wrong, and no all-clear either.
  const held = listIn(panels?.crons?.data).filter(c => c?.held === true).length;
  const jobs = of(now.alerts, 'cron').map(a => jobName(a, jobNames)), services = of(now.alerts, 'service');
  // The Pi's alert is a sentence of its own ("Pi is up, but …"; lib/alerts.mjs), not a service that isn't running.
  const pi = services.filter(a => a.ownPush === true).map(a => saidTitle(a.text)).filter(Boolean), down = services.filter(a => a.ownPush !== true).map(serviceName);
  const others = listIn(now.alerts).filter(a => isObject(a) && !['cron', 'service', 'needs-you'].includes(a.kind)).length;
  const seen = listIn(now.acked).length;
  const out = [];
  if (jobs.length > 0) out.push(`${plural(jobs.length, 'job has', 'jobs have')} failed: ${joinedJobs(jobs, BROKEN_MAX)}.`);
  else if (okPanel(panels?.crons) && !cloudOld(panels)) out.push(held > 0 ? `${plural(held, 'job is', 'jobs are')} running now after a failed run.` : of(now.acked, 'cron').length > 0 ? 'No new job has failed.' : 'No job is failing.');
  if (down.length > 0) out.push(`${plural(down.length, 'service is', 'services are')} not running: ${joined(down, BROKEN_MAX)}.`);
  for (const words of pi) out.push(`${words}.`);
  if (others > 0) out.push(jobs.length + services.length > 0 ? `And ${plural(others, 'more alert is', 'more alerts are')} on the page.` : `${plural(others, 'alert is', 'alerts are')} on the page.`);
  if (seen > 0) out.push(`${plural(seen, 'alert', 'alerts')} you’ve already acknowledged ${seen === 1 ? 'is' : 'are'} still there.`);
  return out;
}

// As the page's To push tile counts one (web/src/lib/orbit/waiting.js, toPush).
const toPush = r => r?.state === 'ok' && r.upstream === true && ((r.staged ?? 0) > 0 || (r.ahead ?? 0) > 0);
const draftsOff = drafts => isObject(drafts) && drafts.status === 'off';

// The other cards of Needs you, counted. Without the review queue the drafts are the brief's count.
function otherWords({ heals, panels, drafts }, brief) {
  const fixes = listIn(heals).length, repos = listIn(panels?.toPush?.data?.repos).filter(toPush).length;
  const posts = drafts?.status === 'ok' ? listIn(drafts.drafts).length + (drafts.more ?? 0) : draftsOff(drafts) ? brief.drafts : 0;
  return [
    ...(posts > 0 ? [`${plural(posts, 'post draft waits', 'post drafts wait')} for your review.`] : []),
    ...(fixes > 0 ? [`${plural(fixes, 'fix waits', 'fixes wait')} for your OK on the page.`] : []),
    ...(repos > 0 ? [`${plural(repos, 'repo has', 'repos have')} work to push.`] : [])
  ];
}

// What could not be looked at, in one sentence, or none. A reading from an earlier check
// ('stale') counts: what it showed is said above, and it may no longer be so.
function gapWords({ alerts, waits, heals, panels, drafts }) {
  const services = panels?.health?.data?.services;
  const unsure = listIn(services).filter(s => s?.state === 'unknown').length;
  const push = panels?.toPush;
  const gaps = [
    Array.isArray(waits?.approvals) && Array.isArray(waits.sessions) ? null : 'the approval cards',
    Array.isArray(alerts?.alerts) ? null : 'the alerts',
    okPanel(panels?.crons) ? null : 'the jobs',
    cloudOld(panels) ? 'the cloud jobs' : null,
    !okPanel(panels?.health) || !Array.isArray(services) ? 'the services' : unsure > 0 ? plural(unsure, 'service', 'services') : null,
    Array.isArray(heals) ? null : 'the fixes that need your OK',
    !draftsOff(drafts) && drafts?.status !== 'ok' ? 'the post drafts' : drafts.unreadable > 0 ? 'every post draft' : null,
    push?.data?.configured === false || (okPanel(push) && listIn(push.data?.repos).every(r => r?.state === 'ok')) ? null : 'every repo'
  ].filter(Boolean);
  return gaps.length > 0 ? [`I couldn’t check ${joined(gaps, gaps.length)}.`] : [];
}

// ---- the brief ----

const RAN = /\bran clean\b|\bCouldn't (?:tell|work out) how the jobs ran\b/;
const FAILED = /^This failed its own check\b/m;
const PART_GONE = /^Claude's [a-z ]{1,80} (?:is|are) missing today\b/m;
const DRAFTS = /^- (\d{1,3}) LinkedIn drafts? waits? for your review\b/m;

// Today's brief as this server's feed has it: { state, last, drafts }. `state` is 'ok',
// 'failed' (its own check), 'part', 'unread' (it came, and is not a brief that can be
// followed), 'none' (none today; `last` is the newest one's day) or 'unknown' (the feed
// couldn't be read).
export function briefState(feed, now) {
  if (!isObject(feed) || feed.status !== 'ok') return { state: 'unknown', last: null, drafts: 0 };
  const posts = [feed.pinned?.brief, feed.pinned?.digest].filter(p => isObject(p) && Number.isFinite(p.at) && p.at <= now && typeof p.text === 'string').sort((a, b) => b.at - a.at);
  const newest = posts[0] ?? null;
  if (newest === null || dateOf(newest.at) !== dateOf(now)) return { state: 'none', last: newest === null ? null : dateOf(newest.at), drafts: 0 };
  const { text } = newest;
  const state = !RAN.test(text) ? 'unread' : FAILED.test(text) ? 'failed' : PART_GONE.test(text) ? 'part' : 'ok';
  return { state, last: null, drafts: Number(DRAFTS.exec(text)?.[1] ?? 0) };
}
const BRIEF_WORDS = {
  ok: () => '', failed: () => ', but this morning’s brief failed its own check', part: () => ', but part of this morning’s brief is missing',
  unread: () => ', but I can’t follow this morning’s brief', unknown: () => ', but I couldn’t look for today’s brief',
  none: (b, today) => `, and there’s no brief for today${b.last ? `: the last one is from ${saidDay(b.last, today)}` : ''}`
};

// The whole of it. `todos` is the board (null when it couldn't be read), `putOff` says whether
// the owner put an item off (null when that isn't known: then none is), `feed` the feed's
// answer, `now` the server's clock, `jobNames` config's names for jobs by label, and the rest
// as above (brokenWords): null is a gap, said.
export function morningWords({ todos: board = null, putOff = null, feed = null, alerts = null, waits = null, heals = null, panels = null, drafts = null, jobNames = {}, now }) {
  const today = dateOf(now), d = new Date(now);
  const brief = briefState(feed, now);
  const away = putAway(board, putOff, now);
  const todos = away.length > 0 ? board.filter(t => !away.includes(t)) : board;
  const hello = d.getHours() < 12 ? 'Good morning' : d.getHours() < 17 ? 'Good afternoon' : 'Good evening';
  const parts = [
    `${hello}, it’s ${WEEKDAYS[d.getDay()]}, ${monthDay(d.getMonth() + 1, d.getDate())}${BRIEF_WORDS[brief.state](brief, today)}.`,
    ...waitWords(waits),
    ...wordWords(todos, today),
    ...askWords(todos, today, away.length),
    ...brokenWords(alerts, panels, jobNames),
    ...otherWords({ heals, panels, drafts }, brief),
    ...soonWords(todos, today),
    ...gapWords({ alerts, waits, heals, panels, drafts }),
    'That’s it.'
  ];
  return { day: today, brief: brief.state, text: parts.join(' ') };
}

export const WORDS_ID = /^w_[0-9a-f]{16}$/;
export const idOf = text => `w_${createHash('sha256').update(text).digest('hex').slice(0, 16)}`;

// Makes the words when asked, and keeps the last KEEP_MAX texts by id so the one a page was
// handed can be read. An id is the text's own hash, so a page's id from before a restart is
// found again while the words are still the same. `reads` holds this server's own reads, by
// the names morningWords takes (`todos`, `feed`, `alerts`, …); one that fails or is missing is
// said in the words, never thrown, and takes none of the others with it. In memory only, and
// nothing is logged: when the owner listens is nobody's record.
export function createMorning({ reads, jobNames = {}, now = () => Date.now() }) {
  const kept = new Map();
  const quiet = async read => { try { return await read() ?? null; } catch { return null; } };
  async function make() {
    const got = Object.fromEntries(await Promise.all(Object.entries(reads).map(async ([key, read]) => [key, await quiet(read)])));
    const words = morningWords({ ...got, jobNames, now: now() });
    const id = idOf(words.text);
    kept.delete(id);
    kept.set(id, words.text);
    while (kept.size > KEEP_MAX) kept.delete(kept.keys().next().value);
    return { id, ...words };
  }
  // The text of an id this server handed out, or null.
  async function text(id) {
    if (typeof id !== 'string' || !WORDS_ID.test(id)) return null;
    if (!kept.has(id)) await make();
    return kept.get(id) ?? null;
  }
  return { make, text };
}
