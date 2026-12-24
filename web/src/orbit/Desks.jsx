import { deskRow } from '../lib/orbit/desks.js';
import './desks.css';

// The row of desks under Needs you: one line of chips, the ones with something for him first, that
// scrolls sideways when it is longer than the screen. Nothing until the board and config are read,
// and nothing on a config that names no area (lib/orbit/desks.js, deskRow).
export function Desks({ needs, payload, roster, posts }) {
  const row = deskRow({ needs, roster, jobs: payload?.config?.data?.jobs ?? {}, posts, toPush: payload?.toPush });
  if (row.length === 0) return null;
  return (
    <nav className="o-desks" aria-label="Desks">
      <ul className="o-desks-row">
        {row.map(d => (
          <li key={d.key}>
            <a id={d.id} className={`o-desk-chip${d.n > 0 ? ' o-desk-chip-on' : ''}`} href={d.href}>
              <b dir="auto">{d.name}</b>{d.words && <span> · {d.words}</span>}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
