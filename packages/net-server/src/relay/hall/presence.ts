import {
  lastVisits,
  MAX_ONLINE_PLAYERS,
  MAX_RECENT_PLAYERS,
  type OfficialPlayer,
  type OfficialPlayers,
  type OnlinePlayer,
  type RemotePlayers,
  type RemoteRoom,
  type ServerMessage,
} from '@open-northland/net-protocol';

/** How long somebody of an official relay who is gone from all of them still shows as there: a move to another
 *  relay or a lost link takes a few seconds to come back as news. */
export const COMING_BACK_MS = 5000;

/** What this relay shows of the other official ones. */
export interface RemoteLobby extends Omit<RemotePlayers, 'revision'> {
  readonly rooms: readonly RemoteRoom[];
}

export const EMPTY_LOBBY: RemoteLobby = { rooms: [], online: [], recent: [] };

type PresenceMessage = Required<Extract<ServerMessage, { kind: 'presence' }>>;
type Present = OfficialPlayer & Pick<OnlinePlayer, 'relay'>;

/**
 * Who is there and who was lately, on this relay and the other official ones together: a person once, by the
 * account, however many connections and relays they are on.
 */
export class Presence {
  /** Who was shown last, by person. */
  private shown: ReadonlyMap<string, { readonly player: Present; readonly at: number }> = new Map();

  constructor(
    /** Whether players of this relay may turn up on another one. */
    private readonly official: boolean,
  ) {}

  /** `now` is on a clock that never goes back. */
  message(
    here: OfficialPlayers,
    elsewhere: Pick<RemoteLobby, 'online' | 'recent'>,
    now: number,
  ): PresenceMessage {
    const online = oncePerPerson([...here.online, ...elsewhere.online]);
    const there = this.official ? this.andComingBack(online, now) : online;
    const isThere = isAmong(there);
    return {
      kind: 'presence',
      online: there.slice(0, MAX_ONLINE_PLAYERS).map(({ account: _, ...player }) => player),
      recent: lastVisits([...here.recent, ...elsewhere.recent])
        .filter((visit) => !isThere(visit))
        .slice(0, MAX_RECENT_PLAYERS)
        .map(({ nick, at }) => ({ nick, at })),
    };
  }

  /** `online`, and in the hall whoever left so lately that they may be on their way. */
  private andComingBack(online: readonly Present[], now: number): readonly Present[] {
    const isThere = isAmong(online);
    const gone = [...this.shown].filter(
      ([, { player, at }]) => now - at < COMING_BACK_MS && !isThere(player),
    );
    this.shown = new Map([
      ...online.map((player) => [personOf(player), { player, at: now }] as const),
      ...gone,
    ]);
    const coming = gone.map(([, { player }]) => {
      const { roomName: _, ...rest } = player;
      return { ...rest, room: null };
    });
    return [...online, ...coming];
  }
}

/** Each person once, in a room before the hall, else where they come first. */
export function oncePerPerson<Player extends Present>(players: readonly Player[]): readonly Player[] {
  const persons = new Map<string, Player>();
  for (const player of players) {
    const person = personOf(player);
    const known = persons.get(person);
    const isInRoom = known?.room === null && player.room !== null;
    // Where somebody is who is on this relay is not for another one to say.
    const maySay = player.relay === undefined || known?.relay !== undefined;
    if (known === undefined || (isInRoom && maySay)) persons.set(person, player);
  }
  return [...persons.values()];
}

/** An account is one person on every relay. A mere nick may be anybody's on another one. */
function personOf({ account, nick, relay = '' }: Present): string {
  return account === undefined ? `${relay} ${nick}` : `account ${account}`;
}

/** Whether somebody is among `players`, by the account or by a nick that reads the same. */
export function isAmong(players: readonly Present[]): (one: Pick<Present, 'account' | 'nick'>) => boolean {
  const accounts = new Set(players.map(({ account }) => account));
  const nicks = new Set(players.map(({ nick }) => nick));
  return ({ account, nick }) => nicks.has(nick) || (account !== undefined && accounts.has(account));
}
