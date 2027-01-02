// Needs you (Orbit plan, Phase 4 as Waiting on you; widened in Jarvis OS Phase 1b):
// the count, the four tiles and the cards at the top of the Overview, and Jeff's
// own items on Next 24 hours. Plain functions over the board's items, the server's
// `toPush` panel, its alerts and the sessions waiting on a person, checked by
// web/test/orbit-waiting.test.js.
import { dayNumber } from '../due.js';
import { PRIORITIES, rank, cardTitle, cardDetail, ownerOf, agentOf } from './board.js';
import { clock, ago, unavailable } from './page.js';
import { canAck } from './acks.js';
import { healCards } from './loops.js';
import { isLocalAlert, localChip, localWhat, localMeta } from './local-alerts.js';
import { RECOVER_WHAT } from './recover.js';
import { postsView } from './review-queue.js';
import { answerFor } from './answers.js';
import { placeOf, placeLine, placeChips, pickedPlace, placeFilter, startLine } from './places.js';
import { linksFit } from './links.js';
import { isWord, askedAt, NONE_RECORDED } from './your-word.js';
import { ageState, sureCount, unsureEmpty, asOfLine } from './list-age.js';
import { isSent, unsureWords, noCardWords, refusesWords, APP_OR_MINI } from './live.js';

export const WAIT_SHOWN = 9;
export const DUE_SOON_DAYS = 7;
const DAY = 24 * 3600 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DUE = /^(\d{4})-(\d{2})-(\d{2})$/;
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const text = v => (typeof v === 'string' && v.trim() ? v.trim() : null);

// An open item waits on Jeff when it carries an ask: what he does, and whether
// it is a decision, a task, or (`word`, your-word.js) an OK that only his own words in the
// chat give. The server checks the shape on every write.
export const waits = t => Boolean(t) && t.lane !== 'done' && t.ask !== null && typeof t.ask === 'object'
  && text(t.ask.what) !== null && (t.ask.kind === 'decide' || t.ask.kind === 'do' || isWord(t));

// "10 AM", "4:30 PM" from an ask's 24-hour "HH:MM"; null for none.
export function askTime(hhmm) {
  const m = HHMM.exec(String(hhmm ?? ''));
  if (!m) return null;
  const h = Number(m[1]);
  return `${h % 12 === 0 ? 12 : h % 12}${m[2] === '00' ? '' : `:${m[2]}`} ${h < 12 ? 'AM' : 'PM'}`;
}

// When an item with an ask is due soon (its `due` within 7 days, or past): the
// card's chip and how loud it is. Dark (hot) when due today or tomorrow, or
// overdue. null when it has no date or the date is further out.
export function dueSoon(item, today) {
  const d = dayNumber(item?.due);
  const t = dayNumber(today);
  if (d === null || t === null) return null;
  const diff = d - t;
  if (diff > DUE_SOON_DAYS) return null;
  const weekday = WEEKDAYS[((d % 7) + 7 + 4) % 7]; // 1970-01-01 was a Thursday
  const time = askTime(item?.ask?.time);
  const at = time ? ` ${time}` : '';
  let chip;
  if (diff < 0) chip = `Overdue ${weekday} ${item.due.slice(5)}`;
  else if (diff === 0) chip = `Today${at}`;
  else if (diff === DUE_SOON_DAYS) chip = `Next ${weekday}${at}`; // today's weekday, a week on
  else chip = `${weekday}${at}`;
  return { chip, diff, look: diff <= 1 ? 'hot' : 'soon' };
}

// ---- To push ----

// A repo counts when its branch has an upstream and it has staged changes or
// commits the upstream doesn't have. A branch with no upstream never counts, so
// a build branch that is deliberately unpushed stays quiet (and a detached head
// never has one).
export const toPush = r => r?.state === 'ok' && r.upstream === true && ((r.staged ?? 0) > 0 || (r.ahead ?? 0) > 0);

function pushCard(r, roster) {
  const branch = r.branch ?? 'a branch with no name';
  const staged = r.staged ?? 0;
  const ahead = r.ahead ?? 0;
  const files = plural(staged, 'staged file', 'staged files');
  const commits = plural(ahead, 'commit', 'commits');
  const parts = [];
  if (staged > 0) parts.push(`${staged}${r.partial ? '+' : ''} staged`);
  if (ahead > 0) parts.push(`${commits} to push`);
  // The card states the facts and never asks for the go itself: a commit's go
  // answers a message that shows its status and diff stat (Ultron, 2026-10-21).
  const notYet = `The ${files} on ${branch} ${staged === 1 ? "isn't" : "aren't"} committed yet`;
  const gate = 'The commit waits for its status and diff stat, then your C&P.';
  let what;
  if (staged > 0 && ahead > 0) what = `${notYet}, and it is already ${commits} ahead. ${gate}`;
  else if (staged > 0) what = `${notYet}. ${gate}`;
  else what = `Push ${branch}: ${ahead === 1 ? "1 commit isn't" : `${ahead} commits aren't`} on its upstream yet.`;
  if ((r.behind ?? 0) > 0) what += ` It is also ${plural(r.behind, 'commit', 'commits')} behind, so it needs a pull first.`;
  return {
    key: `repo:${r.name}`,
    group: 'push',
    look: 'push',
    chip: staged > 0 ? 'Staged' : 'Push',
    title: `${r.name}: ${parts.join(', ')}`,
    what,
    why: "Until it's pushed, this work lives on one disk only.",
    owner: agentOf(r.owner, roster),
    fallback: r.name,
    meta: `${branch}${Number.isFinite(r.checkedAt) ? ` · checked ${clock(r.checkedAt)}` : ''}`,
    itemId: null
  };
}

// The To push tile from the server's `toPush` panel: its cards, whether its
// count is known, and the lines it adds when picked. A server from before this
// panel sends none at all.
export function pushView(env, roster) {
  if (!env) return { known: false, cards: [], notes: ["The server running now doesn't check the repos. That arrives with the next JarvisOS update."] };
  const data = env.data;
  if (!data || !Array.isArray(data.repos)) return { known: false, cards: [], notes: [`To push: ${unavailable(env)}`] };
  if (data.configured === false) return { known: false, cards: [], notes: ['To push is not set up: config.json names no repos to check.'] };
  const repos = data.repos.filter(r => typeof r?.name === 'string');
  const cards = repos.filter(toPush).sort((a, b) => a.name.localeCompare(b.name)).map(r => pushCard(r, roster));
  const notes = [];
  if (env.status === 'stale') notes.push(`These are from an earlier check: ${env.error ?? 'the last one failed'}.`);
  const unread = repos.filter(r => r.state !== 'ok');
  if (unread.length > 0) notes.push(`Not read: ${unread.map(r => `${r.name} (${r.why ?? 'could not be read'})`).join('; ')}.`);
  const quiet = repos.filter(r => r.state === 'ok' && r.upstream !== true);
  if (quiet.length > 0) {
    notes.push(`Not counted, with no upstream to push to: ${quiet.map(r => `${r.name} on ${r.detached ? 'a detached head' : r.branch ?? 'a branch with no name'}`).join(', ')}.`);
  }
  return { known: true, cards, notes };
}

// ---- alerts and the sessions waiting on you ----

const ALERT_CHIPS = { cron: 'Job failed', service: 'Service down', limit: 'Limit', projection: 'Projection', credits: 'Credits', board: 'Board', 'needs-you': 'Waiting', 'usage-gate': 'Usage' };
// The usage reader has stopped (server/lib/usage-gate.mjs, NOT_READ_KEY).
const NOT_READ_KEY = 'usage:not-read';
const KIND_WORDS = { permission: 'a permission prompt', idle: 'an idle prompt', question: 'a question' };

// The Pi's fault (server/lib/alerts.mjs) can be a late backup, so neither its chip nor its help says "down".
const isPiAlert = a => a.kind === 'service' && typeof a.key === 'string' && a.key.startsWith('service:pi:');

// What to do about an alert the page can't act on, by kind.
function alertWhat(alert) {
  if (canAck(alert) && isPiAlert(alert)) {
    return 'If you know about it, acknowledge it: the alert stays quiet for 24 hours (or as long as you choose), and it comes back if the fault is still there after that.';
  }
  if (canAck(alert)) {
    return alert.kind === 'cron'
      ? 'If the miss is known, acknowledge it: the alert stays quiet until the job\'s next run plus 2 hours (or as long as you choose), and a new failure brings it back.'
      : 'If the outage is known, acknowledge it: the alert stays quiet for 24 hours (or as long as you choose), and it comes back if the service is still down after that.';
  }
  if (alert.kind === 'limit') return 'Nothing to tap: the limit resets on its own. Ease off this window, or wait for the reset on the Usage rings.';
  if (alert.kind === 'projection') return 'Nothing to tap: at this pace the window runs out before it resets. Slow down, or let it.';
  if (alert.kind === 'credits') return 'Spend or let lapse: the money leaves on its own at the date shown.';
  if (alert.kind === 'usage-gate' && alert.key === NOT_READ_KEY) return 'Nothing to tap. The usage reader needs a fix. Don\'t plan around these numbers until it\'s back.';
  if (alert.kind === 'board') return 'Archive the done lane before a save is refused.';
  return 'Open the dashboard\'s panels for the detail.';
}

function alertCard(alert, acked = false) {
  // A local script's alert (local-alerts.js): its own body, kept in its lines.
  if (isLocalAlert(alert)) {
    return {
      key: `alert:${alert.key}`,
      group: 'alerts',
      look: 'alert',
      chip: localChip(alert),
      title: alert.text,
      what: localWhat(alert),
      preLine: true,
      why: null,
      owner: null,
      fallback: '!',
      meta: localMeta(alert),
      itemId: null,
      alert: canAck(alert) ? alert : null
    };
  }
  // The lead's session down (a `session` service's alert; runbook.js says the same
  // without the health list): how to bring him back first, kept in its lines.
  const leadDown = alert.kind === 'service' && typeof alert.key === 'string' && alert.key.startsWith('service:session:');
  return {
    key: `alert:${alert.key}`,
    group: 'alerts',
    look: acked ? 'decide' : 'alert',
    chip: acked ? 'Acked' : isPiAlert(alert) ? 'Pi' : ALERT_CHIPS[alert.kind] ?? 'Alert',
    title: alert.text,
    what: leadDown ? `${RECOVER_WHAT}\n\n${alertWhat(alert)}` : alertWhat(alert),
    ...(leadDown ? { preLine: true } : {}),
    why: null,
    owner: null,
    fallback: '!',
    meta: alert.kind === 'cron' ? 'a scheduled job' : alert.kind === 'service' ? 'an always-on service' : alert.kind === 'usage-gate' ? 'a usage alert' : `a ${alert.kind} alert`,
    itemId: null,
    alert: canAck(alert) ? alert : null
  };
}

// The words for an approval card (board e7427be1): the server's `tool` (a fixed label,
// lib/approval-wait.mjs) and `run` (the roster name of the subagent that asked), each
// shown only when it is a plain short word.
const PLAIN = /^[A-Za-z][A-Za-z0-9 ._'-]{0,39}$/;
export const plain = v => (typeof v === 'string' && PLAIN.test(v) ? v : null);
export function approvalTitle(w) {
  const who = plain(w?.who) ?? 'A session';
  const run = plain(w?.run);
  const tool = plain(w?.tool);
  const what = [tool, run ? `in ${who}'s session` : null].filter(Boolean).join(', ');
  const call = what ? ` (${what})` : '';
  // Its card refused itself, and its call did not end with it (NEXT §180).
  if (w?.answer?.how === 'refused') return `${run ?? who}'s call${call} is still open, though its card refused itself`;
  return `${run ?? who} is waiting on an approval card${call}`;
}

// A session waiting on a person (the server's `needsYou`, from a Claude Code hook):
// who, what kind of wait, since when, and where to answer. A permission wait is an
// approval card: named, with its tool, and where it can be answered. An idle session is
// answered with a message: the lead's (`leadName`) on the Chat tab, any other's in its terminal.
export function waitCard(w, now, leadName = null) {
  const who = w.who ?? 'A session';
  const card = w.kind === 'permission';
  const write = w.kind === 'idle' && typeof leadName === 'string' && w.who === leadName;
  return {
    key: `wait:${w.key}`,
    group: 'alerts',
    approval: card,
    look: 'hot',
    chip: 'Waiting',
    title: card ? approvalTitle(w) : `${who} is waiting on ${KIND_WORDS[w.kind] ?? 'an answer'}`,
    what: `${card ? 'Answer it on the Chat tab while its card is open, else in the Claude app or at the Mac mini.' : write ? `Write to ${who} on the Chat tab.` : 'Answer it in the terminal at the Mac mini.'} Waiting ${ago(now - w.since)}.`,
    why: 'Until you answer, that session sits idle.',
    owner: null,
    fallback: who[0] ?? '?',
    meta: `since ${clock(w.since)}`,
    itemId: null,
    alert: null,
    chatHref: write ? '#chat' : null
  };
}

// An approval card from the server's `approvalWaits` (server lib/approval-wait.mjs,
// pageWaits: { who, run, tool, since, cardSince, row, chat }; board 3e5ab5f8): the hooks'
// waits and the chat's open cards as one list, each prompt once. The Alerts tile read only
// the hooks' waits (`needsYou`), and the live hooks close a subagent's wait seconds after it
// opens, so a run stuck on a card for nine hours (2026-11-30) had no card here. Where to
// answer is said from `chat`: whether the Chat tab can take the answer now; else it is the
// Claude app or the mini (APP_OR_MINI, live.js), the one place that always can. One with an `answer` (board 383b8656) was
// answered in JarvisOS, and it is not known that the answer arrived: it says that. The key holds
// no id (the server sends none): the card's time and its plain words, which stay the
// same from poll to poll.
export function okCard(w, now) {
  const who = plain(w?.who) ?? 'A session';
  const where = w?.answer
    ? unsureWords(plain(w?.run) ?? (who === 'A session' ? 'the session' : who), w.answer)
    : w?.chat === true ? 'Answer it on the Chat tab.' : noCardWords(w?.noCard) ?? `It can't be allowed on this page, so answer it in ${APP_OR_MINI}.`;
  const over = refusesWords(w, now);
  return {
    key: `wait:ok:${w.since}:${plain(w?.who) ?? ''}:${plain(w?.run) ?? ''}:${plain(w?.tool) ?? ''}`,
    group: 'alerts',
    approval: true,
    look: 'hot',
    chip: 'Waiting',
    title: approvalTitle(w),
    what: `${where} ${w?.answer?.how === 'refused' ? 'Asked' : 'Waiting'} ${ago(now - w.since)}.`,
    why: w?.answer?.how === 'refused' ? `If it still waits, that ${plain(w?.run) ? 'run' : 'session'} sits idle until you answer.` : `Until you answer${over ? ' or it refuses itself' : ''}, that ${plain(w?.run) ? 'run' : 'session'} sits idle.${over ? ` ${over}, and nothing in it runs then.` : ''}`,
    owner: null,
    fallback: (plain(w?.run) ?? who)[0] ?? '?',
    meta: `since ${clock(w.since)}`,
    itemId: null,
    alert: null,
    // A button to the Chat tab, when it can take the answer.
    chatHref: w?.chat === true ? '#chat' : null
  };
}

// The Alerts tile's cards: the sessions waiting first (they block work), then the
// raised alerts in the server's order. Acked alerts are counted for the label,
// never shown as cards. With the server's `approvalWaits` (a list; okCard), the approval
// cards come from it, oldest first, and `needsYou` gives only the other kinds of wait (a
// question, an idle prompt): its permission waits are in that list already, the other
// sessions' too. A server from before it sends none, and every wait is read from
// `needsYou`, as before. A prompt just answered here, the answer on its way, has no card, and
// neither has the lead at rest after a turn (`rest`, server lib/needs-you.mjs): nothing was asked.
export function alertCards({ alerts, acked, needsYou, approvalWaits = null, now, leadName = null }) {
  const hooks = (Array.isArray(needsYou) ? needsYou : []).filter(w => Number.isFinite(w?.since) && !isSent(w) && w.rest !== true);
  const fresh = Array.isArray(approvalWaits);
  const seen = new Map();
  const oks = (fresh ? approvalWaits : []).filter(w => w && Number.isFinite(w.since) && !isSent(w)).sort((a, b) => a.since - b.since).map(w => {
    const card = okCard(w, now);
    // Two prompts with one time and the same words: a second key, so the list stays a list.
    const n = seen.get(card.key) ?? 0;
    seen.set(card.key, n + 1);
    return n === 0 ? card : { ...card, key: `${card.key}#${n}` };
  });
  const waits = [...oks, ...(fresh ? hooks.filter(w => w.kind !== 'permission') : hooks).map(w => waitCard(w, now, leadName))];
  const raised = (Array.isArray(alerts) ? alerts : []).filter(a => typeof a?.key === 'string' && a.kind !== 'needs-you').map(a => alertCard(a));
  return { cards: [...waits, ...raised], acked: Array.isArray(acked) ? acked.length : 0 };
}

// ---- the cards ----

// (Also the card of a question answered on the Board or in a name's sheet: ask-here.js.)
export function itemCard(t, order, roster, soon) {
  const pri = PRIORITIES.includes(t.priority) ? t.priority : null;
  const tag = text(t.tag);
  return {
    key: `item:${t.id}`,
    group: soon ? 'due' : 'decide',
    look: soon ? soon.look : 'decide',
    chip: soon ? soon.chip : t.ask.kind === 'decide' ? 'Decide' : 'Do',
    title: cardTitle(t).text || '(no text)',
    what: text(t.ask.what),
    why: text(t.ask.why),
    owner: agentOf(ownerOf(t, roster), roster),
    fallback: tag ?? '',
    meta: `${pri ?? 'No priority'} · ${tag ?? 'No area'}`,
    itemId: String(t.id),
    // Whether the web links in its words can be tapped (links.js).
    links: linksFit(t),
    // What the card can take as an answer (answers.js; board 06cc2ce3), or null.
    answer: answerFor(t),
    // Where he has to be for it (places.js; board 44267fad), and whether it may never be
    // out of sight: a P0, or one due today or overdue.
    place: placeOf(t.ask),
    placeLine: placeLine(placeOf(t.ask)),
    // What decides whether, and until when, it can be put off (put-off.js, dayChoices).
    later: { priority: pri, due: t.due ?? null, ask: { time: t.ask.time ?? null } },
    p0: pri === 'P0',
    urgent: pri === 'P0' || (soon !== null && soon.diff <= 0),
    sort: { diff: soon?.diff ?? 0, time: HHMM.test(t.ask.time ?? '') ? t.ask.time : '99:99', rank: rank(pri), lane: t.lane === 'doing' ? 0 : 1, order, made: Date.parse(t.createdAt ?? '') || 0 }
  };
}

// The card of an ask that waits on his own words: what he would approve, what happens next, and
// when he was asked. It takes no answer and no Not now, and has no other button than Open Chat
// (YourWord.jsx), so it has none of the fields those are drawn from.
function wordCard(t, order, roster, soon, now) {
  const { answer: _answer, later: _later, ...card } = itemCard(t, order, roster, soon);
  const at = askedAt(t.ask.asked, now);
  return {
    ...card, group: 'word', word: true, look: soon && soon.diff <= 1 ? 'hot' : 'soon', chip: `Your word${soon ? ` · ${soon.chip}` : ''}`,
    sub: at === null ? null : `Asked ${at}`, asked: at === null ? null : t.ask.asked
  };
}

// An item whose reminder has come (`entry`, reminders.js): its card as it is, marked, or, when it
// asks nothing of him, one made from its own words. That one takes no answer and no Not now, is at
// no place and in no run: OK and In 1 hour are all it is there for.
const DETAIL_MAX = 280;
const clip = s => { const all = [...s]; return all.length > DETAIL_MAX ? `${all.slice(0, DETAIL_MAX).join('')}…` : s; };
function remindedCard(card, entry) {
  return { ...card, reminder: entry, look: card.look === 'decide' ? 'soon' : card.look, chip: card.noAsk && card.chip === 'Do' ? 'Reminder' : `Reminder · ${card.chip}` };
}
function noAskCard(t, order, roster, soon) {
  const card = itemCard({ ...t, ask: { kind: 'do', what: clip(cardDetail(t)) } }, order, roster, soon);
  return { ...card, noAsk: true, links: false, answer: null, later: null, place: null, placeLine: null };
}
// The reminded ones before the others, which keep their order.
const remindedFirst = list => list.sort((a, b) => (b.reminder ? 1 : 0) - (a.reminder ? 1 : 0));

// Every card, by tile. Your word: the longest asked first. Due soon: the soonest first (an overdue item before
// all), then by the ask's time and priority. Decide or do: by priority, the
// ones in Doing first. To push: by repo name. Alerts: the sessions waiting, then
// the alerts raised now. Heals: loop 2's cards (the server's `loops.proposals`),
// the oldest miss first. Posts: the drafts that wait on the review page (`posts`,
// review-queue.js's state), the oldest date first. `openCard` is 1 while the chat's open approval card shows above
// the list (home-card.js, besideCard, which took its wait out of `approvalWaits`), and
// `stillOpen` is true while the chat holds any open one, shown or not. `reminded` holds the items
// whose reminder has come, by id (reminders.js, dueReminders): those lead their tile, and one that
// asks nothing of him has a card too, among the due or the others by its date.
export function waitingCards({ items, today, roster, toPushEnv, alerts = [], acked = [], needsYou = [], approvalWaits = null, openCard = 0, stillOpen = false, loops = null, posts = null, reminded = null, now = Date.now() }) {
  const due = [];
  const decide = [];
  const word = [];
  (Array.isArray(items) ? items : []).forEach((t, order) => {
    const entry = (t && t.lane !== 'done' && reminded?.get(t.id)) || null;
    const asks = waits(t);
    if (!asks && entry === null) return;
    const soon = dueSoon(t, today);
    const card = !asks ? noAskCard(t, order, roster, soon) : isWord(t) ? wordCard(t, order, roster, soon, now) : itemCard(t, order, roster, soon);
    (card.word ? word : soon ? due : decide).push(entry === null ? card : remindedCard(card, entry));
  });
  due.sort((a, b) => a.sort.diff - b.sort.diff || a.sort.time.localeCompare(b.sort.time) || a.sort.rank - b.sort.rank || a.sort.order - b.sort.order);
  decide.sort((a, b) => a.sort.rank - b.sort.rank || a.sort.lane - b.sort.lane || a.sort.order - b.sort.order);
  const askedMs = c => (c.asked === null ? Infinity : Date.parse(c.asked));
  word.sort((a, b) => (askedMs(a) === askedMs(b) ? a.sort.order - b.sort.order : askedMs(a) - askedMs(b)));
  [due, decide, word].forEach(remindedFirst);
  const push = pushView(toPushEnv, roster);
  const a = alertCards({ alerts, acked, needsYou, approvalWaits, now, leadName: roster?.agents?.[0]?.name ?? null });
  const drafts = postsView(posts, { today, roster });
  return { posts: drafts.cards, postsNotes: drafts.notes, postsUnsure: drafts.unsure, word, due, decide, push: push.cards, pushKnown: push.known, pushNotes: push.notes, alerts: a.cards, ackedCount: a.acked, heals: healCards(loops, now), openCard: openCard === 1 ? 1 : 0, stillOpen: stillOpen === true };
}

const TILE_WORDS = { word: 'waiting on your word', due: 'due soon', decide: 'to decide or do', push: 'to push', alerts: 'alerts and waits', heals: 'to answer', posts: 'to review' };

// A card that may never wait behind "Show all" or a picked place: an urgent ask or draft
// (`urgent`: a P0, or dated today or earlier), what waits on his own word, a heal card, an
// alert, a session waiting, an item whose reminder has come.
export const inSight = c => c.urgent === true || Boolean(c.reminder) || c.word === true || c.group === 'heals' || c.group === 'alerts';

// What the panel shows: the count, the tiles, and the cards of the picked tile
// (or all of them: sessions waiting on an approval, items whose reminder has come, P0 asks, what waits on his word, heal cards, post drafts, due soon,
// then the other alerts and waits, then to push, then decide or do), the first 9 unless all are asked for. The Your word, Heals and Posts tiles show
// only while a card of theirs waits (or while picked), so the four tiles keep their grid
// on a phone the rest of the time. The approvals and the P0s lead so that no number of alerts,
// which are never cut, can push one down the page (board d6cc41df); a heal card is next because
// it expires 2 hours after its push (at 9 in the morning when those end at night), and a draft before the board's own asks, which would bury its date. The open approval card (`openCard`) is drawn above the
// list, whatever the filter: it counts in the total and the Alerts tile, and in the list's
// own numbers where the list would have held it (all of them, or Alerts). There, an open
// request that is not shown yet (`stillOpen`: one behind a card just closed) keeps the
// "Nothing is waiting" words away too, as do drafts that could not be read (`postsUnsure`),
// whose line (`notes`) is said with all of them or with Posts picked.
// The filter can be a place instead ("place:mini", places.js; board 44267fad): every ask
// for that place, never cut, so one trip clears them. A card that can't wait (inSight) is
// never out of sight: the first 9 of any list are joined by those after them (board
// d6cc41df), and with a place picked `elsewhere` holds the ones that are not on its list.
// `unsent`, the items whose last answer did not go (answers.js), join the first 9 the same way.
// `start`: the place is the one this device starts on (places.js; board a97c82ef), not one he
// picked. Then the list is cut at the first 9 like the one it stands in for, an item whose answer
// did not go is among the urgent ones above it, and `start` holds the line over it and the button
// to the whole list (`all`, null when nothing is out of sight for the place). An iPhone or iPad draws three
// of that start, or of the whole list when it starts on that (short-needs.js, over what this gives).
// `age` is how old the two reads behind it all are (list-age.js): a zero from an old one is null
// (`count`, and a tile's `n`), an empty list then says so (`unsure`), and cards stand under `asOf`.
// A question he dropped (`dropped`, needs.js) stays in the list and is counted nowhere.
const live = list => list.filter(c => c.dropped !== true).length;
export function waitingView(cards, { filter = null, all = false, unsent = [], age = null, start = false } = {}) {
  const alertsList = cards.alerts ?? [];
  const heals = cards.heals ?? [];
  const posts = cards.posts ?? [];
  const word = cards.word ?? [];
  const holdsPosts = !filter || filter === 'posts';
  const ackedCount = cards.ackedCount ?? 0;
  const ok = cards.openCard ?? 0;
  const holdsCard = !filter || filter === 'alerts';
  const above = holdsCard ? ok : 0;
  const total = word.length + live(cards.due) + live(cards.decide) + cards.push.length + alertsList.length + heals.length + posts.length + ok;
  // What has a place: the asks, without a reminded item that asks nothing.
  const asks = remindedFirst([...word, ...cards.due, ...cards.decide].filter(c => c.noAsk !== true));
  const usual = [...word, ...heals, ...posts, ...cards.due, ...alertsList, ...cards.push, ...cards.decide];
  const lead = c => (c.approval === true ? 0 : c.reminder ? 1 : c.p0 === true ? 2 : 3);
  const everything = usual.sort((a, b) => lead(a) - lead(b));
  const place = pickedPlace(filter);
  const list = place ? asks.filter(c => c.place === place.id) : filter === 'due' ? cards.due : filter === 'decide' ? cards.decide : filter === 'push' ? cards.push
    : filter === 'word' ? word : filter === 'alerts' ? alertsList : filter === 'heals' ? heals : filter === 'posts' ? posts : everything;
  const notSent = c => typeof c.itemId === 'string' && unsent.includes(c.itemId);
  const started = place !== null && start;
  // The place a device starts on is not his pick, so a failed read of the drafts is said there too.
  const notes = holdsPosts || started ? cards.postsNotes ?? [] : [];
  const elsewhere = place ? everything.filter(c => c.place !== place.id && (inSight(c) || (started && notSent(c)))) : [];
  const first = list.filter((c, i) => i < WAIT_SHOWN || inSight(c) || notSent(c));
  const shown = all || (place && !started) ? list : first;
  const capped = shown.length < list.length;
  // Without a To push reading its count is unknown, never a zero: the tile
  // shows a dash, and its notes (pushView) say why.
  const unknown = filter === 'push' && !cards.pushKnown;
  let showing;
  const gone = shown.length - live(shown);
  if (unknown) showing = `To push is unknown. Tap the tile again for all ${total}.`;
  else if (place) showing = `Showing ${live(shown)} ${place.showing}${elsewhere.length > 0 ? `, and ${live(elsewhere)} urgent elsewhere` : ''}. Tap "${place.label}" again for all ${total}.`;
  else if (filter) showing = `Showing ${live(shown) + above}${capped ? ` of ${live(list) + above}` : ''} ${TILE_WORDS[filter]}. Tap the tile again for all ${total}.`;
  else showing = capped ? `Showing ${live(shown) + above} of ${total}.` : `Showing all ${total}.`;
  if (gone > 0) showing += ` ${gone === 1 ? 'One more is' : `${gone} more are`} here until Jarvis takes ${gone === 1 ? 'it' : 'them'} off: you dropped ${gone === 1 ? 'it' : 'them'}.`;
  // Said of the whole list only when the board is good: it is the alerts and the repos then.
  const boardOnly = !filter && !cards.pushKnown && ageState(age, 'due') === 'ok';
  const nothing = shown.length + above > 0 || unknown || (holdsCard && cards.stillOpen === true) || (holdsPosts && cards.postsUnsure === true) ? null : place ? place.empty : boardOnly ? EMPTY.board : EMPTY[filter ?? 'all'];
  const unsure = nothing === null || boardOnly ? null : unsureEmpty(age, filter);
  const places = placeChips(asks.filter(c => c.dropped !== true), place?.id ?? null);
  return {
    total,
    count: sureCount(total, age, null),
    // For Stepping out's sheet, which has no line beside the number: no zero while the drafts or the
    // repos could not be read.
    sure: total === 0 && (cards.postsUnsure === true || !cards.pushKnown) ? null : sureCount(total, age, null),
    asOf: total > 0 ? asOfLine(age) : null,
    unsure: unsure !== null,
    tiles: [
      ...(word.length > 0 || filter === 'word' ? [{ id: 'word', label: 'Your word', n: word.length }] : []),
      ...(heals.length > 0 || filter === 'heals' ? [{ id: 'heals', label: 'Heals', n: heals.length }] : []),
      ...(posts.length > 0 || filter === 'posts' ? [{ id: 'posts', label: 'Posts', n: posts.length }] : []),
      { id: 'due', label: 'Due soon', n: live(cards.due) },
      { id: 'decide', label: 'Decide or do', n: live(cards.decide) },
      { id: 'push', label: 'To push', n: cards.pushKnown ? cards.push.length : null },
      { id: 'alerts', label: 'Alerts', n: alertsList.length + ok, sub: ackedCount > 0 ? `${ackedCount} acked` : null }
    ].map(t => ({ ...t, n: sureCount(t.n, age, t.id) })),
    places: places.map(p => ({ ...p, filter: placeFilter(p.id) })),
    place,
    start: started ? { line: startLine(place.id, places, live(shown), posts.length), all: total - ok > live(list) + live(elsewhere) ? `Show all ${total}` : null } : null,
    elsewhere,
    listed: list.length,
    shown,
    more: capped ? live(list) + above : 0,
    fewer: all && (!place || started) && list.length > first.length,
    showing,
    notes,
    empty: unsure ?? nothing
  };
}

const EMPTY = {
  // Under the line that says nothing is recorded as waiting on his word: this is the list's.
  all: 'Your list is empty.',
  board: 'Nothing on the board is on your list.',
  word: NONE_RECORDED,
  due: 'Nothing that waits on you is due in the next 7 days.',
  decide: 'No decision or task is waiting on you.',
  push: 'Nothing is staged to commit, and nothing is waiting to be pushed.',
  alerts: 'No alert is raised, and no session is waiting on you.',
  heals: 'No heal card is waiting on you.',
  posts: 'No post draft is waiting on you.'
};

// ---- Next 24 hours ----

// "You: <title>" for each item that waits on Jeff whose `due` date and ask's
// time fall within the next 24 hours, in the viewer's local time.
export function youEvents(items, now) {
  const end = now + DAY;
  const out = [];
  for (const t of Array.isArray(items) ? items : []) {
    if (!waits(t)) continue;
    const d = DUE.exec(String(t.due ?? ''));
    const h = HHMM.exec(String(t.ask.time ?? ''));
    if (!d || !h) continue;
    const at = new Date(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(h[1]), Number(h[2])).getTime();
    if (at > now && at <= end) out.push({ t: at, name: `You: ${cardTitle(t).text}`, owner: null, kind: 'you' });
  }
  return out;
}
