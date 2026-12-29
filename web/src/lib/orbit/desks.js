// Desks ("single pane" build 37; NEXT §194): one screen for each project, with what it needs from
// the owner, what is coming and what got done. A desk is an agent of config's roster, named by the
// areas `tagOwners` gives that agent; this file names none. What is nobody's is on the last one,
// "Everything else". Plain functions, no React and no DOM; checked by web/test/orbit-desks.test.js.
// Drawn by orbit/Desks.jsx (the row) and orbit/Desk.jsx (the page).
//
// What holds:
// - Nothing is counted here. A desk is handed the cards Needs you has (needs.js) less the other
//   desks' (`deskCards`), and its number is waitingView's over those. Every card is on exactly one
//   desk, so the desks add up to the number over Needs you, whatever tile or list a card is in.
// - Nothing vanishes for want of an owner: a tag with none, no tag, an owner the roster doesn't
//   know, an alert and an approval card are all on the last desk.
// - "Nothing" is said only when it is known: with an old or failed read, of one of its own repos
//   too, a desk with no card says its name alone, and its page what was not read.
import { dayNumber, localToday } from '../due.js';
import { firstSentence, cardTitle, ownerOf } from './board.js';
import { clock, unavailable, REST, deskHash } from './page.js';
import { when } from './health.js';
import { envelopeOf } from '../format.js';
import { waitingView, waits, askTime, pushView } from './waiting.js';
import { closeRun } from './question-run.js';
import { pausePicks } from './picks.js';
import { dateWords } from './review-queue.js';
import { verdictFor } from './routines.js';

// The last desk (page.js, REST).
export const REST_NAME = 'Everything else';

const DAY = 24 * 3600e3;
export const COMING_DAYS = 14;
export const DONE_DAYS = 7;
export const DONE_SHOWN = 8;
export const JOBS_SHOWN = 8;
// In Coming up a date is never behind Show all; of the jobs' next runs, the first few show.
export const RUNS_SHOWN = 4;
// How much of a finished item's first sentence shows: more than a title's, since it is all there is.
export const DONE_MAX = 140;

// ---- which desk ----

// "Garden", "Garden and Shed", "Garden, Shed and 2 more".
const joined = names => (names.length <= 1 ? names[0] ?? null
  : names.length <= 3 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
    : `${names[0]}, ${names[1]} and ${names.length - 2} more`);

// Every desk there is, in the roster's order and the last one last. An agent with no area has a desk
// too, under its own name: a card can be its (a job of its that failed).
export function desksOf(roster) {
  const owned = Object.entries(roster?.tagOwners ?? {});
  const list = (roster?.agents ?? []).map((agent, index) => {
    const areas = owned.filter(([, key]) => key === agent.key).map(([tag]) => tag.trim()).filter(Boolean);
    return { key: agent.key, name: joined(areas) ?? agent.name, areas, agent: { ...agent, index } };
  });
  return [...list, { key: REST, name: REST_NAME, areas: [], agent: null }];
}

const known = (key, roster) => ((roster?.agents ?? []).some(a => a.key === key) ? key : REST);
export const deskOfItem = (item, roster) => known(ownerOf(item, roster), roster);

// The desk of a card of Needs you. Its owner's, as the card itself shows it: a board item's, a
// repo's, a draft's. A failed or missed job goes to the job's owner, whom its card doesn't name.
const JOB_ALERT = /^cron:launchd:(.+)$/;
const ownerOfJob = (jobs, label) => (typeof label === 'string' && Object.hasOwn(jobs ?? {}, label) ? jobs[label]?.owner ?? null : null);
function ownerOfCard(card, jobs) {
  if (card.owner) return card.owner.key;
  const label = JOB_ALERT.exec(String(card.key).replace(/^alert:/, ''))?.[1];
  if (label !== undefined) return ownerOfJob(jobs, label);
  if (card.heal) {
    // A missed run's card has its job's name and no label: one name, one job, or nobody's.
    const same = Object.keys(jobs ?? {}).filter(l => jobs[l]?.name === card.heal.name);
    return same.length === 1 ? ownerOfJob(jobs, same[0]) : null;
  }
  return null;
}
export const deskOfCard = (card, { roster, jobs }) => known(ownerOfCard(card, jobs), roster);

// The cards of one desk, in the shape waitingCards has: every list of cards there is, whatever its
// name, so one added to Needs you later is on a desk too. The open approval card is no list's; it
// and a request that waits behind it are the last desk's. The drafts' line, and whether they are
// not known, go to their owner's desk, and to every desk while the owner has not been read.
export function deskCards(cards, key, { roster, jobs, posts = null }) {
  const rest = key === REST;
  const out = {};
  for (const [name, value] of Object.entries(cards)) {
    out[name] = Array.isArray(value) && !name.endsWith('Notes') ? value.filter(c => deskOfCard(c, { roster, jobs }) === key) : value;
  }
  const drafts = posts?.owner ? known(posts.owner, roster) : null;
  return {
    ...out, openCard: rest ? cards.openCard : 0, stillOpen: rest && cards.stillOpen, ackedCount: rest ? cards.ackedCount : 0,
    postsNotes: key === (drafts ?? REST) || (drafts === null && cards.postsUnsure) ? cards.postsNotes : [], postsUnsure: cards.postsUnsure && (drafts === null || drafts === key)
  };
}

// What of the repos was not read for this desk, in lines for its page; none for no gap. With no list
// at all every desk may have one waiting. With a list it is each desk's own repos: one that could not
// be read, or the last list of them from before a check that failed. Repos that were never set up to
// be checked are an empty list, and no gap.
export function pushGaps(toPush, key, roster) {
  const repos = toPush?.data?.repos;
  if (!Array.isArray(repos)) return pushView(toPush, roster).notes;
  const own = repos.filter(r => typeof r?.name === 'string' && known(r.owner, roster) === key);
  const old = own.length > 0 && toPush.status === 'stale' ? [`What is to push here is from an earlier check: ${toPush.error ?? 'the last one failed'}.`] : [];
  return [...old, ...pushView({ status: 'ok', data: { repos: own.filter(r => r.state !== 'ok') } }, roster).notes];
}
// Whether something that could wait here was not read: the drafts, or a repo (`gaps`, pushGaps').
export const unreadOn = (cards, gaps) => cards.postsUnsure === true || gaps.length > 0;
// How many a desk has for him, by the number over the panel it opens; null when a zero is not
// known: from an old read (waitingView's `count`), or with something not read.
export function deskCount(cards, { age, gaps }) {
  const { count } = waitingView(cards, { age });
  return count === 0 && unreadOn(cards, gaps) ? null : count;
}

// ---- the row on the Overview ----

export const chipId = key => `o-desk-chip-${key}`;
export const waitWords = n => (n === null ? null : n === 0 ? 'nothing for you' : `${n} for you`);

// The chips: the desks with something for him first, each group in the roster's order, so a chip
// moves only when a desk is cleared or gets its first. A desk with no area shows only while
// something waits on it, and so does the last one. No row at all while config names no area.
export function deskRow({ needs, roster, jobs, posts, toPush }) {
  const all = desksOf(roster);
  if (needs.age === null || !all.some(d => d.areas.length > 0)) return [];
  const row = all.map(d => ({ key: d.key, name: d.name, plain: d.areas.length > 0, n: deskCount(deskCards(needs.cards, d.key, { roster, jobs, posts }), { age: needs.age, gaps: pushGaps(toPush, d.key, roster) }) }))
    .filter(d => d.plain || d.n > 0)
    .map(({ key, name, n }) => ({ key, name, n, words: waitWords(n), href: deskHash(key), id: chipId(key) }));
  return [...row.filter(d => d.n > 0), ...row.filter(d => !(d.n > 0))];
}

// ---- a desk's page ----

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// "Today", "Tomorrow", "Fri 12-26", "Overdue Mon 12-15".
function dayWords(day, today) {
  const n = dayNumber(day), diff = n - dayNumber(today);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  const date = `${WEEKDAYS[((n % 7) + 7 + 4) % 7]} ${day.slice(0, 4) === today.slice(0, 4) ? day.slice(5) : day}`; // 1970-01-01 was a Thursday
  return diff < 0 ? `Overdue ${date}` : date;
}
const minutesOf = hhmm => { const m = /^(\d\d):(\d\d)$/.exec(hhmm ?? ''); return m && askTime(hhmm) !== null ? Number(m[1]) * 60 + Number(m[2]) : -1; };

// What is dated on this desk, from overdue to COMING_DAYS from today: its open board items, its
// drafts and the next run of each of its jobs, the soonest first. `waits`: it is also a card under
// For you. A draft with no date is there alone.
export function comingUp({ key, todos, posts, crons, jobs, roster, away = [], now }) {
  const today = localToday(new Date(now)), first = dayNumber(today);
  const near = day => { const d = dayNumber(day); return d !== null && d - first <= COMING_DAYS; };
  const rows = [];
  for (const t of todos) {
    if (!t || t.lane === 'done' || !near(t.due) || deskOfItem(t, roster) !== key) continue;
    const time = askTime(t.ask?.time);
    rows.push({ key: `item:${t.id}`, kind: 'item', day: t.due, min: minutesOf(t.ask?.time), when: `${dayWords(t.due, today)}${time ? ` ${time}` : ''}`, title: cardTitle(t).text || '(no text)', id: String(t.id), waits: waits(t) && !away.includes(t.id), late: dayNumber(t.due) < first });
  }
  // Drafts with no owner are the last desk's, as their cards are.
  if (posts && known(posts.owner, roster) === key) {
    for (const d of posts.drafts) {
      if (dateWords(d.id, today) === null || !near(d.id)) continue;
      rows.push({ key: `post:${d.id}`, kind: 'post', day: d.id, min: -1, when: dayWords(d.id, today), title: `Post draft: ${d.title ?? firstSentence(d.text)}`, id: null, waits: true, late: dayNumber(d.id) < first });
    }
  }
  for (const j of jobsOf({ key, crons, jobs, roster })) {
    const t = j.cron?.nextRunAt;
    if (!Number.isFinite(t) || t <= now) continue;
    const at = new Date(t), day = localToday(at);
    if (near(day)) rows.push({ key: `job:${j.label}`, kind: 'job', day, min: at.getHours() * 60 + at.getMinutes(), when: `${dayWords(day, today)} ${clock(t)}`, title: j.name, id: null, waits: false, late: false });
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || a.min - b.min || a.title.localeCompare(b.title));
}

// What was finished on this desk in the last DONE_DAYS, the newest first: the first sentence of its
// text, by the rule of the board's own titles (firstSentence). Once done, an item's text is what
// came of it, and its title still says what was asked.
export function doneThisWeek({ key, todos, roster, now }) {
  return todos.map((t, order) => ({ t, order, at: t?.lane === 'done' ? Date.parse(t.doneAt ?? '') : NaN }))
    .filter(x => x.at > now - DONE_DAYS * DAY && deskOfItem(x.t, roster) === key)
    .sort((a, b) => b.at - a.at || b.order - a.order)
    .map(({ t, at }) => ({ id: String(t.id), text: firstSentence(t.text, DONE_MAX) || cardTitle(t).text || '(no text)', when: when(at, now) }));
}

// The scheduled jobs of a desk: config's with this owner, and on the last one those with none and
// any other the Mac runs.
function jobsOf({ key, crons, jobs, roster }) {
  const list = Array.isArray(crons) ? crons : [];
  const labels = [...new Set([...Object.keys(jobs ?? {}), ...list.map(c => c?.label).filter(l => typeof l === 'string')])];
  return labels.filter(l => known(ownerOfJob(jobs, l), roster) === key)
    .map(label => ({ label, name: jobs?.[label]?.name ?? label.split('.').pop(), cron: list.find(c => c?.label === label) ?? null }));
}

// ---- a job that says nothing ("single pane" build 42; NEXT §201) ----
//
// A job that finds nothing to do posts nothing, and one that never started posts nothing either.
// Two lines tell them apart, from what the page already has: the job's last run (when its log was
// last written) and the Feed's posts of the desk's own agent.

// A post counts as that run's from an hour before the log last moved to ten minutes after: a run
// posts while it works, and the two clocks are not one. A long run may have posted earlier than
// that hour, so the time it was due, when that is the earlier, is where its posts start.
export const SAID_BEFORE_MS = 60 * 60e3;
export const SAID_AFTER_MS = 10 * 60e3;
// Only jobs on a calendar, due at most twice a day over the week `dueAt` covers: a watcher that
// runs every few minutes is meant to be silent, and saying so on each would be noise.
export const SAID_MAX_DUE = 14;
// How long after its time a job may still be on its way (the Mac asleep at that minute).
export const LATE_AFTER_MS = 30 * 60e3;
export const SAID_NOTHING = 'posted nothing';
const isPost = p => p !== null && typeof p === 'object' && typeof p.agent === 'string' && Number.isFinite(p.at);
const dues = cron => (Array.isArray(cron?.dueAt) ? cron.dueAt.filter(Number.isFinite) : []);

// Whether the desk's agent posted nothing around this job's last run. True only when it is known:
// the Feed was read whole (`feed` is GET /api/feed's answer with `readAt`, when the page got it)
// after the run was over, it lists this agent, and what it holds of the agent reaches back past
// the run. The Feed keeps an agent's newest posts, so a run older than all of them may have had
// one that is no longer kept: then nothing is said. Nor when the Feed skipped a line it could
// not read: the Feed does not say whose it was, and it may have been this run's post.
export function saidNothing(feed, key, cron) {
  const last = cron?.lastRunAt, due = dues(cron);
  if (!Number.isFinite(last) || due.length === 0 || due.length > SAID_MAX_DUE) return false;
  if (feed?.status !== 'ok' || !Array.isArray(feed.posts) || !Array.isArray(feed.agents) || !feed.agents.some(a => a?.key === key)) return false;
  if (feed.dropped > 0 || feed.unreadable > 0 || feed.skipped > 0 || !(feed.readAt >= last + SAID_AFTER_MS)) return false;
  const own = [...feed.posts, feed.pinned?.brief, feed.pinned?.digest].filter(p => isPost(p) && p.agent === key);
  // The run began at the newest time it was due before its log last moved, at the earliest.
  const began = due.filter(t => t <= last).sort((a, b) => a - b).at(-1) ?? last;
  const from = Math.min(last - SAID_BEFORE_MS, began), to = last + SAID_AFTER_MS;
  if (own.some(p => p.at >= from && p.at <= to)) return false;
  return own.length === 0 || own.some(p => p.at < from);
}

// The time today this job was due and has no run since, or null: the newest of today's times
// that is LATE_AFTER_MS old, by the Scheduled lane's own verdict (routines.js, `late`), so the
// two never disagree. Nothing is said of a job whose run time isn't known.
export function lateToday(cron, now) {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const due = dues(cron).filter(t => t >= start && t <= now - LATE_AFTER_MS).sort((a, b) => a - b).at(-1);
  return due !== undefined && verdictFor(cron, due, now) === 'late' ? due : null;
}

// Each job with its last verdict, the failed ones first. The words are job-status's own reading of
// it (server/lib/health.mjs), as the Jobs chip has them. One that was due today and has no run
// since says so, and one that ran well while its desk said nothing in the Feed around that run
// says that: silence is then a thing he can see. The last desk's jobs have no agent of their own,
// so none of them is called silent.
export function jobRows({ key, crons, jobs, roster, now, feed = null }) {
  const ORDER = { bad: 0, idle: 1, ok: 1 };
  return jobsOf({ key, crons, jobs, roster }).map(({ label, name, cron }) => {
    const at = Number.isFinite(cron?.lastRunAt) ? ` ${when(cron.lastRunAt, now)}` : '';
    const late = cron?.state === 'ok' ? lateToday(cron, now) : null;
    const silent = key !== REST && saidNothing(feed, key, cron) ? `, ${SAID_NOTHING}` : '';
    const say = cron === null ? ['not scheduled on the Mac mini now', 'idle']
      : cron.state === 'failed' ? (word => (cron.ack ? [`${word}, acknowledged`, 'idle'] : [word, 'bad']))(cron.stillRunning === true ? 'still running after 2 h; the run before it failed' : `failed${at}`)
        : cron.state === 'never' ? ['has not run yet', 'idle']
          : cron.held === true ? ['running now; the run before it failed', 'idle']
            : cron.state === 'quiet' ? [`ran${at}, its log is old`, 'idle']
              : late !== null ? [`no run yet today, due ${clock(late)}; last ran OK${at}`, 'idle']
                : cron.state === 'ok' ? [`ran OK${at}${silent}`, 'ok'] : ['no reading of it now', 'idle'];
    return { key: label, name, words: say[0], tone: say[1] };
  }).sort((a, b) => ORDER[a.tone] - ORDER[b.tone] || a.name.localeCompare(b.name));
}

// Everything a desk's page draws but its cards, which are Waiting.jsx's over `cards`. Null for an
// address that is no desk's, `loading` while config or the board has not come.
export function deskView({ key, needs, payload, board, roster, posts, now, feed = null }) {
  const config = payload?.config?.data ?? null;
  if (config === null || !board.loaded) return { state: 'loading', name: null };
  const desk = desksOf(roster).find(d => d.key === key);
  if (!desk) return { state: 'none', name: null };
  const jobs = config.jobs ?? {};
  const env = envelopeOf(payload.crons);
  const crons = env.data;
  const todos = board.todos.filter(Boolean);
  const away = needs.away.filter(a => deskOfItem(todos.find(t => t.id === a.item), roster) === key);
  const cards = deskCards(needs.cards, key, { roster, jobs, posts });
  const gaps = pushGaps(payload.toPush, key, roster);
  const coming = comingUp({ key, todos, posts, crons, jobs, roster, away: needs.away.map(a => a.item), now });
  const runs = coming.filter(r => r.kind === 'job').slice(0, RUNS_SHOWN);
  const done = doneThisWeek({ key, todos, roster, now });
  const rows = jobRows({ key, crons, jobs, roster, now, feed });
  return {
    state: 'ok', key, name: desk.name, agent: desk.agent, rest: key === REST,
    // The panel's half: its cards, what is put off here, and whose words typed and not sent these
    // are (`mine`, an item's id), so another desk's are never said to be lost here.
    // `count` is its chip's number, and `pushGaps` what of its repos was not read.
    cards, away, count: deskCount(cards, { age: needs.age, gaps }), unread: unreadOn(cards, gaps), pushGaps: gaps, mine: id => deskOfItem(todos.find(t => String(t.id) === id), roster) === key,
    mineAlert: alertKey => deskOfCard({ key: `alert:${alertKey}` }, { roster, jobs }) === key,
    coming, comingFirst: coming.filter(r => r.kind !== 'job' || runs.includes(r)),
    done, doneFirst: done.slice(0, DONE_SHOWN),
    jobs: rows, jobsFirst: rows.slice(0, JOBS_SHOWN),
    jobsNote: env.status === 'unavailable' ? `Scheduled jobs: ${unavailable(env)}` : null,
    open: todos.some(t => t.lane !== 'done' && deskOfItem(t, roster) === key)
  };
}

// What is picked and open on a desk once he is back on the Overview: his place in its list, and no
// card, run or picks list of it, so the next look at the desk is at the desk.
export const leftDesk = state => ({ ...state, open: null, all: false, run: closeRun(state.run), picks: pausePicks(state.picks) });

// ---- the words ----

export const NOTHING = 'Nothing here is waiting on you.';
export const NOTHING_ON_BOARD = 'Nothing on the board is waiting on you here.';
// The end of Answer one at a time on a desk: other desks may have open ones.
export const NO_ASKS_HERE = 'Nothing is open on this desk now.';
export const NO_COMING = `Nothing is dated in the next ${COMING_DAYS} days.`;
export const NO_DONE = `Nothing was finished in the last ${DONE_DAYS} days.`;
export const NO_DESK = 'There is no desk at this address. The link may be old, or its owner may have left the list.';
// What Ask about this desk writes in the message box, for him to finish and send.
export const deskAsk = name => `About the ${name} desk: `;
