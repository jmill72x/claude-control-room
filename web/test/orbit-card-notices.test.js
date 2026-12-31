// An approval's notification leaves this device once its cards are over (src/lib/orbit/card-notices.js,
// src/orbit/cardNotices.js). Every card is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { cardsOf, clearOver, oneAtATime, SOON_MS } from '../src/lib/orbit/card-notices.js';
import { ASK_MAX, CARDS_MAX, PLAIN, PLAIN_TAG, cardHash, cardTag } from '../../server/lib/card-notices.mjs';
import { landingTag } from '../../server/lib/landing-push.mjs';

const src = f => readFileSync(new URL(`../src/orbit/${f}`, import.meta.url), 'utf8');
const [a, b, c] = ['card:abcde:1', 'card:fghij:2', 'card:klmno:3'];
const H = Object.fromEntries(Object.entries({ a, b, c }).map(([k, v]) => [k, cardHash(v)]));

async function look(tags, answer) {
  const gone = [], asked = [];
  const list = async () => tags.map((tag, i) => ({ tag, close: () => gone.push(i) }));
  const n = await clearOver({ list, ask: async cards => { asked.push(cards); return typeof answer === 'function' ? answer(cards) : answer; } });
  assert.equal(n, gone.length);
  return { gone, asked };
}

test('the server\'s own tags are read back to the cards they name, and no other notification is one', () => {
  assert.deepEqual(cardsOf(cardTag([a])), [H.a]);
  assert.deepEqual(cardsOf(cardTag([a, b])), [H.a, H.b].sort());
  assert.equal(cardsOf(cardTag(Array.from({ length: CARDS_MAX }, (_, i) => `card:x${i}:1`))).length, CARDS_MAX);
  assert.deepEqual(cardsOf(PLAIN_TAG), [PLAIN]);
  for (const t of ['jos-chat', 'jos-local', 'jos-question', 'jos-bell-0123456789abcdef', '', undefined, null, `${cardTag([a])}\n`, 'jos-approval-', [PLAIN_TAG], [cardTag([a])]]) assert.equal(cardsOf(t), null, String(t));
});

test('a landing list\'s notification is asked about by the one hash in its tag, and goes beside the cards\' once it is over', async () => {
  const tag = landingTag('m_abc123def'), hash = tag.slice(-16);
  assert.deepEqual(cardsOf(tag), [hash]);
  for (const t of ['jos-landings-', `${tag}0`, `${tag}\n`, `${tag}-${hash}`, [tag]]) assert.equal(cardsOf(t), null, String(t));
  const tags = [tag, cardTag([a]), 'jos-chat'];
  assert.deepEqual(await look(tags, { over: [hash] }), { gone: [0], asked: [[hash, H.a]] });
  assert.deepEqual((await look(tags, { over: [H.a] })).gone, [1]);
  assert.deepEqual((await look(tags, { over: [] })).gone, []);
});

test('what is over goes, every notification of it, and what still waits stays, whatever it stands beside', async () => {
  const tags = [cardTag([a]), 'jos-chat', cardTag([b]), cardTag([a]), cardTag([a, b]), PLAIN_TAG];
  const r = await look(tags, { over: [H.a] });
  assert.deepEqual(r.gone, [0, 3], 'the card\'s own and its reminder; not the one that also tells of the other');
  assert.deepEqual(r.asked, [[H.a, H.b, PLAIN].filter((x, i, l) => l.indexOf(x) === i)]);
  assert.deepEqual((await look(tags, { over: [H.a, H.b] })).gone, [0, 2, 3, 4]);
  assert.deepEqual((await look(tags, { over: [PLAIN] })).gone, [5]);
  assert.deepEqual((await look(tags, { over: [H.c] })).gone, []);
});

test('no answer, or one that is no list, clears nothing; with no approval there, nothing is asked', async () => {
  for (const odd of [null, undefined, {}, { over: null }, { over: H.a }, { over: 5 }, { error: 'x' }]) assert.deepEqual((await look([cardTag([a])], odd)).gone, [], JSON.stringify(odd));
  await assert.rejects(look([cardTag([a])], () => { throw new Error('offline'); }));
  assert.deepEqual(await look(['jos-chat', undefined], { over: [H.a] }), { gone: [], asked: [] });
});

test('more than the server takes at once: the rest are not asked about, and so stay', async () => {
  const ids = Array.from({ length: ASK_MAX + 3 }, (_, i) => `card:x${i}:1`);
  const r = await look(ids.map(id => cardTag([id])), cards => ({ over: cards }));
  assert.equal(r.asked[0].length, ASK_MAX);
  assert.equal(r.gone.length, ASK_MAX);
});

test('one look at a time, one more after it for those asked for meanwhile, and a failed one stops nothing', async () => {
  let n = 0, open = [];
  const run = oneAtATime(() => { n++; return new Promise((ok, no) => open.push({ ok, no })); });
  const first = run(); run(); run();
  assert.equal(n, 1);
  open.shift().no(new Error('offline'));
  await new Promise(r => setTimeout(r));
  assert.equal(n, 2);
  open.shift().ok();
  await first;
  assert.equal(n, 2);
  run();
  assert.equal(n, 3);
});

test('the page looks as it opens, as it comes and goes, now and then while it is seen, and after a card ended on it', () => {
  const js = src('cardNotices.js').replace(/^\s*\/\/.*$/gm, '');
  assert.match(js, /started = true;\s*look\(\);\s*document\.addEventListener\('visibilitychange', look\);\s*setInterval\(\(\) => \{ if \(document\.visibilityState === 'visible'\) look\(\); \}, LOOK_MS\);/);
  assert.match(js, /for \(const ms of SOON_MS\) setTimeout\(look, ms\);/);
  assert.deepEqual(SOON_MS, [1000, 4000, 12000]);
  assert.match(js, /return res\.ok \? res\.json\(\) : null;/);
  assert.match(src('main.jsx'), /registerWorker\(\);\nresync\(\);\n[^\n]*\nwatchCardNotices\(\);/);
  assert.match(src('useChat.js'), /addEventListener\('permission-closed', e => \{ const p = parse\(e\); if \(p\) cardEnded\(\);/);
});

test('buttons that come at once where something else was wait first, by the approval card\'s own helper', () => {
  const settled = src('useSettled.js');
  assert.match(settled, /const fresh = useHeld\(shape, SETTLE_MS\);\s*const \{ row, held, free \} = usePlace\(SETTLE_MS\);\s*return \{ row, held: fresh \|\| held, free: useCallback\(\(\) => !fresh && free\(\), \[fresh, free\]\) \};/);
  assert.match(settled, /import \{ SETTLE_MS \} from '\.\.\/lib\/orbit\/home-card\.js';/, 'as long as the card on the Overview');
  // Above Needs you: every button of both lines, and Leave off is new where Turn off stood.
  const letIn = src('LetIn.jsx').slice(src('LetIn.jsx').indexOf('export function NightLine'));
  assert.equal(letIn.split('<button').length - 1, 3);
  assert.equal(letIn.match(/disabled=\{busy( !== null)? \|\| still\.held\} onClick=\{\(\) => \{ if \(still\.free\(\)\) (off|on)\(\); \}\}/g).length, 3);
  assert.equal(letIn.split('className="o-night-btns" ref={still.row}').length - 1, 2);
  assert.match(letIn, /useSettled\(`\$\{line\?\.stop \?\? ''\} \$\{line\?\.back === true\}`\)/);
  // Under an edit clash: each field's three.
  const edit = src('EditText.jsx');
  const one = edit.slice(edit.indexOf('function ClashOne'), edit.indexOf('// What both changed: what'));
  assert.equal(one.split('<button').length - 1, 3);
  assert.equal(one.match(/disabled=\{still\.held\} onClick=\{say\('(both|mine|theirs)'\)\}/g).length, 3);
  assert.match(one, /const say = how => \(\) => \{ if \(still\.free\(\)\) setDraft\(/);
  assert.match(one, /ref=\{still\.row\}/);
  // Where a part can't be drawn: all of them, by the time alone.
  const net = src('Net.jsx');
  assert.equal(net.split('<button').length - 1, 1, 'none but the one that waits');
  assert.match(net, /const held = useHeld\('', SETTLE_MS\);\s*return <button type="button" \{\.\.\.rest\} disabled=\{held\} onClick=\{\(\) => \{ if \(!held\) onClick\(\); \}\} \/>;/);
  assert.equal(net.split('<Late ').length - 1, 5);
  assert.doesNotMatch(net.replace(/^\s*\/\/.*$/gm, ''), /usePlace|useSettled/);
});
