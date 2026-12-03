import { describe, expect, it } from 'vitest';
import type { ValidationStage } from '../../src/validate/findings.js';
import { mapDocumentWarnings, mapStageRefusals, validateMap } from '../../src/validate/validate.js';
import {
  type Draft,
  draft,
  filesOf,
  meta,
  NAMES,
  originalMeta,
  PERSON,
  SEAT,
  script,
  terrain,
  textsDocument,
} from './fixture.js';

const validate = (map: Draft) => validateMap(filesOf(map), NAMES);

const MIB = 1024 * 1024;
const oversizedPicture = { type: 'image/png', bytes: new Uint8Array(2 * MIB + 1) } as const;
const LISTED = { id: '0123456789abcdef', type: 'audio/ogg', bytes: 8 };
const POINT = { id: 'p1', kind: 'point', hx: 1, hy: 1 };
const RULE = { id: 'r1', active: true, require: 'all', conditions: [], actions: [] };
const newerStrings = { ...textsDocument(), header: { ...textsDocument().header, format: 2 } };

/** One way to fail each stage, in stage order, with the reason it gives. No two touch one field. */
const BREAKS: readonly (readonly [ValidationStage, string, Partial<Draft>, object])[] = [
  ['size', 'size.assetTooLarge', { assets: { '00000000000000aa': oversizedPicture } }, {}],
  ['version', 'version.newer', { texts: newerStrings }, {}],
  ['parse', 'parse.invalidJson', { briefing: '{"header":' }, {}],
  ['shape', 'shape.invalid', { terrain: terrain({ width: 0 }) }, {}],
  ['identity', 'identity.repeatedId', {}, { places: [POINT, POINT] }],
  [
    'references',
    'references.dangling',
    {},
    { groups: [{ id: 'g1', kind: 'people', number: 1, name: 't9' }] },
  ],
  [
    'contentNames',
    'contentNames.missing',
    {},
    { start: { papers: [{ seat: 0, kind: 'placeHouse', houseType: 'castle' }], bans: [], weather: [] } },
  ],
  ['fit', 'fit.offMap', {}, { units: [{ ...PERSON, hx: 99 }] }],
  ['assets', 'assets.missing', { meta: meta({ assets: [LISTED] }) }, {}],
  ['playable', 'playable.personSeatWithoutUnit', {}, { seats: [SEAT, { ...SEAT, seat: 1, color: 'red' }] }],
];

/** The valid map with every break of `stages` applied. */
function broken(...stages: readonly ValidationStage[]): Draft {
  const breaks = BREAKS.filter(([stage]) => stages.includes(stage));
  const fields = Object.assign({}, ...breaks.map(([, , , scriptFields]) => scriptFields));
  return draft(Object.assign({ script: script(fields) }, ...breaks.map(([, , files]) => files)));
}

describe('map validation', () => {
  it('accepts a map whose every stage passes, and hands back its documents', () => {
    const result = validate(draft());
    expect(result).toMatchObject({ ok: true, warnings: [] });
    expect(result.map?.main.terrain.elevation).toEqual(new Uint8Array(4));
    expect(result.map?.main.script.seats).toEqual([SEAT]);
  });

  it('refuses at the first failing stage with its reason, and runs no later stage', () => {
    for (const [index, [stage, reason]] of BREAKS.entries()) {
      const result = validate(broken(...BREAKS.slice(index).map(([later]) => later)));
      expect(result.ok ? 'accepted' : result.stage, stage).toBe(stage);
      expect(result.ok ? [] : result.refusals.map((refusal) => refusal.reason), stage).toEqual([reason]);
    }
  });

  it('hands back the documents of a map refused after the shape stage, for the editor to open as a draft', () => {
    expect(validate(broken('shape'))).toMatchObject({ ok: false, map: null });
    const references = validate(broken('references'));
    expect(references.ok).toBe(false);
    expect(references.map?.main.script.groups[0]?.id).toBe('g1');
  });

  it('lets a converted original through the content name and playable stages, and no other', () => {
    const unplayable = { seats: [{ ...SEAT, tribe: 'martian', control: 'computer' }] };
    const original = originalMeta('maps/dolina');
    expect(validate(draft({ script: script(unplayable), meta: original })).ok).toBe(true);
    expect(validate(draft({ script: script(unplayable) }))).toMatchObject({
      ok: false,
      stage: 'contentNames',
    });
    const offMap = script({ ...unplayable, units: [{ ...PERSON, hx: 99 }] });
    expect(validate(draft({ script: offMap, meta: original }))).toMatchObject({ ok: false, stage: 'fit' });
  });

  it('asks a room copy for the main map alone, and a whole copy for every listed sub-map', () => {
    const listed = draft({ meta: meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] }) });
    const whole = filesOf(listed);
    expect(validateMap(whole, NAMES)).toMatchObject({ ok: false, stage: 'parse' });
    const room = validateMap({ copy: 'room', documents: whole.documents, assets: null }, NAMES);
    expect(room.ok).toBe(true);
    expect(room.map?.subMaps.size).toBe(0);
  });

  it('gives the editor every stage that refuses a parsed map, where a load stops at the first', () => {
    const result = validate(broken('references', 'fit', 'playable'));
    expect(result).toMatchObject({ ok: false, stage: 'references' });
    if (result.map === null) throw new Error('the map did not parse');
    const stages = mapStageRefusals(result.map, new Map(), NAMES);
    expect(stages.map(({ stage, refusals }) => [stage, refusals.map((refusal) => refusal.reason)])).toEqual([
      ['references', ['references.dangling']],
      ['fit', ['fit.offMap']],
      ['playable', ['playable.personSeatWithoutUnit']],
    ]);
    expect(mapStageRefusals(result.map, null, NAMES)).toEqual(stages);
  });

  it('gives the editor the warnings of a parsed map whatever stage refuses it', () => {
    const misread = { kind: 'removeAnimals', animals: 'g1' };
    const rules = { folders: [{ id: 'f1', rules: [{ ...RULE, actions: [misread] }] }] };
    const groups = [{ id: 'g1', kind: 'buildings', number: 1 }];
    const result = validate(draft({ script: script({ ...rules, groups, units: [{ ...PERSON, hx: 99 }] }) }));
    expect(result).toMatchObject({ ok: false, stage: 'fit' });
    if (result.map === null) throw new Error('the map did not parse');
    expect(mapDocumentWarnings(result.map, NAMES)).toEqual({
      warnings: [expect.objectContaining({ warning: 'script.animalsReadBuildings' })],
      omittedWarnings: 0,
    });
  });

  it('skips the asset stage for a copy that came without its asset files', () => {
    const listed = meta({ assets: [LISTED] });
    expect(validate(draft({ meta: listed }))).toMatchObject({ ok: false, stage: 'assets' });
    expect(validate(draft({ meta: listed, assets: null })).ok).toBe(true);
  });
});
