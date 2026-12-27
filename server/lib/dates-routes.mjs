// GET /api/dates.ics: the owner's dates for his Calendar app (lib/dates-feed.mjs has what is in it).
//
// Who may read it: whoever may read the board. The Calendar app sends no device cookie, so it can't have
// the Feed's rule; GET /api/todos has none either, and this stands behind the same two checks as that one
// (server.mjs: the Host check, then the board token's), with far less in the answer. A key in the address
// would keep nobody out while the board itself is open beside it (docs/readme/your-dates-in-calendar.md).
//
// The board's file is read by itself, never through the board's own read, which makes a first board when
// none is there and moves a damaged one aside: a calendar asking every hour must do neither.
import { json, HttpError } from '../routes.mjs';
import { DATES_ON, datesFeed } from './dates-feed.mjs';

const NO_STORE = { 'Cache-Control': 'no-store' };
export const DATES_PATH = '/api/dates.ics';

export function createDatesRoutes({ readBoard, on = DATES_ON, log = line => console.error(line) }) {
  let failing = false; // said once, until it is read again

  async function handler(req, res) {
    try {
      if (!on) throw new HttpError(404, 'not found');
      if (req.method !== 'GET') throw new HttpError(405, 'the calendar is only read here');
      let body;
      try {
        body = Buffer.from(datesFeed(await readBoard()));
      } catch (err) {
        if (!failing) log(`dates: the board can't be read (${err?.code ?? err?.name ?? 'error'}), so no calendar is given`);
        failing = true;
        throw new HttpError(503, 'the board can\'t be read now, so there is no calendar to give');
      }
      if (failing) log('dates: the board is read again');
      failing = false;
      res.writeHead(200, { ...NO_STORE, 'Content-Type': 'text/calendar; charset=utf-8', 'X-Content-Type-Options': 'nosniff', 'Content-Length': body.length });
      return res.end(body);
    } catch (err) {
      const code = err instanceof HttpError ? err.status : 500;
      if (res.headersSent) return res.end();
      return json(res, code, { error: code === 500 ? 'internal error' : String(err.message) }, NO_STORE);
    }
  }

  return { handler, owns: path => path === DATES_PATH };
}
