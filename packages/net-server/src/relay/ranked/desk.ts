import type {
  AccountId,
  AccountStanding,
  ClientMessage,
  OfficialSettings,
  RelayReason,
  RoomSettings,
} from '@open-northland/net-protocol';
import type { OfficialHost } from '../official-host.js';
import type { RankedLobby } from './lobby.js';
import { openTerms, rankedRoomSettings } from './terms.js';

type Creation = Extract<ClientMessage, { kind: 'createRankedRoom' }>;
type Join = Extract<ClientMessage, { kind: 'joinRoom' }>;

/** What makes a new room a ranked one. */
export interface RankedOpening {
  readonly host: OfficialHost;
  readonly terms: OfficialSettings;
  /** The room's settings until its creator changes them or its map is drawn. */
  readonly settings: RoomSettings;
  readonly standing: AccountStanding;
}

/** The way into a relay's ranked rooms: whether they take anyone now, and which account comes. A ticket
 *  is spent by reading it, so everything else is checked before it. */
export class RankedDesk {
  constructor(
    /** Null on a relay that plays no ranked games. */
    private readonly host: OfficialHost | null,
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number,
    /** Whether a ranked room of the relay keeps the account from entering another. */
    private readonly holds: (account: AccountId) => boolean,
  ) {}

  /** Whether a ranked room can be opened now. */
  get open(): boolean {
    return this.host !== null && !('code' in openTerms(this.host, this.wallClock()));
  }

  create({ name, ticket }: Creation): RankedOpening | RelayReason {
    const { host } = this;
    if (host === null) return { code: 'rankedUnavailable' };
    const terms = openTerms(host, this.wallClock());
    if ('code' in terms) return terms;
    const standing = this.enter(host, ticket);
    if ('code' in standing) return standing;
    return { host, terms, settings: rankedRoomSettings(name, terms.speeds[0], null), standing };
  }

  join(lobby: RankedLobby, { ticket }: Join): AccountStanding | RelayReason {
    if (lobby.full) return { code: 'rankedFull' };
    if (ticket === undefined) return { code: 'ticketRequired' };
    if (this.host === null) return { code: 'rankedUnavailable' };
    const terms = openTerms(this.host, this.wallClock());
    return 'code' in terms ? terms : this.enter(this.host, ticket);
  }

  private enter(host: OfficialHost, ticket: string): AccountStanding | RelayReason {
    const standing = host.verifyTicket(ticket);
    if ('code' in standing) return standing;
    return this.holds(standing.account) ? { code: 'accountInRoom' } : standing;
  }
}
