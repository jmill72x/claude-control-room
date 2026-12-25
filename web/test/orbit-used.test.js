// What gets opened (src/lib/orbit/used.js, src/orbit/used.js; NEXT §201): a fixed name and a
// number, and nothing else. Every address and word here is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { USED_NAMES, SCREENS, PANEL_MARKS, PART_MARKS, LATER_NAMES, PANEL_SELECTOR, SEND_MAX, SEND_EVERY_MS, screenOf, panelOf, partOf, createTally } from '../src/lib/orbit/used.js';
import { USED_NAMES as SERVER_NAMES, SEND_MAX as SERVER_MAX, cleanCounts } from '../../server/lib/used.mjs';

const src = f => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8');
const code = f => src(f).replace(/^\s*\/\/.*$/gm, '');

test('the page\'s names are the server\'s, and every send it can make is one the server takes', () => {
  assert.deepEqual(USED_NAMES, SERVER_NAMES);
  assert.equal(SEND_MAX, SERVER_MAX);
  assert.equal(SEND_EVERY_MS, 60 * 60e3);
  assert.ok(Object.isFrozen(USED_NAMES) && Object.isFrozen(SCREENS) && Object.isFrozen(PANEL_MARKS) && PANEL_MARKS.every(Object.isFrozen));
  assert.equal(new Set(USED_NAMES).size, USED_NAMES.length);
  assert.deepEqual(cleanCounts(Object.fromEntries(USED_NAMES.map(n => [n, SEND_MAX]))), Object.fromEntries(USED_NAMES.map(n => [n, SEND_MAX])));
});

test('a screen is named by the address\'s own tab, and never by what the address holds', () => {
  const cases = [['', 'overview'], ['#overview', 'overview'], ['#anything-else', 'overview'], ['#question', 'chat'], ['#reminder/0123456789abcdef', 'overview'],
    ['#chat', 'chat'], ['#chat/12/m_abcdef1', 'chat'], ['#check/0123456789abcdef', 'chat'],
    ['#feed', 'feed'], ['#feed/post/0123456789abcdef', 'feed'], ['#feed/files', 'files'], ['#feed/files/0123456789abcdef', 'files'],
    ['#board', 'board'], ['#board/0a1b2c3d-1111-4222-8333-000000000001', 'board'],
    ['#desk/fern', 'desk'], ['#desk/_rest', 'desk'], ['#desk', 'desk'], ['#desk/No Such Desk', 'desk']];
  for (const [hash, name] of cases) assert.equal(screenOf(hash), name, hash);
  for (const [hash] of cases) assert.ok(SCREENS.includes(screenOf(hash)));
  // A tab the list does not have yet is no screen, so a send is never refused for it.
  assert.equal(screenOf('#lawn', () => ({ tab: 'lawn', item: null })), null);
  assert.equal(screenOf('#lawn', () => ({ tab: 'chat', item: null })), 'chat');
});

// An element as `closest` and `matches` see it: its own marks and its parents'.
const el = (marks, parent = null) => ({
  marks, parent,
  matches(sel) { return sel.split(', ').some(s => this.marks.includes(s)); },
  closest(sel) { for (let e = this; e; e = e.parent) if (e.matches(sel)) return e; return null; }
});

test('a tap says which panel it was in, and nothing of what was tapped', () => {
  for (const [name, mark] of PANEL_MARKS) {
    const part = el([mark]);
    assert.equal(panelOf(el(['button.o-btn'], el(['div'], part))), name);
    assert.equal(panelOf(part), name);
  }
  assert.equal(panelOf(el(['button'], el(['main.o-main']))), null, 'outside every panel');
  // The nearest panel is the one: Switches inside another section is Switches.
  assert.equal(panelOf(el(['button'], el(['section[aria-labelledby="o-switches-title"]'], el(['section[aria-labelledby="o-wait"]'])))), 'switches');
  for (const none of [null, undefined, 'x', {}, { closest: 'x' }]) assert.equal(panelOf(none), null);
  assert.equal(PANEL_SELECTOR, PANEL_MARKS.map(([, m]) => m).join(', '));
  // panelOf asks for the element's place alone.
  const lib = code('lib/orbit/used.js');
  assert.doesNotMatch(lib, /textContent|innerText|innerHTML|\.value\b|getAttribute|dataset|\.title\b|\.id\b|localStorage|sessionStorage|console\./);
});

test('each panel\'s mark is the one its component draws', () => {
  const where = { needs: 'Waiting.jsx', desks: 'Desks.jsx', morning: 'Morning.jsx', agents: 'Agents.jsx', usage: 'Overview.jsx', schedule: 'Overview.jsx', loops: 'Loops.jsx', headsup: 'HeadsUp.jsx', tryonce: 'TryOnce.jsx', switches: 'Switches.jsx' };
  assert.deepEqual(PANEL_MARKS.map(([name]) => name), Object.keys(where));
  for (const [name, mark] of PANEL_MARKS) {
    const jsx = src(`orbit/${where[name]}`);
    const m = /^(section|nav)(?:\[aria-labelledby="([a-z-]+)"\]|\.([a-z-]+))$/.exec(mark);
    assert.ok(m, mark);
    const drawn = m[2] ? new RegExp(`<${m[1]}\\b[^>]*aria-labelledby="${m[2]}"`) : new RegExp(`<${m[1]} className="${m[3]}["\`$ ]`);
    assert.match(jsx, drawn, `${name}: ${mark}`);
  }
});

test('a part is counted beside the panel around it, by a mark its component draws', () => {
  assert.deepEqual(USED_NAMES, [...SCREENS, ...PANEL_MARKS.map(([n]) => n), ...PART_MARKS.map(([n]) => n), ...LATER_NAMES]);
  assert.ok(Object.isFrozen(PART_MARKS) && PART_MARKS.every(Object.isFrozen));
  for (const [name, marks] of PART_MARKS) for (const mark of marks.split(', ')) assert.equal(partOf(el(['button'], el([mark]))), name);
  const inNeeds = el(['button'], el(['dialog.o-picks'], el(['section[aria-labelledby="o-wait"]'])));
  assert.deepEqual([panelOf(inNeeds), partOf(inNeeds)], ['needs', 'picks'], 'the panel\'s own count goes on as it was');
  assert.deepEqual([partOf(el(['button'], el(['main']))), partOf(null)], [null, null]);
  const drawn = {
    boardanswer: ['Board.jsx', /className="o-card-body"[\s\S]*<AskHere /], sheetanswer: ['IdName.jsx', /<dialog [^\n]* o-idsheet"[\s\S]*<AskHere /], story: ['StoryRow.jsx', /<section ref=\{row\} className=\{`o-qrow\$/],
    find: ['Find.jsx', /<dialog [^\n]*aria-label="Find"/], picks: ['Picks.jsx', /<dialog [^\n]*className="o-run o-picks"/], onebyone: ['QuestionRun.jsx', /<dialog [^\n]*className="o-run"/],
    listen: ['Morning.jsx', /<button [^\n]*className=\{`o-btn o-btn-solid o-listen\$/], bell: ['Bell.jsx', /<div className="o-bell">/],
    paper: ['PaperSheet.jsx', /<dialog [^\n]*className="o-chat o-papersheet"/]
  };
  assert.deepEqual(Object.keys(drawn), PART_MARKS.map(([n]) => n));
  for (const [name, [file, mark]] of Object.entries(drawn)) assert.match(src(`orbit/${file}`), mark, name);
  assert.match(src('orbit/AnswerBox.jsx'), /<div className="o-answer">/);
  assert.equal(PART_MARKS.find(([n]) => n === 'paper')[1], 'dialog.o-papersheet');
});

const rig = ({ fail = null } = {}) => {
  const w = { sent: [], fail, quiet: false, gate: null };
  const t = createTally({
    send: async (body, opts) => { w.sent.push([body, opts]); if (w.gate) await w.gate; if (w.fail) throw Object.assign(new Error('no'), w.fail); },
    quiet: () => w.quiet
  });
  return Object.assign(w, { t });
};

test('a screen counts once a look: when he goes to it, and again when he comes back to the page', () => {
  const { t } = rig();
  t.open('#overview', { again: true });
  assert.deepEqual(t.pending(), { overview: 1 });
  t.open('#overview');
  t.open('');
  assert.deepEqual(t.pending(), { overview: 1 }, 'the same screen is the same look');
  t.open('#board');
  t.open('#board/0a1b2c3d-1111-4222-8333-000000000001');
  t.open('#board');
  assert.deepEqual(t.pending(), { overview: 1, board: 1 }, 'a card\'s address is still the board');
  t.open('#overview');
  t.open('#desk/fern');
  t.open('#desk/moss');
  assert.deepEqual(t.pending(), { overview: 2, board: 1, desk: 1 }, 'which desk is not kept');
  t.open('#desk/moss', { again: true });
  assert.deepEqual(t.pending(), { overview: 2, board: 1, desk: 2 }, 'back on the page');
  t.open('#feed');
  t.open('#feed/files');
  assert.deepEqual(t.pending(), { overview: 2, board: 1, desk: 2, feed: 1, files: 1 });
});

test('a panel counts once a look, however often it is tapped, and only a panel\'s name', () => {
  const { t } = rig();
  t.open('#overview', { again: true });
  for (let i = 0; i < 5; i++) t.tapped('needs');
  t.tapped('usage');
  assert.deepEqual(t.pending(), { overview: 1, needs: 1, usage: 1 });
  for (const no of [null, undefined, 'Tulips by the shed', 'overview', 'chat', 5, {}]) t.tapped(no);
  assert.deepEqual(t.pending(), { overview: 1, needs: 1, usage: 1 }, 'a screen\'s name or a word is no panel');
  // A new look counts it again: another screen and back, or back to the page.
  t.open('#chat');
  t.open('#overview');
  t.tapped('needs');
  t.open('#overview', { again: true });
  t.tapped('needs');
  assert.deepEqual(t.pending(), { overview: 3, chat: 1, needs: 3, usage: 1 });
});

test('a send takes what was counted; one that fails is kept for the next', async () => {
  const w = rig();
  assert.equal(await w.t.flush(), false, 'nothing to send');
  assert.deepEqual(w.sent, []);
  w.t.open('#chat', { again: true });
  w.t.tapped('switches');
  assert.equal(await w.t.flush(), true);
  assert.deepEqual(w.sent, [[{ counts: { chat: 1, switches: 1 } }, { last: false }]]);
  assert.deepEqual(w.t.pending(), {});
  assert.equal(await w.t.flush(), false);
  // The last one says so.
  w.t.open('#feed');
  await w.t.flush({ last: true });
  assert.deepEqual(w.sent[1], [{ counts: { feed: 1 } }, { last: true }]);
  // A failure: the counts come back, with what was counted meanwhile.
  for (const fail of [{}, { status: 500 }, { status: 502 }, { name: 'TimeoutError' }]) {
    const f = rig({ fail });
    f.t.open('#chat', { again: true });
    let go;
    f.gate = new Promise(r => { go = r; });
    const sending = f.t.flush();
    f.t.open('#board');
    assert.equal(await f.t.flush(), false, 'one send at a time');
    go();
    assert.equal(await sending, false);
    assert.deepEqual(f.t.pending(), { board: 1, chat: 1 });
    assert.equal(f.t.over(), false);
    f.fail = null;
    f.gate = null;
    assert.equal(await f.t.flush(), true);
    assert.deepEqual(f.sent.at(-1)[0], { counts: { board: 1, chat: 1 } });
  }
});

test('a server that refuses ends the counting for this page', async () => {
  for (const status of [401, 403, 404]) {
    const w = rig({ fail: { status } });
    w.t.open('#chat', { again: true });
    assert.equal(await w.t.flush(), false);
    assert.equal(w.t.over(), true, String(status));
    assert.deepEqual(w.t.pending(), {});
    w.fail = null;
    w.t.open('#board');
    w.t.tapped('needs');
    assert.deepEqual(w.t.pending(), {});
    assert.equal(await w.t.flush(), false);
    assert.equal(w.sent.length, 1);
  }
});

test('nothing counts and nothing is sent while the device check runs', async () => {
  const w = rig();
  w.t.open('#overview', { again: true });
  w.quiet = true;
  w.t.open('#chat');
  w.t.open('#board');
  w.t.tapped('needs');
  assert.equal(await w.t.flush(), false);
  assert.deepEqual([w.t.pending(), w.sent], [{ overview: 1 }, []]);
  w.quiet = false;
  w.t.tapped('needs');
  assert.equal(await w.t.flush(), true);
  assert.deepEqual(w.sent[0][0], { counts: { overview: 1, needs: 1 } });
});

test('a name never goes past what the server takes in one send', async () => {
  const w = rig({ fail: { status: 500 } });
  for (let i = 0; i < SEND_MAX + 20; i++) w.t.open('#chat', { again: true });
  assert.deepEqual(w.t.pending(), { chat: SEND_MAX });
  await w.t.flush();
  w.t.open('#chat', { again: true });
  await w.t.flush();
  assert.deepEqual(w.t.pending(), { chat: SEND_MAX }, 'kept counts and new ones together');
  assert.ok(w.sent.every(([body]) => cleanCounts(body.counts) !== null));
});

test('the page ties it to the address, a tap and the page going away, and sends nothing else', () => {
  const glue = code('orbit/used.js');
  assert.match(glue, /fetch\('\/api\/used', \{ method: 'POST', cache: 'no-store', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(body\), \.\.\.\(last \? \{ keepalive: true \} : \{ signal: AbortSignal\.timeout\(TIMEOUT_MS\) \}\) \}\)/);
  assert.match(glue, /if \(!res\.ok\) throw Object\.assign\(new Error\(`HTTP \$\{res\.status\}`\), \{ status: res\.status \}\);/);
  assert.match(glue, /createTally\(\{ send, quiet: \(\) => !\['idle', 'done'\]\.includes\(run\.get\(\)\.phase\) \}\)/);
  assert.match(glue, /const here = again => \{ if \(shown\(\)\) tally\.open\(window\.location\.hash, \{ again \}\); \};\s*here\(true\);\s*window\.addEventListener\('hashchange', \(\) => here\(false\)\);/);
  assert.match(glue, /document\.addEventListener\('click', e => \{ if \(e\.isTrusted\) for \(const name of \[panelOf\(e\.target\), partOf\(e\.target\)\]\) tally\.tapped\(name\); \}, \{ capture: true, passive: true \}\);/);
  assert.match(glue, /document\.addEventListener\('visibilitychange', \(\) => \{ if \(shown\(\)\) here\(true\); else tally\.flush\(\{ last: true \}\); \}\);/);
  assert.match(glue, /window\.addEventListener\('pagehide', \(\) => \{ tally\.flush\(\{ last: true \}\); \}\);/);
  assert.match(glue, /setInterval\(\(\) => \{ if \(shown\(\)\) tally\.flush\(\); \}, SEND_EVERY_MS\);/);
  assert.match(glue, /if \(started\) return;\s*started = true;/);
  // Of an event it reads only its target's place and whether it was his.
  assert.deepEqual([...new Set(glue.match(/\be\.\w+/g))].sort(), ['e.isTrusted', 'e.target']);
  assert.doesNotMatch(glue, /textContent|innerText|innerHTML|localStorage|sessionStorage|console\.|navigator\.|userAgent/);
  const main = code('orbit/main.jsx');
  assert.match(main, /import \{ watchUsed \} from '\.\/used\.js';/);
  assert.equal(main.match(/watchUsed\(\);/g).length, 1);
});
