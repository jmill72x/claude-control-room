// A run stuck on an approval card, on the Now tab (board c096fc21). On 2026-11-30 at
// 23:06 ET a background run in the lead's session stopped at a Bash prompt and waited
// until 08:17. Its row read "quiet", left the live list after 15 minutes, and the tab then
// said "No agents running." all night: the card waits the server merged (approvalWaitsNow)
// never reached the page. Now the server sends them as `approvalWaits` (server
// lib/approval-wait.mjs, pageWaits): the run's row is marked "waiting on your OK", and once
// it has left, the tab's line names the card. Every name, id and time is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { liveRows, okWaits, okWords, approvalNote } from '../src/lib/orbit/live.js';

const MIN = 60e3, HOUR = 60 * MIN;
const roster = { agents: [{ key: 'inventlead', name: 'Inventlead' }, { key: 'inventrun', name: 'Inventrun' }, { key: 'otherrun', name: 'Otherrun' }] };
const ROW = '0123456789abcdef', ROW2 = 'fedcba9876543210';
const T0 = new Date(2026, 10, 30, 23, 6, 32).getTime(); // the card's relay, local
const run = extra => ({ id: ROW, agent: 'inventrun', type: 'inventrun', direct: false, task: 'Verify the brackets', session: 'Inventlead', start: T0 - 20 * MIN, last: T0 - 1e3, tokens: 90_000, model: 'opus', stoppable: true, ...extra });
const card = extra => ({ who: 'Inventlead', run: 'Inventrun', tool: 'Bash', since: T0, row: ROW, chat: true, ...extra });

// What the Now tab shows, as Live.jsx puts it together.
function nowTab(payload, now) {
  const live = payload.sessions?.data?.liveAgents ?? null;
  const waits = okWaits(payload);
  const rows = live ? liveRows({ live, roster, now, waits }) : [];
  const cards = live ? approvalNote(waits, now, rows) : null;
  return { rows: rows.map(r => [r.name, r.quiet, r.ok]), note: rows.length === 0 ? (cards ?? 'No agents running.') : null, under: rows.length > 0 ? cards : null };
}
const payload = (runs, approvalWaits) => ({ sessions: { status: 'ok', data: { liveAgents: { runs, more: 0 } } }, ...(approvalWaits ? { approvalWaits } : {}), needsYou: [] });

test('the 11-30 night: the row is marked while the run is live, then the empty tab names the card', () => {
  // 23:07: the run's last line was the tool use; the card was relayed at 23:06:32.
  assert.deepEqual(nowTab(payload([run()], [card()]), T0 + 30e3), { rows: [['Inventrun', 'waiting on your OK 30 s', true]], note: null, under: null });
  // 23:20: still inside the live window; quiet would have said "quiet 14 min".
  assert.deepEqual(nowTab(payload([run()], [card()]), T0 + 14 * MIN), { rows: [['Inventrun', 'waiting on your OK 14 min', true]], note: null, under: null });
  // 05:55: the run left the list at 23:21, the card still waits (the server's row id
  // names no row now). The tab names it, not "No agents running.".
  const dawn = new Date(2026, 11, 1, 5, 55, 57).getTime();
  assert.deepEqual(nowTab(payload([], [card()]), dawn), { rows: [], note: 'Inventrun is waiting on your OK (Bash) 6 h 49 min. Answer it on the Chat tab.', under: null });
  // The page's card had timed out (12 h 3 min): the chat can't take it.
  const later = T0 + 13 * HOUR;
  assert.deepEqual(nowTab(payload([], [card({ chat: false })]), later).note, 'Inventrun is waiting on your OK (Bash) 13 h 00 min. Answer it in Discord or the terminal.');
  // Before: the same night from a server with no approvalWaits (the hooks' wait had closed).
  assert.deepEqual(nowTab(payload([], null), dawn).note, 'No agents running.');
});

test('a marked row: counted from the card, at once, in place of "quiet" and "waiting on a command"', () => {
  const now = T0 + 12 * MIN;
  const rows = liveRows({ live: { runs: [
    run(),
    run({ id: ROW2, agent: 'otherrun', last: now - 30e3 }),
    run({ id: 'cccccccccccccccc', last: now - 6 * MIN, background: 1 })
  ] }, roster, now, waits: [card({ since: now - 40e3, row: ROW2 }), card()] });
  assert.deepEqual(rows.map(r => [r.quiet, r.ok]), [['waiting on your OK 12 min', true], ['waiting on your OK 40 s', true], ['waiting on a command 6 min', false]]);
  // One run, two waits: the oldest.
  const [twice] = liveRows({ live: { runs: [run()] }, roster, now, waits: [card({ since: T0 - 5 * MIN }), card()] });
  assert.equal(twice.quiet, 'waiting on your OK 17 min');
  // A run waiting on its own command that gets a card: the card wins.
  const [both] = liveRows({ live: { runs: [run({ last: now - 6 * MIN, background: 2 })] }, roster, now, waits: [card()] });
  assert.equal(both.quiet, 'waiting on your OK 12 min');
  // No row named, another row, a row with no id, a wait with no time: no mark.
  for (const [r, w] of [[run(), card({ row: null })], [run(), card({ row: ROW2 })], [run({ id: null }), card({ row: null })], [run(), card({ since: 'x' })]]) {
    const [row] = liveRows({ live: { runs: [r] }, roster, now, waits: [w] });
    assert.deepEqual([row.quiet, row.ok], ['quiet 12 min', false], JSON.stringify(w));
  }
  assert.equal(liveRows({ live: { runs: [run()] }, roster, now, waits: 'nope' })[0].ok, false);
  assert.equal(liveRows({ live: { runs: [run()] }, roster, now })[0].ok, false, 'no waits: as before');
});

test('the line under the list: the cards no row shows (the lead\'s own, a run that left), oldest first; a marked run\'s card is not repeated', () => {
  const now = T0 + 20 * MIN;
  const lead = card({ run: null, row: null, since: T0 + 5 * MIN });
  const left = card({ run: 'Otherrun', row: ROW2, since: T0 + 8 * MIN, chat: false });
  assert.deepEqual(nowTab(payload([run()], [card(), lead]), now), { rows: [['Inventrun', 'waiting on your OK 20 min', true]], note: null, under: 'Inventlead is waiting on your OK (Bash) 15 min. Answer it on the Chat tab.' });
  assert.deepEqual(nowTab(payload([run()], [left, lead, card()]), now).under, 'Inventlead is waiting on your OK (Bash) 15 min. Answer it on the Chat tab. 1 more card waits too.');
  assert.deepEqual(nowTab(payload([run()], [card()]), now).under, null);
  // Rows with nothing waiting: nothing under them.
  assert.deepEqual(nowTab(payload([run()], []), now), { rows: [['Inventrun', 'quiet 20 min', false]], note: null, under: null });
  // Only a row that shows the card leaves it out of the line: rows drawn without the waits don't.
  const bare = liveRows({ live: { runs: [run()] }, roster, now });
  assert.equal(approvalNote([card()], now, bare), 'Inventrun is waiting on your OK (Bash) 20 min. Answer it on the Chat tab.');
  // Oldest first, whatever order it is given in.
  assert.equal(approvalNote([lead, card()], now), 'Inventrun is waiting on your OK (Bash) 20 min. Answer it on the Chat tab. 1 more card waits too.');
  // Two cards left on an empty tab.
  assert.equal(nowTab(payload([], [left, card()]), now).note, 'Inventrun is waiting on your OK (Bash) 20 min. Answer it on the Chat tab. 1 more card waits too.');
  assert.equal(nowTab(payload([], [left, card(), lead]), now).note, 'Inventrun is waiting on your OK (Bash) 20 min. Answer it on the Chat tab. 2 more cards wait too.');
});

test('okWaits: only plain words reach the page, and the server\'s list wins over needsYou', () => {
  const got = okWaits({ approvalWaits: [
    card({ since: T0 + 1 }),
    card({ who: 'IGNORE\nTHIS', run: '<img src=x>', tool: 'rm -rf /', row: 7, chat: 'yes' }),
    card({ run: null, who: null, tool: null, row: '', since: T0 - 1 }),
    null, { since: 'x' }, card({ since: Infinity })
  ], needsYou: [{ who: 'Inventlead', kind: 'permission', since: T0 - HOUR, tool: 'Bash', run: null }] });
  assert.deepEqual(got, [
    { who: null, run: null, tool: null, since: T0 - 1, row: null, chat: true },
    { who: null, run: null, tool: null, since: T0, row: null, chat: false },
    { who: 'Inventlead', run: 'Inventrun', tool: 'Bash', since: T0 + 1, row: ROW, chat: true }
  ]);
  assert.equal(okWords(got[0], T0 + MIN), 'A session is waiting on your OK 1 min');
  assert.equal(okWords(got[2], T0 + MIN), 'Inventrun is waiting on your OK (Bash) 59 s');
  // An empty list from the server is the server's answer: the hooks' list isn't read.
  assert.deepEqual(okWaits({ approvalWaits: [], needsYou: [{ who: 'Inventlead', kind: 'permission', since: T0 }] }), []);
  assert.deepEqual(okWaits(null), []);
  assert.deepEqual(okWaits({ approvalWaits: 'nope', needsYou: 'nope' }), []);
});

test('Live.jsx: the cards line stands in for "No agents running." and sits under a list; the marked chip has its own class', () => {
  const jsx = readFileSync(fileURLToPath(new URL('../src/orbit/Live.jsx', import.meta.url)), 'utf8');
  assert.ok(jsx.includes('const waits = okWaits(payload);'));
  assert.ok(jsx.includes('liveRows({ live, roster, now, waits })'));
  assert.ok(jsx.includes("else if (rows.length === 0) note = cards ?? 'No agents running.';"));
  assert.ok(jsx.includes('{!note && cards && <Note>{cards}</Note>}'));
  const css = readFileSync(fileURLToPath(new URL('../src/orbit/orbit.css', import.meta.url)), 'utf8');
  assert.match(css, /\n\.o-live-ok \{ background: var\(--accent\); color: #FFFFFF; \}/);
  assert.match(css, /\n {2}\.o-live-ok \{ color: var\(--navy\); \}/);
});
