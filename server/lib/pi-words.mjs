// The five messages the Pi sends by itself while this Mac can't: their words, where a tap goes, how long the
// push service keeps each for a phone that is away, and how urgent it is. The Pi never sees these words: it
// gets each message encrypted (lib/pi-pack.mjs). No imports, so that lib/chat-push.mjs can read them.
//
// A title is short enough for one line of a lock screen, and title and body say it all by themselves: the
// phone may show the message and then open nothing. The addresses and the tag are those of
// docs/readme/when-jarvisos-is-down.md, whose table of these words a test holds to this list.
const DAY_S = 24 * 3600;
const NOTHING = 'nothing reaches Jarvis: not the Claude app, not Termius.';
export const PI_TAG = 'jos-down';
export const PI_MESSAGES = Object.freeze({
  // All the Pi knows is that nothing answers, so the body says what else it may be.
  off: { title: 'The Mac mini is off', body: `Or it has no network. Check its power and the Wi-Fi. Until it is back, ${NOTHING}`, at: '#down/off', ttl: DAY_S, urgency: 'high' },
  // "At its keyboard": the one place that is surely this Mac.
  unlock: { title: 'The Mac mini needs your password', body: `It has restarted. Type the password at its keyboard. Until then, ${NOTHING}`, at: '#down/unlock', ttl: DAY_S, urgency: 'high' },
  login: { title: 'The Mac mini needs you to log in', body: `Log in at its keyboard. Jarvis starts after that. Until then, ${NOTHING}`, at: '#down/login', ttl: DAY_S, urgency: 'high' },
  // The Pi knows that the Mac answers, not that Jarvis does.
  back: { title: 'The Mac mini is back', body: 'It answers again. Jarvis can take a few minutes to start.', at: '#overview', ttl: 3600, urgency: 'normal' },
  test: { title: 'A test from the Pi', body: 'Nothing is wrong. The Pi sent this by itself, without the Mac mini.', at: '#overview', ttl: 600, urgency: 'high' }
});
