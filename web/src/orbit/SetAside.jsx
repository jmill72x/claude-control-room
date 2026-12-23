import { ASIDE, ASIDE_WAITS, asideLine } from '../lib/orbit/out-box.js';
import { quoted, quoteLine } from '../lib/orbit/chat.js';
import { outBox, useOutBox } from './outBox.js';

// Over the message box: the message he set aside for Stepping out's (lib/orbit/out-box.js), and
// the one button that brings it back. It never comes back by itself, or a second tap on Send
// would send it. `busy` is a file or a voice note in the box that is not in the draft yet;
// `onBack` hears of the tap first, so the box can stay the height it is.
export function SetAside({ busy, messages, onBack }) {
  const { aside } = useOutBox();
  if (aside === null) return null;
  const can = !busy && outBox.canPutBack();
  return (
    <div className="o-aside" role="group" aria-label={ASIDE}>
      <span className="o-aside-words">
        <span className="o-chat-quote-who">{ASIDE}</span>
        <bdi className="o-aside-text">{asideLine(aside, quoteLine(quoted(messages, aside.replyTo)))}</bdi>
        {!can && <span className="o-chat-sub">{ASIDE_WAITS}</span>}
      </span>
      <button type="button" className="o-cbtn o-cbtn-small" disabled={!can} onClick={() => { onBack(); outBox.putBack(); }}>Put it back</button>
    </div>
  );
}
