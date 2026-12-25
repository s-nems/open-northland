// @vitest-environment jsdom

import * as storeBrowser from '@open-northland/client-shell/runtime/save-load/store-browser';
import * as mapLoader from '@open-northland/content/map/loader';
import * as mapsIndex from '@open-northland/content/map/maps-index';
import * as mapSources from '@open-northland/content/map-source/index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import {
  type VerifiedMapDocuments,
  verifiedMapListing,
  verifyMapDocuments,
} from '@open-northland/content/transfer/index';
import type { RankedSettings } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import { encodeTerrain } from '@open-northland/map-format';
import {
  type HallChatLine,
  type OnlinePlayer,
  PROTOCOL_VERSION,
  type RecentPlayer,
  type RemoteRoom,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  briefingDocument,
  metaDocument,
  scriptDocument,
  textsDocument,
} from '../../../../../content/test/support/catalog-maps.js';
import { decodedTerrain } from '../../../../../content/test/support/world-maps.js';
import * as creation from '../../../../src/entries/main-menu/network/creation.js';
import {
  type NetworkScreenServices,
  networkScreen,
} from '../../../../src/entries/main-menu/network/index.js';
import type { RankedPlay } from '../../../../src/entries/main-menu/network/ranked/play.js';
import type { ConnectionEvent, NetworkConnection } from '../../../../src/net/connection.js';
import * as worldNames from '../../../../src/view/runtime/save-load/world-names.js';
import { OGAR, ok, playerOver, refuse } from '../account/support.js';

const NICK = 'Astrid';

function room(state: RoomView['state']): RoomView {
  return {
    id: 'room1',
    creator: NICK,
    mapRevision: 0,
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
    remoteRooms: [] as readonly RemoteRoom[],
    officialRelay: null as string | null,
    offersRanked: false,
    ranked: new RelayClientMirror(NICK, () => undefined).ranked,
    online: [] as readonly OnlinePlayer[],
    recent: [] as readonly RecentPlayer[],
    hallChat: [] as readonly HallChatLine[],
    chat: [],
    listRooms: vi.fn(),
    sayInHall: vi.fn(),
    leaveRoom: vi.fn(),
    joinRoom: vi.fn(),
    createRoom: vi.fn(),
    createRankedRoom: vi.fn(),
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
    if (message.kind === 'welcome') client.officialRelay = message.relay ?? null;
    if (message.kind === 'rooms') {
      client.rooms = message.rooms;
      client.remoteRooms = message.remote ?? [];
    }
    if (message.kind === 'presence') {
      client.online = message.online;
      client.recent = message.recent;
    }
    if (message.kind === 'hallChat') client.hallChat = [...client.hallChat, message];
    listener?.({ kind: 'message', message });
  };
  const link = (report: Omit<Extract<ConnectionEvent, { kind: 'link' }>, 'kind' | 'atMs'>): void =>
    listener?.({ kind: 'link', ...report, atMs: 0 });
  const failure = (what: Extract<ConnectionEvent, { kind: 'failure' }>['what'], error: unknown): void =>
    listener?.({ kind: 'failure', what, error });
  return {
    connection: connection as unknown as NetworkConnection,
    listened: () => listener !== undefined,
    client,
    relay,
    link,
    failure,
    dispose: connection.dispose,
  };
}

/** An accounts server that offers ranked games under `settings`. */
const offering = (settings: RankedSettings): RankedPlay => ({
  ...NO_RANKED,
  status: () => 'open',
  config: { open: true, season: null, settings, relays: RELAYS },
  relays: RELAYS,
});
/** Where the test's relays are, as the accounts server lists them. */
const RELAYS = [
  { id: 'eu', url: 'ws://relay.test' },
  { id: 'na', url: 'ws://na.test' },
];
const NO_RANKED: RankedPlay = {
  status: () => 'notHere',
  answered: true,
  config: null,
  relays: [],
  own: null,
  peaceMinutes: () => undefined,
  news: () => ({
    season: null,
    share: 1,
    placeOf: () => null,
    follow: () => undefined,
    dispose: () => undefined,
  }),
  learn: () => undefined,
  show: () => undefined,
  isShut: () => undefined,
  relayChanged: () => undefined,
  dispose: () => undefined,
};

const FAKE_ASSETS = {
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
const assetsWith = (own: Partial<typeof FAKE_ASSETS>) =>
  (() => ({ ...FAKE_ASSETS, ...own })) as unknown as NetworkScreenServices['assets'];
const fakeAssets = assetsWith({});

beforeEach(() => {
  vi.stubGlobal('fetch', async () => {
    throw new Error('no server in this test');
  });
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

const signedIn = () =>
  playerOver({ '/v1/auth/me': () => ok({ account: OGAR }), '/v1/auth/logout': () => ok() }, null, OGAR)
    .account;

/** The multiplayer screen over `services`, for the relay of the tests. */
function openScreen(services: Partial<NetworkScreenServices>): ReturnType<typeof networkScreen> {
  const screen = networkScreen(
    vi.fn(),
    vi.fn(),
    new URLSearchParams({ relay: 'ws://relay.test/' }),
    { cue: vi.fn() } as unknown as Parameters<typeof networkScreen>[3],
    {
      account: signedIn,
      connect: () => fakeConnection().connection,
      assets: fakeAssets,
      startGame: vi.fn(),
      ping: async () => null,
      entryTicket: async () => ({ ok: true, account: OGAR.id, nick: NICK, ticket: 'entry.ticket' }),
      ticket: async () => ({ ok: false, text: null }),
      ranked: () => NO_RANKED,
      ...services,
    },
  );
  document.body.append(screen.element);
  return screen;
}

/** Leaves for the server: by the nick where the entry asks for one, else by the account. */
async function enter(screen: ReturnType<typeof networkScreen>): Promise<void> {
  const form = await vi.waitFor(() => {
    const found = screen.element.querySelector<HTMLFormElement>('form.network-entry');
    if (found === null) throw new Error('no way in yet');
    return found;
  });
  const nick = form.querySelector<HTMLInputElement>('input[autocomplete="nickname"]');
  if (nick !== null && nick.closest('[hidden]') === null) nick.value = NICK;
  form.requestSubmit();
}

/** The multiplayer screen connected through `fake` and welcomed by the relay. */
async function connectedScreen(
  fake: ReturnType<typeof fakeConnection>,
  startGame: NetworkScreenServices['startGame'],
  services: Partial<NetworkScreenServices> = {},
): Promise<ReturnType<typeof networkScreen>> {
  const screen = openScreen({ connect: () => fake.connection, startGame, ...services });
  await enter(screen);
  await vi.waitFor(() => expect(fake.listened()).toBe(true));
  fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  return screen;
}

it('shows the games, players and chat the relay pushes to the hall, and says a line to it', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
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

it('picks the game over the room, and Esc leads back to it without leaving', async () => {
  vi.spyOn(mapSources, 'listedMapSources').mockResolvedValue([]);
  vi.spyOn(storeBrowser, 'browserSaveStore').mockReturnValue({
    list: async () => [],
    read: async () => null,
    write: async () => undefined,
    remove: async () => undefined,
  });
  vi.spyOn(worldNames, 'worldNameIndex').mockResolvedValue(() => null);
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const copy = messages();
  const labelled = (label: string) =>
    [...screen.element.querySelectorAll('button')].find((button) => button.textContent === label);
  const hidden = () => screen.element.querySelector('.network-room')?.closest('[hidden]') != null;
  fake.relay({ kind: 'room', room: room('lobby') });
  const change = labelled(copy.networkRoom.changeMap);
  change?.click();
  expect(hidden()).toBe(true);
  expect(screen.element.querySelector('.main-menu__map-body')).not.toBeNull();
  labelled(copy.network.fromSave)?.click();
  expect(screen.element.querySelector('.main-menu__map-body')).toBeNull();
  expect(screen.element.querySelector('.on-saves')).not.toBeNull();
  // The focus left on the page, where the screen's own Esc listener never hears the key.
  (document.activeElement as HTMLElement | null)?.blur();
  expect(screen.escape?.()).toBe(true);
  expect(hidden()).toBe(false);
  expect(document.activeElement).toBe(change);
  expect(screen.element.querySelector('.on-saves')).toBeNull();
  // The game starts under the open list: the room comes back to show it.
  change?.click();
  fake.relay({ kind: 'room', room: room('running') });
  expect(hidden()).toBe(false);
  expect(fake.client.leaveRoom).not.toHaveBeenCalled();
  screen.dispose();
});

it('shows a guest without the map the card of the copy the room delivered', async () => {
  const handle = verifyMapDocuments('forest', encodeTerrain(decodedTerrain(8, 8)), scriptDocument('forest'), {
    meta: metaDocument('forest', { title: { pol: 'Puszcza' }, listing: { types: ['multiplayer'] } }),
    texts: textsDocument('forest'),
    briefing: briefingDocument('forest'),
  });
  const listing = verifiedMapListing(handle, { tribes: [] });
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn(), {
    assets: assetsWith({
      verifiedMap: () => handle,
      mapListing: () => listing?.item ?? null,
    }),
  });
  fake.relay({ kind: 'room', room: { ...room('lobby'), creator: 'Bjorn' } });
  const card = screen.element.querySelector('.network-room__map');
  expect(card?.querySelector('strong')?.textContent).toBe('Puszcza');
  expect(card?.querySelector<HTMLElement>('.main-menu__map-thumb')?.hidden).toBe(false);
  // A card of another map than the room plays is no card of this room.
  fake.relay({
    kind: 'room',
    room: {
      ...room('lobby'),
      creator: 'Bjorn',
      mapRevision: 1,
      settings: { ...room('lobby').settings, world: { kind: 'map', mapId: 'coast' } },
    },
  });
  expect(card?.querySelector<HTMLElement>('.main-menu__map-thumb')?.hidden).toBe(true);
  screen.dispose();
});

it('says a refusal of the map change itself, and nothing of requests the change overtook', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  const { reasons } = messages().networkRelay;
  const refuse = (of: 'setReady' | 'blob' | 'requestInitialSave' | 'changeMap', code: keyof typeof reasons) =>
    fake.relay({ kind: 'rejected', of, reason: { code } } as ServerMessage);
  fake.relay({ kind: 'room', room: { ...room('lobby'), mapRevision: 1 } });
  refuse('setReady', 'seatRequired');
  refuse('blob', 'initialSaveFingerprintMismatch');
  refuse('requestInitialSave', 'notFromSave');
  // Asked for before the creator's upload, which then reaches everyone.
  refuse('requestInitialSave', 'initialSaveMissing');
  for (const code of [
    'seatRequired',
    'initialSaveFingerprintMismatch',
    'notFromSave',
    'initialSaveMissing',
  ] as const)
    expect(screen.element.textContent).not.toContain(reasons[code]);
  refuse('changeMap', 'gameStarted');
  expect(screen.element.textContent).toContain(
    messages().network.mapNotChanged.replace('{reason}', reasons.gameStarted),
  );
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
  const screen = await connectedScreen(fake, startGame);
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

it('says that a started room went on without the player, once the link is back', async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
  fake.relay({ kind: 'room', room: room('running') });
  fake.link({ state: 'reconnecting' });
  fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  const { roomGoneWhileAway } = messages().net;
  fake.failure('room', new Error(roomGoneWhileAway));
  fake.relay({ kind: 'left' });
  expect(screen.element.querySelector('.network-room')).toBeNull();
  expect(screen.element.textContent).toContain(roomGoneWhileAway);
  expect(screen.element.textContent).not.toContain(messages().network.left);
  screen.dispose();
});

it('serves a started room the relay kept map when this browser lost its own', async () => {
  const fake = fakeConnection();
  let delivered: Promise<string> | null = null;
  const startGame: NetworkScreenServices['startGame'] = async (...args) => {
    delivered = args[5]();
  };
  const screen = await connectedScreen(fake, startGame);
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
  const screen = await connectedScreen(fake, startGame);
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

it("asks a locked room's password in its row, keeps the typing through a repaint and retypes after a refusal", async () => {
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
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
  vi.spyOn(mapLoader, 'requireServedContent').mockResolvedValue({} as never);
  const prepared = { settings: () => room('lobby').settings, seats: [], initial: null, handle: {} };
  vi.spyOn(creation, 'prepareRoomGame').mockResolvedValue(prepared as never);
  const fake = fakeConnection();
  const screen = await connectedScreen(fake, vi.fn());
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
  const screen = await connectedScreen(fake, vi.fn());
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

const POOL: RankedSettings = {
  closesAt: null,
  vetoes: 1,
  vetoSeconds: 30,
  peaceMinutes: 60,
  speeds: [3, 2],
  nations: [1, 2, 3],
  pool: ['forest', 'meadow', 'island'].map((map) => ({ map, pairs: [[0, 1]] })),
};
const button = (within: ParentNode, label: string): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((each) => each.textContent === label);
  if (found === undefined) throw new Error(`no button "${label}"`);
  return found;
};
const rankedRoom = (id: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: 'Duel',
  state: 'lobby',
  members: ['Bjorn'],
  seats: 2,
  world: { kind: 'map', mapId: UNDRAWN_MAP_ID },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'veto' }, mapId: null, speed: 2, rating: 1523, account: 'b' },
  ...more,
});

it('makes a ranked room with the ticket of this relay, and says a refused one without asking the relay', async () => {
  const fake = fakeConnection();
  const { networkRanked } = messages();
  const ticket = vi
    .fn<NetworkScreenServices['ticket']>()
    .mockResolvedValueOnce({ ok: false, text: networkRanked.entering.banned })
    .mockResolvedValueOnce({ ok: true, ticket: 'a.b' });
  let changed: () => void = () => undefined;
  const ranked: NetworkScreenServices['ranked'] = (_relay, onChanged) => {
    changed = onChanged;
    return offering(POOL);
  };
  const screen = await connectedScreen(fake, vi.fn(), { ticket, ranked });
  fake.relay({ kind: 'welcome', nick: NICK, relay: 'eu' } as ServerMessage);
  changed();
  const card = screen.element.querySelector<HTMLFormElement>('.network-menu__create');
  if (card === null) throw new Error('no create card');
  button(card, networkRanked.create.ranked).click();
  card.requestSubmit();
  await vi.waitFor(() => expect(screen.element.textContent).toContain(networkRanked.entering.banned));
  expect(fake.client.createRankedRoom).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(button(card, networkRanked.create.submit).disabled).toBe(false));
  card.requestSubmit();
  await vi.waitFor(() =>
    expect(fake.client.createRankedRoom).toHaveBeenCalledExactlyOnceWith({
      name: networkRanked.create.defaultName,
      ticket: 'a.b',
    }),
  );
  expect(ticket).toHaveBeenLastCalledWith(card, 'ws://relay.test/', undefined);
  screen.dispose();
});

it('goes to the relay a ranked room is on with a ticket for it, and joins there with the typed password', async () => {
  const here = fakeConnection();
  const there = fakeConnection();
  const connections = [here, there];
  const urls: string[] = [];
  const connect: NetworkScreenServices['connect'] = (url) => {
    urls.push(url);
    const next = connections.shift();
    if (next === undefined) throw new Error('one connection too many');
    return next.connection;
  };
  const ticket = vi.fn<NetworkScreenServices['ticket']>(async () => ({ ok: true, ticket: 'a.b' }));
  const screen = await connectedScreen(here, vi.fn(), { connect, ticket, ranked: () => offering(POOL) });
  here.relay({ kind: 'welcome', nick: NICK, relay: 'eu' } as ServerMessage);
  const remote = { relay: 'na', url: 'ws://na.test/', room: rankedRoom('r9', { locked: true }) };
  here.relay({ kind: 'rooms', rooms: [rankedRoom('r1', { members: ['A', 'B'] })], remote: [remote] });
  const { network, networkRanked } = messages();
  const list = screen.element.querySelector('.network-hall__games');
  if (list === null) throw new Error('no room list');
  expect(list.textContent).toContain(network.regions.na);
  expect(list.textContent).toContain(networkRanked.speed.replace('{speed}', '2'));
  // The full room beside it is not to be joined.
  expect(list.textContent).toContain(networkRanked.full);
  button(list, network.join).click();
  const input = list.querySelector<HTMLInputElement>('.network-hall__password input');
  if (input === null) throw new Error('no password field');
  input.value = 'secret';
  input.form?.requestSubmit();
  await vi.waitFor(() => expect(urls).toEqual(['ws://relay.test/', 'ws://na.test']));
  expect(ticket).toHaveBeenCalledExactlyOnceWith(expect.anything(), 'ws://na.test', undefined);
  expect(here.dispose).toHaveBeenCalledOnce();
  there.relay({ kind: 'welcome', nick: NICK, relay: 'na' } as ServerMessage);
  expect(there.client.joinRoom).toHaveBeenCalledExactlyOnceWith('r9', 'secret', 'a.b');
  // The room is this relay's own now, and its refusal still finds the field.
  there.relay({ kind: 'rooms', rooms: [remote.room] });
  there.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'wrongPassword' } });
  expect(input.isConnected).toBe(true);
  expect(input.closest('form')?.textContent).toContain(messages().networkRelay.reasons.wrongPassword);
  screen.dispose();
});

it('takes neither the name nor the rooms of a relay on its word', async () => {
  const fake = fakeConnection();
  const ping = vi.fn<NetworkScreenServices['ping']>(async () => null);
  const evil = { relay: 'na', url: 'ws://evil.test/', room: rankedRoom('r9', { name: 'Trap' }) };
  let list: typeof RELAYS = [];
  let changed: () => void = () => undefined;
  const play: RankedPlay = {
    ...NO_RANKED,
    get relays() {
      return list;
    },
  };
  const screen = await connectedScreen(fake, vi.fn(), {
    ping,
    ranked: (_relay, onChanged) => {
      changed = onChanged;
      return play;
    },
  });
  fake.relay({ kind: 'welcome', nick: NICK, relay: 'eu', ranked: true } as ServerMessage);
  fake.relay({ kind: 'rooms', rooms: [rankedRoom('r1', { name: 'Bait' })], ranked: true, remote: [evil] });
  list = [{ id: 'eu', url: 'ws://eu.test' }];
  changed();
  const { network, networkRanked } = messages();
  const text = screen.element.textContent ?? '';
  expect(text).not.toContain('Bait');
  expect(text).not.toContain('Trap');
  expect(ping).not.toHaveBeenCalledWith(evil.url);
  expect(text).not.toContain(networkRanked.room.server.replace('{region}', network.regions.eu));
  expect(text).toContain(network.hallChatHint);
  // On the list after all: the same relay is what it says.
  list = RELAYS;
  changed();
  expect(screen.element.textContent).toContain(
    networkRanked.room.server.replace('{region}', network.regions.eu),
  );
  screen.dispose();
});

it('leaves the room of a finished match the other relay still kept for the player, and joins after it', async () => {
  const here = fakeConnection();
  const there = fakeConnection();
  const connections = [here, there];
  const screen = await connectedScreen(here, vi.fn(), {
    connect: () => connections.shift()?.connection ?? here.connection,
    ticket: async () => ({ ok: true, ticket: 'a.b' }),
    ranked: () => offering(POOL),
  });
  const remote = { relay: 'na', url: 'ws://na.test/', room: rankedRoom('r9') };
  here.relay({ kind: 'rooms', rooms: [], remote: [remote] });
  button(screen.element, messages().network.join).click();
  await vi.waitFor(() => expect(connections).toHaveLength(0));
  there.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  const over = { ...room('running'), id: 'old', ranked: { phase: 'decided' } } as unknown as RoomView;
  there.relay({ kind: 'room', room: over });
  there.relay({ kind: 'rejected', of: 'joinRoom', reason: { code: 'alreadyInRoom' } });
  expect(there.client.leaveRoom).toHaveBeenCalledOnce();
  there.relay({ kind: 'left' });
  expect(there.client.joinRoom).toHaveBeenCalledTimes(2);
  expect(there.client.joinRoom).toHaveBeenLastCalledWith('r9', undefined, expect.anything());
  expect(screen.element.textContent).not.toContain(messages().networkRelay.reasons.alreadyInRoom);
  screen.dispose();
});

it('goes back to the relay it left when the other one does not answer', async () => {
  const here = fakeConnection();
  const there = fakeConnection();
  const again = fakeConnection();
  const connections = [here, there, again];
  const screen = await connectedScreen(here, vi.fn(), {
    connect: () => connections.shift()?.connection ?? here.connection,
    ticket: async () => ({ ok: true, ticket: 'a.b' }),
    ranked: () => offering(POOL),
  });
  here.relay({
    kind: 'rooms',
    rooms: [],
    remote: [{ relay: 'na', url: 'ws://na.test/', room: rankedRoom('r9') }],
  });
  const { network, networkRanked } = messages();
  button(screen.element, network.join).click();
  await vi.waitFor(() => expect(connections).toHaveLength(1));
  there.link({ state: 'closed' });
  expect(connections).toHaveLength(0);
  again.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
  expect(screen.element.textContent).toContain(
    networkRanked.entering.unreachable.replace('{region}', network.regions.na),
  );
  expect(there.client.joinRoom).not.toHaveBeenCalled();
  screen.dispose();
});

describe('the way onto an official relay', () => {
  const { account, network, networkRelay } = messages();
  type Connect = NetworkScreenServices['connect'];
  type EntryTicket = NetworkScreenServices['entryTicket'];

  /** A screen whose connections come from `fakes` in their order. */
  function official(
    fakes: ReturnType<typeof fakeConnection>[],
    services: Partial<NetworkScreenServices> = {},
  ) {
    const connect = vi.fn<Connect>(() => {
      const next = fakes.shift();
      if (next === undefined) throw new Error('one connection too many');
      return next.connection;
    });
    const screen = openScreen({ connect, ranked: () => offering(POOL), ...services });
    return { screen, connect, text: () => screen.element.textContent ?? '' };
  }

  it('asks a player who is not signed in for an account, and lets them onto a server of their own without', async () => {
    const own = fakeConnection();
    const { screen, connect, text } = official([own], { account: () => playerOver({}).account });
    await vi.waitFor(() => expect(text()).toContain(network.entry.why));
    expect(text()).toContain(account.create);
    expect(screen.element.querySelector('input[autocomplete="nickname"]')).toBeNull();
    button(screen.element, network.entry.withoutAccount).click();
    const address = screen.element.querySelector<HTMLInputElement>('input[placeholder="wss://"]');
    if (address === null) throw new Error('no address field');
    address.value = 'ws://home.test/';
    address.dispatchEvent(new Event('change'));
    await enter(screen);
    expect(connect).toHaveBeenCalledExactlyOnceWith('ws://home.test/', { nick: NICK, account: null });
    screen.dispose();
  });

  it('takes the nick alone where the accounts server has no accounts', async () => {
    const features = { accounts: false, google: false, discord: false, email: false, terms: 1 };
    const { account: nobody } = playerOver({ '/v1/auth/features': () => ok(features) });
    const { screen, connect } = official([fakeConnection()], { account: () => nobody });
    await enter(screen);
    expect(connect).toHaveBeenCalledExactlyOnceWith('ws://relay.test/', { nick: NICK, account: null });
    screen.dispose();
  });

  describe('while the accounts of the server are switched', () => {
    /** The accounts server, which answers by `on`. */
    const switching = (on: { accounts: boolean }, answers: Parameters<typeof playerOver>[0] = {}) => ({
      '/v1/auth/features': () =>
        ok({ accounts: on.accounts, google: false, discord: false, email: on.accounts, terms: 1 }),
      ...answers,
    });
    const nickField = (screen: ReturnType<typeof networkScreen>) =>
      screen.element.querySelector('input[autocomplete="nickname"]')?.closest('[hidden]') === null;

    it('on: asks whoever came by a nick to sign in, once the relay closes', async () => {
      const on = { accounts: false };
      const { account: nobody } = playerOver(switching(on));
      const fake = fakeConnection();
      const { screen, text } = official([fake], { account: () => nobody });
      await enter(screen);
      fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
      on.accounts = true;
      fake.link({ state: 'closed', reason: 'ticketRequired' });
      await vi.waitFor(() => expect(text()).toContain(network.entry.why));
      expect(text()).toContain(networkRelay.reasons.ticketRequired);
      screen.dispose();
    });

    it('off: asks a player who gets no ticket any more for a nick', async () => {
      const on = { accounts: true };
      const me = () => (on.accounts ? ok({ account: OGAR }) : refuse('notOffered'));
      const player = playerOver(switching(on, { '/v1/auth/me': me }), null, OGAR).account;
      const { screen, text } = official([], {
        account: () => player,
        entryTicket: async () => ({ ok: false, text: account.errors.signedOut, signedOut: true }),
      });
      await vi.waitFor(() => expect(player.offered).toBe(true));
      on.accounts = false;
      await enter(screen);
      await vi.waitFor(() => expect(text()).toContain(network.entry.accountsOff));
      expect(nickField(screen)).toBe(true);
      expect(text()).not.toContain(account.errors.signedOut);
      screen.dispose();
    });

    it('off: gives the sign-in up for a nick when the server offers none', async () => {
      const on = { accounts: true };
      const login = () => refuse('notOffered');
      const { account: nobody } = playerOver(switching(on, { '/v1/auth/login': login }));
      const { screen, text } = official([], { account: () => nobody });
      await vi.waitFor(() => expect(text()).toContain(account.create));
      on.accounts = false;
      const form = screen.element.querySelector<HTMLFormElement>('.account-window form');
      const [name, password] = form?.querySelectorAll('input') ?? [];
      if (name === undefined || password === undefined) throw new Error('no sign-in form');
      name.value = 'Ogar';
      password.value = 'a long password';
      form?.requestSubmit();
      await vi.waitFor(() => expect(text()).toContain(network.entry.accountsOff));
      expect(nickField(screen)).toBe(true);
      screen.dispose();
    });
  });

  it('says why no ticket is to be had once the relay asks for one', async () => {
    const entryTicket: EntryTicket = async () => ({
      ok: false,
      text: account.errors.unreachable,
      signedOut: false,
    });
    const fake = fakeConnection();
    const { screen, connect, text } = official([fake], { entryTicket });
    await enter(screen);
    await vi.waitFor(() => expect(fake.listened()).toBe(true));
    // The relay may still know this browser from a moment ago, so it is asked without a ticket.
    expect(connect).toHaveBeenCalledExactlyOnceWith('ws://relay.test/', {
      nick: OGAR.name,
      account: OGAR.id,
    });
    fake.link({ state: 'closed', reason: 'ticketRequired' });
    expect(text()).toContain(account.errors.unreachable);
    expect(button(screen.element, network.entry.enter).disabled).toBe(false);
    screen.dispose();
  });

  it('says a refused ticket and does not ask for another by itself', async () => {
    const fake = fakeConnection();
    const { screen, connect, text } = official([fake]);
    await enter(screen);
    await vi.waitFor(() => expect(fake.listened()).toBe(true));
    fake.link({ state: 'closed', reason: 'ticketUsed' });
    expect(text()).toContain(networkRelay.reasons.ticketUsed);
    expect(connect).toHaveBeenCalledOnce();
    screen.dispose();
  });

  describe('once the relay forgot the player of a started room', () => {
    const { roomGoneWhileAway } = messages().net;

    /** The room is on the screen when the relay, back after a long sleep, wants a new ticket. */
    async function forgotten(entryTicket: EntryTicket[]) {
      const [first, second] = [fakeConnection(), fakeConnection()];
      const made = official([first, second], {
        entryTicket: async (address) => (entryTicket.shift() ?? entry)(address),
      });
      await enter(made.screen);
      await vi.waitFor(() => expect(first.listened()).toBe(true));
      first.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
      first.relay({ kind: 'room', room: room('running') });
      expect(made.screen.element.querySelector('.network-room')).not.toBeNull();
      first.link({ state: 'reconnecting' });
      first.link({ state: 'closed', reason: 'ticketExpired' });
      expect(made.screen.element.querySelector('.network-room')).toBeNull();
      return { ...made, second };
    }
    const entry: EntryTicket = async () => ({
      ok: true,
      account: OGAR.id,
      nick: NICK,
      ticket: 'entry.ticket',
    });

    it('gives the room up and says so in the hall', async () => {
      const { screen, second, text } = await forgotten([]);
      await vi.waitFor(() => expect(second.listened()).toBe(true));
      second.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
      expect(text()).toContain(roomGoneWhileAway);
      expect(button(screen.element, network.create).disabled).toBe(false);
      screen.dispose();
    });

    it('says so at the entry too when the player gets no further', async () => {
      const { signedOut } = account.errors;
      const { screen, text } = await forgotten([
        entry,
        async () => ({ ok: false, text: signedOut, signedOut: true }),
      ]);
      await vi.waitFor(() => expect(text()).toContain(signedOut));
      expect(text()).toContain(roomGoneWhileAway);
      screen.dispose();
    });
  });

  describe('after a reload', () => {
    beforeEach(() => {
      vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
        { type: 'reload' } as unknown as PerformanceEntry,
      ]);
      window.sessionStorage.setItem(
        'open-northland.multiplayer',
        JSON.stringify({ relay: 'ws://relay.test/', inRoom: false, byAccount: true }),
      );
    });
    afterEach(() => window.sessionStorage.clear());

    it('comes back without a ticket, and with one once the relay forgot the browser', async () => {
      const first = fakeConnection();
      const second = fakeConnection();
      const { screen, connect } = official([first, second]);
      expect(connect).toHaveBeenLastCalledWith('ws://relay.test/', { nick: OGAR.name, account: OGAR.id });
      first.link({ state: 'closed', reason: 'ticketRequired' });
      await vi.waitFor(() => expect(second.listened()).toBe(true));
      expect(connect).toHaveBeenLastCalledWith('ws://relay.test/', {
        nick: NICK,
        account: OGAR.id,
        ticket: 'entry.ticket',
      });
      second.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
      expect(screen.element.querySelector('.network-entry')).toBeNull();
      screen.dispose();
    });

    it('leaves the hall for the sign-in when the player signs out', async () => {
      const fake = fakeConnection();
      const player = signedIn();
      const { screen, text } = official([fake], { account: () => player });
      fake.relay({ kind: 'welcome', nick: NICK } as ServerMessage);
      expect(text()).not.toContain(network.entry.why);
      await player.signedIn();
      await player.signOut();
      await vi.waitFor(() => expect(text()).toContain(network.entry.why));
      expect(fake.dispose).toHaveBeenCalledOnce();
      screen.dispose();
    });
  });
});
