import { messages } from '@open-northland/i18n';
import type { FogView } from '@open-northland/sim';
import type { ObserverSeatEntry } from '@open-northland/world/game/match/observer-seats';
import {
  fixedViewerSeat,
  PLAYERS_SIGHT,
  type SwitchableViewerSeat,
  switchableViewerSeat,
  type ViewerSeat,
  type WatchTarget,
} from '@open-northland/world/game/viewer-seat';
import type { SessionHost } from '@open-northland/world/session/index';
import { rememberedFog, viewerFog } from '../viewer-fog.js';

/** The seat this client sits: whose sight the view draws, and whether the client may order. */
export interface LocalSeat {
  readonly player: number;
  readonly viewer: ViewerSeat;
  /** The viewer as a seat picker switches it; null where nobody may watch another seat. */
  readonly switchable: SwitchableViewerSeat | null;
  /** The seats a watcher may follow. */
  readonly sightSeats: readonly number[];
  /** The seat a read needing one answers for; watching the whole map reads as the own seat. */
  viewerPlayer(): number;
  /** A shared session's player starts on their own seat and may turn to watching after a result. */
  watching(): boolean;
  startWatching(): void;
  /** Follows `target`, which only a watcher may. */
  watch(target: WatchTarget): void;
  /** Whether the client's orders go nowhere: a watcher's, and those of a seat the sim refuses as defeated. */
  readOnly(): boolean;
  /** Why the HUD issues no orders, which its standing line says; null while it does. */
  ordersRefusal(): string | null;
  /** The fog the viewer draws. */
  readonly fogView: () => FogView | null;
  /** The views whose memories advance while another is drawn. */
  readonly rememberedFog: () => readonly FogView[];
}

export function createLocalSeat(deps: {
  readonly host: Pick<SessionHost, 'fogView' | 'sharedFogView' | 'fogMode' | 'seatOrdersRefused'>;
  readonly player: number;
  /** The session only watches from its start. */
  readonly observer: boolean;
  /** Absent, the client keeps one seat for good. */
  readonly observerSeats: readonly ObserverSeatEntry[] | undefined;
  readonly mapSize: { readonly width: number; readonly height: number };
}): LocalSeat {
  const { host, player, observer, observerSeats, mapSize } = deps;
  let watching = observer;
  const switchable =
    observerSeats === undefined ? null : switchableViewerSeat(observer ? PLAYERS_SIGHT : player);
  const viewer = switchable ?? fixedViewerSeat(player);
  const sightSeats = (observerSeats ?? []).map((entry) => entry.player);
  return {
    player,
    viewer,
    switchable,
    sightSeats,
    viewerPlayer: () => viewer.seat() ?? player,
    watching: () => watching,
    startWatching() {
      watching = true;
      // A client without a picker keeps the seat it follows.
      switchable?.watch(PLAYERS_SIGHT);
    },
    watch(target) {
      if (watching) switchable?.watch(target);
    },
    readOnly: () => watching || host.seatOrdersRefused(player),
    ordersRefusal() {
      const copy = messages().hud;
      if (!observer && host.seatOrdersRefused(player)) return copy.ordersRefusedDefeated;
      return watching ? copy.ordersRefusedWatching : null;
    },
    fogView: viewerFog(host, viewer, sightSeats, mapSize),
    rememberedFog: rememberedFog(host, sightSeats, () => watching),
  };
}
