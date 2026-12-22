// What the approvals notice at each start compares itself with (board 30c7d80c): the file
// data/chat/approvals-mode.json, `{ mode, told }`. `mode` is the last start's configured
// mode, as before. `told` is what the last notice that went out said: the configured mode,
// the mode in force (off while the kill file is there), whose rules, and what hidden
// characters do. A start that would say exactly the same again is `unchanged`: with Discord
// switched off its notice stays in the Feed, and any other goes to the devices too. A file
// from before `told`, one that can't be read, or any difference is a change, and `told` moves
// on only once a notice was sent, so one that reached nobody is news again at the next start.
const FIELDS = ['mode', 'server', 'rules', 'hidden'];

export const modeNow = approvals => ({ mode: approvals.configured, server: approvals.serverMode(), rules: approvals.rules, hidden: approvals.hidden });

export function readModeNote(raw) {
  let o = null;
  try { o = JSON.parse(raw); } catch { o = null; }
  const told = o?.told;
  return {
    mode: o?.mode ?? null,
    told: told !== null && typeof told === 'object' && FIELDS.every(f => typeof told[f] === 'string') ? Object.fromEntries(FIELDS.map(f => [f, told[f]])) : null
  };
}

export const modeUnchanged = (told, now) => told !== null && FIELDS.every(f => typeof now[f] === 'string' && told[f] === now[f]);
