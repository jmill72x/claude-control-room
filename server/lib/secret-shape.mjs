// A small check for text that looks like it carries a credential, for the chat
// (the lead's replies, jarvis-os-chat-spec.md and the channel review's point 5).
// Pattern names only ever leave this file: never the match.
const PATTERNS = [
  ['an Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ['an OpenAI-style key', /\bsk-[A-Za-z0-9]{32,}\b/],
  ['a GitHub token', /\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}/],
  ['a Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['an AWS access key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['a private key block', /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY-----/],
  ['a Discord webhook', /discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,}/],
  ['a bearer token', /\bBearer\s+[A-Za-z0-9._-]{30,}/],
  ['a Tailscale key', /\btskey-[a-z]+-[A-Za-z0-9]{10,}/]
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
  ['an OpenAI-style key', /(?<![\w-])sk-[\w-]{20}/],
  ['a GitHub token', /gh[pousr]_[A-Za-z0-9]{20}|github_pat_\w{20}/],
  ['an AWS access key', /AKIA[0-9A-Z]{16}/],
  ['a private key block', /-----BEGIN (?:[A-Z ]{1,40} )?PRIVATE KEY(?: BLOCK)?-----/],
  ['a Discord webhook', /discord(?:app)?\.com\/api\/(?:v\d{1,3}\/)?webhooks\/\d{1,25}\/[\w-]{20}/],
  ['a Discord bot token', /(?<![A-Za-z0-9])[MNO][A-Za-z0-9]{22,31}\.[\w-]{6}\.[\w-]{27}/],
  // The address of ntfy's own guide (docs.ntfy.sh/…) is not a topic's.
  ['an ntfy topic address', /(?<![\w.-])ntfy\.sh\/[\w-]{8}/i],
  ['a Cloudflare token', /(?<![\w-])cf(?:ut|at|k)_[\w-]{40}/],
  ['a Tailscale key', /(?<![A-Za-z0-9])tskey-[a-z]{1,20}-[A-Za-z0-9]{6,64}-[A-Za-z0-9]{10}/],
  ['an npm token', /(?<![A-Za-z0-9])npm_[A-Za-z0-9]{36}/],
  ['a Google key', /(?<![A-Za-z0-9])(?:AIza[\w-]{35}|ya29\.[\w-]{20})/],
  ['a signed web token', /(?<![A-Za-z0-9])eyJ[\w-]{10,256}\.eyJ[\w-]{10,65536}\.[\w-]{10}/],
  ['a Stripe key', /(?<![A-Za-z0-9])[sr]k_live_[A-Za-z0-9]{16}/],
  ['a GitLab token', /(?<![A-Za-z0-9])glpat-[\w-]{20}/]
];

const named = (patterns, text) => {
  const s = String(text ?? '');
  return [...new Set(patterns.filter(([, re]) => re.test(s)).map(([name]) => name))];
};
export const secretShapes = text => named(PATTERNS, text);
export const fileSecretShapes = text => named(FILE_PATTERNS, text);
