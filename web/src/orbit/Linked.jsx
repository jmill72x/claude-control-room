import { linked } from '../lib/orbit/links.js';

// A question's own words, with its web links to tap (src/lib/orbit/links.js has the rules: http
// and https alone, plain characters, and the site it opens is the one written). Each opens
// outside the app, sends no address of this page with it, and has its site after it, drawn as
// the browser will open it. The words are drawn as text, never as markup. `links` is the card's
// own word that it may have any (linksFit). A link and its note each read left to right on their
// own, whatever stands around them, so words in another direction can't turn them around.
export function Linked({ text, links }) {
  if (links !== true) return text;
  return linked(text).map((p, i) => (p.href
    ? <a key={i} dir="ltr" className="o-link" href={p.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{p.text}{' '}<span dir="ltr" className="o-link-site">(opens {p.site})</span></a>
    : <span key={i}>{p.text}</span>));
}
