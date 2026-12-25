// "Take me there" (lib/orbit/go-there.js): the button in one of Jarvis's messages that opens Chat's
// settings at a row or a part of them, or his open questions one at a time (useGoThrough.js). Its words are
// the page's own, whatever the message says.
import { goLabel, placeOf } from '../lib/orbit/go-there.js';
import { DEVICE_WORDS } from '../lib/orbit/device-check.js';
import { holdTaps } from '../lib/orbit/after-close.js';
import { kind } from './deviceCheck.js';
import { useThrough } from './useGoThrough.js';
import './go-there.css';

// What it opens comes up under the finger, so the second tap of a double tap does nothing there.
export function GoThere({ text, onGo }) {
  const place = placeOf(text);
  const through = useThrough();
  if (place.run) return through && <button type="button" className="o-cbtn o-go" onClick={e => { holdTaps(); through.open(place.run, e.currentTarget); }}>{through.label(place.run)}</button>;
  return <button type="button" className="o-cbtn o-go" onClick={() => { holdTaps(); onGo(place); }}>{goLabel(place, DEVICE_WORDS[kind])}</button>;
}
