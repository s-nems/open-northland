import { diag } from '../../diag/index.js';
import { messages } from '../../i18n/index.js';
import { swapToEntry } from '../../launch.js';
import { type BootNoticeAction, dismissBootProgress, mountBootNotice } from '../../view/boot/progress.js';
import { editorEntry, REFUSALS_STAGE } from '../../view/editor-address.js';
import { menuSearch } from '../../view/params.js';
import { releaseDocument } from '../../view/platform/navigation-guard.js';
import { targetSearch } from '../../view/target-search.js';

/**
 * Halt a start the game refused on the loading card's backdrop, as any start that cannot go on: the
 * reason, the way back to the menu and, for a map the author can fix (`editable`), the way into the
 * editor on it.
 */
export function haltOnRefusedMap(mapId: string, reason: string, editable: boolean): void {
  diag.warn('content', `map ${mapId} refused: ${reason}`);
  dismissBootProgress();
  releaseDocument();
  const copy = messages();
  let remove = (): void => undefined;
  const actions: BootNoticeAction[] = [
    { label: copy.hud.returnToMenu, onClick: () => void swapToEntry(menuSearch(), remove) },
  ];
  if (editable) {
    const editor = targetSearch(editorEntry(mapId, REFUSALS_STAGE));
    actions.push({ label: copy.refusedMap.openInEditor, onClick: () => void swapToEntry(editor, remove) });
  }
  remove = mountBootNotice(copy.refusedMap.cannotPlay, reason, actions);
}
