// "Take me there" (lib/orbit/go-there.js): the button in one of Jarvis's messages that opens Chat's
// settings at a row or a part of them. Its words are the page's own, whatever the message says.
import { goLabel, placeOf } from '../lib/orbit/go-there.js';
import { DEVICE_WORDS } from '../lib/orbit/device-check.js';
import { holdTaps } from '../lib/orbit/after-close.js';
import { kind } from './deviceCheck.js';
import './go-there.css';

// The settings come up under the finger, so the second tap of a double tap does nothing in them.
export function GoThere({ text, onGo }) {
  const place = placeOf(text);
  return <button type="button" className="o-cbtn o-go" onClick={() => { holdTaps(); onGo(place); }}>{goLabel(place, DEVICE_WORDS[kind])}</button>;
}
