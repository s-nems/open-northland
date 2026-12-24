import {
  type PlayerFlag,
  type RoomMemberView,
  type RoomSeatView,
  type SeatedPlayer,
  withFlag,
} from '@open-northland/net-protocol';
import type { KeptView } from './kept-view.js';

type SeatsOfRoom = { readonly seats: readonly Pick<RoomSeatView, 'player' | 'nick'>[] };
type PeopleOfRoom = SeatsOfRoom & {
  readonly members?: readonly Pick<RoomMemberView, 'nick' | 'flag'>[];
};

export interface SeatNicks {
  note(room: PeopleOfRoom | null): void;
  nickOf(player: number): string | undefined;
  /** Everyone who played a seat, by seat, with the flag this tab last saw beside their nick. */
  players(): readonly SeatedPlayer[];
}

/** The nick of the person sitting in `player`'s seat now; a seat its player left or turned to watching
 *  has none. */
export function seatedNick(room: SeatsOfRoom | null, player: number): string | undefined {
  for (const seat of room?.seats ?? []) if (seat.player === player) return seat.nick ?? undefined;
  return undefined;
}

/** The nick last seen in each seat of a running room. The room clears a seat's nick when its player
 *  turns to watching or leaves; the seat keeps it here and in `kept`, so the result names it by who
 *  played it, after a reload of the tab too. */
export function createSeatNicks(kept: Pick<KeptView, 'seatNicks' | 'setSeatNicks'> | null): SeatNicks {
  const nicks = new Map<number, string>(kept?.seatNicks() ?? []);
  const flags = new Map<string, PlayerFlag | undefined>();
  return {
    note(room): void {
      for (const { nick, flag } of room?.members ?? []) flags.set(nick, flag);
      let changed = false;
      for (const seat of room?.seats ?? []) {
        if (seat.nick === null || nicks.get(seat.player) === seat.nick) continue;
        nicks.set(seat.player, seat.nick);
        changed = true;
      }
      if (changed) kept?.setSeatNicks([...nicks]);
    },
    nickOf: (player) => nicks.get(player),
    players: () =>
      [...nicks]
        .sort(([a], [b]) => a - b)
        .map(([seat, nick]) => ({ seat, nick, ...withFlag(flags.get(nick)) })),
  };
}
