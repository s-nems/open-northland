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
}

/**
 * Tells the relay what a room on the drawn map would be created with. The relay starts the match once both
 * players sent the same, so nothing of this browser alone goes in, such as what its address asks for.
 */
export function rankedSetup({ client, onFailed, prepare = prepareRoomGame }: RankedSetupDeps) {
  let turn: Turn | null = null;

  async function send(mine: Turn, map: VerifiedMapDocuments, own: RoomSettings): Promise<void> {
    try {
      const game = await prepare({ kind: 'map', mapId: map.mapId }, new URLSearchParams(), map);
      if (turn !== mine) return;
      const { mapRevision } = mine;
      client.sendRankedSetup({ mapRevision, settings: settingsOn(game, own), seats: game.seats });
    } catch (error) {
      if (turn === mine) onFailed(error);
    }
  }
  return {
    /** `map` is null until its files are checked. */
    update(room: RoomView | null, map: VerifiedMapDocuments | null): void {
      if (room?.ranked?.phase !== 'setup') {
        turn = null;
        return;
      }
      const { mapRevision, settings, ranked } = room;
      if (turn?.mapRevision !== mapRevision) turn = { mapRevision, asked: false };
      if (map === null || turn.asked || map.mapId !== ranked.mapId) return;
      turn.asked = true;
      void send(turn, map, settings);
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
