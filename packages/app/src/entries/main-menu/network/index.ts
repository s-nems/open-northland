import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { errorText } from '@open-northland/client-shell/diag/error-text';
import { nextPaint } from '@open-northland/client-shell/next-paint';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { runningGame } from '@open-northland/client-shell/update/outdated';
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
import { type ClientMessageKind, MAX_NICK_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { LaunchEntry } from '../../../launch.js';
import { type ConnectionEvent, NetworkConnection, type TimedLinkReport } from '../../../net/connection.js';
import { type RelayMapRequest, relayMapRequest } from '../../../net/map-request.js';
import {
  rejoinRefusalText,
  relayCloseText,
  relayFailureText,
  relayReasonText,
  relayVersionGap,
  wantsTicket,
} from '../../../net/relay-reason.js';
import { takeRoomReturn } from '../../../net/room-return.js';
import { startedGame } from '../../../net/started-game.js';
import { isOwnToken, relayIdentity, rememberFlag, rememberNick } from '../../relay/identity.js';
import { accountButton, requireAccount } from '../account/index.js';
import { menuConfirm } from '../confirm.js';
import { node } from '../dom.js';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { openProfile, type RankingWindow, rankingButton } from '../ranked/index.js';
import { screenHead } from '../screen-head.js';
import { versionGapCard } from '../version-gap.js';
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
import { pingRelay, type RelayPing } from './server/ping.js';
import { measuredRegions, type RelayRegion } from './server/region-pings.js';
import { regionName } from './server/regions.js';
import { type Door, type WayIn, wayIntoLobby, wayTo } from './server/way-in.js';
import { launchNetworkGame } from './start.js';

/** Whom a relay is to let in. */
interface Comer {
  readonly nick: string;
  /** The account the nick is the name of, which the relay has to know them by; null for a mere nick. */
  readonly account: string | null;
  /** Proves the account; without it the relay may still know this browser from a moment ago. */
  readonly ticket?: string;
}

export interface NetworkScreenServices {
  readonly account: () => PlayerAccount;
  readonly connect: (url: string, comer: Comer) => NetworkConnection;
  readonly assets: typeof roomAssets;
  readonly startGame: typeof launchNetworkGame;
  readonly ping: RelayPing;
  readonly ticket: typeof ticketFor;
  readonly entryTicket: (address: string) => Promise<EntryTicket>;
  /** What the accounts server says of ranked play. */
  readonly ranked: (relay: Parameters<typeof rankedPlay>[0]['relay'], onChanged: () => void) => RankedPlay;
}

/** How long an official relay may take to welcome a player over an open link before another one is tried, or the
 *  one they left. A design value. */
const WELCOME_LIMIT_MS = 10_000;

const SERVICES: NetworkScreenServices = {
  account: () => pageApi().account,
  connect: (url, { nick, account, ticket }) =>
    new NetworkConnection(url, {
      ...relayIdentity(url, nick, account),
      ...(ticket === undefined ? {} : { ticket }),
    }),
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
  /** The player is on the way onto a relay that no connection is made to yet. */
  let coming = false;
  /** They go there as the account, not by a nick. */
  let comesByAccount = false;
  let assets: ReturnType<typeof roomAssets> | null = null;
  /** Asks the relay for a started room's map this browser no longer has. */
  let mapRequest: RelayMapRequest | null = null;
  let room: RoomScreen | null = null;
  /** `room` while it is a ranked one, and what tells the relay how its map is set up. */
  let rankedRoom: RoomScreen | null = null;
  let setup: ReturnType<typeof rankedSetup> | null = null;
  /** The profile last opened from this screen. */
  let profile: RankingWindow | null = null;
  /** What follows from an official relay letting the player in, or not, while that is open. */
  let trial: Trial | null = null;
  /** What the player reads on the way from one official relay to another, through which the hall stays on the
   *  screen; null on any other way. */
  let between: string | null = null;
  /** The room of a finished match the relay put the player back into, while they were on the way to another:
   *  they leave it first, and `ask` follows. */
  let leaving: { readonly ask: () => void } | null = null;
  /** Asks for the room this screen came to the relay for, null for one to be made. */
  let wanted: { readonly roomId: string | null; readonly ask: () => void } | null = null;
  /** What the next welcome is greeted with, or the player's return to the entry. */
  let arrival = '';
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
    coming = false;
    comesByAccount = false;
    mapRequest?.cancel();
    mapRequest = null;
    unsubscribe();
    assets?.dispose();
    assets = null;
    setup = null;
    wanted = null;
    leaving = null;
    connection?.dispose();
    connection = null;
  };
  const endTrial = (): Trial | null => {
    const ended = trial;
    clearTimeout(ended?.limit);
    trial = null;
    return ended;
  };
  /** Whether what `mine`, a value of `generation`, was read for has been given up since. */
  const gone = (mine: number): boolean => disposed || mine !== generation;
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place;
   *  Connect works again. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    endTrial();
    closeConnection();
    between = null;
    keepOnlinePlace(null);
    hall.closePassword();
    leftNotice = null;
    resetRoom();
    notice(`${arrival} ${text}`.trim());
    arrival = '';
    if (card !== null) status.replaceChildren(card);
    sync();
    entry.focus();
  };
  const hall = networkHall({
    client: () => connection?.client ?? null,
    self: ownNames,
    official: () => ({ here: here(), notHere: play.status() === 'notHere' }),
    worldTitle: (world) => worldTitle(world, mapNames),
    pings: regions,
    join(target, password) {
      if (connection?.connected === true && !busy) void joinRoom(target, password);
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
      if (connection?.client.welcomed !== true) return null;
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
    const current = connection;
    if (current === null || !current.connected || !current.client.welcomed || busy) return;
    const away = region === null || region.id === here()?.id ? null : awayTo(region);
    if (ranked) {
      const ticket = await ticketOn(away?.region.url ?? current.url);
      if (ticket === null) return;
      const locked = password === undefined ? {} : { password };
      await askOn(away, null, () => connection?.client.createRankedRoom({ name, ticket, ...locked }));
      return;
    }
    const mine = generation;
    busy = true;
    sync();
    const game = await prepareOpeningGame(params).catch((error: unknown) => {
      if (!gone(mine)) {
        busy = false;
        sync();
      }
      throw error;
    });
    if (gone(mine)) return;
    await askOn(away, null, () => {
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

  /**
   * A ticket to a ranked room for the relay at `address`, to be given to that one alone. Null after its refusal
   * is told; with a ticket the screen stays busy until the relay answers what it was asked for.
   */
  async function ticketOn(address: string): Promise<string | null> {
    const mine = generation;
    busy = true;
    sync();
    const nearest = regions.fastest()?.id;
    const asked = await services.ticket(
      address,
      RANKED_REGIONS.find((id) => id === nearest),
    );
    if (gone(mine)) return null;
    if (asked.ok) return asked.ticket;
    busy = false;
    sync();
    if (asked.shut !== undefined) {
      // The player's card has a line for that, which leaves when ranked games are back.
      notice('');
      play.isShut(asked.shut);
      own.element.scrollIntoView?.({ block: 'nearest' });
      return null;
    }
    notice(asked.text, asked.matchOn === undefined ? null : backToMatch(asked.matchOn));
    status.scrollIntoView?.({ block: 'nearest' });
    return null;
  }
  /** The way to the relay the player's match runs on; null when it is this one, which would have put this
   *  browser back into the match, or one this game knows no address of. */
  function backToMatch(relay: string): HTMLElement | null {
    if (connection === null || here()?.id === relay) return null;
    const region = regions.regions.find(({ id }) => id === relay);
    if (region === undefined) return null;
    const back = (): void => void moveTo(awayTo(region), () => undefined);
    return button(messages().networkRanked.entering.backToMatch, back);
  }
  async function joinRoom({ room: target, on }: HallRoom, password?: string): Promise<void> {
    const region = on === null ? null : regionAt(on.url);
    const away = region === null ? null : awayTo(region);
    if (target.ranked === undefined) {
      await askOn(away, target.id, () => connection?.client.joinRoom(target.id, password));
      return;
    }
    const address = region?.url ?? connection?.url;
    if (address === undefined) return;
    // Before the move, so a refusal costs the player nothing.
    const ticket = await ticketOn(address);
    if (ticket === null) return;
    await askOn(away, target.id, () => connection?.client.joinRoom(target.id, password, ticket));
  }

  /** Another region to go to, where the player is introduced from now on: beside whatever else the way there
   *  has to wait for. */
  const awayTo = (region: RelayRegion): Away => ({
    region,
    introduction: introduce(region.url, ofAccount()),
  });
  /** Asks for a room, the one named `roomId` or a new one, on this relay or on the one of `away`. */
  async function askOn(away: Away | null, roomId: string | null, ask: () => void): Promise<void> {
    const asking = (): void => {
      busy = true;
      sync();
      ask();
    };
    if (away === null) asking();
    else
      await moveTo(away, () => {
        wanted = { roomId, ask: asking };
        asking();
      });
  }
  /** Leaves this relay for the one of another region and does `arrived` there. A region that does not let the
   *  player in costs nothing: the screen goes back to the relay it left. */
  async function moveTo({ region, introduction }: Away, arrived: () => void): Promise<void> {
    const from = connection;
    const mine = generation;
    if (from === null) return;
    busy = true;
    sync();
    const asked = await introduction;
    if (gone(mine)) return;
    if (!asked.ok) {
      busy = false;
      sync();
      notice(asked.text);
      return;
    }
    const byAccount = ofAccount();
    const name = regionName(region.id);
    const failed = (why: Refusal | null): void => {
      const left: Door = { url: from.url, known: true };
      void comeIn({
        way: wayIntoLobby(regions, () => left, [region.url]),
        byAccount,
        over: copy.connecting,
        news:
          why === null ? formatMessage(copy.entry.regionSilent, { region: name }) : `${name}: ${why.text}`,
        silent: copy.entry.noRegion,
      });
    };
    closeConnection();
    entry.form.showServer(null);
    between = formatMessage(copy.entry.moving, { region: name });
    tryRelay(region.url, asked.comer, { arrived, failed });
    notice('');
  }

  /** Goes the way of `going`, relay after relay, until one lets the player in. */
  async function comeIn(
    going: Going,
    refused: Refusal | null = null,
    again: Door | null = null,
  ): Promise<void> {
    const { way, byAccount, over, news, silent } = going;
    endTrial();
    closeConnection();
    const mine = generation;
    between = over;
    coming = true;
    comesByAccount = byAccount;
    notice(over === null ? copy.connecting : news);
    sync();
    const door = again ?? (await way.next());
    if (gone(mine)) return;
    if (door === null) {
      dropConnection(refused?.text ?? silent, refused?.card);
      return;
    }
    const asked: Introduction = door.known
      ? { ok: true, comer: self(byAccount) }
      : await introduce(door.url, byAccount);
    if (gone(mine)) return;
    if (!asked.ok && asked.signedOut) {
      // The session ended, or the server has no accounts any more, which the entry tells then.
      await player.features(true);
      if (!gone(mine)) dropConnection(asked.text);
      return;
    }
    if (!asked.ok && asked.relayUnknown) {
      void comeIn(going, refused ?? { text: asked.text, card: null, wantsTicket: false });
      return;
    }
    const failed = (why: Refusal | null): void => {
      if (why?.wantsTicket !== true) void comeIn(going, refused ?? why);
      else if (!byAccount) {
        // Whoever comes by a nick learns this way that the server has accounts by now.
        void player.features(true);
        dropConnection(why.text);
      } else if (door.known) void comeIn(going, refused, { url: door.url, known: false });
      else if (asked.ok) void comeIn(going, refused ?? why);
      // There is no ticket to be had for any relay.
      else dropConnection(asked.text);
    };
    // Without a ticket the relay is still tried: it may keep this browser's place in a game.
    tryRelay(door.url, asked.ok ? asked.comer : self(byAccount), {
      arrived: () => news !== '' && notice(news),
      failed,
    });
  }
  /** Connects to an official relay, which has to let the player in for them to stay. */
  function tryRelay(url: string, comer: Comer, { arrived, failed }: Pick<Trial, 'arrived' | 'failed'>): void {
    coming = false;
    trial = { arrived, failed };
    connectTo(url, comer);
    sync();
  }
  /** Into the lobby of the official relays, first through `door` where the player has one. */
  function comeToLobby(byAccount: boolean, door: () => Door | null): void {
    entry.form.showServer(null);
    void comeIn({
      way: wayIntoLobby(regions, door),
      byAccount,
      over: null,
      news: '',
      silent: copy.entry.noRegion,
    });
  }
  /** The relay that holds the player's seat in a started game, which they get back on no other. */
  function seatedAt(byAccount: boolean): Door | null {
    const game = startedGame();
    if (game === null || regionAt(game.relay) === null) return null;
    const { account } = self(byAccount);
    return isOwnToken(game.relay, account, game.token) ? { url: game.relay, known: true } : null;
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
    const account = here() !== null && ofAccount() ? player.name : null;
    return { nick: connection?.client.nick ?? '', account };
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
    const official = here() !== null || between !== null;
    create.offerRegions(official);
    regions.show(room === null && (connection === null || official));
  }

  function sync(): void {
    learnRegions();
    const connected = connection?.connected === true && connection.client.welcomed;
    /** Past the entry form, on a relay or between two. */
    const inside = connected || between !== null;
    status.hidden = room !== null;
    entry.hold(connection === null && !coming ? null : ofAccount() ? 'account' : 'nick');
    entry.show(!inside && room === null);
    if (inside) element.insertBefore(status, browser);
    else entry.placeNotice(status);
    bar.element.hidden = !inside;
    columns.hidden = !inside;
    element.classList.toggle('is-entry', !inside && room === null);
    showRegions();
    if (connected && connection !== null) {
      const byAccount = ofAccount();
      keepOnlinePlace({
        relay: connection.url,
        inRoom: room !== null,
        byAccount,
        official: byAccount || here() !== null,
      });
    }
    play.show(room === null);
    bar.name.textContent = between ?? formatMessage(copy.connected, { nick: connection?.client.nick ?? '' });
    create.enable(connected && !busy);
    hall.enable(connected && !busy);
  }

  function leaveRoom(): void {
    generation++;
    mapRequest?.cancel();
    mapChange.observe(null);
    if (connection?.connected) connection.client.leaveRoom();
    else {
      mapRequest = null;
      unsubscribe();
      assets?.dispose();
      assets = null;
      connection?.dispose();
      connection = null;
      resetRoom();
      notice(copy.left);
      sync();
    }
  }

  /** Leaves the room, asking first where that costs more than the place in it. */
  async function askToLeave(always: boolean): Promise<void> {
    const asked = room;
    if (asked === null) return;
    const prompt =
      asked.leavePrompt() ??
      (always
        ? { title: copy.leaveTitle, message: copy.leavePrompt, confirm: copy.confirmLeave, cancel: copy.stay }
        : null);
    if (prompt !== null && !(await menuConfirm(element, prompt))) return;
    if (!disposed && room === asked) leaveRoom();
  }

  function launchGame(): void {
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
      // Without its worker this page reaches no relay at all.
      if (event.what === 'worker' && trial !== null) dropConnection('');
      failure(event.error);
      return;
    }
    if (event.kind === 'link') {
      if (trial !== null) {
        // One that does not answer at once gives way: the player waits no longer than for an answer.
        if (event.state === 'reconnecting') trial.failed(null);
        else if (event.state === 'closed') trial.failed(refusalOf(event));
        // Not sooner: a slow line may take long to bring the page's own network worker.
        else if (event.state === 'ok') {
          const { failed } = trial;
          trial.limit ??= setTimeout(() => failed(null), WELCOME_LIMIT_MS);
        }
        return;
      }
      if (event.state === 'closed' && wantsTicket(event.reason)) {
        // The relay holds no place in a room for a player it does not know.
        if (room !== null) arrival = rejoinRefusalText({ code: 'noRoom' }, rankedRoom !== null);
        if (ofAccount()) {
          const door: Door = { url: current.url, known: false };
          closeConnection();
          resetRoom();
          comeToLobby(true, () => door);
          return;
        }
        // Whoever came by a nick learns this way that the server has accounts by now.
        void player.features(true);
      }
      if (event.state === 'reconnecting') {
        generation++;
        busy = false;
        mapRequest?.cancel();
        notice(copy.reconnecting);
      } else if (event.state === 'closed') {
        // A link that will not reopen leaves nothing to wait for, a restarted relay no room to show.
        const { text, card } = refusalOf(event);
        dropConnection(text, card);
        return;
      }
      room && current.client.room && room.update(current.client.room, current.connected);
      sync();
      return;
    }
    const message = event.message;
    assets?.observeMessage(message);
    if (mapRequest?.observe(message)) return;
    // The room's map transfer asks again on a refused map request itself; the player sees nothing of it.
    if (message.kind === 'rejected' && message.of === 'requestMap') return;
    switch (message.kind) {
      case 'welcome': {
        // One that only tells the player's new name takes the focus from nothing.
        const entering = columns.hidden;
        notice(arrival);
        arrival = '';
        hall.showRelay();
        play.relayChanged();
        const tried = endTrial();
        between = null;
        sync();
        if (entering || tried !== null) hall.rooms.focus();
        tried?.arrived();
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
        if (
          wanted !== null &&
          message.room.id !== wanted.roomId &&
          message.room.ranked?.phase === 'decided'
        ) {
          leaving = wanted;
          wanted = null;
          current.client.leaveRoom();
        }
        if (leaving !== null && message.room.ranked?.phase === 'decided') break;
        wanted = null;
        busy = false;
        if (room === null) {
          enteredStartedRoom = message.room.state !== 'lobby';
          showRoom(current, message.room);
        } else {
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
          const { ask } = leaving;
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
        // The first try, made from the room being left.
        if (leaving !== null && ROOM_REQUESTS.includes(message.of)) break;
        wanted = null;
        if (message.of === 'changeMap') {
          mapChange.refused();
          mapNotChanged(relayReasonText(message.reason));
          break;
        }
        const { room: refusedIn } = current.client;
        if (refusedIn !== null && refusedIn.ranked === undefined && overtakenRefusal(refusedIn, message))
          break;
        room?.rejected(message.of);
        busy = false;
        const refusal = formatMessage(messages().net.refused, { reason: relayReasonText(message.reason) });
        sync();
        // A refusal the hall's password field shows stays there, beside what the player retypes.
        if (message.of === 'joinRoom' && hall.joinRefused(message.reason, refusal)) notice('');
        else notice(refusal);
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

  /** Goes where the player wants to, as the entry says. */
  function enter(): void {
    if (connection !== null || coming) return;
    const { address, nick, flag, rememberServer } = entry.form;
    const server = entry.form.server();
    const url = server === null ? null : relayAddress(server);
    if (server !== null && url === null) {
      address.focus();
      notice(copy.invalidServer);
      return;
    }
    const typed = nick.value.trim();
    const byAccount = entry.needsAccount(url);
    if (!byAccount && !validNetworkNick(typed)) {
      nick.focus();
      notice(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
      return;
    }
    rememberServer();
    rememberFlag(flag.value());
    if (!byAccount) rememberNick(typed);
    if (url === null) comeToLobby(byAccount, () => seatedAt(byAccount));
    else if (byAccount)
      void comeIn({
        way: wayTo(url),
        byAccount,
        over: null,
        news: '',
        silent: messages().account.errors.unreachable,
      });
    else comeByNick(url, typed);
  }
  function comeByNick(url: string, nick: string): void {
    notice(copy.connecting);
    connectTo(url, { nick, account: null });
    sync();
  }
  /** The player as the relay may still know this browser. */
  const self = (byAccount: boolean): Comer =>
    byAccount
      ? { nick: player.name ?? messages().net.defaultNick, account: player.id }
      : { nick: entry.form.nick.value.trim(), account: null };
  /** The player as the official relay at `url` is to know them. */
  async function introduce(url: string, byAccount: boolean): Promise<Introduction> {
    if (!byAccount) return { ok: true, comer: self(false) };
    const asked = await services.entryTicket(url);
    if (!asked.ok) return asked;
    const { nick, account, ticket } = asked;
    return { ok: true, comer: { nick, account, ticket } };
  }
  /** Whether the relay of this connection knows the player by the account. */
  const ofAccount = (): boolean =>
    comesByAccount || (connection !== null && entry.needsAccount(connection.url));
  function connectTo(url: string, comer: Comer): void {
    comesByAccount = comer.account !== null;
    try {
      listenTo(services.connect(url, comer));
    } catch (error) {
      dropConnection('');
      failure(error);
    }
  }
  /** The screen goes on with `next` as its connection. */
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
  /** Goes on with the connection a game left behind, in the room it is in. */
  function resume(next: NetworkConnection): void {
    entry.form.showServer(null);
    // Only a ranked game leaves its connection behind.
    comesByAccount = true;
    listenTo(next);
    hall.showRelay();
    const view = next.client.room;
    if (view === null) {
      hall.showRooms();
      hall.showPresence();
      hall.showChat();
      sync();
      return;
    }
    enteredStartedRoom = view.state !== 'lobby';
    showRoom(next, view);
    shownRevision = view.mapRevision;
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
  // Nobody stays in the hall of an official relay after signing out.
  const stopFollowing = player.subscribe(() => {
    if (player.current === null && connection !== null && room === null && ofAccount()) dropConnection('');
  });
  const left = takeRoomReturn();
  const place = left === null ? reloadedPlace() : null;
  const { nick: typedNick } = self(false);
  if (left !== null) resume(left);
  else if (place !== null && (place.byAccount ? player.name !== null : validNetworkNick(typedNick))) {
    const { relay, byAccount } = place;
    if (place.inRoom) arrival = messages().networkRanked.reloaded;
    if (place.official) comeToLobby(byAccount, () => ({ url: relay, known: true }));
    else {
      entry.form.showServer(relay);
      comeByNick(relay, typedNick);
    }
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
      endTrial();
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

/** The player as a relay is to know them, or why the account cannot be proved to it. */
type Introduction = { readonly ok: true; readonly comer: Comer } | Extract<EntryTicket, { ok: false }>;

/** A connection to an official relay that has not let the player in yet. */
interface Trial {
  /** Once it did. */
  readonly arrived: () => void;
  /** When it does not; `why` is its word on it, null for none. */
  readonly failed: (why: Refusal | null) => void;
  /** Runs from the moment the link is open. */
  limit?: ReturnType<typeof setTimeout>;
}

/** Why a relay closed the connection. */
interface Refusal {
  readonly text: string;
  /** Shown in place of `text`. */
  readonly card: HTMLElement | null;
  /** A ticket, or another one, may get further. */
  readonly wantsTicket: boolean;
}

function refusalOf(link: TimedLinkReport): Refusal {
  const gap = relayVersionGap(link);
  return {
    text: relayCloseText(link),
    card: gap === null ? null : versionGapCard(gap, 'relay', runningGame()),
    wantsTicket: wantsTicket(link.reason),
  };
}

/** The way onto the official relays, from the entry or from the hall of one that was left. */
interface Going {
  readonly way: WayIn;
  /** The player goes as the account, not by a nick. */
  readonly byAccount: boolean;
  /** What the line over the hall says meanwhile, for a player who comes from there; null at the entry. */
  readonly over: string | null;
  /** What the player reads meanwhile and once there; empty for nothing. */
  readonly news: string;
  /** What they read where no relay answers. */
  readonly silent: string;
}

/** What asks a relay for a room, whose refusal means that the player is in another one. */
const ROOM_REQUESTS: readonly ClientMessageKind[] = ['joinRoom', 'createRoom', 'createRankedRoom'];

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
