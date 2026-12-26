import { dismissBootProgress, mountBootNotice } from '@open-northland/client-shell/boot/progress';
import { releaseDocument, reloadDocument } from '@open-northland/client-shell/page/navigation-guard';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { menuSearch } from '@open-northland/platform/url-params';
import { haltOnFailedRestore } from '@open-northland/world-view/runtime/world/halt';
import { swapToEntry } from '../../launch.js';

/**
 * Halt a start whose map files the network lost, on the loading card's backdrop: a reload asks for them
 * again, with the save or recording this boot took staged for it by `restage`, or the way back to the
 * menu.
 */
export function haltOnLostDownload(err: unknown, restage: () => Promise<void> = async () => undefined): void {
  diag.warn('content', `the map's files did not download: ${String(err)}`);
  dismissBootProgress();
  releaseDocument();
  const copy = messages();
  let remove = (): void => undefined;
  const reload = async (): Promise<void> => {
    try {
      await restage();
    } catch (stagingError) {
      // Without the staged session the reload would start the map afresh.
      remove();
      haltOnFailedRestore(stagingError, copy.hud.loadErrors.storage);
      return;
    }
    reloadDocument();
  };
  remove = mountBootNotice(copy.net.startFailedTitle, copy.updateNotice.downloadFailed, [
    { label: copy.updateNotice.reload, onClick: () => void reload() },
    { label: copy.hud.returnToMenu, onClick: () => void swapToEntry(menuSearch(), remove) },
  ]);
}
