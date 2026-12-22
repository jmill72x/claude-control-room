import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseAccountCredits } from '../lib/account-credits.mjs';

const STATE = join(homedir(), '.claude.json');

// The state file also holds OAuth account details and per-project history.
// Only the parsed credit figures leave this function; the raw object is
// discarded here and never cached or logged. Nor is a piece of the file: JSON.parse's own
// error quotes it, so a file that is not JSON is said in the same fixed words as in plan.mjs.
export async function collectAccountCredits({ read = () => readFile(STATE, 'utf8'), now = Date.now } = {}) {
  const text = await read();
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    throw new Error('Claude Code\'s account file is not valid JSON');
  }
  return parseAccountCredits(state, now());
}
