// At night an alert that can wait makes no sound (docs/readme/a-quiet-night.md, which names the sources).
//
// Its push goes at once, as by day, and shows on the lock screen; its notification has `silent: true`, for
// which iOS sets no sound (WebKit's webpushd, platformShouldPlaySound). Nothing is held back, so
// nothing can be lost in a restart. iOS allows no push that shows nothing at all, and the Urgency header
// says only how soon a push is delivered, never whether it sounds.
//
// Only an alert that says itself that it can wait: a local or a project's alert with the severity "info", and
// the device copy of an alert whose ntfy priority is low or min. Every other push, one with an unknown
// severity and any kind added later sounds as before.
import { isCardNight } from './night-card.mjs';

// The way back: false, and restart the server (and take the sentence out of web/src/lib/orbit/push.js).
export const QUIET_NIGHT_ON = true;

export function canWait(kind, body) {
  if (kind === 'alert' || kind === 'project') return body?.severity === 'info';
  return kind === 'alert-copy' && body?.urgent === false;
}

// The hours are the night of lib/night-card.mjs, 23:00 to 07:00 by this server's clock. A time that can't be
// read is no night.
export const goesQuiet = (kind, body, at, on = QUIET_NIGHT_ON) => on === true && canWait(kind, body) && isCardNight(at);

// The same push without its sound. The payload given is left as it was.
export const silenced = payload => ({ ...payload, notification: { ...payload.notification, silent: true } });
