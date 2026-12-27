import { RANKED_REGIONS } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import type { NetworkConnection } from '../../../net/connection.js';
import { goBy } from '../../../net/identity.js';
import { textButton } from '../dom.js';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import { regionName } from '../region-name.js';
import type { HallRoom } from './hall/model.js';
import type { NewRoom } from './new-room.js';
import type { ScreenNotice } from './notice.js';
import { prepareOpeningGame } from './opening-game.js';
import type { RankedTicketResult, ticketFor } from './ranked/ticket.js';
import type { CredentialsResult } from './server/journey.js';
import { ownSeat, type Seat } from './server/own-seat.js';
import type { MeasuredRegions, RelayRegion } from './server/region-pings.js';
import { silentRegionText } from './server/regions.js';
import type { PlayerTravels } from './server/travels.js';
import { wayTo } from './server/way-in.js';
import type { RelayVisit } from './visit.js';
import type { PlayerWait } from './wait.js';

type Shut = NonNullable<Extract<RankedTicketResult, { readonly ok: false }>['shut']>;

interface RoomAsksDeps {
  readonly params: URLSearchParams;
  readonly visit: () => RelayVisit | null;
  readonly regions: MeasuredRegions;
  readonly travels: PlayerTravels;
  readonly wait: PlayerWait;
  readonly onWait: () => void;
  readonly notice: ScreenNotice;
  /** Takes the keyboard back where nothing came of what the player asked for. */
  readonly lobby: HTMLElement;
  readonly ticket: typeof ticketFor;
  /** Nobody gets a ticket now. */
  readonly onShut: (why: Shut) => void;
  /** Goes on with `next` in place of the connection before, and does `ask` there; true in the lobby of its relay. */
  readonly arrive: (next: NetworkConnection, ask: (() => void) | null) => boolean;
}

/** Another region to go to, with the player's credentials for it under way. */
interface Away {
  readonly region: RelayRegion;
  readonly credentials: Promise<CredentialsResult>;
}

/** Gets the player from the lobby into a room, a new one, one of the list or that of their started game: on this
 *  relay, or on the one of another region, to which they go first. */
export function roomAsks(deps: RoomAsksDeps) {
  const { params, visit, regions, travels, wait, onWait, notice, lobby, arrive } = deps;
  const copy = messages().network;
  const byAccount = (): boolean => visit()?.byAccount === true;

  /** Holds the lobby for what the player asked for, on this relay or on the way to the one of `away`. */
  function hold(away: Away | null): number {
    const moving =
      away === null ? null : formatMessage(copy.entry.moving, { region: regionName(away.region.id) });
    const turn = wait.begin(moving);
    if (moving !== null) notice.tell(moving);
    onWait();
    return turn;
  }
  function letGo(): void {
    if (wait.moving !== null) notice.untell(wait.moving);
    wait.end();
    onWait();
  }
  /** Whether this relay can be asked for a room. While its link is down it can not, which the player is told. */
  function answers(): boolean {
    const now = visit();
    if (now?.link.reaches === true) return true;
    if (now?.region != null) notice.tell(silentRegionText(now.region.id));
    return false;
  }
  /** Asks for the credentials at once, beside whatever else the way there has to wait for. */
  const awayTo = (region: RelayRegion): Away => ({
    region,
    credentials: travels.credentialsFor(region.url, byAccount()),
  });

  /**
   * A ticket to a ranked room on this relay or on the one of `away`, to be given to that one alone. Null after its
   * refusal is told; with a ticket the screen stays held until the relay answers what it was asked for.
   */
  async function ticketOn(away: Away | null): Promise<string | null> {
    const address = away?.region.url ?? visit()?.connection.url;
    if (address === undefined) return null;
    const mine = hold(away);
    const nearest = regions.fastest()?.id;
    const asked = await deps.ticket(
      address,
      RANKED_REGIONS.find((id) => id === nearest),
    );
    if (wait.turn !== mine) return null;
    if (asked.ok) return asked.ticket;
    letGo();
    if (asked.shut !== undefined) {
      // The player's card has a line for that, which leaves when ranked games are back.
      notice.tell('');
      deps.onShut(asked.shut);
      return null;
    }
    notice.tell(asked.text);
    if (asked.matchOn !== undefined) void offerMatch(asked.text, asked.matchOn);
    return null;
  }
  /** Asks for a room on this relay or on the one of `away`. */
  async function askOn(away: Away | null, ask: () => void): Promise<void> {
    const send = (): void => {
      wait.asks();
      ask();
    };
    if (away !== null) {
      await moveTo(away, send);
      return;
    }
    hold(null);
    send();
  }
  /** Moves to the relay of `away` and does `ask` there; true once in its lobby. On failure the player stays here,
   *  offered to go `again`. */
  async function moveTo(
    away: Away,
    ask: (() => void) | null = null,
    again: HTMLElement | null = null,
  ): Promise<boolean> {
    const { region, credentials } = away;
    hold(away);
    const arrival = await travels.go(wayTo({ url: region.url, known: false, credentials }), byAccount());
    if (arrival === null) return false;
    if (arrival.connection !== null) {
      notice.tell('');
      return arrive(arrival.connection, ask);
    }
    letGo();
    const { why } = arrival;
    if (why === null) notice.tell(silentRegionText(region.id), again);
    else notice.tell(why.ofRelay ? `${regionName(region.id)}: ${why.text}` : why.text, again);
    // The button that was pressed was off meanwhile, which takes the keyboard from it.
    if (document.activeElement === document.body) lobby.focus();
    return false;
  }

  /** Tells a player in the lobby `text` of the game that waits for them, with the way `back` to it. */
  async function offerSeat(text: (seat: Seat) => string, back: string, on?: string): Promise<void> {
    const mine = wait.turn;
    const seat = await ownSeat(regions, travels.self(byAccount()).account, on);
    if (seat !== null && wait.turn === mine) notice.tell(text(seat), wayBack(seat, back));
  }
  /** Says `why` the player's match keeps them out of another, with the way back to it, in the region `on`. */
  const offerMatch = (why: string, on: string | undefined): Promise<void> =>
    offerSeat(() => why, messages().networkRanked.entering.backToMatch, on);
  function wayBack(seat: Seat, label: string): HTMLElement {
    const go = async (): Promise<void> => {
      if (wait.busy) return;
      goBy(seat.game);
      const inLobby = await moveTo(awayTo(seat.region), null, wayBack(seat, label));
      if (inLobby) notice.tell(messages().net.roomGoneWhileAway);
    };
    return textButton('main-menu__ghost', label, () => void go());
  }

  return {
    async create({ name, password, ranked, region }: NewRoom): Promise<void> {
      const now = visit();
      if (now?.link.entered !== true || wait.busy) return;
      const away = region === null || region.id === now.region?.id ? null : awayTo(region);
      if (away === null && !answers()) return;
      if (ranked) {
        const ticket = await ticketOn(away);
        if (ticket === null) return;
        const locked = password === undefined ? {} : { password };
        await askOn(away, () => visit()?.client.createRankedRoom({ name, ticket, ...locked }));
        return;
      }
      const mine = hold(away);
      const game = await prepareOpeningGame(params).catch((error: unknown) => {
        if (wait.turn === mine) letGo();
        throw error;
      });
      if (wait.turn !== mine) return;
      await askOn(away, () => {
        const there = visit();
        there?.assets.prepare(game.initial, game.handle);
        const rules = lobbyRules(initialLobbyOptions(params));
        there?.client.createRoom(game.settings(name, rules), game.seats, password);
      });
    },
    async join({ room, on }: HallRoom, password?: string): Promise<void> {
      if (wait.busy) return;
      const region = on === null ? null : regions.at(on.url);
      const away = region === null ? null : awayTo(region);
      if (away === null && !answers()) return;
      if (room.ranked === undefined) {
        await askOn(away, () => visit()?.client.joinRoom(room.id, password));
        return;
      }
      // Before the move, so a refusal costs the player nothing.
      const ticket = await ticketOn(away);
      if (ticket === null) return;
      await askOn(away, () => visit()?.client.joinRoom(room.id, password, ticket));
    },
    /** Tells a player in the lobby of the started game that waits for them elsewhere, if there is one. */
    offerGame: (): Promise<void> =>
      offerSeat(
        ({ region }) => formatMessage(copy.entry.gameElsewhere, { region: regionName(region.id) }),
        messages().networkRoom.rejoin,
      ),
    offerMatch,
  };
}
