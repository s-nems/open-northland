import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import type { RelayClientView } from '@open-northland/net-client';
import type { RoomSettings, RoomView } from '@open-northland/net-protocol';
import { type PreparedRoomGame, prepareRoomGame } from '../creation.js';

interface RankedSetupDeps {
  readonly client: Pick<RelayClientView, 'sendRankedSetup'>;
  /** The drawn map cannot be played here; the relay ends the wait for it. */
  readonly onFailed: (error: unknown) => void;
  readonly prepare?: typeof prepareRoomGame;
}

/** One setup phase: a map drawn again gets one of its own. */
interface Turn {
  readonly mapRevision: number;
  asked: boolean;
  game: PreparedRoomGame | null;
  sent: boolean;
}

/**
 * Tells the relay what a room on the drawn map would be created with. The relay starts the match once both
 * players sent the same, so nothing of this browser alone goes in, such as what its address asks for.
 */
export function rankedSetup({ client, onFailed, prepare = prepareRoomGame }: RankedSetupDeps) {
  let turn: Turn | null = null;
  let room: RoomView | null = null;
  let held = false;

  function send(): void {
    if (turn === null || turn.game === null || turn.sent || held || room === null) return;
    turn.sent = true;
    client.sendRankedSetup({
      mapRevision: turn.mapRevision,
      settings: settingsOn(turn.game, room.settings),
      seats: turn.game.seats,
    });
  }
  async function read(mine: Turn, mapId: string, map: VerifiedMapDocuments): Promise<void> {
    try {
      const game = await prepare({ kind: 'map', mapId }, new URLSearchParams(), map);
      if (turn !== mine) return;
      mine.game = game;
      send();
    } catch (error) {
      if (turn === mine) onFailed(error);
    }
  }
  return {
    /** `map` is null until its files are checked. `hold` keeps the setup, and with it the start, back while
     *  the player still watches the draw. */
    update(next: RoomView | null, map: VerifiedMapDocuments | null, hold: boolean): void {
      room = next;
      held = hold;
      if (next?.ranked?.phase !== 'setup') {
        turn = null;
        return;
      }
      if (turn?.mapRevision !== next.mapRevision)
        turn = { mapRevision: next.mapRevision, asked: false, game: null, sent: false };
      if (map !== null && !turn.asked && map.mapId === next.ranked.mapId) {
        turn.asked = true;
        void read(turn, map.mapId, map);
      }
      send();
    },
  };
}

/** The room's own settings with what only the map says. */
function settingsOn(game: PreparedRoomGame, own: RoomSettings): RoomSettings {
  const { options, mapOrigin, catalogMap, mapVersion } = game.settings(own.name, own.rules);
  return {
    ...own,
    ...(options === undefined ? {} : { options }),
    ...(mapOrigin === undefined ? {} : { mapOrigin }),
    ...(catalogMap === undefined ? {} : { catalogMap }),
    ...(mapVersion === undefined ? {} : { mapVersion }),
  };
}
