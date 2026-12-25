// "If JarvisOS is down" in Chat's settings ("single pane" build 29; server/lib/backup-routes.mjs
// has the routes and the rules): what the two rows say and which buttons they have. Plain
// functions, checked by web/test/orbit-backup-alerts.test.js; drawn by BackupAlerts.jsx.
import { localToday } from '../due.js';
import { dayTime, clockWords } from './day-times.js';
import { shortDay } from './put-off.js';

// How long the private name stays on the screen: long enough to paste it into the other app.
export const SHOWN_MS = 5 * 60e3;
// "Yes, it arrived" comes up where "Send a test" stood, and that tap's second half must not
// be taken for his word. Nothing sent through ntfy is on the phone sooner either. A little
// longer than the 3 seconds in which the server takes no answer (ANSWER_MIN_MS).
export const YES_HOLD_MS = 3300;

// How the test starts on his phone (server/lib/ntfy-note.mjs, NTFY.backupTest).
export const TEST_SAYS = 'Backup alert test';

export const INTRO = 'When JarvisOS can\'t get an alert to you, Jarvis sends a short note through the ntfy app instead. It takes a private name that only that app and the Mac mini know.';
export const NO_FACE_ID = 'This needs Face ID on this device, which isn\'t set up yet. In the Chat menu, tap Restart Jarvis: it opens a sheet that sets Face ID up first. Nothing restarts.';
export const NOT_APPROVER = 'Only a device that may approve can change this.';
export const NOT_ARRIVED = 'Then it isn\'t proven. In the ntfy app, check that the name is exactly the one here (Show the name), and in the iPhone\'s Settings that ntfy may send notifications. Then send another test.';
export const NAME_WARNING = 'Anyone who has this name can send you alerts and read them, so don\'t share it. It is shown on this device only, and goes off the screen in five minutes. A copy stays on the clipboard until you tap "Hide it" or "Yes, it arrived". If you do neither, copy something else.';
export const CLIP_LEFT = 'The name may still be on the clipboard. Copy something else.';
export const ELSEWHERE = 'Answer on your iPhone, or on another device where Face ID is set up.';
// Once he has copied the name and left the page, it is off the screen (BackupAlerts.jsx).
export const awayNote = replaced => `The name is copied, and off the screen. In the ntfy app, tap +, paste it, and tap Subscribe.${replaced ? ' Remove the old name there.' : ''} Then send a test. "Show the name" brings it back.`;
export const REPLACE_ASK = 'Replace it? The name in use now stops being used at once, and you paste the new one into the ntfy app.';

// Under the name on the screen. `replaced`: it was just made in an old one's place.
export const steps = replaced => [
  'Copy the name.',
  'In the ntfy app, tap +, paste it as the topic name, and tap Subscribe.',
  ...(replaced ? ['Remove the old name there: nothing comes to it any more.'] : []),
  'Come back here and send a test.'
];

// The first row. `s` is the server's status. `state`: 'none', 'unproven', 'waiting' (a test
// waits for his answer), 'proven' or 'unknown' (the Keychain could not be asked). "Set up" is
// said for 'proven' alone: his word that a test arrived.
export function backupView(s) {
  const can = s.approver === true;
  const faceId = can && s.passkey === true;
  const no = !can ? NOT_APPROVER : !faceId ? NO_FACE_ID : null;
  if (s.topic === 'unknown') return { state: 'unknown', line: s.why ?? 'The Mac mini\'s Keychain could not be asked.', no: null, actions: ['again'] };
  if (s.topic === 'none') return { state: 'none', line: 'Not set up.', no, actions: faceId ? ['make'] : [] };
  const more = faceId ? ['show', 'replace'] : [];
  // A test takes no Face ID, and neither does his answer, but the server takes a Yes only from
  // a device that has it set up: elsewhere the row says where to answer.
  if (s.test) return { state: 'waiting', line: `A test went out at ${clockWords(s.test.at)}. It says "${TEST_SAYS}". Did it arrive in the ntfy app?`, no: can && !faceId ? ELSEWHERE : no, actions: faceId ? ['yes', 'no', ...more] : [] };
  if (s.provenAt) return { state: 'proven', line: `Set up. You confirmed that a test arrived: ${dayTime(s.provenAt)}.`, no, actions: [...(can ? ['test'] : []), ...more] };
  return { state: 'unproven', line: 'A private name is saved, but this isn\'t proven yet: no test has arrived.', no, actions: [...(can ? ['test'] : []), ...more] };
}

export const countTitle = s => (s.device?.iphone ? 'Count this iPhone' : 'The iPhone that counts');
const WHY = 'An alert this iPhone takes is then one that reached you, and Jarvis needs no backup for it.';
const NO_COUNT_FACE_ID = 'Counting it takes Face ID, which isn\'t set up on it yet. In the Chat menu, tap Restart Jarvis: it opens a sheet that sets Face ID up first. Nothing restarts.';
// The other devices that count, by name. The day one was paired is beside a name that
// this device or another has too: an old iPhone and a new one are both "iPhone".
function named(others, own) {
  return others.map((o, i) => {
    const same = o.name === own || others.some((x, j) => j !== i && x.name === o.name);
    const about = [...(same && Number.isFinite(o.at) ? [`paired ${shortDay(localToday(new Date(o.at)))}`] : []), ...(o.fixed ? ['by a setting on the Mac mini'] : []), ...(o.push ? [] : ['its notifications are off'])];
    return about.length ? `${o.name} (${about.join('; ')})` : o.name;
  });
}
const and = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// The second row: whether this device is the one that proves an alert reached him, and every
// other device that counts, on whichever page he reads it. Only an iPhone's own page offers to
// count it; the server checks that again. `also`: who else counts. `before`: what counting
// this one ends, said before he taps. `instead`: the ids that means, for the server to check.
export function countView(s) {
  const d = s.device ?? {};
  const can = s.approver === true;
  const others = Array.isArray(s.others) ? s.others : [];
  const words = named(others, d.name);
  const also = others.length ? `${d.counted ? 'Also counted' : 'Counted now'}: ${words.join(', ')}.` : null;
  const row = (line, action = null) => {
    const ends = action === 'count' ? others.filter(o => !o.fixed) : [];
    return { line, also, before: ends.length ? `Only one iPhone counts at a time: count this one, and ${and(named(ends, d.name))} no longer ${ends.length > 1 ? 'count' : 'counts'}.` : null, action, instead: ends.map(o => o.id) };
  };
  if (d.counted && d.fixed) return row('This device is counted by a setting on the Mac mini. Only a change there stops it: ask Jarvis.');
  // To stop is open to a counted iPhone whatever else it may do.
  if (d.counted) return row(d.push ? 'This iPhone is counted. An alert it takes is one that reached you.' : 'This iPhone is counted, but its notifications are off, so it proves nothing. Turn them on above.', 'uncount');
  if (d.iphone) {
    if (!can) return row(`This iPhone isn't counted. ${NOT_APPROVER}`);
    if (!d.push) return row('This iPhone isn\'t counted. Turn on notifications above first.');
    return s.passkey === true ? row(`This iPhone isn't counted yet. ${WHY}`, 'count') : row(`This iPhone isn't counted. ${NO_COUNT_FACE_ID}`);
  }
  return row(others.length ? 'This device isn\'t an iPhone, so it can\'t be counted.' : 'No iPhone is counted yet. Open these settings on your iPhone to count it. An iPad can\'t be: one at home would stand in for the phone you carry.');
}
