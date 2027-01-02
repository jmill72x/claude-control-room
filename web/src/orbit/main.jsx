import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from './ErrorBoundary.jsx';
import { onCaughtError } from './Net.jsx';
import { OrbitApp } from './OrbitApp.jsx';
import './orbit.css';
import { registerWorker, resync } from './pushApi.js';
import { watchCardNotices } from './cardNotices.js';
import { watchDown } from './downWatch.js';
import { watchBuild } from './buildWatch.js';
import { DeviceCheck } from './DeviceCheck.jsx';
import { tell } from './broke.js';
import { watchErrors } from './checkPage.js';
import { watchCheck } from './deviceCheck.js';
import { watchHand } from './inHand.js';
import { watchUsed } from './used.js';
import { watchProven } from './proven.js';

// Before anything is drawn: a script error from here on is one the device check counts, and one the
// page reports.
watchErrors(tell);

// The check's cover is beside the page, so a page that can't be drawn doesn't take it along.
createRoot(document.getElementById('root'), { onCaughtError }).render(
  <StrictMode>
    <ErrorBoundary>
      <OrbitApp />
    </ErrorBoundary>
    <DeviceCheck />
  </StrictMode>
);

// Web Push (the chat's notifications): the worker, and this device's subscription
// sent again on each launch once notifications were turned on here.
registerWorker();
resync();
// And a card's notification goes once the card is over.
watchCardNotices();

// An alert that the Mac or JarvisOS is down, tapped while this page is open.
watchDown();

// The device check: one that a test notification opened the page for goes on, and one the page
// was closed in the middle of says so.
watchCheck();

// Which device is in his hand, for the approval cards' notifications (Switches, "Tell the device
// in my hand first").
watchHand();

// What gets opened: a fixed name and a number a day, for the Overview's fold (lib/orbit/used.js).
watchUsed();
watchProven();

// A new build reloads the page once it's safe (the home-screen app otherwise
// keeps the old one until it's swiped away).
watchBuild();
