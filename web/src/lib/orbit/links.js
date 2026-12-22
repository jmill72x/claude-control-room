// The web links in a question's own words (board f4d73848), so a step like "open the settings
// page" is one tap. The words are the board's, and agents can write to the board, so a link is
// made only where what he reads is where it goes:
// - http and https alone, spelled out. No other scheme, no label, no Markdown: the link's text
//   is its address, and the page writes the site after it as the browser will open it.
// - Plain characters throughout: a letter of another script that looks like one of ours, a
//   character that shows as nothing or a backslash makes it text. So does a name written in
//   punycode (xn--), which stands for such letters.
// - No name or password in front of the site ("https://bank.example@other.example").
// - The site as written is the site it opens: "bank%2eexample" is not what a reader sees.
// - Somewhere on the open web. A tap on a link to this Mac, JarvisOS itself or the home network
//   would send a request there from his device, so a bare number address (any, the private ones
//   among them), a name of one word, a name used at home (.local and its like) and a tailnet's
//   (*.ts.net) stay text. A public name that points at such an address can't be told from its words.
// - Nothing in the whole question that shows as nothing or turns the direction of the text
//   around (linksFit): one such character before a link can make it and its note read as others.
// Anything else stays the text it is, whole. Checked by web/test/orbit-links.test.js; Linked.jsx draws it.
import { linkTarget } from './markdown.js';
import { shownPieces } from './findings.js';

// Where a link's text ends: white space, a quote mark or an angle bracket.
const RUN = /https?:\/\/[^\s"<>“”„«»]+/gi;
const PLAIN = /^[\x21-\x7e]+$/;
const END = new Set(['.', ',', ';', ':', '!', '?', "'", '*', '_']);
const PAIRS = { ')': '(', ']': '[', '}': '{' };
const count = (s, ch) => s.split(ch).length - 1;

// Names that mean something at home and nowhere else, and a tailnet's.
const HOME = /(?:^|\.)(?:local|localhost|localdomain|lan|home|home\.arpa|internal|intranet|private|corp|ts\.net|tailscale\.net)$/;
function onTheWeb(hostname) {
  const h = hostname.replace(/\.+$/, '');
  // The URL parser has made any number address four dotted numbers by now, or [IPv6], which has no dot.
  return h.includes('.') && !/^[\d.]+$/.test(h) && !HOME.test(h);
}

// Whether a board item's question may have links at all: `t`'s title (or its whole text, when it
// has no title), what and why, the words the card shows, hold no hidden character.
export const linksFit = t => [t?.title, t?.title?.trim?.() ? '' : t?.text, t?.ask?.what, t?.ask?.why].every(s => typeof s !== 'string' || shownPieces(s).every(p => !p.hidden));

// The address without what the sentence put after it: a stop, or a bracket opened before it.
function trimmed(run) {
  let end = run.length;
  for (;;) {
    const ch = run[end - 1];
    const s = run.slice(0, end);
    if (END.has(ch) || (Object.hasOwn(PAIRS, ch) && count(s, ch) > count(s, PAIRS[ch]))) end -= 1;
    else return s;
  }
}

function linkOf(raw) {
  if (!PLAIN.test(raw) || raw.includes('\\')) return null;
  const target = linkTarget(raw);
  if (!target) return null;
  const url = new URL(target.href);
  const written = raw.replace(/^https?:\/\//i, '').split(/[/?#]/, 1)[0].toLowerCase();
  const port = url.protocol === 'https:' ? /:443$/ : /:80$/;
  if (written.replace(port, '') !== url.host || /(?:^|\.)xn--/.test(url.host) || !onTheWeb(url.hostname)) return null;
  return { text: raw, href: url.href, site: url.host };
}

// The text in parts, in order: { text } as it is, and { text, href, site } for a link.
export function linked(text) {
  const s = typeof text === 'string' ? text : '';
  const out = [];
  let from = 0;
  for (const m of s.matchAll(RUN)) {
    // The letters before it would be part of it ("xhttps://"): then it is a word, not a link.
    const before = s.slice(Math.max(0, m.index - 1), m.index);
    const link = /[\p{L}\p{N}]/u.test(before) ? null : linkOf(trimmed(m[0]));
    if (!link) continue;
    if (m.index > from) out.push({ text: s.slice(from, m.index) });
    out.push(link);
    from = m.index + link.text.length;
  }
  if (from < s.length) out.push({ text: s.slice(from) });
  return out;
}
