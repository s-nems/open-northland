import { diag } from '@open-northland/platform/log';
import { releaseDocument } from '../page/navigation-guard.js';

/** Hands the document to the entry `search` names, running `teardown` once that entry has loaded
 *  (`swapToEntry` in `launch.ts`). */
export type SwapEntry = (search: string, teardown: () => void) => Promise<void>;

/** Boots the entry `search` names in a fresh document, which costs the window its fullscreen. */
export function navigateToEntry(search: string): void {
  releaseDocument();
  window.location.search = search;
}

/**
 * Leaves a screen for the entry a search names, inside this document, so a fullscreen window stays
 * fullscreen. A failed handover still reaches the entry through a navigation, at the cost of the
 * window mode.
 */
export function createEntryExit(deps: {
  readonly teardown: () => void;
  readonly swap: SwapEntry;
  readonly navigate?: (search: string) => void;
}): (search: string) => void {
  const navigate = deps.navigate ?? navigateToEntry;
  return (search) => {
    deps.swap(search, deps.teardown).catch((error: unknown) => {
      diag.warn('boot', `entry handover failed, navigating instead: ${String(error)}`);
      navigate(search);
    });
  };
}
