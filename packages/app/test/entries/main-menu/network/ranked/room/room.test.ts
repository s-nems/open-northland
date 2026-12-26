// @vitest-environment jsdom

import { patchStoredSettings, readStoredSettings } from '@open-northland/client-shell/settings/store';
import { formatMessage, messages, tribeName } from '@open-northland/i18n';
import { NO_RULE_OVERRIDES } from '@open-northland/lockstep';
import type { RankedSession } from '@open-northland/net-client';
import {
  PROTOCOL_VERSION,
  type RankedPlayerView,
  type RankedRoomView,
  type RoomView,
  UNDRAWN_MAP_ID,
} from '@open-northland/net-protocol';
import { RelayClientMirror } from '@open-northland/world/session/worker/net-worker-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  mountRankedRoom,
  type RankedRoomDeps,
} from '../../../../../../src/entries/main-menu/network/ranked/room/index.js';
import type { RoomNews } from '../../../../../../src/entries/main-menu/network/ranked/room/news.js';
import type { RoomScreen } from '../../../../../../src/entries/main-menu/network/room/types.js';
import { finishFakeFrame } from '../../../../../support/fake-frames.js';

const NO_RANKED_SESSION = new RelayClientMirror('Astrid', () => undefined).ranked;
const POOL = ['forest', 'meadow', 'island'];
const copy = messages().networkRanked;
const ordinary = messages().networkRoom;
const game = messages().rankedGame;

const player = (name: string, more: Partial<RankedPlayerView> = {}): RankedPlayerView => ({
  account: name.toLowerCase(),
  name,
  nick: name,
  rating: 1523,
  games: 19,
  won: 12,
  lost: 7,
  inside: true,
  gaveUp: false,
  ready: false,
  pausesLeft: 3,
  awayLeftMs: 0,
  ...more,
});
const ASTRID = player('Astrid', { nations: [1], struck: [] });
const BJORN = player('Bjorn');

const NO_NEWS: RoomNews = {
  season: null,
  share: 1,
  placeOf: () => null,
  follow: () => undefined,
  dispose: () => undefined,
};

let screens: RoomScreen[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  patchStoredSettings({ rankedNation: null, rankedNationDraw: false, rankedNations: [], rankedStrikes: [] });
});
afterEach(() => {
  for (const screen of screens) screen.dispose();
  screens = [];
  document.body.replaceChildren();
  finishFakeFrame();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Astrid's screen of a room, `show` being what the relay says about it next. */
function mount(more: Partial<RankedRoomDeps> = {}) {
  let session: RankedSession = NO_RANKED_SESSION;
  const client = {
    nick: 'Astrid',
    get ranked(): RankedSession {
      return session;
    },
    say: vi.fn(),
    setReady: vi.fn(),
    setNations: vi.fn(),
    setRankedRules: vi.fn(),
    veto: vi.fn(),
  };
  const deps = {
    client,
    regionLine: () => 'Region: Europe',
    mapItem: () => null,
    mapTitle: (mapId: string) => mapId.toUpperCase(),
    peaceMinutes: () => 60,
    openProfile: vi.fn(),
    onLeave: vi.fn(),
    onReturn: null,
    onRetryCompatibility: vi.fn(),
    onAttention: vi.fn(),
    news: () => NO_NEWS,
    ...more,
  } satisfies RankedRoomDeps;
  const screen = mountRankedRoom(deps);
  screens.push(screen);
  document.body.append(screen.element);
  const show = (
    view: Partial<RankedRoomView>,
    players: readonly RankedPlayerView[] = [ASTRID, BJORN],
    match: Partial<RankedSession> = {},
    speed = 3,
    mapRevision = 0,
    connected = true,
  ): void => {
    const ranked: RankedRoomView = {
      phase: 'open',
      choice: { kind: 'veto' },
      rulesRevision: 0,
      mapId: null,
      mapPool: POOL,
      speeds: [3, 2],
      nationPool: [1, 2, 3],
      vetoes: 1,
      players,
      stakes: null,
      setback: null,
      ...view,
    };
    session = {
      ...NO_RANKED_SESSION,
      room: ranked,
      self: players.find(({ nick }) => nick === 'Astrid') ?? null,
      opponent: players.find(({ nick }) => nick !== 'Astrid') ?? null,
      ...match,
    };
    screen.update(roomOf(ranked, speed, mapRevision), connected);
  };
  const offline = (players?: readonly RankedPlayerView[]): void => show({}, players, {}, 3, 0, false);
  return { screen, client, deps, show, offline, element: screen.element };
}

function failed(): never {
  throw new Error('no room was shown');
}

function roomOf(ranked: RankedRoomView, speed = 3, mapRevision = 0): RoomView {
  return {
    id: 'r1',
    creator: ranked.players[0]?.nick ?? '',
    mapRevision,
    locked: false,
    state: 'lobby',
    settings: {
      name: 'Duel',
      world: { kind: 'map', mapId: ranked.mapId ?? UNDRAWN_MAP_ID },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed,
    },
    seats: [],
    members: ranked.players.map(({ nick }) => ({
      nick,
      seat: null,
      connected: true,
      compatibility: {
        content: 'a',
        map: ranked.mapId === null ? null : 'b',
        client: 'test',
        version: 'dev',
        protocol: PROTOCOL_VERSION,
      },
      load: null,
      loading: null,
      roundTripMs: null,
      delayTicks: null,
      behindTicks: 0,
    })),
    ranked,
  };
}

const visible = (root: ParentNode, selector: string): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(selector)].filter((each) => each.closest('[hidden]') === null);
function button(root: ParentNode, label: string): HTMLButtonElement {
  const found = visible(root, 'button').find((each) => each.textContent === label);
  if (!(found instanceof HTMLButtonElement)) throw new Error(`no button "${label}"`);
  return found;
}
const shown = (root: ParentNode): string =>
  visible(root, 'p, h1, h3, strong, span, b, bdi, li')
    .filter((each) => each.childElementCount === 0)
    .map((each) => each.textContent)
    .join('\n');

const tile = (element: ParentNode, title: string): HTMLButtonElement => button(element, title);
const nationTiles = (element: ParentNode): HTMLLabelElement[] => [
  ...element.querySelectorAll<HTMLLabelElement>('.network-nations__nation'),
];
/** The name alone: an emblem stands before it. */
const nationNames = (tiles: readonly HTMLLabelElement[]): (string | null | undefined)[] =>
  tiles.map((each) => each.lastElementChild?.textContent);
function nation(element: ParentNode, tribe: number): HTMLLabelElement {
  const tiles = nationTiles(element);
  return tiles[nationNames(tiles).indexOf(tribeName(tribe))] ?? failed();
}
const chosenNations = (element: ParentNode): (string | null | undefined)[] =>
  nationNames(nationTiles(element).filter((each) => each.control?.matches(':checked')));
const drawSwitch = (element: ParentNode): HTMLButtonElement =>
  element.querySelector<HTMLButtonElement>('.network-nations [role="switch"]') ?? failed();
/** The room's last line, which says what is next. */
const bar = (element: ParentNode): string => element.querySelector('.network-bar__title')?.textContent ?? '';
const said = (template: string, nick: string): string =>
  formatMessage(template, { nick: `\u2068${nick}\u2069` });

describe('an open ranked room', () => {
  it('cannot be readied alone, and says who came and who left', () => {
    const { element, show, deps } = mount();
    show({}, [ASTRID]);
    expect(shown(element)).toContain(copy.room.waiting);
    expect(button(element, ordinary.becomeReady).disabled).toBe(true);
    show({});
    expect(button(element, ordinary.becomeReady).disabled).toBe(false);
    show({}, [ASTRID]);
    const log = element.querySelector('.network-room__chat-log')?.textContent ?? '';
    expect(log).toContain(messages().networkRanked.room.joins.replace('{nick}', '\u2068Bjorn\u2069'));
    expect(log).toContain(messages().networkRanked.room.leaves.replace('{nick}', '\u2068Bjorn\u2069'));
    expect(deps.onAttention).toHaveBeenCalledTimes(2);
  });

  it('says what it waits for next: an opponent, the own readiness, then the other one', () => {
    const { element, show } = mount();
    show({}, [ASTRID]);
    expect(bar(element)).toBe(copy.room.setUp);
    show({});
    expect(bar(element)).toBe(copy.room.readyHint);
    expect(shown(element)).toContain(copy.room.gameNext);
    show({}, [ASTRID, { ...BJORN, ready: true }]);
    expect(bar(element)).toBe(said(copy.room.awaited, 'Bjorn'));
    show({ choice: { kind: 'map', mapId: 'island' }, mapId: 'island' }, [{ ...ASTRID, ready: true }, BJORN]);
    expect(bar(element)).toBe(said(copy.room.waitingReady, 'Bjorn'));
    show({}, [ASTRID]);
    expect(bar(element)).toBe(said(copy.room.leaves, 'Bjorn'));
  });

  it('tells of the opponent the points, the place and the record, and no nation', () => {
    const { element, show, deps } = mount({
      news: () => ({ ...NO_NEWS, placeOf: (account) => (account === 'bjorn' ? 4 : null) }),
    });
    show({ stakes: { astrid: { win: 0, loss: 9 }, bjorn: { win: 12, loss: 14 } } });
    const card = element.querySelectorAll('.network-duel__side')[1];
    if (card === undefined) throw new Error('no opponent');
    const facts = shown(card);
    for (const fact of ['1523', '12-7', formatMessage(copy.own.place, { place: 4 })])
      expect(facts).toContain(fact);
    for (const nation of [1, 2, 3]) expect(card.textContent).not.toContain(tribeName(nation));
    // The stake is the reader's own, and a win that rounds to nothing is no "+0".
    expect(element.querySelector('.network-duel__amounts')?.textContent).toBe('<1 / \u22129');
    card.querySelector('button')?.click();
    expect(deps.openProfile).toHaveBeenCalledExactlyOnceWith('bjorn');
  });

  it('plays the one nation that is clicked, or draws from several with the switch on', () => {
    const { element, show, client } = mount();
    const roles = () => [
      element.querySelector('.network-nations__list')?.role,
      ...new Set(nationTiles(element).map((each) => (each.control as HTMLInputElement).type)),
    ];
    const tell = (nations: readonly number[]) => {
      expect(client.setNations).toHaveBeenLastCalledWith(nations);
      show({}, [{ ...ASTRID, nations }, BJORN]);
      expect(chosenNations(element)).toEqual(nations.map((each) => tribeName(each)));
    };
    show({});
    expect(client.setNations).not.toHaveBeenCalled();
    nation(element, 2).click();
    tell([2]);
    expect(roles()).toEqual(['radiogroup', 'radio']);
    drawSwitch(element).click();
    tell([1, 2, 3]);
    expect(roles()).toEqual(['group', 'checkbox']);
    nation(element, 1).click();
    tell([2, 3]);
    nation(element, 2).click();
    tell([3]);
    // One always stays.
    nation(element, 3).click();
    tell([3]);
    expect(client.setNations).toHaveBeenCalledTimes(4);
    drawSwitch(element).click();
    tell([2]);
    drawSwitch(element).click();
    tell([3]);
  });

  it('tells a new room once of the nations last chosen, or of the first one before any was', () => {
    const everyone = { ...ASTRID, nations: [1, 2, 3] };
    const told = (kept: Parameters<typeof patchStoredSettings>[0], view: Partial<RankedRoomView> = {}) => {
      patchStoredSettings(kept);
      const { client, show } = mount();
      show(view, [everyone]);
      show(view, [everyone, BJORN]);
      return client.setNations.mock.calls;
    };
    expect(told({})).toEqual([[[1]]]);
    expect(told({ rankedNation: 2, rankedNations: [2, 3] })).toEqual([[[2]]]);
    expect(told({ rankedNationDraw: true })).toEqual([[[2, 3]]]);
    expect(told({ rankedNations: [3, 7] })).toEqual([[[3]]]);
    // None of them is in the pool.
    expect(told({ rankedNations: [7] })).toEqual([]);
    expect(told({ rankedNation: 7, rankedNationDraw: false })).toEqual([[[1]]]);
    expect(told({ rankedNation: 2 }, { phase: 'playing', mapId: 'island' })).toEqual([]);
  });

  it('brings the chosen nation again after a lost link and to another pool, and keeps it in mind', () => {
    const { element, offline, show, client } = mount();
    show({});
    nation(element, 2).click();
    offline();
    expect(chosenNations(element)).toEqual([tribeName(2)]);
    show({});
    expect(client.setNations.mock.calls).toEqual([[[2]], [[2]]]);
    show({}, [{ ...ASTRID, nations: [2] }, BJORN]);
    const smaller = { nationPool: [1, 3] };
    show(smaller, [{ ...ASTRID, nations: [1, 3] }, BJORN]);
    expect(client.setNations).toHaveBeenLastCalledWith([1]);
    show(smaller, [{ ...ASTRID, nations: [1] }, BJORN]);
    expect(chosenNations(element)).toEqual([tribeName(1)]);
    expect(client.setNations).toHaveBeenCalledTimes(3);
    expect(readStoredSettings().rankedNation).toBe(2);
  });

  it('lets its creator alone change the map and the speed, each going out by itself', () => {
    const { element, show, client } = mount();
    show({});
    button(element, copy.room.picked).click();
    const first = { kind: 'map', mapId: 'forest' } as const;
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice: first });
    // The room is drawn again for something else before the relay has answered.
    show({ stakes: { astrid: { win: 5, loss: 5 }, bjorn: { win: 5, loss: 5 } } });
    button(element, '×2').click();
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ speed: 2 });
    show({ choice: first, mapId: 'forest' }, undefined, {}, 2);
    tile(element, 'FOREST').click();
    expect(client.setRankedRules).toHaveBeenCalledTimes(2);
    tile(element, 'MEADOW').click();
    const choice = { kind: 'map', mapId: 'meadow' } as const;
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice });
    show({ choice, mapId: 'meadow' });
    button(element, copy.room.byVeto).click();
    show({});
    button(element, copy.room.picked).click();
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice });
  });

  it('tells a guest who decides, and lets them change neither the map nor the speed', () => {
    const { element, show } = mount();
    const choice = { kind: 'map', mapId: 'meadow' } as const;
    show({ choice, mapId: 'meadow' }, [BJORN, ASTRID]);
    expect(shown(element)).toContain(said(copy.room.rulesByHost, 'Bjorn'));
    expect(shown(element)).toContain('×3');
    for (const map of ['FOREST', 'MEADOW', 'ISLAND']) expect(tile(element, map).disabled).toBe(true);
    expect(tile(element, 'MEADOW').getAttribute('aria-pressed')).toBe('true');
    for (const label of ['×2', copy.room.byVeto, copy.room.picked])
      expect(() => button(element, label)).toThrow();
  });

  it('says why a readiness is gone, until the player is ready again', () => {
    const { element, show, deps } = mount();
    const ready = { ...ASTRID, ready: true };
    const choice = { kind: 'map', mapId: 'meadow' } as const;
    show({}, [BJORN, ready]);
    show({ choice, mapId: 'meadow' }, [BJORN, ASTRID]);
    expect(bar(element)).toBe(said(copy.room.mapChanged, 'Bjorn'));
    expect(deps.onAttention).toHaveBeenCalledOnce();
    show({ choice, mapId: 'meadow' }, [BJORN, ready]);
    show({ choice, mapId: 'meadow' }, [BJORN, ASTRID]);
    expect(bar(element)).toBe(copy.room.readyHint);
    show({ choice, mapId: 'meadow' }, [BJORN, ASTRID], {}, 2);
    expect(bar(element)).toBe(copy.room.readyHint);
    const own = mount();
    own.show({}, [ASTRID, { ...BJORN, ready: true }]);
    own.show({}, [ASTRID, BJORN], {}, 2);
    expect(bar(own.element)).toBe(copy.room.bothAgain);
    own.show({}, [ASTRID, { ...BJORN, ready: true }], {}, 2);
    expect(bar(own.element)).toBe(said(copy.room.awaited, 'Bjorn'));
  });

  it('names the rules a readiness is for, and says what changed when they moved on before it arrived', () => {
    const { element, show, client, deps } = mount();
    show({ rulesRevision: 4 }, [BJORN, ASTRID]);
    button(element, ordinary.becomeReady).click();
    expect(client.setReady).toHaveBeenLastCalledWith(true, 4);
    show({ rulesRevision: 5 }, [BJORN, ASTRID], {}, 2);
    expect(bar(element)).toBe(said(copy.room.speedChanged, 'Bjorn'));
    expect(shown(element)).toContain(copy.room.readyAgain);
    expect(deps.onAttention).toHaveBeenCalledOnce();
    button(element, ordinary.becomeReady).click();
    expect(client.setReady).toHaveBeenLastCalledWith(true, 5);
    show({ rulesRevision: 5 }, [BJORN, { ...ASTRID, ready: true }], {}, 2);
    expect(bar(element)).toBe(said(copy.room.waitingReady, 'Bjorn'));
    button(element, ordinary.withdrawReady).click();
    expect(client.setReady).toHaveBeenLastCalledWith(false);
  });

  it('says a readiness once, however often it is clicked, and again once it was refused or lost', () => {
    const { element, screen, show, client, offline } = mount();
    const readyClicks = (label: string, detail: number) =>
      button(element, label).dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
    show({});
    readyClicks(ordinary.becomeReady, 1);
    readyClicks(ordinary.becomeReady, 1);
    expect(client.setReady).toHaveBeenCalledTimes(1);
    // The relay is faster than the second click of a double one.
    show({}, [{ ...ASTRID, ready: true }, BJORN]);
    readyClicks(ordinary.withdrawReady, 2);
    expect(client.setReady).toHaveBeenCalledTimes(1);
    show({}, [ASTRID, BJORN]);
    for (const undone of [() => screen.rejected('setReady'), offline]) {
      readyClicks(ordinary.becomeReady, 1);
      const asked = client.setReady.mock.calls.length;
      undone();
      show({});
      readyClicks(ordinary.becomeReady, 1);
      expect(client.setReady).toHaveBeenCalledTimes(asked + 1);
      show({}, [{ ...ASTRID, ready: true }, BJORN]);
      show({}, [ASTRID, BJORN]);
    }
  });

  it.each([
    ['speed', { speeds: [2] }, 2],
    [
      'pool, without the chosen map',
      { mapPool: ['forest', 'island'], choice: { kind: 'veto' }, mapId: null },
      3,
    ],
    ['nations', { nationPool: [1, 2] }, 3],
    ['vetoes', { vetoes: 0 }, 3],
  ] as const)('puts a change of the %s that the ranked games brought down to nobody', (_, other, speed) => {
    const chosen = { choice: { kind: 'map', mapId: 'meadow' }, mapId: 'meadow' } as const;
    const ready = { ...ASTRID, ready: true };
    // Whoever made the room.
    for (const players of [
      [ready, BJORN],
      [BJORN, ready],
    ]) {
      const { element, show, deps } = mount();
      show(chosen, players);
      show(
        { ...chosen, ...other },
        players.map((each) => ({ ...each, ready: false })),
        {},
        speed,
        1,
      );
      expect(bar(element)).toBe(copy.room.settingsChanged);
      expect(shown(element)).toContain(copy.room.readyAgain);
      expect(deps.onAttention).toHaveBeenCalledOnce();

      const idle = mount();
      const waiting = players.map((each) => ({ ...each, ready: false }));
      idle.show(chosen, waiting);
      idle.show({ ...chosen, ...other }, waiting, {}, speed, 1);
      expect(bar(idle.element)).toBe(copy.room.settingsChanged);
      expect(shown(idle.element)).not.toContain(copy.room.readyAgain);
      const awaited = waiting.map((each) => ({ ...each, ready: each.nick === 'Bjorn' }));
      idle.show({ ...chosen, ...other }, awaited, {}, speed, 1);
      expect(bar(idle.element)).toBe(said(copy.room.awaited, 'Bjorn'));
    }
  });

  it('goes on from the last click where the next one is faster than the relay', () => {
    const { element, screen, show, client } = mount();
    const forest = { choice: { kind: 'map', mapId: 'forest' }, mapId: 'forest' } as const;
    show(forest);
    nation(element, 2).click();
    nation(element, 3).click();
    expect(client.setNations.mock.calls).toEqual([[[2]], [[3]]]);
    tile(element, 'MEADOW').click();
    tile(element, 'FOREST').click();
    expect(client.setRankedRules).toHaveBeenCalledTimes(2);
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice: forest.choice });
    // The answer to the first click of each comes after the second.
    show({ choice: { kind: 'map', mapId: 'meadow' }, mapId: 'meadow' }, [{ ...ASTRID, nations: [2] }, BJORN]);
    const pressed = () =>
      visible(element, '[aria-pressed="true"]').map((each) => each.lastChild?.textContent);
    expect(pressed()).toContain('FOREST');
    expect(chosenNations(element)).toEqual([tribeName(3)]);
    screen.rejected('setNations');
    screen.rejected('setRankedRules');
    expect(pressed()).toContain('MEADOW');
    expect(chosenNations(element)).toEqual([tribeName(2)]);
  });

  it('says who lacks the map once that is known, and no longer that files are being checked', () => {
    const { element, screen, show, client } = mount();
    show({ choice: { kind: 'map', mapId: 'island' }, mapId: 'island' });
    const room = roomOf(client.ranked.room ?? failed());
    const without = (each: RoomView['members'][number]) =>
      each.nick === 'Bjorn' && each.compatibility !== null
        ? { ...each, compatibility: { ...each.compatibility, map: null } }
        : each;
    screen.update({ ...room, members: room.members.map(without) }, true);
    expect(shown(element)).toContain(formatMessage(copy.room.noMapOther, { nick: '\u2068Bjorn\u2069' }));
    expect(shown(element)).toContain(copy.room.gamesDiffer);
    expect(shown(element)).not.toContain(ordinary.checkFiles);
    expect(button(element, ordinary.becomeReady).disabled).toBe(true);
  });

  it('says that a new season began, and why the stake is small', () => {
    const follow = vi.fn();
    let heard: Pick<RoomNews, 'season' | 'share'> = NO_NEWS;
    let tell = (): void => undefined;
    const { element, show } = mount({
      news: (onChanged) => {
        tell = onChanged;
        return {
          follow,
          dispose: () => undefined,
          get season() {
            return heard.season;
          },
          get share() {
            return heard.share;
          },
          placeOf: () => null,
        };
      },
    });
    const stakes = { astrid: { win: 5, loss: 5 }, bjorn: { win: 5, loss: 5 } };
    const small = formatMessage(copy.room.repeated, { percent: '50%' });
    const season = formatMessage(copy.room.newSeason, { season: '\u2068Winter\u2069' });
    show({ stakes });
    expect(follow).toHaveBeenLastCalledWith({ self: 'astrid', opponent: 'bjorn' });
    expect(shown(element)).not.toContain(small);
    heard = { season: 'Winter', share: 0.5 };
    tell();
    expect(shown(element)).toContain(season);
    expect(shown(element)).toContain(small);
    show({ stakes, phase: 'setup', mapId: 'island' });
    expect(follow).toHaveBeenLastCalledWith(null);
    expect(shown(element)).not.toContain(season);
  });

  it('promises the bonus before each of the season’s first games, and not after them', () => {
    const { element, show } = mount();
    const bonus = formatMessage(copy.room.bonus, { points: '+50', game: 5, games: 5 });
    show({}, [{ ...ASTRID, games: 4 }, BJORN]);
    expect(shown(element)).toContain(bonus);
    show({}, [{ ...ASTRID, games: 5 }, BJORN]);
    expect(shown(element)).not.toContain('+50');
  });

  it('says in one sentence why the match did not start', () => {
    const { element, show } = mount();
    show({ setback: { code: 'setupDiffers' } });
    expect(shown(element)).toContain(
      formatMessage(copy.room.setback, { reason: messages().networkRelay.reasons.setupDiffers }),
    );
  });
});

describe('the strikes', () => {
  const struck = (element: ParentNode) =>
    POOL.map((mapId) => mapId.toUpperCase()).filter(
      (title) => tile(element, title).getAttribute('aria-pressed') === 'true',
    );
  const counted = (count: number, most: number) => formatMessage(copy.room.strike, { count, most });
  const striking = (...maps: string[]) => [{ ...ASTRID, struck: maps }, BJORN];

  it('are clicks on the tiles, for the creator and the guest alike, up to the limit', () => {
    for (const creatorFirst of [true, false]) {
      patchStoredSettings({ rankedStrikes: [] });
      const { element, show, client } = mount();
      const room = (...maps: string[]) =>
        show({}, creatorFirst ? striking(...maps) : striking(...maps).reverse());
      room();
      expect(shown(element)).toContain(counted(0, 1));
      tile(element, 'FOREST').click();
      expect(client.veto).toHaveBeenLastCalledWith(['forest']);
      expect(shown(element)).toContain(counted(1, 1));
      room('forest');
      expect(tile(element, 'MEADOW').disabled).toBe(true);
      tile(element, 'FOREST').click();
      expect(client.veto).toHaveBeenLastCalledWith([]);
      room();
      tile(element, 'MEADOW').click();
      expect(struck(element)).toEqual(['MEADOW']);
      expect(client.setRankedRules).not.toHaveBeenCalled();
    }
  });

  it('go on from the last click where the next one is faster than the relay, and back when refused', () => {
    const { element, screen, show, client } = mount();
    show({ vetoes: 2 });
    tile(element, 'FOREST').click();
    tile(element, 'ISLAND').click();
    expect(client.veto.mock.calls).toEqual([[['forest']], [['forest', 'island']]]);
    show({ vetoes: 2 }, striking('forest'));
    expect(struck(element)).toEqual(['FOREST', 'ISLAND']);
    screen.rejected('veto');
    expect(struck(element)).toEqual(['FOREST']);
  });

  it('come back in the next room, as far as it has the maps and allows them', () => {
    const first = mount();
    first.show({ vetoes: 2 });
    tile(first.element, 'ISLAND').click();
    tile(first.element, 'FOREST').click();

    const next = mount();
    next.show({ vetoes: 1 }, [ASTRID]);
    expect(next.client.veto).toHaveBeenCalledExactlyOnceWith(['island']);
    expect(struck(next.element)).toEqual(['ISLAND']);
    next.show({ vetoes: 1 }, striking('island'));
    expect(next.client.veto).toHaveBeenCalledOnce();

    const other = mount();
    other.show({ mapPool: ['forest', 'meadow', 'valley'], vetoes: 1 });
    expect(other.client.veto).toHaveBeenCalledExactlyOnceWith(['forest']);
    const picked = mount();
    picked.show({ choice: { kind: 'map', mapId: 'meadow' }, mapId: 'meadow' });
    expect(picked.client.veto).toHaveBeenCalledExactlyOnceWith(['island']);
  });

  it('are sent again when the link went down with the click', () => {
    const { element, show, client, offline } = mount();
    show({});
    tile(element, 'FOREST').click();
    offline();
    expect(struck(element)).toEqual(['FOREST']);
    expect(tile(element, 'FOREST').disabled).toBe(true);
    show({});
    expect(client.veto.mock.calls).toEqual([[['forest']], [['forest']]]);
    show({}, striking('forest'));
    offline(striking('forest'));
    show({}, striking('forest'));
    expect(client.veto).toHaveBeenCalledTimes(2);
  });

  it('stand aside for a picked map and are there again after it', () => {
    patchStoredSettings({ rankedStrikes: ['forest'] });
    const { element, show, client } = mount();
    show({}, striking('forest'));
    button(element, copy.room.picked).click();
    expect(struck(element)).toEqual(['FOREST']);
    show({ choice: { kind: 'map', mapId: 'forest' }, mapId: 'forest' }, striking('forest'));
    tile(element, 'ISLAND').click();
    expect(struck(element)).toEqual(['ISLAND']);
    button(element, copy.room.byVeto).click();
    show({}, striking('forest'));
    expect(struck(element)).toEqual(['FOREST']);
    expect(element.querySelectorAll('.is-struck')).toHaveLength(1);
    expect(client.veto).not.toHaveBeenCalled();
  });

  it('follow the relay when the pool or the limit moves', () => {
    patchStoredSettings({ rankedStrikes: ['forest', 'island'] });
    const { element, show } = mount();
    show({ vetoes: 2 }, striking('forest', 'island'));
    expect(struck(element)).toEqual(['FOREST', 'ISLAND']);
    show({ mapPool: ['meadow', 'island'], vetoes: 0 }, striking(), {}, 3, 1);
    expect(element.querySelectorAll('.is-struck')).toHaveLength(0);
    expect(shown(element)).toContain(copy.room.noVetoes);
    expect(tile(element, 'ISLAND').disabled).toBe(true);
  });
});

describe('the draw', () => {
  const setup = (mapId: string) => ({ phase: 'setup', mapId }) as const;

  it('tells which map it is only with the start, from which on leaving is a loss', () => {
    // The peace on a map may have a length of its own.
    const peaceMinutes = (mapId: string | null) => (mapId === 'island' ? 30 : 60);
    const drawn = ['island', 'meadow'].map((mapId) => {
      const { element, show } = mount({ peaceMinutes });
      show({});
      show(setup(mapId));
      return element;
    });
    const [island, meadow] = drawn;
    expect(island?.innerHTML).toBe(meadow?.innerHTML);
    expect(island?.querySelectorAll('.network-pool__tile.is-passed')).toHaveLength(POOL.length);

    const { element, screen, show, deps } = mount({ peaceMinutes });
    show({});
    show(setup('island'));
    expect(deps.onAttention).toHaveBeenCalledOnce();
    // The keyboard comes along from the button, which went.
    expect(document.activeElement?.textContent).toBe(copy.draw.drawing);
    expect(shown(element)).toContain(copy.room.revealNext);
    expect(screen.leavePrompt()).toBeNull();
    show({ phase: 'playing', mapId: 'island' });
    expect(shown(element)).toContain(formatMessage(copy.draw.drawn, { map: 'ISLAND' }));
    expect(tile(element, 'ISLAND').getAttribute('aria-pressed')).toBe('true');
    expect(screen.leavePrompt()).not.toBeNull();
  });

  it('is none for a map its creator picked, nor for the only one of the pool', () => {
    const choice = { kind: 'map', mapId: 'island' } as const;
    for (const known of [{ choice }, { mapPool: ['island'], vetoes: 0 }]) {
      const { element, show } = mount();
      show({ mapId: 'choice' in known ? 'island' : null, ...known });
      show({ ...setup('island'), ...known });
      expect(shown(element)).toContain(formatMessage(copy.draw.drawn, { map: 'ISLAND' }));
      expect(visible(element, '.is-passed')).toEqual([]);
    }
  });
});

describe('the start', () => {
  const reveal = {
    matchId: 'm',
    mapId: 'island',
    players: [
      { nick: 'Astrid', seat: 0, nation: 2 },
      { nick: 'Bjorn', seat: 1, nation: 3 },
    ],
  };
  it('shows the nations drawn for this match, not those of the last one', () => {
    patchStoredSettings({ rankedNationDraw: true });
    const { element, screen, show } = mount();
    const last = { matchId: 'l', winner: 'Bjorn', reason: 'defeat' } as const;
    const duel = (): string => element.querySelector('.network-duel')?.textContent ?? '';
    show({ mapId: 'island' }, undefined, { reveal, decided: last });
    show({ phase: 'playing', mapId: 'island' }, undefined, { reveal, decided: last });
    expect(duel()).not.toContain(tribeName(3));
    show({ phase: 'playing', mapId: 'island' }, undefined, { reveal });
    for (const nation of [2, 3]) expect(duel()).toContain(tribeName(nation));
    expect(chosenNations(element)).toEqual([tribeName(2)]);
    screen.notice(messages().network.starting);
    expect(bar(element)).toBe(messages().network.starting);
  });
});

describe('a match met in its room', () => {
  it('leads a returning player back into it, and warns of what leaving costs', () => {
    const onReturn = vi.fn();
    const { element, screen, show } = mount({ onReturn });
    show({ phase: 'playing', mapId: 'island' });
    button(element, ordinary.rejoin).click();
    expect(onReturn).toHaveBeenCalledOnce();
    expect(screen.leavePrompt()?.message).toBe(game.exit.losesPlain);
    show({ phase: 'playing', mapId: 'island', stakes: { astrid: { win: 12, loss: 9 } } });
    expect(screen.leavePrompt()?.message).toContain('9');
  });

  it('offers an opponent who gave up no win any more', () => {
    const { element, show } = mount({ onReturn: vi.fn() });
    show({ phase: 'playing', mapId: 'island' });
    expect(shown(element)).toContain(copy.match.hurry);
    show({ phase: 'playing', mapId: 'island' }, [ASTRID, { ...BJORN, gaveUp: true }]);
    expect(shown(element)).not.toContain(copy.match.hurry);
    expect(shown(element)).toContain(game.away.opponentLeft);
  });

  it('names the winner, and an opponent who left the room', () => {
    const { element, screen, show } = mount();
    const decided = { matchId: 'm', winner: 'Bjorn', reason: 'defeat' } as const;
    show({ phase: 'decided', mapId: 'island' }, undefined, { decided });
    const names = { winner: '\u2068Bjorn\u2069', loser: '\u2068Astrid\u2069' };
    expect(shown(element)).toContain(formatMessage(messages().ranking.match.said.defeat, names));
    const gone = formatMessage(game.result.gone, { nick: '\u2068Bjorn\u2069' });
    expect(shown(element)).not.toContain(gone);
    expect(screen.leavePrompt()).toBeNull();
    show({ phase: 'decided', mapId: 'island' }, [ASTRID, { ...BJORN, inside: false }], { decided });
    expect(shown(element)).toContain(gone);
  });
});
