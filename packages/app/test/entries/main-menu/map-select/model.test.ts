import {
  foldMapModes,
  type MapSelectItem,
  mapItem,
  sceneItem,
} from '@open-northland/content/map-source/listing';
import {
  MAP_TYPE,
  type MapsIndexEntry,
  type MapsIndexPlayerSlot,
  type MapTraits,
} from '@open-northland/data';
import { setActiveLocale } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { MENU_PICTURE, TINY_FINGERPRINT } from '../../../../../content/test/support/catalog-maps.js';
import {
  type FacetFilter,
  facetChoices,
  type MapFacet,
  toggleFacet,
} from '../../../../src/entries/main-menu/map-select/facets.js';
import {
  filterItems,
  type MapSort,
  mapPreviewViews,
} from '../../../../src/entries/main-menu/map-select/model.js';
import { traitLines } from '../../../../src/entries/main-menu/map-select/traits.js';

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

describe('the filter bar', () => {
  const seat = (player: number): MapsIndexPlayerSlot => ({
    player,
    type: 'human',
    tribeId: 1,
    colorId: player,
    claimable: true,
    hidden: false,
    aiAllowed: true,
    noneAllowed: true,
    hasComputerControl: false,
  });
  const listed = (id: string, traits: MapTraits, over: Partial<MapsIndexEntry> = {}) =>
    mapItem({
      id,
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      traits,
      ...over,
    });
  // Two rivals and an observer, who is neutral to both.
  const war = listed(
    'war',
    { style: 'military', resources: 'high' },
    { players: [seat(0), seat(1), seat(2)], relations: [{ a: 0, b: 1, stance: 'enemy' }] },
  );
  const base = listed(
    'base',
    { style: 'economic', resources: 'low' },
    { players: [seat(0), seat(1), seat(2)] },
  );
  const coop = listed(
    'base_coop',
    { style: 'coop', terrain: 'islands' },
    {
      mode: { of: 'base', name: { eng: 'Together' } },
      players: [seat(0), seat(1)],
      relations: [{ a: 0, b: 1, stance: 'ally' }],
    },
  );
  const bare = mapItem({ id: 'bare', fingerprint: TINY_FINGERPRINT, minimap: false });
  const rows = foldMapModes([war, base, coop, bare]);
  const choices = (facet: MapFacet) => facetChoices(rows, facet, {});
  const idsOf = (filter: FacetFilter) =>
    filterItems(rows, 'multiplayer', 'all', '', filter).map((item) => item.id);

  it('keeps the maps with every chosen value, a base map also by a mode it offers', () => {
    expect(idsOf({})).toEqual(['bare', 'base', 'war']);
    expect(idsOf({ style: ['military'] })).toEqual(['war']);
    expect(idsOf({ style: ['military', 'economic'] })).toEqual(['base', 'war']);
    expect(idsOf({ style: ['coop'], terrain: ['islands'] })).toEqual(['base']);
    // No single map of the row is both.
    expect(idsOf({ style: ['coop'], resources: ['low'] })).toEqual([]);
  });

  it('counts the seats that play, without an observer, and reads the lineup of a multiplayer map', () => {
    expect(choices('players').map(({ value, count }) => [value, count])).toEqual([
      ['2', 2],
      ['3', 1],
    ]);
    expect(choices('lineup').map(({ value }) => value)).toEqual(['1v1', 'allied', 'neutral']);
    expect(idsOf({ lineup: ['1v1'] })).toEqual(['war']);
    expect(idsOf({ players: ['2'], lineup: ['allied'] })).toEqual(['base']);
  });

  it('lists on the card the labels of the map and of its modes, each once', () => {
    setActiveLocale('eng');
    const [row] = filterItems(rows, 'multiplayer', 'all', '', { style: ['coop'] });
    if (row === undefined) throw new Error('no row');
    expect(traitLines(row)).toEqual([
      { caption: 'Style', value: 'economic, co-op' },
      { caption: 'Resources', value: 'scarce' },
      { caption: 'Terrain', value: 'islands' },
    ]);
  });

  it('leaves the lessons alone, whose tab shows no bar', () => {
    const lesson = mapItem({
      id: 'lesson',
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      campaign: { campaignId: 100, missionId: 1 },
      mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
    });
    expect(filterItems([lesson], 'single', 'tutorial', '', { style: ['military'] })).toEqual([lesson]);
  });

  it('offers the values some row has in their own order, and the chosen one when none does', () => {
    expect(choices('style').map(({ value, count }) => [value, count])).toEqual([
      ['military', 1],
      ['economic', 1],
      ['coop', 1],
    ]);
    expect(choices('nation')).toEqual([]);
    setActiveLocale('eng');
    expect(facetChoices(rows, 'nation', { nation: ['frank'] })).toEqual([
      { value: 'frank', text: 'Franks', count: 0 },
    ]);
    expect(facetChoices(rows, 'lineup', { lineup: ['2v2'] })).toContainEqual({
      value: '2v2',
      text: '2 vs 2',
      count: 0,
    });
  });

  it('counts what a value would leave beside the other facets, its own left out', () => {
    const counts = (facet: MapFacet, filter: FacetFilter) =>
      facetChoices(rows, facet, filter).map(({ value, count }) => [value, count]);
    expect(counts('style', { style: ['military'], resources: ['low'] })).toEqual([
      ['military', 0],
      ['economic', 1],
      ['coop', 0],
    ]);
    expect(facetChoices(rows, 'style', {}, [war]).map(({ count }) => count)).toEqual([1, 0, 0]);
  });

  it('adds a value to its facet and takes it back, the facet with the last one', () => {
    const both = toggleFacet({ style: ['military'] }, 'style', 'coop');
    expect(both).toEqual({ style: ['military', 'coop'] });
    expect(toggleFacet(toggleFacet(both, 'style', 'military'), 'style', 'coop')).toEqual({});
  });

  it('lists the newest maps first on request, one without a year last', () => {
    const dated = [listed('old', { year: 2003 }), bare, listed('new', { year: 2024 })];
    const ids = (sort: MapSort) => filterItems(dated, 'multiplayer', 'all', '', {}, sort).map(({ id }) => id);
    expect(ids('newest')).toEqual(['new', 'old', 'bare']);
    expect(ids('title')).toEqual(['bare', 'new', 'old']);
  });

  it('takes uneven teams as one lineup whichever side sits first', () => {
    const uneven = (id: string, alone: number) => {
      const seats = [0, 1, 2, 3];
      const pairs = seats.flatMap((a) => seats.filter((b) => b > a).map((b) => ({ a, b })));
      return listed(
        id,
        {},
        {
          players: seats.map(seat),
          relations: pairs.map(({ a, b }) => ({
            a,
            b,
            stance: a === alone || b === alone ? 'enemy' : 'ally',
          })),
        },
      );
    };
    setActiveLocale('eng');
    expect(facetChoices([uneven('first', 0), uneven('last', 3)], 'lineup', {})).toEqual([
      { value: '1v3', text: '1 vs 3', count: 2 },
    ]);
  });
});
