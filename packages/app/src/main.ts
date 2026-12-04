import { installFailureCapture } from './diag/capture/install.js';
import { installCrashCapture, logBootHeader } from './diag/index.js';
import { installBugReports } from './diag/report/flow.js';
import { runEntry } from './launch.js';
import { installUpdateWatcher } from './update/watcher.js';
import { initializeGraphicsSettings } from './view/graphics/startup.js';
import { deviceNoticeCleared } from './view/platform/device-notice.js';
import { serveEditorAgent } from './view/platform/editor-agent.js';
import { installNavigationGuard } from './view/platform/navigation-guard.js';

/**
 * App shell entry point: reads `window.location.search` and hands off to the entry it names, once a
 * touch-only device has passed its notice. All sim and render wiring lives in the entries; this file
 * only opens the first one.
 */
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
