import './network.css';
import { errorText } from '@open-northland/client-shell/diag/error-text';
import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomView, ServerMessage } from '@open-northland/net-protocol';
import type { LaunchEntry } from '../../../launch.js';
import type { ConnectionEvent, NetworkConnection, TimedLinkReport } from '../../../net/connection.js';
import { rememberFlag } from '../../../net/identity.js';
import { rejoinRefusalText, relayReasonText, wantsTicket } from '../../../net/relay-reason.js';
import { takeRoomReturn } from '../../../net/room-return.js';
import { openAccount } from '../account/manage.js';
import { problemOf } from '../account/problems.js';
import { node } from '../dom.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { openProfile, type RankingView, rankingView } from '../ranking/index.js';
import { regionName } from '../region-name.js';
import { networkEntry } from './entry/index.js';
import { type ServerDialog, serverDialog } from './entry/server-dialog.js';
import { ownFlag } from './flags/own.js';
import { networkHall } from './hall/index.js';
import { isOwnLine, type OwnNames } from './hall/model.js';
import { type NetworkTab, networkHead } from './head.js';
import { overtakenRefusal, validNetworkNick } from './model.js';
import { newRoomDialog } from './new-room.js';
import { screenNotice } from './notice.js';
import { ownMaps } from './own-maps.js';
import { keepOnlinePlace, reloadedPlace } from './reload.js';
import { seatOnArrival } from './room/model.js';
import { roomAsks } from './room-asks.js';
import { lobbyKeeper } from './server/lobby-keeper.js';
import { relayWithSeat } from './server/own-seat.js';
import { measuredRegions, type RelayRegion } from './server/region-pings.js';
import { silentRegionText } from './server/regions.js';
import { playerTravels } from './server/travels.js';
import { type WayIn, wayIntoLobby, wayTo } from './server/way-in.js';
import { type NetworkScreenServices, SERVICES } from './services.js';
import { shownRoom } from './shown-room.js';
import { type RelayVisit, relayVisit } from './visit.js';
import { playerWait } from './wait.js';

/** What a player asks for to get into a room. */
const ROOM_ASKS: ReadonlySet<Extract<ServerMessage, { kind: 'rejected' }>['of']> = new Set([
  'createRoom',
  'createRankedRoom',
  'joinRoom',
]);

export function networkScreen(
  open: (screen: MenuScreen) => void,
  launch: LaunchEntry,
  params: URLSearchParams,
  sound: MenuSound,
  tab: NetworkTab,
  services: NetworkScreenServices = SERVICES,
) {
  const copy = messages().network;
  const element = node('section', 'main-menu__screen network-menu wide-screen');
  const player = services.account();
  const regions = measuredRegions(services.ping);
  const storedNick = (): string => readStoredSettings().netNick ?? '';
  const travels = playerTravels({
    player,
    nick: storedNick,
    connect: services.connect,
    entryTicket: services.entryTicket,
  });
  /** The server a link opened the game with. */
  const linked = params.get('relay');
  /** The server of the player's own that they are on or on the way to; null for the official relays. */
  let ownServer: string | null = null;
  let server: ServerDialog | null = null;
  /** The dialog is open for the server a link named, which is none of the official ones known by then. */
  let offersLinked = false;
  /** The connection is being made by the dialog, which has the player's word on it until they are in. */
  let dials = false;
  /** On the screen while its tab is chosen. */
  let ranking: RankingView | null = null;
  /** The connection the screen has. */
  let visit: RelayVisit | null = null;
  /** The relay knows the player by their account, or the one they are on the way to will. */
  const knownByAccount = (): boolean => (visit ?? travels.underWay)?.byAccount === true;
  const wait = playerWait();
  /** Asks for the room the player came to this relay for, once they are out of the room of a finished match that it
   *  put them back into. */
  let leaving: (() => void) | null = null;
  /** The player took back the room this relay was asked for, whose answer is still to come. */
  let takenBack = false;
  /** The player asked to watch the room they are on the way into. */
  let watches = false;
  /** The seat asked for on the way into the room, which somebody else may have got first. */
  let arrivalSeat: number | null = null;
  /** What the relay refused last, for the room as it was then. */
  let refused = '';
  /** What the player reads once they are in a lobby, or back at the way in. */
  let greeting = '';
  let disposed = false;
  let handedOff = false;

  const maps = ownMaps(() => {
    if (disposed) return;
    hall.repaint();
    room.refresh();
  });
  const notice = screenNotice((text) => {
    room.screen?.notice(text);
    return room.screen !== null;
  });
  const closeConnection = (): void => {
    wait.giveUp();
    leaving = null;
    takenBack = false;
    visit?.release();
    visit?.connection.dispose();
    visit = null;
  };
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    travels.giveUp();
    closeConnection();
    keepOnlinePlace(null);
    closeDialogs();
    room.close();
    dials = false;
    if (ownServer !== null) openServer(ownServer);
    notice.tell(card === null ? `${greeting} ${text}`.trim() : greeting, card);
    greeting = '';
    repaint();
    if (server === null) focusView();
  };
  const entry = networkEntry({
    player,
    tell: (text) => notice.tell(text),
    enter: () => enter(),
    nameServer: () => openServer(),
    changed: () => {
      if (!disposed) goOn();
    },
  });
  const showProfile = (by: Parameters<typeof openProfile>[0]): void => {
    openProfile(by, element, (id) => {
      showTab('ranking');
      ranking?.showMatch(id);
    });
  };
  const hall = networkHall({
    client: () => visit?.client ?? null,
    linked: () => visit?.link.reaches === true,
    self: ownNames,
    official: () => ({ here: here(), notHere: play.status() === 'notHere' }),
    worldTitle: (world) => maps.title(world),
    mapItem: maps.card,
    play: {
      status: () => play.status(),
      placeOf: (account) => play.placeOf(account),
      get config() {
        return play.config;
      },
      get own() {
        return play.own;
      },
    },
    pings: regions,
    join(target, { password, watch }) {
      watches = watch;
      void asks.join(target, password);
    },
    asksPassword() {
      notice.settle();
      repaint();
    },
    takeBack,
    create: openNewRoom,
    openProfile: showProfile,
    retry: () => goOn(),
  });
  const head = networkHead({
    open,
    onTab: showTab,
    onRead: () => notice.tell(''),
    openProfile() {
      showTab('ranking');
      if (player.id !== null) ranking?.showPlayer(player.id);
    },
    openAccount: () => openAccount(element, player, renamed),
    async signOut() {
      const left = await player.signOut();
      if (!left.ok) notice.tell(problemOf(left.error).text);
    },
    nameServer: () => openServer(),
    leaveServer() {
      ownServer = null;
      dropConnection('');
      goOn();
    },
  });
  const play = services.ranked(
    () => {
      if (visit === null || !visit.link.entered) return null;
      const { client, connection } = visit;
      return { url: connection.url, officialRelay: client.officialRelay, offersRanked: client.offersRanked };
    },
    () => {
      if (disposed) return;
      if (play.answered) regions.take(play.relays);
      // The server a link named is an official one after all.
      if (offersLinked && visit === null && linked !== null && regions.at(linked) !== null) {
        closeServer();
        goOn();
      }
      repaint();
      room.refresh();
    },
  );
  const views = node('div', 'network-view');
  views.append(entry.element, hall.element);
  /** All but a room, which takes its place. */
  const outside = node('div', 'network-view');
  outside.append(head.element, views);
  const room = shownRoom({
    screen: element,
    covered: outside,
    maps,
    play,
    pings: regions,
    notice,
    params,
    ring: () => sound.cue('chat'),
    leave: leaveRoom,
    rejoin: launchGame,
  });
  const asks = roomAsks({
    params,
    visit: () => visit,
    regions,
    travels,
    wait,
    onWait: repaint,
    notice,
    lobby: hall.element,
    ticket: services.ticket,
    onShut(why) {
      closeDialogs();
      play.heardShut(why);
    },
    arrive(next, ask) {
      goOnWith(next, knownByAccount(), ask);
      const inLobby = room.screen === null;
      if (inLobby) hall.element.focus();
      return inLobby;
    },
  });
  const newRoom = newRoomDialog({
    anchor: element,
    create(wanted) {
      watches = false;
      return asks.create(wanted);
    },
    tell: (text) => notice.tell(text),
    failed: notice.failure,
    pings: regions,
    offersRanked: () => play.status() === 'open',
    offersRegions: () => here() !== null,
    closed: takeBack,
  });
  element.append(outside, room.element);

  /** Gives up the room the player asked for, if they did, and stays in the lobby. */
  function takeBack(): void {
    if (disposed) return;
    if (wait.busy && room.screen === null) {
      takenBack = wait.asked;
      if (leaving !== null) leaving = () => undefined;
      travels.giveUp();
      wait.giveUp();
    }
    notice.settle();
    repaint();
  }
  function openNewRoom(ranked: boolean): void {
    notice.settle();
    newRoom.open(ranked);
    repaint();
  }
  /** Asks for the address of a server of the player's own, offering `address`, or else the last one. */
  function openServer(address = readStoredSettings().netCustomRelayUrl ?? ''): void {
    if (server !== null) return;
    closeDialogs();
    notice.settle();
    const mine = serverDialog({
      anchor: element,
      player,
      address,
      tell: (text) => notice.tell(text),
      connect: comeByNick,
      closed() {
        if (server !== mine) return;
        server = null;
        offersLinked = false;
        dials = false;
        notice.settle();
        // Closed by the player, who gives the server up unless they are on it.
        if (ownServer !== null && visit?.link.entered !== true) {
          ownServer = null;
          dropConnection('');
        }
        goOn();
      },
    });
    server = mine;
    repaint();
  }
  function closeServer(): void {
    const mine = server;
    server = null;
    offersLinked = false;
    dials = false;
    mine?.close();
  }
  function closeDialogs(): void {
    hall.closePassword();
    newRoom.close();
  }
  function showTab(next: NetworkTab): void {
    tab = next;
    repaint();
  }
  function closeRanking(): boolean {
    if (tab !== 'ranking') return false;
    showTab('games');
    focusView();
    return true;
  }
  /** The account goes by another name or flag, of which the relay hears as the player comes in. */
  function renamed(): void {
    if (visit === null || !visit.byAccount || room.screen !== null || wait.busy) return;
    closeConnection();
    goOn();
  }

  /** Goes `way` into the lobby; `silent` is what the player reads where no relay answers. */
  async function comeIn(way: WayIn, byAccount: boolean, silent: string): Promise<void> {
    notice.tell('');
    const underWay = travels.go(way, byAccount);
    repaint();
    const arrival = await underWay;
    if (arrival === null) return;
    if (arrival.connection === null) {
      dropConnection(arrival.why?.text ?? silent, arrival.why?.card);
      return;
    }
    goOnWith(arrival.connection, byAccount);
    greet();
    if (room.screen === null) await asks.offerGame();
  }
  /** The region of the relay the player is on. */
  const here = (): RelayRegion | null => visit?.region ?? null;
  function ownNames(): OwnNames {
    return { nick: visit?.client.nick ?? '', account: knownByAccount() ? player.name : null };
  }
  function showRanking(on: boolean): void {
    if (on && ranking === null) {
      ranking = rankingView({
        play: () =>
          visit?.link.entered === true && play.status() === 'open'
            ? () => {
                showTab('games');
                openNewRoom(true);
              }
            : null,
      });
      views.append(ranking.element);
    } else if (!on) {
      ranking?.dispose();
      ranking?.element.remove();
      ranking = null;
    }
  }
  /** Where the player reads what they have to know: in what stands over the page, else in the view's own place. */
  const noticeSlot = (inLobby: boolean, entered: boolean): HTMLElement => {
    if (server !== null) return server.news;
    if (newRoom.isOpen) return newRoom.news;
    if (hall.passwordNews !== null) return hall.passwordNews;
    if (tab === 'ranking' || entered) return head.news;
    return inLobby ? hall.why : entry.news;
  };
  /** Shows all but the room on the screen as it is by now. */
  function repaint(): void {
    const official = here() !== null;
    const inRoom = room.screen !== null;
    const entered = visit?.link.entered === true;
    const connected = visit?.connection.connected === true && visit.client.welcomed;
    const underWay = travels.underWay !== null || (visit !== null && !entered);
    const asked = inRoom || entered || underWay ? null : entry.asks();
    const inLobby = asked === null;
    notice.element.hidden = inRoom;
    entry.show(asked);
    entry.element.hidden = tab === 'ranking' || inLobby;
    hall.element.hidden = tab === 'ranking' || !inLobby;
    showRanking(tab === 'ranking' && !inRoom);
    ranking?.refresh();
    server?.hold(dials && underWay);
    notice.place(noticeSlot(inLobby, entered));
    head.showTab(tab);
    head.player.update(
      !inLobby
        ? null
        : visit !== null && !visit.byAccount
          ? { name: visit.client.nick, flag: ownFlag(), byAccount: false }
          : player.name === null
            ? null
            : { name: player.name, flag: ownFlag(), byAccount: true },
    );
    regions.show(!inRoom && (visit === null || official));
    if (connected && visit !== null)
      keepOnlinePlace({
        relay: visit.connection.url,
        inRoom,
        byAccount: visit.byAccount,
        official: visit.byAccount || official,
      });
    play.show(!inRoom);
    // The lobby of the official relays is there without this one too.
    const usable = entered && !wait.busy && !takenBack && (connected || official);
    newRoom.enable(usable);
    hall.enable(usable);
    if (!inRoom) {
      hall.setState(entered ? 'on' : underWay || server !== null ? 'connecting' : 'offline');
      hall.repaint();
    }
    keeper.look();
  }
  function focusView(): void {
    if (entry.element.hidden) hall.focus();
    else entry.focus();
  }
  const keeper = lobbyKeeper({
    regions,
    source() {
      const region = here();
      if (visit?.link.entered !== true || room.screen !== null || wait.busy || region === null) return null;
      return {
        region,
        lost: visit.link.lost,
        asks: hall.passwordNews !== null || newRoom.isOpen || server !== null,
      };
    },
    inBackground: (way) => travels.inBackground(way, knownByAccount()),
    goOnWith(next) {
      goOnWith(next, knownByAccount());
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
    room.dropMapChange();
    if (visit?.connection.connected) visit.client.leaveRoom();
    else dropConnection(copy.left);
  }

  function launchGame(): void {
    room.dropQuestion();
    const current = visit;
    if (current === null || wait.busy) return;
    const started = current.client.room;
    room.closeProfile();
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
      if (room.startedBefore) wait.answered();
      else leaveRoom();
    };
    void services
      .startGame(
        current.connection,
        current.assets,
        (search) => {
          handedOff = true;
          room.dropQuestion();
          launch(search);
        },
        () => wait.turn === mine && visit === current,
        // The game's module never loaded: this screen holds the connection again and hears the room.
        // Leaving now would end every player's start, since the clock has not run; the room stays
        // up as a started one instead, to try again from or to leave on purpose.
        (error) => {
          handedOff = false;
          room.remount();
          failed(error);
        },
        current.mapRequest.request,
      )
      .catch(failed);
  }

  /** Whoever comes into a room comes to play. After a refusal it is the next free seat, if there is another. */
  function sitDown({ client }: RelayVisit, view: RoomView | null): void {
    const before = arrivalSeat;
    const seat = view === null ? null : seatOnArrival(view, client.nick);
    arrivalSeat = seat === before ? null : seat;
    if (arrivalSeat !== null) client.claimSeat(arrivalSeat);
  }

  function showRoom(current: RelayVisit, view: RoomView): void {
    closeServer();
    closeDialogs();
    room.show(current, view);
    repaint();
  }

  function observe(event: ConnectionEvent): void {
    const current = visit;
    if (disposed || handedOff || current === null) return;
    if (event.kind === 'failure') {
      // Its `left` comes right after.
      if (event.what === 'room') room.expectLeft(errorText(event.error));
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
      case 'room': {
        if (leaving !== null) break;
        if (takenBack) {
          leaving = () => {
            takenBack = false;
            repaint();
          };
          current.client.leaveRoom();
          break;
        }
        const arrives = wait.busy && room.screen === null;
        wait.answered();
        // The room is another than the one the refusal was about.
        if (refused !== '') notice.untell(refused);
        refused = '';
        showRoom(current, message.room);
        if (arrives) {
          arrivalSeat = null;
          if (!watches) sitDown(current, message.room);
        } else if (
          message.room.members.some(({ nick, seat }) => nick === current.client.nick && seat !== null)
        )
          arrivalSeat = null;
        break;
      }
      case 'left':
        if (leaving !== null) {
          const ask = leaving;
          leaving = null;
          ask();
          break;
        }
        wait.giveUp();
        current.mapRequest.cancel();
        tab = 'games';
        room.left(current);
        repaint();
        hall.element.focus();
        break;
      case 'chatHistory':
        room.screen?.showChat(current.client.chat);
        break;
      case 'chat':
        room.screen?.observeChat(message);
        // Another player's line rings, as the original lobby does; our own echo stays silent (a choice:
        // the original does not separate the two).
        if (message.from !== current.client.nick) sound.cue('chat');
        break;
      case 'rejected': {
        if (message.of === 'changeMap') {
          room.mapRefused(relayReasonText(message.reason));
          break;
        }
        if (takenBack && ROOM_ASKS.has(message.of)) {
          takenBack = false;
          repaint();
          break;
        }
        const { room: refusedIn } = current.client;
        if (message.of === 'claimSeat' && arrivalSeat !== null) {
          sitDown(current, refusedIn);
          break;
        }
        if (refusedIn !== null && refusedIn.ranked === undefined && overtakenRefusal(refusedIn, message))
          break;
        room.screen?.rejected(message.of);
        // A chat line is nothing the screen waits for the answer to.
        if (message.of !== 'hallChat') wait.answered();
        const region = here();
        const refusal =
          message.reason.code === 'relayFull' && region !== null && regions.regions.length > 1
            ? formatMessage(copy.entry.regionFull, { region: regionName(region.id) })
            : formatMessage(messages().net.refused, { reason: relayReasonText(message.reason) });
        repaint();
        // A refusal the hall's password field shows stays there, beside what the player retypes.
        if (message.of === 'joinRoom' && hall.joinRefused(message.reason, refusal)) notice.tell('');
        else if (message.of === 'joinRoom' && message.reason.code === 'noRoom') notice.tell(copy.roomGone);
        else {
          notice.tell(refusal);
          refused = refusal;
        }
        // With the way back into that room, where the page that played there is gone.
        if (message.reason.code === 'accountInRoom') void asks.offerMatch(refusal, region?.id);
        break;
      }
      case 'error':
        if (message.reason.code === 'banned') {
          room.expectLeft(copy.banned);
          notice.tell(copy.banned);
          break;
        }
        // The relay closes the link right after, and what comes of that is told then.
        if (wantsTicket(message.reason.code)) break;
        notice.tell(
          formatMessage(messages().networkRelay.serverSays, { reason: relayReasonText(message.reason) }),
        );
        break;
      case 'start':
        // A token put back into a started room gets its `start` on connect; there the player
        // chooses between rejoining and leaving instead.
        if (!room.startedBefore) launchGame();
        break;
      default:
        break;
    }
  }

  /** The link is up again, silent, or down for now. */
  function linkChanged({ link }: RelayVisit, report: TimedLinkReport): void {
    link.changed(report);
    if (report.state === 'reconnecting') {
      // The address may be wrong, so the player gets it back instead of a link that tries on.
      if (dials) {
        dropConnection(copy.noServer);
        return;
      }
      // The room may be anywhere by the time the link is back.
      room.dropQuestion();
      giveUpAsking();
      if (link.entered) notice.tell(copy.reconnecting);
    }
    room.refresh();
    repaint();
  }
  /** What waited for this relay's answer gets none any more. The way to another relay goes on. */
  function giveUpAsking(): void {
    if (wait.moving !== null) return;
    wait.giveUp();
    takenBack = false;
    visit?.mapRequest.cancel();
  }
  /** The link will not reopen, and a room it led to is gone or out of reach. */
  function linkClosed({ link, byAccount }: RelayVisit, report: TimedLinkReport): void {
    const { why, goesOn, forgotten } = link.closed(report, byAccount);
    if (!goesOn) {
      // Whoever came by a nick learns this way that the server has accounts by now.
      if (why.wantsTicket) void player.features(true);
      dropConnection(why.text, why.card);
      return;
    }
    giveUpAsking();
    if (room.screen !== null) {
      // A relay holds no place in a room for a player it does not know.
      if (forgotten) greeting = rejoinRefusalText({ code: 'noRoom' }, room.isRanked);
      room.close();
      notice.tell(forgotten ? greeting : why.text);
    }
    repaint();
  }

  const relayWithMySeat = (byAccount: boolean, on?: string) =>
    relayWithSeat(regions, travels.self(byAccount).account, on);
  /** Into the lobby of the official relays, or onto the one a link names: by the account, else by the nick kept
   *  where the accounts server has no accounts. */
  function enter(): void {
    if (visit !== null || travels.underWay !== null) return;
    const byAccount = player.offered !== false;
    // From now on others see the flag guessed for a player who never chose one.
    rememberFlag(ownFlag());
    const region = linked === null ? null : regions.at(linked);
    if (region === null) {
      void comeIn(
        wayIntoLobby(regions, () => relayWithMySeat(byAccount)),
        byAccount,
        copy.entry.noRegion,
      );
      return;
    }
    const { id, url } = region;
    const relay = relayWithMySeat(byAccount, id).then((seat) => seat ?? { url, known: false });
    void comeIn(wayTo(relay), byAccount, silentRegionText(id));
  }
  /** Takes the player on: into the lobby where nothing more is needed for that, else to the way in. */
  function goOn(): void {
    if (visit === null && travels.underWay === null && server === null && entry.asks() === null) enter();
    else repaint();
  }
  /** Onto a server of one's own, which the page asks until the player gives it up. An official relay named by its
   *  address is gone to by the nick as well. */
  function comeByNick(url: string): void {
    travels.giveUp();
    closeConnection();
    ownServer = url;
    dials = server !== null;
    patchStoredSettings({ netCustomRelayUrl: url });
    notice.tell('');
    try {
      listenTo(services.connectByNick(url, storedNick()), false);
    } catch (error) {
      dropConnection('');
      notice.failure(error);
    }
    repaint();
  }
  /** Listens to `next` as the screen's connection from now on. */
  function listenTo(next: NetworkConnection, byAccount: boolean): RelayVisit {
    const started = relayVisit(next, {
      byAccount,
      assets: services.assets,
      notice,
      regions,
      observe,
      onAssets: room.refresh,
      onMap: maps.load,
    });
    visit = started;
    return started;
  }
  /** Goes on with `next`, on which the player is in, in place of the connection the screen had: in the room they
   *  are in there, else in the lobby, which stays as it is but for what differs. `ask` asks for the room the player
   *  came for. */
  function goOnWith(next: NetworkConnection, byAccount: boolean, ask: (() => void) | null = null): void {
    closeConnection();
    notice.untell(copy.reconnecting);
    const now = listenTo(next, byAccount);
    const view = next.client.room;
    letIn(now);
    if (view === null) {
      hall.showRooms();
      hall.showChat();
      if (ask === null) return;
      wait.begin();
      repaint();
      ask();
    } else if (ask !== null && view.ranked?.phase === 'decided') {
      leaving = ask;
      wait.begin();
      repaint();
      next.client.leaveRoom();
    } else showRoom(now, view);
  }
  /** The relay let the player in, or does again after a lost link. */
  function letIn({ link }: RelayVisit): void {
    link.letIn();
    if (dials) closeServer();
    play.relayChanged();
    repaint();
  }
  /** The player came in. */
  function greet(): void {
    notice.tell(greeting);
    greeting = '';
    if (room.screen === null) focusView();
  }
  let named = player.name;
  const stopFollowing = player.subscribe(() => {
    const before = named;
    named = player.name;
    // Nobody stays in the lobby of an official relay after signing out, nor goes on to one. On the way there or into
    // a room it is mostly the session that ended.
    if (player.current === null && knownByAccount() && room.screen === null)
      dropConnection(travels.underWay !== null || wait.busy ? messages().account.errors.signedOut : '');
    else if (before === null && named !== null) goOn();
    else repaint();
  });
  /** Does what opens a dialog, for which the screen has to be on the page. */
  const onceShown = (action: () => void): void =>
    queueMicrotask(() => {
      if (!disposed) action();
    });
  const left = takeRoomReturn();
  const place = left === null ? reloadedPlace() : null;
  if (left !== null) {
    // Only a ranked game leaves its connection behind.
    goOnWith(left, true);
    // What became of its link while the game went down and nobody listened.
    if (left.linkState !== null) observe({ kind: 'link', ...left.linkState });
  } else if (place !== null && (place.byAccount ? player.name !== null : validNetworkNick(storedNick()))) {
    const { relay, byAccount } = place;
    if (place.inRoom) greeting = messages().networkRanked.reloaded;
    if (place.official)
      void comeIn(
        wayIntoLobby(regions, async () => (await relayWithMySeat(byAccount)) ?? { url: relay, known: true }),
        byAccount,
        copy.entry.noRegion,
      );
    else
      onceShown(() => {
        openServer(relay);
        comeByNick(relay);
      });
  } else if (linked !== null && regions.at(linked) === null)
    onceShown(() => {
      offersLinked = true;
      openServer(linked);
    });
  else goOn();
  // A name of last time may belong to a session that ended since.
  if (player.name !== null) void player.signedIn();
  onceShown(() => {
    // The menu gives the keyboard to the way back of every screen it opens.
    const untouched = document.activeElement?.matches('body, .main-menu__back') === true;
    if (server === null && room.screen === null && untouched) focusView();
  });
  return {
    element,
    escape: (): boolean =>
      room.stepBack() || head.player.close() || closeRanking() || (!entry.element.hidden && entry.stepBack()),
    dispose(): void {
      disposed = true;
      wait.giveUp();
      travels.giveUp();
      keeper.dispose();
      keepOnlinePlace(null);
      play.dispose();
      newRoom.dispose();
      hall.dispose();
      regions.dispose();
      stopFollowing();
      closeServer();
      showRanking(false);
      entry.dispose();
      head.player.dispose();
      room.dispose();
      visit?.release();
      // Only the Leave button gives a seat in a started game up; leaving the screen keeps it.
      if (!handedOff) visit?.connection.dispose(!room.startedBefore);
    },
  };
}
