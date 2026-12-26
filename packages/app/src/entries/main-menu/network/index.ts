import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { errorText } from '@open-northland/client-shell/diag/error-text';
import { nextPaint } from '@open-northland/client-shell/next-paint';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { requireServedContent } from '@open-northland/content/map/loader';
import { apiBaseUrl, loadMapSources, playableMapSources } from '@open-northland/content/map-source/index';
import { type MapSelectItem, mapSourceItem } from '@open-northland/content/map-source/listing';
import {
  MAP_DELIVERY_PATIENCE_MINUTES,
  MapFilesDamagedError,
  MapFilmsLeftOutError,
  MapNotDeliveredError,
  type MapVerifyNotice,
} from '@open-northland/content/transfer/index';
import { type MapText, RANKED_REGIONS, rankedRelayAt } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { type ClosingCode, MAX_NICK_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { LaunchEntry } from '../../../launch.js';
import { type ConnectionEvent, NetworkConnection, type TimedLinkReport } from '../../../net/connection.js';
import { type RelayMapRequest, relayMapRequest } from '../../../net/map-request.js';
import { ownToken } from '../../../net/own-token.js';
import { rejoinRefusalText, relayFailureText, relayReasonText } from '../../../net/relay-reason.js';
import { takeRoomReturn } from '../../../net/room-return.js';
import { type StartedGame, startedGames } from '../../../net/started-game.js';
import { goBy, pageIdentity, relayIdentity, rememberFlag, rememberNick } from '../../relay/identity.js';
import { accountButton, requireAccount } from '../account/index.js';
import { menuConfirm } from '../confirm.js';
import { node } from '../dom.js';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { openProfile, type RankingWindow, rankingButton } from '../ranked/index.js';
import { screenHead } from '../screen-head.js';
import { roomAssets } from './assets.js';
import { connectionBar } from './connection-bar.js';
import { createRoomCard } from './create-card.js';
import { type PreparedRoomGame, prepareRoomGame } from './creation.js';
import { networkEntry } from './entry/index.js';
import { type EntryTicket, entryTicketFor } from './entry/ticket.js';
import { roomGamePick } from './game-pick.js';
import { networkHall } from './hall/index.js';
import { type HallRoom, isOwnLine, type OwnNames } from './hall/model.js';
import { roomMapChange } from './map-change.js';
import { openingMaps } from './map-pick.js';
import { overtakenRefusal, relayAddress, validNetworkNick, worldTitle } from './model.js';
import { button } from './parts.js';
import { ownRankingCard } from './ranked/own-card.js';
import { type RankedPlay, rankedPlay } from './ranked/play.js';
import { mountRankedRoom } from './ranked/room/index.js';
import { rankedSetup } from './ranked/setup.js';
import { ticketFor } from './ranked/ticket.js';
import { keepOnlinePlace, reloadedPlace } from './reload.js';
import { mountNetworkRoom } from './room/index.js';
import type { RoomScreen } from './room/types.js';
import {
  type Arrival,
  type Comer,
  closingOf,
  type Introduction,
  type Journey,
  setOut,
  type Traveller,
} from './server/journey.js';
import { type LostLink, lobbyKeeper } from './server/lobby-keeper.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { measuredRegions, type RelayRegion } from './server/region-pings.js';
import { regionName } from './server/regions.js';
import { type Door, type WayIn, wayIntoLobby, wayTo } from './server/way-in.js';
import { launchNetworkGame } from './start.js';

export interface NetworkScreenServices {
  readonly account: () => PlayerAccount;
  /** Onto an official relay. */
  readonly connect: Traveller['connect'];
  /** Onto a server of one's own. */
  readonly connectByNick: (url: string, nick: string) => NetworkConnection;
  readonly assets: typeof roomAssets;
  readonly startGame: typeof launchNetworkGame;
  readonly ping: RelayPing;
  readonly ticket: typeof ticketFor;
  readonly entryTicket: (address: string) => Promise<EntryTicket>;
  /** What the accounts server says of ranked play. */
  readonly ranked: (relay: Parameters<typeof rankedPlay>[0]['relay'], onChanged: () => void) => RankedPlay;
}

const SERVICES: NetworkScreenServices = {
  account: () => pageApi().account,
  connect: async (url, { nick, account, ticket }) =>
    new NetworkConnection(url, {
      ...(await pageIdentity(url, nick, account)),
      ...(ticket === undefined ? {} : { ticket }),
    }),
  connectByNick: (url, nick) => new NetworkConnection(url, relayIdentity(url, nick)),
  assets: roomAssets,
  startGame: launchNetworkGame,
  ping: pingRelay,
  ticket: ticketFor,
  entryTicket: (address) => entryTicketFor(address),
  ranked: (relay, onChanged) => {
    const { client, account } = pageApi();
    return rankedPlay({ api: new RankedApi(client), account, relay, onChanged });
  },
};

export function networkScreen(
  open: (screen: MenuScreen) => void,
  launch: LaunchEntry,
  params: URLSearchParams,
  sound: MenuSound,
  services: NetworkScreenServices = SERVICES,
) {
  const copy = messages().network;
  const element = node('section', 'main-menu__screen network-menu');
  const browser = node('div', 'network-menu__browser');
  const status = node('div', 'network-menu__notice');
  status.setAttribute('role', 'status');
  const roomHost = node('div');
  const player = services.account();
  const regions = measuredRegions(services.ping);
  const entry = networkEntry({
    initialAddress: params.get('relay'),
    player,
    isOfficial: (address) => regionAt(address) !== null || (regionsKnown() ? false : undefined),
    ranking: () => play.own,
    accountsGone: () => notice(copy.entry.accountsOff),
    enter: () => void enter(),
    giveUp: () => dropConnection(''),
  });
  const bar = connectionBar(() => dropConnection(''));
  const columns = node('div', 'network-menu__columns');
  let connection: NetworkConnection | null = null;
  /** The relay of `connection` let the player in. The lobby then stays on the screen whatever its link does. */
  let entered = false;
  /** What became of the link of `connection` since; null while it is up. */
  let lost: LostLink | null = null;
  /** The player's way onto a relay, from the entry or to the region of a room. */
  let journey: Journey | null = null;
  /** What they read on the way to another region, through which the lobby stays on the screen; null on no such. */
  let moving: string | null = null;
  /** They are on the relay, or on the way there, as their account and not by a nick. */
  let byAccount = false;
  let assets: ReturnType<typeof roomAssets> | null = null;
  /** Asks the relay for a started room's map this browser no longer has. */
  let mapRequest: RelayMapRequest | null = null;
  let room: RoomScreen | null = null;
  /** `room` while it is a ranked one, and what tells the relay how its map is set up. */
  let rankedRoom: RoomScreen | null = null;
  let setup: ReturnType<typeof rankedSetup> | null = null;
  /** The profile last opened from this screen. */
  let profile: RankingWindow | null = null;
  /** Asks for the room the player came to this relay for, once they are out of the room of a finished match that it
   *  put them back into. */
  let leaving: (() => void) | null = null;
  /** What the player reads once they are in a lobby, or back at the entry. */
  let greeting = '';
  /** The question on the screen whether to leave the room, and how far that was when it was asked. */
  let question: { readonly at: string | undefined; readonly gone: AbortController } | null = null;
  /** The maps and saves the host picks from, open over its room. */
  let picker: ReturnType<typeof roomGamePick> | null = null;
  let unsubscribe: () => void = () => undefined;
  let disposed = false;
  let handedOff = false;
  let busy = false;
  let generation = 0;
  let enteredStartedRoom = false;
  /** The map change the shown room last had. */
  let shownRevision = 0;
  /** What the next `left` says instead of `copy.left`: the relay explains a removal just before it. */
  let leftNotice: string | null = null;

  /** Map names for the room header; a room shown before the listing answers names its map by id. */
  let mapNames: ReadonlyMap<string, MapText | undefined> = new Map();
  let mapPreviews: ReadonlyMap<string, MapSelectItem> = new Map();
  const loadMapNames = (): void => {
    const api = apiBaseUrl();
    void loadMapSources().then((sources) => {
      mapNames = new Map(sources.map((source) => [source.entry.id, source.entry.name]));
      mapPreviews = new Map(sources.map((source) => [source.entry.id, mapSourceItem(source, api)]));
      const current = connection;
      if (disposed) return;
      hall.repaintRooms();
      if (room !== null && current?.client.room) room.update(current.client.room, current.connected);
    });
  };
  loadMapNames();

  const notice = (text: string, action: HTMLElement | null = null): void => {
    status.textContent = text;
    if (action !== null) status.append(' ', action);
    room?.notice(text);
    status.hidden = room !== null;
  };
  const filmsLeftOut = {
    damaged: copy.mapFilmsDamaged,
    tooLarge: copy.mapFilmsTooLarge,
    notReceived: copy.mapFilmsNotReceived,
  } as const satisfies Record<MapFilmsLeftOutError['reason'], string>;
  const failure = (error: unknown): void =>
    notice(
      error instanceof MapFilesDamagedError
        ? copy.mapFilesDamaged
        : error instanceof MapFilmsLeftOutError
          ? filmsLeftOut[error.reason]
          : formatMessage(copy.failed, {
              reason:
                error instanceof MapNotDeliveredError
                  ? formatMessage(copy.mapNotDelivered, { minutes: MAP_DELIVERY_PATIENCE_MINUTES })
                  : relayFailureText(error),
            }),
    );
  const verifyNotice: MapVerifyNotice = {
    async show() {
      notice(copy.verifyingMap);
      await nextPaint();
    },
    hide() {
      if (status.textContent === copy.verifyingMap) notice('');
    },
  };
  const resetRoom = (): void => {
    dropQuestion();
    closePicker();
    mapChange.observe(null);
    closeProfile();
    room?.dispose();
    room = null;
    rankedRoom = null;
    setup?.update(null, null);
    enteredStartedRoom = false;
    roomHost.replaceChildren();
    browser.hidden = false;
    head.hidden = false;
  };
  const closeConnection = (): void => {
    generation++;
    busy = false;
    moving = null;
    entered = false;
    lost = null;
    mapRequest?.cancel();
    mapRequest = null;
    unsubscribe();
    assets?.dispose();
    assets = null;
    setup = null;
    leaving = null;
    connection?.dispose();
    connection = null;
  };
  /** Whether what `mine`, a value of `generation`, was read for has been given up since. */
  const gone = (mine: number): boolean => disposed || mine !== generation;
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place;
   *  Connect works again. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    journey?.giveUp();
    journey = null;
    closeConnection();
    byAccount = false;
    keepOnlinePlace(null);
    hall.closePassword();
    leftNotice = null;
    resetRoom();
    notice(`${greeting} ${text}`.trim());
    greeting = '';
    if (card !== null) status.replaceChildren(card);
    sync();
    entry.focus();
  };
  const hall = networkHall({
    client: () => connection?.client ?? null,
    linked,
    self: ownNames,
    official: () => ({ here: here(), notHere: play.status() === 'notHere' }),
    worldTitle: (world) => worldTitle(world, mapNames),
    pings: regions,
    join(target, password) {
      if (!busy) void joinRoom(target, password);
    },
  });
  const head = screenHead('multiplayer', open);
  head.append(rankingButton());
  const playerAccount = accountButton(player);
  head.append(playerAccount.element);
  /** The card of a map: from this player's own lists, else from the copy the room delivered. */
  const mapItemOf = (mapId: string): MapSelectItem | null =>
    mapPreviews.get(mapId) ?? (assets?.verifiedMap()?.mapId === mapId ? assets.mapListing() : null);
  const mapTitle = (mapId: string): string => worldTitle({ kind: 'map', mapId }, mapNames);
  const play = services.ranked(
    () => {
      if (connection === null || !entered) return null;
      const { url, client } = connection;
      return { url, officialRelay: client.officialRelay, offersRanked: client.offersRanked };
    },
    () => showRanked(),
  );
  const own = ownRankingCard({
    play,
    signIn: () => void requireAccount(own.element, player),
    openProfile: showProfile,
  });
  const create = createRoomCard(async ({ name, password, ranked, region }) => {
    if (!entered || busy) return;
    const away = region === null || region.id === here()?.id ? null : awayTo(region);
    if (away === null && !answers()) return;
    if (ranked) {
      const ticket = await ticketOn(away);
      if (ticket === null) return;
      const locked = password === undefined ? {} : { password };
      await askOn(away, () => connection?.client.createRankedRoom({ name, ticket, ...locked }));
      return;
    }
    const mine = hold(away);
    const game = await prepareOpeningGame(params).catch((error: unknown) => {
      if (!gone(mine)) letGo();
      throw error;
    });
    if (gone(mine)) return;
    await askOn(away, () => {
      assets?.prepare(game.initial, game.handle);
      const rules = lobbyRules(initialLobbyOptions(params));
      connection?.client.createRoom(game.settings(name, rules), game.seats, password);
    });
  }, regions);
  const side = node('div', 'network-menu__side');
  side.append(own.element, create.element, hall.chat);
  const main = node('div', 'network-menu__main');
  main.append(hall.rooms, hall.players);
  columns.append(main, side);
  browser.append(entry.element, bar.element, columns);
  element.append(head, status, browser, roomHost);

  /** The lobby this player hosts over a live link, where alone the map can change. */
  const hostedLobby = (): RoomView | null => {
    const current = connection;
    const view = current?.connected ? current.client.room : null;
    const hosted = view?.state === 'lobby' && view.creator === current?.client.nick;
    return hosted && view.ranked === undefined ? view : null;
  };
  const mapNotChanged = (reason: string): void => notice(formatMessage(copy.mapNotChanged, { reason }));
  const mapChange = roomMapChange({
    params,
    hosted: hostedLobby,
    takeRules: () => room?.handOverRules() ?? null,
    send(game, settings, seats) {
      assets?.prepare(game.initial, game.handle);
      connection?.client.changeMap(settings, seats);
    },
    onBusy: (under) => room?.showMapChange(under),
    onFailed: (error) => mapNotChanged(errorText(error)),
  });
  function openPicker(): void {
    const view = hostedLobby();
    if (view === null || picker !== null) return;
    const { world, initialSave } = view.settings;
    picker = roomGamePick({
      mapId: world.kind === 'map' ? world.mapId : null,
      fromSave: initialSave !== undefined,
      onChoose(game) {
        closePicker();
        notice('');
        void mapChange.to(game);
      },
      onBack: closePicker,
    });
    roomHost.hidden = true;
    element.append(picker.element);
    picker.open();
    element.scrollTop = 0;
  }
  function closePicker(): void {
    if (picker === null) return;
    picker.dispose();
    picker = null;
    roomHost.hidden = false;
    // Hiding the focused control drops focus to <body>, where Esc would read as menu navigation.
    room?.focusMapChange();
  }

  /** What the screen says of ranked play and the regions, as the relay and the accounts server last had it. */
  function showRanked(): void {
    if (disposed) return;
    learnRegions();
    showRegions();
    own.update();
    entry.update();
    hall.showRelay();
    hall.repaintRooms();
    create.offerRanked(play.status() === 'open');
    const view = connection?.client.room;
    if (room !== null && view != null) room.update(view, connection?.connected === true);
  }
  function closeProfile(): void {
    profile?.close();
    profile = null;
  }
  function showProfile(accountId: string): void {
    closeProfile();
    profile = openProfile(accountId);
  }

  /** Holds the lobby for what the player asked for, on this relay or on the way to the one of `away`. The answer is
   *  for `gone`. */
  function hold(away: Away | null): number {
    busy = true;
    moving = away === null ? null : formatMessage(copy.entry.moving, { region: regionName(away.region.id) });
    sync();
    return generation;
  }
  function letGo(): void {
    busy = false;
    moving = null;
    sync();
  }
  /** Whether what is said to this relay reaches it now. */
  function linked(): boolean {
    return connection?.connected === true && lost === null;
  }
  /** Whether this relay can be asked for a room. While its link is down it can not, which the player is told. */
  function answers(): boolean {
    if (linked()) return true;
    const region = here();
    if (region !== null) notice(silentText(region));
    return false;
  }
  const silentText = ({ id }: RelayRegion): string =>
    formatMessage(copy.entry.regionSilent, { region: regionName(id) });

  /**
   * A ticket to a ranked room on this relay or on the one of `away`, to be given to that one alone. Null after its
   * refusal is told; with a ticket the screen stays held until the relay answers what it was asked for.
   */
  async function ticketOn(away: Away | null): Promise<string | null> {
    const address = away?.region.url ?? connection?.url;
    if (address === undefined) return null;
    const mine = hold(away);
    const nearest = regions.fastest()?.id;
    const asked = await services.ticket(
      address,
      RANKED_REGIONS.find((id) => id === nearest),
    );
    if (gone(mine)) return null;
    if (asked.ok) return asked.ticket;
    letGo();
    if (asked.shut !== undefined) {
      // The player's card has a line for that, which leaves when ranked games are back.
      notice('');
      play.isShut(asked.shut);
      own.element.scrollIntoView?.({ block: 'nearest' });
      return null;
    }
    notice(asked.text);
    status.scrollIntoView?.({ block: 'nearest' });
    if (asked.matchOn !== undefined) void offerMatch(asked.text, asked.matchOn);
    return null;
  }
  async function joinRoom({ room: target, on }: HallRoom, password?: string): Promise<void> {
    const region = on === null ? null : regionAt(on.url);
    const away = region === null ? null : awayTo(region);
    if (away === null && !answers()) return;
    if (target.ranked === undefined) {
      await askOn(away, () => connection?.client.joinRoom(target.id, password));
      return;
    }
    // Before the move, so a refusal costs the player nothing.
    const ticket = await ticketOn(away);
    if (ticket === null) return;
    await askOn(away, () => connection?.client.joinRoom(target.id, password, ticket));
  }

  /** Another region to go to, where the player is introduced from now on: beside whatever else the way there
   *  has to wait for. */
  const awayTo = (region: RelayRegion): Away => ({
    region,
    introduction: introduce(region.url),
  });
  /** Asks for a room on this relay or on the one of `away`. */
  async function askOn(away: Away | null, ask: () => void): Promise<void> {
    if (away !== null) {
      await moveTo(away, ask);
      return;
    }
    hold(null);
    ask();
  }
  /** Goes from this relay to the one of `away` and does `ask` there; true once the player is there. A relay that
   *  does not let them in costs nothing: they never left this one, and may be offered to go `again`. */
  async function moveTo(
    away: Away,
    ask: (() => void) | null = null,
    again: HTMLElement | null = null,
  ): Promise<boolean> {
    const { region, introduction } = away;
    hold(away);
    notice('');
    const arrival = await travel(wayTo({ url: region.url, known: false, introduction }));
    if (arrival === null) return false;
    if (arrival.connection !== null) {
      goOnWith(arrival.connection, ask);
      if (room === null) hall.rooms.focus();
      return true;
    }
    letGo();
    const { why } = arrival;
    if (why === null) notice(silentText(region), again);
    else notice(why.ofRelay ? `${regionName(region.id)}: ${why.text}` : why.text, again);
    status.scrollIntoView?.({ block: 'nearest' });
    // The button that was pressed was off meanwhile, which takes the keyboard from it.
    if (document.activeElement === document.body) hall.rooms.focus();
    return false;
  }

  /** Whoever sets out now, as the screen knows them. */
  const traveller = (): Traveller => ({
    byAccount,
    self,
    introduce,
    connect: services.connect,
  });
  /** Goes `way`, which the player asked for. Null once something else came first. */
  async function travel(way: WayIn): Promise<Arrival | null> {
    const mine = setOut(way, traveller());
    journey = mine;
    const arrival = await mine.ended;
    if (arrival?.connection === null && arrival.stale) await player.features(true);
    if (journey !== mine) {
      arrival?.connection?.dispose(false);
      return null;
    }
    journey = null;
    return arrival;
  }
  /** Goes `way` from the entry; `silent` is what the player reads where no relay answers. */
  async function comeIn(way: WayIn, silent: string): Promise<void> {
    notice(copy.connecting);
    learnRegions();
    const underWay = travel(way);
    sync();
    const arrival = await underWay;
    if (arrival === null) return;
    if (arrival.connection === null) {
      dropConnection(arrival.why?.text ?? silent, arrival.why?.card);
      return;
    }
    goOnWith(arrival.connection);
    greet();
    if (room === null)
      await offerSeat(
        ({ region }) => formatMessage(copy.entry.gameElsewhere, { region: regionName(region.id) }),
        messages().networkRoom.rejoin,
      );
  }
  /** A seat of the player in a started game, which they get back on its relay alone: in the region `on` where one is
   *  named. Null as well for one that another page of this browser may play. */
  async function ownSeat(on?: string): Promise<Seat | null> {
    for (const game of startedGames(self().account)) {
      const region = regionAt(game.relay);
      if (region === null || (on !== undefined && region.id !== on)) continue;
      if (await ownToken(game.token)) return { region, game };
    }
    return null;
  }
  async function seatDoor(on?: string): Promise<Door | null> {
    const seat = await ownSeat(on);
    if (seat === null) return null;
    goBy(seat.game);
    return { url: seat.region.url, known: true, tries: SEAT_TRIES };
  }
  /** Tells a player in the lobby `text` of the game that waits for them, with the way `back` to it. */
  async function offerSeat(text: (seat: Seat) => string, back: string, on?: string): Promise<void> {
    const mine = generation;
    const seat = await ownSeat(on);
    if (seat !== null && !gone(mine)) notice(text(seat), wayBack(seat, back));
  }
  /** Says `why` the player's match keeps them out of another, with the way back to it, in the region `on`. */
  const offerMatch = (why: string, on: string | undefined): Promise<void> =>
    offerSeat(() => why, messages().networkRanked.entering.backToMatch, on);
  function wayBack(seat: Seat, label: string): HTMLElement {
    const go = async (): Promise<void> => {
      if (busy) return;
      goBy(seat.game);
      const there = await moveTo(awayTo(seat.region), null, wayBack(seat, label));
      if (there && room === null) notice(messages().net.roomGoneWhileAway);
    };
    return button(label, () => void go());
  }

  /** Whether the accounts server was asked for the official relays, with an answer or without. */
  const regionsKnown = (): boolean => play.answered || play.config !== null;
  /** The region of the official relay at `address`; null for any other, whatever it calls itself. */
  function regionAt(address: string): RelayRegion | null {
    return rankedRelayAt(regions.regions, address);
  }
  /** The region of the relay the player is on. */
  const here = (): RelayRegion | null => (connection === null ? null : regionAt(connection.url));
  function ownNames(): OwnNames {
    return { nick: connection?.client.nick ?? '', account: byAccount ? player.name : null };
  }
  function regionLine(): string {
    const region = here();
    return region === null ? '' : formatMessage(copy.regionLine, { region: regionName(region.id) });
  }
  /** Takes the official relays over from the accounts server, before anything asks which they are. */
  function learnRegions(): void {
    if (regionsKnown()) regions.list(play.relays);
  }
  function showRegions(): void {
    const official = here() !== null;
    create.offerRegions(official);
    regions.show(room === null && (connection === null || official));
  }

  function sync(): void {
    learnRegions();
    const official = here() !== null;
    const connected = connection?.connected === true && connection.client.welcomed;
    status.hidden = room !== null;
    entry.hold(connection === null && journey === null ? null : byAccount ? 'account' : 'nick');
    entry.show(!entered && room === null);
    if (!entered) entry.placeNotice(status);
    // Only from elsewhere: a button in it would lose the keyboard.
    else if (status.nextSibling !== browser) element.insertBefore(status, browser);
    bar.element.hidden = !entered;
    columns.hidden = !entered;
    element.classList.toggle('is-entry', !entered && room === null);
    showRegions();
    if (connected && connection !== null)
      keepOnlinePlace({
        relay: connection.url,
        inRoom: room !== null,
        byAccount,
        official: byAccount || official,
      });
    play.show(room === null);
    bar.name.textContent =
      moving ??
      (lost === null
        ? formatMessage(copy.connected, { nick: connection?.client.nick ?? '' })
        : copy.reconnecting);
    // The lobby of the official relays is there without this one too.
    const usable = entered && !busy && (connected || official);
    create.enable(usable);
    hall.enable(usable);
    keeper.look();
  }
  const keeper = lobbyKeeper({
    regions,
    source() {
      const region = here();
      if (!entered || room !== null || busy || region === null) return null;
      return { region, lost, asksPassword: hall.asksPassword };
    },
    setOut: (way) => setOut(way, traveller()),
    goOnWith(next) {
      goOnWith(next);
      // The lobby has said it since it is up.
      greeting = '';
    },
    async giveUp({ why, stale }) {
      const reason = why ?? lost?.closed?.why;
      const mine = generation;
      if (stale) await player.features(true);
      if (!gone(mine)) dropConnection(reason?.text ?? copy.entry.noRegion, reason?.card);
    },
  });
  const touched = (): void => keeper.touched();
  element.addEventListener('pointerdown', touched, { capture: true });
  element.addEventListener('keydown', touched, { capture: true });

  function leaveRoom(): void {
    if (handedOff) return;
    generation++;
    mapRequest?.cancel();
    mapChange.observe(null);
    if (connection?.connected) connection.client.leaveRoom();
    else dropConnection(copy.left);
  }

  /** How far the room is, by which leaving it costs more or less. */
  function stage(): string | undefined {
    const view = connection?.client.room;
    return view?.ranked?.phase ?? view?.state;
  }
  /** An answer to it would be about a room that is gone or a match that has begun. */
  function dropQuestion(): void {
    question?.gone.abort();
    question = null;
  }
  /** Leaves the room, asking first where that costs more than the place in it. */
  async function askToLeave(always: boolean): Promise<void> {
    const asked = room;
    if (asked === null) return;
    const at = stage();
    const prompt =
      asked.leavePrompt() ??
      (always
        ? { title: copy.leaveTitle, message: copy.leavePrompt, confirm: copy.confirmLeave, cancel: copy.stay }
        : null);
    if (prompt !== null) {
      const gone = new AbortController();
      question = { at, gone };
      if (!(await menuConfirm(element, prompt, gone.signal))) return;
    }
    if (room === asked && stage() === at) leaveRoom();
  }

  function launchGame(): void {
    dropQuestion();
    const current = connection;
    const request = mapRequest;
    if (current === null || assets === null || request === null || busy) return;
    const started = current.client.room;
    closeProfile();
    if (
      started?.creator === current.client.nick &&
      started.ranked === undefined &&
      started.settings.world.kind === 'map'
    )
      patchStoredSettings({ netHostedMap: started.settings.world.mapId });
    const mine = generation;
    busy = true;
    notice(copy.starting);
    const failed = (error: unknown): void => {
      if (disposed || generation !== mine) return;
      failure(error);
      // A seat in a started game is given up only on purpose: the room stays up with the notice.
      if (enteredStartedRoom) busy = false;
      else leaveRoom();
    };
    void services
      .startGame(
        current,
        assets,
        (search) => {
          handedOff = true;
          dropQuestion();
          launch(search);
        },
        () => !disposed && generation === mine && connection === current,
        // The game's module never loaded: this screen holds the connection again and hears the room.
        // Leaving now would end every player's start, since the clock has not run; the room stays
        // up as a started one instead, to try again from or to leave on purpose.
        (error) => {
          handedOff = false;
          enteredStartedRoom = true;
          const view = current.client.room;
          if (view !== null) showRoom(current, view);
          failed(error);
        },
        request.request,
      )
      .catch(failed);
  }

  /** Mounts the room screen afresh, a started room's with its way back into the game. */
  function showRoom(current: NetworkConnection, view: RoomView): void {
    dropQuestion();
    room?.dispose();
    hall.closePassword();
    leftNotice = null;
    rankedRoom = view.ranked === undefined ? null : rankedRoomOn(current);
    const shown = rankedRoom ?? ordinaryRoomOn(current);
    room = shown;
    roomHost.replaceChildren(shown.element);
    shown.element.tabIndex = -1;
    shown.element.focus();
    browser.hidden = true;
    head.hidden = true;
    status.textContent = '';
    // The files first, so no seat reads the roster of the map before; then the room, so the replayed
    // lines take their speakers' seat colours.
    assets?.observe(view);
    shown.update(view, current.connected);
    shown.showChat(current.client.chat);
    feedSetup();
    element.scrollTop = 0;
    sync();
  }
  function rankedRoomOn(current: NetworkConnection): RoomScreen {
    play.learn();
    return mountRankedRoom({
      client: current.client,
      regionLine,
      mapItem: mapItemOf,
      mapTitle,
      peaceMinutes: play.peaceMinutes,
      news: play.news,
      openProfile: showProfile,
      onLeave: () => void askToLeave(false),
      onReturn: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: () => assets?.retry(),
      onAttention: () => sound.cue('chat'),
    });
  }
  function feedSetup(): void {
    const view = connection?.client.room ?? null;
    setup?.update(view, assets?.verifiedMap() ?? null);
  }
  function ordinaryRoomOn(current: NetworkConnection): RoomScreen {
    return mountNetworkRoom({
      client: current.client,
      copy: messages().networkRoom,
      savedRoster: () => assets?.savedRoster() ?? null,
      mapSlots: () => assets?.mapSlots() ?? null,
      mapRelations: () => assets?.mapRelations() ?? null,
      mapPreview: (world) => (world.kind === 'map' ? mapItemOf(world.mapId) : null),
      regionLine,
      onLeave: leaveRoom,
      onChangeMap: openPicker,
      rejoin: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: () => assets?.retry(),
      worldTitle: (world) => worldTitle(world, mapNames, assets?.verifiedMap() ?? null),
    });
  }

  function observe(event: ConnectionEvent): void {
    const current = connection;
    if (disposed || handedOff || current === null) return;
    if (event.kind === 'failure') {
      // Its `left` comes right after.
      if (event.what === 'room') leftNotice = errorText(event.error);
      failure(event.error);
      return;
    }
    if (event.kind === 'link') {
      if (event.state === 'closed') linkClosed(current, event);
      else linkChanged(current, event);
      return;
    }
    const message = event.message;
    assets?.observeMessage(message);
    if (mapRequest?.observe(message)) return;
    // The room's map transfer asks again on a refused map request itself; the player sees nothing of it.
    if (message.kind === 'rejected' && message.of === 'requestMap') return;
    switch (message.kind) {
      case 'welcome': {
        const entering = !entered;
        letIn();
        if (entering) greet();
        else if (status.textContent === copy.reconnecting) notice('');
        break;
      }
      case 'rooms':
        hall.showRooms();
        play.relayChanged();
        break;
      case 'presence':
        hall.showPresence();
        break;
      case 'hallChatHistory':
        hall.showChat();
        break;
      case 'hallChat':
        hall.observeChat(message);
        if (!isOwnLine(message, ownNames())) sound.cue('chat');
        break;
      case 'room':
        if (leaving !== null) break;
        busy = false;
        if (room === null) {
          enteredStartedRoom = message.room.state !== 'lobby';
          showRoom(current, message.room);
        } else {
          if (question !== null && question.at !== stage()) dropQuestion();
          const changed = message.room.mapRevision !== shownRevision;
          assets?.observe(message.room);
          room.update(message.room, current.connected);
          // After the room, which drops the edits of the map before instead of sending them on.
          mapChange.observe(message.room);
          if (hostedLobby() === null) closePicker();
          // A guest may be elsewhere, waiting for the game: it has to get ready again.
          if (changed && rankedRoom === null && message.room.creator !== current.client.nick)
            sound.cue('chat');
          feedSetup();
          sync();
        }
        shownRevision = message.room.mapRevision;
        break;
      case 'left':
        if (leaving !== null) {
          const ask = leaving;
          leaving = null;
          ask();
          break;
        }
        generation++;
        busy = false;
        mapRequest?.cancel();
        assets?.observe(null);
        resetRoom();
        notice(leftNotice ?? copy.left);
        leftNotice = null;
        sync();
        hall.rooms.focus();
        break;
      case 'chatHistory':
        room?.showChat(current.client.chat);
        break;
      case 'chat':
        room?.observeChat(message);
        // Another player's line rings, as the original lobby does; our own echo stays silent (a choice:
        // the original does not separate the two).
        if (message.from !== current.client.nick) sound.cue('chat');
        break;
      case 'rejected': {
        if (message.of === 'changeMap') {
          mapChange.refused();
          mapNotChanged(relayReasonText(message.reason));
          break;
        }
        const { room: refusedIn } = current.client;
        if (refusedIn !== null && refusedIn.ranked === undefined && overtakenRefusal(refusedIn, message))
          break;
        room?.rejected(message.of);
        // A chat line is nothing the screen waits for the answer to.
        if (message.of !== 'hallChat') busy = false;
        const refusal = formatMessage(messages().net.refused, { reason: relayReasonText(message.reason) });
        sync();
        // A refusal the hall's password field shows stays there, beside what the player retypes.
        if (message.of === 'joinRoom' && hall.joinRefused(message.reason, refusal)) notice('');
        else notice(refusal);
        // With the way back into that room, where the page that played there is gone.
        if (message.reason.code === 'accountInRoom') void offerMatch(refusal, here()?.id);
        break;
      }
      case 'error':
        if (message.reason.code === 'banned') {
          leftNotice = copy.banned;
          notice(copy.banned);
          break;
        }
        notice(
          formatMessage(messages().networkRelay.serverSays, { reason: relayReasonText(message.reason) }),
        );
        break;
      case 'start':
        // A token put back into a started room gets its `start` on connect; there the player
        // chooses between rejoining and leaving instead.
        if (!enteredStartedRoom) launchGame();
        break;
      default:
        break;
    }
  }

  /** The link of `connection` is up again, silent, or down for now. */
  function linkChanged(current: NetworkConnection, { state, atMs }: TimedLinkReport): void {
    // After a reconnection it is the relay's welcome that ends the loss.
    if (state === 'ok' && current.client.welcomed) lost = null;
    else if (state === 'reconnecting' || (state === 'quiet' && here() !== null))
      lost ??= { at: atMs, closed: null };
    if (state === 'reconnecting') {
      // The room may be anywhere by the time the link is back.
      dropQuestion();
      giveUpAsking();
      if (room !== null || here() === null) notice(copy.reconnecting);
    }
    if (current.client.room) room?.update(current.client.room, current.connected);
    sync();
  }
  /** What waited for this relay's answer gets none any more. The way to another relay goes on. */
  function giveUpAsking(): void {
    if (moving !== null) return;
    generation++;
    busy = false;
    mapRequest?.cancel();
  }
  /** The link will not reopen, and a room it led to is gone or out of reach. */
  function linkClosed(current: NetworkConnection, link: TimedLinkReport): void {
    const why = closingOf(link);
    const again = why.wantsTicket && byAccount;
    // Whoever plays on in another page of this browser goes nowhere from here.
    const goesOn = entered && here() !== null && (again || !(why.wantsTicket || isReplaced(link)));
    if (!goesOn) {
      // Whoever came by a nick learns this way that the server has accounts by now.
      if (why.wantsTicket) void player.features(true);
      dropConnection(why.text, why.card);
      return;
    }
    const first = again ? { url: current.url, known: false } : null;
    lost = { at: lost?.at ?? link.atMs, closed: { why: again ? null : why, first } };
    giveUpAsking();
    if (room !== null) {
      // A relay holds no place in a room for a player it does not know.
      if (again) greeting = rejoinRefusalText({ code: 'noRoom' }, rankedRoom !== null);
      resetRoom();
      notice(again ? greeting : why.text);
    }
    sync();
  }

  /** Goes where the player wants to, as the entry says. */
  function enter(): void {
    if (connection !== null || journey !== null) return;
    const { address, nick, flag, rememberServer } = entry.form;
    const server = entry.form.server();
    const url = server === null ? null : relayAddress(server);
    const region = url === null ? null : regionAt(url);
    if (server !== null && url === null) {
      address.focus();
      notice(copy.invalidServer);
      return;
    }
    const typed = nick.value.trim();
    byAccount = entry.needsAccount(url);
    if (!byAccount && !validNetworkNick(typed)) {
      nick.focus();
      notice(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
      return;
    }
    rememberServer();
    rememberFlag(flag.value());
    if (!byAccount) rememberNick(typed);
    if (url === null) void comeIn(wayIntoLobby(regions, seatDoor), copy.entry.noRegion);
    else if (region !== null) {
      const door = seatDoor(region.id).then((seat) => seat ?? { url, known: false });
      void comeIn(wayTo(door), silentText(region));
    } else comeByNick(url);
  }
  /** Onto a server of one's own, which the page asks until the player gives it up. */
  function comeByNick(url: string): void {
    notice(copy.connecting);
    try {
      listenTo(services.connectByNick(url, self().nick));
    } catch (error) {
      dropConnection('');
      failure(error);
    }
    sync();
  }
  /** The player as a relay may still know this browser. */
  const self = (): Comer =>
    byAccount
      ? { nick: player.name ?? messages().net.defaultNick, account: player.id }
      : { nick: entry.form.nick.value.trim(), account: null };
  /** The player as the official relay at `url` is to know them. */
  async function introduce(url: string): Promise<Introduction> {
    if (!byAccount) return { ok: true, comer: self() };
    const asked = await services.entryTicket(url);
    if (!asked.ok) return asked;
    const { nick, account, ticket } = asked;
    return { ok: true, comer: { nick, account, ticket } };
  }
  /** Listens to `next` as the screen's connection from now on. */
  function listenTo(next: NetworkConnection): void {
    connection = next;
    mapRequest = relayMapRequest(next.client);
    setup = rankedSetup({ client: next.client, onFailed: failure });
    assets = services.assets(
      next.client,
      failure,
      { verifyNotice },
      () => {
        const current = connection;
        if (room && current?.client.room) room.update(current.client.room, current.connected);
      },
      () => {
        loadMapNames();
        feedSetup();
      },
    );
    unsubscribe = next.subscribe(observe);
  }
  /** Goes on with `next`, on which the player is in, in place of the connection the screen had: in the room they
   *  are in there, else in the lobby, which stays as it is but for what differs. `ask` asks for the room the player
   *  came for. */
  function goOnWith(next: NetworkConnection, ask: (() => void) | null = null): void {
    closeConnection();
    listenTo(next);
    const view = next.client.room;
    letIn();
    if (view === null) {
      hall.showRooms();
      hall.showChat();
      if (ask === null) return;
      hold(null);
      ask();
    } else if (ask !== null && view.ranked?.phase === 'decided') {
      leaving = ask;
      hold(null);
      next.client.leaveRoom();
    } else {
      enteredStartedRoom = view.state !== 'lobby';
      showRoom(next, view);
      shownRevision = view.mapRevision;
    }
  }
  /** The relay of `connection` let the player in, or does again after a lost link. */
  function letIn(): void {
    entered = true;
    lost = null;
    play.relayChanged();
    showRanked();
    sync();
  }
  /** The player came from the entry. */
  function greet(): void {
    notice(greeting);
    greeting = '';
    if (room === null) hall.rooms.focus();
  }
  const onEscape = (): boolean => {
    if (picker !== null) {
      if (!picker.stepBack()) closePicker();
      return true;
    }
    if (room === null) return entry.stepBack();
    if (room.closePalette()) return true;
    // A stray Esc must not give the seat up; the Leave button stays one click.
    void askToLeave(true);
    return true;
  };
  // Nobody stays in the hall of an official relay after signing out, nor goes on to one. On the way it is mostly
  // the session that ended.
  const stopFollowing = player.subscribe(() => {
    if (player.current === null && byAccount && room === null)
      dropConnection(journey === null ? '' : messages().account.errors.signedOut);
  });
  const left = takeRoomReturn();
  const place = left === null ? reloadedPlace() : null;
  if (left !== null) {
    entry.form.showServer(null);
    // Only a ranked game leaves its connection behind.
    byAccount = true;
    goOnWith(left);
    // What became of its link while the game went down and nobody listened.
    if (left.linkState !== null) observe({ kind: 'link', ...left.linkState });
  } else if (
    place !== null &&
    (place.byAccount ? player.name !== null : validNetworkNick(entry.form.nick.value.trim()))
  ) {
    const { relay } = place;
    byAccount = place.byAccount;
    if (place.inRoom) greeting = messages().networkRanked.reloaded;
    entry.form.showServer(place.official ? null : relay);
    if (place.official)
      void comeIn(
        wayIntoLobby(regions, async () => (await seatDoor()) ?? { url: relay, known: true }),
        copy.entry.noRegion,
      );
    else comeByNick(relay);
  } else {
    sync();
    queueMicrotask(() => {
      if (!disposed) entry.focus();
    });
  }
  return {
    element,
    escape: onEscape,
    dispose(): void {
      disposed = true;
      generation++;
      dropQuestion();
      journey?.giveUp();
      keeper.dispose();
      keepOnlinePlace(null);
      closeProfile();
      play.dispose();
      mapRequest?.cancel();
      unsubscribe();
      picker?.dispose();
      create.dispose();
      hall.dispose();
      regions.dispose();
      stopFollowing();
      entry.dispose();
      playerAccount.dispose();
      room?.dispose();
      assets?.dispose();
      // Only the Leave button gives a seat in a started game up; leaving the screen keeps it.
      if (!handedOff) connection?.dispose(!enteredStartedRoom);
    },
  };
}

/** Another region to go to, with the player's introduction there under way. */
interface Away {
  readonly region: RelayRegion;
  readonly introduction: Promise<Introduction>;
}

/** The player's seat in a started game, whose token is this page's by now. */
interface Seat {
  readonly region: RelayRegion;
  readonly game: StartedGame;
}

/** How often the link to the relay that holds the player's seat may fail before they are let in elsewhere: a seat is
 *  worth a few seconds more than a lobby. A design value. */
const SEAT_TRIES = 3;

const REPLACED: ClosingCode = 'replaced';
/** Whether another connection took over whom this one was for. */
const isReplaced = ({ reason }: TimedLinkReport): boolean => reason === REPLACED;

/** The game a new room opens on: the map its creator last hosted, else the first one listed whose files
 *  prove playable, since the room is there to pick another. */
async function prepareOpeningGame(params: URLSearchParams): Promise<PreparedRoomGame> {
  // What no map can do without fails once here, not for each map.
  await requireServedContent();
  const api = apiBaseUrl();
  const maps = (await playableMapSources()).map((source) => mapSourceItem(source, api));
  let failure: unknown = new Error(messages().network.noMaps);
  for (const mapId of openingMaps(maps, readStoredSettings().netHostedMap)) {
    try {
      return await prepareRoomGame({ kind: 'map', mapId }, params);
    } catch (error) {
      diag.warn('net', 'a new room cannot open on a map', { mapId, error: errorText(error) });
      failure = error;
    }
  }
  throw failure;
}
