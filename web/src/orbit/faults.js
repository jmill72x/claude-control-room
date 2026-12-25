import { createFaults } from '../lib/orbit/net.js';
import { countError } from './checkPage.js';

// The page's one telling of what could not be drawn (lib/orbit/net.js): a line in the console, once a
// kind, and the count that "Check this iPhone" sends to the server with its other results.
export const { noted, tried } = createFaults({ say: line => console.error(line), count: countError });
