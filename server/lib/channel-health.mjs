// What GET /api/health answers (routes.mjs), and to whom. NEXT §190; the first build of
// retiring Discord: the lead's own checks ask here whether he can hear, where they used to
// ask the Discord plugin.
//
//   a caller on this machine   {"ok":true,"channel":{"connected":true|false,"since":<ISO time>,"version":<text or null>}}
//   the same, nothing to say   {"ok":true,"channel":null}: the chat is off, did not start, or broke
//   anyone else                {"ok":true}, to the byte what it always was
//
// A caller on this machine also gets `"server":{"commit":<seven letters or null>,"startedAt":<ISO
// time or null>}`: the commit this process started on, so that a check that waits for an update
// can see it arrive. Nobody else does: the repo is public, so a commit tells which version runs
// here, and with it which later fix is missing. Null is "can't say", never a failed answer. A
// reader waits for the commit it expects, or a later start; null is neither.
//
// `connected` is lib/chat-socket.mjs's channelLine: the stream the owner's messages go down
// is open and its heartbeat is under 45 seconds old. `null` is "can't say", which the
// reader (jarvis's LINE_PROBE) never takes for deaf: restarting the lead would not mend a
// server whose chat is off.
//
// The route needs no login and Tailscale Serve passes it on, and Serve is on this machine
// too, so the socket's address tells nobody apart. A caller on this machine names the
// server by a loopback Host and carries no header a proxy adds (lib/proxy-headers.mjs).
// Host is the client's own word, so a raw relay that lets its visitor write one, and adds
// no header, reads as local (lib/host-guard.mjs has the same limit): what it would learn is
// this one line, no message and no name.
//
// It reads memory only, never the store, and never throws: the watchdog exits the server
// when this route fails three times.
import { PROXY_HEADERS } from './proxy-headers.mjs';
import { shortCommit } from './heal.mjs';

const LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/i;
export const PLAIN_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,39}$/;

export const fromThisMachine = req => {
  const headers = req?.headers;
  return typeof headers?.host === 'string' && LOOPBACK_HOST.test(headers.host)
    && !PROXY_HEADERS.some(name => headers[name] !== undefined);
};

const isoTime = ms => {
  const d = new Date(typeof ms === 'number' ? ms : NaN);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

// `channelLine` gives { connected, since (epoch ms), version }, or null when there is no
// channel socket to ask. `running` gives { commit (the full one), startedAt (epoch ms) } of this
// process; without it there is no `server` in the answer.
export function healthAnswer(req, channelLine = null, running = null) {
  if (!fromThisMachine(req)) return { ok: true };
  return { ok: true, channel: channelPart(channelLine), ...(running === null ? {} : { server: serverPart(running) }) };
}

function channelPart(channelLine) {
  try {
    const line = channelLine?.();
    if (typeof line?.connected !== 'boolean') return null;
    // The version is the channel's own text: a plain one or nothing.
    const version = typeof line.version === 'string' && PLAIN_VERSION.test(line.version) ? line.version : null;
    return { connected: line.connected, since: isoTime(line.since), version };
  } catch {
    return null;
  }
}

function serverPart(running) {
  try {
    const now = running();
    return { commit: shortCommit(now?.commit), startedAt: isoTime(now?.startedAt) };
  } catch {
    return { commit: null, startedAt: null };
  }
}
