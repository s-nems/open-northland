import { messages } from '@open-northland/i18n';
import type { SessionRules } from '@open-northland/lockstep';
import type { RoomSeatSetup, RoomSettings, RoomView } from '@open-northland/net-protocol';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import { type PreparedRoomGame, prepareRoomGame, type RoomGame } from './creation.js';
import { seatCivilization } from './room/model.js';

/** How long the files of the new map may take to read and check. A design value: seconds are usual, and past
 *  it the host would rather play the map it has. */
export const MAP_PREPARATION_LIMIT_MS = 60_000;

export interface MapChangeOptions {
  readonly params: URLSearchParams;
  /** The lobby this player hosts over a live link, null while there is none to change. */
  readonly hosted: () => RoomView | null;
  /** The room's rules with the edits still on their way to the relay, which no edit follows any more. */
  readonly takeRules: () => SessionRules | null;
  readonly send: (game: PreparedRoomGame, settings: RoomSettings, seats: readonly RoomSeatSetup[]) => void;
  /** Called with true when a change begins, with false when the room plays the new map or kept the old. */
  readonly onBusy: (busy: boolean) => void;
  /** The new map could not be prepared; the room kept the one it had. */
  readonly onFailed: (error: unknown) => void;
}

/** The host's change of the map in its room, one at a time: the files are read and checked first, and the
 *  room keeps the map it has until the relay shows it with the new one. */
export function roomMapChange(options: MapChangeOptions) {
  /** The change under way, by the revision it replaces. */
  let change: { readonly from: number } | null = null;
  /** The rules the host had set before the room took a saved game, which brings its own. */
  let ownRules: SessionRules | null = null;
  function end(): void {
    if (change === null) return;
    change = null;
    options.onBusy(false);
  }
  async function to(game: RoomGame): Promise<void> {
    const before = options.hosted();
    if (change !== null || before === null) return;
    const mine = { from: before.mapRevision };
    change = mine;
    options.onBusy(true);
    const limit = setTimeout(() => {
      if (change !== mine) return;
      end();
      options.onFailed(new Error(messages().network.mapTooSlow));
    }, MAP_PREPARATION_LIMIT_MS);
    try {
      const prepared = await prepareRoomGame(game, options.params);
      if (change !== mine) return;
      const room = options.hosted();
      if (room === null) {
        end();
        return;
      }
      const resumed = room.settings.initialSave !== undefined;
      if (!resumed) ownRules = options.takeRules();
      const rules = ownRules ?? lobbyRules(initialLobbyOptions(options.params));
      options.send(
        prepared,
        // How rich the deposits are belongs to the map, as its own options do.
        prepared.settings(room.settings.name, { ...rules, basicYield: null, oreYield: null }),
        resumed || game.kind === 'save' ? prepared.seats : keptNations(prepared.seats, room),
      );
    } catch (error) {
      if (change !== mine) return;
      end();
      options.onFailed(error);
    } finally {
      clearTimeout(limit);
    }
  }
  return {
    to,
    /** Follows the room's view, null once the player is out of the room. */
    observe(room: RoomView | null): void {
      if (room === null) ownRules = null;
      if (room === null || room.mapRevision !== change?.from || options.hosted() === null) end();
    },
    /** The relay refused the change: the room keeps its map. */
    refused: end,
  };
}

/** `seats` of the new map with the nations picked in `room`: a person who keeps the seat, as the relay lets
 *  whoever finds its number claimable, goes on as the nation it chose. Colours are the new map's, whose
 *  sides may go by them. */
function keptNations(seats: readonly RoomSeatSetup[], room: RoomView): readonly RoomSeatSetup[] {
  return seats.map((seat) => {
    const held = room.seats.find((old) => old.player === seat.player);
    if (held === undefined || held.nick === null || !seat.claimable || seatCivilization(seat) === null)
      return seat;
    return held.tribe === undefined || held.tribe === held.authoredTribe
      ? seat
      : { ...seat, tribe: held.tribe };
  });
}
