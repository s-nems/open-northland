import { navigateToEntry, type SwapEntry } from '@open-northland/client-shell/runtime/entry-exit';
import { targetSearch } from '@open-northland/client-shell/target-search';
import { diag } from '@open-northland/platform/log';
import { menuSearch } from '@open-northland/platform/url-params';
import type { SaveGame } from '@open-northland/sim';
import type { SaveBytes } from '@open-northland/world/session/save-files/codec';
import { clearPendingLoad, storePendingLoad } from './pending-store.js';
import { relaunchSearch } from './relaunch.js';

/**
 * Loads a save into its own session from inside a running game, the way the main menu launches one.
 * `validate` restores the save off to the side first, so a save that cannot restore never tears the
 * running world down. An entry that fails once the world is gone boots again in a fresh document, since
 * nothing is left here to say the load failed.
 */
export function otherWorldLoader(
  teardown: () => void,
  swap: SwapEntry,
  validate?: (save: SaveGame) => Promise<void>,
  navigate: (search: string) => void = navigateToEntry,
): (save: SaveGame, bytes: SaveBytes) => Promise<void> {
  return async (save, bytes) => {
    const search = relaunchSearch(save.header);
    if (search === null) throw new Error('Save has no world identity');
    await validate?.(save);
    const target = targetSearch(search);
    let gone = false;
    await storePendingLoad(bytes);
    try {
      await swap(target, () => {
        gone = true;
        teardown();
      });
    } catch (err) {
      if (!gone) {
        await clearPendingLoad();
        throw err;
      }
      diag.warn('boot', `the save's own world failed to boot, navigating instead: ${String(err)}`);
      // The failed boot consumed the staged bytes, and without them the entry would start its map afresh.
      const staged = await storePendingLoad(bytes).then(
        () => true,
        (error: unknown) => {
          diag.warn('boot', `the save could not be staged again, leaving for the menu: ${String(error)}`);
          return false;
        },
      );
      navigate(staged ? target : menuSearch());
    }
  };
}
