import {
  foldMapModes,
  type MapSelectItem,
  mapItem,
  sceneItem,
} from '@open-northland/content/map-source/listing';
import { MAP_TYPE, type MapsIndexEntry, type MapTraits } from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { MENU_PICTURE, TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import {
  filterItems,
  type MapFilter,
  mapPreviewViews,
} from '../../../../src/entries/main-menu/map-select/model.js';
import {
  type TraitFilter,
  traitChoices,
  traitLines,
} from '../../../../src/entries/main-menu/map-select/traits.js';

describe('map preview views', () => {
  const both = { fingerprint: TINY_FINGERPRINT, picture: MENU_PICTURE, minimap: true } as const;
  const multi = mapItem({ id: 'four_hills', ...both, mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE] });
  const userMulti = mapItem({ id: 'own_arena', ...both, mapTypes: [MAP_TYPE.USER_MULTI_PLAYER_FREE] });

  it('offers the terrain beside the picture only on a multiplayer map', () => {
    expect(mapPreviewViews(multi)).toEqual(['picture', 'map']);
    expect(mapPreviewViews(userMulti)).toEqual(['picture', 'map']);
  });
});

describe('filterItems', () => {
  const subMission = mapItem({
    id: 'gringo_sub',
    name: { pol: 'Gringo - bitwa' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
    campaign: { campaignId: 0, missionId: 66641 },
  });
  const free = mapItem({
    id: 'dolina',
    name: { pol: 'Dolina' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_FREE],
  });
  const arena = mapItem({
    id: 'zatoka_arena',
    name: { pol: 'Zatoka Mgieł' },
    fingerprint: TINY_FINGERPRINT,
    picture: MENU_PICTURE,
    minimap: true,
    mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
  });
  const scene = sceneItem('battle', 'Bitwa', 'pokaz walki wręcz');
  const secondLesson = mapItem({
    id: 'renamed_second',
    name: { pol: 'Każdy Wiking jest unikalny' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    campaign: { campaignId: 100, missionId: 2 },
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
  });
  const firstLesson = mapItem({
    id: 'renamed_first',
    name: { pol: 'Sterowanie' },
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    campaign: { campaignId: 100, missionId: 1 },
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
  });
  const items = [subMission, secondLesson, free, arena, firstLesson, scene];

  it('lists every root map but the tutorial lessons under "all" by title, scenes under their own filter', () => {
    expect(filterItems(items, 'single', 'all', '')).toEqual([free, arena]);
    expect(filterItems(items, 'single', 'scenes', '')).toEqual([scene]);
    expect(filterItems(items, 'multiplayer', 'all', '')).toEqual([arena]);
  });

  it('finds every typed word in the title or the id, folded', () => {
    expect(filterItems(items, 'single', 'all', 'MGIEL zatoka')).toEqual([arena]);
    expect(filterItems(items, 'single', 'all', 'zatoka arena')).toEqual([arena]);
    expect(filterItems(items, 'single', 'all', 'zatoka dolina')).toEqual([]);
  });

  it('keeps tutorial lessons in authored mission order and out of multiplayer rooms', () => {
    expect(filterItems(items, 'single', 'tutorial', '')).toEqual([firstLesson, secondLesson]);
    expect(filterItems(items, 'multiplayer', 'tutorial', '')).toEqual([]);
  });

  it('splits the tabs by maptype and keeps a multiplayer-only map off the New Game multiplayer tab', () => {
    expect(filterItems(items, 'single', 'free', '')).toEqual([free]);
    expect(filterItems(items, 'single', 'multiplayer', '')).toEqual([arena]);
    const both = mapItem({
      id: 'both',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [MAP_TYPE.SINGLE_PLAYER_FREE, MAP_TYPE.MULTI_PLAYER_FREE],
      multiplayerOnly: true,
    });
    expect(filterItems([both], 'single', 'all', '')).toEqual([both]);
    expect(filterItems([both], 'single', 'multiplayer', '')).toEqual([]);
  });

  it.each([MAP_TYPE.MULTI_PLAYER_FREE, MAP_TYPE.USER_MULTI_PLAYER_FREE])(
    'lists multiplayer type %s in local All and Multiplayer unless restricted to network play',
    (type) => {
      const map = mapItem({
        id: 'downloaded-arena',
        name: { pol: 'Pobrana arena' },
        fingerprint: TINY_FINGERPRINT,
        minimap: false,
        mapTypes: [type],
      });
      expect(filterItems([map], 'single', 'all', 'arena')).toEqual([map]);
      expect(filterItems([map], 'single', 'multiplayer', '')).toEqual([map]);
      expect(filterItems([map], 'single', 'free', '')).toEqual([]);
      const restricted = { ...map, multiplayerOnly: true };
      expect(filterItems([restricted], 'single', 'all', '')).toEqual([]);
      expect(filterItems([restricted], 'single', 'multiplayer', '')).toEqual([]);
      expect(filterItems([restricted], 'multiplayer', 'all', '')).toEqual([restricted]);
    },
  );

  it('orders maps by title as the language reads them, a number by its value', () => {
    const titled = (id: string, name: string): MapSelectItem =>
      mapItem({
        id,
        name: { pol: name },
        fingerprint: TINY_FINGERPRINT,
        minimap: false,
        mapTypes: [MAP_TYPE.SINGLE_PLAYER_FREE],
      });
    const tenth = titled('a', 'Wyspa 10');
    const second = titled('b', 'Wyspa 2');
    const accented = titled('c', 'Łąka');
    const plain = titled('d', 'Las');
    expect(filterItems([tenth, accented, second, plain], 'single', 'free', '')).toEqual([
      plain,
      accented,
      second,
      tenth,
    ]);
  });
});

describe('foldMapModes', () => {
  const entry = (id: string, kind: 'mod' | 'user', mode?: string, of: string | null = 'fortress') =>
    mapItem(
      {
        id,
        name: { eng: id },
        provenance: { kind, folder: id },
        fingerprint: TINY_FINGERPRINT,
        minimap: false,
        ...(mode === undefined
          ? {}
          : {
              mode: { ...(of === null ? {} : { of }), name: { eng: mode }, detail: { eng: 'Harder.' } },
            }),
      },
      'eng',
    );

  it('attaches a mode of a listed base from the same source to the base, by name', () => {
    const folded = foldMapModes([
      entry('fortress_siege', 'mod', 'Siege'),
      entry('fortress', 'mod'),
      entry('fortress_ragnarok', 'mod', 'Ragnarök'),
      entry('valley', 'mod'),
    ]);
    expect(folded.map((item) => item.id)).toEqual(['fortress', 'valley']);
    expect(folded[0]?.modes.map((mode) => mode.mode)).toEqual([
      { of: 'fortress', name: 'Ragnarök', detail: 'Harder.' },
      { of: 'fortress', name: 'Siege', detail: 'Harder.' },
    ]);
    expect(folded[1]?.modes).toEqual([]);
  });

  it('keeps a mode as a row of its own when its base is absent or came from another source', () => {
    const imported = entry('fortress_ragnarok', 'user', 'Ragnarök');
    expect(foldMapModes([entry('fortress', 'mod'), imported])).toEqual([entry('fortress', 'mod'), imported]);
    expect(foldMapModes([imported]).map((item) => item.title)).toEqual(['fortress_ragnarok']);
  });
});

describe('label filters', () => {
  const listed = (id: string, traits: MapTraits, over: Partial<MapsIndexEntry> = {}) =>
    mapItem({
      id,
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      traits,
      ...over,
    });
  const war = listed('war', { style: 'military', resources: 'high' });
  const base = listed('base', { style: 'economic', resources: 'low' });
  const coop = listed(
    'base_coop',
    { style: 'coop', difficulty: 'hard' },
    { mode: { of: 'base', name: { eng: 'Together' } } },
  );
  const bare = mapItem({ id: 'bare', fingerprint: TINY_FINGERPRINT, minimap: false });
  const rows = foldMapModes([war, base, coop, bare]);
  const idsOf = (filter: MapFilter, traits: TraitFilter) =>
    filterItems(rows, 'multiplayer', filter, '', traits).map((item) => item.id);

  it('keeps the maps with every chosen label, a base map also by a mode it offers', () => {
    expect(idsOf('all', {})).toEqual(['bare', 'base', 'war']);
    expect(idsOf('all', { style: 'military' })).toEqual(['war']);
    expect(idsOf('all', { style: 'coop', difficulty: 'hard' })).toEqual(['base']);
    // No single map of the row is both.
    expect(idsOf('all', { style: 'coop', resources: 'low' })).toEqual([]);
  });

  it('lists on the card the values of the map and of its modes, each once', () => {
    setActiveLocale('eng');
    const [row] = filterItems(rows, 'multiplayer', 'all', '', { style: 'coop' });
    if (row === undefined) throw new Error('no row');
    expect(traitLines(row)).toEqual([
      { caption: 'Style', value: 'economic, co-op' },
      { caption: 'Difficulty', value: 'hard' },
      { caption: 'Resources', value: 'scarce' },
    ]);
  });

  it('leaves the lessons alone, whose tab shows no label filters', () => {
    const lesson = mapItem({
      id: 'lesson',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      campaign: { campaignId: 100, missionId: 1 },
      mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
    });
    expect(filterItems([lesson], 'single', 'tutorial', '', { style: 'military' })).toEqual([lesson]);
  });

  it('offers the values some row carries, and the chosen one when none does', () => {
    expect(traitChoices(rows, 'style', undefined).map(({ value, count }) => [value, count])).toEqual([
      ['military', 1],
      ['economic', 1],
      ['coop', 1],
    ]);
    expect(traitChoices(rows, 'nation', undefined)).toEqual([]);
    expect(traitChoices(rows, 'nation', 'frank')).toMatchObject([{ value: 'frank', count: 0 }]);
  });
});
