/**
 * Errors that are no fault of the game, so no crash report. The pre-boot recorder inline in
 * `index.html` applies the window error rules before this module loads.
 */

/** A ResizeObserver whose callback resized what it observes leaves the rest for the next frame and
 *  says so as an error event with no error: "loop completed with undelivered notifications", or
 *  "loop limit exceeded" in older engines. */
const RESIZE_OBSERVER_NOTICE = 'ResizeObserver loop';

/** How Chromium, Firefox and Safari word a module the page asked for and could not load, and how
 *  Vite's preload words a module's stylesheet that did not load. */
const MODULE_LOAD_FAILURES: readonly RegExp[] = [
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS for/i,
];

/** An uncaught error says this build is gone from the host only when a module of it failed to load. */
export function isStaleCodeError(message: string): boolean {
  return MODULE_LOAD_FAILURES.some((pattern) => pattern.test(message));
}

/** All a browser tells of an error thrown by a script from another origin: an extension, a script a
 *  browser or proxy injected. */
const MUTED_ERROR_MESSAGE = 'Script error.';

/** A URL in a stack frame: `at f (https://host/a.js:1:2)` or `f@moz-extension://id/a.js:1:2`. */
const STACK_URL = /\b[a-z][a-z\d+.-]*:\/\/[^\s)]+/gi;

export type IgnoredError = 'resize-observer' | 'foreign' | 'dev-server' | 'download';

/** What an `ErrorEvent` says of its error. */
export interface WindowErrorFacts {
  readonly message: string;
  readonly filename: string;
  readonly error: unknown;
}

/** An unparseable URL counts as the page's own: only a URL known to be elsewhere drops a report. */
function fromOrigin(url: string, pageOrigin: string): boolean {
  try {
    return new URL(url).origin === pageOrigin;
  } catch {
    return true;
  }
}

/** The script URL of the stack's top frame, read past the `Name: message` line V8 starts it with, so
 *  a URL in the message is no frame; null for a value without a stack or a stack without URLs. */
function topFrameUrl(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('stack' in error)) return null;
  const { stack } = error;
  if (typeof stack !== 'string') return null;
  const name = 'name' in error && typeof error.name === 'string' ? error.name : '';
  const message = 'message' in error && typeof error.message === 'string' ? error.message : '';
  const head = message === '' ? name : `${name}: ${message}`;
  const frames = head !== '' && stack.startsWith(head) ? stack.slice(head.length) : stack;
  return frames.match(STACK_URL)?.[0] ?? null;
}

/** The module a failed import names in its message, its only trace: such an error has no frames. */
function failedModuleUrl(error: unknown): string | null {
  if (typeof error !== 'object' || error === null || !('message' in error)) return null;
  const { message } = error;
  return typeof message === 'string' && isStaleCodeError(message)
    ? (message.match(STACK_URL)?.[0] ?? null)
    : null;
}

/** The error was thrown in another origin's script, as its stack's top frame tells, or by that script's
 *  failed import. Frames below may be the page's, as when the game calls a function an extension
 *  wrapped. */
export function thrownElsewhere(error: unknown, pageOrigin: string): boolean {
  const url = topFrameUrl(error) ?? failedModuleUrl(error);
  return url !== null && !fromOrigin(url, pageOrigin);
}

/** Why a window error event is no game crash, or null when it may be one. A stack outranks the
 *  event's filename: a foreign script that wraps the game's callbacks and rethrows names itself as
 *  the filename of the game's own error. */
export function ignoredWindowError(event: WindowErrorFacts, pageOrigin: string): IgnoredError | null {
  if (event.message.includes(RESIZE_OBSERVER_NOTICE)) return 'resize-observer';
  if (event.error == null && event.message === MUTED_ERROR_MESSAGE) return 'foreign';
  if (topFrameUrl(event.error) !== null) return thrownElsewhere(event.error, pageOrigin) ? 'foreign' : null;
  return event.filename !== '' && !fromOrigin(event.filename, pageOrigin) ? 'foreign' : null;
}

/** The name given to a script that failed to load: by the pre-boot recorder in `index.html` and by a
 *  worker whose module graph never came up. */
export const SCRIPT_LOAD_FAILURE = 'LoadError';

export const DEV_SERVER_FAULT_NOTE = 'ignored a module the dev server did not serve whole';
export const DOWNLOAD_FAULT_NOTE = 'a file of the game did not download';

/** How Chromium, Firefox and Safari word an import its module does not export. */
const MISSING_EXPORT: readonly RegExp[] = [
  /does not provide an export named/i,
  /import not found/i,
  /Importing binding name .* is not found/i,
];

/** A module or script of the build that the page could not load: a browser's or Vite's wording, or
 *  {@link SCRIPT_LOAD_FAILURE}. */
export function moduleLoadFailure(error: { readonly name: string; readonly message: string }): boolean {
  return error.name === SCRIPT_LOAD_FAILURE || isStaleCodeError(error.message);
}

/** On the dev server a module that fails to load or to link is the server going away or serving a
 *  tree mid-edit, as when a worktree preview stops or rebases under an open tab. A production build
 *  links at build time, so there the same failure is the host's. */
export function devServerModuleFault(error: { readonly name: string; readonly message: string }): boolean {
  return moduleLoadFailure(error) || MISSING_EXPORT.some((pattern) => pattern.test(error.message));
}

/**
 * A release a browser serves that could not load a module of its own: a download the network or the
 * host lost, or a build the host no longer serves. No fault of the game, so no report: the update
 * check reloads into the new build or offers the reload. The desktop shell reads its files from disk,
 * where a missing one that stops an entry stays a report.
 */
export function webDownloadFault(
  error: { readonly name: string; readonly message: string },
  releaseOnWeb: boolean,
): boolean {
  return releaseOnWeb && moduleLoadFailure(error);
}
