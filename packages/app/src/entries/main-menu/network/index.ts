import { errorText } from '@open-northland/client-shell/diag/error-text';
import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
import { formatMessage, messages } from '@open-northland/i18n';
import type { RoomView } from '@open-northland/net-protocol';
import type { LaunchEntry } from '../../../launch.js';
import type { ConnectionEvent, NetworkConnection, TimedLinkReport } from '../../../net/connection.js';
import { rejoinRefusalText, relayReasonText, wantsTicket } from '../../../net/relay-reason.js';
import { takeRoomReturn } from '../../../net/room-return.js';
import { accountButton, requireAccount } from '../account/index.js';
import { node } from '../dom.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { rankingButton } from '../ranking/index.js';
import { regionName } from '../region-name.js';
import { screenHead } from '../screen-head.js';
import { connectionBar } from './connection-bar.js';
import { createRoomCard } from './create-card.js';
import { networkEntry } from './entry/index.js';
import { networkHall } from './hall/index.js';
import { isOwnLine, type OwnNames } from './hall/model.js';
import { overtakenRefusal, validNetworkNick } from './model.js';
import { screenNotice } from './notice.js';
import { ownMaps } from './own-maps.js';
import { ownRankingCard } from './ranked/own-card.js';
import { keepOnlinePlace, reloadedPlace } from './reload.js';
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
  const player = services.account();
  const regions = measuredRegions(services.ping);
  const entry = networkEntry({
    initialAddress: params.get('relay'),
    player,
    isOfficial: (address) => regions.at(address) !== null,
    ranking: () => play.own,
    tell: (text) => notice.tell(text),
    enter: () => enter(),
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
  /** The relay knows the player by their account, or the one they are on the way to will. */
  const knownByAccount = (): boolean => (visit ?? travels.underWay)?.byAccount === true;
  const wait = playerWait();
  /** Asks for the room the player came to this relay for, once they are out of the room of a finished match that it
   *  put them back into. */
  let leaving: (() => void) | null = null;
  /** What the player reads once they are in a lobby, or back at the entry. */
  let greeting = '';
  let disposed = false;
  let handedOff = false;

  const maps = ownMaps(() => {
    if (disposed) return;
    hall.repaintRooms();
    room.refresh();
  });
  const notice = screenNotice((text) => {
    room.screen?.notice(text);
    return room.screen !== null;
  });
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
    keepOnlinePlace(null);
    hall.closePassword();
    room.close();
    notice.tell(`${greeting} ${text}`.trim());
    greeting = '';
    if (card !== null) notice.element.replaceChildren(card);
    repaint();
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
  const play = services.ranked(
    () => {
      if (visit === null || !visit.link.entered) return null;
      const { client, connection } = visit;
      return { url: connection.url, officialRelay: client.officialRelay, offersRanked: client.offersRanked };
    },
    () => {
      if (disposed) return;
      if (play.answered) regions.take(play.relays);
      repaint();
      room.refresh();
    },
  );
  const room = shownRoom({
    screen: element,
    covered: [browser, head],
    maps,
    play,
    notice,
    params,
    ring: () => sound.cue('chat'),
    leave: leaveRoom,
    rejoin: launchGame,
  });
  const own = ownRankingCard({
    play,
    signIn: () => void requireAccount(own.element, player),
    openProfile: room.showProfile,
  });
  const asks = roomAsks({
    params,
    visit: () => visit,
    regions,
    travels,
    wait,
    onWait: repaint,
    notice,
    rooms: hall.rooms,
    ticket: services.ticket,
    onShut(why) {
      play.heardShut(why);
      own.element.scrollIntoView?.({ block: 'nearest' });
    },
    arrive(next, ask) {
      goOnWith(next, knownByAccount(), ask);
      const inLobby = room.screen === null;
      if (inLobby) hall.rooms.focus();
      return inLobby;
    },
  });
  const create = createRoomCard(asks.create, regions);
  const side = node('div', 'network-menu__side');
  side.append(own.element, create.element, hall.chat);
  const main = node('div', 'network-menu__main');
  main.append(hall.rooms, hall.players);
  columns.append(main, side);
  browser.append(entry.element, bar.element, columns);
  element.append(head, notice.element, browser, room.element);

  /** Goes `way` from the entry; `silent` is what the player reads where no relay answers. */
  async function comeIn(way: WayIn, byAccount: boolean, silent: string): Promise<void> {
    notice.tell(copy.connecting);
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
  /** Shows all but the room on the screen as it is by now. */
  function repaint(): void {
    const official = here() !== null;
    const inRoom = room.screen !== null;
    const entered = visit?.link.entered === true;
    const connected = visit?.connection.connected === true && visit.client.welcomed;
    notice.element.hidden = inRoom;
    entry.hold(visit === null && travels.underWay === null ? null : knownByAccount() ? 'account' : 'nick');
    entry.show(!entered && !inRoom);
    if (!entered) entry.placeNotice(notice.element);
    // Only from elsewhere: a button in it would lose the keyboard.
    else if (notice.element.nextSibling !== browser) element.insertBefore(notice.element, browser);
    bar.element.hidden = !entered;
    columns.hidden = !entered;
    element.classList.toggle('is-entry', !entered && !inRoom);
    regions.show(!inRoom && (visit === null || official));
    if (connected && visit !== null)
      keepOnlinePlace({
        relay: visit.connection.url,
        inRoom,
        byAccount: visit.byAccount,
        official: visit.byAccount || official,
      });
    play.show(!inRoom);
    bar.name.textContent =
      wait.moving ??
      (visit?.link.lost == null
        ? formatMessage(copy.connected, { nick: visit?.client.nick ?? '' })
        : copy.reconnecting);
    // The lobby of the official relays is there without this one too.
    const usable = entered && !wait.busy && (connected || official);
    create.enable(usable);
    hall.enable(usable);
    if (!inRoom) {
      own.update();
      create.offerRanked(play.status() === 'open');
      create.offerRegions(official);
      hall.showRelay();
      hall.repaintRooms();
    }
    keeper.look();
  }
  const keeper = lobbyKeeper({
    regions,
    source() {
      const region = here();
      if (visit?.link.entered !== true || room.screen !== null || wait.busy || region === null) return null;
      return { region, lost: visit.link.lost, asksPassword: hall.asksPassword };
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

  function showRoom(current: RelayVisit, view: RoomView): void {
    hall.closePassword();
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
      case 'room':
        if (leaving !== null) break;
        wait.answered();
        showRoom(current, message.room);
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
        room.left(current);
        repaint();
        hall.rooms.focus();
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
        const { room: refusedIn } = current.client;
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
        else notice.tell(refusal);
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
      // The room may be anywhere by the time the link is back.
      room.dropQuestion();
      giveUpAsking();
      if (room.screen !== null || here() === null) notice.tell(copy.reconnecting);
    }
    room.refresh();
    repaint();
  }
  /** What waited for this relay's answer gets none any more. The way to another relay goes on. */
  function giveUpAsking(): void {
    if (wait.moving !== null) return;
    wait.giveUp();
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
  /** Goes where the player wants to, as the entry says. */
  function enter(): void {
    if (visit !== null || travels.underWay !== null) return;
    const departure = entry.departure();
    if (departure === null) return;
    const { url, byAccount } = departure;
    const region = url === null ? null : regions.at(url);
    if (url === null)
      void comeIn(
        wayIntoLobby(regions, () => relayWithMySeat(byAccount)),
        byAccount,
        copy.entry.noRegion,
      );
    else if (region !== null) {
      const relay = relayWithMySeat(byAccount, region.id).then((seat) => seat ?? { url, known: false });
      void comeIn(wayTo(relay), byAccount, silentRegionText(region.id));
    } else comeByNick(url);
  }
  /** Onto a server of one's own, which the page asks until the player gives it up. */
  function comeByNick(url: string): void {
    notice.tell(copy.connecting);
    try {
      listenTo(services.connectByNick(url, travels.self(false).nick), false);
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
    play.relayChanged();
    repaint();
  }
  /** The player came from the entry. */
  function greet(): void {
    notice.tell(greeting);
    greeting = '';
    if (room.screen === null) hall.rooms.focus();
  }
  // Nobody stays in the hall of an official relay after signing out, nor goes on to one. On the way there or into a
  // room it is mostly the session that ended.
  const stopFollowing = player.subscribe(() => {
    if (player.current === null && knownByAccount() && room.screen === null)
      dropConnection(travels.underWay !== null || wait.busy ? messages().account.errors.signedOut : '');
  });
  const left = takeRoomReturn();
  const place = left === null ? reloadedPlace() : null;
  if (left !== null) {
    entry.form.showServer(null);
    // Only a ranked game leaves its connection behind.
    goOnWith(left, true);
    // What became of its link while the game went down and nobody listened.
    if (left.linkState !== null) observe({ kind: 'link', ...left.linkState });
  } else if (
    place !== null &&
    (place.byAccount ? player.name !== null : validNetworkNick(entry.form.nick.value.trim()))
  ) {
    const { relay, byAccount } = place;
    if (place.inRoom) greeting = messages().networkRanked.reloaded;
    entry.form.showServer(place.official ? null : relay);
    if (place.official)
      void comeIn(
        wayIntoLobby(regions, async () => (await relayWithMySeat(byAccount)) ?? { url: relay, known: true }),
        byAccount,
        copy.entry.noRegion,
      );
    else comeByNick(relay);
  } else {
    repaint();
    queueMicrotask(() => {
      if (!disposed) entry.focus();
    });
  }
  return {
    element,
    escape: (): boolean => room.stepBack() || entry.stepBack(),
    dispose(): void {
      disposed = true;
      wait.giveUp();
      travels.giveUp();
      keeper.dispose();
      keepOnlinePlace(null);
      play.dispose();
      create.dispose();
      hall.dispose();
      regions.dispose();
      stopFollowing();
      entry.dispose();
      playerAccount.dispose();
      room.dispose();
      visit?.release();
      // Only the Leave button gives a seat in a started game up; leaving the screen keeps it.
      if (!handedOff) visit?.connection.dispose(!room.startedBefore);
    },
  };
}
