import { describe, expect, it } from 'vitest';
import type { MapSource } from '../../../src/content/map-source/sources.js';
import { foundRows, gameMapRows } from '../../../src/editor/first-screen/game-map-rows.js';
import { compareLabels } from '../../../src/i18n/index.js';

const FINGERPRINT = 'a'.repeat(64);
const source = (
  id: string,
  fields: Partial<MapSource> = {},
  entry: Record<string, unknown> = {},
): MapSource =>
  ({
    entry: { id, fingerprint: FINGERPRINT, minimap: true, name: { pol: id.toUpperCase() }, ...entry },
    stale: false,
    fetch: async () => new Response(),
    ...fields,
  }) as MapSource;

describe('the game maps a copy is made of', () => {
  const compare = compareLabels('pl');

  it('lists the game’s maps, not the author’s own or those the game refuses', () => {
    const rows = gameMapRows(
      [
        source(
          'zamek',
          {},
          {
            mapTypes: [4],
            players: [
              { player: 0, type: 'human' },
              { player: 1, type: 'none' },
            ],
          },
        ),
        source('auto'),
        source('mine', { editor: true }),
        source('old', { stale: true }),
        source('newer', { refused: { kind: 'newer', release: '9.9.9' } } as Partial<MapSource>),
        source('mission', {}, { campaign: { campaignId: 1, missionId: 2 } }),
      ],
      'pol',
      compare,
    );
    expect(rows.map((row) => row.id)).toEqual(['auto', 'zamek', 'mission']);
    expect(rows.find((row) => row.id === 'zamek')).toMatchObject({
      kind: 'skirmish',
      players: 1,
    });
    expect(rows.find((row) => row.id === 'mission')).toMatchObject({ kind: 'scenario', group: 'campaign' });
  });

  it('lists the maps outside a campaign by name first, then the campaigns’ missions, then the lessons in order', () => {
    const named = (id: string, pol: string, campaign?: { campaignId: number; missionId: number }) =>
      source(id, {}, { name: { pol }, ...(campaign === undefined ? {} : { campaign }) });
    const rows = gameMapRows(
      [
        named('lesson_2', '2) Budowa', { campaignId: 100, missionId: 2 }),
        named('lesson_1', '1) Sterowanie', { campaignId: 100, missionId: 1 }),
        named('later_campaign', 'Atak', { campaignId: 3, missionId: 1 }),
        named('second_mission', 'Zima', { campaignId: 1, missionId: 2 }),
        named('first_mission', 'Wiosna', { campaignId: 1, missionId: 1 }),
        named('ten_isles', 'Wyspy 10'),
        named('two_isles', 'Wyspy 2'),
      ],
      'pol',
      compare,
    );
    expect(rows.map((row) => row.id)).toEqual([
      'two_isles',
      'ten_isles',
      'first_mission',
      'second_mission',
      'later_campaign',
      'lesson_1',
      'lesson_2',
    ]);
    expect(rows.map((row) => row.group)).toEqual([
      'free',
      'free',
      'campaign',
      'campaign',
      'campaign',
      'tutorial',
      'tutorial',
    ]);
  });

  it('previews a map by its terrain minimap, else its own picture, with its description', () => {
    const rows = gameMapRows(
      [
        source('nil', {}, { description: { pol: 'Dolina rzeki.' } }),
        source('pobrana', { pictureUrl: 'blob:own' }, { minimap: false }),
        source('goła', {}, { minimap: false }),
      ],
      'pol',
      compare,
    );
    const row = (id: string) => rows.find((each) => each.id === id);
    expect(row('nil')).toMatchObject({ description: 'Dolina rzeki.', previewUrl: '/maps/nil.map.png' });
    expect(row('pobrana')).toMatchObject({ description: null, previewUrl: 'blob:own' });
    expect(row('goła')?.previewUrl).toBeNull();
  });

  it('finds a map by any word of its name or id, without diacritics', () => {
    const rows = gameMapRows(
      [source('wody_nilu', {}, { name: { pol: 'WODY NILU' } }), source('zamek')],
      'pol',
      compare,
    );
    expect(foundRows(rows, 'nilu').map((row) => row.id)).toEqual(['wody_nilu']);
    expect(foundRows(rows, '  ').length).toBe(2);
  });
});
