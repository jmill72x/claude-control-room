import { deskRow } from '../lib/orbit/desks.js';
import { outsideOn, OUTSIDE_AT } from '../lib/orbit/outside.js';
import { useOutside } from './useOutside.js';
import { ChipSays } from './Outside.jsx';
import { proven } from './proven.js';
import './desks.css';

// The row of desks under Needs you: one line of chips, the ones with something for him first, that
// scrolls sideways when it is longer than the screen. Nothing until the board and config are read,
// and nothing on a config that names no area (lib/orbit/desks.js, deskRow).
// Under a chip stands what that project says of itself (lib/orbit/outside.js; OUTSIDE_AT takes it out).
export function Desks({ needs, payload, roster, posts, now }) {
  const outside = useOutside();
  const row = deskRow({ needs, roster, jobs: payload?.config?.data?.jobs ?? {}, posts, toPush: payload?.toPush });
  if (row.length === 0) return null;
  const says = key => (OUTSIDE_AT === 'chips' ? outsideOn(key, { outside, posts, now }) : []);
  return (
    <nav className="o-desks" aria-label="Desks">
      <ul className="o-desks-row">
        {row.map(d => ({ ...d, says: says(d.key) })).map(d => (
          <li key={d.key} className={d.says.length > 0 ? 'o-desk-says' : undefined}>
            <a id={d.id} className={`o-desk-chip${d.n > 0 ? ' o-desk-chip-on' : ''}`} href={d.href} onClick={() => proven('desks')}>
              <b dir="auto">{d.name}</b>{d.words && <span> · {d.words}</span>}
            </a>
            <ChipSays groups={d.says} />
          </li>
        ))}
      </ul>
    </nav>
  );
}
