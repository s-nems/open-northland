import type { PlayerAccount } from '@open-northland/client-shell/api/account';
import { pageApi } from '@open-northland/client-shell/api/page';
import { RankedApi } from '@open-northland/client-shell/api/ranked';
import { errorText } from '@open-northland/client-shell/diag/error-text';
import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH, type RoomView } from '@open-northland/net-protocol';
import type { LaunchEntry } from '../../../launch.js';
import { type ConnectionEvent, NetworkConnection, type TimedLinkReport } from '../../../net/connection.js';
import { rejoinRefusalText, relayReasonText } from '../../../net/relay-reason.js';
import { takeRoomReturn } from '../../../net/room-return.js';
import { pageIdentity, relayIdentity, rememberFlag, rememberNick } from '../../relay/identity.js';
import { accountButton, requireAccount } from '../account/index.js';
import { node } from '../dom.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { openProfile, type RankingWindow, rankingButton } from '../ranked/index.js';
import { screenHead } from '../screen-head.js';
import { roomAssets } from './assets.js';
import { connectionBar } from './connection-bar.js';
import { createRoomCard } from './create-card.js';
import { networkEntry } from './entry/index.js';
import { type EntryTicket, entryTicketFor } from './entry/ticket.js';
import { networkHall } from './hall/index.js';
import { isOwnLine, type OwnNames } from './hall/model.js';
import { hostMap } from './host-map.js';
import { leaveQuestion } from './leave-question.js';
import { overtakenRefusal, relayAddress, validNetworkNick } from './model.js';
import { screenNotice } from './notice.js';
import { ownMaps } from './own-maps.js';
import { ownRankingCard } from './ranked/own-card.js';
import { type RankedPlay, rankedPlay } from './ranked/play.js';
import { mountRankedRoom } from './ranked/room/index.js';
import { ticketFor } from './ranked/ticket.js';
import { keepOnlinePlace, reloadedPlace } from './reload.js';
import { mountNetworkRoom } from './room/index.js';
import type { RoomScreen } from './room/types.js';
import { roomAsks } from './room-asks.js';
import type { Traveller } from './server/journey.js';
import { lobbyKeeper } from './server/lobby-keeper.js';
import { seatDoor } from './server/own-seat.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { measuredRegions, type RelayRegion } from './server/region-pings.js';
import { regionName, silentRegionText } from './server/regions.js';
import { playerTravels } from './server/travels.js';
import { type WayIn, wayIntoLobby, wayTo } from './server/way-in.js';
import { launchNetworkGame } from './start.js';
import { type RelayVisit, relayVisit } from './visit.js';
import { playerWait } from './wait.js';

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
  const roomHost = node('div');
  const player = services.account();
  const regions = measuredRegions(services.ping);
  const entry = networkEntry({
    initialAddress: params.get('relay'),
    player,
    isOfficial: (address) => regions.at(address) !== null,
    ranking: () => play.own,
    accountsGone: () => notice.tell(copy.entry.accountsOff),
    enter: () => void enter(),
    giveUp: () => dropConnection(''),
  });
  const travels = playerTravels({
    player,
    nick: () => entry.form.nick.value.trim(),
    connect: services.connect,
    entryTicket: services.entryTicket,
  });
  const bar = connectionBar(() => dropConnection(''));
  const columns = node('div', 'network-menu__columns');
  /** The connection the screen has. */
  let visit: RelayVisit | null = null;
  const wait = playerWait();
  let room: RoomScreen | null = null;
  /** `room` while it is a ranked one. */
  let rankedRoom: RoomScreen | null = null;
  /** The profile last opened from this screen. */
  let profile: RankingWindow | null = null;
  /** Asks for the room the player came to this relay for, once they are out of the room of a finished match that it
   *  put them back into. */
  let leaving: (() => void) | null = null;
  /** What the player reads once they are in a lobby, or back at the entry. */
  let greeting = '';
  let disposed = false;
  let handedOff = false;
  let enteredStartedRoom = false;
  /** The map change the shown room last had. */
  let shownRevision = 0;
  /** What the next `left` says instead of `copy.left`: the relay explains a removal just before it. */
  let leftNotice: string | null = null;

  const maps = ownMaps(() => {
    if (disposed) return;
    hall.repaintRooms();
    refreshRoom();
  });
  /** Shows the room as the relay has it, beside what else is known by now. */
  function refreshRoom(): void {
    const view = visit?.client.room;
    if (room !== null && view != null) room.update(view, visit?.connection.connected === true);
  }

  const notice = screenNotice((text) => {
    room?.notice(text);
    return room !== null;
  });
  const resetRoom = (): void => {
    question.drop();
    mapPick.observe(null);
    closeProfile();
    room?.dispose();
    room = null;
    rankedRoom = null;
    visit?.dropSetup();
    enteredStartedRoom = false;
    roomHost.replaceChildren();
    browser.hidden = false;
    head.hidden = false;
  };
  const closeConnection = (): void => {
    wait.giveUp();
    leaving = null;
    visit?.release();
    visit?.connection.dispose();
    visit = null;
  };
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place;
   *  Connect works again. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    travels.giveUp();
    closeConnection();
    travels.byAccount = false;
    keepOnlinePlace(null);
    hall.closePassword();
    leftNotice = null;
    resetRoom();
    notice.tell(`${greeting} ${text}`.trim());
    greeting = '';
    if (card !== null) notice.element.replaceChildren(card);
    sync();
    entry.focus();
  };
  const hall = networkHall({
    client: () => visit?.client ?? null,
    linked: () => visit?.link.reaches === true,
    self: ownNames,
    official: () => ({ here: here(), notHere: play.status() === 'notHere' }),
    worldTitle: (world) => maps.title(world),
    pings: regions,
    join: (target, password) => void asks.join(target, password),
  });
  const head = screenHead('multiplayer', open);
  head.append(rankingButton());
  const playerAccount = accountButton(player);
  head.append(playerAccount.element);
  /** The card of a map: from this player's own lists, else from the copy the room delivered. */
  const mapItemOf = (mapId: string): MapSelectItem | null =>
    maps.card(mapId) ?? (visit?.assets.verifiedMap()?.mapId === mapId ? visit.assets.mapListing() : null);
  const play = services.ranked(
    () => {
      if (visit === null || !visit.link.entered) return null;
      const { client, connection } = visit;
      return { url: connection.url, officialRelay: client.officialRelay, offersRanked: client.offersRanked };
    },
    () => showRanked(),
  );
  const own = ownRankingCard({
    play,
    signIn: () => void requireAccount(own.element, player),
    openProfile: showProfile,
  });
  const asks = roomAsks({
    params,
    visit: () => visit,
    regions,
    travels,
    wait,
    onWait: sync,
    notice,
    rooms: hall.rooms,
    ticket: services.ticket,
    onShut(why) {
      play.isShut(why);
      own.element.scrollIntoView?.({ block: 'nearest' });
    },
    arrive(next, ask) {
      goOnWith(next, ask);
      if (room === null) hall.rooms.focus();
      return room === null;
    },
  });
  const create = createRoomCard(asks.create, regions);
  const side = node('div', 'network-menu__side');
  side.append(own.element, create.element, hall.chat);
  const main = node('div', 'network-menu__main');
  main.append(hall.rooms, hall.players);
  columns.append(main, side);
  browser.append(entry.element, bar.element, columns);
  element.append(head, notice.element, browser, roomHost);

  const mapPick = hostMap({
    screen: element,
    covered: roomHost,
    connection: () => visit?.connection ?? null,
    room: () => room,
    notice,
    params,
    send(game, settings, seats) {
      visit?.assets.prepare(game.initial, game.handle);
      visit?.client.changeMap(settings, seats);
    },
  });
  const question = leaveQuestion({
    anchor: element,
    room: () => room,
    view: () => visit?.client.room ?? null,
    leave: leaveRoom,
  });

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
    refreshRoom();
  }
  function closeProfile(): void {
    profile?.close();
    profile = null;
  }
  function showProfile(accountId: string): void {
    closeProfile();
    profile = openProfile(accountId);
  }

  /** Goes `way` from the entry; `silent` is what the player reads where no relay answers. */
  async function comeIn(way: WayIn, silent: string): Promise<void> {
    notice.tell(copy.connecting);
    learnRegions();
    const underWay = travels.go(way);
    sync();
    const arrival = await underWay;
    if (arrival === null) return;
    if (arrival.connection === null) {
      dropConnection(arrival.why?.text ?? silent, arrival.why?.card);
      return;
    }
    goOnWith(arrival.connection);
    greet();
    if (room === null) await asks.offerGame();
  }
  /** The region of the relay the player is on. */
  const here = (): RelayRegion | null => visit?.region ?? null;
  function ownNames(): OwnNames {
    return { nick: visit?.client.nick ?? '', account: travels.byAccount ? player.name : null };
  }
  function regionLine(): string {
    const region = here();
    return region === null ? '' : formatMessage(copy.regionLine, { region: regionName(region.id) });
  }
  /** Takes the official relays over from the accounts server, before anything asks which they are. */
  function learnRegions(): void {
    if (play.answered) regions.list(play.relays);
  }
  function showRegions(): void {
    const official = here() !== null;
    create.offerRegions(official);
    regions.show(room === null && (visit === null || official));
  }

  function sync(): void {
    learnRegions();
    const official = here() !== null;
    const entered = visit?.link.entered === true;
    const connected = visit?.connection.connected === true && visit.client.welcomed;
    notice.element.hidden = room !== null;
    entry.hold(visit === null && !travels.underWay ? null : travels.byAccount ? 'account' : 'nick');
    entry.show(!entered && room === null);
    if (!entered) entry.placeNotice(notice.element);
    // Only from elsewhere: a button in it would lose the keyboard.
    else if (notice.element.nextSibling !== browser) element.insertBefore(notice.element, browser);
    bar.element.hidden = !entered;
    columns.hidden = !entered;
    element.classList.toggle('is-entry', !entered && room === null);
    showRegions();
    if (connected && visit !== null)
      keepOnlinePlace({
        relay: visit.connection.url,
        inRoom: room !== null,
        byAccount: travels.byAccount,
        official: travels.byAccount || official,
      });
    play.show(room === null);
    bar.name.textContent =
      wait.moving ??
      (visit?.link.lost == null
        ? formatMessage(copy.connected, { nick: visit?.client.nick ?? '' })
        : copy.reconnecting);
    // The lobby of the official relays is there without this one too.
    const usable = entered && !wait.busy && (connected || official);
    create.enable(usable);
    hall.enable(usable);
    keeper.look();
  }
  const keeper = lobbyKeeper({
    regions,
    source() {
      const region = here();
      if (visit?.link.entered !== true || room !== null || wait.busy || region === null) return null;
      return { region, lost: visit.link.lost, asksPassword: hall.asksPassword };
    },
    setOut: travels.setOut,
    goOnWith(next) {
      goOnWith(next);
      // The lobby has said it since it is up.
      greeting = '';
    },
    async giveUp({ why, stale }) {
      const reason = why ?? visit?.link.lost?.closed?.why;
      const mine = wait.turn;
      if (stale) await player.features(true);
      if (wait.turn === mine) dropConnection(reason?.text ?? copy.entry.noRegion, reason?.card);
    },
  });
  const touched = (): void => keeper.touched();
  element.addEventListener('pointerdown', touched, { capture: true });
  element.addEventListener('keydown', touched, { capture: true });

  function leaveRoom(): void {
    if (handedOff) return;
    wait.giveUp();
    visit?.mapRequest.cancel();
    mapPick.observe(null);
    if (visit?.connection.connected) visit.client.leaveRoom();
    else dropConnection(copy.left);
  }

  function launchGame(): void {
    question.drop();
    const current = visit;
    if (current === null || wait.busy) return;
    const started = current.client.room;
    closeProfile();
    if (
      started?.creator === current.client.nick &&
      started.ranked === undefined &&
      started.settings.world.kind === 'map'
    )
      patchStoredSettings({ netHostedMap: started.settings.world.mapId });
    const mine = wait.begin();
    notice.tell(copy.starting);
    const failed = (error: unknown): void => {
      if (wait.turn !== mine) return;
      notice.failure(error);
      // A seat in a started game is given up only on purpose: the room stays up with the notice.
      if (enteredStartedRoom) wait.answered();
      else leaveRoom();
    };
    void services
      .startGame(
        current.connection,
        current.assets,
        (search) => {
          handedOff = true;
          question.drop();
          launch(search);
        },
        () => wait.turn === mine && visit === current,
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
        current.mapRequest.request,
      )
      .catch(failed);
  }

  /** Mounts the room screen afresh, a started room's with its way back into the game. */
  function showRoom(current: RelayVisit, view: RoomView): void {
    question.drop();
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
    notice.element.textContent = '';
    // The files first, so no seat reads the roster of the map before; then the room, so the replayed
    // lines take their speakers' seat colours.
    current.assets.observe(view);
    shown.update(view, current.connection.connected);
    shown.showChat(current.client.chat);
    current.showSetup();
    element.scrollTop = 0;
    sync();
  }
  function rankedRoomOn({ client, assets }: RelayVisit): RoomScreen {
    play.learn();
    return mountRankedRoom({
      client,
      regionLine,
      mapItem: mapItemOf,
      mapTitle: (mapId) => maps.title({ kind: 'map', mapId }),
      peaceMinutes: play.peaceMinutes,
      news: play.news,
      openProfile: showProfile,
      onLeave: () => void question.ask(false),
      onReturn: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: assets.retry,
      onAttention: () => sound.cue('chat'),
    });
  }
  function ordinaryRoomOn({ client, assets }: RelayVisit): RoomScreen {
    return mountNetworkRoom({
      client,
      copy: messages().networkRoom,
      savedRoster: assets.savedRoster,
      mapSlots: assets.mapSlots,
      mapRelations: assets.mapRelations,
      mapPreview: (world) => (world.kind === 'map' ? mapItemOf(world.mapId) : null),
      regionLine,
      onLeave: leaveRoom,
      onChangeMap: mapPick.pick,
      rejoin: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: assets.retry,
      worldTitle: (world) => maps.title(world, assets.verifiedMap()),
    });
  }

  function observe(event: ConnectionEvent): void {
    const current = visit;
    if (disposed || handedOff || current === null) return;
    if (event.kind === 'failure') {
      // Its `left` comes right after.
      if (event.what === 'room') leftNotice = errorText(event.error);
      notice.failure(event.error);
      return;
    }
    if (event.kind === 'link') {
      if (event.state === 'closed') linkClosed(current, event);
      else linkChanged(current, event);
      return;
    }
    const { message } = event;
    current.assets.observeMessage(message);
    if (current.mapRequest.observe(message)) return;
    // The room's map transfer asks again on a refused map request itself; the player sees nothing of it.
    if (message.kind === 'rejected' && message.of === 'requestMap') return;
    switch (message.kind) {
      case 'welcome': {
        const entering = !current.link.entered;
        letIn(current);
        if (entering) greet();
        else notice.untell(copy.reconnecting);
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
        wait.answered();
        if (room === null) {
          enteredStartedRoom = message.room.state !== 'lobby';
          showRoom(current, message.room);
        } else {
          question.observe();
          const changed = message.room.mapRevision !== shownRevision;
          current.assets.observe(message.room);
          room.update(message.room, current.connection.connected);
          // After the room, which drops the edits of the map before instead of sending them on.
          mapPick.observe(message.room);
          // A guest may be elsewhere, waiting for the game: it has to get ready again.
          if (changed && rankedRoom === null && message.room.creator !== current.client.nick)
            sound.cue('chat');
          current.showSetup();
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
        wait.giveUp();
        current.mapRequest.cancel();
        current.assets.observe(null);
        resetRoom();
        notice.tell(leftNotice ?? copy.left);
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
          mapPick.refused(relayReasonText(message.reason));
          break;
        }
        const { room: refusedIn } = current.client;
        if (refusedIn !== null && refusedIn.ranked === undefined && overtakenRefusal(refusedIn, message))
          break;
        room?.rejected(message.of);
        // A chat line is nothing the screen waits for the answer to.
        if (message.of !== 'hallChat') wait.answered();
        const refusal = formatMessage(messages().net.refused, { reason: relayReasonText(message.reason) });
        sync();
        // A refusal the hall's password field shows stays there, beside what the player retypes.
        if (message.of === 'joinRoom' && hall.joinRefused(message.reason, refusal)) notice.tell('');
        else notice.tell(refusal);
        // With the way back into that room, where the page that played there is gone.
        if (message.reason.code === 'accountInRoom') void asks.offerMatch(refusal, here()?.id);
        break;
      }
      case 'error':
        if (message.reason.code === 'banned') {
          leftNotice = copy.banned;
          notice.tell(copy.banned);
          break;
        }
        notice.tell(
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

  /** The link is up again, silent, or down for now. */
  function linkChanged({ link }: RelayVisit, report: TimedLinkReport): void {
    link.changed(report);
    if (report.state === 'reconnecting') {
      // The room may be anywhere by the time the link is back.
      question.drop();
      giveUpAsking();
      if (room !== null || here() === null) notice.tell(copy.reconnecting);
    }
    refreshRoom();
    sync();
  }
  /** What waited for this relay's answer gets none any more. The way to another relay goes on. */
  function giveUpAsking(): void {
    if (wait.moving !== null) return;
    wait.giveUp();
    visit?.mapRequest.cancel();
  }
  /** The link will not reopen, and a room it led to is gone or out of reach. */
  function linkClosed({ link }: RelayVisit, report: TimedLinkReport): void {
    const { why, goesOn, forgotten } = link.closed(report, travels.byAccount);
    if (!goesOn) {
      // Whoever came by a nick learns this way that the server has accounts by now.
      if (why.wantsTicket) void player.features(true);
      dropConnection(why.text, why.card);
      return;
    }
    giveUpAsking();
    if (room !== null) {
      // A relay holds no place in a room for a player it does not know.
      if (forgotten) greeting = rejoinRefusalText({ code: 'noRoom' }, rankedRoom !== null);
      resetRoom();
      notice.tell(forgotten ? greeting : why.text);
    }
    sync();
  }

  const mySeat = (on?: string) => seatDoor(regions, travels.self().account, on);
  /** Goes where the player wants to, as the entry says. */
  function enter(): void {
    if (visit !== null || travels.underWay) return;
    const { address, nick, flag, rememberServer } = entry.form;
    const server = entry.form.server();
    const url = server === null ? null : relayAddress(server);
    const region = url === null ? null : regions.at(url);
    if (server !== null && url === null) {
      address.focus();
      notice.tell(copy.invalidServer);
      return;
    }
    const typed = nick.value.trim();
    travels.byAccount = entry.needsAccount(url);
    if (!travels.byAccount && !validNetworkNick(typed)) {
      nick.focus();
      notice.tell(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
      return;
    }
    rememberServer();
    rememberFlag(flag.value());
    if (!travels.byAccount) rememberNick(typed);
    if (url === null) void comeIn(wayIntoLobby(regions, mySeat), copy.entry.noRegion);
    else if (region !== null) {
      const door = mySeat(region.id).then((seat) => seat ?? { url, known: false });
      void comeIn(wayTo(door), silentRegionText(region.id));
    } else comeByNick(url);
  }
  /** Onto a server of one's own, which the page asks until the player gives it up. */
  function comeByNick(url: string): void {
    notice.tell(copy.connecting);
    try {
      listenTo(services.connectByNick(url, travels.self().nick));
    } catch (error) {
      dropConnection('');
      notice.failure(error);
    }
    sync();
  }
  /** Listens to `next` as the screen's connection from now on. */
  function listenTo(next: NetworkConnection): RelayVisit {
    const started = relayVisit(next, {
      assets: services.assets,
      notice,
      regions,
      observe,
      onAssets: refreshRoom,
      onMap: maps.load,
    });
    visit = started;
    return started;
  }
  /** Goes on with `next`, on which the player is in, in place of the connection the screen had: in the room they
   *  are in there, else in the lobby, which stays as it is but for what differs. `ask` asks for the room the player
   *  came for. */
  function goOnWith(next: NetworkConnection, ask: (() => void) | null = null): void {
    closeConnection();
    const now = listenTo(next);
    const view = next.client.room;
    letIn(now);
    if (view === null) {
      hall.showRooms();
      hall.showChat();
      if (ask === null) return;
      wait.begin();
      sync();
      ask();
    } else if (ask !== null && view.ranked?.phase === 'decided') {
      leaving = ask;
      wait.begin();
      sync();
      next.client.leaveRoom();
    } else {
      enteredStartedRoom = view.state !== 'lobby';
      showRoom(now, view);
      shownRevision = view.mapRevision;
    }
  }
  /** The relay let the player in, or does again after a lost link. */
  function letIn({ link }: RelayVisit): void {
    link.letIn();
    play.relayChanged();
    showRanked();
    sync();
  }
  /** The player came from the entry. */
  function greet(): void {
    notice.tell(greeting);
    greeting = '';
    if (room === null) hall.rooms.focus();
  }
  const onEscape = (): boolean => {
    if (mapPick.stepBack()) return true;
    if (room === null) return entry.stepBack();
    if (room.closePalette()) return true;
    // A stray Esc must not give the seat up; the Leave button stays one click.
    void question.ask(true);
    return true;
  };
  // Nobody stays in the hall of an official relay after signing out, nor goes on to one. On the way it is mostly
  // the session that ended.
  const stopFollowing = player.subscribe(() => {
    if (player.current === null && travels.byAccount && room === null)
      dropConnection(travels.underWay ? messages().account.errors.signedOut : '');
  });
  const left = takeRoomReturn();
  const place = left === null ? reloadedPlace() : null;
  if (left !== null) {
    entry.form.showServer(null);
    // Only a ranked game leaves its connection behind.
    travels.byAccount = true;
    goOnWith(left);
    // What became of its link while the game went down and nobody listened.
    if (left.linkState !== null) observe({ kind: 'link', ...left.linkState });
  } else if (
    place !== null &&
    (place.byAccount ? player.name !== null : validNetworkNick(entry.form.nick.value.trim()))
  ) {
    const { relay } = place;
    travels.byAccount = place.byAccount;
    if (place.inRoom) greeting = messages().networkRanked.reloaded;
    entry.form.showServer(place.official ? null : relay);
    if (place.official)
      void comeIn(
        wayIntoLobby(regions, async () => (await mySeat()) ?? { url: relay, known: true }),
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
      wait.giveUp();
      question.drop();
      travels.giveUp();
      keeper.dispose();
      keepOnlinePlace(null);
      closeProfile();
      play.dispose();
      mapPick.dispose();
      create.dispose();
      hall.dispose();
      regions.dispose();
      stopFollowing();
      entry.dispose();
      playerAccount.dispose();
      room?.dispose();
      visit?.release();
      // Only the Leave button gives a seat in a started game up; leaving the screen keeps it.
      if (!handedOff) visit?.connection.dispose(!enteredStartedRoom);
    },
  };
}
