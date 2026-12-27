// @vitest-environment jsdom

import { dismissBootProgress } from '@open-northland/client-shell/boot/progress';
import { messages } from '@open-northland/i18n';
import { PROTOCOL_VERSION, type RoomView, type ServerMessage } from '@open-northland/net-protocol';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ConnectionEvent } from '../../../src/net/connection.js';

const ROOM_ID = 'room1';
const OWN_REPORT = { content: 'a', map: 'b', client: 'new-build', protocol: PROTOCOL_VERSION };

const fake = vi.hoisted(() => ({
  listener: undefined as ((event: unknown) => void) | undefined,
  dispose: vi.fn(),
  /** Whom the last connection says it is. */
  identity: null as { readonly token: string } | null,
  room: null as unknown,
  ranked: { decided: null } as { decided: { matchId: string } | null },
  /** The session the client holds: none before the relay's `start` reaches this tab. */
  session: { localSeat: 0 } as { localSeat: number } | null,
  /** The page's text as the map load began. */
  textAtMapLoad: null as string | null,
  requestMap: vi.fn(),
  /** This browser lost the room's map, so the load falls back to the relay's copy. */
  mapLost: false,
  delivered: null as string | null,
  /** Neither this browser nor anyone else can provide the room's map. */
  mapGone: false,
  retry: vi.fn(),
  leave: vi.fn(async () => undefined),
}));
vi.mock('../../../src/net/connection.js', () => ({
  NetworkConnection: class {
    readonly url = 'ws://relay.test/';
    constructor(
      _url: string,
      readonly identity: { readonly token: string },
    ) {
      fake.identity = identity;
    }
    readonly client = {
      nick: 'Ania',
      joinRoom: vi.fn(),
      requestMap: fake.requestMap,
      get session() {
        return fake.session;
      },
      get room() {
        return fake.room;
      },
      get ranked() {
        return fake.ranked;
      },
    };
    subscribe(listener: (event: unknown) => void) {
      fake.listener = listener;
      return () => undefined;
    }
    dispose(leave: boolean) {
      fake.dispose(leave);
    }
  },
}));
vi.mock('@open-northland/content/transfer/index', () => ({
  loadRoomMapDocuments: async (_room: unknown, services: { delivered?: () => Promise<string> }) => {
    fake.textAtMapLoad = document.body.textContent;
    if (fake.mapGone) return null;
    if (fake.mapLost) fake.delivered = (await services.delivered?.()) ?? null;
    return { mapId: 'forest' };
  },
}));
vi.mock('@open-northland/content/lobby-identity', () => ({
  loadLobbyCompatibility: async () => OWN_REPORT,
}));
vi.mock('../../../src/entries/relay/network-game.js', () => ({ renderNetworkGame: vi.fn() }));
vi.mock('../../../src/entries/relay/ranked-result.js', () => ({ showRankedResult: vi.fn() }));
vi.mock('../../../src/launch.js', async () => ({
  swapToEntry: (await import('../../support/swap-to-entry.js')).swapToEntry,
}));
// The halt notice's seat is the test's own: giving it up would open a real connection.
vi.mock('../../../src/entries/relay/seat-surrender.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../src/entries/relay/seat-surrender.js')>()),
  keptSeat: () => ({ retry: fake.retry, leave: fake.leave }),
}));

import { goBy, pageIdentity } from '../../../src/entries/relay/identity.js';
import { renderNetworkGame } from '../../../src/entries/relay/network-game.js';
import { renderNetworkReload } from '../../../src/entries/relay/network-reload.js';
import { showRankedResult } from '../../../src/entries/relay/ranked-result.js';
import { swapToEntry } from '../../support/swap-to-entry.js';

/** The session-storage entry holding this room's control groups across a reload. */
const KEPT_VIEW_KEY = `open-northland.relay-view:ws://relay.test/#${ROOM_ID}`;

// Test files share a document: start from an empty one and leave it so.
beforeEach(() => {
  document.body.replaceChildren();
  window.sessionStorage.setItem(KEPT_VIEW_KEY, '{}');
});
afterEach(() => {
  dismissBootProgress();
  document.body.replaceChildren();
  window.sessionStorage.clear();
  fake.dispose.mockClear();
  fake.requestMap.mockClear();
  vi.mocked(renderNetworkGame).mockClear();
  fake.retry.mockClear();
  fake.leave.mockClear();
  swapToEntry.mockClear();
  fake.mapLost = false;
  fake.mapGone = false;
  fake.delivered = null;
  fake.room = null;
  fake.ranked = { decided: null };
  fake.session = { localSeat: 0 };
});

/** A started room whose creator runs another client build than this reloaded tab. */
const STARTED_ROOM = {
  id: ROOM_ID,
  state: 'running',
  creator: 'Bartek',
  settings: { world: { kind: 'map', mapId: 'forest' } },
  members: [
    { nick: 'Bartek', seat: 1, compatibility: { ...OWN_REPORT, client: 'old-build', save: null } },
    { nick: 'Ania', seat: 0, compatibility: null },
  ],
} as unknown as RoomView;

const relay = (message: ServerMessage) =>
  fake.listener?.({ kind: 'message', message } satisfies ConnectionEvent);
const params = () => new URLSearchParams({ relay: 'ws://relay.test/', room: ROOM_ID, network: '1' });

const lostText = () => messages().hud.linkLost.dropped;
const link = (state: 'ok' | 'reconnecting') =>
  fake.listener?.({ kind: 'link', state, atMs: 0 } satisfies ConnectionEvent);

it('shows the loading card at once, and over it that the connection is lost, as long as it is', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  expect(document.querySelectorAll('.boot-card')).toHaveLength(1);
  link('reconnecting');
  link('reconnecting');
  expect(document.body.textContent?.split(lostText())).toHaveLength(2);
  link('ok');
  expect(document.body.textContent).not.toContain(lostText());
  expect(document.querySelectorAll('.boot-card')).toHaveLength(1);
});

it('leads from a lost connection to the menu, and gives neither the seat nor the kept groups up', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  link('reconnecting');
  expect(buttonLabels()).toEqual([messages().hud.returnToMenu]);
  document.querySelector('button')?.click();
  expect(swapToEntry).toHaveBeenCalledOnce();
  expect(document.querySelector('.boot-card')).toBeNull();
  expect(fake.dispose).toHaveBeenCalledExactlyOnceWith(false);
  expect(window.sessionStorage.getItem(KEPT_VIEW_KEY)).not.toBeNull();
});

it('names the differing client build instead of blaming the game files, and keeps the seat', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.room = STARTED_ROOM;
  relay({ kind: 'room', room: STARTED_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(fake.dispose).toHaveBeenCalled());
  expect(fake.dispose).toHaveBeenCalledExactlyOnceWith(false);
  expect(document.body.textContent).toContain(messages().net.compatibilityKinds.client);
  const buttons = [...document.body.querySelectorAll('button')].map((button) => button.textContent);
  expect(buttons).toEqual([messages().networkRelay.retry, messages().networkRelay.leaveGame]);
});

it('comes back as the account the game was entered by', async () => {
  const { token } = await pageIdentity('ws://relay.test/', 'Ania', 'account-a');
  await renderNetworkReload({} as HTMLCanvasElement, params());
  expect(fake.identity).toMatchObject({ token, account: 'account-a' });
});

it('leaves the game to the tab this one was copied from', async () => {
  goBy({ relay: 'ws://relay.test/', account: 'account-a', token: 'token-of-that-tab' });
  const never = { request: async (_name: string, _options: unknown, run: (lock: null) => void) => run(null) };
  vi.stubGlobal('navigator', { ...navigator, languages: navigator.languages, locks: never });
  fake.identity = null;
  await renderNetworkReload({} as HTMLCanvasElement, params());
  vi.unstubAllGlobals();
  expect(fake.identity).toBeNull();
  expect(document.body.textContent).toContain(messages().networkRelay.playedElsewhere);
  expect(buttonLabels()).toEqual([messages().hud.returnToMenu]);
});

it('keeps the seat when the reloaded tab cannot reach the relay any more', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.listener?.({ kind: 'link', state: 'closed', reason: 'malformed', atMs: 0 } satisfies ConnectionEvent);
  expect(fake.dispose).toHaveBeenCalledExactlyOnceWith(false);
});

it('says that leaving a ranked match loses it', async () => {
  const { seatKept, seatKeptRanked } = messages().networkRelay;
  const halted = async (ranked: object) => {
    document.body.replaceChildren();
    await renderNetworkReload({} as HTMLCanvasElement, params());
    fake.room = { ...STARTED_ROOM, ...ranked };
    fake.listener?.({
      kind: 'link',
      state: 'closed',
      reason: 'malformed',
      atMs: 0,
    } satisfies ConnectionEvent);
    return document.body.textContent;
  };
  const said = (text: string) => text.replace('{reason}', '');
  expect(await halted({ ranked: {} })).toContain(said(seatKeptRanked));
  expect(await halted({})).toContain(said(seatKept));
});

const buttonLabels = () => [...document.body.querySelectorAll('button')].map((button) => button.textContent);

it('offers no seat back and forgets the kept groups when a refused rejoin lost the room', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.listener?.({ kind: 'failure', what: 'room', error: new Error('refused') } satisfies ConnectionEvent);
  // The connection's synthetic `left` after the failure finds the reload already closed.
  relay({ kind: 'left' });
  expect(buttonLabels()).toEqual([messages().hud.returnToMenu]);
  expect(document.body.textContent).not.toContain(messages().networkRelay.retry);
  expect(window.sessionStorage.getItem(KEPT_VIEW_KEY)).toBeNull();
});

/** A started room this tab's build and files match. */
const MATCHING_ROOM = {
  ...STARTED_ROOM,
  members: [
    { nick: 'Bartek', seat: 1, compatibility: { ...OWN_REPORT, save: null } },
    { nick: 'Ania', seat: 0, compatibility: null },
  ],
} as unknown as RoomView;
const MAP_TEXT = 'H4sIAAAAAAAAA0tLTQEAQ1ZMCwMAAAA=';

it('asks the relay for the map this browser lost and returns to the game with it', async () => {
  fake.mapLost = true;
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.room = MATCHING_ROOM;
  relay({ kind: 'room', room: MATCHING_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(fake.requestMap).toHaveBeenCalledOnce());
  relay({ kind: 'blob', type: 'map', from: 'Bartek', tick: null, bytes: MAP_TEXT });
  await vi.waitFor(() => expect(renderNetworkGame).toHaveBeenCalledOnce());
  expect(fake.delivered).toBe(MAP_TEXT);
});

it('names the refusal and keeps the seat when the relay cannot serve the map', async () => {
  fake.mapLost = true;
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.room = MATCHING_ROOM;
  relay({ kind: 'room', room: MATCHING_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(fake.requestMap).toHaveBeenCalledOnce());
  relay({ kind: 'rejected', of: 'requestMap', reason: { code: 'mapNotKept' } });
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(messages().networkRelay.reasons.mapNotKept),
  );
  expect(buttonLabels()).toEqual([messages().networkRelay.retry, messages().networkRelay.leaveGame]);
  expect(renderNetworkGame).not.toHaveBeenCalled();
});

it('asks for the map again on the socket that replaced the one the request went out on', async () => {
  fake.mapLost = true;
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.room = MATCHING_ROOM;
  relay({ kind: 'room', room: MATCHING_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(fake.requestMap).toHaveBeenCalledOnce());
  link('reconnecting');
  relay({ kind: 'welcome', nick: 'Ania' } as ServerMessage);
  // The relay put the member back and starts it again; the load under way takes that start.
  relay({ kind: 'room', room: MATCHING_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  expect(fake.requestMap).toHaveBeenCalledTimes(2);
  relay({ kind: 'blob', type: 'map', from: 'Bartek', tick: null, bytes: MAP_TEXT });
  await vi.waitFor(() => expect(renderNetworkGame).toHaveBeenCalledOnce());
});

it('says the room handed the seat over when this tab loaded too long, though the room goes on', async () => {
  fake.mapLost = true;
  await renderNetworkReload({} as HTMLCanvasElement, params());
  fake.room = MATCHING_ROOM;
  relay({ kind: 'room', room: MATCHING_ROOM });
  relay({ kind: 'start' } as ServerMessage);
  await vi.waitFor(() => expect(fake.requestMap).toHaveBeenCalledOnce());
  relay({
    kind: 'kicked',
    player: 0,
    nick: 'Ania',
    mode: 'computer',
    cause: 'loadingTimedOut',
    tick: 0,
  } as ServerMessage);
  relay({ kind: 'left' });
  expect(document.body.textContent).toContain(messages().net.youTimedOut.computer);
  expect(document.body.textContent).not.toContain(messages().net.roomEnded);
  expect(buttonLabels()).toEqual([messages().hud.returnToMenu]);
});

it('shows the result of a ranked match decided while the page was away, over the same link', async () => {
  await renderNetworkReload({} as HTMLCanvasElement, params());
  const told = { kind: 'rankedDecided', winner: 'Bartek', reason: 'absent', matchId: 'm1' } as const;
  fake.ranked = { decided: { matchId: 'm1' } };
  // The room the page comes back to plays something else: that match is an earlier one.
  fake.room = STARTED_ROOM;
  relay(told);
  expect(showRankedResult).not.toHaveBeenCalled();
  fake.room = { ...STARTED_ROOM, ranked: {} };
  relay(told);
  expect(showRankedResult).toHaveBeenCalledOnce();
  expect(fake.dispose).not.toHaveBeenCalled();
});
