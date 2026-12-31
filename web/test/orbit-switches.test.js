// What Switches says and offers (src/lib/orbit/switches.js), and how Switches.jsx and its
// requests are held to the rules (server/lib/switches-routes.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { ANYWAY, choiceLabel, discordAsk, DISCORD_CHANGES, doneNote, INTRO, LIST_HOLD_MS, NO_ANSWER, NO_ANSWER_AT_ROW, NO_FACE_ID, NOT_APPROVER, NOT_READY, NOT_SET_UP, ODD_DISCORD, ODD_VALUE, READY_ALL, STORE_UNREADABLE, SWITCH_VIEW, switchesView } from '../src/lib/orbit/switches.js';

const AT = new Date(2026, 11, 23, 14, 10).getTime();
const src = p => readFile(new URL(`../src/${p}`, import.meta.url), 'utf8');
const rows = over => [
  { id: 'night', value: 'hold', from: 'config', at: null, by: null, odd: false, can: true },
  { id: 'repush', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
  { id: 'story', value: 'on', from: 'config', at: null, by: null, odd: false, can: true },
  { id: 'discord', value: 'both', from: 'file', at: null, by: null, odd: false, can: true },
  { id: 'front', value: 'off', from: 'config', at: null, by: null, odd: false, can: true },
  { id: 'release', value: 'off', from: 'config', at: null, by: null, odd: false, can: true }
].map(r => ({ ...r, ...(over?.[r.id] ?? {}) }));
const s = (over = {}, rowsOver) => ({ store: 'none', approver: true, passkey: true, rows: rows(rowsOver), notReady: [], ...over });

test('each row is a plain sentence with its state and the other choices', () => {
  // `coming`, `keep`, `waited`, `builds`, `ready`, `choices` and `day` have their own tests (orbit-coming.test.js, orbit-keep-building.test.js, orbit-waited.test.js, orbit-ready.test.js, orbit-chat-choices.test.js, orbit-day-updates.test.js).
  assert.deepEqual(SWITCH_VIEW.map(r => r.id), ['night', 'repush', 'story', 'keep', 'discord', 'coming', 'front', 'release', 'waited', 'builds', 'ready', 'choices', 'day']);
  const v = switchesView(s());
  assert.equal(v.note, null);
  assert.equal(v.no, null);
  assert.deepEqual(v.rows.map(r => [r.name, r.state, r.choices.map(c => c.words)]), [
    ['Remind me at night about a waiting card', 'no', ['only if I used JarvisOS in the last 30 minutes', 'always']],
    ['Send a notification again when I haven\'t opened it', 'off', ['on']],
    ['Question of the day', 'on', ['paused']],
    ['Feeds and alerts', 'Discord and JarvisOS', ['JarvisOS only']],
    ['Tell the device in my hand first', 'off', ['on']],
    ['Start a release from here', 'off', ['on']]
  ]);
  assert.deepEqual(v.rows.map(r => r.source), ['As the Mac mini is set up. Not changed from here yet.', 'As the Mac mini is set up. Not changed from here yet.', 'As the Mac mini is set up. Not changed from here yet.', null, 'Off until you turn it on here.', 'As the Mac mini is set up. Not changed from here yet.']);
  assert.match(INTRO, /Face ID.*at once.*Nothing stops for it/);
  const labels = v.rows.flatMap(r => r.choices.map(c => choiceLabel(r, c)));
  assert.deepEqual(labels, ['Change to: only if I used JarvisOS in the last 30 minutes', 'Change to: always', 'Turn it on', 'Pause it', 'Move them off Discord…', 'Turn it on', 'Turn it on']);
  const other = switchesView(s({}, { repush: { value: 'on' }, story: { value: 'paused' }, discord: { value: 'jarvisos' }, front: { value: 'on', from: 'store' }, release: { value: 'on', from: 'store' } }));
  assert.deepEqual(other.rows.slice(1).flatMap(r => r.choices.map(c => choiceLabel(r, c))), ['Turn it off', 'Turn it on', 'Send them to Discord again', 'Turn it off', 'Turn it off']);
});

test('where a value comes from is said: this page, the Mac mini, or config', () => {
  const v = switchesView(s({}, {
    night: { value: 'always', from: 'store', at: AT, by: 'Kitchen iPhone' },
    repush: { value: 'on', from: 'store' },
    discord: { value: 'jarvisos', at: AT, by: 'iPad' }
  }));
  assert.match(v.rows[0].source, /^Changed with Face ID on Kitchen iPhone, .*2:10 PM\.$/);
  assert.equal(v.rows[1].source, 'Set at the Mac mini, not from here.');
  // A name with no time is not a change made here.
  assert.equal(switchesView(s({}, { night: { value: 'always', from: 'store', by: 'Kitchen iPhone' } })).rows[0].source, 'Set at the Mac mini, not from here.');
  assert.match(v.rows[3].source, /^Changed with Face ID on iPad, /);
  // A Discord file made by hand, and none: nobody's name is made up.
  assert.equal(switchesView(s({}, { discord: { value: 'jarvisos' } })).rows[3].source, 'Set at the Mac mini, not from here.');
  assert.equal(switchesView(s()).rows[3].source, null);
});

test('a store that can\'t be read, a saved value off the list and a thing not set up are each said, and what can\'t be changed has no button', () => {
  const broken = switchesView(s({ store: 'unreadable' }));
  assert.equal(broken.note, STORE_UNREADABLE);
  assert.ok(broken.rows.every(r => r.choices.length > 0), 'a tap still saves them afresh');
  const v = switchesView(s({}, { night: { odd: true }, story: { can: false }, discord: { odd: true } }));
  assert.deepEqual([v.rows[0].source, v.rows[2].source, v.rows[3].source], [ODD_VALUE, NOT_SET_UP, ODD_DISCORD]);
  assert.deepEqual(v.rows.map(r => r.choices.length), [2, 1, 0, 0, 1, 1]);
  // A row or a value this page does not know is not drawn; nothing is made up for it.
  const odd = switchesView({ ...s(), rows: [...rows({ night: { value: 'sometimes' } }), { id: 'approvals', value: 'off', from: 'store', can: true }] });
  assert.deepEqual(odd.rows.map(r => r.id), ['repush', 'story', 'discord', 'front', 'release']);
  assert.deepEqual(switchesView({ approver: true, passkey: true }).rows, []);
});

test('a device that may not change them sees the states and no button', () => {
  const guest = switchesView(s({ approver: false, passkey: false }));
  assert.equal(guest.no, NOT_APPROVER);
  assert.ok(guest.rows.length === 6 && guest.rows.every(r => r.choices.length === 0));
  // Face ID on a device that may not approve is not enough.
  const keyOnly = switchesView(s({ approver: false }));
  assert.ok(keyOnly.no === NOT_APPROVER && keyOnly.rows.every(r => r.choices.length === 0));
  const noKey = switchesView(s({ passkey: false }));
  assert.equal(noKey.no, NO_FACE_ID);
  assert.ok(noKey.rows.every(r => r.choices.length === 0));
});

test('before the feeds leave Discord: what changes in one line, what is not ready, and his own call', () => {
  const both = discordAsk(s({ notReady: ['backup', 'counted'] }));
  assert.equal(both.changes, 'The feeds and alerts leave Discord and stay in JarvisOS. #jarvis stays.');
  assert.deepEqual(both.notReady, [NOT_READY.backup, NOT_READY.counted]);
  assert.deepEqual([both.ready, both.go, both.knowing], [ANYWAY, 'Move them anyway', ['backup', 'counted']]);
  const one = discordAsk(s({ notReady: ['counted', 'something-new'] }));
  assert.deepEqual([one.notReady, one.knowing], [[NOT_READY.counted], ['counted']]);
  const none = discordAsk(s());
  assert.deepEqual([none.notReady, none.ready, none.go, none.knowing], [[], READY_ALL, 'Move them off Discord', []]);
  assert.equal(doneNote('discord', 'jarvisos'), `Done: Feeds and alerts is now "JarvisOS only". It counts from now. ${DISCORD_CHANGES.jarvisos}`);
  assert.equal(doneNote('discord', 'both'), `Done: Feeds and alerts is now "Discord and JarvisOS". It counts from now. ${DISCORD_CHANGES.both}`);
  assert.equal(doneNote('night', 'always'), 'Done: Remind me at night about a waiting card is now "always". It counts from now.');
  assert.equal(doneNote('night', 'x'), null);
});

test('the page says what the server\'s Feed line says, and the same list', async () => {
  const lib = await readFile(new URL('../../server/lib/switches.mjs', import.meta.url), 'utf8');
  for (const line of Object.values(DISCORD_CHANGES)) assert.ok(lib.includes(`'${line}'`), line);
  for (const r of SWITCH_VIEW) for (const v of r.values) assert.match(lib, new RegExp(`\\b${v.value}: '`));
});

test('the list is true without closing the settings: read again after the part above acted, on the way back into view, and before an ask opens', async () => {
  const code = await src('orbit/Switches.jsx'), above = await src('orbit/BackupAlerts.jsx'), ask = await src('orbit/StartAsk.jsx');
  // After every act there (a proven test, a count, its undo, a new name), also one whose answer was lost.
  assert.match(above, /\} finally \{\n\s*setAsking\(null\);\n\s*askSwitchesAgain\(\);[^\n]*\n\s*await load\(\);/);
  assert.equal(above.match(/askSwitchesAgain\(/g).length, 1);
  assert.match(code, /const again = \(\) => \{ read\(\)\.catch\(missed\); \};\n\s*const off = onSwitchesAsked\(again\);/);
  assert.match(code, /if \(now && was === false\) again\(\); was = now;/);
  assert.match(code, /io\.observe\(part\.current\);\n\s*return \(\) => \{ off\(\); io\.disconnect\(\); \};/);
  assert.match(code, /<section ref=\{part\} className="o-switches"/);
  // The ask opens only over an answer just read, and only while its row still has that choice (openAsk, orbit-switch-ask.test.js).
  assert.match(code, /try \{ await read\(\); setAsking\(row\.id\); \} catch \(err\) \{ const bring = atRow\(row\.id\); setAsking\(null\); setError\(\{ row: row\.id, words: missedWords\(err, NO_ANSWER_AT_ROW\), bring \}\); \}/);
  // With no answer the words name the button that is there: "Look again" is only under a list that never came.
  assert.match(code, /const missedWords = \(err, none = NO_ANSWER\) => \(err\?\.status \? String\(err\.message\) : none\);/);
  assert.match(NO_ANSWER_AT_ROW, /^JarvisOS did not answer\. .* Tap it again\.$/);
  assert.doesNotMatch(NO_ANSWER_AT_ROW, /Look again/);
  assert.match(NO_ANSWER, / Look again\.$/);
  assert.equal(code.match(/setAsking\(row\.id\)/g).length, 1, 'and no other way to open one');
  assert.match(code, /row\.id === DISCORD_ROW && ask !== null \? \(/);
  // A list that is new holds the button that sends it.
  assert.match(code, /setTimeout\(\(\) => setSeen\(list\), LIST_HOLD_MS\)/);
  assert.match(code, /disabled=\{busy !== null \|\| held\} onClick=\{\(\) => change\(row, 'jarvisos', ask\.knowing\)\}/);
  assert.match(code, /<StartAsk start=\{status\.start\} busy=\{busy !== null\} faceId=\{asksFaceId\(busy, START_ROW\)\} held=\{held\} /);
  assert.match(ask, /disabled=\{busy \|\| held\} onClick=\{\(\) => onGo\(ask\.knowing\)\}/);
  assert.ok(LIST_HOLD_MS >= 500 && LIST_HOLD_MS <= 1500);
});

test('whoever draws the switches is asked to read again, until it is gone', async () => {
  const { askSwitchesAgain, onSwitchesAsked } = await import('../src/orbit/switchesApi.js');
  let n = 0;
  const off = onSwitchesAsked(() => { n++; });
  askSwitchesAgain(); askSwitchesAgain();
  assert.equal(n, 2);
  off(); askSwitchesAgain();
  assert.equal(n, 2);
});

test('a refusal is said at the row he tapped and brought on the screen once the row has settled', async () => {
  const code = await src('orbit/Switches.jsx');
  assert.match(code, /setError\(\{ row: row\.id, words: err\?\.status \? String\(err\.message\) : err\?\.name !== 'TypeError' \? faceIdError\(err\) : NO_ANSWER \}\);\n\s*await load\(\);/);
  assert.match(code, /\{error\?\.row === row\.id && <Refused words=\{error\.words\} bring=\{error\.bring\} settled=\{busy === null\} \/>\}\n\s*<\/li>/);
  // A change's own refusal says nothing of `bring`, and is always brought.
  assert.match(code, /function Refused\(\{ words, bring = true, settled \}\)/);
  assert.match(code, /if \(settled && bring\) line\.current\?\.scrollIntoView\(\{ block: 'nearest' \}\); \}, \[settled, bring\]\)/);
  // One about no row, or about a row that is no longer drawn, keeps its place under the list.
  assert.match(code, /const lost = error !== null && !view\?\.rows\.some\(r => r\.id === error\.row\);/);
  assert.match(code, /\{lost && <p className="o-chat-card-error" role="alert">\{error\.words\}<\/p>\}/);
});

test('Switches.jsx: every change goes through Face ID for that one change, and moving the feeds takes the second tap', async () => {
  const code = await src('orbit/Switches.jsx');
  const api = await src('orbit/switchesApi.js');
  // One way to change anything: the challenge for this change, Face ID, then the set with it.
  assert.deepEqual(code.match(/\b(?:setSwitch|switchesStatus|fetch)\(/g), ['switchesStatus(', 'setSwitch(']);
  // Every reading is one in a row: an older answer never lands on a newer one, nor on a change's own.
  assert.match(code, /const \[reads\] = useState\(latestReads\);\n\s*const read = useCallback\(\(may = \(\) => true\) => \{ const ticket = reads\.take\(\); return switchesStatus\(\)\.then\(s => \{ if \(may\(\) && reads\.claim\(ticket\)\) setStatus\(s\); \}, err => \{ if \(!reads\.past\(ticket\)\) throw err; \}\); \}, \[reads\]\);/);
  assert.match(code, /const load = useCallback\(\(\) => read\(\)\.catch\(/);
  assert.match(code, /const after = await setSwitch\([^\n]*\);\n\s*reads\.reset\(\);\n\s*setStatus\(after\);/);
  assert.equal(code.match(/setStatus\(/g).length, 2, 'and no other way to draw one');
  assert.match(api, /const change = \{ row, value, from, \.\.\.\(knowing \? \{ knowing \} : \{\}\) \};\n\s*const \{ publicKey \} = await post\('challenge', change\);\n\s*const cred = await navigator\.credentials\.get\(\{ publicKey: requestOptions\(publicKey\) \}\);\n\s*return post\('set', \{ \.\.\.change, touch: window\.navigator\.maxTouchPoints > 1, \.\.\.assertion\(cred\) \}\);/);
  assert.deepEqual(api.match(/post\('[a-z]+'/g), ["post('challenge'", "post('set'"]);
  assert.match(code, /setSwitch\(\{ row: row\.id, value, from: row\.value, knowing \}\)/, 'the value the page showed goes with it');
  // Off Discord: the first tap only opens the ask; the change is the ask's own button, with what it showed.
  // (And so for "Start Jarvis without Discord": orbit-start-switch.test.js.)
  assert.match(code, /if \(\(row\.id === DISCORD_ROW && choice\.value === 'jarvisos'\) \|\| \(row\.id === START_ROW && choice\.value === 'on'\)\) \{ open\(row\); return; \}/);
  assert.match(code, /onClick=\{\(\) => change\(row, 'jarvisos', ask\.knowing\)\}/);
  assert.match(code, /<p className="o-switches-line">\{ask\.changes\}<\/p>/);
  // Nothing is kept on the device, and no free text goes anywhere.
  assert.ok(!/localStorage|sessionStorage|<input|<textarea/.test(code + api));
  // In Chat's settings, after the backup alerts it points to.
  assert.match(await src('orbit/Chat.jsx'), /<BackupAlerts \/>\n\s+<Switches \/>\n\s+<DeviceCheckRow \/>/);
});
