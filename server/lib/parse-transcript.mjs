import { homedir } from 'node:os';
import { join } from 'node:path';
import { createReadStream } from 'node:fs';
import { constants as bufferConstants } from 'node:buffer';
import { callKey } from './call-match.mjs';
import { FUTURE_MAX_MS } from './agent-work.mjs';

export const TRANSCRIPT_ROOTS = [
  { root: join(homedir(), '.claude', 'projects'), surface: 'Code' },
  {
    root: join(homedir(), 'Library', 'Application Support', 'Claude', 'local-agent-mode-sessions'),
    surface: 'Cowork'
  }
];

// `cache_read_input_tokens` is deliberately excluded. A cache read is the same
// conversation context being re-served on every request in a session, not new
// work — counting it equally with fresh tokens makes the figure track session
// length rather than actual usage, and on a real week of transcripts it was
// ~96% of the grand total (roughly a 25x inflation over new-token volume).
// input + output + cache_creation is "new tokens": text actually generated or
// newly written into the cache this turn.
export function totalTokens(usage) {
  if (!usage) return 0;
  return (usage.input_tokens ?? 0) +
    (usage.output_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0);
}

// Cache-read volume is real data, kept alongside `totalTokens` rather than
// discarded — it may be worth surfacing later (e.g. as a "context replay"
// figure) even though today's panels only render new-token totals.
export function cacheReadTokens(usage) {
  if (!usage) return 0;
  return usage.cache_read_input_tokens ?? 0;
}

const USAGE_FIELDS = ['input_tokens', 'output_tokens', 'cache_creation_input_tokens', 'cache_read_input_tokens'];

// Claude Code writes one API response as several transcript lines, one per
// content block (thinking, text, each tool call), and every one of them
// repeats the response's usage. Summing lines counted a response once per
// block: the week to 2026-10-20 read 3x its real new-token figure. A response
// is named by the `requestId` Claude Code stamps on each line plus the API's
// message id. A line lacking either can't be matched to its siblings, so it
// counts on its own, as every line used to. JSON keeps the pair unambiguous.
export function requestKey(entry) {
  const requestId = entry?.requestId;
  const messageId = entry?.message?.id;
  if (typeof requestId !== 'string' || requestId === '') return null;
  if (typeof messageId !== 'string' || messageId === '') return null;
  return JSON.stringify([requestId, messageId]);
}

// Whether an assistant line ends its run: the model stopped on its own (a final
// answer), or it called SubagentHandback, the tool an agent of Jarvis's ends its
// run with (its result line follows, and nothing after it). A line that stopped
// to call any other tool, or has no stop reason yet, leaves the run going.
const FINAL_STOPS = new Set(['end_turn', 'stop_sequence', 'refusal']);
const handsBack = message => Array.isArray(message?.content) && message.content.some(c => c?.type === 'tool_use' && c.name === 'SubagentHandback');
export function endsRun(message) {
  if (handsBack(message)) return true;
  return FINAL_STOPS.has(message?.stop_reason);
}

// A run's background children (board 6282899a): the commands and watches it left running
// while it ended its turn to wait for them. On 2026-12-01 at 10:54 ET Vision's run started
// its test suite, which Claude Code moved to the background after the 180 s a subagent's
// call may take; at 10:57 the run ended its turn ("Waiting for the suite runs.") and wrote
// nothing more until the suite's notice woke it at 11:09. An `end_turn` reads as a final
// answer (endsRun), so the live agents list dropped the run while it waited, and the idle
// wake-up at 11:06 said no agent run was live. What the transcript holds (checked over a
// week of transcripts, 2026-12-01: 273 Bash, 37 Monitor and 23 TaskStop results):
// - a start: a user line whose `toolUseResult` has `backgroundTaskId` (Bash, with
//   run_in_background or moved there after its time ran out), or `taskId` with
//   `timeoutMs` (Monitor; `persistent` false means it ends by itself at the timeout);
// - an end: a `<task-notification>` naming the task's id with a `<status>` (completed,
//   failed or killed), in a user line's text when it woke an idle run, or in an
//   `attachment` line's `prompt` (`queued_command`) when it came mid-turn; or the result of
//   a TaskStop call, whose `toolUseResult.task_id` names it (no notice follows a stop).
// The notice's text isn't checked for who wrote it: a notice typed into a prompt can only
// end a child early, which is what the list did before. A status of `running` or
// `pending` ends nothing (none seen; kept for a watch's events, should they carry one).
const NOTICE_OPEN = '<task-notification>';
const NOTICE_CLOSE = '</task-notification>';
const NOTICE_SCAN = 4096;
const NOTICE_ID = /<task-id>([^<]{1,64})<\/task-id>/;
const NOTICE_STATUS = /<status>([^<]{1,40})<\/status>/;
const NOT_ENDED = new Set(['running', 'pending']);
const STOP_TOOLS = new Set(['TaskStop', 'KillShell']);
export function noticeEnds(text) {
  const ids = [];
  if (typeof text !== 'string') return ids;
  let at = text.indexOf(NOTICE_OPEN);
  while (at !== -1) {
    const next = text.indexOf(NOTICE_OPEN, at + NOTICE_OPEN.length);
    const close = text.indexOf(NOTICE_CLOSE, at);
    let stop = at + NOTICE_SCAN;
    if (next !== -1) stop = Math.min(stop, next);
    if (close !== -1) stop = Math.min(stop, close);
    const block = text.slice(at, stop);
    const id = NOTICE_ID.exec(block)?.[1];
    const status = NOTICE_STATUS.exec(block)?.[1];
    if (id !== undefined && status !== undefined && !NOT_ENDED.has(status.trim())) ids.push(id);
    at = next;
  }
  return ids;
}
// The texts a user line carries: its string content, or its text blocks.
function userTexts(content) {
  if (typeof content === 'string') return [content];
  return Array.isArray(content) ? content.filter(c => c?.type === 'text' && typeof c.text === 'string').map(c => c.text) : [];
}

// Whether a user line is Claude Code's interruption mark ("[Request interrupted by user]",
// or "... for tool use"): what a run's transcript gets when it is stopped from outside
// (TaskStop, Esc), as a text block the harness writes, never a tool's result. Seen as a
// stopped subagent's last line on 2026-11-14 and 11-18 (board 2c49fcfa).
export const INTERRUPTED = '[Request interrupted by user';
export function isInterruption(message) {
  const content = message?.content;
  if (typeof content === 'string') return content.startsWith(INTERRUPTED);
  return Array.isArray(content) && content.some(c => c?.type === 'text' && typeof c.text === 'string' && c.text.startsWith(INTERRUPTED));
}

// Whether a tool's result is a Deny that a channel sent: Claude Code's own words for a call that was
// not let run (a session's, a subagent's), which name the channel. A command that failed opens with
// its exit code, so one that only prints these words is none. Words this doesn't know are no Deny:
// what rests on it then says less, never more.
const DENIED = /^(?:The user doesn't want to proceed with this tool use\.|Permission for this tool use was denied\.)/;
export function isChannelDeny(result) {
  if (result?.is_error !== true) return false;
  const c = result.content;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map(b => (b?.type === 'text' && typeof b.text === 'string' ? b.text : '')).join('\n') : '';
  return DENIED.test(text) && text.includes('Denied via channel ');
}

// One transcript's parser, fed a line at a time, so that no transcript has to be
// held whole. A long session's file outgrows what one string can hold: Node stops
// at about 512 MiB, and Jarvis's transcript was 145 MB after 31 hours on
// 2026-10-20, so reading it whole would have failed within the week and dropped
// his session out of every total. parseTranscript (a string) and
// parseTranscriptStream (a file's bytes) both feed this, so the same bytes give
// the same result either way.
export function createTranscriptParser(surface) {
  const requests = [];
  const byKey = new Map();
  let sessionId = null, title = null, cwd = null, gitBranch = null;
  // Who the session is, for the agent views (lib/agent-work.mjs). A run started
  // as `claude -p --agent <slug>` opens with an `agent-setting` line naming the
  // agent; a session started as `claude -n <name>` writes `agent-name` lines,
  // again whenever it is renamed, so the latest one is its name now.
  let agentSetting = null, agentName = null;
  // Whether the run is still going, for the live agents panel (lib/live-agents.mjs):
  // the latest time on any line (a request being sent, a tool's result), and whether
  // the latest assistant line ended the run (see endsRun).
  let lastLineTs = null, ended = false;
  // When the thread last stopped, for the needs-you asks (lib/needs-you.mjs, endThreads):
  // the time of an assistant line that ended the run or of an interruption mark, and
  // null again once an assistant line goes on. `ended` ignores the mark, so the live
  // agents panel and Restart Jarvis's warning still keep a stopped run until its window
  // lapses (counting one too many is their safe side).
  let stoppedAt = null;
  // Whether that last line is Claude Code's own word that the API refused or failed (a limit, an
  // error), which it writes with a final stop reason: such a run ended, but not with an answer.
  // For "Tell me when it's done" alone (lib/live-agents.mjs, runState).
  let apiFailed = false;
  // The newest response's tool uses that have no result yet, for which thread a
  // permission card is (lib/answered-elsewhere.mjs; board 28644093): a thread stopped at
  // a prompt has its tool use written and no result. A running tool looks the same, so
  // this alone never says a prompt waits. By the tool use's id: { name, at } (the line's
  // time). A new response clears them (Claude Code sends the next request only once every
  // tool use has its result), and so does an interruption mark. The ids, the newest
  // response's id and whether the list was cut (more than OPEN_TOOLS_MAX open) also go out,
  // so lib/card-watch.mjs can carry on from where this read ended (`endOffset` below).
  const openUses = new Map();
  let openResponse = null, openCut = false;
  // The tool uses whose result is a Deny that came through a channel, the newest last, as
  // openUses has them: what an approval card that refused itself was refused by
  // (lib/answered-elsewhere.mjs, judgeRefused).
  const deniedUses = [];
  // The run's background children still running as far as the transcript says (see
  // noticeEnds above), for the live agents list: by task id, { kind: 'bash' | 'monitor',
  // at (when it went to the background), until (a monitor's own end, else null) }. A
  // handback or an interruption mark ends the run, and its children with it.
  const background = new Map();
  // For "Tell me when it's done" alone, like `apiFailed`; the live list does without, since it
  // mends itself. The children a handback put out of `background`: when the run speaks again
  // after it (`refused`: the fence can refuse the call), they still run and it may wait on them.
  // And whether words came in after the run's last ones (a child's notice, new orders), which
  // wake it; the result of its handback is none.
  const behind = new Map();
  let refused = false, woken = false;
  // Whether the session closed: Claude Code writes a `cost-state` line as a session's very
  // last line when it exits (2,732 of 2,749 such transcripts on 2026-12-01; in the other 17
  // the session was resumed and wrote on after it), so it counts only while nothing follows.
  let closed = false;
  // The newest answer's model, as written, and the Claude Code version that wrote the line
  // (board c151649b): what the session runs on, for lib/agent-work.mjs. Never a line Claude
  // Code wrote itself (its model is `<synthetic>`), nor a subagent's, nor one dated ahead of
  // the clock (FUTURE_MAX_MS): that one would stand as the newest for good, and as a time that
  // has not come it is no answer to lib/agent-work.mjs either, so the page named no model.
  let answeredOn = null;

  return {
    line(line) {
      if (!line.trim()) return;
      let d;
      try { d = JSON.parse(line); } catch { return; }
      // A line that holds JSON's null, or any other non-object, carries nothing
      // to read. Reading a field off null used to throw and fail the whole pass.
      if (d === null || typeof d !== 'object') return;
      closed = d.type === 'cost-state';

      const lineTs = Date.parse(d.timestamp ?? '');
      if (Number.isFinite(lineTs) && (lastLineTs === null || lineTs > lastLineTs)) lastLineTs = lineTs;
      if (d.type === 'assistant' && d.message && typeof d.message === 'object') {
        ended = endsRun(d.message);
        stoppedAt = ended && Number.isFinite(lineTs) ? lineTs : null;
        apiFailed = ended && d.isApiErrorMessage === true;
        const model = d.message.model;
        if (typeof model === 'string' && model !== '' && !model.startsWith('<') && d.isSidechain !== true && Number.isFinite(lineTs) && lineTs <= Date.now() + FUTURE_MAX_MS && !(answeredOn?.at > lineTs)) {
          answeredOn = { model: model.slice(0, OPEN_TOOL_NAME_MAX), version: typeof d.version === 'string' ? d.version.slice(0, OPEN_TOOL_NAME_MAX) : null, at: lineTs };
        }
        woken = false;
        if (handsBack(d.message)) {
          for (const [id, b] of background) behind.set(id, b);
          background.clear();
          refused = false;
        } else if (behind.size > 0) refused = true;
        noteToolUses(d.message, lineTs);
      } else if (d.type === 'user' && d.message && typeof d.message === 'object') {
        if (Number.isFinite(lineTs) && isInterruption(d.message)) { stoppedAt = lineTs; openUses.clear(); openCut = false; background.clear(); behind.clear(); woken = false; }
        else {
          noteBackground(d.toolUseResult, d.message, lineTs);
          noteToolResults(d.message);
          for (const text of userTexts(d.message.content)) {
            woken = true;
            for (const id of noticeEnds(text)) { background.delete(id); behind.delete(id); }
          }
        }
      } else if (d.type === 'attachment' && d.attachment && typeof d.attachment === 'object') {
        for (const id of noticeEnds(d.attachment.prompt)) { background.delete(id); behind.delete(id); }
      }

      if (d.sessionId && !sessionId) sessionId = d.sessionId;
      if (d.type === 'ai-title' && d.aiTitle) { title = d.aiTitle; return; }
      if (d.type === 'agent-setting') {
        if (agentSetting === null && typeof d.agentSetting === 'string') agentSetting = d.agentSetting;
        return;
      }
      if (d.type === 'agent-name') {
        if (typeof d.agentName === 'string') agentName = d.agentName;
        return;
      }
      if (d.cwd && !cwd) cwd = d.cwd;
      if (d.gitBranch && gitBranch === null) gitBranch = d.gitBranch === 'HEAD' ? null : d.gitBranch;

      const message = d.message;
      if (!message || typeof message !== 'object' || !message.usage) return;
      const ts = Date.parse(d.timestamp ?? '');
      if (!Number.isFinite(ts)) return;
      const key = requestKey(d);
      const seen = key === null ? undefined : byKey.get(key);
      if (seen) {
        // A response's lines can be written mid-stream: on 2026-10-20, 266 of
        // 7,433 multi-line responses had a smaller output_tokens on their early
        // lines, never a larger one. Each field's largest reading is the final usage.
        for (const f of USAGE_FIELDS) seen.usage[f] = Math.max(seen.usage[f], message.usage[f] ?? 0);
        return;
      }
      // The request keeps its first line's time and model. That time is also what
      // tells an original from a copy in another file (see dropCopiedRequests).
      const request = { ts, model: message.model ?? 'unknown', requestKey: key, usage: {} };
      for (const f of USAGE_FIELDS) request.usage[f] = message.usage[f] ?? 0;
      requests.push(request);
      if (key !== null) byKey.set(key, request);
    },

    result() {
      const records = [];
      for (const { ts, model, requestKey: key, usage } of requests) {
        const tokens = totalTokens(usage);
        const cacheRead = cacheReadTokens(usage);
        // A row with no new tokens but real cache-read volume (e.g. a turn that
        // only replayed context) still carries data worth keeping, so the gate
        // checks both fields rather than `tokens` alone.
        if (tokens <= 0 && cacheRead <= 0) continue;
        records.push({ ts, model, tokens, cacheReadTokens: cacheRead, requestKey: key });
      }
      const openTools = [...openUses].map(([id, u]) => ({ id, ...u }));
      const backgroundOpen = [...background.values()].map(b => ({ ...b }));
      return { sessionId, title, surface, cwd, gitBranch, agentSetting, agentName, records, lastLineTs, ended, stoppedAt, apiFailed, openTools, openResponse, openCut, deniedTools: deniedUses.map(u => ({ ...u })), background: backgroundOpen, behind: refused ? [...behind.values()].map(b => ({ ...b })) : [], woken, closed, answeredOn };
    }
  };

  // A background child's start, or a TaskStop's end of one (the stop's own tool use is
  // still in openUses here: noteToolResults runs after this).
  function noteBackground(result, message, lineTs) {
    if (!result || typeof result !== 'object') return;
    if (Number.isFinite(lineTs)) {
      if (typeof result.backgroundTaskId === 'string') addBackground(result.backgroundTaskId, 'bash', lineTs, null);
      else if (typeof result.taskId === 'string' && Number.isFinite(result.timeoutMs)) {
        addBackground(result.taskId, 'monitor', lineTs, result.persistent === true ? null : lineTs + Math.max(0, result.timeoutMs));
      }
    }
    if (typeof result.task_id === 'string' && Array.isArray(message.content)
      && message.content.some(c => c?.type === 'tool_result' && STOP_TOOLS.has(openUses.get(c.tool_use_id)?.name))) {
      background.delete(result.task_id);
      behind.delete(result.task_id);
    }
  }
  function addBackground(id, kind, at, until) {
    if (id === '' || id.length > 64) return;
    background.set(id, { kind, at, until });
    while (background.size > BACKGROUND_OPEN_MAX) background.delete(background.keys().next().value);
  }

  function noteToolUses(message, lineTs) {
    const id = typeof message.id === 'string' && message.id !== '' ? message.id : null;
    if (id !== null && id !== openResponse) { openUses.clear(); openResponse = id; openCut = false; }
    if (!Number.isFinite(lineTs) || !Array.isArray(message.content)) return;
    for (const c of message.content) {
      if (c?.type !== 'tool_use' || typeof c.id !== 'string' || typeof c.name !== 'string' || c.name === '') continue;
      openUses.delete(c.id);
      // A Bash call also keeps its command's key (lib/call-match.mjs), so a card can be
      // told from another thread's call of the same tool (board 71bdc8ad).
      const key = callKey(c.name, c.input);
      openUses.set(c.id, { name: c.name.slice(0, OPEN_TOOL_NAME_MAX), at: lineTs, ...(key !== null ? { key } : {}) });
      while (openUses.size > OPEN_TOOLS_MAX) { openUses.delete(openUses.keys().next().value); openCut = true; }
    }
  }
  function noteToolResults(message) {
    if (!Array.isArray(message.content)) return;
    for (const c of message.content) {
      if (c?.type !== 'tool_result' || typeof c.tool_use_id !== 'string') continue;
      const use = openUses.get(c.tool_use_id);
      if (use !== undefined && isChannelDeny(c)) { deniedUses.push(use); if (deniedUses.length > OPEN_TOOLS_MAX) deniedUses.shift(); }
      openUses.delete(c.tool_use_id);
    }
  }
}
// At most this many open tool uses a thread (one response's parallel calls), each name cut here.
export const OPEN_TOOLS_MAX = 20;
export const OPEN_TOOL_NAME_MAX = 200;
// At most this many background children a run (the oldest go first).
export const BACKGROUND_OPEN_MAX = 20;

export function parseTranscript(text, surface) {
  const parser = createTranscriptParser(surface);
  for (const line of text.split('\n')) parser.line(line);
  return parser.result();
}

// The longest line that can still be decoded into one string.
export const MAX_LINE_BYTES = bufferConstants.MAX_STRING_LENGTH;

// A transcript read from its bytes (a file's read stream, or any async iterable
// of Buffers), one line at a time. Lines are cut at '\n' bytes, as
// text.split('\n') cuts the string: a newline byte never occurs inside a
// multi-byte UTF-8 character, so each line decodes exactly as it would inside the
// whole file, and a '\r' before the '\n' stays on its line (JSON.parse reads it as
// whitespace). A line longer than maxLineBytes can't become a string either. It
// is dropped and counted in `oversizedLines`, so the caller can report the file
// as not fully read, and every other line of the file still counts.
//
// `endOffset` is the byte just after the last '\n' read: where a later read of only the
// new bytes picks up (lib/card-watch.mjs). A last line with no '\n' after it is parsed
// here and read again from there, which changes nothing in what that read keeps; one that
// was still being written fails to parse here and is read whole from there.
export async function parseTranscriptStream(chunks, surface, { maxLineBytes = MAX_LINE_BYTES } = {}) {
  const parser = createTranscriptParser(surface);
  let parts = [];
  let length = 0;
  let dropping = false;
  let oversizedLines = 0;
  let base = 0, endOffset = 0;
  const endLine = () => {
    if (dropping) oversizedLines += 1;
    else if (length > 0) parser.line((parts.length === 1 ? parts[0] : Buffer.concat(parts, length)).toString('utf8'));
    parts = [];
    length = 0;
    dropping = false;
  };

  for await (const chunk of chunks) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    let start = 0;
    for (;;) {
      const newline = buf.indexOf(0x0a, start);
      const end = newline === -1 ? buf.length : newline;
      if (!dropping && end > start) {
        if (length + (end - start) > maxLineBytes) {
          dropping = true;
          parts = [];
          length = 0;
        } else {
          parts.push(buf.subarray(start, end));
          length += end - start;
        }
      }
      if (newline === -1) break;
      endLine();
      start = newline + 1;
      endOffset = base + start;
    }
    base += buf.length;
  }
  endLine(); // the last line, which may have no newline after it
  return { ...parser.result(), oversizedLines, endOffset };
}

// One transcript file, read in 1 MiB pieces. An open or read error rejects.
export function parseTranscriptFile(path, surface, options) {
  return parseTranscriptStream(createReadStream(path, { highWaterMark: 1024 * 1024 }), surface, options);
}

// The same request can also sit in two files. A forked subagent's transcript
// opens with a copy of the parent's line that launched it: same ids, same
// usage, same timestamp as that line (seen twice on 2026-10-16). Count each
// request once across every transcript read, in the one that wrote it first.
// A copy is never written before its original, and a request's time is its
// first line's, so the earliest record is the original; a tie goes to the
// transcript earlier in the list. Records without a requestKey are all kept.
// Returns new transcript objects for the ones that lost a record.
export function dropCopiedRequests(transcripts) {
  const first = new Map();
  for (const t of transcripts) {
    for (const r of t.records) {
      if (r.requestKey == null) continue;
      const seen = first.get(r.requestKey);
      if (!seen || r.ts < seen.ts) first.set(r.requestKey, r);
    }
  }
  return transcripts.map(t => {
    const records = t.records.filter(r => r.requestKey == null || first.get(r.requestKey) === r);
    return records.length === t.records.length ? t : { ...t, records };
  });
}
