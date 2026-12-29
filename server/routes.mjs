import { buildAlerts } from './lib/alerts.mjs';
import { validateIngest } from './lib/validate-ingest.mjs';
import { checkRoutinePost, ROUTINE_BODY_MAX } from './lib/routine-chat.mjs';
import { nextRenewalDate } from './lib/renewal.mjs';
import { StaleRevisionError, InvalidBoardError, ArchiveError, BOARD_MAX_BODY } from './todos.mjs';
import { RESTORE_MAX_IDS } from './lib/board-archive.mjs';
import { readRoster } from './lib/roster.mjs';
import {
  applyAcks, decoratePayload, checkAckRequest, makeAck, isAckKey, ACK_MAX_BODY, ackLogLine, unackLogLine, ackNotice
} from './lib/acks.mjs';
import { checkNeedsYou, needsYouLogLine, BLOCK_EVENTS } from './lib/needs-you.mjs';
import { checkExactReport, exactLogLine, exactOutcome, exactHeldLine, EXACT_LOG_MAX } from './lib/exact-commands.mjs';
import { createLineCap } from './lib/line-cap.mjs';
import { healthAnswer } from './lib/channel-health.mjs';
import { checkProjectAlert, PROJECT_ALERT_ROUTE, PROJECT_ALERT_BODY_MAX } from './lib/project-alerts.mjs';
import { checkComing, COMING_ROUTE, COMING_BODY_MAX } from './lib/coming.mjs';
import { checkOwes, OWES_ROUTE, OWES_BODY_MAX } from './lib/owes.mjs';
import { checkReady, READY_ROUTE, READY_BODY_MAX } from './lib/ready.mjs';
import { checkLocalAlert, checkLocalAlertClear, proxyHeaderOf, LOCAL_ALERT_ROUTE, LOCAL_ALERT_CLEAR_ROUTE, LOCAL_ALERT_BODY_MAX } from './lib/local-alerts.mjs';
import { createRefusalCounts } from './lib/refusal-counts.mjs';
import {
  boardCaller, boardRefusalFirstLine, BOARD_REFUSAL_WORDS, ACK_NO_TOKEN_ERROR,
  carriesBoardToken, boardRequestRefusalFirstLine, BOARD_REQUEST_REFUSAL_WORDS, BOARD_SOCKET_CALLER
} from './lib/board-token.mjs';

// 256 KB is far more than any real feed and small enough that a hostile or
// buggy client cannot buffer the process to death. Before this, a 20 MB body
// was read into memory in full.
const MAX_BODY = 256 * 1024;
// The board is the one body that grows without end: every PUT carries every
// item ever written, Done included, and on 2026-10-21 it was 30% of 256 KB and
// growing by a few KB a day. It gets 1 MiB of its own. The `board` panel
// (server.mjs) reports its size against this, and past 75% an alert says so.
// The cap itself lives in todos.mjs since board 17924110, so the store can keep a
// bring-back from the archive under it (Ultron L4); exported here as before.
export { BOARD_MAX_BODY };
// A hook's report of one Bash command (lib/exact-commands.mjs caps the text at 4,000
// characters; as JSON with every character escaped that is under 32 KB).
const EXACT_MAX_BODY = 32 * 1024;

// nosniff on every answer (the 2026-10-21 security review): a browser keeps to the
// JSON type, so no answer, a board item's text included, is ever read as a page.
const API_HEADERS = { 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' };

export const json = (res, code, body, headers = {}) => {
  res.writeHead(code, { ...API_HEADERS, ...headers });
  res.end(JSON.stringify(body));
};

// How the board's write check took a write (board-token.mjs, check: `token`, `device` or
// `open`), on every answer to a write it took: the 200, a 409, a 400 and a 500 alike,
// since each is written through res.writeHead (json and answerError). A refused write
// carries none, and neither does a server with no check. The value is one of the three
// words, never anything the request sent. Through writeHead rather than setHeader, so a
// test's bare response (writeHead and end) carries it too.
export const BOARD_WRITE_BY_HEADER = 'X-Board-Write-By';
export const BOARD_WRITE_BY = Object.freeze(['token', 'device', 'open']);
export const stampWriteBy = (res, by) => {
  if (!BOARD_WRITE_BY.includes(by) || typeof res?.writeHead !== 'function') return;
  const writeHead = res.writeHead;
  // writeHead(status[, message][, headers]): the headers are the object after the status
  // and the optional message (json and answerError pass an object; a flat array is
  // Node's raw form).
  res.writeHead = function writeHeadWithWriteBy(status, ...rest) {
    const at = typeof rest[0] === 'string' ? 1 : 0;
    const headers = rest[at];
    rest[at] = Array.isArray(headers) ? [...headers, BOARD_WRITE_BY_HEADER, by] : { ...headers, [BOARD_WRITE_BY_HEADER]: by };
    return writeHead.call(this, status, ...rest);
  };
};

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A refused write's body, taken off the wire and dropped before the refusal is answered
// (board be178c63, Ultron's 12-02 B-L3). Left to Node, the body of a request answered
// early is dumped only after the answer, and for a writer that asked for `Connection:
// close` (Python's urllib, which the lead's board tool uses; Node with no agent) the
// socket is closed right behind the answer, while the writer may still be sending. A
// writer that had not yet looked at its socket then got a broken pipe and no answer:
// 2 of 300 refused 800 KB PUTs with a writer 30 ms slow, and the cause of the test that
// failed now and then. So a refusal of a write whose length is declared and within
// `limit` first reads the body to its end, keeping none of it; the writer has then sent
// everything and always reads the 403 or 503. Never more than `limit` bytes (the route's
// own cap: a body it would have read anyway), never longer than REFUSED_DRAIN_MS (a
// writer that stalls is answered then, as before), and nothing at all when the length is
// not declared, is over the cap, or is zero: those are answered at once, as before.
// Resolves true when the body ended; false when nothing was read or the wait ran out.
//
// And never more than REFUSED_DRAINS_MAX of them at once in one handler (board d057ed73,
// Ultron's 12-05 L9): each wait holds a socket for up to five seconds, and nothing bounded
// how many a loop of refused writes could hold. A refusal that comes while that many are
// waiting is answered at once, its body left to Node, as every refusal was before the
// wait existed; the few honest writers this is for (the lead's board tool, one at a time)
// never reach it.
export const REFUSED_DRAIN_MS = 5e3;
export const REFUSED_DRAINS_MAX = 4;
export const dropBody = (req, limit, { waitMs = REFUSED_DRAIN_MS, setTimer = setTimeout, clearTimer = clearTimeout } = {}) => new Promise(resolve => {
  const declared = Number(req?.headers?.['content-length']);
  if (!(declared > 0 && declared <= limit) || typeof req.on !== 'function' || typeof req.resume !== 'function') return resolve(false);
  let settled = false;
  let timer = null;
  const done = ended => {
    if (settled) return;
    settled = true;
    if (timer !== null) clearTimer(timer);
    resolve(ended);
  };
  req.on('end', () => done(true));
  req.on('error', () => done(false));
  req.on('close', () => done(false));
  timer = setTimer(() => done(false), waitMs);
  timer?.unref?.();
  // No 'data' listener: `resume` lets the bytes flow and be dropped, held nowhere.
  req.resume();
});

// A request may carry a function under this symbol: it is handed the body once it is read, and
// nothing it does changes what the route gets (lib/proven.mjs, which looks at the body's shape).
export const BODY_READ = Symbol('body read');
export const readBody = (req, limit = MAX_BODY) => new Promise((resolve, reject) => {
  const chunks = [];
  let size = 0;
  let settled = false;
  const stop = (fn, arg) => {
    if (settled) return;
    settled = true;
    fn(arg);
  };

  req.on('data', c => {
    if (settled) return;
    const buf = Buffer.isBuffer(c) ? c : Buffer.from(c);
    size += buf.length;
    if (size > limit) {
      // Stop reading, but do not destroy the socket: killing it here means the
      // client gets no response at all, only a dropped connection. The 413 goes
      // out first and the connection is closed with it.
      req.unpipe?.();
      req.pause?.();
      return stop(reject, new HttpError(413, `body exceeds ${limit} bytes`));
    }
    chunks.push(buf);
  });
  req.on('end', () => {
    if (settled) return;
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString() || 'null');
    } catch {
      // Fixed words: the parser's message quotes the body around the fault, which
      // could be a credential or a board item's text (the 2026-11-11 review, 5).
      return stop(reject, new HttpError(400, 'invalid JSON'));
    }
    try { req[BODY_READ]?.(body); } catch { /* the route goes on as if nobody looked */ }
    stop(resolve, body);
  });
  req.on('error', err => stop(reject, new HttpError(400, String(err?.message ?? err))));
});

// `Content-Type: text/plain` makes a POST a CORS *simple* request: no preflight,
// so any page the user happens to be visiting could write to these endpoints
// from their browser. Requiring JSON forces a preflight, and rejecting a
// non-same-origin `Origin` closes the path outright. The service binds to
// 127.0.0.1, so a legitimate request either carries no Origin (curl, a script)
// or carries this server's own.
const isJson = req =>
  String(req.headers?.['content-type'] ?? '').split(';')[0].trim().toLowerCase() === 'application/json';

export const isCrossOrigin = req => {
  const origin = req.headers?.origin;
  if (!origin) return false;
  if (origin === 'null') return true;
  try {
    return new URL(origin).host !== req.headers?.host;
  } catch {
    return true;
  }
};

export const guardWrite = req => {
  if (isCrossOrigin(req)) throw new HttpError(403, 'cross-origin write refused');
  if (!isJson(req)) throw new HttpError(415, 'Content-Type must be application/json');
};
// A DELETE has no body, so no content type to require; a browser never sends one
// without a preflight, which the same-origin rule then refuses.
export const guardDelete = req => {
  if (isCrossOrigin(req)) throw new HttpError(403, 'cross-origin write refused');
};

// The board's revision travels as an HTTP entity tag, so the body stays the
// bare list it has always been: a plain `curl` GET-modify-PUT never sees it.
const etag = revision => (revision ? `"${revision}"` : null);
const boardHeaders = revision => ({
  // A tab that re-reads the board must get the board, never a cached copy.
  'Cache-Control': 'no-store',
  ...(revision ? { ETag: etag(revision) } : {})
});

// If-Match as RFC 9110 writes it: `*`, or a comma list of entity tags, each
// possibly weak (`W/"…"`). Returns null when the header is absent, 'any' for
// `*`, else the list of revisions it names.
export function parseIfMatch(header) {
  if (header === undefined || header === null) return null;
  const value = String(header).trim();
  if (value === '') return null;
  if (value === '*') return 'any';
  const tags = [...value.matchAll(/(?:W\/)?"([^"]*)"/g)].map(m => m[1]);
  // A header that names no well-formed tag still asked for a check; it can
  // match nothing, so it gets a 409 rather than being read as "no check".
  return tags.length ? tags : [''];
}

const PANELS = ['usage', 'sessions', 'crons', 'plan', 'accountCredits', 'ingestCrons', 'ingestProjects', 'ingestCredits', 'board', 'health', 'toPush', 'otel'];

// What of config.json the page gets: only the fields it shows. The page used to
// get the whole object, so anything added to config.json (a path, a command, a
// topic) reached every device on the tailnet. Plan and credits keep their
// documented fields; the roster sends names and keys, never the avatar folder.
const PLAN_FIELDS = ['price', 'renews', 'cycle', 'seats', 'nextRenewal'];
const CREDIT_FIELDS = ['balance', 'spent', 'monthlyLimit', 'resetsOn', 'promoAmount', 'promoExpiresOn', 'updatedAt'];
const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pick = (obj, keys) => (isObject(obj) ? Object.fromEntries(keys.filter(k => k in obj).map(k => [k, obj[k]])) : null);

export function pageConfig(config, planData) {
  const roster = readRoster(config);
  return {
    warnThreshold: config?.warnThreshold,
    showAlertBanner: config?.showAlertBanner,
    plan: pick(planData, PLAN_FIELDS),
    credits: pick(config?.credits, CREDIT_FIELDS),
    roster: { agents: roster.agents, tagOwners: roster.tagOwners },
    jobs: roster.jobs
  };
}

// The archive's GET pages (board 17924110, Ultron L5).
export const ARCHIVE_PAGE_DEFAULT = 50;
export const ARCHIVE_PAGE_MAX = 200;
// Another process (restore-todos.mjs) holds the board's lock: a 503 to try again.
const boardLocked = err => new HttpError(503, 'the board is being written by another process; try again in a moment');
// An archive route's error as an answer. A file that can't be read is answered in fixed
// words, its detail (which can name a path) only in the log (Ultron L6).
const UNREADABLE_SAYS = {
  UNREADABLE: "the board's archive could not be read; the server log says why",
  BOARD_UNREADABLE: 'the board could not be read, so nothing was brought back; the server log says why'
};
function archiveHttpError(err, log) {
  if (err instanceof ArchiveError && UNREADABLE_SAYS[err.code]) {
    log(`board: ${err.message}`);
    return new HttpError(err.status, UNREADABLE_SAYS[err.code]);
  }
  if (err instanceof ArchiveError) return new HttpError(err.status, err.message);
  if (err instanceof InvalidBoardError) return new HttpError(400, err.message);
  if (err?.code === 'BOARD_LOCKED') return boardLocked(err);
  return err;
}

// Acks (POST /api/acks) allowed in any one minute before a 429 (createHandler); an
// un-ack is never limited.
export const ACK_WRITES_PER_MINUTE = 10;

// The acks (lib/acks.mjs) when the server runs without a store: nothing is
// acknowledged, and a POST says so.
const NO_ACKS = { read: async () => [], add: null, remove: null };
// The waits (lib/needs-you.mjs) without a store: none, and the ingest says so.
const NO_NEEDS_YOU = { view: () => [], record: null };
// Local alerts (lib/local-alerts.mjs) without a store: none raised.
const NO_LOCAL_ALERTS = { view: () => [] };

// The ingest (README "What the ingest endpoints require"). What it takes becomes
// alerts, pushes and the approvals gate's inputs, so since 2026-11-12 it is served on
// a Unix socket of its own (lib/ingest-socket.mjs, createIngestHandler below), 0600 in
// the owner's 0700 folder: the file's mode keeps every other user out, whatever
// Tailscale Serve or any local forwarder does with the TCP port (Ultron's M1 on the
// loopback guard, 2026-11-11). The TCP port refuses every ingest post unread, from
// this machine too. The needs-you route's "legacy" transition on the TCP port (config's
// `ingest.tcp`) ran until the hooks had moved, was closed in config on 2026-11-26 and
// removed after a week with no post (board 4f457fe5); a leftover `ingest` key is
// ignored (lib/ingest-socket.mjs, ingestConfigLeftover).
export const INGEST_ROUTES = new Set(['/api/ingest/needs-you', '/api/ingest/exact-command', '/api/ingest/routine-chat', LOCAL_ALERT_ROUTE, LOCAL_ALERT_CLEAR_ROUTE, PROJECT_ALERT_ROUTE, COMING_ROUTE, READY_ROUTE, OWES_ROUTE, '/api/ingest/crons', '/api/ingest/projects', '/api/ingest/credits']);

// Any error a handler meets, as an answer. It must never propagate out of the
// handler, where an unhandled rejection would take the process (and the whole
// in-memory cache) down with it.
const answerError = (res, path, err) => {
  const status = err instanceof HttpError ? err.status : 500;
  if (status === 500) console.error('api error', path, err);
  if (status === 413 || err?.close) {
    // The client is still uploading; answer and hang up rather than
    // reading the rest of a body already refused.
    res.writeHead(status, { ...API_HEADERS, Connection: 'close' });
    return res.end(JSON.stringify({ error: String(err.message) }));
  }
  return json(res, status, { error: String(err?.message ?? err) });
};

// ---- the board's write guard and its one route, for both ways in (board ed679e56) ----
//
// The board is read and written on two listeners: the TCP port (createHandler) and the
// ingest's Unix socket (createIngestHandler). Both run the same route (createBoardRoute:
// the origin and content-type rules, the size cap, If-Match and the ETag, the 409s) behind
// a guard of their own (createBoardWriteGuard), and the only thing that differs is the
// rule the guard asks: `check`, which each handler is made with and no request can pick.
const BOARD_ROUTE = '/api/todos';
const UNACK_ROUTE = '/api/acks/<key>';

// A guard over one rule. `check(req)` is the rule (lib/board-token.mjs: `check` for the
// TCP port, `checkSocket` for the socket), or null for a server with no check, where
// every write is taken as before. `caller(req)` gives the fixed words a refused write's
// log line says of where it came from, never a header's value.
//
// `guardBoardWrite(req, res, path, { error })` answers who the write is by (`token`,
// `device` or `open`; null with no check), for the one rule that reads it: the bundle
// marker's (todos.mjs, markerRefusal). A write the check took also says so on every
// answer to it, in X-Board-Write-By (stampWriteBy, above; Ultron's 12-15 pre-review of
// board 1313b257), so a writer that sent the token can tell a write taken by it from one
// taken because the token is off. A refused write throws its HttpError: logged (the
// first of a route and reason at once, later ones counted), handed to `onBoardRefusal`
// by kind, and answered once its body has arrived. `refuse` is that refusal alone, for a
// verdict reached another way (createTokenOnTcpGuard). `firstLine` and `words` are the
// log's lines.
function createBoardWriteGuard({ check, caller, onBoardRefusal = null, log = console.log, clock, setTimer, firstLine = boardRefusalFirstLine, words = BOARD_REFUSAL_WORDS }) {
  const countBoardRefusal = createRefusalCounts({ log, ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}), words });
  let refusalNoticeFailed = false;
  const noteBoardRefusal = kind => {
    if (!onBoardRefusal) return;
    Promise.resolve().then(() => onBoardRefusal(kind)).then(() => { refusalNoticeFailed = false; }, err => {
      if (!refusalNoticeFailed) log(`board: a refused write's event failed (${err?.code ?? err?.name ?? 'error'}); the refusals are still logged`);
      refusalNoticeFailed = true;
    });
  };
  // How many refused writes are waiting on their bodies now (REFUSED_DRAINS_MAX at most).
  let draining = 0;
  const refuse = async (req, path, verdict, error = null) => {
    const reason = `${verdict.reason} (${caller(req)})`;
    countBoardRefusal(path, reason, firstLine(path, reason));
    noteBoardRefusal(verdict.kind);
    // The answer waits until the body it refuses has arrived (dropBody, above), unless
    // REFUSED_DRAINS_MAX refusals are waiting already: then it goes at once.
    if (draining < REFUSED_DRAINS_MAX) {
      draining += 1;
      try { await dropBody(req, BOARD_MAX_BODY); } finally { draining -= 1; }
    }
    throw new HttpError(verdict.status, verdict.kind === 'none' && error ? error : verdict.error);
  };
  const guardBoardWrite = async (req, res, path, { error = null } = {}) => {
    if (!check) return null;
    const verdict = await check(req);
    if (verdict.ok) {
      const by = typeof verdict.by === 'string' ? verdict.by : null;
      stampWriteBy(res, by);
      return by;
    }
    return refuse(req, path, verdict, error);
  };
  return { guardBoardWrite, refuse };
}

// GET and PUT /api/todos. Answers and returns true when the request was one of them;
// false for anything else, which the caller answers.
function createBoardRoute({ todos, guardBoardWrite }) {
  return async function boardRoute(req, res, path) {
    if (path !== BOARD_ROUTE) return false;
    if (req.method === 'GET') {
      const { todos: list, revision } = await todos.readState();
      json(res, 200, list, boardHeaders(revision));
      return true;
    }
    if (req.method === 'PUT') {
      const by = await guardBoardWrite(req, res, path);
      guardWrite(req);
      const ifMatch = parseIfMatch(req.headers?.['if-match']);
      // A browser always sends Origin on a PUT; curl, Node's and Bun's
      // fetch (Jarvis, the Claude Code mod) do not. So a browser write
      // with no revision is a page built before revisions existed, the
      // very stale tab that kept reverting Jarvis's edits: refuse it.
      // Its old code re-reads the board on any failed save, so the tab
      // shows the current board instead of saving its old one.
      if (ifMatch === null && req.headers?.origin) {
        throw new HttpError(428, 'this page is out of date: reload it before editing the board');
      }
      const body = await readBody(req, BOARD_MAX_BODY);
      try {
        const saved = await todos.save(body, { ifMatch: Array.isArray(ifMatch) ? ifMatch : null, by });
        json(res, 200, saved.todos, boardHeaders(saved.revision));
        return true;
      } catch (err) {
        // A board that cannot be held (unknown lane, bad priority, a due
        // date that is not YYYY-MM-DD) is the caller's mistake: say what
        // is wrong, write nothing.
        if (err instanceof InvalidBoardError) throw new HttpError(400, err.message);
        // A copy read before an archive move, sent with no If-Match (one with a
        // revision gets the 409 below first): it would bring archived items back
        // as copies. Refused the same way, so every writer re-reads.
        if (err instanceof ArchiveError && err.code === 'ARCHIVED') {
          const { revision } = await todos.readState();
          json(res, 409, { error: err.message, archived: err.ids, revision }, boardHeaders(revision));
          return true;
        }
        if (err?.code === 'BOARD_LOCKED') throw boardLocked(err);
        if (!(err instanceof StaleRevisionError)) throw err;
        json(res, 409, { error: 'the board changed since this copy was read', revision: err.current },
          boardHeaders(err.current));
        return true;
      }
    }
    return false;
  };
}

// The board on the ingest's socket: its read and its write, and nothing else of the
// board (the acks and the archive's bring-back stay the page's, on the TCP port). Only
// createIngestHandler makes one, so "this write came by the socket" is a fact of which
// handler ran: the rule asked is the socket's (`boardAuth.checkSocket`: the token and
// nothing else while it is on; every write refused, 503, while its file can't be used;
// open with no file), and no header, path or body field has a say in that. The route
// behind it is the TCP port's own, so the checks, the 1 MiB cap, If-Match, the ETag and
// X-Board-Write-By are the same.
//
// A request for the board that carries a proxy's header never came from a program on
// this machine talking to the socket itself: refused unread, whatever its method, before
// the token is looked at; the line names the header, never its value.
//
// Null without both a store and a check (an ingest handler made for the ingest alone, as
// in most tests): the socket then has no board route at all, never an unchecked one.
const SOCKET_PROXIED_ERROR = "the board's socket never takes a request that came through a proxy";
function createSocketBoard({ todos = null, boardAuth = null, onBoardRefusal = null, log = console.log, clock, setTimer }) {
  if (!todos || !boardAuth) return null;
  const { guardBoardWrite } = createBoardWriteGuard({ check: req => boardAuth.checkSocket(req), caller: () => BOARD_SOCKET_CALLER, onBoardRefusal, log, clock, setTimer });
  const boardRoute = createBoardRoute({ todos, guardBoardWrite });
  const countProxied = createRefusalCounts({ log, ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}), words: BOARD_REQUEST_REFUSAL_WORDS });
  return async function socketBoard(req, res, path) {
    if (path !== BOARD_ROUTE) return false;
    const proxied = proxyHeaderOf(req);
    if (proxied !== null) {
      const reason = `through a proxy (it carried ${proxied}; ${BOARD_SOCKET_CALLER})`;
      countProxied(path, reason, boardRequestRefusalFirstLine(path, reason));
      const refused = new HttpError(403, SOCKET_PROXIED_ERROR);
      refused.close = true;
      throw refused;
    }
    return boardRoute(req, res, path);
  };
}

// The TCP port takes no write token (board ed679e56). While the token's file is there,
// usable or not, any request on that port that carries the token's header is refused
// before any route, whatever it asked for, and the header's value is never read: the
// port a sandboxed command can reach then answers nothing about a guess, and a writer
// that sent its token to the wrong place hears so at once. The refusal is logged,
// counted and handed to `onBoardRefusal` as any refused write is. With no file nothing
// is refused, as before; and a request with no such header costs nothing here (the file
// is not looked at).
//
// server.mjs calls it first, ahead of every route on the port (the chat's, the Feed's,
// the pages'). Resolves true when it answered the refusal. `path` in its lines is one of
// the four write routes' fixed names or "another route", never the request's own path.
const TOKEN_ROUTE_NAMES = new Set([BOARD_ROUTE, '/api/acks', '/api/todos/archive/restore']);
const OTHER_ROUTE = 'another route';
const tokenRouteName = req => {
  let path = '';
  try { path = new URL(req.url, 'http://localhost').pathname; } catch { path = ''; }
  if (TOKEN_ROUTE_NAMES.has(path)) return path;
  return /^\/api\/acks\/.+$/.test(path) ? UNACK_ROUTE : OTHER_ROUTE;
};
export function createTokenOnTcpGuard({ boardAuth = null, onBoardRefusal = null, log = console.log, clock, setTimer } = {}) {
  const { refuse } = createBoardWriteGuard({ check: null, caller: boardCaller, onBoardRefusal, log, clock, setTimer, firstLine: boardRequestRefusalFirstLine, words: BOARD_REQUEST_REFUSAL_WORDS });
  return async function tokenOnTcp(req, res) {
    if (!boardAuth || !carriesBoardToken(req)) return false;
    const route = tokenRouteName(req);
    try {
      // The TCP port's own rule: with the header there it answers "open" (no file) or the
      // refusal, and never asks the device check.
      const verdict = await boardAuth.check(req);
      if (verdict.ok) return false;
      await refuse(req, route, verdict);
    } catch (err) {
      answerError(res, route, err);
    }
    return true;
  };
}

// The ingest routes themselves, shared by the socket and the TCP route's transition.
// Answers and returns true for a POST to an ingest route; false for anything else.
// `onBlock` hears a classifier block from the needs-you ingest (lib/approvals.mjs), and
// `onExact` a Bash command's exact text from the exact-command ingest; it answers
// "kept", "other" (not the lead's session) or "off".
// `onMoved` hears each needs-you event that is neither a block nor refused
// (lib/answered-elsewhere.mjs closes the page's cards when the lead's session moved on).
// `onRoutine` takes a routine's checked message for the chat (lib/routine-chat.mjs) and
// resolves to what became of it; without one (the chat is off) the route answers 503.
// `onLocalAlert` takes a checked local alert (lib/local-alerts.mjs, post) and resolves to
// `{ status, body, headers? }`; without one the route answers 503.
// `onLocalAlertClear` takes a checked clear (lib/local-alerts.mjs, clear: one exact key)
// and returns `{ status, body }`; without one its route answers 503.
// `onProjectAlert` takes a checked project alert (lib/project-alerts.mjs, post) and resolves
// to the 200's body; `projectAgents` is the roster's agents, the lead first. Without both
// the route answers 503.
// `onComing` takes a checked "a tap is coming" or its clear (lib/coming.mjs, post) and resolves to
// the 200's body; without one the route answers 503. `clock` is also what its time is held against.
// `onReady` takes a checked call to the list of builds that are ready (lib/ready.mjs, post) and
// resolves to `{ status, body }`; without one (the list is off in config) the route answers 503.
// `onOwes` takes a checked call to the list of what the lead owes the owner (lib/owes.mjs, post), with
// `onReady`'s answers; without one the route answers 503.
// `clock` and `setTimer` are the exact-command lines' hourly cap's (lib/line-cap.mjs).
function createIngestRoutes({ cache, needsYou = NO_NEEDS_YOU, log = console.log, onBlock = null, onExact = null, onMoved = null, onRoutine = null, onLocalAlert = null, onLocalAlertClear = null, onProjectAlert = null, projectAgents = null, onComing = null, onReady = null, readyOn = () => true, onOwes = null, clock, setTimer }) {
  const exactLine = createLineCap({ log, max: EXACT_LOG_MAX, summary: exactHeldLine, ...(clock ? { clock } : {}), ...(setTimer ? { setTimer } : {}) });
  // A local alert, its clear or a project alert never comes from behind a proxy, even on the
  // socket: refused unread, and the line names the header, never its value.
  const refuseProxied = (req, what, kind = 'local') => {
    const proxied = proxyHeaderOf(req);
    if (!proxied) return;
    log(`${kind}-alert: refused a ${what} that came through a proxy (${proxied})`);
    const refused = new HttpError(403, `a ${kind} alert${what === 'clear' ? '\'s clear' : ''} never comes through a proxy`);
    refused.close = true;
    throw refused;
  };
  return async function ingest(req, res, path) {
    if (req.method !== 'POST' || !INGEST_ROUTES.has(path)) return false;
    // A Claude Code hook posting that a session waits for a person, or moved on
    // (lib/needs-you.mjs). The body is the hook's own JSON, of which four fields are
    // read and the session's id is the only one kept (with the newest `at` per
    // session, to drop a post that arrives out of order).
    if (path === '/api/ingest/needs-you') {
      guardWrite(req);
      if (!needsYou.record) throw new HttpError(503, 'needs-you is not set up on this server');
      const checked = checkNeedsYou(await readBody(req));
      if (!checked.ok) throw new HttpError(400, checked.error);
      if (BLOCK_EVENTS.has(checked.value.event)) {
        // Log only, for the approvals gate: no wait opens or clears.
        // `true`: the Deny-only window opened; "parity": the lead's block, kept only as
        // the next card's reason for asking (lib/approvals.mjs, parity with the relay).
        const answer = onBlock ? onBlock(checked.value) : false;
        const took = answer === true;
        log(`needs-you: ${checked.value.event}${checked.value.tool ? ` (${checked.value.tool})` : ''}, ${took ? 'page approvals are Deny only for 15 minutes' : answer === 'parity' ? 'noted; no Deny-only window (approvals follow the relay)' : 'not the lead\'s session or approvals off, noted only'}`);
        json(res, 200, { ok: true, block: took });
        return true;
      }
      const { open, stale } = needsYou.record(checked.value, Date.now());
      log(needsYouLogLine(checked.value, open, stale));
      // A post that arrived out of order still says when its hook ran, which is all
      // the cards' close reads; a failure here never fails the hook's post.
      try { onMoved?.(checked.value); } catch (err) { log(`needs-you: the cards' close failed (${err?.code ?? err?.name ?? 'error'})`); }
      json(res, 200, stale ? { ok: true, open, stale: true } : { ok: true, open });
      return true;
    }

    // The report-only PermissionRequest hook (README "Approvals as buttons"): the exact
    // text of a Bash command the lead's session is about to ask about, for the
    // approvals gate to match to the relayed request (lib/exact-commands.mjs). The
    // command is kept in memory for two minutes when the gate wants it, and is never
    // logged: the log line says only what became of it.
    if (path === '/api/ingest/exact-command') {
      guardWrite(req);
      const checked = checkExactReport(await readBody(req, EXACT_MAX_BODY));
      if (!checked.ok) throw new HttpError(400, checked.error);
      let took = 'off';
      try { took = onExact ? onExact(checked.value) : 'off'; } catch { took = 'off'; }
      // At most EXACT_LOG_MAX lines an hour; the rest are counted into one line.
      exactLine(exactLogLine(took), exactOutcome(took));
      json(res, 200, { ok: true, kept: took === 'kept' });
      return true;
    }

    // A routine's message for the chat: the morning brief or the weekly digest
    // (lib/routine-chat.mjs). Display and push only; the text is never logged, and an
    // answer never repeats it.
    if (path === '/api/ingest/routine-chat') {
      guardWrite(req);
      if (!onRoutine) throw new HttpError(503, 'the chat is off');
      const checked = checkRoutinePost(await readBody(req, ROUTINE_BODY_MAX));
      if (!checked.ok) throw new HttpError(400, checked.error);
      const r = await onRoutine(checked.value);
      if (!r.ok) json(res, r.status, { error: r.error }, r.retryAfter ? { 'Retry-After': String(r.retryAfter) } : {});
      else json(res, 200, r);
      return true;
    }

    // A local script's alert for the paired devices and the page (lib/local-alerts.mjs),
    // when Discord can't be counted on. Never from behind a proxy, even on the socket:
    // refused unread, and the line names the header, never its value. The text is
    // never logged, and an answer never repeats it.
    if (path === LOCAL_ALERT_ROUTE) {
      refuseProxied(req, 'post');
      guardWrite(req);
      if (!onLocalAlert) throw new HttpError(503, 'local alerts are not set up on this server');
      const checked = checkLocalAlert(await readBody(req, LOCAL_ALERT_BODY_MAX));
      if (!checked.ok) throw new HttpError(400, checked.error);
      const r = await onLocalAlert(checked.value);
      json(res, r.status, r.body, r.headers ?? {});
      return true;
    }

    // A caller's "this alert's condition has ended" (board a29e2dbc): one alert, named
    // exactly by its kind and title or its key, goes, so its next post pushes again.
    // The same socket and guards as the post; a key not raised is a no-op.
    if (path === LOCAL_ALERT_CLEAR_ROUTE) {
      refuseProxied(req, 'clear');
      guardWrite(req);
      if (!onLocalAlertClear) throw new HttpError(503, 'local alerts are not set up on this server');
      const checked = checkLocalAlertClear(await readBody(req, LOCAL_ALERT_BODY_MAX));
      if (!checked.ok) throw new HttpError(400, checked.error);
      const r = await onLocalAlertClear(checked.value);
      json(res, r.status, r.body);
      return true;
    }

    // A push for another project's job (lib/project-alerts.mjs), whose text is already in the
    // Feed. The same guards as a local alert; the answer never repeats the request.
    if (path === PROJECT_ALERT_ROUTE) {
      refuseProxied(req, 'post', 'project');
      guardWrite(req);
      if (!onProjectAlert || !projectAgents) throw new HttpError(503, 'project alerts are not set up on this server');
      const body = await readBody(req, PROJECT_ALERT_BODY_MAX);
      const checked = checkProjectAlert(body, projectAgents);
      if (!checked.ok) throw new HttpError(400, checked.error);
      json(res, 200, await onProjectAlert(checked.value));
      return true;
    }

    // An approval card is about to come, or no longer is (lib/coming.mjs; NEXT §203). The same
    // guards; a refusal is in fixed words and repeats nothing of the request.
    if (path === COMING_ROUTE) {
      const proxied = proxyHeaderOf(req);
      if (proxied) {
        log(`coming: refused a post that came through a proxy (${proxied})`);
        throw Object.assign(new HttpError(403, 'this never comes through a proxy'), { close: true });
      }
      guardWrite(req);
      if (!onComing) throw new HttpError(503, 'a tap that is coming can\'t be shown on this server');
      const checked = checkComing(await readBody(req, COMING_BODY_MAX), (clock ?? Date.now)());
      if (!checked.ok) throw new HttpError(400, checked.error);
      json(res, 200, await onComing(checked.value));
      return true;
    }

    // The list of builds that are ready to start: an add, a drop or a read (lib/ready.mjs; NEXT
    // §207). The same guards; a refusal is in fixed words and repeats nothing of the request.
    if (path === READY_ROUTE) {
      const proxied = proxyHeaderOf(req);
      if (proxied) {
        log(`ready: refused a post that came through a proxy (${proxied})`);
        throw Object.assign(new HttpError(403, 'this never comes through a proxy'), { close: true });
      }
      guardWrite(req);
      // Off is off: the same answer with none, and while its row in Switches is off (asked each time).
      if (!onReady || !readyOn()) throw new HttpError(503, 'the ready list is off on this server');
      const checked = checkReady(await readBody(req, READY_BODY_MAX));
      if (!checked.ok) throw new HttpError(400, checked.error);
      const r = await onReady(checked.value);
      json(res, r.status, r.body);
      return true;
    }

    // What the lead owes the owner: an add, a done or a read (lib/owes.mjs). The same guards; a refusal
    // is in fixed words and repeats nothing of the request.
    if (path === OWES_ROUTE) {
      const proxied = proxyHeaderOf(req);
      if (proxied) {
        log(`owes: refused a post that came through a proxy (${proxied})`);
        throw Object.assign(new HttpError(403, 'this never comes through a proxy'), { close: true });
      }
      guardWrite(req);
      if (!onOwes) throw new HttpError(503, 'the list of what is owed is not set up on this server');
      const checked = checkOwes(await readBody(req, OWES_BODY_MAX), (clock ?? Date.now)());
      if (!checked.ok) throw new HttpError(400, checked.error);
      const r = await onOwes(checked.value);
      json(res, r.status, r.body);
      return true;
    }

    const feed = path.slice('/api/ingest/'.length);
    guardWrite(req);
    const body = await readBody(req);
    const checked = validateIngest(feed, body);
    if (!checked.ok) throw new HttpError(400, checked.error);
    cache.set('ingest' + feed[0].toUpperCase() + feed.slice(1), checked.value);
    json(res, 200, { ok: true });
    return true;
  };
}

// The ingest socket's handler (lib/ingest-socket.mjs listens with it): the ingest
// routes, and the board's read and write when `todos` and `boardAuth` are given
// (createSocketBoard, above; board ed679e56), and nothing else. No loopback guard: only a
// process running as the owner can open the socket, which is the whole check for the
// ingest; the board's write has the token's check on top while the token is on.
export function createIngestHandler(deps) {
  const ingest = createIngestRoutes(deps);
  const socketBoard = createSocketBoard(deps);
  return async function ingestHandler(req, res) {
    const path = new URL(req.url, 'http://unix').pathname;
    try {
      if (await ingest(req, res, path)) return;
      if (socketBoard && await socketBoard(req, res, path)) return;
      return json(res, 404, { error: 'not found' });
    } catch (err) {
      return answerError(res, path, err);
    }
  };
}

// `onAckNotice(notice, key)` hears the notice for each ack and renewal (lib/acks.mjs,
// ackNotice) with the alert's key, and pushes it through the notice limits
// (lib/ack-notice-limit.mjs, server.mjs); it is not awaited, so a slow push never holds
// the answer, and a failure is logged. `clock` is the write limit's time, for the tests.
// `loops()` is the heal runner's view (lib/heal-runner.mjs), read-only: GET /api/loops,
// and `loops` in /api/dashboard. Without it, both say the loops are not set up.
// `localAlerts` is lib/local-alerts.mjs's store: its `view(now)` joins the raised alerts
// (the strip, Needs you and acks); posts reach it on the ingest socket only.
// `approvalWaits(now)` is server.mjs's pageApprovalWaits (lib/approval-wait.mjs,
// pageWaits): `approvalWaits` in /api/dashboard, for the Now tab. `approvalsAnswered(now)` is
// its pageApprovalsAnswered (pageAnswered): the ones answered in JarvisOS whose call goes on.
// `boardAuth` is lib/board-token.mjs's check for the board's write routes (the PUT and
// the archive's bring-back) and the acks' (POST and DELETE): its `check(req)`, the TCP
// port's rule, says whether a write is taken. Without one (tests, a scratch server)
// every write is taken as before.
// `onBoardRefusal(kind)` hears each write that check refused, with the refusal's kind
// ('none' for a write that is not a paired device's, 'wrong' for one that carried a
// token, which this port never takes) and nothing of the request (server.mjs makes a
// rate-limited Control Room event of them); it is not awaited, and a failure is logged
// once until it works again.
// `discordSwitch()` is the Discord switch's watch's view (lib/discord-switch-watch.mjs):
// `discordSwitch` in /api/dashboard, `{ on, since }` and nothing else (whether Discord is
// switched off, and since when this server has seen it so), for the page's banner. Null,
// a view that isn't that shape, or one that throws (logged once until it works) leaves
// the key out, and the page shows no banner.
// `channelLine()` is the channel socket's word on whether the lead hears (lib/chat-socket.mjs),
// for GET /api/health; null, or one that throws, is "can't say" (lib/channel-health.mjs).
// `running()` is the commit this process started on and when, for the same answer.
// `onIngestRefusal({ route, proxied })` hears each ingest post this port refused (the
// route, and whether a proxy header came with it; nothing of the request else): server.mjs
// turns it into one alert a day (lib/ingest-refusal-alert.mjs). Same contract as
// `onBoardRefusal`: not awaited, a failure logged once until it works again.
export function createHandler({ cache, todos, config, archiveDays = null, acks = NO_ACKS, needsYou = NO_NEEDS_YOU, approvalWaits = null, approvalsAnswered = null, localAlerts = NO_LOCAL_ALERTS, boardAuth = null, onBoardRefusal = null, onIngestRefusal = null, log = console.log, onAckNotice = null, loops = null, discordSwitch = null, whatsLive = null, cardCount = null, channelLine = null, running = null, clock = () => Date.now(), setTimer = undefined }) {
  let switchFailed = false;
  const discordSwitchView = () => {
    if (typeof discordSwitch !== 'function') return null;
    try {
      const v = discordSwitch();
      switchFailed = false;
      return v !== null && typeof v === 'object' && typeof v.on === 'boolean' && Number.isFinite(v.since) ? { on: v.on, since: v.since } : null;
    } catch (err) {
      if (!switchFailed) log(`discord switch: the page's view failed (${err?.code ?? err?.name ?? 'error'}); the dashboard goes on without it`);
      switchFailed = true;
      return null;
    }
  };
  // What is live (lib/whats-live.mjs): what its last look found, never a read made here. One
  // that fails is left out, and the page says "not known".
  let liveFailed = false;
  const whatsLiveView = () => {
    if (typeof whatsLive !== 'function') return null;
    try {
      const v = whatsLive();
      liveFailed = false;
      return v;
    } catch (err) {
      if (!liveFailed) log(`what is live: the view failed (${err?.code ?? err?.name ?? 'error'}); the dashboard goes on without it`);
      liveFailed = true;
      return null;
    }
  };
  // The day's approval cards by kind (lib/card-count.mjs; NEXT §205): what it counted, never a
  // read made here. One that fails is left out, and Before bed then says nothing of it.
  let countFailed = false;
  const cardCountView = () => {
    if (typeof cardCount !== 'function') return null;
    try {
      const v = cardCount();
      countFailed = false;
      return v !== null && typeof v === 'object' && Array.isArray(v.days) ? { days: v.days } : null;
    } catch (err) {
      if (!countFailed) log(`card-count: the view failed (${err?.code ?? err?.name ?? 'error'}); the dashboard goes on without it`);
      countFailed = true;
      return null;
    }
  };
  const emptyLoops = (status, why) => ({ status, why, open: [], quiet: [], held: [], recent: [], weeks: [], generatedAt: Date.now() });
  // A view that throws must not take /api/dashboard down with it (Ultron's L5, 11-13): the
  // panel says the view failed, and the log says so once until it works again.
  let loopsFailed = false;
  const loopsView = () => {
    if (!loops) return emptyLoops('unset', 'this server has no heal runner');
    try {
      const view = loops();
      loopsFailed = false;
      return view;
    } catch (err) {
      if (!loopsFailed) log(`loops: the view failed (${err?.code ?? err?.name ?? 'error'}); the dashboard goes on without it`);
      loopsFailed = true;
      return emptyLoops('off', "the heal runner's view failed; the server log has the error");
    }
  };
  // The Now tab's approval waits (lib/approval-wait.mjs, pageWaits; board c096fc21), only
  // in /api/dashboard: the alerts still read `needsYou`. Null leaves the key out, and the
  // page then reads `needsYou` as it did: with no `approvalWaits` set (tests, an older
  // caller) or a view that throws (logged once until it works again).
  let waitsFailed = false;
  const approvalWaitsView = now => {
    if (typeof approvalWaits !== 'function') return null;
    try {
      const list = approvalWaits(now);
      waitsFailed = false;
      return Array.isArray(list) ? list : null;
    } catch (err) {
      if (!waitsFailed) log(`approval-wait: the page's view failed (${err?.code ?? err?.name ?? 'error'}); the Now tab reads the hooks' waits until it works`);
      waitsFailed = true;
      return null;
    }
  };
  // The ones answered here (board 383b8656), beside them. One that fails is left out: the page
  // then says nothing of an answer, and the waits above are right without it.
  let answeredFailed = false;
  const approvalsAnsweredView = now => {
    if (typeof approvalsAnswered !== 'function') return null;
    try {
      const list = approvalsAnswered(now);
      answeredFailed = false;
      return Array.isArray(list) ? list : null;
    } catch (err) {
      if (!answeredFailed) log(`approval-wait: the answered ones could not be read (${err?.code ?? err?.name ?? 'error'}); the page leaves them out until they can`);
      answeredFailed = true;
      return null;
    }
  };
  const panels = now => {
    const payload = {};
    for (const key of PANELS) payload[key] = cache.get(key, now);
    // The sessions waiting on a person (lib/needs-you.mjs): who, kind, since and a
    // key, nothing else. Built here, not cached, so a cleared wait goes at once.
    payload.needsYou = needsYou.view(now);
    return payload;
  };
  // The alerts as raised, before any acknowledgement: the local scripts' alerts first
  // (newest first; lib/local-alerts.mjs), then the panels'.
  const raisedFrom = (payload, now) => [...localAlerts.view(now), ...buildAlerts(payload, config, now)];
  const rawAlerts = now => raisedFrom(panels(now), now);
  // An ingest post on this port is refused before its body is read, and answered with
  // Connection: close (like a 413), so the unread body is never drained. A route and
  // reason's first refusal is logged at once; later ones are counted, at most one line
  // an hour per route and reason (lib/refusal-counts.mjs), so a flood doesn't fill the
  // log and a repeat isn't silent. A line names a header, never its value.
  const countRefusal = createRefusalCounts({ log, clock, ...(setTimer ? { setTimer } : {}) });
  const refuse = (path, reason, line, words) => {
    countRefusal(path, reason, line);
    const refused = new HttpError(403, words);
    refused.close = true;
    throw refused;
  };
  const SOCKET_ONLY = 'the ingest takes posts on its Unix socket only (README, "What the ingest endpoints require")';
  // Each refused ingest post, as its route and whether it came through a proxy, for the
  // day-limited alert (lib/ingest-refusal-alert.mjs; server.mjs). Not awaited, so the
  // refusal's answer never waits on a send; a failure is logged once until one works.
  let ingestNoticeFailed = false;
  const noteIngestRefusal = (route, proxied) => {
    if (!onIngestRefusal) return;
    Promise.resolve().then(() => onIngestRefusal({ route, proxied })).then(() => { ingestNoticeFailed = false; }, err => {
      if (!ingestNoticeFailed) log(`ingest: a refused post's alert failed (${err?.code ?? err?.name ?? 'error'}); the refusals are still logged`);
      ingestNoticeFailed = true;
    });
  };

  // The board's write token (lib/board-token.mjs; board aa307679): first on every board
  // write route, before the origin and content-type rules, so a write the token refuses
  // is always the one counted (the login's order on the chat's routes). With no token
  // file the check passes everything and the routes go on exactly as before. A refusal
  // is answered in the check's fixed words and logged the way an ingest refusal is: the
  // first of a route and reason at once, later ones counted. No line or answer holds a
  // header's value. The refusal is answered once the body it refuses has arrived (dropBody,
  // above: read to its end and dropped, five seconds at most, a few at a time), with no
  // `Connection: close`: a writer that is still sending a large board must read the
  // answer, never a broken pipe.
  //
  // The acks' two write routes stand behind the same check (board 3ad5dadb, Ultron's M2):
  // an ack quiets a live alert's push, so with the token on it takes a paired device
  // only, and with no file it is taken as before. `path` is the route as the log
  // names it, fixed words (an un-ack's is `/api/acks/<key>`, never the key); `error`
  // replaces the board's words for a write that is not a paired device's.
  // Each refusal is also handed to `onBoardRefusal` (board e5e837ed, L2), kind only.
  //
  // This is the TCP port's handler, so its writes are judged by the TCP port's rule
  // (`boardAuth.check`: a paired device, never a token; lib/board-token.mjs) and by no
  // other. Which rule runs is fixed here, by the handler, and nothing a request sends
  // can change it; the socket's handler (createIngestHandler) fixes its own.
  const { guardBoardWrite } = createBoardWriteGuard({ check: boardAuth ? req => boardAuth.check(req) : null, caller: boardCaller, onBoardRefusal, log, clock, setTimer });
  const boardRoute = createBoardRoute({ todos, guardBoardWrite });

  // A plain limit on acks (POST /api/acks), Ultron's 11-12 medium: at most
  // ACK_WRITES_PER_MINUTE in any minute, then a 429 with Retry-After and words the page
  // shows ("Couldn't save: …"). Counted after the origin guard and before the body is
  // read, refused ones included, so a loop of bad requests is held too. An un-ack
  // (DELETE) is never limited or counted (Ultron's 11-12 low): it only makes an alert
  // visible again, and a local loop must never stop the page from un-acking. The
  // notices have their own limits on top.
  const ackWrites = [];
  const ackWriteRefusal = () => {
    const now = clock();
    while (ackWrites.length && now - ackWrites[0] >= 60e3) ackWrites.shift();
    if (ackWrites.length >= ACK_WRITES_PER_MINUTE) {
      return Math.max(1, Math.ceil((ackWrites[0] + 60e3 - now) / 1000));
    }
    ackWrites.push(now);
    return 0;
  };
  // A refused ack is one log line (board e7427be1's scope add, 11-26: Jeff's taps on
  // Save left no trace, since only a saved ack was logged): its status and the server's
  // own fixed words, never the note or the key; each reason at most once a minute.
  const ackRefusalSaid = new Map();
  const withAckRefusalLog = async fn => {
    try { return await fn(); } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      const words = err instanceof HttpError ? String(err.message).slice(0, 160) : (err?.code ?? err?.name ?? 'error');
      const now = clock();
      const said = ackRefusalSaid.get(words);
      if (said === undefined || now - said >= 60e3) {
        ackRefusalSaid.set(words, now);
        if (ackRefusalSaid.size > 50) ackRefusalSaid.delete(ackRefusalSaid.keys().next().value);
        log(`ack: refused (${status}: ${words})`);
      }
      throw err;
    }
  };
  // Logged at most once a minute, so a flood doesn't fill the log either.
  let ackRefusalLoggedAt = -Infinity;
  const tooManyAckWrites = (res, wait) => {
    const now = clock();
    if (now - ackRefusalLoggedAt >= 60e3) {
      ackRefusalLoggedAt = now;
      log(`ack: refusing acks, more than ${ACK_WRITES_PER_MINUTE} in a minute`);
    }
    return json(res, 429, { error: `too many acknowledgements this minute (at most ${ACK_WRITES_PER_MINUTE}); try again in ${wait} s` },
      { 'Retry-After': String(wait), Connection: 'close' });
  };

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;

    try {
      // The watchdog's self-check. Touches nothing but the listener itself:
      // the question it answers is "is anyone answering this port". A caller on this
      // machine is also told whether the lead's channel is connected (lib/channel-health.mjs).
      if (req.method === 'GET' && path === '/api/health') return json(res, 200, healthAnswer(req, channelLine, running));

      if (req.method === 'GET' && path === '/api/dashboard') {
        const now = Date.now();
        let payload = panels(now);
        // A hardcoded 'ok' claimed a source that may not exist: with no
        // config.json the plan and credits panels rendered nothing at all under
        // their labels, with no marker saying why.
        const missing = config?.present === false;
        // `plan.renews` in config is an anchor date, not necessarily the next
        // real renewal — it can be (and today, is) in the future, or it can
        // be a date that has since passed. The next-on-or-after date is
        // computed once, here, server-side where it is unit-testable, and
        // shipped as `plan.nextRenewal` so the client renders one
        // already-resolved value instead of recomputing (and potentially
        // re-deriving it wrong) on every device that opens the page.
        const planData = config?.plan
          ? { ...config.plan, nextRenewal: nextRenewalDate(config.plan.renews, config.plan.cycle, now) }
          : null;
        payload.config = {
          data: pageConfig(config, planData),
          fetchedAt: now,
          status: missing ? 'unavailable' : 'ok',
          error: missing
            ? (config.error ?? 'no config.json on this machine — plan and credits have no source')
            : null
        };
        // An acknowledged alert (lib/acks.mjs) leaves `alerts` for `acked`, each
        // with its ack, and the covered cron, job and service entries gain `ack`.
        // Their verdicts don't change: `ok` stays false, `state` stays failed.
        const active = await acks.read(now);
        const { alerts, acked } = applyAcks(raisedFrom(payload, now), active, now);
        payload = decoratePayload(payload, acked, readRoster(config).jobs);
        payload.alerts = config.showAlertBanner ? alerts : [];
        payload.acked = config.showAlertBanner ? acked : [];
        payload.acks = active;
        payload.loops = loopsView();
        const waits = approvalWaitsView(now);
        if (waits !== null) payload.approvalWaits = waits;
        const answered = approvalsAnsweredView(now);
        if (answered !== null) payload.approvalsAnswered = answered;
        const sw = discordSwitchView();
        if (sw !== null) payload.discordSwitch = sw;
        const live = whatsLiveView();
        if (live !== null) payload.whatsLive = live;
        const counted = cardCountView();
        if (counted !== null) payload.cardCount = counted;
        payload.serverTime = now;
        return json(res, 200, payload);
      }

      // The self-healing loops (docs/design/2026-11-12-self-healing-loops.md, §6): what
      // is open, quiet, held and recently closed. Read-only; names only, no labels.
      if (req.method === 'GET' && path === '/api/loops') return json(res, 200, loopsView(), { 'Cache-Control': 'no-store' });
      // A tap on a heal card is the chat's (lib/heal-routes.mjs: it needs a paired approver
      // device). It reaches this handler only while the chat is off.
      if (req.method === 'POST' && /^\/api\/loops\/[^/]+\/(approve|decline)$/.test(path)) {
        throw new HttpError(403, "a heal card's buttons need the chat's paired devices, and the chat is off on this server");
      }

      // Acknowledging a known miss (docs/design/2026-11-10-jarvis-os-home.md, §6).
      // With no write token file, anyone who reaches the page may ack: the tailnet,
      // which is the owner's own devices, and a script on this machine. With the token
      // on (lib/board-token.mjs; board 3ad5dadb), an ack and an un-ack need the token or
      // a paired device, checked first, before the limit counts the request (so refused
      // ones can't use up the minute's acks) and before the body is read. Reading the
      // list stays open. Then the board's guards, a 4 KB body, and the key must name an
      // alert raised NOW, so nothing can be acked in advance.
      if (path === '/api/acks') {
        if (req.method === 'GET') return json(res, 200, await acks.read(Date.now()));
        if (req.method === 'POST') await guardBoardWrite(req, res, path, { error: ACK_NO_TOKEN_ERROR });
        // Past the token: a refusal from here on is the ack's own, with its own line.
        if (req.method === 'POST') return await withAckRefusalLog(async () => {
          guardWrite(req);
          if (!acks.add) throw new HttpError(503, 'acknowledgements are not set up on this server');
          const wait = ackWriteRefusal();
          if (wait) return tooManyAckWrites(res, wait);
          // A browser sends Origin on every POST; a script on this machine sends none.
          const checked = checkAckRequest(await readBody(req, ACK_MAX_BODY), { fromPage: Boolean(req.headers?.origin) });
          if (!checked.ok) throw new HttpError(400, checked.error);
          const now = Date.now();
          const alert = rawAlerts(now).find(a => a.key === checked.value.key) ?? null;
          if (!alert) throw new HttpError(404, 'no such alert is raised now: only a live alert can be acknowledged');
          const made = makeAck(alert, checked.value, now);
          if (!made.ok) throw new HttpError(400, made.error);
          const list = await acks.add(made.value, now);
          // The entry as stored: addAck counts a renewal of the same failure.
          const stored = list.find(a => a.key === made.value.key) ?? made.value;
          log(ackLogLine(stored));
          if (onAckNotice) {
            Promise.resolve()
              .then(() => onAckNotice(ackNotice(stored, now, { via: req.headers?.origin ? 'page' : 'script' }), stored.key))
              .catch(err => log(`ack: the notice failed (${err?.code ?? err?.name ?? 'error'})`));
          }
          return json(res, 200, list);
        });
      }
      const unack = path.match(/^\/api\/acks\/(.+)$/);
      if (unack && req.method === 'DELETE') {
        await guardBoardWrite(req, res, UNACK_ROUTE, { error: ACK_NO_TOKEN_ERROR });
        guardDelete(req);
        if (!acks.remove) throw new HttpError(503, 'acknowledgements are not set up on this server');
        let key;
        try { key = decodeURIComponent(unack[1]); } catch { throw new HttpError(400, 'the key is not valid URL encoding'); }
        if (!isAckKey(key)) throw new HttpError(400, 'the key must be one line of at most 200 characters');
        const list = await acks.remove(key, Date.now());
        log(unackLogLine(key));
        return json(res, 200, list);
      }

      // The board's read and write (createBoardRoute, above): the same route the socket
      // serves, behind this handler's own guard.
      if (await boardRoute(req, res, path)) return;

      // The done-lane archive (board 17924110; todos.mjs). Reading it is open like the
      // board; bringing an item back is a write with the board's guards (the write
      // token's check included), and answers like a PUT: the board as written, with
      // its new ETag.
      if (path === '/api/todos/archive' && req.method === 'GET') {
        if (!todos.archived) throw new HttpError(503, 'the archive is not set up on this server');
        // A page at a time (Ultron L5): ?offset=0&limit=50, newest finished first.
        const query = new URL(req.url, 'http://localhost').searchParams;
        const offset = query.has('offset') ? Number(query.get('offset')) : 0;
        const limit = query.has('limit') ? Number(query.get('limit')) : ARCHIVE_PAGE_DEFAULT;
        if (!Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > ARCHIVE_PAGE_MAX) {
          throw new HttpError(400, `offset must be a whole number from 0, and limit one from 1 to ${ARCHIVE_PAGE_MAX}`);
        }
        try {
          // `days` is the setting (null: off, nothing new moves), so the page can say when
          // a Done item moves; `total` the archive's count; `items` this page of it.
          // ?id= asks for one item's copies, for a board address whose item has moved here.
          const page = await todos.archived({ offset, limit, id: query.get('id') });
          return json(res, 200, { days: archiveDays, ...page }, { 'Cache-Control': 'no-store' });
        } catch (err) {
          throw archiveHttpError(err, log);
        }
      }
      if (path === '/api/todos/archive/restore' && req.method === 'POST') {
        const by = await guardBoardWrite(req, res, path);
        guardWrite(req);
        if (!todos.unarchive) throw new HttpError(503, 'the archive is not set up on this server');
        const body = await readBody(req);
        const ids = body?.ids;
        const okId = id => (typeof id === 'string' && id !== '' && id.length <= 200) || (typeof id === 'number' && Number.isFinite(id));
        if (!Array.isArray(ids) || ids.length === 0 || ids.length > RESTORE_MAX_IDS || !ids.every(okId)) {
          throw new HttpError(400, `the body must be { "ids": [...] } with 1 to ${RESTORE_MAX_IDS} item ids`);
        }
        try {
          const saved = await todos.unarchive(ids, { by });
          log(`board: ${saved.returned.length} item${saved.returned.length === 1 ? '' : 's'} brought back from the archive`);
          return json(res, 200, saved.todos, boardHeaders(saved.revision));
        } catch (err) {
          throw archiveHttpError(err, log);
        }
      }

      // The ingest lives on its socket (createIngestHandler). Here every ingest post is
      // refused unread, from this machine too, and a GET falls through to the 404. One
      // that came through a proxy (Serve, from the tailnet) has a reason of its own, so
      // the log tells the two apart (board 01c73164, Ultron's L3 of 12-04); the line names
      // the header, never its value. Each refusal is also handed to `onIngestRefusal`.
      if (req.method === 'POST' && INGEST_ROUTES.has(path)) {
        const proxy = proxyHeaderOf(req);
        noteIngestRefusal(path, proxy !== null);
        if (proxy !== null) refuse(path, 'on the TCP port through a proxy', `ingest: refused a post to ${path} on the TCP port through a proxy (it carried ${proxy}; the ingest takes posts on its Unix socket only)`, SOCKET_ONLY);
        refuse(path, 'on the TCP port', `ingest: refused a post to ${path} on the TCP port (the ingest takes posts on its Unix socket only)`, SOCKET_ONLY);
      }

      return json(res, 404, { error: 'not found' });
    } catch (err) {
      // Anything that reaches here is a bug or a rejected request: either way it
      // answers with a status code (answerError).
      return answerError(res, path, err);
    }
  };
}
