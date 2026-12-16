import { DEV_GAME_VERSION, GAME_VERSION } from '../build-version.js';

/** The schemes a browser serves the app from; the desktop shell serves its own. */
const BROWSER_PROTOCOLS: readonly string[] = ['http:', 'https:'];

export function servedByBrowser(): boolean {
  return BROWSER_PROTOCOLS.includes(window.location.protocol);
}

/** A release a browser serves: its host names in `version.json` the build it serves now, and drops
 *  the previous build's files. */
export function releaseServedByBrowser(): boolean {
  return GAME_VERSION !== DEV_GAME_VERSION && servedByBrowser();
}
