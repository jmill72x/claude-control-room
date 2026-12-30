// How the owner's messages reached the lead, a line a day (lib/handed-count.mjs): as a turn of their
// own, or in the middle of a step. It only reads the count's file; the server need not run.
//
//   node server/handed-over.mjs           the last 14 days
//   node server/handed-over.mjs <file>    the same from another count's file
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReminderFile } from './lib/reminders.mjs';
import { handedTable, validDays, HANDED_FILE_MAX_BYTES } from './lib/handed-count.mjs';

const path = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), 'data', 'handed-over.json');
const raw = await createReminderFile(path, { maxBytes: HANDED_FILE_MAX_BYTES }).read();
console.log(validDays(raw) ? handedTable(raw.days) : 'No count yet: the file is not there, or not as the server writes it.');
