import type {
  AccountId,
  ClientMessage,
  RankedStanding,
  RelayReason,
  RoomSettings,
} from '@open-northland/net-protocol';
import type { RankedHost, RankedSettings } from './host.js';
import { choiceRefusal, nationsRefusal, type RankedEntry, type RankedLobby } from './lobby.js';
import { chosenMap, openTerms, rankedRoomSettings } from './terms.js';

type Creation = Extract<ClientMessage, { kind: 'createRankedRoom' }>;
type Join = Extract<ClientMessage, { kind: 'joinRoom' }>;

/** What makes a new room a ranked one. */
export interface RankedOpening extends Pick<Creation, 'choice'> {
  readonly host: RankedHost;
  readonly terms: RankedSettings;
  /** The room's settings until its map is drawn or changed. */
  readonly settings: RoomSettings;
  readonly entry: RankedEntry;
}

/** The way into a relay's ranked rooms: whether they take anyone now, and which account comes. A ticket
 *  is spent by reading it, so everything else is checked before it. */
export class RankedDesk {
  constructor(
    /** Null on a relay that plays no ranked games. */
    private readonly host: RankedHost | null,
    /** Unix epoch milliseconds. */
    private readonly wallClock: () => number,
    /** Whether a ranked room of the relay keeps the account from entering another. */
    private readonly holds: (account: AccountId) => boolean,
  ) {}

  /** Whether a ranked room can be opened now. */
  get open(): boolean {
    return this.host !== null && !('code' in openTerms(this.host, this.wallClock()));
  }

  /** Whose ticket it is, for a player who stays in the hall. */
  identify(ticket: string): RankedStanding | RelayReason {
    return this.host === null ? { code: 'rankedUnavailable' } : this.host.verifyTicket(ticket);
  }

  create({ name, choice, nations, ticket }: Creation): RankedOpening | RelayReason {
    const { host } = this;
    if (host === null) return { code: 'rankedUnavailable' };
    const terms = openTerms(host, this.wallClock());
    if ('code' in terms) return terms;
    const refusal = choiceRefusal(terms, choice);
    if (refusal !== null) return refusal;
    const entry = this.enter(host, terms, nations, ticket);
    if ('code' in entry) return entry;
    return {
      host,
      terms,
      choice,
      settings: rankedRoomSettings(name, terms, chosenMap(terms, choice) ?? null),
      entry,
    };
  }

  join(lobby: RankedLobby, { nations, ticket }: Join): RankedEntry | RelayReason {
    if (lobby.full) return { code: 'rankedFull' };
    if (ticket === undefined) return { code: 'ticketRequired' };
    if (nations === undefined) return { code: 'nationsRequired' };
    if (this.host === null) return { code: 'rankedUnavailable' };
    const terms = openTerms(this.host, this.wallClock());
    if ('code' in terms) return terms;
    return this.enter(this.host, terms, nations, ticket);
  }

  private enter(
    host: RankedHost,
    terms: RankedSettings,
    nations: readonly number[],
    ticket: string,
  ): RankedEntry | RelayReason {
    const refusal = nationsRefusal(terms, nations);
    if (refusal !== null) return refusal;
    const standing = host.verifyTicket(ticket);
    if ('code' in standing) return standing;
    if (this.holds(standing.account)) return { code: 'accountInRoom' };
    return { standing, nations };
  }
}
