import { createLeftOut } from '../lib/orbit/left-out.js';

// The page's one line on what could not be added (lib/orbit/left-out.js), in this tab's own storage.
export const leftOut = createLeftOut({ store: () => window.sessionStorage });
