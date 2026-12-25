import { useSyncExternalStore } from 'react';
import { toldKey } from '../lib/orbit/broke.js';
import { hear, isTold } from './broke.js';

const TOLD = 'Jarvis has been told.';

// After the words that say a part could not be drawn. Its room is there from the start, and the words
// only once the server has answered that Jarvis has it: so nothing moves when they come, an approval
// card's buttons under it least of all. An approval card says nothing of the kind (toldKey is null).
export function ToldOf({ kind, n = null }) {
  const key = toldKey(kind, n);
  const told = useSyncExternalStore(hear, () => key !== null && isTold(key));
  return key === null ? null : <span className={`o-net-told${told ? ' o-net-told-yes' : ''}`} aria-hidden={told ? undefined : true}> {TOLD}</span>;
}
