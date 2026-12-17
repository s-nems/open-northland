import { installFailureCapture } from '@open-northland/client-shell/diag/capture/install';
import { installCrashCapture } from '@open-northland/client-shell/diag/crash';
import { installBugReports } from '@open-northland/client-shell/diag/report/flow';
import { initializeGraphicsSettings } from '@open-northland/client-shell/graphics/startup';
import { serveEditorAgent } from '@open-northland/client-shell/page/editor-agent';
import { installNavigationGuard } from '@open-northland/client-shell/page/navigation-guard';
import { installRouteNamer } from '@open-northland/client-shell/page/route';
import { installUpdateWatcher } from '@open-northland/client-shell/update/watcher';
import { logBootHeader } from './diag/env-header.js';
import { runEntry } from './launch.js';
import { routeFor } from './routes.js';
import { deviceNoticeCleared } from './view/platform/device-notice.js';

/**
 * App shell entry point: reads `window.location.search` and hands off to the entry it names, once a
 * touch-only device has passed its notice. All sim and render wiring lives in the entries; this file
 * only opens the first one.
 */
// Before anything records where the page is: the mode table names the route a fault is recorded under.
installRouteNamer((params) => routeFor(params).id);
// Capture first, so an error from here on, the boot header's included, is reported.
installCrashCapture();
installFailureCapture();
installBugReports();
logBootHeader();
installUpdateWatcher();
installNavigationGuard();
serveEditorAgent();
// The right button is a game button everywhere, DOM overlays included: a right press that opens the
// school dialog fires `contextmenu` on the dialog, not the canvas. Capture keeps a stopped event covered.
window.addEventListener('contextmenu', (e) => e.preventDefault(), { capture: true });
const params = new URLSearchParams(window.location.search);
// Unhandled by design: installCrashCapture's unhandledrejection hook owns the reporting.
void initializeGraphicsSettings()
  .then(() => deviceNoticeCleared(params))
  .then(() => runEntry(params));
