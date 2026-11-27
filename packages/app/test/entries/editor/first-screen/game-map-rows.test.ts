import { describe, expect, it } from 'vitest';
import type { MapSource } from '../../../../src/content/map-source/sources.js';
import {
  foundRows,
  gameMapRows,
  STARTER_MAPS,
} from '../../../../src/entries/editor/first-screen/game-map-rows.js';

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
  const collator = new Intl.Collator('pl', { sensitivity: 'base' });
  const [starter] = STARTER_MAPS;

  it('lists the game’s maps, not the author’s own or those the game refuses, the starters first', () => {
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
        source(starter),
        source('mission', {}, { campaign: { campaign: 1, mission: 2 } }),
      ],
      'pol',
      collator,
    );
    expect(rows.map((row) => row.id)).toEqual([starter, 'auto', 'mission', 'zamek']);
    expect(rows.find((row) => row.id === 'zamek')).toMatchObject({
      kind: 'skirmish',
      players: 1,
      starter: false,
    });
    expect(rows.find((row) => row.id === 'mission')).toMatchObject({ kind: 'scenario', campaign: true });
  });

  it('finds a map by any word of its name or id, without diacritics', () => {
    const rows = gameMapRows(
      [source('wody_nilu', {}, { name: { pol: 'WODY NILU' } }), source('zamek')],
      'pol',
      collator,
    );
    expect(foundRows(rows, 'nilu').map((row) => row.id)).toEqual(['wody_nilu']);
    expect(foundRows(rows, '  ').length).toBe(2);
  });
});
