// @vitest-environment jsdom

import * as storeBrowser from '@open-northland/client-shell/runtime/save-load/store-browser';
import * as mapsIndex from '@open-northland/content/map/maps-index';
import { type MapSelectItem, mapItem } from '@open-northland/content/map-source/listing';
import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import { MAP_TYPE } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  type HallChatLine,
  type OnlinePlayer,
  PROTOCOL_VERSION,
  type RecentPlayer,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
} from '@open-northland/net-protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as creation from '../../../../src/entries/main-menu/network/creation.js';
import {
  type NetworkScreenServices,
  networkScreen,
} from '../../../../src/entries/main-menu/network/index.js';
import type { ConnectionEvent, NetworkConnection } from '../../../../src/net/connection.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';

const NICK = 'Astrid';

function room(state: RoomView['state']): RoomView {
  return {
    id: 'room1',
    creator: NICK,
    locked: false,
    state,
    settings: {
      name: 'Expedition',
      world: { kind: 'map', mapId: 'forest' },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 1,
      kickedSeatMode: 'idle',
    },
    seats: [{ player: 0, mode: 'human', claimable: true, offers: [], color: 0, nick: NICK, ready: true }],
    members: [
      {
        nick: NICK,
        seat: 0,
        connected: true,
        compatibility: { content: 'a', map: 'b', client: 'test', version: 'dev', protocol: PROTOCOL_VERSION },
        load: null,
        loading: null,
        roundTripMs: null,
        delayTicks: null,
        behindTicks: 0,
      },
    ],
  };
}

/** A connection the test speaks for as the relay. */
function fakeConnection() {
  let listener: ((event: ConnectionEvent) => void) | undefined;
  const client = {
    nick: NICK,
    welcomed: true,
    room: null as RoomView | null,
    rooms: [] as readonly RoomSummary[],
    online: [] as readonly OnlinePlayer[],
    recent: [] as readonly RecentPlayer[],
    hallChat: [] as readonly HallChatLine[],
    chat: [],
    listRooms: vi.fn(),
    sayInHall: vi.fn(),
    leaveRoom: vi.fn(),
    joinRoom: vi.fn(),
    createRoom: vi.fn(),
    requestMap: vi.fn(),
  };
  const connection = {
    url: 'ws://relay.test/',
    connected: true,
    client,
    subscribe(next: (event: ConnectionEvent) => void) {
      listener = next;
      return () => undefined;
    },
    dispose: vi.fn(),
  };
  const relay = (message: ServerMessage): void => {
    if (message.kind === 'room') client.room = message.room;
    if (message.kind === 'rooms') client.rooms = message.rooms;
    if (message.kind === 'presence') {
      client.online = message.online;
      client.recent = message.recent;
    }
    if (message.kind === 'hallChat') client.hallChat = [...client.hallChat, message];
    listener?.({ kind: 'message', message });
  };
  const link = (report: Omit<Extract<ConnectionEvent, { kind: 'link' }>, 'kind' | 'atMs'>): void =>
    listener?.({ kind: 'link', ...report, atMs: 0 });
  return {
    connection: connection as unknown as NetworkConnection,
    client,
    relay,
    link,
    dispose: connection.dispose,
  };
}

const fakeAssetsCoordinator = {
  prepare: vi.fn(),
  observe: vi.fn(),
  observeMessage: vi.fn(),
  retry: vi.fn(),
  verifiedMap: (): VerifiedMapDocuments | null => null,
  mapListing: (): MapSelectItem | null => null,
  mapSlots: () => null,
  mapRelations: () => null,
  initialSave: () => null,
  savedRoster: () => null,
  dispose: vi.fn(),
};
const fakeAssets = (() => fakeAssetsCoordinator) as unknown as NetworkScreenServices['assets'];
const assetsWith = (overrides: Partial<typeof fakeAssetsCoordinator>) =>
  (() => ({ ...fakeAssetsCoordinator, ...overrides })) as unknown as NetworkScreenServices['assets'];

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

/** The multiplayer screen connected through `fake` and welcomed by the relay. */
function connectedScreen(
  fake: ReturnType<typeof fakeConnection>,
  startGame: NetworkScreenServices['startGame'],
  assets: NetworkScreenServices['assets'] = fakeAssets,
): ReturnType<typeof networkScreen> {
  const screen = networkScreen(
    vi.fn(),
    vi.fn(),
    new URLSearchParams({ relay: 'ws://relay.test/' }),
    { cue: vi.fn() } as unknown as Parameters<typeof networkScreen>[3],
    { connect: () => fake.connection, assets, startGame, ping: async () => null },
  );
  document.body.append(screen.element);
  const nick = screen.element.querySelector<HTMLInputElement>('input[autocomplete="nickname"]');
  if (nick === null) throw new Error('no nick field');
  nick.value = NICK;
  screen.element.querySelector('form')?.requestSubmit();
  fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  return screen;
}

it('shows the games, players and chat the relay pushes to the hall, and says a line to it', () => {
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn());
  const world = { kind: 'map', mapId: 'forest' } as const;
  fake.relay({
    kind: 'rooms',
    rooms: [
      {
        id: 'r1',
        name: 'Open',
        state: 'lobby',
        members: ['Bjorn'],
        seats: 4,
        world,
        locked: false,
        playedMs: null,
      },
      {
        id: 'r2',
        name: 'Battle',
        state: 'running',
        members: ['Emil'],
        seats: 2,
        world,
        locked: false,
        playedMs: 3_661_000,
      },
    ],
  });
  fake.relay({
    kind: 'presence',
    online: [
      { nick: NICK, room: null },
      { nick: 'Emil', room: 'r2' },
    ],
    recent: [{ nick: 'Space', at: Date.now() - 3 * 60 * 60 * 1000 }],
  });
  fake.relay({ kind: 'hallChat', from: 'Emil', text: 'gg', at: Date.now() });
  const text = screen.element.textContent ?? '';
  for (const shown of ['Open', 'Bjorn', 'Battle', '1:01:01', 'Space', 'gg']) expect(text).toContain(shown);
  const copy = messages().network;
  expect(text).toContain(copy.playingIn.replace('{room}', 'Battle'));
  const input = screen.element.querySelector<HTMLInputElement>('.network-hall__chat-form input');
  if (input === null) throw new Error('no chat field');
  input.value = ' hej ';
  input.form?.requestSubmit();
  expect(fake.client.sayInHall).toHaveBeenCalledExactlyOnceWith('hej');
  screen.dispose();
});

it('shows the room map title and card from the verified map when this client lacks the listing', () => {
  const item: MapSelectItem = mapItem({
    id: 'forest',
    fingerprint: 'b'.repeat(64),
    name: { pol: 'Puszcza' },
    minimap: false,
    mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
  });
  const assets = assetsWith({
    verifiedMap: () => ({ mapId: 'forest', fingerprint: 'b'.repeat(64) }),
    mapListing: () => item,
  });
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn(), assets);
  fake.relay({ kind: 'room', room: room('lobby') });
  const header = screen.element.querySelector('.network-room__heading .network-room__muted');
  const card = screen.element.querySelector<HTMLElement>('.network-room__map-card');
  expect(header?.textContent).toContain('Puszcza');
  expect(card?.hidden).toBe(false);
  expect(card?.textContent).toContain('Puszcza');
  screen.dispose();
});

it('closes the open save list on an Esc the screen never saw, keeping the relay connection', () => {
  vi.spyOn(storeBrowser, 'browserSaveStore').mockReturnValue({
    list: async () => [],
    read: async () => null,
    write: async () => undefined,
    remove: async () => undefined,
  });
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn());
  const copy = messages().network;
  const labelled = (label: string) =>
    [...screen.element.querySelectorAll('button')].find((button) => button.textContent === label);
  labelled(copy.fromSave)?.click();
  const change = labelled(copy.changeSave);
  change?.click();
  const saves = [...screen.element.querySelectorAll<HTMLElement>('.network-menu__pick')].find(
    (pick) => pick.querySelector('.on-saves') !== null,
  );
  expect(saves?.hidden).toBe(false);
  // The focus left on the page, where the screen's own Esc listener never hears the key.
  (document.activeElement as HTMLElement | null)?.blur();
  expect(screen.escape?.()).toBe(true);
  expect(saves?.hidden).toBe(true);
  expect(document.activeElement).toBe(change);
  expect(screen.escape?.()).toBe(false);
  expect(fake.dispose).not.toHaveBeenCalled();
  screen.dispose();
});

it('keeps a started room up when the game it hands over to never loads, instead of leaving it', async () => {
  const fake = fakeConnection();
  // The handover is staged; the menu's load of the game's module then fails.
  const startGame: NetworkScreenServices['startGame'] = async (
    _connection,
    _assets,
    launch,
    _current,
    abandoned,
  ) => {
    launch('?relay');
    abandoned(new Error('the game module failed to load'));
  };
  const screen = connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('lobby') });
  fake.relay({ kind: 'room', room: room('running') });
  fake.relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(screen.element.textContent).toContain('the game module failed to load'));
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  const labels = [...screen.element.querySelectorAll('button')].map((button) => button.textContent);
  expect(labels).toContain(messages().networkRoom.rejoin);
  // Leaving the screen now keeps the seat, which the room hands over if the player never returns.
  screen.dispose();
  expect(fake.dispose).toHaveBeenCalledExactlyOnceWith(false);
});

it('serves a started room the relay kept map when this browser lost its own', async () => {
  const fake = fakeConnection();
  let delivered: Promise<string> | null = null;
  const startGame: NetworkScreenServices['startGame'] = async (...args) => {
    delivered = args[5]();
  };
  const screen = connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('running') });
  const rejoin = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().networkRoom.rejoin,
  );
  rejoin?.click();
  expect(fake.client.requestMap).toHaveBeenCalledOnce();
  fake.relay({ kind: 'blob', type: 'map', from: NICK, tick: null, bytes: 'map text' });
  await expect(delivered).resolves.toBe('map text');
  screen.dispose();
});

it('words the relay refusal of the kept map instead of showing its code', async () => {
  const fake = fakeConnection();
  const startGame: NetworkScreenServices['startGame'] = async (...args) => {
    await args[5]();
  };
  const screen = connectedScreen(fake, startGame);
  fake.relay({ kind: 'room', room: room('running') });
  const rejoin = [...screen.element.querySelectorAll('button')].find(
    (button) => button.textContent === messages().networkRoom.rejoin,
  );
  rejoin?.click();
  fake.relay({ kind: 'rejected', of: 'requestMap', reason: { code: 'mapNotKept' } });
  await vi.waitFor(() =>
    expect(screen.element.textContent).toContain(messages().networkRelay.reasons.mapNotKept),
  );
  expect(screen.element.textContent).not.toContain('mapNotKept');
  screen.dispose();
});

it("asks a locked room's password in its row, keeps the typing through a repaint and retypes after a refusal", () => {
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn());
  const copy = messages().network;
  const rooms = (): RoomSummary[] => [
    {
      id: 'r1',
      name: 'Fortress',
      state: 'lobby',
      members: ['Bjorn'],
      seats: 4,
      world: { kind: 'map', mapId: 'forest' },
      locked: true,
      playedMs: null,
    },
  ];
  fake.relay({ kind: 'rooms', rooms: rooms() });
  const join = [...screen.element.querySelectorAll('.network-hall__room button')].find(
    (button) => button.textContent === copy.join,
  );
  if (!(join instanceof HTMLButtonElement)) throw new Error('no join button');
  join.click();
  expect(fake.client.joinRoom).not.toHaveBeenCalled();
  const input = screen.element.querySelector<HTMLInputElement>('.network-hall__password input');
  if (input === null) throw new Error('no password field');
  input.value = ' tajne ';
  fake.relay({ kind: 'rooms', rooms: rooms() });
  expect(input.isConnected).toBe(true);
  expect(input.value).toBe(' tajne ');
  expect(document.activeElement).toBe(input);
  input.form?.requestSubmit();
  expect(fake.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r1', 'tajne');
  fake.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'wrongPassword' } });
  expect(input.isConnected).toBe(true);
  expect(input.closest('form')?.textContent).toContain(messages().networkRelay.reasons.wrongPassword);
  expect([input.selectionStart, input.selectionEnd]).toEqual([0, input.value.length]);
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(input.isConnected).toBe(false);
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  // A refusal no password answers closes the field and says why in the screen's notice.
  const joinAgain = [...screen.element.querySelectorAll('.network-hall__room button')].find(
    (button) => button.textContent === copy.join,
  );
  if (!(joinAgain instanceof HTMLButtonElement)) throw new Error('no join button');
  joinAgain.click();
  const reopened = screen.element.querySelector<HTMLInputElement>('.network-hall__password input');
  if (reopened === null) throw new Error('no password field');
  reopened.value = 'tajne';
  reopened.form?.requestSubmit();
  fake.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'gameStarted' } });
  expect(reopened.isConnected).toBe(false);
  expect(screen.element.textContent).toContain(messages().networkRelay.reasons.gameStarted);
  screen.dispose();
});

it('asks the relay for one room however often Create is pressed, and for another after a refusal', async () => {
  vi.spyOn(mapsIndex, 'loadMapList').mockResolvedValue([
    {
      id: 'forest',
      fingerprint: 'b0'.repeat(32),
      minimap: false,
      players: [
        {
          player: 0,
          type: 'human',
          tribeId: 1,
          colorId: 0,
          claimable: true,
          hidden: false,
          aiAllowed: true,
          noneAllowed: true,
          hasComputerControl: false,
        },
      ],
    },
  ]);
  const created = { settings: room('lobby').settings, seats: [], initial: null, handle: {} };
  vi.spyOn(creation, 'prepareRoomCreation').mockResolvedValue(created as never);
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn());
  const submit = screen.element.querySelector<HTMLButtonElement>('.network-menu__create [type="submit"]');
  await vi.waitFor(() => expect(submit?.disabled).toBe(false));

  submit?.click();
  await vi.waitFor(() => expect(fake.client.createRoom).toHaveBeenCalledOnce());
  await vi.waitFor(() =>
    expect(screen.element.querySelector('.network-menu__create [role="status"]')?.textContent).toBe(''),
  );
  expect(submit?.disabled).toBe(true);

  fake.relay({ kind: 'rejected', of: 'createRoom', reason: { code: 'retryTooSoon' } });
  expect(submit?.disabled).toBe(false);
  screen.dispose();
});

it('asks before Esc leaves a room, wherever the focus is, and a second Esc keeps the seat', async () => {
  const fake = fakeConnection();
  const screen = connectedScreen(fake, vi.fn());
  const copy = messages().network;
  fake.relay({ kind: 'room', room: room('lobby') });
  const dialog = (): HTMLElement | null => document.querySelector('.main-menu__dialog');

  // A button the room took away leaves the focus on the page.
  (document.activeElement as HTMLElement | null)?.blur();
  expect(screen.escape?.()).toBe(true);
  expect(dialog()?.textContent).toContain(copy.leaveTitle);
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await Promise.resolve();
  expect(dialog()).toBeNull();
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();

  screen.escape?.();
  const leave = [...(dialog()?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent === copy.confirmLeave,
  );
  if (leave === undefined) throw new Error('no leave button');
  leave.click();
  await Promise.resolve();
  expect(fake.client.leaveRoom).toHaveBeenCalledOnce();
  screen.dispose();
});
