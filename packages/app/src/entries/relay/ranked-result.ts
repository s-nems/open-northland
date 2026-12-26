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
import { mountChatPanel, navBeamBox } from '../../view/net/chat-panel.js';
import { readoutOf } from '../../view/net/readout.js';
import { menuHudScale } from '../main-menu/hud-scale.js';
import { mountNetHud } from './net-hud.js';
import { rankedResultActions } from './ranked-match.js';

/** How often the window's times and the points that follow are read again. */
const REDRAW_MS = 200;

/** The result of a ranked match this page holds no world of, over the menu's backdrop: one decided while the
 *  page was away or still loading. It takes the connection over, and the room's chat goes on under it.
 *  `played`: the match's world stood on this page before. */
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
  const { client } = connection;
  const room = mountNetHud({
    client,
    readout: () => readoutOf(connection),
    relayUrl: connection.url,
    nickOf: () => undefined,
  });
  const unsubscribe = connection.subscribe((event) => {
    if (event.kind === 'message') room.observe(event.message);
    else if (event.kind === 'link') room.link(event, event.atMs);
  });
  const chat = mountChatPanel({
    scale: plane.currentScale,
    beam: () => navBeamBox(plane.currentScale()),
    onSend: (text) => client.say(text),
    heard: () => connection.connected && client.room !== null,
  });
  const { neverRan, notLoaded } = messages().hud.matchSummary;
  // The room may close under the result and take its seats with it.
  const slots = new Map(client.room?.seats.map(({ player, color }) => [player, color]));
  const colourOf = (seat: number): string | null => {
    const slot = slots.get(seat);
    return slot === undefined ? null : colourHex(minimapPlayerColour(teamSwatch(slot)));
  };
  let mapName: string | null = null;
  const { reveal } = client.ranked;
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
    unsubscribe();
    actions.close();
    overlay.dispose();
    chat.dispose();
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
    chat: () => chat,
  });
  const redraw = (): void => {
    const said = room.model();
    chat.refresh(said.chat, said.chatVersion);
    overlay.refresh();
  };
  const timer = setInterval(redraw, REDRAW_MS);
  window.addEventListener('resize', () => void plane.setUiScale(menuHudScale()), { signal: scope.signal });
  overlay.finish('undecided');
}
