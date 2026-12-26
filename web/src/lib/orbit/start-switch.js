// "Start Jarvis without Discord", the last row of Switches (server/lib/start-switch.mjs has the rules;
// docs/readme/start-without-discord.md). Its words: how it stands, why it can't be turned on, what he is
// told before Face ID, and what a restart that did not go through leaves to do. Plain functions, checked
// by web/test/orbit-start-switch.test.js; drawn by Switches.jsx and StartAsk.jsx.
import { dayTime } from './day-times.js';
import { cardRow } from './retire.js';
import { RECOVER_COMMAND, RESULT_SHOW_MS, verdictWords } from './recover.js';

export const START_ROW = 'start';
export const START_ABOUT = 'Off: he starts with Discord, as ever. On: from his next start he runs without it, and JarvisOS is your way to him.';
export const ODD_START = 'Something at this switch\'s place on the Mac mini is not its file, so Jarvis starts with Discord. It has to be looked at there.';
// Why it can't be turned on now: the server's own words (STOPS), held equal by a test.
export const STOPS = Object.freeze({
  release: 'Not set up on the Mac mini yet: Jarvis has not started on a release that knows this switch.',
  launch: 'What Jarvis\'s last start wrote can\'t be read right now, so this can\'t be turned on.',
  away: 'Jarvis is not connected to JarvisOS now. Without Discord he could be out of your reach, so this can\'t be turned on until he is.',
  channel: 'His connection to JarvisOS is not switched on at the Mac mini, so without Discord he would start with no chat at all. This can\'t be turned on.',
  approvals: 'Approval cards in JarvisOS are not switched on at the Mac mini, so without Discord none would reach you. This can\'t be turned on.'
});
const STOPPED = 'This can\'t be turned on from here now.'; // for a reason this page does not know
export const STANDS = Object.freeze({
  without: 'Jarvis runs without Discord.',
  'waits-on': 'Not in effect until he restarts. Any restart takes it, the weekly one too.',
  'waits-off': 'Jarvis still runs without Discord until he restarts.',
  kept: 'He has started since, and kept Discord on all the same.',
  unknown: 'Whether Jarvis runs without Discord now can\'t be read right now.'
});
export const FAILED_ON = 'The restart did not go through. Turn this off again, or his next start takes it.';
export const FAILED_OFF = 'The restart did not go through, so he may still run without Discord. Restart him once more.';
export const FAILED_KEEP = 'Or turn this on again to keep it so.'; // while it can be

const WAITS = ['waits-on', 'waits-off', 'kept'];
const rowsOf = start => (Array.isArray(start?.cards) ? start.cards : []).filter(c => c !== null && typeof c === 'object' && typeof c.id === 'string');
const open = start => rowsOf(start).filter(c => c.state !== 'done');

// The row under its name: `lines`, whether it may be turned on, and whether a restart is what is left
// (`restart`). `s` is the row as the server sent it and `start` its picture; `last` is how the last Restart
// Jarvis ended (Recover.jsx), or null. Turning it off is never in question while the file counts.
export function startLines(s, start, { last = null, now = Date.now() } = {}) {
  if (s.odd) return { lines: [ODD_START], on: false, restart: false };
  const stand = Object.hasOwn(STANDS, start?.stand ?? '') || start?.stand === 'with' ? start.stand : 'unknown';
  const stops = Array.isArray(start?.stops) ? start.stops : ['launch'];
  const failed = last !== null && !verdictWords(last.verdict).ok && now - last.finishedAt < RESULT_SHOW_MS;
  if (s.value === 'on') {
    const lines = [`${Number.isFinite(s.at) ? `Turned on ${dayTime(s.at)}. ` : ''}${STANDS[stand] ?? STANDS.unknown}`];
    if (stand === 'waits-on' && failed && !(last.startedAt < s.at)) lines.push(FAILED_ON);
    return { lines, on: false, restart: WAITS.includes(stand) };
  }
  // An older release runs: nothing else about it matters yet.
  if (stops.includes('release')) return { lines: [STOPS.release], on: false, restart: false };
  const lines = [stand === 'waits-off' ? STANDS[stand] : START_ABOUT];
  // With no rows to show there is nothing to ask him by.
  const on = stops.length === 0 && rowsOf(start).length > 0;
  if (stand === 'waits-off' && failed) lines.push(on ? `${FAILED_OFF} ${FAILED_KEEP}` : FAILED_OFF);
  for (const k of stops) lines.push(Object.hasOwn(STOPS, k) ? STOPS[k] : STOPPED);
  const left = open(start);
  if (stops.length === 0 && left.length > 0) lines.push(`Not ready yet: ${left.map(c => cardRow(c, now).name).join('; ')}.`);
  return { lines, on, restart: stand === 'waits-off' };
}

// What goes back with the tap, so the server knows which picture he saw: its own rule (knowingOf).
export const knowingOf = cards => cards.filter(c => c.state !== 'done').map(c => `${c.id}:${c.state === 'open' ? c.why : 'unknown'}`);

// The way back when the page is what is down: take the file away, and the one line that restarts him.
export const BACK_COMMAND = `rm ~/.local/state/jarvis-os/discord-plugin-off && ${RECOVER_COMMAND}`;

// Before Face ID: what changes, what he can lose, what is not ready in the Discord card's own words, and
// both ways back.
export function startAsk(start, now = Date.now()) {
  const left = open(start);
  return {
    changes: 'From his next start Jarvis runs without Discord: #jarvis goes quiet, and JarvisOS is your way to him. This tap restarts nothing.',
    lose: 'You lose one of your ways to reach him when this page is down. What is left then is the Claude app and a terminal on the Mac mini (Termius): open both once before you turn this on.',
    notReady: left.map(c => { const r = cardRow(c, now); return `${r.name}: ${c.state === 'open' ? 'not yet. ' : 'can\'t tell. '}${r.line}`; }),
    ready: left.length === 0 ? 'Backup alerts, your iPhone, the feeds and the fire drill are ready.' : 'You can still turn it on. It is your call.',
    back: 'To go back, turn it off here and restart him. If this page is what is down, this line does both:',
    go: left.length === 0 ? 'Turn it on' : 'Turn it on anyway',
    knowing: knowingOf(rowsOf(start))
  };
}
