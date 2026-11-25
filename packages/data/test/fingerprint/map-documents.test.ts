import { describe, expect, it } from 'vitest';
import { mapDocumentsFingerprint } from '../../src/index.js';

const MAP = { header: { document: 'terrain', format: 1, map: 'wyspa' }, width: 1, height: 1 };
const scriptFrom = (file: string) => ({
  players: [],
  ai: [{ conditions: [{ kind: 'onConditionChangeDelayed', slot: 1, source: 2 }] }],
  source: { file, block: 'players', layer: 'mod' },
});

describe('mapDocumentsFingerprint', () => {
  it('ignores where the script was read from', () => {
    expect(mapDocumentsFingerprint({ map: MAP, script: scriptFrom('maps/community/wyspa/map.cif') })).toBe(
      mapDocumentsFingerprint({ map: MAP, script: scriptFrom('wyspa/map.cif') }),
    );
  });

  it('ignores the map id the terrain names, and changes with its content', () => {
    const script = scriptFrom('wyspa/map.cif');
    const renamed = { ...MAP, header: { ...MAP.header, map: 'user-wyspa-1' } };
    expect(mapDocumentsFingerprint({ map: renamed, script })).toBe(
      mapDocumentsFingerprint({ map: MAP, script }),
    );
    expect(mapDocumentsFingerprint({ map: { ...MAP, width: 2 }, script })).not.toBe(
      mapDocumentsFingerprint({ map: MAP, script }),
    );
  });

  it('keeps a numeric source, which is a condition slot', () => {
    const script = scriptFrom('wyspa/map.cif');
    const other = {
      ...script,
      ai: [{ conditions: [{ kind: 'onConditionChangeDelayed', slot: 1, source: 3 }] }],
    };
    expect(mapDocumentsFingerprint({ map: MAP, script: other })).not.toBe(
      mapDocumentsFingerprint({ map: MAP, script }),
    );
  });

  it('hashes a map without a script', () => {
    expect(mapDocumentsFingerprint({ map: MAP, script: null })).toMatch(/^[a-f0-9]{64}$/);
  });
});
