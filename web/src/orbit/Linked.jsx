import { linked } from '../lib/orbit/links.js';
import { Named } from './IdName.jsx';

// A question's own words, with its web links to tap (src/lib/orbit/links.js has the rules: http
// and https alone, plain characters, and the site it opens is the one written). Each opens
// outside the app, sends no address of this page with it, and has its site after it, drawn as
// the browser will open it. The words are drawn as text, never as markup. `links` is the card's
// own word that it may have any (linksFit). A link and its note each read left to right on their
// own, whatever stands around them, so words in another direction can't turn them around.
//
// An item's number in them shows as its name (IdName.jsx), links or none; `flat`: with nothing to tap,
// in a list and in the sheet of a name. The numbers are found first, in the whole text, so no link is
// cut by one: an address has none (id-names.js). A file's name stays as it is written, where he decides.
export const Linked = ({ text, links, flat = false }) => <Named text={text} flat={flat} files={false} draw={links === true ? withLinks : null} />;
function withLinks(text) {
  return linked(text).map((p, i) => (p.href
    ? <a key={i} dir="ltr" className="o-link" href={p.href} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">{p.text}{' '}<span dir="ltr" className="o-link-site">(opens {p.site})</span></a>
    : <span key={i}>{p.text}</span>));
}
