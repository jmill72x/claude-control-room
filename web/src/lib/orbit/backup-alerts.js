// "If JarvisOS is down" in Chat's settings ("single pane" build 29; server/lib/backup-routes.mjs
// has the routes and the rules): what the two rows say and which buttons they have. Plain
// functions, checked by web/test/orbit-backup-alerts.test.js; drawn by BackupAlerts.jsx.
import { dayTime, clockWords } from './day-times.js';

// How long the private name stays on the screen: long enough to paste it into the other app.
export const SHOWN_MS = 5 * 60e3;
// "Yes, it arrived" comes up where "Send a test" stood, and that tap's second half must not
// be taken for his word. Nothing sent through ntfy is on the phone sooner either.
export const YES_HOLD_MS = 2000;

// How the test starts on his phone (server/lib/ntfy-note.mjs, NTFY.backupTest).
export const TEST_SAYS = 'Backup alert test';

export const INTRO = 'When JarvisOS can\'t get an alert to you, Jarvis sends a short note through the ntfy app instead. It takes a private name that only that app and the Mac mini know.';
export const NO_FACE_ID = 'This needs Face ID on this device, which isn\'t set up yet. In the Chat menu, tap Restart Jarvis: it sets Face ID up without restarting anything.';
export const NOT_APPROVER = 'Only a device that may approve can change this.';
export const NOT_ARRIVED = 'Then it isn\'t proven. In the ntfy app, check that the name is exactly the one here (Show the name), and in the iPhone\'s Settings that ntfy may send notifications. Then send another test.';
export const NAME_WARNING = 'Anyone who has this name can send you alerts and read them, so don\'t share it. It is shown on this device only, and goes away in five minutes.';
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
  // A test and his answer to it take no Face ID, so a device without it can still prove it.
  if (s.test) return { state: 'waiting', line: `A test went out at ${clockWords(s.test.at)}. It says "${TEST_SAYS}". Did it arrive in the ntfy app?`, no, actions: [...(can ? ['yes', 'no'] : []), ...more] };
  if (s.provenAt) return { state: 'proven', line: `Set up. You confirmed that a test arrived: ${dayTime(s.provenAt)}.`, no, actions: [...(can ? ['test'] : []), ...more] };
  return { state: 'unproven', line: 'A private name is saved, but this isn\'t proven yet: no test has arrived.', no, actions: [...(can ? ['test'] : []), ...more] };
}

export const countTitle = s => (s.device?.iphone ? 'Count this iPhone' : 'The iPhone that counts');
const WHY = 'An alert this iPhone takes is then one that reached you, and Jarvis needs no backup for it.';
// The second row: whether this device is the one that proves an alert reached him. Only an
// iPhone's own page offers it; the server checks that again.
export function countView(s) {
  const d = s.device ?? {};
  const can = s.approver === true;
  if (d.counted && d.fixed) return { line: 'This device is counted, by a setting on the Mac mini.', action: null };
  if (d.counted) return { line: d.push ? 'This iPhone is counted. An alert it takes is one that reached you.' : 'This iPhone is counted, but its notifications are off, so it proves nothing. Turn them on above.', action: can ? 'uncount' : null };
  if (d.iphone) {
    if (!can) return { line: `This iPhone isn't counted. ${NOT_APPROVER}`, action: null };
    return d.push ? { line: `This iPhone isn't counted yet. ${WHY}`, action: 'count' } : { line: 'This iPhone isn\'t counted. Turn on notifications above first.', action: null };
  }
  const others = Array.isArray(s.others) ? s.others : [];
  const names = others.map(o => (o.push ? o.name : `${o.name} (its notifications are off)`)).join(', ');
  return { line: others.length ? `Counted: ${names}.` : 'No iPhone is counted yet. Open these settings on your iPhone to count it. An iPad can\'t be: one at home would stand in for the phone you carry.', action: null };
}
