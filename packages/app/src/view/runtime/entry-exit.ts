import { diag } from '../../diag/index.js';
import { swapToEntry } from '../../launch.js';
import { releaseDocument } from '../platform/navigation-guard.js';

/** One exit at a time: each waits on the recording while the menus that offer the others stay live. */
export interface ExitLatch {
  /** False while another exit is under way. */
  claim(): boolean;
  /** The claimed exit fell through and the world stays. */
  release(): void;
}

export function createExitLatch(): ExitLatch {
  let claimed = false;
  return {
    claim() {
      if (claimed) return false;
      claimed = true;
      return true;
    },
    release() {
      claimed = false;
    },
  };
}

/**
 * Leaves a local world for the entry a search names, inside this document, so a fullscreen window
 * stays fullscreen. A failed handover still reaches the entry through a navigation, at the cost of the
 * window mode. The caller holds the world's exit latch.
 */
export function createEntryExit(deps: {
  readonly teardown: () => void;
  /** Runs while the world still stands, before the handover; it must settle. */
  readonly before: () => Promise<void>;
  readonly swap?: (search: string, teardown: () => void) => Promise<void>;
  readonly navigate?: (search: string) => void;
}): (search: string) => void {
  const swap = deps.swap ?? swapToEntry;
  const navigate =
    deps.navigate ??
    ((search: string): void => {
      releaseDocument();
      window.location.search = search;
    });
  return (search) => {
    deps
      .before()
      .then(() => swap(search, deps.teardown))
      .catch((error: unknown) => {
        diag.warn('boot', `entry handover failed, navigating instead: ${String(error)}`);
        navigate(search);
      });
  };
}
