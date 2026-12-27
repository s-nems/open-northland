import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
import * as mapLoader from '@open-northland/content/map/loader';
import * as mapsIndex from '@open-northland/content/map/maps-index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import type { RankedSettings } from '@open-northland/data';
import type {
  HallChatLine,
  OnlinePlayer,
  RecentPlayer,
  RemoteRoom,
  RoomSummary,
  RoomView,
  ServerMessage,
} from '@open-northland/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import * as creation from '../../../../src/entries/main-menu/network/creation.js';
import { networkScreen } from '../../../../src/entries/main-menu/network/index.js';
import type { RankedPlay } from '../../../../src/entries/main-menu/network/ranked/play.js';
import { RELAY_REGIONS } from '../../../../src/entries/main-menu/network/server/regions.js';
import type { NetworkScreenServices } from '../../../../src/entries/main-menu/network/services.js';
import type { ConnectionEvent, NetworkConnection, TimedLinkReport } from '../../../../src/net/connection.js';
import { OGAR, ok, playerOver } from '../account/support.js';
import { NICK, room } from './rooms.js';

/** What a relay lets the player in with. */
export interface LetIn {
  readonly relay?: string;
  /** The room of a started game or of a finished match it puts them back into, past the hall. */
  readonly kept?: RoomView;
  readonly rooms?: readonly RoomSummary[];
  readonly remote?: readonly RemoteRoom[];
  readonly online?: readonly OnlinePlayer[];
  readonly chat?: readonly HallChatLine[];
}

/** Lets what waits for an answer that is there go on, on fake timers too. */
export async function settle(): Promise<void> {
  const STEPS = 20;
  for (let step = 0; step < STEPS; step++) await Promise.resolve();
}

/** A server of somebody's own. */
const OWN_SERVER = 'ws://relay.test/';

/** Starts each test of a file on an empty page without a server, and leaves one. */
export function freshPage(): void {
  beforeEach(() => {
    vi.stubGlobal('fetch', async () => {
      throw new Error('no server in this test');
    });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    document.body.replaceChildren();
  });
}

/** A connection the test speaks for as the relay at `url`. */
export function fakeConnection(url = OWN_SERVER) {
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
    setNations: vi.fn(),
    veto: vi.fn(),
  };
  const connection = {
    url,
    connected: true,
    linkState: null as TimedLinkReport | null,
    client,
    subscribe(next: (event: ConnectionEvent) => void) {
      listener = next;
      return () => {
        if (listener === next) listener = undefined;
      };
    },
    dispose: vi.fn(),
  };
  const relay = (message: ServerMessage): void => {
    if (message.kind === 'room') client.room = message.room;
    if (message.kind === 'welcome') {
      connection.connected = true;
      client.welcomed = true;
      client.officialRelay = message.relay ?? null;
    }
    if (message.kind === 'rooms') {
      client.rooms = message.rooms;
      client.remoteRooms = message.remote ?? [];
    }
    if (message.kind === 'presence') {
      client.online = message.online;
      client.recent = message.recent ?? client.recent;
    }
    if (message.kind === 'hallChatHistory') client.hallChat = message.lines;
    if (message.kind === 'hallChat') client.hallChat = [...client.hallChat, message];
    listener?.({ kind: 'message', message });
  };
  /** Lets the player in: the hall comes unasked right after the welcome, or the room they have a seat in. The
   *  screen goes on from there once this has settled. */
  const letIn = async ({ kept, relay: name, rooms = [], remote, online = [], chat = [] }: LetIn = {}) => {
    relay({ kind: 'welcome', nick: NICK, ...(name === undefined ? {} : { relay: name }) } as ServerMessage);
    if (kept !== undefined) relay({ kind: 'room', room: kept });
    else {
      relay({ kind: 'rooms', rooms, ...(remote === undefined ? {} : { remote }) });
      relay({ kind: 'presence', online, recent: [] });
      relay({ kind: 'hallChatHistory', lines: chat, replaces: true });
    }
    await settle();
  };
  const link = (report: Omit<Extract<ConnectionEvent, { kind: 'link' }>, 'kind' | 'atMs'>): void => {
    connection.connected = report.state === 'ok' || report.state === 'quiet';
    if (report.state === 'reconnecting') client.welcomed = false;
    connection.linkState = { ...report, atMs: performance.now() };
    listener?.({ kind: 'link', ...connection.linkState });
  };
  const failure = (what: Extract<ConnectionEvent, { kind: 'failure' }>['what'], error: unknown): void =>
    listener?.({ kind: 'failure', what, error });
  return {
    connection: connection as unknown as NetworkConnection,
    listened: () => listener !== undefined,
    client,
    relay,
    letIn,
    link,
    failure,
    dispose: connection.dispose,
  };
}

export type FakeConnection = ReturnType<typeof fakeConnection>;
/** The screen has come to the relay of `fake`. */
export const reached = (fake: FakeConnection): Promise<void> =>
  vi.waitFor(() => expect(fake.listened()).toBe(true));

/** An accounts server that says of ranked games what `play` does, a moment after it is asked. */
export const answering =
  (play: RankedPlay): NetworkScreenServices['ranked'] =>
  (_relay, onChanged) => {
    queueMicrotask(onChanged);
    return play;
  };
/** An accounts server that offers ranked games under `settings`. */
export const offering = (settings: RankedSettings): NetworkScreenServices['ranked'] =>
  answering({
    ...NO_RANKED,
    status: () => 'open',
    config: { open: true, season: null, settings, relays: RELAYS },
    relays: RELAYS,
  });
const addressOf = (region: string): string => RELAY_REGIONS.find(({ id }) => id === region)?.url ?? '';
/** Two of the regions the build knows from the start, which only fakes answer for here. */
export const EU = addressOf('eu');
export const NA = addressOf('na');
/** The official relays as the accounts server lists them. */
export const RELAYS = [
  { id: 'eu', url: EU },
  { id: 'na', url: NA },
];

/** `room` as a relay tells of it that is not its own. */
export const roomIn = (relay: 'eu' | 'na', room: RoomSummary): RemoteRoom => ({
  relay,
  url: `${relay === 'eu' ? EU : NA}/`,
  room,
});

/** Every region answers with its ping in `table`. */
export const pings =
  (table: Readonly<Record<string, number | null>>): NetworkScreenServices['ping'] =>
  async (url) =>
    table[url] ?? null;
export const NEAR_AMERICA = pings({ [EU]: 120, [NA]: 40 });
export const NEAR_EUROPE = pings({ [EU]: 40, [NA]: 120 });
export const NO_RANKED: RankedPlay = {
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
  placeOf: () => null,
  desk: { match: async () => null, report: () => ({ open: () => undefined, close: () => undefined }) },
  show: () => undefined,
  heardShut: () => undefined,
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
export const assetsWith = (own: Partial<typeof FAKE_ASSETS>) =>
  (() => ({ ...FAKE_ASSETS, ...own })) as unknown as NetworkScreenServices['assets'];
const fakeAssets = assetsWith({});

export const signedIn = () =>
  playerOver({ '/v1/auth/me': () => ok({ account: OGAR }), '/v1/auth/logout': () => ok() }, null, OGAR)
    .account;

/** Connects to `fakes` in their order. */
export function connecting(...fakes: FakeConnection[]) {
  return vi.fn<NetworkScreenServices['connect']>(() => {
    const next = fakes.shift();
    if (next === undefined) throw new Error('one connection too many');
    return next.connection;
  });
}

/** What the screens of a test ring with. */
export const cue = vi.fn();

/** The multiplayer screen over `services`, opened by a link to the server at `address`, null for none. */
export function openScreen(
  services: Partial<NetworkScreenServices>,
  address: string | null = OWN_SERVER,
): ReturnType<typeof networkScreen> {
  const connect = services.connect ?? (() => fakeConnection().connection);
  const screen = networkScreen(
    vi.fn(),
    vi.fn(),
    new URLSearchParams(address === null ? {} : { relay: address }),
    { cue } as unknown as Parameters<typeof networkScreen>[3],
    'games',
    {
      account: signedIn,
      connect,
      connectByNick: (url, nick) => connect(url, { nick, account: null }) as NetworkConnection,
      assets: fakeAssets,
      startGame: vi.fn(),
      ping: async () => null,
      entryTicket: async () => ({ ok: true, account: OGAR.id, nick: NICK, ticket: 'entry.ticket' }),
      ticket: async () => ({ ok: false, text: 'no ticket in this test' }),
      ranked: answering(NO_RANKED),
      ...services,
    },
  );
  document.body.append(screen.element);
  return screen;
}

/** The screen of a player signed in, which connects to `fakes` in their order; America is the nearest. */
export function lobby(fakes: readonly FakeConnection[], services: Partial<NetworkScreenServices> = {}) {
  patchStoredSettings({ netCustomRelayUrl: null });
  const connect = connecting(...fakes);
  const entryTicket = vi.fn<NetworkScreenServices['entryTicket']>(async () => ({
    ok: true,
    account: OGAR.id,
    nick: NICK,
    ticket: 'entry.ticket',
  }));
  const screen = openScreen(
    { connect, entryTicket, ping: NEAR_AMERICA, ranked: offering(POOL), ...services },
    null,
  );
  return {
    screen,
    connect,
    entryTicket,
    text: () => screen.element.textContent ?? '',
    urls: () => connect.mock.calls.map(([url]) => url),
  };
}

/** The field of whoever comes by a nick. A player with an account comes in by themselves. */
export const nickField = (screen: ReturnType<typeof networkScreen>): HTMLInputElement | null =>
  screen.element.querySelector('input[autocomplete="nickname"]');

/** Leaves for the server by a nick, once that is asked for. */
export async function enterByNick(screen: ReturnType<typeof networkScreen>): Promise<void> {
  const nick = await vi.waitFor(() => {
    const found = nickField(screen);
    if (found === null) throw new Error('no way in by a nick yet');
    return found;
  });
  nick.value = NICK;
  nick.form?.requestSubmit();
}

/** The multiplayer screen connected through `fake` and welcomed by the relay. */
export async function connectedScreen(
  fake: FakeConnection,
  startGame: NetworkScreenServices['startGame'],
  services: Partial<NetworkScreenServices> = {},
): Promise<ReturnType<typeof networkScreen>> {
  const screen = openScreen({ connect: () => fake.connection, startGame, ...services }, fake.connection.url);
  if (fake.connection.url === OWN_SERVER) await enterByNick(screen);
  await reached(fake);
  await fake.letIn();
  return screen;
}

/** One playable map, which a new room opens on. */
export function offerForest(): void {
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
}

export const POOL: RankedSettings = {
  closesAt: null,
  vetoes: 1,
  peaceMinutes: 60,
  speeds: [3, 2],
  nations: [1, 2, 3],
  pool: ['forest', 'meadow', 'island'].map((map) => ({ map, pairs: [[0, 1]] })),
};
export const button = (within: ParentNode, label: string): HTMLButtonElement => {
  const found = [...within.querySelectorAll('button')].find((each) => each.textContent === label);
  if (found === undefined) throw new Error(`no button "${label}"`);
  return found;
};
