// The first thing this server does (server.mjs's first import, pinned by test/drill-gate.test.mjs):
// if a fire drill's marker is there and still holds, wait here, dark, until its time is up
// (lib/drill-gate.mjs has every rule). Imports are run in the order they are written, each
// one whole before the next, so nothing else of the server has run when this line does: no
// config read, no file opened, no listener, no timer.
//
// Kept apart from lib/drill-gate.mjs so that a test can load the rules without making the look.
import { holdDark, markerPath } from './drill-gate.mjs';

export const drillGate = holdDark({ path: markerPath() });
