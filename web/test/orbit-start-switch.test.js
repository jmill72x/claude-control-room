// "Start Jarvis without Discord" on the page (src/lib/orbit/start-switch.js, StartAsk.jsx and its part of
// Switches.jsx): what the row says and offers in each state, and what he is told before Face ID.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { AWAY, BACK_COMMAND, BACK_DONE, BACK_ON, BACK_WAITS, FAILED, FAILED_KEEP, FAILED_OFF, knowingOf, NO_ALLOW, ODD_START, STANDS, START_ABOUT, startAsk, startLines, STOPS } from '../src/lib/orbit/start-switch.js';
import { choiceLabel, doneNote, INTRO, INTRO_START, START_VIEW, switchesView } from '../src/lib/orbit/switches.js';
import { cardRow } from '../src/lib/orbit/retire.js';
import { RECOVER_COMMAND, RESULT_SHOW_MS } from '../src/lib/orbit/recover.js';
import { STOPS as SERVER_STOPS, knowingOf as serverKnowing, START_WORDS } from '../../server/lib/start-switch.mjs';

const src = p => readFile(new URL(`../src/${p}`, import.meta.url), 'utf8');
const NOW = new Date(2027, 2, 4, 9, 30).getTime(), MIN = 60e3;
const DONE = [{ id: 'backup', state: 'done', at: NOW }, { id: 'iphone', state: 'done', name: 'Porch phone' }, { id: 'feeds', state: 'done', at: null }, { id: 'drill', state: 'done', at: NOW }, { id: 'days', state: 'done', of: 7, alerts: 23, critical: 2 }];
const LEFT = [{ id: 'backup', state: 'unknown' }, DONE[1], { id: 'feeds', state: 'open', why: 'both' }, { id: 'drill', state: 'open', why: 'none' }, { id: 'days', state: 'open', why: 'feeds' }];
const start = over => ({ stand: 'with', stops: [], cards: DONE, ...over });
const row = over => ({ id: 'start', value: 'off', from: 'own', at: null, by: null, odd: false, can: true, ...over });
const status = (r, s, over) => ({ store: 'none', approver: true, passkey: true, rows: [row(r)], notReady: [], start: s, ...over });
const one = (r, s, over, opts) => switchesView(status(r, s, over), { now: NOW, ...opts }).rows[0];

test('off: what it does, and the way to it', () => {
  const r = one({}, start());
  assert.deepEqual([r.name, r.state, r.lines, r.restart, r.source], ['Start Jarvis without Discord', 'off', [START_ABOUT], false, null]);
  assert.deepEqual(r.choices.map(c => choiceLabel(r, c)), ['Turn it on…']);
  assert.deepEqual(one({}, start({ cards: LEFT })).lines, [START_ABOUT, 'Not ready yet: Backup alerts; Feeds and alerts in JarvisOS only; Fire drill; Seven days with every alert sent.']);
});

test('before the seven days are there nothing calls it ready, and it can still be turned on', () => {
  const days = o => start({ cards: [...DONE.slice(0, 4), { id: 'days', state: 'open', of: 7, day: 3, alerts: 6, critical: 1, lost: 0, miss: null, stop: null, today: false, ...o }] });
  const s = days({ why: 'days' }), r = one({}, s), ask = startAsk(s, NOW);
  assert.deepEqual([r.lines, r.choices.length], [[START_ABOUT, 'Not ready yet: Seven days with every alert sent (day 3 of 7).'], 1]);
  assert.deepEqual([ask.notReady, ask.ready, ask.go, ask.knowing], [['Seven days with every alert sent: not yet. Day 3 of 7. 6 alerts so far, all sent, 1 critical.'], 'That is still missing. You can turn it on all the same. It is your call.', 'Turn it on anyway', ['days:days']]);
  assert.match(one({}, days({ why: 'few', day: 7 })).lines[1], /\(too few alerts\)\.$/);
  assert.match(startAsk(days({ state: 'unknown', why: undefined }), NOW).notReady[0], /^Seven days with every alert sent: can't tell\./);
  // A server that does not know them sends four rows: never all ready, and only what it sent goes back.
  const old = start({ cards: DONE.slice(0, 4) });
  assert.deepEqual([one({}, old).lines.length, startAsk(old, NOW).go, startAsk(old, NOW).knowing], [2, 'Turn it on anyway', []]);
  assert.equal(startAsk(start(), NOW).ready, 'Backup alerts, your iPhone, the feeds, the fire drill and the seven days are ready.');
  assert.match(startAsk(start({ cards: LEFT }), NOW).ready, /^Those are still missing\./);
});

test('what stops it is said, and there is no way to turn it on; the words are the server\'s', () => {
  assert.deepEqual({ ...STOPS }, { ...SERVER_STOPS });
  for (const k of ['launch', 'away', 'channel', 'approvals', 'allow']) {
    const r = one({}, start({ stops: [k] }));
    assert.deepEqual([r.lines, r.choices], [[START_ABOUT, STOPS[k]], []], k);
  }
  assert.deepEqual(one({}, start({ stops: ['release', 'away'], cards: LEFT })).lines, [STOPS.release]);
  assert.match(one({}, start({ stops: ['constructor'] })).lines[1], /^This can't be turned on from here now\.$/, 'a reason this page does not know');
  for (const odd of [undefined, null, {}, start({ stops: null }), start({ stops: ['constructor'] }), start({ cards: null })]) assert.deepEqual(one({}, odd).choices, [], JSON.stringify(odd));
});

test('turning it off is offered in every state of an on row, whatever stops the other way', () => {
  for (const s of [undefined, start(), start({ stand: 'unknown', stops: ['launch', 'away', 'channel', 'approvals'], cards: [] }), start({ stand: 'without' }), start({ stand: 'waits-on' })]) {
    const r = one({ value: 'on', at: NOW }, s);
    assert.deepEqual(r.choices.map(c => choiceLabel(r, c)), ['Turn it off']);
  }
});

test('each state of it, and where a restart is what is left', () => {
  const line = (r, stand) => { const v = one(r, start({ stand })); return [v.lines, v.restart]; };
  const on = { value: 'on', at: NOW };
  assert.match(line(on, 'waits-on')[0][0], /^Turned on Thu, Mar 4, 9:30 AM\. Not in effect until he restarts\. Any restart takes it, the weekly one too\.$/);
  assert.deepEqual(['waits-on', 'without', 'kept', 'unknown', 'with', 'sideways'].map(s => line(on, s)[1]), [true, false, true, false, false, false]);
  assert.ok(line(on, 'without')[0][0].endsWith(STANDS.without));
  for (const s of ['unknown', 'sideways', 'constructor']) assert.ok(line(on, s)[0][0].endsWith(STANDS.unknown), s);
  assert.deepEqual(line({}, 'waits-off'), [[STANDS['waits-off']], true]);
  assert.deepEqual(line({}, 'unknown'), [[START_ABOUT], false]);
  // Only where he may change it.
  assert.equal(one(on, start({ stand: 'waits-on' }), { approver: false }).restart, false);
  assert.deepEqual(one(on, start({ stand: 'waits-on' }), { approver: false }).choices, []);
});

test('something odd in its place has its own words and no button', () => {
  const r = one({ odd: true }, start({ stand: 'unknown' }));
  assert.deepEqual([r.lines, r.choices, r.restart], [[ODD_START], [], false]);
  assert.match(START_WORDS.odd, /starts with Discord/);
});

test('a restart that did not end OK says what that leaves, each way, for as long as its result shows', () => {
  const last = { id: 'r1', verdict: 'not-ok', startedAt: NOW - 3 * MIN, finishedAt: NOW - MIN };
  const on = { value: 'on', at: NOW - 5 * MIN }, waits = start({ stand: 'waits-on' }), back = start({ stand: 'waits-off' });
  assert.equal(one(on, waits, {}, { last }).lines.at(-1), `${FAILED} ${BACK_WAITS}`);
  assert.equal(one({}, back, {}, { last }).lines.at(-1), `${FAILED_OFF} ${FAILED_KEEP}`);
  assert.deepEqual(one({}, start({ stand: 'waits-off', stops: ['away'] }), {}, { last }).lines, [STANDS['waits-off'], FAILED_OFF, STOPS.away], 'on again only while it can be');
  assert.ok(one({}, back, {}, { last }).choices.length === 1, 'and it can be turned on again');
  assert.equal(one(on, waits, {}, { last: { ...last, verdict: null } }).lines.at(-1), `${FAILED} ${BACK_WAITS}`, 'no answer is no OK');
  for (const no of [null, { ...last, verdict: 'ok' }, { ...last, finishedAt: NOW - RESULT_SHOW_MS }, { ...last, startedAt: NOW - 9 * MIN }]) assert.equal(one(on, waits, {}, { last: no }).lines.length, 1, JSON.stringify(no));
  // He was started without Discord and that restart ended NOT OK: said, with the way back.
  assert.equal(one(on, start({ stand: 'without' }), {}, { last }).lines.at(-1), `${FAILED} ${BACK_DONE}`);
  for (const w of [FAILED, FAILED_OFF]) assert.match(w, /^The last restart did not end OK/, 'it may be an earlier one, and with no verdict it may have worked');
});

test('on, and no Allow can be given: said with the way back, for launch.json says nothing of it', () => {
  const on = { value: 'on', at: NOW - 60 * MIN };
  assert.equal(one(on, start({ stand: 'without', stops: ['allow'] })).lines.at(-1), `${NO_ALLOW} ${BACK_DONE}`);
  assert.equal(one(on, start({ stand: 'waits-on', stops: ['allow'] })).lines.at(-1), `${NO_ALLOW} ${BACK_WAITS}`);
  assert.equal(one(on, start({ stand: 'without', stops: ['away', 'allow'] })).lines.at(-1), `${AWAY} ${NO_ALLOW} ${BACK_DONE}`);
  assert.equal(NO_ALLOW, 'JarvisOS can\'t take your Allow on a card now.');
});

test('on, and he is not connected: said for as long as it is so, in every state, with the way back', () => {
  const on = { value: 'on', at: NOW - 60 * MIN }, gone = { stops: ['away'] };
  const old = { id: 'r1', verdict: 'not-ok', startedAt: NOW - 50 * MIN, finishedAt: NOW - 45 * MIN };
  assert.deepEqual(one(on, start({ stand: 'without' })).lines.length, 1);
  assert.equal(one(on, start({ stand: 'without', ...gone }), {}, { last: old }).lines.at(-1), `${AWAY} ${BACK_DONE}`);
  assert.equal(one(on, start({ stand: 'without', ...gone }), {}, { last: { ...old, finishedAt: NOW - MIN } }).lines.at(-1), `${FAILED} ${AWAY} ${BACK_DONE}`);
  assert.equal(one(on, start({ stand: 'waits-on', ...gone })).lines.at(-1), `${AWAY} ${BACK_WAITS}`);
  for (const stand of ['kept', 'unknown']) assert.equal(one(on, start({ stand, ...gone })).lines.at(-1), `${AWAY} ${BACK_DONE}`);
  // No word of the page's own about what it was not told.
  assert.equal(one(on, undefined).lines.length, 1);
  for (const w of Object.values(STANDS)) assert.doesNotMatch(w, /\b(?:runs|connected|has started)\b/, w);
});

test('while a restart from the page is going nothing is called wrong, and no going back is advised', () => {
  const on = { value: 'on', at: NOW - 60 * MIN }, bad = start({ stand: 'waits-on', stops: ['away', 'allow'] });
  const last = { id: 'r1', verdict: 'not-ok', startedAt: NOW - 5 * MIN, finishedAt: NOW - 3 * MIN };
  assert.equal(one(on, bad, {}, { last }).lines.length, 2);
  const during = one(on, bad, {}, { last, restarting: true });
  assert.deepEqual([during.lines.length, during.back, during.lines.join().includes(STANDS['waits-on'])], [1, true, true], 'how it stands, and the terminal line, stay');
  // The other way: "restart him once more" waits as well.
  const off = start({ stand: 'waits-off' });
  assert.notDeepEqual(one({}, off, {}, { last }).lines, one({}, off).lines);
  assert.deepEqual(one({}, off, {}, { last, restarting: true }).lines, one({}, off).lines);
});

test('while it is on, the line that goes back without this page stands under it, for every device', () => {
  for (const stand of ['without', 'waits-on', 'kept', 'unknown']) for (const approver of [true, false]) assert.equal(one({ value: 'on', at: NOW }, start({ stand }), { approver }).back, true);
  assert.deepEqual([one({}, start()).back, one({}, start({ stand: 'waits-off' })).back, one({ odd: true }, start()).back], [false, false, false]);
  assert.match(BACK_ON, /Copy it now, somewhere you can reach without this page\.$/);
});

test('before Face ID: what changes, what he can lose, what is not ready in the card\'s words, and both ways back', () => {
  const ask = startAsk(start({ cards: LEFT }), NOW);
  assert.match(ask.changes, /next start.*This tap restarts nothing/);
  assert.match(ask.lose, /You lose one of your ways to reach him when this page is down/);
  assert.match(ask.lose, /Claude app.*Termius.*open both once before/);
  assert.deepEqual(ask.notReady, ['Backup alerts: can\'t tell. The Mac mini could not look.', `Feeds and alerts in JarvisOS only: not yet. ${cardRow(LEFT[2], NOW).line}`, `Fire drill: not yet. ${cardRow(LEFT[3], NOW).line}`, `Seven days with every alert sent: not yet. ${cardRow(LEFT[4], NOW).line}`]);
  assert.equal(ask.go, 'Turn it on anyway');
  assert.deepEqual(ask.knowing, ['backup:unknown', 'feeds:both', 'drill:none', 'days:feeds']);
  assert.deepEqual(knowingOf(LEFT), serverKnowing(LEFT));
  const all = startAsk(start(), NOW);
  assert.deepEqual([all.go, all.notReady, all.knowing], ['Turn it on', [], []]);
  assert.match(all.lose, /You lose one of your ways/, 'said also when all is ready');
  assert.match(ask.back, /Copy it now, somewhere you can reach without this page\.$/);
  // -f goes on when the file is gone already; nothing more than that.
  assert.equal(BACK_COMMAND, `rm -f ~/.local/state/jarvis-os/discord-plugin-off && ${RECOVER_COMMAND}`);
  assert.doesNotMatch(BACK_COMMAND.replace('rm -f ', ''), /[*?]|sudo| -\w/);
});

test('no word on it says that it counts at once', () => {
  assert.equal(doneNote('start', 'on'), 'Done: Start Jarvis without Discord is now "on". Nothing has restarted: it counts from his next start.');
  assert.match(doneNote('night', 'always'), /It counts from now/);
  assert.match(INTRO, /at once/);
  assert.match(INTRO_START, /Start Jarvis without Discord, counts from his next start/);
  for (const w of [START_ABOUT, ...Object.values(STANDS), ...Object.values(STOPS)]) assert.doesNotMatch(w, /at once|right away/);
});

test('an old server has no such row, and the page draws none', () => {
  assert.deepEqual(switchesView({ store: 'none', approver: true, passkey: true, rows: [], notReady: [] }).rows, []);
  assert.equal(START_VIEW.id, 'start');
});

test('Switches.jsx and StartAsk.jsx: one more tap before Face ID, and a restart only by its own sheet', async () => {
  const code = await src('orbit/Switches.jsx'), ask = await src('orbit/StartAsk.jsx');
  assert.match(code, /onGo=\{knowing => change\(row, 'on', knowing\)\}/);
  assert.match(code, /\{row\.restart && <div className="o-switches-row"><RecoverButton /);
  assert.match(code, /r\.id === START_ROW\) \? ` \$\{INTRO_START\}` : ''/);
  assert.match(ask, /<CommandLine command=\{BACK_COMMAND\} \/>/);
  assert.match(code, /\{row\.back && <StartBack \/>\}/);
  assert.match(ask, /<p className="o-chat-sub">\{BACK_ON\}<\/p>\s*<CommandLine command=\{BACK_COMMAND\} \/>/);
  assert.match(ask, /onClick=\{\(\) => onGo\(ask\.knowing\)\}/);
  for (const part of ['ask.changes', 'ask.lose', 'ask.ready', 'ask.back']) assert.ok(ask.includes(`{${part}}`), part);
  assert.ok(!/fetch\(|recoverStart|startRecover|setSwitch|credentials/.test(ask));
  // While it is on it is read again by the clock: in sight only, and never over a change or an ask.
  assert.match(code, /const startOn = status\?\.rows\?\.find\(r => r\.id === START_ROW\)\?\.value === 'on', still = busy === null && asking === null && !restarting;/);
  assert.match(code, /if \(!startOn \|\| !still\) return undefined;\n\s*let over = false;\n\s*const look = \(\) => \{ if \(document\.visibilityState === 'visible'\) read\(\(\) => !over\)\.catch\(\(\) => \{\}\); \};\n\s*const timer = setInterval\(look, START_LOOK_MS\);\n\s*return \(\) => \{ over = true; clearInterval\(timer\); \};\n\s*\}, \[startOn, still, read\]\);/);
  assert.match(code, /restarting = useRestarting\(\)/);
  assert.match(code, /switchesView\(status, \{ last, restarting \}\);/);
  assert.match(await src('orbit/Recover.jsx'), /export function useRestarting\(\) \{\n\s*const status = useRecover\(\)\?\.status;\n\s*return status\?\.usable === true && Boolean\(status\.running\);\n\}/);
  assert.ok(!/recoverApi|startRecover/.test(code));
  assert.equal(typeof startLines, 'function');
});
