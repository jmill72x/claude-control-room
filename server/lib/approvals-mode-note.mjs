// The approvals notice at each start, and what it compares itself with (board 30c7d80c): the
// file data/chat/approvals-mode.json, `{ mode, told }`. `mode` is the last start's configured
// mode. `told` is what the last notice that went out said: the configured mode, the mode in
// force (off while the kill file is there), whose rules, what hidden characters do, and a
// hash of the page's own allowlist (`lists`). A start that would say exactly the same again is
// `unchanged`: with Discord switched off its notice stays in the Feed, and any other goes to
// the devices too. A file from before `told` or one of its fields, one that can't be read, or
// any difference is a change (one from before `lists` keeps the rest, so what was last told
// still counts: Ultron's 12-21 L3 on §142), and `told` moves on only once a notice was sent, so one that
// reached nobody is news again at the next start.
import { createHash } from 'node:crypto';

const FIELDS = ['mode', 'server', 'rules', 'hidden', 'lists'];

// What the guarded rules may allow (config's Bash mode and commands, write folders, protected
// places and patterns), as one short hash: a wider list is a change worth telling, and the
// notice is the only word of it (Ultron's 12-21 L3). In parity with the relay none of them is
// applied (lib/approvals.mjs), so a change there says nothing. The order of a list is no
// change.
const LISTS = ['bashCommands', 'writeFolders', 'writeProtected', 'patterns'];
export function listsHash(rules, settings) {
  if (rules === 'parity') return 'parity';
  const parts = [settings?.bash ?? null, ...LISTS.map(k => [...(settings?.[k] ?? [])].sort())];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 16);
}

export const modeNow = (approvals, settings) => ({ mode: approvals.configured, server: approvals.serverMode(), rules: approvals.rules, hidden: approvals.hidden, lists: listsHash(approvals.rules, settings) });

export function readModeNote(raw) {
  let o = null;
  try { o = JSON.parse(raw); } catch { o = null; }
  const told = o?.told;
  const has = f => typeof told[f] === 'string';
  return {
    mode: o?.mode ?? null,
    told: told !== null && typeof told === 'object' && FIELDS.every(f => has(f) || f === 'lists') ? Object.fromEntries(FIELDS.map(f => [f, has(f) ? told[f] : null])) : null
  };
}

export const modeUnchanged = (told, now) => told !== null && FIELDS.every(f => typeof now[f] === 'string' && told[f] === now[f]);

// The notice itself, once a start: with approvals on, with a mode other than the last start's
// (off included), and while the last notice that reached anyone named another mode: approvals
// switched off with a notice that reached nobody was never told again before (Ultron's 12-21
// L1), since by the next start "off" was the last mode. `read` and `write` are the file's,
// and `tell(event)` sends (lib/chat-events.mjs) and answers `{ sent }`. The start never waits
// for this (server.mjs; his L2): a poster that hangs held the sockets shut, and five minutes
// of that reads as "Jarvis is offline". It never rejects.
export async function tellApprovalsMode({ approvals, settings, read, write, tell, log = console.error }) {
  try {
    const { mode: lastMode, told } = readModeNote(await read().catch(() => null));
    const says = modeNow(approvals, settings);
    let said = told;
    if (says.mode !== 'off' || (lastMode !== null && lastMode !== says.mode) || (told !== null && told.mode !== says.mode)) {
      const unchanged = modeUnchanged(told, says);
      const notice = await tell({
        kind: 'approvals-mode', unchanged, mode: says.server, previous: lastMode === says.mode && told !== null ? told.mode : lastMode, rules: says.rules, hidden: says.hidden,
        lists: told !== null && says.rules !== 'parity' && told.rules === says.rules && told.lists !== null && told.lists !== says.lists
      });
      if (notice?.sent === true && !unchanged) said = says;
    }
    if (lastMode !== says.mode || said !== told) await write(JSON.stringify({ mode: says.mode, ...(said ? { told: said } : {}) }));
  } catch (err) {
    log(`chat: could not note the approvals mode (${err?.code ?? err?.name ?? 'error'})`);
  }
}
