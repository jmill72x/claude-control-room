// "New, where you are" (src/lib/orbit/new-here.js, orbit/NewHere.jsx): one thing a day on each device,
// which one, when the line keeps away, and what this browser keeps of it. The rows here are invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as N from '../src/lib/orbit/new-here.js';
import { TRY_ROWS, cleanTried, rowText } from '../src/lib/orbit/try-once.js';
import { EMPTY_DRAFT } from '../src/lib/orbit/chat-draft.js';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, '');
const HOUR = 3600e3;
const NOW = new Date(2026, 4, 10, 15).getTime(); // 10 May 2026, local
const row = (id, more = {}) => ({ id, name: `Thing ${id}`, say: `Look at ${id}.`, on: ['iphone', 'ipad'], to: 'board', since: '2026-05-08', ...more });
const ROWS = [row('old', { since: '2026-05-01' }), row('new1'), row('new2'), row('mid', { since: '2026-05-05' })];
const tried = (rows = ROWS, said = {}) => ({ ...Object.fromEntries(rows.map(r => [r.id, { hidden: false }])), ...said });
const pick = (more = {}) => N.pickNew({ kept: N.NOTHING, tried: tried(more.rows), on: 'iphone', app: true, now: NOW, rows: ROWS, ...more })?.id ?? null;

// ---- one a day ----

test('the newest first, one a day, and the same one again until he taps something', () => {
  assert.equal(pick(), 'new1');
  const kept = N.noteShown(N.NOTHING, 'new1', NOW);
  assert.deepEqual(kept, { stopped: false, day: '2026-05-10', id: 'new1', done: false, shown: { new1: 1 } });
  assert.equal(pick({ kept }), 'new1', 'Chat opened again that day');
  assert.equal(N.noteShown(kept, 'new1', NOW + HOUR), kept, 'and it counts one day');
  assert.equal(pick({ kept: N.noteClosed(kept) }), null, 'the cross ends it for today');
  // Then each in turn, the newest first; a second round, and no third.
  const seen = [];
  let k = N.NOTHING;
  for (let day = 0; day < 9; day++) {
    const now = NOW + day * 24 * HOUR, id = pick({ kept: k, now });
    seen.push(id);
    if (id) k = N.noteClosed(N.noteShown(k, id, now));
  }
  assert.equal(N.TURNS, 2);
  assert.deepEqual(seen, ['new1', 'new2', 'mid', 'old', 'new1', 'new2', 'mid', 'old', null]);
});

test('across midnight, by the device\'s own calendar, in any time zone', () => {
  const late = new Date(2026, 4, 10, 23, 59, 50).getTime();
  const kept = N.noteClosed(N.noteShown(N.NOTHING, 'new1', late));
  assert.equal(pick({ kept, now: late + 5000 }), null, 'five seconds before midnight');
  assert.equal(pick({ kept, now: late + 11_000 }), 'new2', 'and a second after');
  // On the way west the clock goes back over midnight: this day has had its line.
  const after = N.noteClosed(N.noteShown(N.NOTHING, 'new1', new Date(2026, 4, 11, 0, 30).getTime()));
  assert.equal(pick({ kept: after, now: late }), null);
  assert.equal(pick({ kept: { ...after, done: false }, now: late }), 'new1', 'or still has it');
  assert.equal(pick({ kept: { ...after, day: '2027-01-01' }, now: late }), 'new2', 'a clock that was wrong stops nothing for good');
  assert.deepEqual([N.dayOf(new Date(2026, 0, 2, 0, 0).getTime()), N.dayOf(new Date(2026, 10, 30, 23, 59).getTime())], ['2026-01-02', '2026-11-30']);
});

test('one he has said anything of, on any device, never comes again', () => {
  for (const said of [{ hidden: true }, { hidden: false, iphone: 'worked' }, { hidden: false, ipad: 'worked' }, { hidden: false, ipad: 'off' }, { hidden: false, mac: 'off' }]) {
    assert.equal(pick({ tried: tried(ROWS, { new1: said }) }), 'new2', JSON.stringify(said));
  }
  // Answered on the iPad after this device showed it: nothing more today, not another one.
  const kept = N.noteShown(N.NOTHING, 'new1', NOW);
  assert.equal(pick({ kept, tried: tried(ROWS, { new1: { hidden: false, ipad: 'worked' } }) }), null);
  // Show me: he knows where it is, so it is not said here on another day.
  const followed = N.noteFollowed(kept);
  assert.equal(pick({ kept: followed }), null);
  const only = [ROWS[1]];
  assert.equal(pick({ kept: followed, rows: only, tried: tried(only), now: NOW + 24 * HOUR }), null);
  assert.equal(pick({ kept: N.noteClosed(kept), rows: only, tried: tried(only), now: NOW + 24 * HOUR }), 'new1', 'the cross is for today');
});

test('only what the server names, this device has, has a place to show, and is not a month old', () => {
  assert.equal(pick({ tried: null }), null, 'the answers could not be read');
  assert.equal(pick({ on: null }), null);
  assert.equal(pick({ on: 'mac' }), null);
  assert.equal(pick({ tried: tried([ROWS[3]]) }), 'mid', 'the server has only that');
  assert.equal(pick({ tried: {} }), null);
  const one = more => pick({ rows: [row('x', more)], tried: { x: { hidden: false } } });
  assert.deepEqual([one({}), one({ on: ['ipad'] }), one({ to: null }), one({ to: 'morning' }), one({ since: '2026-04-08' })], ['x', null, null, null, null]);
  assert.equal(pick({ rows: [row('x', { app: true })], tried: { x: { hidden: false } }, app: false }), null, 'in a browser tab');
});

test('one constant turns it off for all, and the stop for this device, with its way back', () => {
  assert.equal(N.NEW_HERE_ON, true);
  for (const enabled of [false, null, 'yes']) assert.equal(pick({ enabled }), null);
  const kept = N.noteShown(N.NOTHING, 'new1', NOW);
  const stopped = N.noteStopped(kept, true);
  assert.deepEqual([pick({ kept: stopped }), pick({ kept: stopped, now: NOW + 48 * HOUR })], [null, null]);
  assert.equal(pick({ kept: N.noteBack(stopped) }), 'new1', 'Undo: the line as it was');
  const again = N.noteStopped(stopped, false);
  assert.deepEqual([pick({ kept: again }), pick({ kept: again, now: NOW + 24 * HOUR })], [null, 'new2'], 'on again in the settings: from tomorrow');
});

test('what the browser keeps comes back whole, and anything else counts as nothing', () => {
  const kept = N.noteShown(N.NOTHING, 'new1', NOW);
  for (const k of [kept, N.noteClosed(kept), N.noteStopped(kept, true)]) assert.deepEqual(N.parseKept(JSON.stringify(k)), k);
  for (const bad of [null, undefined, '', '{', '[]', '7', '"x"', 'null']) assert.deepEqual(N.parseKept(bad), N.NOTHING, String(bad));
  assert.deepEqual(N.parseKept('{"stopped":"yes","day":"soon","id":"new1","done":true,"shown":{"a1":"2","B":1,"b1":-1,"c1":1.5,"d1":3}}'), { ...N.NOTHING, shown: { d1: 3 } });
  assert.deepEqual(N.parseKept('{"stopped":true,"day":"2026-05-10","id":"<b>"}'), { ...N.NOTHING, stopped: true });
});

// ---- when it keeps away ----

const mine = (seq, more = {}) => ({ id: `m_mine${seq}`, seq, from: 'jeff', kind: 'chat', ...more });
const his = seq => ({ id: `m_his${seq}`, seq, from: 'jarvis', kind: 'chat' });
const CALM = { cardsUp: false, choices: null, lost: null, jump: null, away: false, dialog: false, banner: { tone: 'online' }, draft: EMPTY_DRAFT, box: { noting: false, adding: 0, aside: null }, typing: false, messages: [mine(1), his(2)] };

test('a card, the answer buttons, a voice note, unsent words: each alone keeps it away', () => {
  assert.equal(N.holdsBack(CALM), null);
  const why = more => N.holdsBack({ ...CALM, ...more });
  assert.equal(why({ cardsUp: true }), 'card');
  assert.equal(why({ choices: { mode: 'ask' } }), 'choices');
  assert.equal(why({ choices: { mode: 'wait' } }), 'choices');
  assert.equal(why({ lost: { key: 'x' } }), 'choices');
  assert.equal(why({ jump: { busy: true } }), 'elsewhere');
  assert.equal(why({ away: true }), 'elsewhere');
  assert.equal(why({ dialog: true }), 'elsewhere', 'an item\'s sheet, or Find');
  assert.equal(why({ banner: { tone: 'offline', runbook: 'loud' } }), 'banner');
  assert.equal(why({ banner: { tone: 'slow', runbook: 'quiet' } }), 'banner');
  assert.equal(why({ banner: { tone: 'waiting' } }), 'banner');
  assert.equal(why({ box: { ...CALM.box, noting: true } }), 'voice');
  for (const d of [{ text: 'Half' }, { files: [{}] }, { ref: { type: 'item' } }, { replyTo: 'm_1' }]) assert.equal(why({ draft: { ...EMPTY_DRAFT, ...d } }), 'draft', JSON.stringify(d));
  assert.equal(why({ box: { ...CALM.box, adding: 1 } }), 'draft');
  assert.equal(why({ box: { ...CALM.box, aside: EMPTY_DRAFT } }), 'draft');
  assert.equal(why({ typing: true }), 'draft');
  assert.equal(why({ messages: [his(1), mine(null)] }), 'unsent', 'on its way');
  assert.equal(why({ messages: [mine(null, { failed: true }), his(2)] }), 'unsent', 'or did not go');
});

test('nothing he has still to read is under it or close to it, and he can scroll it away', () => {
  assert.equal(N.firstToRead([his(1), mine(2), his(3), his(4)]), 'm_his3');
  assert.equal(N.firstToRead([his(1), mine(2)]), 'm_mine2');
  assert.equal(N.firstToRead([his(1), his(2)]), 'm_his1');
  assert.equal(N.firstToRead([mine(1), { ...mine(2), kind: 'verdict' }, his(3)]), 'm_mine2', 'a tap on a card is no message of his');
  assert.equal(N.firstToRead([]), null);
  // Jarvis's that was stored while his own was on its way: he had not read it as he tapped Send.
  const when = (m, t) => ({ ...m, at: t }), sent = (tapped, from = {}) => N.firstToRead([when(mine(1), 5), when(his(2), 10), { ...when(his(3), 20), ...from }, when(his(4), 30), when(mine(5, { meta: { tappedAt: tapped } }), 40), when(his(6), 50)]);
  assert.deepEqual([sent(9), sent(10), sent(19), sent(20), sent(30), sent(39), sent(undefined)], ['m_his2', 'm_his3', 'm_his3', 'm_his4', 'm_his6', 'm_his6', 'm_his6']);
  assert.equal(sent(15, { from: 'system' }), 'm_his4');
  // An answer from a card or a Shortcut is no sign that he saw the thread; what he sent from Chat is.
  const after = meta => N.firstToRead([mine(1), his(2), mine(3, { meta }), his(4)]);
  for (const meta of [{ brandnew: 1 }, { about: { item: 'x' } }, { finding: {} }, { shortcut: { via: 'share' } }, { ref: { type: 'item' }, plain: {} }, { composedAt: 1 }, ...['story', 'refused', 'hour', 'hour-undo', 'build-yes', 'build-no', 'plan-five', 'new'].map(type => ({ ref: { type } }))]) assert.equal(after(meta), 'm_his2', JSON.stringify(meta));
  for (const meta of [null, { tappedAt: 1 }, { voice: {} }, ...['item', 'post', 'file', 'try', 'choice'].map(type => ({ ref: { type } }))]) assert.equal(after(meta), 'm_his4', JSON.stringify(meta));
  const line = { top: 100, bottom: 230 };
  const at = more => N.isClear({ line, first: { top: 246 }, box: 700, end: 0, up: 130, ...more });
  assert.equal(N.CLEAR_PX, 16);
  assert.equal(at({}), true);
  assert.deepEqual([at({ first: { top: 245 } }), at({ first: null }), at({ box: 245 }), at({ box: 246 }), at({ end: N.END_PX }), at({ end: N.END_PX + 1 }), at({ up: 129 })], [false, false, false, true, true, false, false]);
});

// ---- its words and its place ----

test('the words', () => {
  assert.deepEqual([N.SHOW, N.NOT_FOR_ME, N.CLOSE, N.STOP, N.UNDO, N.GONE, N.AGAIN], ['Show me', 'Not for me', 'Not today', 'Stop showing new things here', 'Undo', 'Gone, on all your devices.', 'Show them again']);
  assert.equal(N.stoppedWords('ipad'), 'New things no longer show in Chat on this iPad.');
  assert.equal(N.notStopped('iphone'), 'This iPhone could not save that, so new things still show here. Try again.');
  assert.deepEqual(['ipad', null].map(N.stillStopped), ['This iPad could not save that, so they stay stopped. Try again.', 'This device could not save that, so they stay stopped. Try again.']);
  assert.deepEqual(N.newWords(row('x', { name: 'Check this {device}', say: 'Look at the {device}.' }), 'ipad'), { title: 'New: Check this iPad.', say: 'Look at the iPad.' });
});

test('the real list, as an iPhone\'s Chat has it: each row by its exact words', () => {
  const all = cleanTried({ rows: Object.fromEntries(TRY_ROWS.map(r => [r.id, {}])) });
  const order = (on, app = true) => {
    const out = [];
    let k = N.NOTHING;
    for (let day = 0; ; day++) {
      const now = new Date(2026, 11, 26 + day, 9).getTime(), r = N.pickNew({ kept: k, tried: all, on, app, now });
      if (r === null || out.includes(r.id)) return out;
      out.push(r.id);
      k = N.noteFollowed(N.noteShown(k, r.id, now));
    }
  };
  assert.deepEqual(order('iphone'), ['bell', 'stand', 'desks', 'names', 'ring', 'ready', 'check', 'find', 'remind', 'speak', 'out']);
  assert.deepEqual(order('ipad', false), ['stand', 'desks', 'names', 'ring', 'ready', 'check', 'find', 'speak', 'out'], 'in a browser tab, without the two that notify');
  const words = Object.fromEntries(TRY_ROWS.slice(8).map(r => [r.id, Object.values(rowText(r, 'iphone')).join(' | ')]));
  assert.deepEqual(words, {
    bell: "Tell me when it's done | Tap the bell on a running agent, and one notification comes when it ends, or at 7 AM if it ends at night.",
    stand: 'On the desk | What needs you, what runs and what comes next fill the screen in large type; tap it to come back.',
    desks: 'Desks | Tap a chip in the row under Needs you, and you see one project alone: for you, coming up, done this week.',
    names: 'Names, not numbers | Where a card or a message points to another item, you read its title now; tap the title to look at it.',
    ring: "The session's ring | The full part is what the session has used so far, and the dashes run on to where it is heading.",
    ready: 'Ready to start | Once a build could start, it stands under what comes next, with whether it waits on your word.'
  });
  // Nothing that asks for access, a pairing, the Discord row or an approval card.
  for (const r of TRY_ROWS) assert.doesNotMatch(`${r.id} ${r.name} ${r.say}`, /discord|pair|approv|allow|deny|Face ID|\bcard is coming\b/i, r.id);
});

test('it takes no room, comes only as Chat opens, and every button waits for a steady finger', () => {
  const css = readFileSync(new URL('../src/orbit/new-here.css', import.meta.url), 'utf8');
  assert.match(css, /\.o-newhere \{ position: sticky; top: 44px; z-index: 1; height: 0; \}/);
  assert.match(css, /\.o-newhere-card \{\n {2}position: absolute;/);
  // No class of its own is one that something else on the page has.
  const names = [...new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/\.(-?[a-z][\w-]*)/gi)].map(m => m[1]))];
  assert.ok(names.length > 10 && names.every(n => /^o-newhere(-|$)/.test(n)), names.join(' '));
  const root = new URL('../src/', import.meta.url);
  for (const f of readdirSync(root, { recursive: true })) if (/\.(jsx?|css)$/.test(f) && !/new-here\.css$|NewHere\.jsx$/.test(f)) assert.ok(!readFileSync(new URL(f, root), 'utf8').includes('o-newhere'), f);
  const jsx = src('orbit/NewHere.jsx');
  assert.match(jsx, /dialog: document\.querySelector\('dialog\[open\], \[role="dialog"\]'\) !== null \}\) !== null;/);
  assert.match(jsx, /if \(!keep\(noteBack\) && line\.undo === 'stop'\) \{ setLine\(\{ \.\.\.line, failed: stillStopped\(desk\.on\) \}\); return; \}/);
  assert.match(jsx, /\{said !== null && line\.failed && <p className="o-newhere-note" role="alert">/);
  assert.match(jsx, /setStopped\(false\); else setFailed\(true\); \}\}/);
  assert.match(jsx, /\{failed && <p className="o-newhere-note" role="alert">\{stillStopped\(null\)\}/);
  assert.match(jsx, /if \(line\?\.up\) \{ if \(heldBack\(\) \|\| !clear\(\)\) leave\(\); return; \}/);
  assert.match(jsx, /if \(at - v\.at > OPEN_MS\) \{ leave\(\); return; \}/);
  assert.match(jsx, /if \(!ready \|\| !desk\.read\) \{ v\.since = null; return; \}/);
  assert.match(jsx, /if \(keep\(k => noteShown\(k, row\.id, Date\.now\(\)\)\)\) setLine\(\{ \.\.\.line, up: true \}\);\n\s+else leave\(\);/, 'a browser that keeps nothing shows nothing');
  assert.match(jsx, /const off = !up \|\| fresh \|\| place\.held \|\| scroll\.on \|\| busy;/);
  assert.match(jsx, /if \(off \|\| scroll\.now\(\) \|\| !place\.free\(\)\) return; act\(\);/);
  for (const w of ['{button(SHOW, show)}', '{button(NOT_FOR_ME, notForMe)}', "{button(STOP, stop, 'o-newhere-stop')}", '{button(UNDO, back)}', "aria-label={CLOSE} aria-disabled={off || undefined} onClick={tap(() => { keep(noteClosed); leave(); })}"]) assert.ok(jsx.includes(w), w);
  assert.match(jsx, /const show = \(\) => \{ proven\('newhere'\); keep\(noteFollowed\); leave\(\); onShow\(row\.to\); \};/);
  assert.match(jsx, /if \(!await desk\.tap\(row\.id, 'hide'\)\) return;\n\s+keep\(noteClosed\);/);
  assert.match(jsx, /const stop = \(\) => \{ if \(keep\(k => noteStopped\(k, true\)\)\) tell\(stoppedWords\(desk\.on\), 'stop'\); else setLine\(\{ \.\.\.line, failed: notStopped\(desk\.on\) \}\); \};/);
  assert.match(jsx, /\{line\.failed \? <p className="o-newhere-words o-newhere-failed" role="alert">\{line\.failed\}<\/p> : /, 'a stop that was not kept is said, on the line');
  assert.doesNotMatch(jsx, /fetch\(|Notification|setAppBadge|scrollTo|scrollTop =|scrollBy/, 'it moves nothing and asks for nothing itself');
  const chat = src('orbit/Chat.jsx');
  assert.match(chat, /<NewHere desk=\{tries\} ready=\{here && turn !== 'reading'\} end=\{distanceFromBottom\} onShow=\{onTry\}/);
  assert.match(chat, /const here = chat\.stream === 'open' && Boolean\(chat\.status\) && messages\.length > 0;/);
  assert.match(chat, /about=\{\{ cardsUp: turn !== 'new' && turn !== 'reading', choices, lost: choiceLost, jump, away: at !== null \|\| menu \|\| searching \|\| viewing !== null \|\| covered, banner, messages \}\}/);
  assert.match(chat, /if \(settingsFirst\) \{ setSettings\(settingsFirst\); onSettingsShown\?\.\(\); \}/, 'Show me on Check this iPhone, from Chat itself');
  assert.match(chat, /<FireDrill now=\{now\} \/>\n\s+<NewHereRow \/>/);
  // An answer is this visit's own read, or a save: the reads and taps of useTried.
  const hook = src('orbit/useTried.js');
  assert.match(hook, /setTried\(cleanTried\(body\)\); setUsed\([^;]*\); setRead\(true\);/);
  assert.match(hook, /return true;\n {4}\} catch/);
});
