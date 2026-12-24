// What the lead is told of a "Check this iPhone" run (lib/device-checks.mjs; the page's half is
// web/src/lib/orbit/device-check.js), in fixed words. The page sends ids of checks, whole numbers
// and keys from the lists here, and a report with anything else in it is refused whole: so no
// text, title, name or address of a page can come in, and nothing a page could write as an
// instruction. The device is its kind and its versions, never the name it was paired under.
//
// The lists and the words are the page's own, written here a second time: the server loads no
// more of the page's files than its two for read aloud (chat-speech.mjs). A test holds the two
// equal (test/device-checks.test.mjs), so a check added there is added here.

export const SCREENS = Object.freeze([
  ['settings', 'Chat settings'], ['overview', 'Overview'], ['board', 'Board'], ['feed', 'Feed'], ['files', 'Files'], ['chat', 'Chat']
]);
export const EACH = Object.freeze(['opens', 'width', 'covered', 'small', 'words', 'errors', 'reads']);
export const ALONE = Object.freeze(['early', 'build', 'worker', 'offline', 'say', 'quiet', 'motion', 'end', 'type', 'keyboard', 'zoom', 'back', 'notify', 'push']);
export const CHECKS = Object.freeze([...SCREENS.flatMap(([s]) => EACH.map(c => `${s}.${c}`)), ...ALONE]);
export const SMALL_PX = 24;
export const N_MAX = 9999;

export const WHERE = Object.freeze({
  tabs: 'the tabs', box: 'the message box', banner: "the chat's status line", message: 'a message', notice: 'a notice in the chat',
  backup: 'If JarvisOS is down', check: 'the check itself', keys: 'the Shortcut keys', settings: 'the settings', top: 'the top of the page',
  needs: 'Needs you', morning: 'This morning', since: 'Since you were last here', usage: 'Usage', agents: 'the agents', schedule: "Today's schedule",
  loops: 'Loops', heads: 'Heads up', controls: "the board's filters", lanes: "the board's lanes", filters: "the Feed's filters",
  post: 'a post', file: 'a file',
  none: 'it did not come', refused: 'it could not be sent', elsewhere: 'its tap opened something else'
});
export const NOT = Object.freeze({
  slow: 'it took too long', net: 'the network dropped', hidden: 'JarvisOS left the screen', stopped: 'the check was stopped', closed: 'the page closed or loaded again', skipped: 'it was passed over', drawn: 'its screen did not come up', unseen: 'the page could not measure the keyboard'
});
export const SKIP = Object.freeze({
  tab: 'it works only in the app on the Home Screen', cannot: "this browser can't", off: 'notifications are off here', calm: 'Reduce Motion is off here',
  keys: 'no keyboard came up on the screen', empty: 'there was nothing there to measure'
});
const s = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const BAD = Object.freeze({
  opens: () => 'it could not be drawn',
  width: (n, w) => `something is ${n} px wider than the screen${w ? `, in ${WHERE[w]}` : ''}`,
  covered: (n, w) => `${s(n, 'button')} can't be tapped, with ${w ? WHERE[w] : 'something'} over ${n === 1 ? 'it' : 'them'}`,
  small: (n, w) => `${s(n, 'button')} smaller than ${SMALL_PX} px${w ? `, in ${WHERE[w]}` : ''}`,
  words: n => `${s(n, 'line')} in the browser's own error words`,
  errors: n => s(n, 'script error'),
  reads: n => `${s(n, 'request')} refused or failed on the Mac mini`,
  early: n => `${s(n, 'script error')} before the check began`,
  build: () => 'this page is older than the one JarvisOS serves now',
  worker: () => 'the part that shows notifications is missing or out of date',
  offline: () => "the screen for when JarvisOS can't be reached is not kept here",
  say: () => "a message that fails would show the browser's own error words",
  quiet: n => `the page tried ${s(n, 'time')} to send something, and was held back`,
  motion: n => `${s(n, 'thing')} still moving with Reduce Motion on`,
  end: n => `the newest message is ${n} px under the message box`,
  type: () => 'a typed letter did not reach the box',
  keyboard: n => `the message box is ${n} px under the keyboard`,
  zoom: n => `the page grew to ${n}% when the keyboard came up`,
  back: n => `the page stayed ${n} px out of place after the keyboard closed`,
  notify: () => 'notifications are off for this device',
  push: (n, w) => WHERE[w] ?? WHERE.none
});
const NAMES = Object.freeze({
  opens: 'comes up', width: 'fits the screen', covered: 'every button can be tapped', small: 'button sizes', words: 'error words', errors: 'script errors', reads: 'its requests',
  early: 'script errors before the check', build: 'the newest page', worker: 'the part that shows notifications', offline: "the screen for when JarvisOS can't be reached",
  say: 'the words of a failed message', quiet: 'nothing sent', motion: 'Reduce Motion', end: 'the newest message over the message box', type: 'a typed letter',
  keyboard: 'the message box over the keyboard', zoom: 'no zoom while typing', back: 'the page after the keyboard closes', notify: 'notifications on', push: 'the test notification'
});
const upper = t => t.charAt(0).toUpperCase() + t.slice(1);
const split = id => { const [a, b] = id.split('.'); return b === undefined ? { screen: null, check: a } : { screen: SCREENS.find(([k]) => k === a)[1], check: b }; };
export const nameOf = id => { const { screen, check } = split(id); return screen ? `${screen}: ${NAMES[check]}` : upper(NAMES[check]); };
export function badLine(id, { n, w }) {
  const { screen, check } = split(id);
  if (check === 'push') return `The test notification: ${BAD.push(n, w)}`;
  const words = BAD[check](n, w);
  return screen ? `${screen}: ${words}` : upper(words);
}

// ---- the report as the page sends it ----

export const DEVICES = Object.freeze({ iphone: 'an iPhone', ipad: 'an iPad', mac: 'a Mac', other: 'a device' });
const FIELDS = Object.freeze(['v', 'run', 'device', 'app', 'width', 'height', 'checks']);
const RUN = /^[0-9a-f]{16}$/;
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const whole = (n, least = 0) => Number.isSafeInteger(n) && n >= least && n <= N_MAX;

// The report, checked, or null for anything that is not one: every check of the list once and in
// its order, and not a field more.
export function checkReport(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
  const keys = Object.keys(body);
  if (keys.length !== FIELDS.length || !FIELDS.every(k => Object.hasOwn(body, k))) return null;
  if (body.v !== 1 || typeof body.run !== 'string' || !RUN.test(body.run) || !own(DEVICES, body.device) || typeof body.app !== 'boolean' || !whole(body.width) || !whole(body.height)) return null;
  if (!Array.isArray(body.checks) || body.checks.length !== CHECKS.length) return null;
  const checks = [];
  for (const [i, id] of CHECKS.entries()) {
    const c = body.checks[i];
    if (!Array.isArray(c) || c[0] !== id) return null;
    const [, state, n, w] = c;
    if (state === 'ok') { if (c.length !== 2) return null; checks.push({ id, s: 'ok' }); continue; }
    if (c.length !== 4) return null;
    if (state === 'bad' && whole(n, 1) && (w === null || own(WHERE, w))) checks.push({ id, s: 'bad', n, w });
    else if (state === 'not' && n === 0 && own(NOT, w)) checks.push({ id, s: 'not', w });
    else if (state === 'skip' && n === 0 && own(SKIP, w)) checks.push({ id, s: 'skip', w });
    else return null;
  }
  return { run: body.run, device: body.device, app: body.app, width: body.width, height: body.height, checks };
}

// The system and browser from the request's own header, as whole numbers: " (iOS 19.2)". A
// Safari on an iPad gives a Mac's, so there it is the browser's version alone.
export function versions(userAgent) {
  const ua = String(userAgent ?? '').slice(0, 400);
  const ios = /\bOS (\d{1,3})_(\d{1,3})(?=[_ ])/.exec(ua);
  const browser = /\b(Chrome|Firefox)\/(\d{1,4})\b/.exec(ua) ?? /\b(Version)\/(\d{1,4})\b/.exec(ua);
  const said = [ios && `iOS ${Number(ios[1])}.${Number(ios[2])}`, browser && `${browser[1] === 'Version' ? 'Safari' : browser[1]} ${Number(browser[2])}`].filter(Boolean);
  return said.length ? `, ${said.join(', ')}` : '';
}

// ---- the lead's line ----

export const TEXT_MAX = 2000; // the channel's own (jarvis-channel, events)
export const LINES_MAX = 6;
const NAMES_MAX = 5;
// "it took too long: Board (all of it), Files: fits the screen": a whole screen is one name.
function reasons(checks, kind, words) {
  const by = new Map();
  for (const c of checks) if (c.s === kind) by.set(c.w, [...(by.get(c.w) ?? []), c.id]);
  return [...by].map(([w, ids]) => {
    const names = [];
    for (const id of ids) {
      const key = id.split('.')[0];
      const all = id.includes('.') && EACH.every(c => ids.includes(`${key}.${c}`));
      const name = all ? `all of ${split(id).screen}` : nameOf(id);
      if (!names.includes(name)) names.push(name);
    }
    const more = names.length - NAMES_MAX;
    return `${words[w]} (${names.slice(0, NAMES_MAX).join('; ')}${more > 0 ? `; and ${more} more` : ''})`;
  });
}
export function reportText(report, userAgent = '') {
  const { device, app, width, height, checks } = report;
  const wrong = checks.filter(c => c.s === 'bad'), fine = checks.filter(c => c.s === 'ok').length;
  const left = checks.filter(c => c.s === 'not').length;
  const asked = fine + wrong.length + left;
  const where = `${DEVICES[device]}${app ? ', the app on the Home Screen' : ', in a browser tab'}, ${width} by ${height}${versions(userAgent)}`;
  const sum = left > 0 ? `not finished: ${fine + wrong.length} of ${asked} checks measured, ${fine} of them fine` : `${fine} of ${asked} fine`;
  const parts = [`Device check: JarvisOS measured itself on a paired device (${where}): ${sum}.`];
  const more = wrong.length - LINES_MAX;
  if (wrong.length > 0) parts.push(`Not right: ${wrong.slice(0, LINES_MAX).map(c => badLine(c.id, c)).join('; ')}${more > 0 ? `; and ${more} more` : ''}.`);
  if (left > 0) parts.push(`Not finished, which says nothing either way: ${reasons(checks, 'not', NOT).join('; ')}.`);
  if (checks.some(c => c.s === 'skip')) parts.push(`Not asked of this device: ${reasons(checks, 'skip', SKIP).join('; ')}.`);
  parts.push('How a page looks, reads or sounds is not measured.');
  const text = [...parts.join(' ')];
  return text.length > TEXT_MAX ? `${text.slice(0, TEXT_MAX - 1).join('')}…` : text.join('');
}
