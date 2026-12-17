import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { reportProblem } from '@open-northland/client-shell/diag/report/problem';
import { mountMessage, navButton } from '@open-northland/client-shell/overlay';
import { releaseDocument } from '@open-northland/client-shell/page/navigation-guard';
import { MapChangedSinceSave } from '@open-northland/client-shell/runtime/save-load/map-rules';
import { StaleContentError } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';

/** Take the boot screen down and say `title` and `detail` over the way back to the menu. */
function haltBoot(title: string, detail: string): void {
  dismissBootProgress();
  releaseDocument();
  mountMessage(title, detail, [navButton(messages().common.backToMenu, false, '')]);
}

/** Halt a playable boot on missing terrain or content another build generated, offering the way back
 *  to the menu, which boots without `content/`. */
export function haltOnMissingContent(err: Error): void {
  const copy = messages().common;
  const stale = err instanceof StaleContentError;
  diag.warn('content', `real content unavailable: ${err.message}`);
  haltBoot(copy.missingContentTitle, stale ? copy.staleContentDetail : copy.missingTerrainDetail);
}

/** Halt a boot that gets no WebGL context, which a browser refuses after a GPU driver failure until it
 *  restarts. Reported, since a lost context the page saw may have been missed. */
export function haltOnMissingGraphics(): void {
  const copy = messages().common;
  diag.error('gpu', 'no webgl context for a new world');
  reportProblem({ trigger: 'context-lost', facts: { freshContext: false, atBoot: true } });
  haltBoot(copy.graphicsUnavailableTitle, copy.graphicsUnavailableDetail);
}

/** Halt a boot whose map has a script the game cannot read, rather than play the map without it. */
export function haltOnUnreadableScript(): void {
  const copy = messages().common;
  haltBoot(copy.unreadableScriptTitle, copy.unreadableScriptDetail);
}

/** Halt a boot whose address names a sub-map its map does not list, or no sub-map id at all. */
export function haltOnUnknownSubMap(mapId: string | null, subMap: string): void {
  const copy = messages().common;
  diag.warn('boot', `no sub-map ${JSON.stringify(subMap)} in map ${JSON.stringify(mapId)}`);
  haltBoot(copy.unknownSubMapTitle, copy.unknownSubMapDetail);
}

/** Halt a boot whose staged save failed to restore, saying so of one taken before its map changed.
 *  The staged bytes are already consumed, so the next boot of the same URL starts fresh instead of
 *  looping the failure. `detail` replaces the generic line when the boot knows what the player can
 *  act on. */
export function haltOnFailedRestore(err: unknown, detail?: string): void {
  const copy = messages().common;
  diag.warn('boot', `staged save restore failed: ${String(err)}`);
  const said =
    detail ??
    (err instanceof MapChangedSinceSave ? messages().hud.loadErrors.mapChanged : copy.loadFailedDetail);
  haltBoot(copy.loadFailedTitle, said);
}
