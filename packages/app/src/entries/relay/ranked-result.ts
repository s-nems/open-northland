import { mountMenuBackdrop } from '@open-northland/client-shell/boot/menu-backdrop';
import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { releaseDocument } from '@open-northland/client-shell/page/navigation-guard';
import { diag } from '@open-northland/platform/log';
import { menuSearch } from '@open-northland/platform/url-params';
import { createHudPlane } from '@open-northland/ui/root';
import { createMatchResultOverlay } from '../../hud/dom/match-result.js';
import { rankedResultSource } from '../../hud/dom/ranked/result.js';
import { swapToEntry } from '../../launch.js';
import type { NetworkConnection } from '../../net/connection.js';
import { returnToRoom } from '../../net/room-return.js';
import { menuHudScale } from '../main-menu/hud-scale.js';
import { rankedResultActions } from './ranked-match.js';

/** How often the window's times and the points that follow are read again. */
const REDRAW_MS = 200;

/** The result of a ranked match this page holds no world of, over the menu's backdrop: one decided while the
 *  page was away or still loading. It takes the connection over. */
export function showRankedResult(connection: NetworkConnection): void {
  const { client } = connection;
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
  let leaving = false;
  const nothing = (): void => undefined;
  const end = (): void => {
    scope.abort();
    clearInterval(timer);
    unsubscribe();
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
      leaving = true;
      swapToEntry(menuSearch(), () => {
        end();
        connection.dispose(true);
      }).catch((error: unknown) => {
        diag.warn('net', 'the menu did not open', { error: String(error) });
        leaving = false;
        overlay.reopen();
      });
    },
    ranked: rankedResultSource({ ...actions, watchReplay: null }),
  });
  const timer = setInterval(overlay.refresh, REDRAW_MS);
  window.addEventListener('resize', () => void plane.setUiScale(menuHudScale()), { signal: scope.signal });
  const room = client.room?.id;
  // The room closing, or the link, takes nothing from a result already told.
  const unsubscribe = connection.subscribe((event) => {
    if (leaving || event.kind !== 'message') return;
    if (event.message.kind !== 'room' || event.message.room.id === room) return;
    returnToRoom(connection, end).catch((error: unknown) =>
      diag.warn('net', 'the room of the rematch did not open', { error: String(error) }),
    );
  });
  overlay.finish('undecided');
}
