import type { MapSource } from '@open-northland/content/map-source/sources';
import { compareLabels } from '@open-northland/i18n';
import { describe, expect, it } from 'vitest';
import { gameMapRows } from '../../src/first-screen/game-map-rows.js';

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
});
