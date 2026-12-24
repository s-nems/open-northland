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
import type { MapText } from '@open-northland/data';
import { formatMessage, messages } from '@open-northland/i18n';
import { MAX_NICK_LENGTH, type RoomView } from '@open-northland/net-protocol';
import { diag } from '@open-northland/platform/log';
import type { LaunchEntry } from '../../../launch.js';
import { type ConnectionEvent, NetworkConnection } from '../../../net/connection.js';
import { type RelayMapRequest, relayMapRequest } from '../../../net/map-request.js';
import {
  relayCloseText,
  relayFailureText,
  relayReasonText,
  relayVersionGap,
} from '../../../net/relay-reason.js';
import { relayIdentity, rememberFlag } from '../../relay/identity.js';
import { accountButton } from '../account/index.js';
import { menuConfirm } from '../confirm.js';
import { node } from '../dom.js';
import { initialLobbyOptions, lobbyRules } from '../lobby/model.js';
import type { MenuScreen } from '../model.js';
import type { MenuSound } from '../music.js';
import { rankingButton } from '../ranked/index.js';
import { screenHead } from '../screen-head.js';
import { versionGapCard } from '../version-gap.js';
import { roomAssets } from './assets.js';
import { connectionForm } from './connection-form.js';
import { createRoomCard } from './create-card.js';
import { type PreparedRoomGame, prepareRoomGame } from './creation.js';
import { roomGamePick } from './game-pick.js';
import { networkHall } from './hall/index.js';
import { roomMapChange } from './map-change.js';
import { openingMaps } from './map-pick.js';
import { overtakenRefusal, relayAddress, validNetworkNick, worldTitle } from './model.js';
import { mountNetworkRoom } from './room/index.js';
import { pingRelay, type RelayPing } from './server/ping.js';
import { launchNetworkGame } from './start.js';

export interface NetworkScreenServices {
  readonly connect: (url: string, nick: string) => NetworkConnection;
  readonly assets: typeof roomAssets;
  readonly startGame: typeof launchNetworkGame;
  readonly ping: RelayPing;
}

const SERVICES: NetworkScreenServices = {
  connect: (url, nick) => new NetworkConnection(url, relayIdentity(url, nick)),
  assets: roomAssets,
  startGame: launchNetworkGame,
  ping: pingRelay,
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
  const {
    form,
    account,
    accountName,
    address,
    nick,
    flag,
    advanced,
    connect,
    disconnect,
    rememberAddress,
    lockServer,
    dispose: disposeForm,
  } = connectionForm(params.get('relay'), () => dropConnection(''), services.ping);
  const columns = node('div', 'network-menu__columns');
  let connection: NetworkConnection | null = null;
  let assets: ReturnType<typeof roomAssets> | null = null;
  /** Asks the relay for a started room's map this browser no longer has. */
  let mapRequest: RelayMapRequest | null = null;
  let room: ReturnType<typeof mountNetworkRoom> | null = null;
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
      hall.showRooms();
      if (room !== null && current?.client.room) room.update(current.client.room, current.connected);
    });
  };
  loadMapNames();

  const notice = (text: string): void => {
    status.textContent = text;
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
    room?.dispose();
    room = null;
    enteredStartedRoom = false;
    roomHost.replaceChildren();
    browser.hidden = false;
    head.hidden = false;
  };
  /** Ends this screen's connection and room, leaving `text` as the notice, or `card` in its place;
   *  Connect works again. */
  const dropConnection = (text: string, card: HTMLElement | null = null): void => {
    generation++;
    busy = false;
    mapRequest?.cancel();
    mapRequest = null;
    unsubscribe();
    assets?.dispose();
    assets = null;
    connection?.dispose();
    connection = null;
    hall.closePassword();
    leftNotice = null;
    resetRoom();
    notice(text);
    if (card !== null) status.replaceChildren(card);
    sync();
    nick.focus();
  };
  const hall = networkHall({
    client: () => connection?.client ?? null,
    worldTitle: (world) => worldTitle(world, mapNames),
    join(roomId, password) {
      const current = connection;
      if (current === null || !current.connected || busy) return;
      busy = true;
      sync();
      current.client.joinRoom(roomId, password);
    },
  });
  const head = screenHead('multiplayer', open);
  head.append(rankingButton({ launch }));
  const playerAccount = accountButton();
  head.append(playerAccount.element);
  const create = createRoomCard(async ({ name, password }) => {
    const current = connection;
    const mine = generation;
    if (current === null || !current.connected || !current.client.welcomed || busy) return;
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
  columns.append(hall.rooms, create.element, hall.chat, hall.players);
  browser.append(form, account, columns);
  element.append(head, status, browser, roomHost);

  /** The lobby this player hosts over a live link, where alone the map can change. */
  const hostedLobby = (): RoomView | null => {
    const current = connection;
    const view = current?.connected ? current.client.room : null;
    return view?.state === 'lobby' && view.creator === current?.client.nick ? view : null;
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

  function sync(): void {
    const connected = connection?.connected === true && connection.client.welcomed;
    if (room !== null) status.hidden = true;
    else {
      status.hidden = false;
      if (connected) element.insertBefore(status, browser);
      else form.insertBefore(status, connect);
    }
    form.hidden = connected;
    account.hidden = !connected;
    columns.hidden = !connected;
    element.classList.toggle('is-entry', !connected && room === null);
    accountName.textContent = formatMessage(copy.connected, { nick: connection?.client.nick ?? nick.value });
    lockServer(connection !== null);
    nick.disabled = connection !== null;
    flag.setDisabled(connection !== null);
    connect.disabled = connection !== null;
    connect.textContent = connection === null ? copy.connect : copy.connecting;
    if (!connected && connection !== null) form.append(disconnect);
    else account.append(disconnect);
    disconnect.hidden = connection === null;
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

  function launchGame(): void {
    const current = connection;
    const request = mapRequest;
    if (current === null || assets === null || request === null || busy) return;
    const started = current.client.room;
    if (started?.creator === current.client.nick && started.settings.world.kind === 'map')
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
    const shown = mountNetworkRoom({
      client: current.client,
      copy: messages().networkRoom,
      savedRoster: () => assets?.savedRoster() ?? null,
      mapSlots: () => assets?.mapSlots() ?? null,
      mapRelations: () => assets?.mapRelations() ?? null,
      mapPreview: (world) => (world.kind === 'map' ? (mapPreviews.get(world.mapId) ?? null) : null),
      onLeave: leaveRoom,
      onChangeMap: openPicker,
      rejoin: enteredStartedRoom ? launchGame : null,
      onRetryCompatibility: () => assets?.retry(),
      worldTitle: (world) => worldTitle(world, mapNames, assets?.verifiedMap() ?? null),
    });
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
    element.scrollTop = 0;
    sync();
  }

  function observe(event: ConnectionEvent): void {
    const current = connection;
    if (disposed || handedOff || current === null) return;
    if (event.kind === 'failure') {
      failure(event.error);
      return;
    }
    if (event.kind === 'link') {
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
      case 'welcome':
        notice('');
        sync();
        hall.rooms.focus();
        break;
      case 'rooms':
        hall.showRooms();
        break;
      case 'presence':
        hall.showPresence();
        break;
      case 'hallChatHistory':
        hall.showChat();
        break;
      case 'hallChat':
        hall.observeChat(message);
        if (message.from !== current.client.nick) sound.cue('chat');
        break;
      case 'room':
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
          if (changed && message.room.creator !== current.client.nick) sound.cue('chat');
          sync();
        }
        shownRevision = message.room.mapRevision;
        break;
      case 'left':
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
        if (current.client.room !== null && overtakenRefusal(current.client.room, message)) break;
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

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (connection !== null) return;
    const url = relayAddress(address.value);
    if (url === null) {
      advanced.open = true;
      address.focus();
      notice(copy.invalidServer);
      return;
    }
    if (!validNetworkNick(nick.value.trim())) {
      nick.focus();
      notice(formatMessage(copy.invalidNick, { max: MAX_NICK_LENGTH }));
      return;
    }
    try {
      rememberAddress();
      rememberFlag(flag.value());
      connection = services.connect(url, nick.value.trim());
      mapRequest = relayMapRequest(connection.client);
      assets = services.assets(
        connection.client,
        failure,
        { verifyNotice },
        () => {
          const current = connection;
          if (room && current?.client.room) room.update(current.client.room, current.connected);
        },
        loadMapNames,
      );
      unsubscribe = connection.subscribe(observe);
      notice(copy.connecting);
      sync();
    } catch (error) {
      connection?.dispose();
      connection = null;
      mapRequest = null;
      failure(error);
      sync();
    }
  });
  const onEscape = (): boolean => {
    if (picker !== null) {
      if (!picker.stepBack()) closePicker();
      return true;
    }
    const asked = room;
    if (asked === null) return false;
    if (asked.closePalette()) return true;
    // A stray Esc must not give the seat up; the Leave button stays one click.
    void menuConfirm(element, {
      title: copy.leaveTitle,
      message: copy.leavePrompt,
      confirm: copy.confirmLeave,
      cancel: copy.stay,
    }).then((confirmed) => {
      if (confirmed && !disposed && room === asked) leaveRoom();
    });
    return true;
  };
  sync();
  queueMicrotask(() => {
    if (!disposed) nick.focus();
  });
  return {
    element,
    escape: onEscape,
    dispose(): void {
      disposed = true;
      generation++;
      mapRequest?.cancel();
      unsubscribe();
      picker?.dispose();
      create.dispose();
      hall.dispose();
      disposeForm();
      playerAccount.dispose();
      room?.dispose();
      assets?.dispose();
      // Only the Leave button gives a seat in a started game up; leaving the screen keeps it.
      if (!handedOff) connection?.dispose(!enteredStartedRoom);
    },
  };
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
