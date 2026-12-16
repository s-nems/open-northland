import type { MapSource } from '@open-northland/content/map-source/index';
import {
  listedIn,
  lobbyItemOf,
  mapCategory,
  mapItem,
  mapSourceItem,
  sceneItem,
} from '@open-northland/content/map-source/listing';
import type { MapsIndexPlayerSlot } from '@open-northland/data';
import { MAP_TYPE } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { MENU_PICTURE, TINY_FINGERPRINT } from '../../../../content/test/support/catalog-maps.js';
import { mapPreviewUrl, mapPreviewViews } from '../../../src/entries/main-menu/map-select/model.js';

function slot(player: number, hidden = false): MapsIndexPlayerSlot {
  return {
    player,
    type: 'ai',
    tribeId: 1,
    colorId: player,
    claimable: false,
    hidden,
    aiAllowed: true,
    noneAllowed: true,
    hasComputerControl: true,
  };
}

describe('mapItem', () => {
  it('carries the maptype header and lists visible seats', () => {
    const free = mapItem({
      id: 'dolina',
      name: { pol: 'Dolina' },
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: [MAP_TYPE.SINGLE_PLAYER_FREE],
      players: [slot(0), slot(1, true)],
    });
    expect(mapCategory(free)).toBe('free');
    expect(free.seats).toEqual([{ tribeId: 1, colorId: 0 }]); // the hidden slot is never listed
    expect(free.players).toHaveLength(2); // …but the lobby still negotiates the full roster
    const arena = mapItem({
      id: 'arena',
      fingerprint: TINY_FINGERPRINT,
      picture: MENU_PICTURE,
      minimap: true,
      mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
      fixedColors: true,
    });
    expect(mapCategory(arena)).toBe('multiplayer');
    expect(arena.seats).toEqual([]);
    expect(arena.picture).toBe(true);
    expect(arena.minimap).toBe(true);
    expect(arena.fixedColors).toBe(true);
    const bare = mapItem({ id: 'arena', fingerprint: TINY_FINGERPRINT, minimap: false });
    expect(bare.fixedColors).toBe(false);
    expect(bare.types).toEqual([]);
    expect(mapCategory(bare)).toBe('free');
  });

  it('falls back to the id stem when the map ships no display name', () => {
    expect(mapItem({ id: 'bare_map', fingerprint: TINY_FINGERPRINT, minimap: false }).title).toBe('bare_map');
  });

  it('reads the title and description in the given language, else in a shipped one', () => {
    const entry = {
      id: 'arabskie_wyspy',
      name: { pol: 'ARABSKIE WYSPY', eng: 'ARABIAN ISLANDS' },
      description: { pol: 'Opis' },
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
    };
    expect(mapItem(entry, 'eng')).toMatchObject({
      title: 'ARABIAN ISLANDS',
      description: { text: 'Opis', lang: 'pol' },
    });
    expect(mapItem(entry, 'pol')).toMatchObject({
      title: 'ARABSKIE WYSPY',
      description: { text: 'Opis', lang: null },
    });
  });

  it('recognizes and orders tutorial lessons from campaign metadata instead of the map id', () => {
    const lesson = mapItem({
      id: 'renamed_lesson',
      name: { pol: 'Sterowanie' },
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      campaign: { campaignId: 100, missionId: 2 },
      mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
    });
    expect(lesson.tutorialStep).toBe(2);
    expect(mapCategory(lesson)).toBe('tutorial');
  });
});

describe('listedIn', () => {
  const typed = (...types: number[]) =>
    mapItem({
      id: types.join('_'),
      fingerprint: TINY_FINGERPRINT,
      minimap: false,
      mapTypes: types,
    });
  const campaign = typed(MAP_TYPE.SINGLE_PLAYER_CAMPAIGN);
  const free = typed(MAP_TYPE.SINGLE_PLAYER_FREE);
  const userFree = typed(MAP_TYPE.USER_SINGLE_PLAYER_FREE);
  const multi = typed(MAP_TYPE.MULTI_PLAYER_FREE);
  const userMulti = typed(MAP_TYPE.USER_MULTI_PLAYER_FREE);
  const demo = typed(MAP_TYPE.SINGLE_PLAYER_DEMO);
  const untyped = mapItem({ id: 'untyped', fingerprint: TINY_FINGERPRINT, minimap: false });
  const multiOnly = mapItem({
    id: 'only',
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    mapTypes: [MAP_TYPE.MULTI_PLAYER_FREE],
    multiplayerOnly: true,
  });
  const scene = sceneItem('battle', 'Bitwa', 'pokaz walki wręcz');
  const tutorial = mapItem({
    id: 'lesson',
    fingerprint: TINY_FINGERPRINT,
    minimap: false,
    campaign: { campaignId: 100, missionId: 1 },
    mapTypes: [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN],
  });

  it('takes the multiplayer types and an untyped map into a room, like the original list', () => {
    const room = [
      campaign,
      tutorial,
      free,
      userFree,
      multi,
      userMulti,
      demo,
      untyped,
      multiOnly,
      scene,
    ].filter((item) => listedIn(item, 'multiplayer'));
    expect(room).toEqual([multi, userMulti, untyped, multiOnly]);
  });

  it('takes the free types and unrestricted multiplayer maps into New Game, never a campaign map', () => {
    const single = [
      campaign,
      tutorial,
      free,
      userFree,
      multi,
      userMulti,
      demo,
      untyped,
      multiOnly,
      scene,
    ].filter((item) => listedIn(item, 'single'));
    expect(single).toEqual([tutorial, free, userFree, multi, userMulti, untyped, scene]);
  });
});

describe('mapSourceItem', () => {
  const API = 'https://api.test';
  const entry = { id: 'wyspa-1', fingerprint: TINY_FINGERPRINT, picture: MENU_PICTURE, minimap: true };
  const fetchNone = () => Promise.reject(new Error('No map files in this test'));
  const local = {
    entryId: 'wyspa',
    fingerprint: TINY_FINGERPRINT,
    irVersion: 1,
    revision: crypto.randomUUID(),
  };

  it("shows an installed map's own picture as its store holds it, a WebP as a PNG", () => {
    const item = mapSourceItem(
      { entry, stale: false, local, fetch: fetchNone, pictureUrl: 'blob:webp' },
      API,
    );
    expect(item).toMatchObject({ picture: true, pictureUrl: 'blob:webp' });
    expect(mapPreviewUrl(item, 'picture')).toBe('blob:webp');
  });

  it('shows no picture for an installed map whose store holds none, never a served file it guessed', () => {
    const item = mapSourceItem({ entry, stale: false, local, fetch: fetchNone }, API);
    expect(item.picture).toBe(false);
    expect(item.pictureUrl).toBeUndefined();
    expect(mapPreviewViews(item)).not.toContain('picture');
  });

  it("serves a shipped map's picture beside the page", () => {
    const item = mapSourceItem({ entry, stale: false, fetch: fetchNone }, API);
    expect(item.pictureUrl).toBe(`/maps/wyspa-1.asset-${MENU_PICTURE}.png`);
  });
});

describe('lobbyItemOf', () => {
  const source = (id: string, types: readonly number[], extra: Partial<MapSource> = {}): MapSource => ({
    entry: { id, fingerprint: TINY_FINGERPRINT, minimap: false, mapTypes: [...types], players: [slot(0)] },
    stale: false,
    editor: true,
    fetch: () => Promise.reject(new Error('No map files in this test')),
    ...extra,
  });
  const draft = {
    kind: 'draft',
    stage: { stage: 'playable', refusals: [], omitted: 0 },
  } as const satisfies MapSource['refused'];
  const sources = [
    source('skirmish', [MAP_TYPE.USER_SINGLE_PLAYER_FREE, MAP_TYPE.USER_MULTI_PLAYER_FREE]),
    source('draft', [MAP_TYPE.USER_SINGLE_PLAYER_FREE], { refused: draft }),
    source('mission', [MAP_TYPE.SINGLE_PLAYER_CAMPAIGN]),
  ];

  it('opens the lobby on a map New Game lists for a local game and the game plays', () => {
    expect(lobbyItemOf(sources, 'skirmish', 'https://api.test')?.id).toBe('skirmish');
  });

  it('opens none on a draft, a map no local list takes or a map nobody has', () => {
    expect(lobbyItemOf(sources, 'draft', 'https://api.test')).toBeNull();
    expect(lobbyItemOf(sources, 'mission', 'https://api.test')).toBeNull();
    expect(lobbyItemOf(sources, 'gone', 'https://api.test')).toBeNull();
  });
});
