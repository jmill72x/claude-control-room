// "Discord: what is left" (Retire.jsx; NEXT §210): the card's words, from GET /api/retire
// (server/lib/retire.mjs, which has the rules of each row). The card reports and switches nothing.
// Only a row the server calls done is counted; one that can't be read says "Can't tell", and so does
// anything here that this page does not know. The drill's row says what the drill's record says, and
// nothing says that it is enough: that is the owner's to say.
import { dayLabel } from './feed.js';
import { clock } from './page.js';

export const RETIRE_POLL_MS = 60e3;
export const RETIRE_OLD_MS = 5 * 60e3;
export const STATE_WORDS = Object.freeze({ done: 'Done', open: 'Not yet', unknown: 'Can\'t tell' });
// The parts of Chat's settings a button opens, by the ids of their headings.
export const PLACES = Object.freeze({ backup: 'o-backup-title', drill: 'o-drill-title' });

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = v => (typeof v === 'string' && v.trim() !== '' ? v : null);
const count = v => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const list = parts => (parts.length < 2 ? parts.join('') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`);

// The server's count of the alerts (server/lib/reached.mjs), or 'lost' for one this page can't read.
const COUNTS = ['alerts', 'sent', 'ntfy', 'held', 'none', 'critical', 'criticalSent', 'criticalNtfy', 'criticalHeld', 'criticalNone', 'again', 'stops'];
function cleanCount(c) {
  if (!isObject(c) || typeof c.off !== 'boolean' || !Number.isFinite(c.since) || !COUNTS.every(k => count(c[k]) !== null)) return 'lost';
  if (c.sent + c.ntfy + c.held + c.none !== c.alerts || c.criticalSent + c.criticalNtfy + c.criticalHeld + c.criticalNone !== c.critical || c.critical > c.alerts) return 'lost';
  const gaps = Array.isArray(c.gaps) ? c.gaps.filter(g => isObject(g) && Number.isFinite(g.from) && Number.isFinite(g.to)) : [];
  return { ...c, whole: c.whole === true, gaps, other: c.other !== false || gaps.length === 0, phone: c.phone === true, last: isObject(c.last) && Number.isFinite(c.last.at) ? c.last : null };
}

// The answer as this page takes it, or null for one it can't read. A state it does not know is "can't tell".
export function cleanRetire(v) {
  if (!isObject(v) || !['left', 'off', 'gone'].includes(v.state) || !Number.isFinite(v.at)) return null;
  const counted = v.count === undefined || v.count === null ? {} : { count: cleanCount(v.count) };
  if (v.state !== 'left') return { state: v.state, at: v.at, rows: [], ...(v.state === 'off' ? counted : {}) };
  if (!Array.isArray(v.rows) || v.rows.length === 0) return null;
  const rows = v.rows.filter(r => isObject(r) && text(r.id) !== null).map(r => ({ ...r, state: Object.hasOwn(STATE_WORDS, r.state ?? '') ? r.state : 'unknown' }));
  if (rows.length !== v.rows.length) return null;
  // A server from before the seven days sends no row of them, so whether they are there is not known.
  if (!rows.some(r => r.id === 'days')) rows.splice(rows.findIndex(r => r.id === 'drill') + 1, 0, { id: 'days', state: 'unknown' });
  return { state: 'left', at: v.at, switch: text(v.switch) ?? 'unknown', steps: v.steps === true, rows, ...counted };
}

// "today", "yesterday", "Tue 12-15".
export const dayWords = (at, now) => dayLabel(at, now).replace(/^(Today|Yesterday)$/, w => w.toLowerCase());
const on = (at, now) => { const d = Number.isFinite(at) ? dayWords(at, now) : ''; return d === '' ? '' : /^(today|yesterday)$/.test(d) ? ` ${d}` : ` on ${d}`; };

const DRILL_ALERT = { yes: ' The backup alert arrived.', no: ' The backup alert did not arrive.' };
// The agents: whose posts never arrived, and who has gone longest without one, which is no fault.
const neverOf = r => (Array.isArray(r.never) ? r.never : []).map(text).filter(Boolean);
const neverLine = r => { const names = neverOf(r); return names.length === 0 ? 'Not every agent has posted in JarvisOS yet.' : `${list(names)} ${names.length === 1 ? 'has' : 'have'} not posted in JarvisOS yet.`; };
const quietest = (q, now) => {
  const name = text(q?.name);
  if (name === null) return '';
  if (Number.isFinite(q.at)) return ` The quietest, ${name}, last posted${on(q.at, now)}.`;
  return Number.isFinite(q.since) ? ` The quietest, ${name}, was first seen${on(q.since, now)} and has no post left to show.` : '';
};

// The seven days: how far they are, and what spoiled one. "All sent" is said only of the days that count.
const alertsWord = n => `${n} ${n === 1 ? 'alert' : 'alerts'}`;
const missWords = (m, now) => (isObject(m) ? `${m.critical === true ? 'a critical alert' : 'an alert'} was not sent to a device${on(m.at, now)}${Number.isFinite(m.at) ? ` at ${clock(m.at)}` : ''}` : '');
const stopWhy = (s, now) => (isObject(s) && Number.isFinite(s.from) && Number.isFinite(s.to) && s.from < s.to ? `the count did not run ${stopWords(s, now)}` : 'whether every alert was counted can\'t be told');
const dayOf = r => (count(r.day) === null || count(r.of) === null ? '' : `day ${r.day} of ${r.of}`);
const noCritical = r => r.critical === 0 && count(r.alerts) >= (count(r.least) ?? 10);
const DAYS_AGAIN ='They begin again tomorrow';
// (Never "of them": beside the critical ones that would name one of those, and they are never late.)
const lateWords = n => (count(n) > 0 ? ` ${alertsWord(n)} ${n === 1 ? 'was' : 'were'} sent more than an hour late.` : '');
// How the alerts on the days that count went. By ntfy alone, or late, is said, never left in "all sent".
function howSent(r) {
  const n = count(r.alerts) ?? 0, critical = count(r.critical) ?? 0, ntfy = Math.min(count(r.ntfy) ?? 0, n);
  const sent = ntfy === 0 ? `${n === 1 ? '' : 'all '}sent` : ntfy === n ? `${n === 1 ? '' : 'all '}by ntfy alone` : `${n - ntfy} sent to a device and ${ntfy} by ntfy alone`;
  // Said of the critical ones only where the line does not say it of all.
  const alone = ntfy < n ? Math.min(count(r.criticalNtfy) ?? 0, critical) : 0;
  const how = alone === 0 ? '' : alone < critical ? `, ${alone} of them by ntfy alone` : `, ${critical === 1 ? '' : critical === 2 ? 'both ' : 'all '}by ntfy alone`;
  return `${sent}${critical > 0 ? `, ${critical} critical${how}` : ''}.${lateWords(r.late)}`;
}
const lostWords = (r, now) => { const lost = count(r.lost) ?? 0; return lost === 0 ? '' : ` ${r.today === true && lost === 1 ? 'Today does' : lost === 1 ? 'One day did' : `${lost} days did`} not count${r.today === true && lost > 1 ? ', today among them' : ''}: ${stopWhy(r.stop, now)}.`; };
function daysLine(r, now) {
  const n = count(r.alerts) ?? 0, day = dayOf(r), miss = missWords(r.miss, now);
  return `${day === '' ? 'They have begun' : day.replace('d', 'D')}. ${n === 0 ? 'No alert so far.' : `${alertsWord(n)} so far, ${howSent(r)}`}${miss === '' ? '' : ` They began again: ${miss}.`}${lostWords(r, now)}`;
}
// The days that count may be more than seven, and the numbers are of all of them and of today so far.
function daysDone(r, now) {
  const clean = count(r.clean) ?? count(r.of) ?? 7;
  return `${clean} days with every alert sent. On them${r.today === true ? '' : ' and today'}: ${alertsWord(count(r.alerts) ?? 0)}, ${howSent(r)}${lostWords(r, now)}`;
}

// Each of the server's own rows: its name, where it is read, what it says when it can't be told, its
// line when done, its line for each reason it is not, what to do next, and its button.
const ROWS = {
  backup: {
    name: 'Backup alerts', from: 'the Mac mini\'s Keychain and your answer to the test', lost: 'The Mac mini could not look.',
    done: (r, now) => `Set up, and your test arrived${on(r.at, now)}.`,
    open: { none: () => 'Not set up yet.', untested: () => 'Set up, but no test has arrived yet.' },
    next: () => 'the backup alerts, two minutes on your phone', button: () => ({ label: 'Set up backup alerts', to: PLACES.backup })
  },
  iphone: {
    name: 'Your iPhone counts for notifications', from: 'the list of paired devices', lost: 'The list could not be read.',
    done: r => `${text(r.name) ?? 'An iPhone'} is counted.`,
    open: { none: () => 'No iPhone is counted yet. It is under "If JarvisOS is down" in Chat\'s settings, on the iPhone.', push: r => `${text(r.name) ?? 'The iPhone'} is counted, but its notifications are off.` },
    next: r => (r.why === 'push' ? 'notifications on, on your iPhone' : 'count your iPhone, in Chat\'s settings')
  },
  feeds: {
    name: 'Feeds and alerts in JarvisOS only', from: 'the feeds\' switch', lost: 'The switch could not be read.',
    done: (r, now) => `They left Discord${on(r.at, now)}.`,
    open: { both: () => 'They still go to Discord as well. The switch is under Switches in Chat\'s settings.', odd: () => 'Something is in the switch\'s place that does not count, so they still go to Discord.' },
    next: () => 'the feeds and alerts, in Switches'
  },
  drill: {
    name: 'Fire drill', from: 'the fire drill\'s record and your answers', lost: 'The record could not be read.',
    done: (r, now) => `Passed${on(r.at, now)}.${DRILL_ALERT[r.alert] ?? ''}`,
    open: {
      none: () => 'None has run yet.',
      old: (r, now) => `The last one passed${on(r.at, now)}, more than 14 days ago.${DRILL_ALERT[r.alert] ?? ''}`,
      failed: (r, now) => `Not passed${on(r.at, now)}.${DRILL_ALERT[r.alert] ?? ''}`,
      practice: (r, now) => `A practice run${on(r.at, now)}, which does not count as passed.${DRILL_ALERT[r.alert] ?? ''}`,
      short: (r, now) => `One ran${on(r.at, now)}, but it was cut short, so it does not count.`,
      unfinished: (r, now) => `One ran${on(r.at, now)}, and not all of its questions were answered.${DRILL_ALERT[r.alert] ?? ''}`,
      answers: (r, now) => `One ran${on(r.at, now)}. Its result is not final yet.`
    },
    next: r => (r.why === 'answers' ? 'your answers to the fire drill' : 'the fire drill, 15 minutes on your phone'), button: r => ({ label: r.why === 'answers' ? 'Answer the drill' : 'Start the drill', to: PLACES.drill })
  },
  days: {
    name: 'Seven days with every alert sent', from: 'the count of the alerts, since the feeds left Discord', lost: 'The count could not be read, or it does not run.',
    done: daysDone,
    open: {
      feeds: () => 'They begin the day the feeds and alerts leave Discord.',
      again: (r, now) => `${DAYS_AGAIN}: ${missWords(r.miss, now)}. ${OWN_NTFY}`,
      late: () => 'They begin tomorrow. The count itself began only today.',
      days: daysLine,
      few: r => (noCritical(r) ? `The days are there, but none of the ${r.alerts} alerts was critical. It takes one that is.`
        : `The days are there, but too few alerts: ${count(r.alerts) ?? 0}, ${count(r.critical) ?? 0} critical. It takes ${count(r.least) ?? 10}, one of them critical.`)
    },
    // For a line that has only names.
    brief: r => (r.why === 'days' ? dayOf(r) : r.why === 'few' ? (noCritical(r) ? 'no critical alert yet' : 'too few alerts') : r.why === 'again' || r.why === 'late' ? 'from tomorrow' : ''),
    next: r => (r.why === 'few' ? noCritical(r) ? 'a critical alert that is sent' : `more alerts, ${count(r.least) ?? 10} with a critical one among them` : `seven days with every alert sent${r.why === 'days' && dayOf(r) !== '' ? `, ${dayOf(r)}` : r.why === 'again' || r.why === 'late' ? ', from tomorrow' : ''}`)
  },
  channel: {
    name: 'Jarvis connected through JarvisOS', from: 'his connection, as it is now', lost: 'The server can\'t say.',
    done: r => (text(r.version) === null ? 'Connected. He did not say which version of the channel.' : `Connected, channel ${r.version}.`),
    open: { away: () => 'Not connected now.' }, next: () => 'Jarvis connected to JarvisOS again'
  },
  agents: {
    name: 'Every agent\'s posts arrive in JarvisOS', from: 'the Feed, which the agents write themselves, and the record of who was seen in it', lost: 'The Feed, or who posted in it before, could not be read whole.',
    done: (r, now) => `${count(r.of) === null ? 'Each of them has' : `All ${r.of} have`} posted here.${quietest(r.quietest, now)}`,
    open: { never: neverLine, silent: () => 'Nothing from any agent has arrived in the last 7 days.' },
    next: r => { const names = neverOf(r); return r.why === 'silent' ? 'a post in the Feed from any agent' : names.length === 0 ? 'a first post from each agent' : `a first post from ${list(names)}`; }
  }
};

function stepLine(r) {
  const of = count(r.of), ready = count(r.ready), missing = count(r.missing);
  if (of === null || ready === null || missing === null) return r.state === 'done' ? 'Done on the board.' : r.state === 'open' ? 'Not done on the board yet.' : 'The board could not be read, or this step\'s setting on the Mac mini.';
  const gone = missing === 0 ? '' : ` ${missing} ${missing === 1 ? 'is' : 'are'} not on it.`;
  return of === 1 ? (r.state === 'done' ? 'Its item on the board is done.' : r.state === 'open' ? 'Its item on the board is not done yet.' : 'Its item is not on the board.') : `${ready} of its ${of} items on the board ${ready === 1 ? 'is' : 'are'} done.${gone}`;
}

// A row's name with how far it is, for the line in Switches that lists what is not ready.
export const briefName = r => { const known = Object.hasOwn(ROWS, r.id) ? ROWS[r.id] : null, more = known?.brief?.(r) ?? ''; return `${cardRow(r, 0).name}${more === '' ? '' : ` (${more})`}`; };

// (The Switches' last row shows five of these before Discord's own switch is made: start-switch.js.)
export function cardRow(r, now) {
  const known = Object.hasOwn(ROWS, r.id) ? ROWS[r.id] : null;
  const base = { key: r.id, state: r.state, mark: STATE_WORDS[r.state], button: null, next: null };
  if (known === null) {
    const step = /^step-\d+$/.test(r.id), name = text(r.name) ?? (step ? 'A step on Jarvis\'s list' : 'Something this page doesn\'t know');
    return { ...base, name, line: stepLine(r), from: 'the board', next: `Jarvis's step, "${name}"` };
  }
  const { name, from } = known;
  if (r.state === 'done') return { ...base, name, from, line: known.done(r, now) };
  if (r.state === 'unknown') return { ...base, name, from, line: known.lost };
  const why = Object.hasOwn(known.open, r.why ?? '') ? known.open[r.why](r, now) : 'Not done yet.';
  return { ...base, name, from, line: why, next: known.next(r), button: known.button?.(r) ?? null };
}

// What is made of Discord's own switch, which is the last thing and no row: only when there is
// something to say.
const SWITCH_LINES = {
  waits: 'Discord\'s own switch is made. It counts from Jarvis\'s next start.',
  again: 'Discord\'s own switch was made again. Jarvis\'s last start had already left Discord out.',
  unsaid: 'Discord\'s switch is made and Jarvis has started since. Check that the bot shows offline.',
  kept: 'Discord\'s switch is made, but Jarvis\'s last start kept Discord on.',
  feeds: 'Jarvis started without Discord. The feeds and alerts still go there.',
  odd: 'Something is in the place of Discord\'s own switch, and it does not count as one.',
  unknown: 'Whether Discord\'s own switch is made can\'t be read right now.'
};
export const FOOT = 'This card only reads: it starts nothing and switches nothing. A button opens that part of Chat\'s settings.';
export const NO_STEPS = 'Jarvis\'s own steps are not in this list yet.';
export const OFF_LINE = 'Discord is off. Jarvis started without it, and the feeds and alerts stay in JarvisOS.';

// What an alert is called: fixed words for the server's fixed names.
const ALERTS = { jarvis: 'an alert about Jarvis', mini: 'an alert from the Mac mini', project: 'a project\'s alert', limit: 'a limit warning', server: 'an alert from JarvisOS itself' };
const times = (at, now) => `${dayWords(at, now)} at ${clock(at)}`;
const spell = ms => { const d = Math.floor(ms / 86400e3); return d < 1 ? 'less than a day' : d === 1 ? '1 day' : `${d} days`; };
export const CANT_COUNT = 'Can\'t tell whether every alert was sent: the count could not be read.';
// (The server pushes through Apple's service and no other: server/lib/webpush.mjs.)
export const SENT_MEANS = 'Sent means that Apple took the notification, not that you saw it. Nothing is counted while JarvisOS is down: ntfy and the fire drill are the proof for that.';

export const NOT_OWN = 'JarvisOS\'s own alerts are counted only once the feeds have left Discord.';

export const OWN_NTFY = 'A script\'s own ntfy is not counted here.';

// When a stop of the count was: its day once, when it ended on the same one.
const stopWords = (g, now) => { const day = dayWords(g.from, now); return `${day} from ${clock(g.from)} to ${dayWords(g.to, now) === day ? '' : `${dayWords(g.to, now)} at `}${clock(g.to)}`; };

// The count in words, `[the numbers, ...the rest]`: what was sent since the switch, or in the days
// before it. The first line stands on the closed card, so it stays short; the rest is behind it.
// Nothing for a stretch with no alert. "All sent" is said only of a count that ran the whole time.
export function countLines(c, now) {
  if (c === undefined) return [];
  if (c === 'lost') return [CANT_COUNT];
  const start = c.off ? `Since Discord went off (${spell(now - c.since)})` : `Before the switch, since ${new Date(c.since).getHours() + new Date(c.since).getMinutes() === 0 ? dayWords(c.since, now) : times(c.since, now)}`;
  const to = c.phone ? 'your iPhone or iPad' : 'one of your devices';
  const not = c.held + c.none;
  if (c.whole && c.alerts === 0 && c.again === 0) return [];
  // "3, 2 sent and 1 held"; "3, all sent" of a whole count alone.
  const shares = (total, all) => {
    const parts = all.filter(([n]) => n > 0);
    return parts.length === 1 && (c.whole || total === 1) ? `${total === 1 ? '' : 'all '}${parts[0][1]}` : list(parts.map(([n, how]) => `${n} ${how}`));
  };
  const alerts = `${c.alerts} ${c.alerts === 1 ? 'alert' : 'alerts'}, ${shares(c.alerts, [[c.sent, `sent to ${to}`], [c.ntfy, 'by ntfy alone'], [not, 'not sent to a device']])}.${lateWords(c.late)}`;
  const words = [`${start}: ${!c.whole ? `can't tell whether every alert was sent, the count is not complete.${c.alerts > 0 ? ` It has ${alerts}` : ''}` : c.alerts > 0 ? alerts : 'no new alert.'}`];
  if (c.critical > 0) words.push(`Critical ones${c.whole ? '' : ' in it'}: ${c.critical}, ${shares(c.critical, [[c.criticalSent, 'sent'], [c.criticalNtfy, 'by ntfy alone'], [c.criticalHeld, 'held by a push limit'], [c.criticalNone, 'taken by no device']])}.`);
  if (!c.off) words.push(NOT_OWN);
  const rest = [];
  if (not > 0) {
    const last = c.last === null ? '' : ` The last was ${times(c.last.at, now)}, ${Object.hasOwn(ALERTS, c.last.source ?? '') ? ALERTS[c.last.source] : 'an alert'}${c.last.critical === true ? ', critical' : ''}.`;
    rest.push(`Not sent to a device: ${list([[c.held, 'held by a push limit'], [c.none, 'taken by no device']].filter(([n]) => n > 0).map(([n, how]) => `${n} ${how}`))}.${last} ${OWN_NTFY}`);
  }
  if (c.again > 0) rest.push(`${c.again} ${c.again === 1 ? 'repeat was' : 'repeats were'} sent because nobody had opened an alert.`);
  if (!c.whole) {
    const unseen = c.stops - c.gaps.length;
    rest.push(c.gaps.length === 0 ? 'What the count missed, and when, is not known.'
      : `The count did not run ${list([...c.gaps.map(g => stopWords(g, now)), ...(unseen > 0 ? [`${unseen} more ${unseen === 1 ? 'time' : 'times'}`] : [])])}.${c.other ? ' It is not complete for another reason too.' : ''}`);
  }
  return [words.join(' '), ...rest, SENT_MEANS];
}

// `{ line, off, rows, notes }`, or null for no card.
export function retireView(data, now) {
  if (data === null || data.state === 'gone') return null;
  if (data.state === 'off') {
    const notes = countLines(data.count, now);
    if (notes.length > 0 && now - data.at > RETIRE_OLD_MS) notes[0] += ` As of ${clock(data.at)}.`;
    return { off: true, line: OFF_LINE, rows: [], notes };
  }
  const rows = data.rows.map(r => cardRow(r, now));
  const done = rows.filter(r => r.state === 'done').length;
  const next = rows.find(r => r.state === 'open') ?? null, lost = rows.filter(r => r.state === 'unknown');
  // A word for the switch that this page does not know is one it can't read.
  const said = data.switch === 'none' ? null : SWITCH_LINES[Object.hasOwn(SWITCH_LINES, data.switch) ? data.switch : 'unknown'];
  const then = next !== null ? ` Next: ${next.next}.`
    : lost.length > 0 ? lost.length > 2 ? ` Can't tell about ${lost.length} of them now.` : ` Can't tell now: ${list(lost.map(r => r.name))}.`
      // All of them done. The last word is his only with no switch made, a list that is whole, and
      // nothing about the switch left to say.
      : data.switch === 'waits' ? ' Next: Jarvis\'s next start.'
        : said !== null ? ` ${said}` : data.steps ? ' When to switch is yours to say.' : ` ${NO_STEPS}`;
  // He made the switch and has started since: that is said on the closed card too, whatever is open.
  const also = ['unsaid', 'kept'].includes(data.switch) && !then.endsWith(said) ? ` ${said}` : '';
  const line = `Switching Discord off: ${done} of ${rows.length} done.${then}${also}${now - data.at > RETIRE_OLD_MS ? ` As of ${clock(data.at)}.` : ''}`;
  return { off: false, line, rows, notes: [said, data.steps ? null : NO_STEPS, ...countLines(data.count, now), FOOT].filter(n => n !== null && !line.includes(n)) };
}
