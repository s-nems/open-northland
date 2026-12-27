import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
import * as mapLoader from '@open-northland/content/map/loader';
import * as mapsIndex from '@open-northland/content/map/maps-index';
import type { MapSelectItem } from '@open-northland/content/map-source/listing';
import type { VerifiedMapDocuments } from '@open-northland/content/transfer/index';
import type { RankedSettings } from '@open-northland/data';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import {
  type HallChatLine,
  type OnlinePlayer,
  PROTOCOL_VERSION,
  type RankedPhase,
  type RecentPlayer,
  type RemoteRoom,
  type RoomSummary,
  type RoomView,
  type ServerMessage,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { expect, vi } from 'vitest';
import * as creation from '../../../../src/entries/main-menu/network/creation.js';
import { networkScreen } from '../../../../src/entries/main-menu/network/index.js';
import type { RankedPlay } from '../../../../src/entries/main-menu/network/ranked/play.js';
import { RELAY_REGIONS } from '../../../../src/entries/main-menu/network/server/regions.js';
import type { NetworkScreenServices } from '../../../../src/entries/main-menu/network/services.js';
import type { ConnectionEvent, NetworkConnection, TimedLinkReport } from '../../../../src/net/connection.js';
import { OGAR, ok, playerOver } from '../account/support.js';

export const NICK = 'Astrid';

export function room(state: RoomView['state']): RoomView {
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

/** A ranked room that waits for nobody yet known. */
export const duel = (phase: RankedPhase): RoomView => ({
  ...room(phase === 'open' ? 'lobby' : 'running'),
  ranked: {
    phase,
    choice: { kind: 'veto' },
    rulesRevision: 0,
    mapId: null,
    mapPool: ['forest'],
    speeds: [3],
    nationPool: [1],
    vetoes: 0,
    players: [],
    stakes: null,
    setback: null,
  },
});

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
export function connecting(...fakes: ReturnType<typeof fakeConnection>[]) {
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
export function lobby(
  fakes: readonly ReturnType<typeof fakeConnection>[],
  services: Partial<NetworkScreenServices> = {},
) {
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

/** Leaves for the server: by the nick where the entry asks for one, else by the account. */
export async function enter(screen: ReturnType<typeof networkScreen>): Promise<void> {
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
export async function connectedScreen(
  fake: ReturnType<typeof fakeConnection>,
  startGame: NetworkScreenServices['startGame'],
  services: Partial<NetworkScreenServices> = {},
): Promise<ReturnType<typeof networkScreen>> {
  const screen = openScreen({ connect: () => fake.connection, startGame, ...services }, fake.connection.url);
  await enter(screen);
  await vi.waitFor(() => expect(fake.listened()).toBe(true));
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
export const rankedRoom = (id: string, more: Partial<RoomSummary> = {}): RoomSummary => ({
  id,
  name: 'Duel',
  state: 'lobby',
  members: ['Bjorn'],
  seats: 2,
  world: { kind: 'map', mapId: UNDRAWN_MAP_ID },
  locked: false,
  playedMs: null,
  ranked: { choice: { kind: 'veto' }, speed: 2, rating: 1523, account: 'b' },
  ...more,
});
