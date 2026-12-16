/** Boot-time environment facts for the log ring; browser-only, so they sit apart from the logger core. */

import { isBrave } from '@open-northland/platform/browser-support';
import { detectedWebglRenderer } from '@open-northland/platform/hardware';
import { type DiagLog, diag } from '@open-northland/platform/log';

/** Call once at boot, before routing. */
export function logBootHeader(target: DiagLog = diag): void {
  target.info('boot', 'environment', {
    href: window.location.href,
    userAgent: navigator.userAgent,
    brave: isBrave(),
    language: navigator.language,
    hardwareConcurrency: navigator.hardwareConcurrency,
    screen: { width: window.screen.width, height: window.screen.height, dpr: window.devicePixelRatio },
    webglRenderer: detectedWebglRenderer(),
  });
}
