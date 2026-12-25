import { createFaults } from '../lib/orbit/net.js';
import { tell } from './broke.js';
import { countError } from './checkPage.js';

// The page's one telling of what could not be drawn (lib/orbit/net.js): a line in the console, once a
// kind, the count that "Check this iPhone" sends to the server with its other results, and a report of
// its own (lib/orbit/broke.js).
export const { noted, tried } = createFaults({ say: line => console.error(line), count: countError, tell });
