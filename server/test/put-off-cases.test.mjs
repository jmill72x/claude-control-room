// When a question put off is out of the list, as one table (fixtures/put-off-cases.json) that
// the lead's morning brief runs over its own copy of these rules (its repo, jarvis/status.py,
// put_off_holds). A change to a rule here changes the table, in both repos: without that the
// brief lists what this server hides, or the other way round. Everything in it is invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createPutOff, MAX_DAYS, BACK_HOUR } from '../lib/put-off.mjs';
import { questionPrint } from '../lib/answers.mjs';
import { READ_MAX_BYTES } from '../lib/sent-store.mjs';

const TABLE = JSON.parse(await readFile(new URL('./fixtures/put-off-cases.json', import.meta.url), 'utf8'));

test('the cases shared with the lead\'s brief', async () => {
  for (const c of TABLE.cases) {
    const t = { ...TABLE.item, ...c.item }, e = { ...TABLE.entry, ...c.entry };
    const p = createPutOff({ store: { read: async () => ({ [t.id]: e }) }, board: null, log: () => {} });
    await p.load();
    assert.equal(p.holds(t, new Date(c.now).getTime()), c.holds, c.name);
  }
  for (const p of TABLE.prints) assert.equal(questionPrint(p.item), p.print);
});

test('an entry is written with the keys the brief takes, and no others', async () => {
  let kept = null;
  const at = new Date('2026-05-06T09:00').getTime();
  const p = createPutOff({ store: { read: async () => ({}), write: async v => { kept = v; } }, board: async () => ({ todos: [TABLE.item] }), now: () => at });
  await p.load();
  await p.set({ item: TABLE.item.id, shown: questionPrint(TABLE.item), until: TABLE.entry.until }, TABLE.entry.device);
  assert.deepEqual(kept, { [TABLE.item.id]: { ...TABLE.entry, at } });
  assert.deepEqual({ days: MAX_DAYS, back_hour: BACK_HOUR, max_bytes: READ_MAX_BYTES, keys: Object.keys(kept[TABLE.item.id]) }, TABLE.rules);
});
