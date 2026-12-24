import type { GameSession } from '@open-northland/lockstep';
import {
  MAX_LOADING_PROGRESS,
  type RoomSettings,
  type RoomState,
  type RoomView,
  withFlag,
} from '@open-northland/net-protocol';
import type { Lobby } from '../lobby/lobby.js';
import type { Member } from '../member.js';

/** Serialize the public room without exposing its identity tokens or mutable membership objects. */
export function roomView(
  id: string,
  state: RoomState,
  creatorToken: string,
  { settings, mapRevision, seats }: Pick<Lobby, 'settings' | 'mapRevision' | 'seats'>,
  locked: boolean,
  members: ReadonlyMap<string, Member>,
  behindTicks: (member: Member) => number,
): Omit<RoomView, 'ranked'> {
  const creator = members.get(creatorToken);
  if (creator === undefined) throw new Error(`room ${id} has members but no creator`);
  return {
    id,
    state,
    creator: creator.nick,
    settings,
    mapRevision,
    locked,
    seats: seats.views(),
    members: [...members.values()].map((member) => ({
      nick: member.nick,
      ...withFlag(member.flag),
      seat: member.seat,
      connected: member.connected,
      compatibility: member.compatibility,
      load: member.load,
      loading: member.loaded ? MAX_LOADING_PROGRESS : member.loading,
      roundTripMs: member.connected ? member.roundTripMs : null,
      delayTicks: member.connected ? member.delayTicks : null,
      behindTicks: behindTicks(member),
    })),
  };
}

/** The descriptor every member gets, but for its own seat: the settings and the roster as they stood at
 *  the start, whatever the seats do after. */
export type SharedSession = Omit<GameSession, 'localSeat'>;

export function sharedSession(
  settings: RoomSettings,
  seats: GameSession['seats'],
  duel: boolean,
): SharedSession {
  return {
    ...(settings.initialSave === undefined ? {} : { initialSave: settings.initialSave }),
    ...(settings.kickedSeatMode === undefined ? {} : { kickedSeatMode: settings.kickedSeatMode }),
    world: settings.world,
    seed: settings.seed,
    seats,
    rules: settings.rules,
    ...(settings.options === undefined ? {} : { options: settings.options }),
    speed: settings.speed,
    ...(duel ? { duel: true } : {}),
  };
}
