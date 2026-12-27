import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { markEntryStarted } from '@open-northland/client-shell/diag/capture/install';
import { installCursorConfine } from '@open-northland/client-shell/page/cursor-confine';
import {
  guardEntry,
  pushEntryUrl,
  releaseDocument,
} from '@open-northland/client-shell/page/navigation-guard';
import { originalGameRedirect } from '@open-northland/client-shell/page/original-game-check';
import {
  installNameOverlay,
  type Locale,
  localeParam,
  type NameOverlay,
  setActiveLocale,
} from '@open-northland/i18n';
import { isStaleCodeError } from '@open-northland/platform/foreign-error';
import { diag } from '@open-northland/platform/log';
import { type EntryRunner, type Route, routeFor } from './routes.js';

let handingOver = false;
let cursorsInstalled = false;
let colorBlindInstalled = false;
let cursorConfineInstalled = false;

/** Leaves the running entry for the one `search` names; `onFailed` runs when that entry did not load, so
 *  the running one stays, and when another one is loading already. */
export type LaunchEntry = (search: string, onFailed?: () => void) => void;

/** A canvas no renderer has drawn on, in place of the last entry's. An entry that halted or failed
 *  before its view stood leaves its canvas behind, whose WebGL context went with the renderer for good. */
function freshGameCanvas(): HTMLCanvasElement {
  const canvas = document.getElementById('game');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('missing #game canvas');
  const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
  canvas.replaceWith(fresh);
  return fresh;
}

/** Loads an optional part of the screen: a file that fails to download costs that part, never the
 *  entry. Null after a failure, which the log keeps. */
function loadOptional<T>(what: string, load: () => Promise<T>): Promise<T | null> {
  return load().catch((err: unknown) => {
    diag.warn('content', `launch: an optional part did not load, the entry runs without it: ${what}`, err);
    return null;
  });
}

/** `locale`'s original tribe names; the authored ones stay when they fail to load. */
async function loadTribeNames(locale: Locale): Promise<NameOverlay> {
  const names = await loadOptional('the original tribe names', async () =>
    (await import('@open-northland/content/gui/original-names')).originalTribeNameOverlay(locale),
  );
  return names ?? {};
}

/** The entry's own module. A download that failed is asked for once more: a dropped connection
 *  costs one request, not the entry. A module that loaded and threw is not retried. */
function loadEntry(route: Route): Promise<EntryRunner> {
  return route.load().catch((err: unknown) => {
    if (!isStaleCodeError(err instanceof Error ? err.message : String(err))) throw err;
    diag.warn('content', `launch: the ${route.id} entry failed to load; retrying once`, err);
    return route.load();
  });
}

/** Boots the entry `params` selects into a fresh game canvas. */
export async function runEntry(
  params: URLSearchParams,
  // Runs once the entry's module is in and before it draws, so the screen it replaces holds the frame
  // for the download instead of leaving an empty page behind.
  onLoaded: () => void = () => undefined,
): Promise<void> {
  // Set once this entry took the document; a load that fails earlier leaves the running one held.
  let guarded = false;
  try {
    const route = routeFor(params);
    const redirect = await originalGameRedirect(route.id, params);
    if (redirect !== null) {
      window.location.replace(redirect);
      return;
    }
    const locale = localeParam(params);
    setActiveLocale(locale);
    const [run, tribeNames] = await Promise.all([loadEntry(route), loadTribeNames(locale)]);
    // A cursor theme or filter that failed to load is asked for again by the next entry.
    if (!cursorsInstalled) {
      const cursors = await loadOptional(
        'the cursor theme',
        () => import('@open-northland/client-shell/cursors/theme'),
      );
      cursors?.installCursorTheme();
      cursorsInstalled = cursors !== null;
    }
    if (!cursorConfineInstalled) {
      installCursorConfine();
      cursorConfineInstalled = true;
    }
    if (!colorBlindInstalled) {
      const filter = await loadOptional(
        'the colour-blind filter',
        () => import('@open-northland/client-shell/accessibility/colorblind-filter'),
      );
      filter?.installColorBlindFilter();
      colorBlindInstalled = filter !== null;
    }
    onLoaded();
    diag.info('boot', 'entry', { entry: route.id });
    markEntryStarted();
    // Only now: the screen this replaces, a world with its full overlay, draws until `onLoaded`.
    installNameOverlay(locale, tribeNames);
    guardEntry(route.id);
    guarded = true;
    await run(freshGameCanvas(), params);
  } catch (err) {
    // A boot that throws never reaches its own `finish()`, so the progress card would sit there for
    // good, covering the crash banner.
    dismissBootProgress();
    // A game entry that never came up holds nothing worth a prompt.
    if (guarded) releaseDocument();
    throw err;
  }
}

/**
 * Hands this document to another entry rather than navigating to it: a navigation ends the browser's
 * fullscreen grant, and only a fresh user gesture inside the next document could take it back. The
 * URL changes with the handover, so a load that fails first leaves the caller's screen and URL
 * untouched. The navigation guard owns what going back does afterwards. A second press while the entry
 * downloads is dropped: two entries would mount over each other.
 */
export function swapToEntry(
  search: string,
  teardown: () => void,
  run: (params: URLSearchParams, onLoaded: () => void) => Promise<void> = runEntry,
): Promise<void> {
  if (handingOver) return Promise.resolve();
  handingOver = true;
  let loading = true;
  const settled = (): void => {
    if (loading) handingOver = false;
    loading = false;
  };
  return run(new URLSearchParams(search), () => {
    settled();
    pushEntryUrl(search);
    teardown();
  }).finally(settled);
}
