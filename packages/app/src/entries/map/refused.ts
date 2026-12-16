import type { RefusalDiagnosis } from '../../content/map/refusal-diagnosis.js';
import { diag } from '../../diag/index.js';
import { messages } from '../../i18n/index.js';
import { swapToEntry } from '../../launch.js';
import { menuSearch } from '../../platform/url-params.js';
import { type BootNoticeAction, dismissBootProgress, mountBootNotice } from '../../view/boot/progress.js';
import { releaseDocument } from '../../view/platform/navigation-guard.js';
import { targetSearch } from '../../view/target-search.js';

/**
 * Halt a start the game refused on the loading card's backdrop, as any start that cannot go on: the
 * reason, the way back to the menu and, for a map the author can fix, the way into the editor at the
 * fix (`editor`, its entry). The log keeps `diagnosis` beside the reason the player reads.
 */
export function haltOnRefusedMap(
  mapId: string,
  reason: string,
  editor: string | null,
  diagnosis: RefusalDiagnosis,
): void {
  diag.warn('content', `map ${mapId} refused: ${reason}`, diagnosis);
  dismissBootProgress();
  releaseDocument();
  const copy = messages();
  let remove = (): void => undefined;
  const actions: BootNoticeAction[] = [
    { label: copy.hud.returnToMenu, onClick: () => void swapToEntry(menuSearch(), remove) },
  ];
  if (editor !== null) {
    const search = targetSearch(editor);
    actions.push({ label: copy.refusedMap.openInEditor, onClick: () => void swapToEntry(search, remove) });
  }
  remove = mountBootNotice(copy.refusedMap.cannotPlay, reason, actions);
}
