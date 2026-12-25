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
import { type MapText, rankedRelayAt } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { LaunchEntry } from '../../../launch.js';
import { type ConnectionEvent, NetworkConnection } from '../../../net/connection.js';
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
import { relayIdentity, rememberFlag, rememberNick } from '../../relay/identity.js';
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
import { entryTicketFor } from './entry/ticket.js';
import { roomGamePick } from './game-pick.js';
import { networkHall } from './hall/index.js';
import { type HallRoom, isOwnLine } from './hall/model.js';
import { roomMapChange } from './map-change.js';
import { openingMaps } from './map-pick.js';
import { overtakenRefusal, relayAddress, validNetworkNick, worldTitle } from './model.js';
import { button } from './parts.js';
import { ownRankingCard } from './ranked/own-card.js';
import { type RankedPlay, rankedPlay } from './ranked/play.js';
import { mountRankedRoom, type RankedRoomScreen } from './ranked/room/index.js';
import { rankedSetup } from './ranked/setup.js';
import { ticketFor } from './ranked/ticket.js';
import { keepOnlinePlace, reloadedPlace } from './reload.js';
import { mountNetworkRoom } from './room/index.js';
import type { RoomScreen } from './room/types.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { RELAY_REGIONS, regionName, relayRegionAt } from './server/regions.js';
import { launchNetworkGame } from './start.js';

/** Whom a relay is to let in. */
interface Comer {
  readonly nick: string;
  /** The nick is the name of the player's account, which the relay has to know them by. */
  readonly ofAccount: boolean;
  /** Proves the account; without it the relay may still know this browser from a moment ago. */
  readonly ticket?: string;
}

export interface NetworkScreenServices {
  readonly account: () => PlayerAccount;
  readonly connect: (url: string, comer: Pick<Comer, 'nick' | 'ticket'>) => NetworkConnection;
  readonly assets: typeof roomAssets;
  readonly startGame: typeof launchNetworkGame;
  readonly ping: RelayPing;
  readonly ticket: typeof ticketFor;
  readonly entryTicket: (address: string) => ReturnType<typeof entryTicketFor>;
  /** What the accounts server says of ranked play. */
  readonly ranked: (relay: Parameters<typeof rankedPlay>[0]['relay'], onChanged: () => void) => RankedPlay;
}

/** How long another relay may take to welcome a player who joins a room on it, before the screen goes back
 *  to the one it left. A design value. */
const SWITCH_LIMIT_MS = 10_000;

const SERVICES: NetworkScreenServices = {
  account: () => pageApi().account,
  connect: (url, { nick, ticket }) =>
    new NetworkConnection(url, {
      ...relayIdentity(url, nick),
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
  const entry = networkEntry({
    initialAddress: params.get('relay'),
    ping: services.ping,
    player,
    isOfficial: (address) =>
      officialRelayAt(address) !== null || (play.answered || play.config !== null ? false : undefined),
    ranking: () => play.own,
    accountsGone: () => notice(copy.entry.accountsOff),
    enter: () => void enter(),
    giveUp: () => dropConnection(''),
  });
  const bar = connectionBar(() => dropConnection(''));
  const columns = node('div', 'network-menu__columns');
  let connection: NetworkConnection | null = null;
  /** The player's account is being proved for the relay they are on the way to. */
  let proving = false;
  /** They go there as the account, not by a nick. */
  let comesByAccount = false;
  /** What to tell when the relay wants a ticket all the same: why the player has none, or null for a ticket it
   *  did not take. Undefined while one can still be asked for. */
  let ticketless: string | null | undefined;
  let assets: ReturnType<typeof roomAssets> | null = null;
  /** Asks the relay for a started room's map this browser no longer has. */
  let mapRequest: RelayMapRequest | null = null;
  let room: RoomScreen | null = null;
  /** `room` while it is a ranked one, and what tells the relay how its map is set up. */
  let rankedRoom: RankedRoomScreen | null = null;
  let setup: ReturnType<typeof rankedSetup> | null = null;
  /** The profile last opened from this screen. */
  let profile: RankingWindow | null = null;
  /** The move to another official relay under way: the hall stays on the screen through it. */
  let moving: Move | null = null;
  /** The room of a finished match the relay put the player back into, while they were on the way to another:
   *  they leave it first, and `join` follows. */
  let leaving: { readonly join: () => void } | null = null;
  /** Joins the room this screen came to the relay for. */
  let wanted: { readonly roomId: string; readonly join: () => void } | null = null;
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
    setup?.update(null, null, false);
    enteredStartedRoom = false;
    roomHost.replaceChildren();
    browser.hidden = false;
    head.hidden = false;
  };
  const closeConnection = (): void => {
    generation++;
    busy = false;
    proving = false;
    comesByAccount = false;
    ticketless = undefined;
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
  const endMove = (): Move | null => {
    const ended = moving;
    clearTimeout(ended?.limit);
    moving = null;
    return ended;
  };
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place;
   *  Connect works again. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    endMove();
    closeConnection();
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
    official: () => ({ relays: play.relays, notHere: play.status() === 'notHere' }),
    worldTitle: (world) => worldTitle(world, mapNames),
    ping: services.ping,
    join(target, password) {
      const current = connection;
      if (current === null || !current.connected || busy) return;
      if (target.room.ranked !== undefined) {
        void joinRanked(target, password);
        return;
      }
      busy = true;
      sync();
      current.client.joinRoom(target.room.id, password);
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
  const create = createRoomCard(async ({ name, password, ranked }) => {
    const current = connection;
    const mine = generation;
    if (current === null || !current.connected || !current.client.welcomed || busy) return;
    if (ranked) {
      const ticket = await ticketOn(create.element, current.url);
      if (ticket !== null)
        current.client.createRankedRoom({ name, ticket, ...(password === undefined ? {} : { password }) });
      return;
    }
    busy = true;
    sync();
    let asked = false;
    try {
      const game = await prepareOpeningGame(params);
      if (disposed || mine !== generation || connection !== current || !current.connected) return;
      assets?.prepare(game.initial, game.handle);
      const rules = lobbyRules(initialLobbyOptions(params));
      current.client.createRoom(game.settings(name, rules), game.seats, password);
      asked = true;
    } finally {
      // Once asked, the relay's answer ends the wait: the room, or its refusal.
      if (!asked && mine === generation) {
        busy = false;
        sync();
      }
    }
  });
  const side = node('div', 'network-menu__side');
  side.append(own.element, create.element);
  columns.append(hall.rooms, side, hall.chat, hall.players);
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

  /** What the hall says of ranked play, as the relay and the accounts server last had it. */
  function showRanked(): void {
    if (disposed) return;
    own.update();
    entry.update();
    showServer();
    hall.showRelay();
    hall.repaintRooms();
    create.offerRanked(play.status() === 'open');
    const view = connection?.client.room;
    if (rankedRoom !== null && view != null) rankedRoom.update(view, connection?.connected === true);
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
   * A ticket for the relay at `address`, to be given to that one alone. Null after its refusal is told, or when the player let it be;
   * with a ticket the screen stays busy until the relay answers what it was asked for.
   */
  async function ticketOn(anchor: HTMLElement, address: string): Promise<string | null> {
    const current = connection;
    const mine = generation;
    busy = true;
    sync();
    const asked = await services.ticket(anchor, address, entry.form.fastest()?.id);
    if (disposed || mine !== generation || connection !== current) return null;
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
    notice(asked.text ?? '', asked.matchOn === undefined ? null : backToMatch(asked.matchOn));
    status.scrollIntoView?.({ block: 'nearest' });
    return null;
  }
  /** The way to the relay the player's match runs on; null when it is this one, which would have put this
   *  browser back into the match, or one this game knows no address of. */
  function backToMatch(relay: string): HTMLElement | null {
    if (connection === null || relayHere() === relay) return null;
    const url = [...play.relays, ...RELAY_REGIONS].find(({ id }) => id === relay)?.url;
    if (url === undefined) return null;
    const back = (): void => void moveTo(url, relay, () => undefined);
    return button(messages().networkRanked.entering.backToMatch, back);
  }
  async function joinRanked({ room: wantedRoom, on }: HallRoom, password?: string): Promise<void> {
    // Before the move, so a refusal costs the player nothing.
    const address = on?.url ?? connection?.url;
    if (address === undefined) return;
    const ticket = await ticketOn(hall.rooms, address);
    if (ticket === null) return;
    const join = (): void => {
      busy = true;
      sync();
      connection?.client.joinRoom(wantedRoom.id, password, ticket);
    };
    if (on === null) join();
    else
      await moveTo(on.url, on.relay, () => {
        wanted = { roomId: wantedRoom.id, join };
        join();
      });
  }

  /** Leaves this relay for another official one and does `arrived` there. One that does not answer costs
   *  nothing: the screen goes back to the relay it left. */
  async function moveTo(url: string, relay: string, arrived: () => void): Promise<void> {
    const from = connection;
    const mine = generation;
    if (from === null) return;
    busy = true;
    sync();
    const asked = await services.entryTicket(url);
    if (disposed || mine !== generation || connection !== from) return;
    if (!asked.ok) {
      busy = false;
      sync();
      notice(asked.text);
      return;
    }
    const text = formatMessage(messages().networkRanked.entering.switching, { region: regionName(relay) });
    const back = (): void => returnTo(from.url, relay);
    startMove(url, { nick: asked.nick, ofAccount: true, ticket: asked.ticket }, { text, arrived, back });
    notice('');
  }
  function returnTo(url: string, silent: string): void {
    const text = formatMessage(messages().networkRanked.entering.unreachable, { region: regionName(silent) });
    const move = { text: copy.connecting, arrived: () => notice(text), back: () => dropConnection(text) };
    startMove(url, ownAccount(), move);
    notice(text);
  }
  function startMove(url: string, comer: Comer, move: Omit<Move, 'limit'>): void {
    endMove();
    closeConnection();
    entry.form.showServer(url);
    moving = { ...move, limit: setTimeout(move.back, SWITCH_LIMIT_MS) };
    connectTo(url, comer);
    sync();
  }

  /** The official relay at the address of this connection, by its short name; null on any other, whatever it
   *  calls itself. */
  function relayHere(): string | null {
    const url = connection?.url;
    return url === undefined ? null : officialRelayAt(url);
  }
  function officialRelayAt(url: string): string | null {
    return rankedRelayAt(play.relays, url)?.id ?? relayRegionAt(url)?.id ?? null;
  }
  function serverLine(): string {
    const relay = connection?.client.welcomed === true ? relayHere() : null;
    return relay === null
      ? ''
      : formatMessage(messages().networkRanked.room.server, { region: regionName(relay) });
  }
  function showServer(): void {
    bar.server.textContent = serverLine();
  }

  function sync(): void {
    const connected = connection?.connected === true && connection.client.welcomed;
    /** Past the entry form, on a relay or between two. */
    const inside = connected || moving !== null;
    status.hidden = room !== null;
    entry.hold(connection === null && !proving ? null : ofAccount() ? 'account' : 'nick');
    entry.show(!inside && room === null);
    if (inside) element.insertBefore(status, browser);
    else entry.placeNotice(status);
    bar.element.hidden = !inside;
    columns.hidden = !inside;
    element.classList.toggle('is-entry', !inside && room === null);
    showServer();
    if (connected && connection !== null)
      keepOnlinePlace({ relay: connection.url, inRoom: room !== null, byAccount: ofAccount() });
    play.show(room === null);
    bar.name.textContent =
      moving?.text ?? formatMessage(copy.connected, { nick: connection?.client.nick ?? '' });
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
  function rankedRoomOn(current: NetworkConnection): RankedRoomScreen {
    play.learn();
    return mountRankedRoom({
      client: current.client,
      serverLine,
      mapItem: mapItemOf,
      mapTitle,
      peaceMinutes: play.peaceMinutes,
      news: play.news,
      openProfile: showProfile,
      onLeave: () => void askToLeave(false),
      onReturn: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: () => assets?.retry(),
      onRevealed: feedSetup,
      onAttention: () => sound.cue('chat'),
    });
  }
  function feedSetup(): void {
    const view = connection?.client.room ?? null;
    setup?.update(view, assets?.verifiedMap() ?? null, rankedRoom?.revealing === true);
  }
  function ordinaryRoomOn(current: NetworkConnection): RoomScreen {
    return mountNetworkRoom({
      client: current.client,
      copy: messages().networkRoom,
      savedRoster: () => assets?.savedRoster() ?? null,
      mapSlots: () => assets?.mapSlots() ?? null,
      mapRelations: () => assets?.mapRelations() ?? null,
      mapPreview: (world) => (world.kind === 'map' ? mapItemOf(world.mapId) : null),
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
      const forgotten = event.state === 'closed' && wantsTicket(event.reason);
      // The relay holds no place in a room for a player it does not know.
      if (forgotten && room !== null) arrival = rejoinRefusalText({ code: 'noRoom' }, rankedRoom !== null);
      // Whoever came by a nick learns this way that the server has accounts by now.
      if (forgotten && !ofAccount()) void player.features(true);
      if (forgotten && ofAccount()) {
        if (ticketless === undefined) {
          const { url } = current;
          closeConnection();
          resetRoom();
          void enterByAccount(url);
          return;
        }
        if (ticketless !== null && moving === null) {
          dropConnection(ticketless);
          return;
        }
      }
      if (event.state !== 'closed' && moving !== null) return;
      if (event.state === 'closed' && moving !== null) {
        moving.back();
        return;
      }
      if (event.state === 'reconnecting') {
        generation++;
        busy = false;
        mapRequest?.cancel();
        notice(copy.reconnecting);
      } else if (event.state === 'closed') {
        // A link that will not reopen leaves nothing to wait for, a restarted relay no room to show.
        const gap = relayVersionGap(event);
        dropConnection(
          relayCloseText(event),
          gap === null ? null : versionGapCard(gap, 'relay', runningGame()),
        );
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
        ticketless = undefined;
        notice(arrival);
        arrival = '';
        hall.showRelay();
        play.relayChanged();
        const moved = endMove();
        sync();
        if (entering || moved !== null) hall.rooms.focus();
        moved?.arrived();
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
        if (!isOwnLine(message, current.client.nick)) sound.cue('chat');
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
          const { join } = leaving;
          leaving = null;
          join();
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
        if (leaving !== null && message.of === 'joinRoom') break;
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
  async function enter(): Promise<void> {
    if (connection !== null || proving) return;
    const { address, nick, flag, rememberServer } = entry.form;
    const url = relayAddress(address.value);
    if (url === null) {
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
    if (byAccount) {
      await enterByAccount(url);
      return;
    }
    rememberNick(typed);
    notice(copy.connecting);
    connectTo(url, { nick: typed, ofAccount: false });
    sync();
  }
  /** Goes to the official relay at `url` under the player's account. Without a ticket it still tries, since the
   *  relay may keep this browser's place in a game. */
  async function enterByAccount(url: string): Promise<void> {
    const mine = generation;
    proving = true;
    comesByAccount = true;
    notice(copy.connecting);
    sync();
    const asked = await services.entryTicket(url);
    if (disposed || mine !== generation) return;
    if (!asked.ok && asked.signedOut) {
      // The session ended, or the server has no accounts any more, which the entry tells then.
      await player.features(true);
      if (!disposed && mine === generation) dropConnection(asked.text);
      return;
    }
    proving = false;
    connectTo(url, asked.ok ? { nick: asked.nick, ofAccount: true, ticket: asked.ticket } : ownAccount());
    ticketless = asked.ok ? null : asked.text;
    sync();
  }
  /** The player as the relay may still know this browser. */
  const ownAccount = (): Comer => ({ nick: player.name ?? messages().net.defaultNick, ofAccount: true });
  /** Whether the relay of this connection knows the player by the account. */
  const ofAccount = (): boolean =>
    comesByAccount || (connection !== null && entry.needsAccount(connection.url));
  function connectTo(url: string, comer: Comer): void {
    comesByAccount = comer.ofAccount;
    ticketless = comer.ticket === undefined ? undefined : null;
    try {
      listenTo(services.connect(url, comer));
    } catch (error) {
      closeConnection();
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
    entry.form.showServer(next.url);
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
  const typedNick = entry.form.nick.value.trim();
  if (left !== null) resume(left);
  else if (place !== null && (place.byAccount ? player.name !== null : validNetworkNick(typedNick))) {
    entry.form.showServer(place.relay);
    if (place.inRoom) arrival = messages().networkRanked.reloaded;
    notice(copy.connecting);
    connectTo(place.relay, place.byAccount ? ownAccount() : { nick: typedNick, ofAccount: false });
    sync();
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
      endMove();
      keepOnlinePlace(null);
      closeProfile();
      play.dispose();
      mapRequest?.cancel();
      unsubscribe();
      picker?.dispose();
      create.dispose();
      hall.dispose();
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

/** On the way to another relay. */
interface Move {
  /** What the player reads meanwhile. */
  readonly text: string;
  /** Once that relay has welcomed the player. */
  readonly arrived: () => void;
  /** When it does not. */
  readonly back: () => void;
  readonly limit: ReturnType<typeof setTimeout>;
}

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
