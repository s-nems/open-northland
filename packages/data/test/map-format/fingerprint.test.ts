import { describe, expect, it } from 'vitest';
import { bytesToBase64 } from '../../src/base64.js';
import { mapRulesFingerprint } from '../../src/map-format/fingerprint.js';
import { encodeLane } from '../../src/map-format/lanes.js';
import { ScriptDocument } from '../../src/map-format/script.js';
import { TerrainDocument } from '../../src/map-format/terrain.js';
import { decodeTerrain } from '../../src/map-format/terrain-lanes.js';
import { PERSON, SEAT, script, terrain } from './validate/fixture.js';

type Fields = Readonly<Record<string, unknown>>;
/** The fixture map's cells. */
const CELLS = 4;
const U16_BYTES = 2;
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };

function fingerprint(terrainFields: Fields = {}, scriptFields: Fields | null = {}): string {
  return mapRulesFingerprint({
    terrain: decodeTerrain(TerrainDocument.parse(terrain(terrainFields))),
    script: scriptFields === null ? null : ScriptDocument.parse(script(scriptFields)),
  });
}

describe('mapRulesFingerprint', () => {
  const base = fingerprint();

  it('leaves out the map id, the labels, the materials and the hand-picked overlays', () => {
    const copy = { document: 'terrain', format: 1, map: 'kopia' };
    expect(fingerprint({ header: copy }, { header: { ...copy, document: 'script' } })).toBe(base);
    const unlabelled = { places: [POINT], folders: [{ id: 'f1', rules: [] }] };
    const labelled = {
      places: [{ ...POINT, label: 'Brama' }],
      folders: [{ id: 'f1', label: 'Start', rules: [] }],
    };
    expect(fingerprint({}, labelled)).toBe(fingerprint({}, unlabelled));
    const materials = { names: ['snow 2x2', 'meadow green'], cells: encodeLane([1, 0, 1, 0]) };
    expect(fingerprint({ materials, picks: { transitions: encodeLane([2]) } })).toBe(base);
  });

  it('changes with what the game reads', () => {
    expect(fingerprint({ elevation: encodeLane([0, 0, 0, 1]) })).not.toBe(base);
    expect(fingerprint({}, { units: [{ ...PERSON, hx: 2 }] })).not.toBe(base);
    expect(fingerprint({}, null)).not.toBe(base);
  });

  it('reads a wider lane, an untinted tints lane and a set in any order as their canonical form', () => {
    const wide = { encoding: 'u16', data: bytesToBase64(new Uint8Array(CELLS * U16_BYTES)) };
    expect(fingerprint({ elevation: wide })).toBe(base);
    expect(fingerprint({ tints: encodeLane(new Uint8Array(CELLS)) })).toBe(base);
    const seats = [SEAT, { ...SEAT, seat: 1, colour: 'red' }];
    expect(fingerprint({}, { seats: [...seats].reverse() })).toBe(fingerprint({}, { seats }));
  });
});
