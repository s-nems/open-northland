import { errorText } from '@open-northland/client-shell/diag/error-text';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import type { NetworkConnection } from '../../../net/connection.js';
import { initialMapSelectMemory } from '../map-select/model.js';
import { roomGamePick } from './game-pick.js';
import { type MapChangeOptions, roomMapChange } from './map-change.js';
import type { ScreenNotice } from './notice.js';
import type { HostedRoom } from './room/types.js';

interface HostMapDeps extends Pick<MapChangeOptions, 'params' | 'send'> {
  /** The screen the maps are listed on, and the part of it they cover. */
  readonly screen: HTMLElement;
  readonly covered: HTMLElement;
  readonly connection: () => NetworkConnection | null;
  /** Null while no ordinary room is on the screen. */
  readonly room: () => HostedRoom | null;
  readonly notice: ScreenNotice;
}

/** What the host's room plays: the list of maps and saves to pick from, open over the room, and the change to the
 *  one picked. */
export function hostMap({ screen, covered, connection, room, notice, params, send }: HostMapDeps) {
  const memory = initialMapSelectMemory('all');
  let picker: ReturnType<typeof roomGamePick> | null = null;

  /** The lobby this player hosts over a live link, where alone the map can change. */
  const hosted = (): RoomView | null => {
    const current = connection();
    const view = current?.connected ? current.client.room : null;
    const own = view?.state === 'lobby' && view.creator === current?.client.nick;
    return own && view.ranked === undefined ? view : null;
  };
  const refused = (reason: string): void =>
    notice.tell(formatMessage(messages().network.mapNotChanged, { reason }));
  const change = roomMapChange({
    params,
    hosted,
    send,
    takeRules: () => room()?.handOverRules() ?? null,
    onBusy: (under) => room()?.showMapChange(under),
    onFailed: (error) => refused(errorText(error)),
  });
  function close(): void {
    if (picker === null) return;
    picker.dispose();
    picker = null;
    covered.hidden = false;
    // Hiding the focused control drops focus to <body>, where Esc would read as menu navigation.
    room()?.focusMapChange();
  }
  return {
    pick(): void {
      const view = hosted();
      if (view === null || picker !== null) return;
      const { world, initialSave } = view.settings;
      picker = roomGamePick({
        memory,
        mapId: world.kind === 'map' ? world.mapId : null,
        fromSave: initialSave !== undefined,
        seated: view.members.length === 1 ? 0 : view.members.filter(({ seat }) => seat !== null).length,
        onChoose(game) {
          close();
          notice.tell('');
          void change.to(game);
        },
        onBack: close,
      });
      covered.hidden = true;
      screen.append(picker.element);
      picker.open();
    },
    /** One step back in the list; false when it is not open. */
    stepBack(): boolean {
      if (picker === null) return false;
      if (!picker.stepBack()) close();
      return true;
    },
    /** Follows the room's view, null once the player is out of the room. */
    observe(view: RoomView | null): void {
      change.observe(view);
      if (view === null || hosted() === null) close();
    },
    /** The relay refused the change for `reason`: the room keeps its map. */
    refused(reason: string): void {
      change.refused();
      refused(reason);
    },
    dispose(): void {
      picker?.dispose();
    },
  };
}
