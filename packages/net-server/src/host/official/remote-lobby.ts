import {
  fittingRooms,
  lastVisits,
  MAX_REMOTE_ROOMS,
  type OfficialSyncAnswer,
  type RemotePlayers,
  roomLater,
} from '@open-northland/net-protocol';
import { EMPTY_LOBBY, type RemoteLobby } from '../../relay/hall/presence.js';

/** The lobbies of the other relays, put together from the answers of the accounts server. */
export class RemoteLobbies {
  private players: RemotePlayers | null = null;
  private lobby: RemoteLobby = EMPTY_LOBBY;
  private takenAt = 0;

  constructor(
    /** This relay, whose own lobby is none of them. */
    private readonly relayId: string,
    private readonly onOwnClock: (serverTime: number) => number,
  ) {}

  /** For `OfficialSyncRequest.playersHeard`. */
  get playersHeard(): string | null {
    return this.players?.revision ?? null;
  }

  /** What the answer makes of them; `now` is on a clock that never goes back. */
  take(
    { rooms, players, unheard }: Pick<OfficialSyncAnswer, 'rooms' | 'players' | 'unheard'>,
    now: number,
  ): RemoteLobby {
    if (players !== null) {
      this.players = {
        ...players,
        recent: players.recent.map((visit) => ({ ...visit, at: this.onOwnClock(visit.at) })),
      };
    }
    const { online = [], recent = [] } = this.players ?? {};
    const before = this.lobby;
    const isOther = ({ relay }: { readonly relay: string }): boolean => relay !== this.relayId;
    // A server that has just started knows only the relays that spoke since.
    const stands = ({ relay }: { readonly relay: string }): boolean => unheard.includes(relay);
    const later = now - this.takenAt;
    this.takenAt = now;
    const kept = before.rooms.filter(stands);
    const all = [
      ...rooms.filter(isOther),
      ...kept.map((remote) => ({ ...remote, room: roomLater(remote.room, later) })),
    ];
    this.lobby = {
      rooms: fittingRooms(all, MAX_REMOTE_ROOMS, ({ room }) => room),
      online: [...online.filter(isOther), ...before.online.filter(stands)],
      recent: unheard.length === 0 ? recent : lastVisits([...recent, ...before.recent]),
    };
    return this.lobby;
  }

  forget(): RemoteLobby {
    this.players = null;
    this.lobby = EMPTY_LOBBY;
    return this.lobby;
  }
}
