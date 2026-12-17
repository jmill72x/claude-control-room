// Which transcript call a permission card is, by what it asks to run (board 71bdc8ad).
//
// The card watch (lib/card-watch.mjs) and the sessions pass (lib/answered-elsewhere.mjs)
// used to tie a card to a call by its tool's name and the time alone. On 2026-12-17 that
// closed a live card 7 s after it opened (uhwpj, board e7427be1): Claude Code wrote the
// lead's own call line to his transcript some 25 s after the line's own time (a call
// asked by a settings ask rule: seen 3 to 25+ s late on 12-16 and 12-17, while calls asked
// any other way were written at once), and in that gap a subagent's Bash call, written
// and answered just after the relay, was the only Bash call the watch could see. It read
// as the card's call answered, and the card closed while the prompt still waited.
//
// So for a Bash card, a call is the card's only when its command is the card's: the
// command's fold (lib/exact-commands.mjs, foldWhitespace: the relay's own, each run of
// spaces to one) equals the card's command, from the exact-command hook's report when the
// card has one, or else from the relayed preview. That is the comparison the exact-command
// match already rests on (checked against Claude Code's relay in the 11-13 scratch test),
// so it is the one the cards can trust. Other tools keep the name-and-time rule: their
// previews were never checked against their transcript input, and a rule that matched
// nothing there would take away their fast close without a word.
//
// Only a short hash of the folded command is kept (`key`), never the command: the parser
// keeps it on the open calls it hands on (lib/parse-transcript.mjs, openTools), and the
// watch on each call it follows.
import { createHash } from 'node:crypto';
import { foldWhitespace } from './exact-commands.mjs';

// The tool whose cards are matched by input.
export const MATCH_TOOL = 'Bash';

// The key of a command's text: hex, of its fold.
export const commandKey = text => createHash('sha256').update(foldWhitespace(text)).digest('hex').slice(0, 32);

// A transcript call's key: for a Bash call with a command, its command's key; else null
// (another tool, or a call with no command to compare).
export function callKey(name, input) {
  if (name !== MATCH_TOOL || input === null || typeof input !== 'object' || Array.isArray(input)) return null;
  return typeof input.command === 'string' ? commandKey(input.command) : null;
}

// Whether a call (its `key`, null or missing when it has none) can be the card's. A card's
// `match` (lib/chat-store.mjs, closablePermissions) is undefined for a tool that is not
// matched by input (any call of its tool can be its), null for a Bash card whose command
// is not known in full (a preview elided, masked or cut, with no exact report: no call
// can be shown to be its), or the key its call must have.
export function callIsCards(match, key) {
  if (match === undefined) return true;
  return typeof match === 'string' && key === match;
}
