// A video of Jarvis's in the thread (docs/readme/a-video-in-chat.md): when it plays by itself, and its words.
// Plain functions, checked by web/test/orbit-video.test.js; drawn by VideoFile.jsx.

// A loop of "about 10 seconds": an encoder may add a few frames.
export const LOOP_MAX_S = 10.5;
export const isLoop = seconds => Number.isFinite(seconds) && seconds > 0 && seconds <= LOOP_MAX_S;
export const DID_NOT_PLAY = 'This video did not play. Tap to try again.';

// Plays `v` while at least half of it is on the screen, and pauses it otherwise. Answers what ends that. One he turned
// the sound on for is never started by the page. A refused start (Low Power Mode, say) leaves it standing with its controls.
export function playOnScreen(v, Observer) {
  const io = new Observer(seen => {
    if (seen.at(-1).intersectionRatio < 0.5) v.pause();
    else if (v.muted) v.play()?.catch(() => {});
  }, { threshold: 0.5 });
  io.observe(v);
  return () => { io.disconnect(); v.pause(); };
}
