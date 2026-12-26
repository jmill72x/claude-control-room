// The chat's events in words, for the service log and the pushed alerts (moved out
// of server.mjs on 2026-11-11 so the path is tested: test/chat-events.test.mjs).
//
// Every event is one log line, `chat: <words>`. The kinds in ALERTED_KINDS also push:
// #pepper gets the same words, ntfy only CHAT_NTFY_TITLE in fixed words, since ntfy
// shows on a lock screen (Ultron's L10) and carries no alert's own text (board 704e981b). A verdict from the page (Deny or Allow) is one of them, and
// its words name the device that tapped and the tool (Ultron's 11-10 condition 4,
// board e8d3ef26).
//
// One event can never make two lines (Ultron, same item): a device name is cleaned
// when it pairs (chat-devices.mjs, cleanName), but a name read back from
// devices.json, a tool name from the channel (capField keeps its line breaks) or any
// other field is not, so the whole line goes through `oneLine` last. A line break,
// another control character or a direction or invisible character becomes a visible
// ⟦U+XXXX⟧, a tab a space, and a line longer than LINE_MAX code points is cut with
// a marker. Built with code points, never typed escapes (a typed one has turned into
// the real character in this repo before).

import { createAlertLimiter } from './chat-alert-limit.mjs';
import { createAckNtfyBudget } from './ack-notice-limit.mjs';
import { isHiddenCodePoint } from './hidden-chars.mjs';
import { NTFY } from './ntfy-note.mjs';

export const LINE_MAX = 600;
// ntfy's title (lib/ntfy-note.mjs): "Chat security event: details are in the Control Room."
export const CHAT_NTFY_TITLE = NTFY.chat;

// The one-line set from lib/hidden-chars.mjs (no `card`): controls, separators and the
// invisible and direction characters. Tab becomes a space before the check. The cap is
// on what the line shows, in code points, markers included (Ultron's 11-12 low: a
// marker is 8 or 9 of them, so 600 hidden characters made a line of about 5,000). A
// marker is never split: the cut comes before one that doesn't fit, and says how many
// of the input's characters were left out. `more` is how many the caller cut off before
// it (lib/page-error.mjs cuts a huge error first): they are counted into the cut, and
// said even when the rest fits.
export function oneLine(s, max = LINE_MAX, more = 0) {
  const chars = [...String(s ?? '')];
  let out = '';
  let used = 0;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i].codePointAt(0);
    const piece = c === 0x09 ? ' ' : isHiddenCodePoint(c) ? `⟦U+${c.toString(16).toUpperCase().padStart(4, '0')}⟧` : chars[i];
    const size = piece === chars[i] || piece === ' ' ? 1 : [...piece].length;
    if (used + size > max) return `${out} ⋯ ${chars.length - i + more} more cut`;
    out += piece;
    used += size;
  }
  return more > 0 ? `${out} ⋯ ${more} more cut` : out;
}

// The kinds that push as well as log.
export const ALERTED_KINDS = Object.freeze(['client-refused', 'client-replaced', 'channel-silent', 'paired', 'revoked', 'pairing-failed', 'verdict', 'pairing-started', 'push-forbidden',
  'approver-changed', 'devices-forgotten', 'approvals-mode', 'approvals-relay', 'approvals-test-channel', 'approvals-kill', 'approvals-lockout', 'approvals-too-fast', 'approvals-anonymous', 'approvals-burst', 'approvals-flood', 'approvals-exact-conflict', 'approvals-fold-drift',
  // Shortcut keys (lib/shortcut-keys.mjs, lib/shortcut-routes.mjs): a key can send as the owner, so its whole life is reported.
  'shortcut-code-made', 'shortcut-paired', 'shortcut-revoked', 'shortcut-pairing-failed', 'shortcut-new-address', 'shortcut-refused', 'shortcut-over-limit', 'shortcut-pair-refused', 'shortcut-expired',
  // Stops and the Face ID behind them (lib/agent-stop.mjs, lib/stepup.mjs): a stop ends work, and a passkey is what lets one through.
  'stop-asked', 'passkey-pending', 'passkey-added', 'passkey-failed',
  // A tap on a heal card (lib/heal-routes.mjs): it runs a job or silences an alert, so it is reported like a verdict.
  'heal-tap', 'heal-tap-refused',
  // Restart Jarvis with Face ID (lib/jarvis-recover.mjs): it restarts the lead, so the ask, its result and a refused one are reported.
  'recover-asked', 'recover-done', 'recover-refused',
  // A release from the page (lib/release-routes.mjs): a refused one, as a refused restart is. Its end has a push of its own.
  'release-refused',
  // The admin socket (lib/machine-asks.mjs, board 14c24c04): any process of this user can reach it, so what it asks an
  // approver's Face ID for, and what it is refused outright, are reported (each at most once per 10 minutes, lib/chat-alert-limit.mjs).
  // An ask's end is a log line: what was done alerts itself.
  'machine-ask', 'machine-refused']);

// What an ask is for, in words (lib/machine-asks.mjs): the admin socket's, and those a
// paired device's page opens (a passkey once a holder exists, the last holder's revoke).
export function machineAskWords(event) {
  const device = event?.device?.name ?? 'a device';
  if (event?.what === 'approver-on') return `let ${device} allow permissions`;
  if (event?.what === 'shortcut-code') return `make the code for a new Shortcut key (${event.name || 'unnamed'})`;
  if (event?.what === 'approver-off') return `take the approver mark from ${device}, the last device with Face ID (its passkey goes with the mark)`;
  if (event?.what === 'revoke') return `revoke ${device}, the last device with Face ID`;
  if (event?.what === 'passkey-new') return `set up Face ID on ${device}`;
  if (event?.what === 'passkey-replace') return `replace the Face ID passkey of ${device}`;
  return 'do something it may only ask for';
}
// Who asked: a paired device's page (`from`, its name), else this Mac's admin socket.
const askerWords = event => (typeof event?.from === 'string' && event.from ? `${event.from} (its page)` : 'this Mac (chat-pair on its admin socket)');
const ASK_OUTCOMES = Object.freeze({ done: 'was confirmed with Face ID', refused: 'was refused', expired: 'timed out unanswered', cancelled: 'was cancelled at the Mac', failed: 'was confirmed with Face ID but could not be done', withdrawn: 'was taken back: the device it was for is no longer a paired approver' });
const MACHINE_REFUSED = Object.freeze({
  pairing: 'tried to approve a pairing code and was refused: a device is already paired, so a new one is approved from a paired device\'s page',
  'shortcut-code': 'asked for a Shortcut code and was refused: no approver device has Face ID set up to confirm it',
  passkey: 'tried to confirm a Face ID passkey and was refused: an approver device already has Face ID, so a new passkey is confirmed there',
  // The pairing files' guard (lib/pair-files.mjs, board 087549a9). Which file, and why, is in the start's own alert and its `pairing:` line.
  closed: 'asked for something and was refused: pairing is closed, because devices.json or passkeys.json was lost or could not be read at the start, so this Mac approves no pairing code, sets no approver mark, confirms no passkey and asks for no Shortcut code until that is put right'
});

// What a heal tap did, in the words its buttons use.
export const HEAL_TAP_WORDS = Object.freeze({ 'rerun-job': 'Run it now', 'ack-until-next-run': 'Ack until its next run', 'restart-control-room': 'Update now', 'not-now': 'Not now' });

// The words for one event, made safe for one line.
// The agent runs a Jarvis restart stops, as `recover-asked` says them (board d8f27c49):
// nothing for an ask without the field, else how many by name, and whether the list could
// be seen at all. The names are the roster's or a subagent's type, at most 10 of them.
const RUN_NAMES_MAX = 10;
export function recoverRunsWords(event) {
  if (!Array.isArray(event?.agentRuns)) return '';
  const names = event.agentRuns.filter(n => typeof n === 'string').map(n => oneLine(n, 40));
  const n = names.length;
  const shown = names.slice(0, RUN_NAMES_MAX).join(', ') + (n > RUN_NAMES_MAX ? `, and ${n - RUN_NAMES_MAX} more` : '');
  const seen = n ? `; it stopped ${n} agent run${n === 1 ? '' : 's'} he had going (${shown}), confirmed on the page` : '';
  const unseen = event.agentsKnown === true ? '' : `; the live agent runs could not be seen, and the restart was confirmed anyway`;
  return seen + unseen;
}

// A moment as ISO, or '?' for one that is not a time.
const isoOr = at => (Number.isFinite(at) && Math.abs(at) <= 8.64e15 ? new Date(at).toISOString() : '?');
// `devices-forgotten` in words: how many revoked rows went and whose (at most 10 names),
// by whom, and the row kept when every row would have gone.
const FORGOTTEN_NAMES_MAX = 10;
function forgottenWords(event) {
  // A name is made one line with the whole line (chatEventLine's oneLine, below).
  const names = Array.isArray(event?.names) ? event.names.map(n => String(n ?? '?')) : [];
  // The names are the count (the store sends one per row; `count` is for a reader of the event).
  const n = names.length;
  const one = n === 1;
  const shown = names.slice(0, FORGOTTEN_NAMES_MAX).join(', ') + (names.length > FORGOTTEN_NAMES_MAX ? `, and ${names.length - FORGOTTEN_NAMES_MAX} more` : '');
  return `${n} revoked device row${one ? '' : 's'}${shown ? ` (${shown})` : ''} ${one ? 'was' : 'were'} taken out of the chat's device list (by ${event?.by ?? '?'}); ${one ? 'it' : 'they'} granted nothing any more, and the service log keeps ${one ? 'its' : 'each one\'s'} id and dates${event?.kept ? `. The row of ${event.kept} stays: the list is never left empty` : ''}`;
}

// A held revoke tried again whose write failed as well (lib/chat-devices.mjs and
// lib/shortcut-keys.mjs, `repeat`; Ultron's 12-14 lows on d2ed112, board 55d78cd7): its
// line is logged, never pushed, since the first failure was alerted already and each
// tap of Revoke again would push once more.
export const REPEAT_WORDS = 'tried again and still not written (alerted at the first failure only)';
export const isRepeat = event => event?.repeat === true && (event.kind === 'revoked' || event.kind === 'shortcut-revoked');

export function chatEventLine(event) {
  const words = {
    'client-refused': 'a second chat channel tried to connect and was refused',
    'client-replaced': event.unverified
      ? `a process tried to take the chat channel's place after its bye and was refused (${event.unverified})`
      : `the chat channel was taken over by another process after its heartbeat went stale (${Math.round((event.staleFor ?? 0) / 1000)} s)`,
    'channel-silent': `the chat channel said bye and has not come back in ${Math.round((event.after ?? 0) / 60e3)} minutes`,
    'pairing-started': `a device asked to pair with the chat (${event.name || 'unnamed'})`,
    'pairing-approved': `a chat pairing was approved by ${event.by}`,
    paired: `a device was paired with the chat: ${event.device?.name ?? '?'} (by ${event.by})`,
    // `unwritten`: the device list could not be written (lib/chat-devices.mjs, revoke);
    // `retried`: a revoke held that way, written on a later try; `landed`: written by
    // another write of the list (board 70cb9658). `repeat`: a try again that failed as
    // well, logged only (REPEAT_WORDS, board 55d78cd7). `counted`: it was the iPhone that
    // counts (setCounted), and nothing takes its place by itself.
    revoked: `a chat device was revoked: ${event.device?.name ?? '?'}${event.counted === true ? ', the iPhone that counted: it no longer does' : ''}${event.unwritten === true ? '; the device list could not be written, so this holds for this run only, and the device is paired again after a JarvisOS restart unless the revoke is made again' : event.retried === true ? ' (written to the device list on a second try)' : event.landed === true ? ' (written to the device list with a later change: the revoke that had held for this run only is on file now)' : ''}${event.repeat === true ? `; ${REPEAT_WORDS} by ${event.by ?? '?'}` : ''}`,
    'pairing-failed': 'a chat pairing failed on three wrong codes',
    'permission-opened': `the lead asked for a permission (${event.tool ?? 'a tool'})`,
    verdict: `a permission was ${event.behavior} from ${event.device ?? 'a device'} (${event.tool ?? 'a tool'})`,
    'push-forbidden': `Apple's push service refused the chat's notification key (403) for ${event.device ?? 'a device'}`,
    'approver-changed': `${event.device?.name ?? 'a device'} ${event.on ? 'may now allow' : 'may no longer allow'} permissions (by ${event.by})`,
    // Revoked rows taken out of devices.json (board f590c8c1): a log line for each, with its
    // id and dates (what is left of the row), and one alerted line for the call.
    'device-forgotten': `the revoked row of ${event.device?.name ?? '?'} (id ${event.device?.id ?? '?'}, paired ${isoOr(event.createdAt)}, revoked ${isoOr(event.revokedAt)}) was taken out of the device list (by ${event.by ?? '?'})`,
    'devices-forgotten': forgottenWords(event),
    'approvals-mode': `chat approvals are ${event.mode === 'on' ? 'on (Deny and Allow once)' : event.mode === 'deny' ? 'on, Deny only' : 'off'} at this start${event.previous && event.previous !== event.mode ? ` (were ${event.previous})` : ''}${event.rules === 'parity' && event.mode !== 'off' ? `; parity with the relay: the page may allow whatever the channel relays${event.hidden === 'allow' ? ', hidden characters marked but allowed' : ', but a request with hidden characters stays Deny only'}` : ''}${event.lists === true && event.mode !== 'off' ? '; the page\'s own allowlist (Bash commands, write folders, protected places or patterns) changed since the last notice' : ''}`,
    'approvals-relay': `the channel now says its permission relay is ${event.relay === 'allow' ? 'allow (Deny and Allow)' : event.relay === 'deny' ? 'Deny only' : event.relay === 'off' ? 'off' : 'not stated (the page offers Deny only)'}; it was ${event.previous ?? 'unknown'}`,
    'approvals-test-channel': 'a chat channel said hello in test mode: page approvals are Deny only while it holds the socket (the lead\'s own channel never runs that way; look for JARVIS_CHANNEL_TEST in a settings env block)',
    'approvals-kill': `the approvals kill file was ${event.on ? 'created: page approvals are off' : 'removed: page approvals follow config again'}`,
    'approvals-lockout': `${event.device ?? 'a device'} was locked out of approvals for 10 minutes after 10 refused taps`,
    'approvals-too-fast': `${event.device ?? 'a device'} sent 10 answers in 10 minutes that came too fast to be taken; none was taken and nothing is locked. If that was not you, revoke the device under Paired devices in Chat settings`,
    'approvals-anonymous': `${event.count ?? 'many'} verdicts with no paired device were refused in 10 minutes`,
    'approvals-burst': `${event.count ?? 'several'} permissions were allowed from the page in 5 minutes`,
    'approvals-flood': `${event.open ?? 'many'} permission requests were open at once: ${event.parity === true ? 'the cards keep Allow (parity with the relay), so look before tapping' : 'page approvals are Deny only for 10 minutes'}`,
    // In parity (L3) the card keeps Allow and loses only its exact text.
    'approvals-exact-conflict': `${event.evicted === true
      ? 'over 40 exact-command reports came in two minutes (a flood of hook reports), so some were dropped unread'
      : 'two different exact-command reports matched one Bash request (a doubled or forged hook report)'}: ${event.parity === true
      ? 'the card shows no exact text and keeps Allow (parity with the relay), so check the terminal before allowing'
      : 'the card is Deny only'}`,
    // lib/exact-commands.mjs, oldFoldWhitespace (Ultron's L4, board f9e44a19).
    'approvals-fold-drift': 'a Bash command\'s exact-command report matched its card only when every run of whitespace is folded: Claude Code\'s relay has likely changed how it folds commands, so Bash cards show no exact command until the server\'s fold follows it (lib/exact-commands.mjs; at most one such alert a day)',
    'shortcut-code-made': `a code for a new Shortcut key was made by ${event.by ?? '?'} (${event.name || 'unnamed'}); whoever enters it in the next 10 minutes gets the key`,
    'shortcut-paired': `a Shortcut key was made: ${event.key?.name ?? '?'} (its code came from ${event.by ?? '?'}); it can send messages as the owner, and nothing else`,
    // `unwritten`: the keys file could not be written (lib/shortcut-keys.mjs, writeRevokes);
    // `swept: false` when no start's sweep would revoke it again (one key's revoke, or a
    // device revoke that was not written either); `retried`: written on a later try;
    // `landed`: written by another write of the file (board 70cb9658).
    'shortcut-revoked': `a Shortcut key was revoked: ${event.key?.name ?? '?'} (by ${event.by ?? '?'})${event.unwritten === true
      ? `; the keys file could not be written, so this holds for this run only, ${event.swept === false ? 'and the key works again after a JarvisOS restart unless the revoke is made again' : 'and the next start\'s sweep revokes it again'}`
      : event.retried === true ? '; written to the keys file on a second try'
        : event.landed === true ? '; written to the keys file with a later change: the revoke that had held for this run only is on file now' : ''}${event.repeat === true ? `; ${REPEAT_WORDS}` : ''}`,
    'shortcut-pairing-failed': `a Shortcut pairing failed on three wrong codes (the code came from ${event.by ?? '?'})`,
    // The address itself is in the service log (lib/shortcut-keys.mjs writes that line): never in a push.
    'shortcut-new-address': `the Shortcut key ${event.key?.name ?? '?'} was used from an address it had not used before`,
    'shortcut-refused': `${event.count ?? 'several'} requests with a wrong or missing Shortcut key were refused in 10 minutes`,
    // `what`: message, presence, files (the day's bytes), uploads (shares in flight at
    // once) or conversions (HEIC photos made JPEGs).
    'shortcut-over-limit': `the Shortcut key ${event.key?.name ?? '?'} went over its ${event.what === 'presence' ? 'presence' : event.what === 'files' ? 'daily file' : event.what === 'uploads' ? 'shares-at-once' : event.what === 'conversions' ? 'photo conversion' : 'message'} limit and is being refused`,
    'shortcut-pair-refused': `${event.count ?? 'several'} Shortcut pairing tries were refused in 10 minutes (a wrong code, or no code waiting)`,
    // At most once a day per key (lib/shortcut-routes.mjs), however often the key is tried.
    'stop-asked': `a stop was asked from ${event.device ?? 'a device'} for a ${event.agent ?? 'background'} run (Face ID passed); Jarvis answers in the chat`,
    'passkey-pending': `${event.device?.name ?? 'a device'} made a Face ID passkey for stops; it counts only once it is confirmed: with Face ID on a device that already has it, or, for the very first one, by its code with chat-pair on the machine`,
    'passkey-added': `a Face ID passkey for stops was confirmed for ${event.device?.name ?? '?'} (by ${event.by ?? '?'})`,
    'passkey-failed': 'a Face ID set-up for stops failed on three wrong codes',
    'heal-tap-refused': event.why === 'key'
      ? 'a tap on a heal card carried a Shortcut key and was refused'
      : `a tap on a heal card from ${event.device ?? 'a device'} was refused: that device is not marked approver`,
    // What health said of him at the ask, and whether the stop flag was there (Ultron's Q1);
    // and the agent runs the restart stops, confirmed on the page (board d8f27c49).
    'recover-asked': `a Jarvis restart was asked from ${event.device ?? 'a device'} (Face ID passed; ${event.health === 'up' ? 'health said Jarvis was up' : event.health === 'down' ? 'health said Jarvis was down' : 'health could not say whether Jarvis was up'}${event.stopped === true ? ', and he had been stopped on purpose' : ''}${recoverRunsWords(event)}); JarvisOS runs jarvis-recover`,
    // Capped (lib/chat-alert-limit.mjs): a burst of these is how a stolen device cookie would show (L4).
    'recover-refused': event.why === 'key'
      ? 'a Jarvis restart carried a Shortcut key and was refused'
      : event.why === 'not-approver'
        ? `a Jarvis restart from ${event.device ?? 'a device'} was refused: that device is not marked approver`
        : `a Jarvis restart from ${event.device ?? 'a device'} was refused: Face ID did not pass (${event.error ?? 'no reason given'})`,
    'release-refused': event.why === 'key'
      ? 'a start of a release carried a Shortcut key and was refused'
      : event.why === 'not-approver'
        ? `a start of a release from ${event.device ?? 'a device'} was refused: that device is not marked approver`
        : `a start of a release from ${event.device ?? 'a device'} was refused: Face ID did not pass (${event.error ?? 'no reason given'})`,
    // The script's own last line, already one line, cleaned and capped (lib/jarvis-recover.mjs, cleanLine).
    'recover-done': `the Jarvis restart asked from ${event.device ?? 'a device'} ended: ${event.verdict === 'ok' ? 'OK' : event.verdict === 'degraded' ? 'OK, degraded' : event.verdict === 'unknown' ? 'no verdict' : 'NOT OK'}. Its last line: ${event.line ?? '(none)'}`,
    // The Mac's admin socket (chat-pair, or any process of this user), or a paired device's page: an ask waits for Face ID on an approver device.
    'machine-ask': `${askerWords(event)} asked to ${machineAskWords(event)}; nothing happens unless an approver device confirms it with Face ID in the next 5 minutes. ${event.from ? 'If you did not just do that there' : 'If nobody just ran chat-pair'}, refuse the card`,
    'machine-ask-ended': `${event.from ? `the ask from ${event.from}'s page` : 'this Mac\'s ask'} to ${machineAskWords(event)} ${ASK_OUTCOMES[event.outcome] ?? 'ended'}${event.by ? ` (on ${event.by})` : ''}${(event.outcome === 'failed' || event.outcome === 'done') && event.error ? `: ${event.error}` : ''}`,
    // Capped (lib/chat-alert-limit.mjs): a loop of these is how a process trying the socket would show.
    'machine-refused': `this Mac (chat-pair on its admin socket) ${MACHINE_REFUSED[event.what] ?? MACHINE_REFUSED['shortcut-code']}`,
    'heal-tap': `${event.card === 'restart-due' ? 'an update' : 'a missed-run'} card was answered from ${event.device ?? 'a device'}: ${HEAL_TAP_WORDS[event.action] ?? 'an action'} (${event.name ?? 'a job'})`,
    'shortcut-expired': `the Shortcut key ${event.key?.name ?? '?'} was tried and refused: it expired after ${event.days ?? 'too many'} days without use (to use it again, make a new code and run the Jarvis Setup Shortcut)`
  };
  const line = words[event.kind] ?? `chat event ${event.kind}`;
  return oneLine(line);
}

// The page's verdicts reach ntfy through a budget (Ultron's L5, board a0c129c9): under
// parity every Bash approval is a verdict, up to 38 a day so far (the chat log, 12-08),
// and ntfy.sh allows 250 a day per home IP, shared with the Pi. #pepper still gets every
// verdict with its words; ntfy, which says only CHAT_NTFY_TITLE, gets the first of an
// hour at once, one more at the hour's end if any came meanwhile, and at most
// VERDICT_NTFY_DAY_MAX a server-local day, the last titled NTFY.verdictPaused
// (lib/ack-notice-limit.mjs, the acks' budget, with its own count).
export const NTFY_BUDGET_KINDS = Object.freeze(['verdict']);
export const VERDICT_NTFY_DAY_MAX = 12;

// What server.mjs hands every chat module as `onEvent`. `send(message)` pushes one
// alert (sendAlert with CHAT_NTFY_TITLE for ntfy); a refused channel and a takeover push
// at most once per kind per 10 minutes (lib/chat-alert-limit.mjs). With `sendPepper(message)`
// and `sendNtfy({ ntfyTitle, priority })` as well, a verdict goes to each apart, ntfy
// through its budget (above); without them, through `send` like every other kind.
// `clock`, `setTimer` and `dayOf` are the budget's. Never throws: a failed push is logged.
export function createChatEventHandler({ send, sendPepper = null, sendNtfy = null, log = console.log, logError = console.error, clock, setTimer, dayOf }) {
  const alerts = createAlertLimiter({ send, onError: err => logError('chat: alert failed', err?.message ?? err) });
  const shared = Object.fromEntries(Object.entries({ clock, setTimer, dayOf }).filter(([, v]) => v !== undefined));
  const budget = typeof sendPepper === 'function' && typeof sendNtfy === 'function'
    ? createAckNtfyBudget({ send: sendNtfy, dayMax: VERDICT_NTFY_DAY_MAX, lastTitle: NTFY.verdictPaused, onError: err => logError('chat: a verdict push to ntfy failed', err?.message ?? err), ...shared })
    : null;
  // The Feed has the alert: Discord posted it, or the poster kept it (notify.mjs).
  const inFeed = via => via?.discord?.sent === true || via?.discord?.kept === true;
  return async event => {
    const line = chatEventLine(event ?? {});
    log(`chat: ${line}`);
    if (!ALERTED_KINDS.includes(event?.kind) || isRepeat(event)) return;
    if (budget && NTFY_BUDGET_KINDS.includes(event.kind)) {
      const [pepper, ntfy] = await Promise.allSettled([sendPepper(line), budget.notice({ ntfyTitle: CHAT_NTFY_TITLE, priority: 'default' })]);
      for (const r of [pepper, ntfy]) if (r.status === 'rejected') logError('chat: alert failed', r.reason?.message ?? r.reason);
      return;
    }
    // The approvals notice at a start (server.mjs; one a start, so no limiter): one that says
    // what the last one said (`unchanged`) needs no second channel once the Feed has it, so
    // with Discord switched off it does not ping the devices (sendAlert's `covered`). Answers
    // whether it was sent, which decides what the next start compares with.
    if (event.kind === 'approvals-mode') {
      try {
        const r = await send(line, { covered: via => event.unchanged === true && inFeed(via) });
        return { sent: r?.sent === true };
      } catch (err) {
        logError('chat: alert failed', err?.message ?? err);
        return { sent: false };
      }
    }
    try {
      const { sent, held } = await alerts.alert(event.kind, line);
      if (!sent) log(`chat: alert held back (${held} ${event.kind} in this window)`);
    } catch (err) { logError('chat: alert failed', err?.message ?? err); }
  };
}
