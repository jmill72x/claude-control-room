// "Discord is off for the feeds since …; they go to the Feed tab" (board bd50bcd2, Retire Discord
// Phase 1): a band under the alert strip on the Overview and the Feed tab while the
// Discord switch is on, from /api/dashboard's `discordSwitch` (lib/orbit/feed.js,
// discordBanner). On the Feed tab the words stay the same, without the link.
import { discordBanner } from '../lib/orbit/feed.js';

export function DiscordBanner({ sw, now, onFeed = false }) {
  const b = discordBanner(sw, now);
  if (!b) return null;
  return (
    <section className="o-discord-off" aria-label="Discord switch">
      <div className="o-wrap o-discord-off-inner">
        <p className="o-discord-off-text">
          <strong>{b.lead}</strong>; {onFeed ? `${b.rest}.` : <>they go to <a href="#feed">the Feed tab</a>.</>}
        </p>
      </div>
    </section>
  );
}
