import { useEffect, useRef, useState } from 'react';
import { attachmentUrl } from './chatApi.js';
import { FileChip } from './FileChip.jsx';
import { useReducedMotion } from './useReducedMotion.js';
import { aboutFile } from '../lib/orbit/sent-file.js';
import { DID_NOT_PLAY, isLoop, playOnScreen } from '../lib/orbit/video.js';
import './video-file.css';

// A video of Jarvis's, in the message: it plays where it stands, muted at first, with the system's own controls. A short
// one plays by itself and repeats while it is on the screen, unless the device asks for less motion. Its box has one
// size from the start, so nothing moves when it loads or fails. One that failed (a lost connection is enough) waits for a tap
// to try again, and never tries by itself. Under it is the chip any file has, whose tap shares or downloads it
// (lib/orbit/sent-file.js).
export function VideoFile({ a, mine }) {
  const el = useRef(null);
  const [short, setShort] = useState(false);
  const [bad, setBad] = useState(false);
  const loops = !useReducedMotion() && short && !bad;
  useEffect(() => (loops && typeof IntersectionObserver !== 'undefined' ? playOnScreen(el.current, IntersectionObserver) : undefined), [loops]);
  // A film with no picture this browser can draw raises no error, but is 0 wide. Asked once its first picture is there:
  // before that a good one can be 0 wide too.
  const drawn = e => { if (e.currentTarget.videoWidth === 0) setBad(true); };
  const again = () => { setShort(false); setBad(false); };
  return (
    <div className="o-video">
      {bad
        ? <button type="button" className="o-video-box o-video-bad" onClick={again}>{DID_NOT_PLAY}</button>
        // From just past the start: iOS draws no first picture of a video that waits at 0. (data-noswipe: his finger on the time line changes no tab.)
        : <video ref={el} className="o-video-box" data-noswipe="" src={`${attachmentUrl(a.id)}#t=0.001`} controls playsInline muted loop={loops} preload="metadata" aria-label={aboutFile(a)} onLoadedMetadata={e => setShort(isLoop(e.currentTarget.duration))} onLoadedData={drawn} onError={() => setBad(true)} />}
      <span className="o-filechip-told" role="status">{bad ? DID_NOT_PLAY : ''}</span>
      <FileChip a={a} mine={mine} />
    </div>
  );
}
