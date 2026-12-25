import { bytesToBase64 } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { encodedRulesFingerprint, mapRulesFingerprint, roomRulesFingerprint } from '../src/fingerprint.js';
import { ScriptDocument } from '../src/script/document.js';
import { decodeTerrain, encodeTerrain } from '../src/terrain/decoded.js';
import { TerrainDocument } from '../src/terrain/document.js';
import { encodeIndexSet, encodeLane } from '../src/terrain/lanes.js';
import { MAP_FORMAT_VERSION } from '../src/version.js';
import { PERSON, SEAT, script, terrain } from './validate/fixture.js';

type Fields = Readonly<Record<string, unknown>>;
/** The fixture map's cells. */
const CELLS = 4;
const U16_BYTES = 2;
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };

function rules(terrainFields: Fields = {}, scriptFields: Fields | null = {}) {
  return {
    terrain: decodeTerrain(TerrainDocument.parse(terrain(terrainFields))),
    script: scriptFields === null ? null : ScriptDocument.parse(script(scriptFields)),
  };
}

function fingerprint(terrainFields: Fields = {}, scriptFields: Fields | null = {}): string {
  return mapRulesFingerprint(rules(terrainFields, scriptFields));
}

describe('mapRulesFingerprint', () => {
  const base = fingerprint();

  it('leaves out the map id, the labels, the named counter values, the materials and the hand-picked overlays', () => {
    const copy = { document: 'terrain', format: MAP_FORMAT_VERSION, map: 'kopia' };
    expect(fingerprint({ header: copy }, { header: { ...copy, document: 'script' } })).toBe(base);
    const unlabelled = { places: [POINT], folders: [{ id: 'f1', rules: [] }] };
    const labelled = {
      places: [{ ...POINT, label: 'Brama' }],
      folders: [{ id: 'f1', label: 'Start', rules: [] }],
    };
    expect(fingerprint({}, labelled)).toBe(fingerprint({}, unlabelled));
    const counter = { id: 'ct1', start: 0 };
    const shared = { id: 'sc1', start: 1 };
    const values = [{ value: 3, label: 'miecz' }];
    expect(
      fingerprint({}, { counters: [{ ...counter, values }], sharedCounters: [{ ...shared, values }] }),
    ).toBe(fingerprint({}, { counters: [counter], sharedCounters: [shared] }));
    const materials = { names: ['snow 2x2', 'meadow green'], cells: encodeLane([1, 0, 1, 0]) };
    expect(fingerprint({ materials, picks: { transitions: encodeIndexSet([2]) } })).toBe(base);
  });

  it('changes with what the game reads', () => {
    expect(fingerprint({ elevation: encodeLane([0, 0, 0, 1]) })).not.toBe(base);
    expect(fingerprint({}, { units: [{ ...PERSON, hx: 2 }] })).not.toBe(base);
    expect(fingerprint({}, null)).not.toBe(base);
    const balance = { personHitpoints: 7000 };
    expect(mapRulesFingerprint({ ...rules(), balance })).not.toBe(base);
    expect(mapRulesFingerprint({ ...rules(), balance: { personHitpoints: 6000 } })).not.toBe(
      mapRulesFingerprint({ ...rules(), balance }),
    );
  });

  it('reads a wider lane, an untinted tints lane and a set in any order as their canonical form', () => {
    const wide = { encoding: 'u16', data: bytesToBase64(new Uint8Array(CELLS * U16_BYTES)) };
    expect(fingerprint({ elevation: wide })).toBe(base);
    expect(fingerprint({ tints: { cells: encodeIndexSet([]), values: encodeLane([]) } })).toBe(base);
    const seats = [SEAT, { ...SEAT, seat: 1, color: 'red' }];
    expect(fingerprint({}, { seats: [...seats].reverse() })).toBe(fingerprint({}, { seats }));
  });
});

describe('the fingerprint of a map with sub-maps', () => {
  const main = rules();
  const hill = { id: 's1', ...rules({ elevation: encodeLane([0, 0, 0, 1]) }) } as const;
  const cave = { id: 's2', ...rules({}, { places: [POINT] }) } as const;
  const both = mapRulesFingerprint(main, [hill, cave]);

  it('hashes each sub-map by its id in the listed order, which numbers the sub-map starts', () => {
    expect(both).not.toBe(mapRulesFingerprint(main));
    expect(mapRulesFingerprint(main, [cave, hill])).not.toBe(both);
    expect(mapRulesFingerprint(main, [{ ...hill, id: 's3' }, cave])).not.toBe(both);
    expect(mapRulesFingerprint(main, [hill, { ...cave, ...rules() }])).not.toBe(both);
    const labelled = { ...cave, ...rules({}, { places: [{ ...POINT, label: 'Brama' }] }) };
    expect(mapRulesFingerprint(main, [hill, labelled])).toBe(both);
  });

  it('hashes encoded terrains to the same fingerprint', async () => {
    const encoded = <Rules extends ReturnType<typeof rules>>({ terrain: decoded, ...rest }: Rules) => ({
      ...rest,
      terrain: encodeTerrain(decoded),
    });
    expect(await encodedRulesFingerprint(encoded(main), [encoded(hill), encoded(cave)])).toBe(both);
  });

  it('hashes for a room the main map and the order of the sub-maps, which a room never plays', () => {
    expect(roomRulesFingerprint(main, [])).toBe(mapRulesFingerprint(main));
    const room = roomRulesFingerprint(main, ['s1', 's2']);
    expect(room).not.toBe(roomRulesFingerprint(main, []));
    expect(roomRulesFingerprint(main, ['s2', 's1'])).not.toBe(room);
    expect(room).not.toBe(both);
  });
});
