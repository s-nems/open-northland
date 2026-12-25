import { teamSwatch } from '@open-northland/client-shell/accessibility/team-colour';
import { mountMenuBackdrop } from '@open-northland/client-shell/boot/menu-backdrop';
import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { releaseDocument } from '@open-northland/client-shell/page/navigation-guard';
import { apiBaseUrl, loadMapSources } from '@open-northland/content/map-source/index';
import { lobbyItemOf } from '@open-northland/content/map-source/listing';
import { messages } from '@open-northland/i18n';
import { diag } from '@open-northland/platform/log';
import { colourHex } from '@open-northland/ui/parts/dom';
import { createHudPlane } from '@open-northland/ui/root';
import { minimapPlayerColour } from '@open-northland/world-view/minimap/palette';
import { createMatchResultOverlay } from '../../hud/dom/match-result.js';
import { rankedResultSource } from '../../hud/dom/ranked/result.js';
import { noStatistics } from '../../hud/statistics/result/summary.js';
import type { NetworkConnection } from '../../net/connection.js';
import { returnToHall } from '../../net/room-return.js';
import { menuHudScale } from '../main-menu/hud-scale.js';
import { rankedResultActions } from './ranked-match.js';

/** How often the window's times and the points that follow are read again. */
const REDRAW_MS = 200;

/** The result of a ranked match this page holds no world of, over the menu's backdrop: one decided while the
 *  page was away or still loading. It takes the connection over. `played`: the match's world stood on this page
 *  before. */
export function showRankedResult(connection: NetworkConnection, played: boolean): void {
  const scope = new AbortController();
  dismissBootProgress();
  // Nothing is running any more; closing the tab loses nothing.
  releaseDocument();
  const root = document.createElement('div');
  root.className = 'on-ranked-end';
  mountMenuBackdrop(root, scope.signal);
  const plane = createHudPlane(menuHudScale());
  root.append(plane.element);
  document.body.append(root);
  const actions = rankedResultActions(connection);
  const { neverRan, notLoaded } = messages().hud.matchSummary;
  // The room may close under the result and take its seats with it.
  const slots = new Map(connection.client.room?.seats.map(({ player, color }) => [player, color]));
  const colourOf = (seat: number): string | null => {
    const slot = slots.get(seat);
    return slot === undefined ? null : colourHex(minimapPlayerColour(teamSwatch(slot)));
  };
  let mapName: string | null = null;
  const { reveal } = connection.client.ranked;
  if (reveal !== null)
    loadMapSources().then(
      (sources) => {
        mapName = lobbyItemOf(sources, reveal.mapId, apiBaseUrl())?.title ?? null;
      },
      () => undefined,
    );
  const nothing = (): void => undefined;
  const end = (): void => {
    scope.abort();
    clearInterval(timer);
    actions.close();
    overlay.dispose();
    root.remove();
  };
  const overlay = createMatchResultOverlay({
    localPlayer: null,
    sharedClock: true,
    hud: plane,
    pause: nothing,
    resume: nothing,
    onOpen: nothing,
    setCameraSuspended: nothing,
    onContinue: nothing,
    worldBehind: false,
    onQuit: () => {
      returnToHall(connection, (link) => {
        end();
        if (link === 'leave') connection.dispose(true);
      }).catch((error: unknown) => {
        diag.warn('net', 'the menu did not open', { error: String(error) });
        overlay.reopen();
      });
    },
    summary: () => noStatistics(() => mapName, played ? notLoaded : neverRan),
    ranked: rankedResultSource({ ...actions, colourOf, watchReplay: null }),
  });
  const timer = setInterval(overlay.refresh, REDRAW_MS);
  window.addEventListener('resize', () => void plane.setUiScale(menuHudScale()), { signal: scope.signal });
  overlay.finish('undecided');
}
