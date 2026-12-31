// Switches, in Chat's settings ("single pane" build 32; server/lib/switches.mjs has the list
// and the store, server/lib/switches-routes.mjs who may change one). What each row says and
// which choices it offers: plain functions, checked by web/test/orbit-switches.test.js and
// drawn by Switches.jsx. The server's own copy of the list is held equal to this one by a
// test (server/test/switches.test.mjs), and takes no row or value that is not on it.
import { dayTime } from './day-times.js';
import { START_ROW, startLines } from './start-switch.js';

export const SWITCH_VIEW = Object.freeze([
  { id: 'night', name: 'Remind me at night about a waiting card', values: [
    { value: 'hold', words: 'no' },
    { value: 'awake', words: 'only if I used JarvisOS in the last 30 minutes' },
    { value: 'always', words: 'always' }
  ] },
  { id: 'repush', name: 'Send a notification again when I haven\'t opened it', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] },
  { id: 'story', name: 'Question of the day', values: [
    { value: 'on', words: 'on' },
    { value: 'paused', words: 'paused' }
  ] },
  { id: 'keep', name: 'Keep building until the reset', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] },
  { id: 'discord', name: 'Feeds and alerts', values: [
    { value: 'both', words: 'Discord and JarvisOS' },
    { value: 'jarvisos', words: 'JarvisOS only' }
  ] },
  { id: 'coming', name: 'Tell me a card is coming', values: [
    { value: 'on', words: 'on' },
    { value: 'off', words: 'off' }
  ] },
  { id: 'front', name: 'Tell the device in my hand first', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] },
  { id: 'release', name: 'Start a release from here', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] },
  { id: 'waited', name: 'Tell me when something has waited a day', values: [
    { value: 'on', words: 'on' },
    { value: 'off', words: 'off' }
  ] },
  { id: 'builds', name: 'The ready list', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] },
  { id: 'ready', name: 'Tell me when few builds are ready', values: [
    { value: 'on', words: 'on' },
    { value: 'off', words: 'off' }
  ] },
  { id: 'choices', name: 'Answer buttons in Chat', values: [
    { value: 'on', words: 'on' },
    { value: 'off', words: 'off' }
  ] },
  { id: 'day', name: 'Updates go in by themselves, 7 AM to 11 PM', values: [
    { value: 'off', words: 'off' },
    { value: 'on', words: 'on' }
  ] }
]);
// The last row, by itself: it counts from Jarvis's next start and not at once (start-switch.js).
export const START_VIEW = Object.freeze({ id: START_ROW, name: 'Start Jarvis without Discord', values: [
  { value: 'off', words: 'off' },
  { value: 'on', words: 'on' }
] });
const ALL_ROWS = [...SWITCH_VIEW, START_VIEW];
// "Updates go in by themselves, by day" (server/lib/updates-day.mjs): only a tap here turns it on,
// and nothing set up on the Mac mini does.
export const DAY_ROW = 'day';
export const DAY_ABOUT = 'Off until you turn it on here. While it is on, a JarvisOS update that has landed goes in by itself between 7 AM and 11 PM, at a quiet moment, with no tap on Update now. It waits while a card is open, while you are sending something or have a file or voice note attached, and while Jarvis is not connected. The first trouble stops it until you turn it back on. At night the card waits for you as before, unless you let updates in for the night.';
export const DAY_ON_ABOUT = 'It stays on until you turn it off, here or on the Overview\'s line, or until the first trouble stops it. At night the card waits for you as before, unless you let updates in for the night.';
// "Answer here" (server/lib/chat-choices.mjs): on unless he turns it off here.
export const CHOICES_ROW = 'choices';
export const CHOICES_ABOUT = 'On until you turn it off here. When Jarvis\'s newest message lists choices as (a), (b), (c), each is a button under it. A tap waits ten seconds, with Undo, and then goes as your letter.';
// The list of "Always something ready" (server/lib/ready.mjs): only a tap here turns it on. What it does
// for him stands under it on or off.
export const LIST_ROW = 'builds';
export const LIST_ABOUT = 'Shows the builds Jarvis could start next, on the Overview. One that needs your yes has a button for it.';
// Its notification: on unless he turns it off here.
export const READY_ROW = 'ready';
export const READY_ABOUT = 'On until you turn it off here. One notification when fewer than two builds are ready to start, three a day at most and none at night. It comes only while the ready list is on.';
export const COMING_ROW = 'coming';
export const COMING_ABOUT = 'On: when Jarvis knows an approval card is about to come, one notification goes about two minutes before, unless one of your devices is in your hand or it is night. Off: the page still says it.';
export const DISCORD_ROW = 'discord';
export const FRONT_ROW = 'front';
// "Nothing waits a day unseen" (server/lib/waited.mjs): on unless he turns it off here.
export const WAITED_ROW = 'waited';
export const WAITED_ABOUT = 'On until you turn it off here. One notification a day at most, between 8 AM and 9 PM, when a post or a new question has waited a day.';

export const INTRO = 'A tap and Face ID changes one of these at once. Nothing stops for it.';
// Said after it while that row is drawn.
export const INTRO_START = 'The last one, Start Jarvis without Discord, counts from his next start.';
export const NOT_APPROVER = 'Only a device that may approve can change these.';
export const NO_FACE_ID = 'Changing one takes Face ID on this device, which isn\'t set up yet. In the Chat menu, tap Restart Jarvis: it opens a sheet that sets Face ID up first. Nothing restarts.';
export const STORE_UNREADABLE = 'The saved choices can\'t be read on the Mac mini, so each of these is as the Mac mini itself is set up. Changing one here saves them afresh.';
export const NOT_SET_UP = 'Not set up on the Mac mini yet, so it can\'t be changed from here.';
export const ODD_VALUE = 'The saved choice could not be read, so this is as the Mac mini itself is set up.';
export const ODD_DISCORD = 'Something at this switch\'s place on the Mac mini is not its file, so Discord stays on. It has to be looked at there.';
export const NO_ANSWER = 'JarvisOS did not answer. Nothing changed that this page knows of. Look again.';
// The same at a row, when the reading before its ask got no answer: there the button to tap is the row's own.
export const NO_ANSWER_AT_ROW = 'JarvisOS did not answer. Nothing changed that this page knows of. Tap it again.';

// What the Discord row changes, in one line each way (the Feed's line ends with the same).
export const DISCORD_CHANGES = Object.freeze({
  jarvisos: 'The feeds and alerts leave Discord and stay in JarvisOS. #jarvis stays.',
  both: 'The feeds and alerts go to Discord again, as well as JarvisOS.'
});
// What may not be ready before the feeds leave Discord, by the server's names.
export const NOT_READY = Object.freeze({
  backup: 'Backup alerts are not tested yet ("If JarvisOS is down", above). If JarvisOS is down, no alert has a proven way to you.',
  counted: 'No iPhone is counted yet ("Count this iPhone", above).'
});
export const READY_ALL = 'Backup alerts are tested, and an iPhone is counted.';
export const ANYWAY = 'You can still move them. It is your call.';

const wordsOf = (row, value) => row.values.find(v => v.value === value)?.words ?? null;
export const KEEP_ROW_ABOUT = 'Off until you turn it on here. While it is on, the Overview offers "Keep building until the reset" once a weekly limit is at 90%: a tap and Face ID there, and Jarvis\'s agent starts raise no usage card until the week resets, 98% or 24 hours.';

// Where a row's value comes from, in a short line, or null when nothing needs saying.
function source(row, s) {
  if (row.id === DISCORD_ROW && s.odd) return ODD_DISCORD;
  if (s.odd) return ODD_VALUE;
  // Its own yes on the Mac mini says, never config: on with the day it was turned on, or off.
  if (row.id === DAY_ROW) return s.value === 'on' ? `${Number.isFinite(s.at) ? `Turned on with Face ID, ${dayTime(s.at)}. ` : ''}${DAY_ON_ABOUT}` : DAY_ABOUT;
  if (row.id === COMING_ROW && s.from === 'config') return 'On until you turn it off here.';
  // "Keep building until the reset" (server/lib/keep-building.mjs): only a tap here turns it on.
  if (row.id === 'keep' && s.from === 'config') return KEEP_ROW_ABOUT;
  // This one has no setting on the Mac mini.
  if (row.id === FRONT_ROW && s.from === 'config') return 'Off until you turn it on here.';
  // Nor this one: it is on from the start.
  if (row.id === WAITED_ROW && s.from === 'config') return WAITED_ABOUT;
  if (row.id === READY_ROW && s.from === 'config') return READY_ABOUT;
  if (row.id === CHOICES_ROW && s.from === 'config') return CHOICES_ABOUT;
  if (row.id === LIST_ROW && s.from === 'config') return `${LIST_ABOUT} Off until you turn it on here.`;
  if (s.from === 'config') return 'As the Mac mini is set up. Not changed from here yet.';
  const about = row.id === LIST_ROW ? `${LIST_ABOUT} ` : '';
  const when = Number.isFinite(s.at) ? dayTime(s.at) : null;
  if (typeof s.by === 'string' && s.by !== '' && when) return `${about}Changed with Face ID on ${s.by}, ${when}.`;
  if (row.id === DISCORD_ROW) return s.value === 'jarvisos' ? 'Set at the Mac mini, not from here.' : null;
  return `${about}Set at the Mac mini, not from here.`;
}

// Everything the section draws, from the server's answer. `note` is one line over the rows,
// or null. Each row: its name, its state in words, where that comes from, and the choices it
// offers now (`{ value, words }`; none when this device can't change it, or the row can't be). The
// `start` row has `lines` in place of the source, and `restart` while a restart is what is left; `last`
// is how the last Restart Jarvis ended, or null, and `restarting` whether one is going now.
export function switchesView(status, { last = null, restarting = false, now = Date.now() } = {}) {
  const may = status.approver === true && status.passkey === true;
  const no = status.approver !== true ? NOT_APPROVER : status.passkey !== true ? NO_FACE_ID : null;
  const rows = [];
  for (const row of ALL_ROWS) {
    const s = (Array.isArray(status.rows) ? status.rows : []).find(r => r?.id === row.id);
    const state = s ? wordsOf(row, s.value) : null;
    // A row the server did not send, or sent with a value this page does not know: not drawn.
    if (state === null) continue;
    if (row.id === START_ROW) {
      // On can be out of reach; off never is, while the file counts.
      const { lines, on, restart, back = false } = startLines(s, status.start, { last, restarting, now });
      const other = s.value === 'on' ? 'off' : on ? 'on' : null;
      rows.push({ id: row.id, name: row.name, value: s.value, state, source: null, lines, restart: may && restart, back, choices: may && other !== null ? [{ value: other, words: other }] : [] });
      continue;
    }
    const stuck = s.can !== true ? NOT_SET_UP : row.id === DISCORD_ROW && s.odd ? ODD_DISCORD : null;
    rows.push({
      id: row.id, name: row.name, value: s.value, state,
      source: s.can !== true ? NOT_SET_UP : source(row, s),
      choices: may && stuck === null ? row.values.filter(v => v.value !== s.value).map(v => ({ value: v.value, words: v.words })) : []
    });
  }
  return { note: status.store === 'unreadable' ? STORE_UNREADABLE : null, no, rows };
}

// A new list of what is not ready holds the button under it this long, so a tap never sends one he
// had no time to see.
export const LIST_HOLD_MS = 700;

// Before the feeds leave Discord: the one line of what changes, what is not ready, and the
// button's words. `knowing` goes back with the tap, so the server knows which picture he saw.
export function discordAsk(status) {
  const knowing = (Array.isArray(status.notReady) ? status.notReady : []).filter(k => Object.hasOwn(NOT_READY, k));
  return {
    changes: DISCORD_CHANGES.jarvisos,
    notReady: knowing.map(k => NOT_READY[k]),
    ready: knowing.length === 0 ? READY_ALL : ANYWAY,
    go: knowing.length === 0 ? 'Move them off Discord' : 'Move them anyway',
    knowing
  };
}

// The button for one choice, and what the page says once it is done.
export const choiceLabel = (row, choice) => (row.id === START_ROW ? (choice.value === 'on' ? 'Turn it on…' : 'Turn it off') : row.id === DISCORD_ROW ? (choice.value === 'jarvisos' ? 'Move them off Discord…' : 'Send them to Discord again') : row.id === 'story' ? (choice.value === 'paused' ? 'Pause it' : 'Turn it on') : row.id === 'repush' || row.id === FRONT_ROW || row.id === 'release' || row.id === COMING_ROW || row.id === WAITED_ROW || row.id === READY_ROW || row.id === LIST_ROW || row.id === CHOICES_ROW || row.id === DAY_ROW ? (choice.value === 'on' ? 'Turn it on' : 'Turn it off') : `Change to: ${choice.words}`);
export const doneNote = (rowId, value) => {
  const row = ALL_ROWS.find(r => r.id === rowId);
  const words = row ? wordsOf(row, value) : null;
  if (words === null) return null;
  if (rowId === START_ROW) return `Done: ${row.name} is now "${words}". Nothing has restarted: it counts from his next start.`;
  return `Done: ${row.name} is now "${words}". It counts from now.${rowId === DISCORD_ROW ? ` ${DISCORD_CHANGES[value]}` : ''}`;
};
