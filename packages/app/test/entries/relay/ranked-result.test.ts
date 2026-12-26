// @vitest-environment jsdom
import type { RankedConfigAnswer } from '@open-northland/data';
import { messages } from '@open-northland/i18n';
import type { ServerMessage } from '@open-northland/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rankedResultActions } from '../../../src/entries/relay/ranked-match.js';
import { showRankedResult } from '../../../src/entries/relay/ranked-result.js';
import type { NetworkConnection } from '../../../src/net/connection.js';
import { rankedSession } from '../../hud/ranked/session.js';
import { finishFakeFrame } from '../../support/fake-frames.js';

const mocks = vi.hoisted(() => ({
  returnToHall: vi.fn(async (_connection: unknown, _teardown: (link: 'keep' | 'leave') => void) => undefined),
  season: { name: 'Season 1' },
  config: vi.fn(),
}));
vi.mock('../../../src/net/room-return.js', () => ({ returnToHall: mocks.returnToHall }));
vi.mock('@open-northland/client-shell/boot/menu-backdrop', () => ({ mountMenuBackdrop: vi.fn() }));
vi.mock('@open-northland/content/map-source/index', async (original) => ({
  ...(await original<object>()),
  loadMapSources: async () => [],
}));
vi.mock('@open-northland/client-shell/api/page', () => ({ pageApi: () => ({ client: {} }) }));
vi.mock('@open-northland/client-shell/api/ranked', () => ({
  RankedApi: class {
    config = mocks.config;
  },
}));

const REDRAWN_MS = 1000;
const SEAT_COLOURS = [3, 5];
const { room: ranked } = rankedSession({}, { phase: 'decided' });
const room = {
  id: 'a1',
  settings: { speed: 3 },
  seats: SEAT_COLOURS.map((color, player) => ({ player, color, mode: 'human' })),
  members: [],
  ranked,
};
const told = (...heard: readonly unknown[]) => heard as readonly ServerMessage[];
const DECIDED = told(
  { kind: 'room', room },
  {
    kind: 'rankedStart',
    matchId: 'm1',
    mapId: 'wyspa',
    players: [
      { nick: 'Ania', seat: 0, nation: 1 },
      { nick: 'Bjorn', seat: 1, nation: 2 },
    ],
  },
  { kind: 'rankedDecided', matchId: 'm1', winner: 'Bjorn', reason: 'absent' },
);
const change = (nick: string, before: number, after: number) => ({
  account: `account-${nick}`,
  nick,
  before,
  after,
  bonus: 0,
  place: 1,
  placeBefore: 1,
});
const RATED = told({
  kind: 'rankedResult',
  matchId: 'm1',
  state: 'rated',
  changes: [change('Ania', 1500, 1487), change('Bjorn', 1500, 1514)],
});

/** The connection of Ania, who heard `heard`. */
function connected(heard = DECIDED) {
  const post = vi.fn();
  const client = new RelayClientMirror('Ania', post);
  for (const message of heard) client.apply(message);
  let listen: (event: unknown) => void = () => undefined;
  const dispose = vi.fn();
  const connection = {
    client,
    url: 'ws://relay.test/',
    connected: true,
    linkState: { state: 'ok', atMs: 0 },
    dispose,
    subscribe: (next: typeof listen) => {
      listen = next;
      return () => {
        listen = () => undefined;
      };
    },
  } as unknown as NetworkConnection;
  const hear = (...messages: readonly ServerMessage[]) => {
    for (const message of messages) {
      client.apply(message);
      listen({ kind: 'message', message });
    }
  };
  return { connection, hear, post, dispose };
}

const text = (selector: string) =>
  [...document.querySelectorAll(selector)].map(({ textContent }) => textContent);
const buttonOf = (label: string) => {
  const found = [...document.querySelectorAll('button')].find(({ textContent }) => textContent === label);
  if (found === undefined) throw new Error(`no button "${label}"`);
  return found;
};
const screens = () => document.querySelectorAll('.on-ranked-end').length;
const copy = messages().rankedGame.result;
/** Presses the way out and lets the menu load. */
function leave(link: 'keep' | 'leave'): void {
  buttonOf(copy.toGames).click();
  // The screen stands until the menu is there.
  expect(screens()).toBe(1);
  mocks.returnToHall.mock.calls.at(-1)?.[1](link);
}

beforeEach(() => {
  vi.useFakeTimers();
  mocks.returnToHall.mockClear();
  mocks.config.mockReset();
  mocks.config.mockImplementation(async () => ({
    ok: true,
    value: { season: { ...mocks.season } } as unknown as RankedConfigAnswer,
  }));
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  if (screens() > 0) leave('keep');
  finishFakeFrame();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the result of a ranked match without its world', () => {
  it('says who won, that there are no statistics, and the points once the relay knows them', async () => {
    const { neverRan, notLoaded } = messages().hud.matchSummary;
    const { connection, hear } = connected();
    showRankedResult(connection, false);
    expect(text('.on-result__title')).toEqual([messages().hud.matchLostTitle]);
    expect(text('.on-result-summary__status')).toEqual([neverRan]);
    expect(text('.on-ranked-result__points')).toEqual(['1500', '1500']);
    hear(...RATED);
    await vi.advanceTimersByTimeAsync(REDRAWN_MS);
    expect(text('.on-ranked-result__points')).toEqual(['1487', '1514']);
    expect(text('.on-result__aside')).toEqual([mocks.season.name]);

    leave('keep');
    showRankedResult(connected().connection, true);
    expect(text('.on-result-summary__status')).toEqual([notLoaded]);
  });

  it('offers no replay and no look at the map, and keeps the colours of a room that closes under it', async () => {
    const { connection, hear } = connected();
    showRankedResult(connection, false);
    const labels = text('.on-result__actions .on-button');
    expect(labels).toContain(copy.toGames);
    expect(labels).not.toContain(copy.map);
    expect(labels).not.toContain(messages().ranking.replay.watch);
    const colours = () =>
      [...document.querySelectorAll<HTMLElement>('.on-ranked-result__colour')].map(
        ({ style }) => style.background,
      );
    const before = colours();
    expect(new Set(before).size).toBe(SEAT_COLOURS.length);
    hear({ kind: 'left' }, ...RATED);
    await vi.advanceTimersByTimeAsync(REDRAWN_MS);
    expect([screens(), colours()]).toEqual([1, before]);
  });

  it('talks to the room from the end screen', () => {
    const { connection, post } = connected();
    showRankedResult(connection, false);
    const press = (key: string) =>
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
      );
    press('Enter');
    const line = document.querySelector('input');
    if (line === null) throw new Error('no chat line');
    line.value = 'gg';
    press('Enter');
    expect(post).toHaveBeenCalledWith({ kind: 'lobby', name: 'say', args: ['gg'] });
  });

  it('leaves with its link, or without one that is down', () => {
    for (const [link, left] of [
      ['keep', 0],
      ['leave', 1],
    ] as const) {
      const { connection, dispose } = connected();
      showRankedResult(connection, false);
      leave(link);
      expect([screens(), dispose.mock.calls.length]).toEqual([0, left]);
    }
  });

  it('comes back when the menu does not open', async () => {
    mocks.returnToHall.mockRejectedValueOnce(new Error('offline'));
    showRankedResult(connected().connection, false);
    buttonOf(copy.toGames).click();
    expect(text('.on-result')).toEqual([]);
    await vi.advanceTimersByTimeAsync(0);
    expect(text('.on-result__title')).toEqual([messages().hud.matchLostTitle]);
  });
});

it('names the season a match began in, though another one began before its end', async () => {
  const actions = rankedResultActions(connected([]).connection);
  await vi.advanceTimersByTimeAsync(0);
  mocks.config.mockResolvedValue({ ok: true, value: { season: { name: 'Season 2' } } });
  await vi.advanceTimersByTimeAsync(REDRAWN_MS);
  expect([actions.season(), mocks.config.mock.calls.length]).toEqual(['Season 1', 1]);
});
