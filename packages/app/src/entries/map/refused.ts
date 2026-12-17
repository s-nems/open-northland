import {
  type BootNoticeAction,
  dismissBootProgress,
  mountBootNotice,
} from '@open-northland/client-shell/boot/progress';
import { releaseDocument } from '@open-northland/client-shell/page/navigation-guard';
import { targetSearch } from '@open-northland/client-shell/target-search';
import type { RefusalDiagnosis } from '@open-northland/content/map/refusal-diagnosis';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { menuSearch } from '@open-northland/platform/url-params';
import { swapToEntry } from '../../launch.js';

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
