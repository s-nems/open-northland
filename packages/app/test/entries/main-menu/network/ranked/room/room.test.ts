// @vitest-environment jsdom

import { patchStoredSettings } from '@open-northland/client-shell/settings/store';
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
import { DRAW_MS } from '../../../../../../src/entries/main-menu/network/ranked/room/draw.js';
import {
  mountRankedRoom,
  type RankedRoomDeps,
  type RankedRoomScreen,
} from '../../../../../../src/entries/main-menu/network/ranked/room/index.js';
import type { RoomNews } from '../../../../../../src/entries/main-menu/network/ranked/room/news.js';

const NO_RANKED_SESSION = new RelayClientMirror('Astrid', () => undefined).ranked;
const VETO_MS = 30_000;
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
  decided: false,
  pausesLeft: 3,
  awayLeftMs: 0,
  ...more,
});
const ASTRID = player('Astrid', { nations: [1, 2, 3] });
const BJORN = player('Bjorn');

const NO_NEWS: RoomNews = { season: null, share: 1, follow: () => undefined, dispose: () => undefined };

let screens: RankedRoomScreen[] = [];
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const screen of screens) screen.dispose();
  screens = [];
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.unstubAllGlobals();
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
    serverLine: () => 'Server: Europe',
    mapItem: () => null,
    mapTitle: (mapId: string) => mapId.toUpperCase(),
    peaceMinutes: () => 60,
    openProfile: vi.fn(),
    onLeave: vi.fn(),
    onReturn: null,
    onRetryCompatibility: vi.fn(),
    onRevealed: vi.fn(),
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
  ): void => {
    const ranked: RankedRoomView = {
      phase: 'open',
      choice: { kind: 'veto' },
      mapId: null,
      mapPool: POOL,
      speeds: [3, 2],
      nationPool: [1, 2, 3],
      vetoes: 1,
      endsInMs: null,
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
      phaseEndsAt: ranked.endsInMs === null ? null : performance.now() + ranked.endsInMs,
      ...match,
    };
    screen.update(roomOf(ranked), true);
  };
  return { screen, client, deps, show, element: screen.element };
}

function failed(): never {
  throw new Error('no room was shown');
}

function roomOf(ranked: RankedRoomView): RoomView {
  return {
    id: 'r1',
    creator: ranked.players[0]?.nick ?? '',
    mapRevision: 0,
    locked: false,
    state: 'lobby',
    settings: {
      name: 'Duel',
      world: { kind: 'map', mapId: ranked.mapId ?? UNDRAWN_MAP_ID },
      seed: 1,
      rules: NO_RULE_OVERRIDES,
      speed: 3,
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
  visible(root, 'p, h1, h3, strong, span')
    .filter((each) => each.childElementCount === 0)
    .map((each) => each.textContent)
    .join('\n');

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

  it('tells of the opponent the points and the record, and no nation', () => {
    const { element, show, deps } = mount();
    show({ stakes: { astrid: { win: 12, loss: 9 }, bjorn: { win: 0, loss: 14 } } });
    const card = element.querySelectorAll('.network-player')[1];
    if (card === undefined) throw new Error('no opponent');
    const facts = shown(card);
    for (const fact of ['1523', '12-7']) expect(facts).toContain(fact);
    // A win that rounds to nothing is no "+0".
    expect(facts).toContain(copy.room.lessThanOne);
    for (const nation of [1, 2, 3]) expect(card.textContent).not.toContain(tribeName(nation));
    button(card, copy.room.profile).click();
    expect(deps.openProfile).toHaveBeenCalledExactlyOnceWith('bjorn');
  });

  it("changes the player's own nations and keeps one of them chosen", () => {
    const { element, show, client } = mount();
    // An emblem stands before the name.
    const nation = (tribe: number) =>
      visible(element, '.network-nations__nation').find((each) =>
        each.textContent?.endsWith(tribeName(tribe)),
      );
    show({});
    nation(2)?.click();
    expect(client.setNations).toHaveBeenCalledExactlyOnceWith([1, 3]);
    show({}, [{ ...ASTRID, nations: [1] }, BJORN]);
    nation(1)?.click();
    expect(client.setNations).toHaveBeenCalledOnce();
  });

  it('starts with the nations of the last ranked game, told once', () => {
    patchStoredSettings({ rankedNations: [2, 7] });
    const { show, client } = mount();
    const fresh = { ...ASTRID, nations: [1, 2, 3] };
    show({}, [fresh]);
    show({}, [fresh, BJORN]);
    expect(client.setNations).toHaveBeenCalledExactlyOnceWith([2]);
    const known = mount();
    known.show({}, [{ ...ASTRID, nations: [2] }]);
    const running = mount();
    running.show({ phase: 'playing', mapId: 'island' }, [fresh, BJORN]);
    for (const { client: quiet } of [known, running]) expect(quiet.setNations).not.toHaveBeenCalled();
  });

  it('lets its creator alone change the map and the speed, each going out with the other', () => {
    const { element, show, client } = mount();
    show({});
    visible(element, '.main-menu__dropdown-btn')[0]?.click();
    const meadow = [...document.querySelectorAll<HTMLElement>('.main-menu__dropdown-option')].find(
      (option) => option.textContent === 'MEADOW',
    );
    meadow?.click();
    const choice = { kind: 'map', mapId: 'meadow' };
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice, speed: 3 });
    // The relay has not answered the first change yet.
    button(element, '×2').click();
    expect(client.setRankedRules).toHaveBeenLastCalledWith({ choice, speed: 2 });
    show({}, [BJORN, ASTRID]);
    expect(visible(element, '.main-menu__dropdown-btn')).toHaveLength(0);
    expect([button(element, '×2'), button(element, '×3')].map((each) => each.disabled)).toEqual([true, true]);
    expect(button(element, '×3').getAttribute('aria-pressed')).toBe('true');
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

  it('says that a new season began, and beside the own stake why it is small', () => {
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
    const [own, other] = element.querySelectorAll('.network-player');
    expect(shown(own ?? failed())).toContain(small);
    expect(shown(other ?? failed())).not.toContain(small);
    show({ stakes, phase: 'veto', endsInMs: VETO_MS });
    expect(follow).toHaveBeenLastCalledWith(null);
    expect(shown(element)).not.toContain(season);
  });

  it('says in one sentence why the match did not start', () => {
    const { element, show } = mount();
    show({ setback: { code: 'setupDiffers' } });
    expect(shown(element)).toContain(
      formatMessage(copy.room.setback, { reason: messages().networkRelay.reasons.setupDiffers }),
    );
  });
});

describe('the vetoes', () => {
  const tile = (element: ParentNode, title: string): HTMLButtonElement => {
    const found = visible(element, 'button.network-pool__tile').find((each) =>
      each.textContent?.includes(title),
    );
    if (!(found instanceof HTMLButtonElement)) throw new Error(`no map "${title}"`);
    return found;
  };

  it('strike no more maps than allowed and go out once', () => {
    const { element, show, client } = mount();
    show({ phase: 'veto', endsInMs: VETO_MS });
    tile(element, 'FOREST').click();
    expect(tile(element, 'MEADOW').disabled).toBe(true);
    tile(element, 'FOREST').click();
    tile(element, 'MEADOW').click();
    expect(tile(element, 'MEADOW').getAttribute('aria-pressed')).toBe('true');
    button(element, copy.vetoes.confirm).click();
    vi.advanceTimersByTime(VETO_MS);
    expect(client.veto).toHaveBeenCalledExactlyOnceWith(['meadow']);
  });

  it('may be none at all', () => {
    const { element, show, client } = mount();
    show({ phase: 'veto', endsInMs: VETO_MS });
    expect(button(element, copy.vetoes.confirm).disabled).toBe(true);
    button(element, copy.vetoes.none).click();
    expect(client.veto).toHaveBeenCalledExactlyOnceWith([]);
  });

  it('go out as marked when the time runs out, and not at all when nothing is marked', () => {
    const marked = mount();
    marked.show({ phase: 'veto', endsInMs: VETO_MS });
    tile(marked.element, 'ISLAND').click();
    const idle = mount();
    idle.show({ phase: 'veto', endsInMs: VETO_MS });
    vi.advanceTimersByTime(VETO_MS);
    expect(marked.client.veto).toHaveBeenCalledExactlyOnceWith(['island']);
    expect(idle.client.veto).not.toHaveBeenCalled();
  });
});

describe('the draw', () => {
  it('shows the whole pool alike, holds the setup back until it is over or skipped, and never twice', () => {
    const { element, screen, show, deps } = mount();
    show({ phase: 'veto', endsInMs: VETO_MS });
    show({ phase: 'setup', mapId: 'island', endsInMs: VETO_MS });
    expect(screen.revealing).toBe(true);
    // The keyboard comes along from the veto's button, which went.
    expect(document.activeElement?.textContent).toBe(copy.draw.drawing);
    expect(visible(element, '.network-draw .network-pool__tile')).toHaveLength(POOL.length);
    button(element, copy.draw.skip).click();
    expect(screen.revealing).toBe(false);
    expect(shown(element)).toContain('ISLAND');
    vi.advanceTimersByTime(DRAW_MS);
    show({ phase: 'setup', mapId: 'island', endsInMs: VETO_MS });
    expect(deps.onRevealed).toHaveBeenCalledOnce();
  });

  it('is still for a player who asks for no motion, and for a map its creator picked', () => {
    const picked = mount();
    picked.show({ choice: { kind: 'map', mapId: 'island' }, mapId: 'island' });
    picked.show({ phase: 'setup', choice: { kind: 'map', mapId: 'island' }, mapId: 'island' });
    expect(picked.screen.revealing).toBe(false);
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const drawn = mount();
    drawn.show({ phase: 'veto', endsInMs: VETO_MS });
    drawn.show({ phase: 'setup', mapId: 'island', endsInMs: VETO_MS });
    expect(drawn.screen.revealing).toBe(false);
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
