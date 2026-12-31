// A small check for text that looks like it carries a credential, for the chat
// (the lead's replies, jarvis-os-chat-spec.md and the channel review's point 5).
// Pattern names only ever leave this file: never the match.
//
// A token may not start inside a word, but it may start right after a terminal's colour code,
// whose last letter would count as one: "[", ";" or ":", up to three digits and an m, or grep's
// "[K". Asking for that whole end, never for an "m" alone, keeps words out.
// Unlike jarvis/secrets.py, most runs stop at their least length: a yes or no needs no more.
const startsAfter = (inside, re) => new RegExp(`(?:(?<![${inside}])|(?<=\\[[mK]|[[;:]\\d{1,3}[mK]))(?:${re.source})`, re.flags);

// Cloudflare's (2026-12-31): each starts with words its maker gives it, so a false alarm, which
// here refuses a reply or hides a line of an alert, is rare. What needs a guess is in the files' list.
const PATTERNS = [
  ['an Anthropic key', startsAfter('\\w', /sk-ant-[\w-]{20}/)],
  ['an OpenAI-style key', startsAfter('\\w', /sk-[A-Za-z0-9]{32,}\b/)],
  ['a GitHub token', startsAfter('\\w', /(?:gh[pousr]|github_pat)_\w{20}/)],
  ['a Slack token', startsAfter('\\w', /xox[abprs]-[A-Za-z0-9-]{10}/)],
  ['an AWS access key', startsAfter('\\w', /(?:AKIA|ASIA)[A-Z0-9]{16}\b/)],
  ['a private key block', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
  ['a Discord webhook', /discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/],
  ['a bearer token', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['a Tailscale key', startsAfter('\\w', /tskey-[a-z]+-[A-Za-z0-9]{10}/)],
  // It may follow a line break written out (\n), as in a card's preview.
  ['a Cloudflare token', startsAfter('\\w-', /cf(?:ut|at|k|oat|ast)_[\w-]{40}/)],
  ['a Cloudflare token', /(?<=\\[nrt])cf(?:ut|at|k|oat|ast)_[\w-]{40}/],
  // What a connector runs on: base64 of {"a":"…, so it always starts like this. Also right after
  // a letter or a digit (a colour code, %3D). Then the credentials file and cert.pem in base64.
  ['a Cloudflare tunnel secret', /eyJ(?:hIjoi|BY2NvdW50VGFn|6b25lSUQi)[A-Za-z0-9]{40}/],
  // The secret after its own name (TunnelSecret, tunnel_secret): 32 bytes in base64, a slash
  // perhaps as \/. It must hold a digit and a letter past f, so that most paths and a git id are none.
  ['a Cloudflare tunnel secret', /tunnel[ _-]?secret[^a-z0-9\n]{1,30}(?=[^\s"']{0,40}\d)(?=[^\s"']{0,40}[g-z])(?:[a-z0-9+/]|\\{1,4}(?:\/|u002[bf])){40}/i],
  // cert.pem itself: its first line alone, which a note may quote, is none ([ ]: so this line is none).
  ['a Cloudflare tunnel secret', /-----BEGIN ARGO TUNNEL[ ]TOKEN-----(?:\s|\\[nr]){1,4}[A-Za-z0-9+/]{40}/]
];

// The rest of what the lead's own scan knows (jarvis/secrets.py), for the files the page opens
// whole (lib/papers.mjs). The chat keeps the shorter list: there a false alarm refuses a reply.
//
// A plan or a report is full of hashes, ids and file names, so each shape here starts with the
// words its maker gives it, and none is a bare run of letters. A Discord bot token has no such
// word: its first part is the bot's number in base64, which always starts with M, N or O and is
// letters and digits alone. A slug that starts "sk-" and runs on for 20 characters does count.
// Every run has an end, so no text of a paper's size is slow.
const FILE_PATTERNS = [
  ...PATTERNS,
  ['an OpenAI-style key', startsAfter('\\w-', /sk-[\w-]{20}/)],
  ['a GitHub token', /gh[pousr]_[A-Za-z0-9]{20}|github_pat_\w{20}/],
  ['an AWS access key', /AKIA[0-9A-Z]{16}/],
  ['a private key block', /-----BEGIN (?:[A-Z ]{1,40} )?PRIVATE KEY(?: BLOCK)?-----/],
  ['a Discord webhook', /discord(?:app)?\.com\/api\/(?:v\d{1,3}\/)?webhooks\/\d{1,25}\/[\w-]{20}/],
  ['a Discord bot token', startsAfter('A-Za-z0-9', /[MNO][A-Za-z0-9]{22,31}\.[\w-]{6}\.[\w-]{27}/)],
  // The address of ntfy's own guide (docs.ntfy.sh/…) is not a topic's.
  ['an ntfy topic address', startsAfter('\\w.-', /ntfy\.sh\/[\w-]{8}/i)],
  // Cloudflare's keys from before its prefixes: bare runs, so only after their own name. 40 hex
  // digits there are a git id ("Cloudflare token: <commit>"), and 40 characters need a digit
  // and a letter past f. An Access secret and an Origin CA key have a shape of their own.
  ['an old Cloudflare key', /(?:(?:cloudflare|cf)[ _-]?(?:(?:dns|zone|global|account|analytics|workers)[ _-]?){0,2}(?:api[ _-]?)?(?:token|key)|x-auth-key)[^a-z0-9\n:=]{0,20}[:=][^a-z0-9\n]{0,20}(?:[0-9a-f]{37,39}|[0-9a-f]{41,45}|(?=[\w-]{0,39}\d)(?=[\w-]{0,39}[g-z])[\w-]{40})(?![\w-])/i],
  ['an old Cloudflare key', /(?:cf|cloudflare)[_-]access[_-]client[_-]secret[^a-z0-9\n:=]{0,20}[:=][^a-z0-9\n]{0,20}[0-9a-f]{64}/i],
  ['an old Cloudflare key', startsAfter('A-Za-z0-9', /v1\.0-[0-9a-f]{24}-[0-9a-f]{100}/)],
  // Should Cloudflare change how a connector's token starts: any such run after its name.
  ['a Cloudflare tunnel secret', /(?:tunnel[_-]?token|service[^a-z0-9\n]{1,20}install)[^a-z0-9\n]{1,20}eyJ[a-z0-9]{40}/i],
  ['a Tailscale key', startsAfter('A-Za-z0-9', /tskey-[a-z]{1,64}-[A-Za-z0-9]{6,1024}-[A-Za-z0-9]{10}/)],
  ['an npm token', startsAfter('A-Za-z0-9', /npm_[A-Za-z0-9]{36}/)],
  ['a Google key', startsAfter('A-Za-z0-9', /AIza[\w-]{35}|ya29\.[\w-]{20}/)],
  // After a dash the header ends sooner, or a line of "-eyJ-eyJ…" is slow. A payload past its
  // end counts by that part alone; a header past its end is none, or a page's source map would be.
  ['a signed web token', startsAfter('\\w-', /eyJ[\w-]{10,16384}\.eyJ(?:[\w-]{10,65536}\.[\w-]{10}|[\w-]{65536})/)],
  ['a signed web token', /(?<![A-Za-z0-9])eyJ[\w-]{10,256}\.eyJ[\w-]{10,65536}\.[\w-]{10}/],
  ['a Stripe key', startsAfter('A-Za-z0-9', /[sr]k_live_[A-Za-z0-9]{16}/)],
  ['a GitLab token', startsAfter('A-Za-z0-9', /glpat-[\w-]{20}/)]
];

const named = (patterns, text) => {
  const s = String(text ?? '');
  return [...new Set(patterns.filter(([, re]) => re.test(s)).map(([name]) => name))];
};
export const secretShapes = text => named(PATTERNS, text);
export const fileSecretShapes = text => named(FILE_PATTERNS, text);
