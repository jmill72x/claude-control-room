// The mod's acked suffix and its read-only To-dos tab (boards 3d59b66b and 2228df3c).
// The mod's own tests (mod/tests/*.test.ts) run only inside Claude Code's mod harness;
// model.js imports nothing and view.js only model.js, and the pane's tree is built from
// whatever element constructors it is handed, so both are checked here with plain ones.
// Every name, job and to-do is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAcked, cronSummary, cronList, boardLocked, summaryText, LOCKED_NOTE, LOCKED_SAVE } from '../../mod/hooks/model.js';
import { paneTree } from '../../mod/hooks/view.js';
import { BOARD_REFUSALS, ACK_NO_TOKEN_ERROR } from '../lib/board-token.mjs';
import { decoratePayload } from '../lib/acks.mjs';

const NOW = new Date(2026, 11, 5, 12, 0).getTime();
const HOUR = 3600e3;
const env = (data, extra = {}) => ({ status: 'ok', data, error: null, fetchedAt: NOW - 60e3, ...extra });
const ACK = { key: 'cron:launchd:net.example.nightly', kind: 'cron', by: 'owner', at: NOW - HOUR, until: NOW + 24 * HOUR, note: 'seen', since: NOW - 2 * HOUR, renewals: 0 };
const crons = [
  { name: 'nightly', label: 'net.example.nightly', schedule: 'Every day, 02:00', nextRunAt: NOW + 10 * HOUR, ok: false, state: 'failed', last: 'Failed · 1' },
  { name: 'hourly', label: 'net.example.hourly', schedule: 'Every hour', nextRunAt: NOW + HOUR, ok: false, state: 'failed', last: 'Failed · 2' },
  { name: 'weekly', label: 'net.example.weekly', schedule: 'Sundays, 04:00', nextRunAt: NOW + 90 * HOUR, ok: true, state: 'ok', last: 'OK' }
];
const TODOS = [
  { id: 't1', text: 'Fix the gate latch', lane: 'idea', tag: 'Garden', priority: 'P2', due: '2026-12-09' },
  { id: 't2', text: 'Order the hinges', lane: 'doing', tag: 'Garden', priority: 'P1' }
];
const payloadOf = (over = {}) => ({
  usage: env({ limits: [] }), sessions: env({ projects: [], unavailableRoots: [], unreadablePaths: [] }),
  crons: env(crons), ingestCrons: env([]), plan: env({ tier: 'Max' }), accountCredits: env(null, { status: 'unavailable' }),
  ingestProjects: env(null, { status: 'unavailable' }), ingestCredits: env(null, { status: 'unavailable' }),
  config: env({ warnThreshold: 85, showAlertBanner: true }), alerts: [], serverTime: NOW, ...over
});

// Plain element constructors: each answers { type, props }, and the tree is searched as a
// test of the real pane searches it (by key; a line's text is every Text under it).
const make = type => props => ({ type, props: props ?? {} });
const el = { Box: make('Box'), Text: make('Text'), Button: make('Button'), Input: make('Input'), Select: make('Select'), Spacer: make('Spacer') };
const kids = node => (Array.isArray(node?.props?.children) ? node.props.children : node?.props?.children === undefined ? [] : [node.props.children]);
const walk = (node, fn) => { if (node === null || typeof node !== 'object') return; fn(node); for (const k of kids(node)) walk(k, fn); };
const find = (tree, key) => { let hit; walk(tree, n => { if (hit === undefined && n.props?.key === key) hit = n; }); return hit; };
const keysOf = tree => { const out = []; walk(tree, n => { if (typeof n.props?.key === 'string') out.push(n.props.key); }); return out; };
const textOf = node => { const out = []; walk(node, n => { for (const k of kids(n)) if (typeof k === 'string') out.push(k); if (n.type === 'Button' && typeof n.props.label === 'string') out.push(n.props.label); }); return out.join(' '); };
const stOf = (over = {}) => ({
  tab: 'todos', groupBy: 'stage', selected: null, confirmDelete: null, editing: null, editingDue: null, dueDraft: null, newTag: '__none__', newText: '', newDue: '',
  showDone: false, payload: payloadOf(), fetchedAt: NOW - 60e3, payloadError: null, todos: TODOS, todosError: null, todosLocked: false, saving: false, ...over
});
const act = new Proxy({}, { get: () => () => {} });
const pane = (st, ctx = {}) => paneTree(el, st, act, { now: NOW, columns: 60, surface: 'terminal', ...ctx });

// ---- 3d59b66b: an acknowledged failure says "acked" ----

test('a job with an ack on its row is acked; anything else is not', () => {
  assert.equal(isAcked({ ...crons[0], ack: ACK }), true);
  for (const ack of [undefined, null, false, true, 'yes', 7, []]) assert.equal(isAcked({ ...crons[0], ack }), false, String(ack));
  assert.equal(isAcked(null), false);
});

test('the crons summary counts the acknowledged among the failing, and says nothing of them when none is', () => {
  assert.equal(cronSummary(crons), '2 failing · 3 scheduled');
  assert.equal(cronSummary([{ ...crons[0], ack: ACK }, crons[1], crons[2]]), '2 failing (1 acked) · 3 scheduled');
  assert.equal(cronSummary([{ ...crons[0], ack: ACK }, { ...crons[1], ack: ACK }, crons[2]]), '2 failing (2 acked) · 3 scheduled');
  // An ack left on a job that runs clean again is not counted: only a failing one is "acked".
  assert.equal(cronSummary([crons[0], crons[1], { ...crons[2], ack: ACK }]), '2 failing · 3 scheduled');
  assert.equal(cronSummary([{ ...crons[0], ack: ACK }, { name: 'elsewhere', schedule: 'x', nextRunAt: null }]), '1 failing (1 acked) · 2 scheduled · 1 unknown');
});

test('the pane: an acked job keeps its red row and its failure words, with "acked" after them; the summary line counts it', () => {
  const st = stOf({ tab: 'projects', payload: payloadOf({ crons: env([{ ...crons[0], ack: ACK }, crons[1], crons[2]]) }) });
  const tree = pane(st);
  assert.equal(textOf(find(tree, 'crons-summary')).includes('2 failing (1 acked) · 3 scheduled'), true, textOf(find(tree, 'crons-summary')));
  // Failing first, in the order the list gives them (the sooner next run first).
  const rows = cronList(st.payload).map((c, i) => [c.name, textOf(find(tree, `cron-${i}`))]);
  const row = name => rows.find(r => r[0] === name)[1];
  assert.ok(row('nightly').includes('Failed · 1 · acked'), row('nightly'));
  assert.ok(row('hourly').includes('Failed · 2') && !row('hourly').includes('acked'), row('hourly'));
  assert.ok(!row('weekly').includes('acked'));
  // Still drawn as a failure: its mark and word are the error colour.
  const idx = cronList(st.payload).findIndex(c => c.name === 'nightly');
  const colours = [];
  walk(find(tree, `cron-${idx}`), n => { if (n.type === 'Text' && n.props.color) colours.push(n.props.color); });
  assert.deepEqual([...new Set(colours)], ['error']);
});

test('the pane reads the ack exactly as the server puts it on the row', () => {
  const raw = payloadOf();
  const decorated = decoratePayload(raw, [{ key: ACK.key, kind: 'cron', text: 'nightly failed', ack: ACK }], {});
  assert.equal(isAcked(decorated.crons.data.find(c => c.name === 'nightly')), true);
  assert.equal(cronSummary(cronList(decorated)), '2 failing (1 acked) · 3 scheduled');
  assert.equal(cronSummary(cronList(raw)), '2 failing · 3 scheduled');
});

test('the text summary names an acked failing job as acked', () => {
  const said = p => summaryText({ payload: p, todos: TODOS, now: NOW, url: 'http://127.0.0.1:1' }).split('\n').find(l => l.startsWith('- **Crons**'));
  assert.equal(said(payloadOf()), '- **Crons** 2 of 3 failing: hourly, nightly');
  assert.equal(said(payloadOf({ crons: env([{ ...crons[0], ack: ACK }, crons[1], crons[2]]) })), '- **Crons** 2 of 3 failing: hourly, nightly (acked)');
});

// ---- 2228df3c: with the board's write token on, the To-dos tab is read-only ----

test('boardLocked: on or broken is locked, off is open, and no word is not known', () => {
  const health = state => payloadOf({ health: env({ jobs: null, services: [], ...(state === undefined ? {} : { boardToken: { state } }) }) });
  assert.equal(boardLocked(health('on')), true);
  assert.equal(boardLocked(health('broken')), true);
  assert.equal(boardLocked(health('off')), false);
  for (const odd of [undefined, 'other', null, 7, true]) assert.equal(boardLocked(health(odd)), null, String(odd));
  assert.equal(boardLocked(payloadOf()), null, 'no health panel');
  assert.equal(boardLocked(null), null);
  assert.equal(boardLocked(payloadOf({ health: env(null, { status: 'unavailable' }) })), null);
});

test('the To-dos tab while locked: the list and a note, and nothing that would write (no actions, no edit fields, no add form)', () => {
  const open = pane(stOf({ selected: 't1' }));
  for (const key of ['actions-t1', 'prio-t1', 'stage-t1', 'work-t1', 'edit-t1', 'delete-t1', 'new-todo', 'new-due', 'new-tag']) assert.ok(find(open, key), `open: ${key}`);
  assert.equal(find(open, 'todos-locked'), undefined);
  const locked = pane(stOf({ selected: 't1', todosLocked: true, editing: 't1', editingDue: 't2' }));
  assert.equal(textOf(find(locked, 'todos-locked')), LOCKED_NOTE);
  const keys = keysOf(locked);
  for (const key of ['item-t1', 'item-t2', 'todo-t1', 'todo-t2', 'due-chip-t1', 'group-stage', 'group-tag']) assert.ok(keys.includes(key), `locked keeps ${key}`);
  // (`due-chip-<id>` is the date shown on a row, not a button.)
  const writes = keys.filter(k => !k.startsWith('due-chip-') && /^(actions|prio|stage|work|edit|due|clear-due|delete|confirm-delete|keep|edit-input|due-input)-|^new-/.test(k));
  assert.deepEqual(writes, [], 'nothing that writes is drawn');
  assert.equal(textOf(find(locked, 'add-hint')), 'Add to-dos on the web dashboard while the board\'s write token is on.');
  assert.ok(textOf(find(locked, 'item-t1')).includes('Fix the gate latch'));
  // Only `true` locks: a pane from before the flag, or one not told, draws as it always did.
  for (const flag of [false, undefined, null, 'yes', 1]) assert.ok(find(pane(stOf({ selected: 't1', todosLocked: flag })), 'actions-t1'), String(flag));
  // On mobile too (no typing there anyway): no actions, and the locked hint, not the mobile one.
  const mobile = pane(stOf({ selected: 't1', todosLocked: true }), { surface: 'mobile' });
  assert.equal(find(mobile, 'actions-t1'), undefined);
  assert.equal(textOf(find(mobile, 'add-hint')), 'Add to-dos on the web dashboard while the board\'s write token is on.');
});

test('a refused write\'s message is shown beside the note, and both are fixed words with no token in them', () => {
  const tree = pane(stOf({ todosLocked: true, todosError: LOCKED_SAVE }));
  assert.equal(textOf(find(tree, 'todos-error')), LOCKED_SAVE);
  assert.equal(textOf(find(tree, 'todos-locked')), LOCKED_NOTE);
  for (const words of [LOCKED_NOTE, LOCKED_SAVE]) assert.match(words, /write token is on/);
});

// register.js owns the mods API calls and can't run here: its two steps are read from the source.
test('register.js: a refusal that names the write token locks the tab and says the fixed words; each dashboard reading sets or lifts the lock', async () => {
  const src = (await readFile(new URL('../../mod/hooks/register.js', import.meta.url), 'utf8')).split('\n').filter(l => !l.trim().startsWith('//')).join('\n');
  assert.match(src, /if \(\(res\.status === 403 \|\| res\.status === 503\) && \/write token\/\.test\(detail\)\) \{\s*st\.todosLocked = true\s*st\.todosError = LOCKED_SAVE\s*return\s*\}/);
  assert.match(src, /const lock = boardLocked\(st\.payload\)\s*if \(lock !== null\) st\.todosLocked = lock/);
  assert.match(src, /todosLocked: false,/);
  // The test it keys on is true of every refusal the token's check gives, and of no other answer's words here.
  for (const error of [BOARD_REFUSALS.none.error, BOARD_REFUSALS.wrong.error, BOARD_REFUSALS.broken.error, ACK_NO_TOKEN_ERROR]) assert.match(error, /write token/, error);
  for (const other of ['cross-origin requests are not allowed', 'invalid JSON', 'this page is out of date: reload it before editing the board', 'body exceeds 1048576 bytes']) assert.ok(!/write token/.test(other), other);
});
