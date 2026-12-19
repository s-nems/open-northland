import {
  EQUIP_MISC_PLACES,
  PLACED_CONDITION_FULL_PCT,
  PLACED_CONDITION_MIN_PCT,
  PLACED_HITPOINTS_MAX,
  PLACED_SCALE_FULL_PCT,
  PLACED_SCALE_MAX_PCT,
  PLACED_SCALE_MIN_PCT,
} from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { encodeLane } from '../../src/terrain/lanes.js';
import { shapeCache } from '../../src/validate/shape.js';
import { validateMap } from '../../src/validate/validate.js';
import {
  type Draft,
  draft,
  filesOf,
  meta,
  NAMES,
  originalMeta,
  PERSON,
  refusalsOf,
  rule,
  script,
  scriptWithRules,
  subMap,
  terrain,
} from './fixture.js';

describe('shape stage', () => {
  it('refuses a field its schema does not take, at the field', () => {
    expect(refusalsOf(draft({ script: script({ typeIds: [] }) }))).toEqual(['shape.invalid @ script']);
    const tooTall = script({ units: [{ id: 'u1', kind: 'signpost', hx: 1, hy: 1, seat: 20 }] });
    expect(refusalsOf(draft({ script: tooTall }))).toEqual(['shape.invalid @ script units.0.seat']);
  });

  it('refuses a weapon on a starting permit, whose schema takes none', () => {
    const permit = { seat: 0, kind: 'learnPermit', profession: 'soldier', weapon: 'pike' };
    const papers = script({ start: { papers: [permit], bans: [], weather: [] } });
    expect(refusalsOf(draft({ script: papers }))).toEqual(['shape.invalid @ script start.papers.0']);
  });

  it("refuses a person's equipment that holds nothing or more carried goods than a person carries", () => {
    const holding = (equipment: object) => draft({ script: script({ units: [{ ...PERSON, equipment }] }) });
    expect(refusalsOf(holding({}))).toEqual(['shape.invalid @ script units.0.equipment']);
    expect(refusalsOf(holding({ misc: new Array(EQUIP_MISC_PLACES + 1).fill('mead') }))).toEqual([
      'shape.listTooLong @ script units.0.equipment.misc',
    ]);
  });

  it("refuses a person's hit points or size past their bounds, a fraction, and full size written out", () => {
    const person = (body: object) => draft({ script: script({ units: [{ ...PERSON, ...body }] }) });
    expect(refusalsOf(person({ hitpoints: 9999, scalePct: PLACED_SCALE_MAX_PCT }))).toEqual([]);
    for (const body of [
      { hitpoints: 0 },
      { hitpoints: PLACED_HITPOINTS_MAX + 1 },
      { hitpoints: 2.5 },
      { scalePct: PLACED_SCALE_MIN_PCT - 1 },
      { scalePct: PLACED_SCALE_MAX_PCT + 1 },
      { scalePct: 120.5 },
      { scalePct: PLACED_SCALE_FULL_PCT },
    ]) {
      const [field] = Object.keys(body);
      expect(refusalsOf(person(body))).toEqual([`shape.invalid @ script units.0.${field}`]);
    }
  });

  it("refuses a building's condition past its bounds, a fraction, and full condition written out", () => {
    const building = (condition: object) =>
      draft({
        script: script({
          units: [
            {
              id: 'u1',
              kind: 'building',
              hx: 2,
              hy: 2,
              seat: 0,
              houseType: 'headquarters',
              set: 'viking',
              variant: 'ship',
              ...condition,
            },
          ],
        }),
      });
    expect(refusalsOf(building({ conditionPct: PLACED_CONDITION_MIN_PCT }))).toEqual([]);
    for (const conditionPct of [PLACED_CONDITION_MIN_PCT - 1, PLACED_CONDITION_FULL_PCT, 40.5])
      expect(refusalsOf(building({ conditionPct }))).toEqual(['shape.invalid @ script units.0.conditionPct']);
  });

  it('refuses on a converted original a result of ours, which only the editor writes', () => {
    const original = originalMeta('maps/dolina');
    const actions = [{ kind: 'equipPeople', people: 'untaggedPeople', good: 'mead' }, { kind: 'nothing' }];
    const equipping = scriptWithRules([rule('r1', [], actions)]);
    expect(refusalsOf(draft({ meta: original, script: equipping }))).toEqual([
      'shape.editorOnly @ script folders.0.rules.0.actions.0',
    ]);
    // A sub-map of an original is checked as its main map is.
    const listed = { ...original, subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] };
    const folders = [{ id: 'f1', rules: [rule('r1', [], actions.slice(0, 1))] }];
    const subMaps = { s1: subMap('s1', { script: script({ folders }, 's1') }) };
    expect(refusalsOf(draft({ meta: listed, subMaps }))).toEqual([
      'shape.editorOnly @ s1/script folders.0.rules.0.actions.0',
    ]);
    // A map made in the editor holds them.
    expect(refusalsOf(draft({ script: equipping }))).toEqual([]);
    // A kind of the original's results and ours is the result its line runs as.
    const ring = (style: string) => ({ kind: 'setAreaMarkers', area: 'a1', placed: true, step: 1, style });
    const rings = scriptWithRules([rule('r1', [], ['plain', 'magicCircle', 'fireCircle'].map(ring))]);
    expect(refusalsOf(draft({ meta: original, script: rings }))).toEqual([
      'shape.editorOnly @ script folders.0.rules.0.actions.2',
    ]);
    // A kind the original has too is refused only where the line runs as a result of ours; the test's
    // script holds no place, which the references stage says of each.
    const editorOnly = 'shape.editorOnly @ script folders.0.rules.0.actions.0';
    const sent = (destination: string | null) =>
      refusalsOf(
        draft({
          meta: original,
          script: scriptWithRules([
            rule('r1', [], [{ kind: 'sendGroup', group: 'untaggedPeople', destination }]),
          ]),
        }),
      );
    for (const destination of ['p1', null]) expect(sent(destination)).not.toContain(editorOnly);
    expect(sent('rt1')).toContain(editorOnly);
  });

  it('refuses a lane of the wrong length or with a value past its bound, naming the lane', () => {
    expect(refusalsOf(draft({ terrain: terrain({ elevation: encodeLane([0, 0, 0]) }) }))).toEqual([
      'shape.lane @ terrain elevation',
    ]);
    const ground = { names: ['meadow 01'], a: encodeLane([0, 0, 0, 1]), b: encodeLane([0, 0, 0, 0]) };
    expect(refusalsOf(draft({ terrain: terrain({ ground }) }))).toEqual(['shape.lane @ terrain ground.a']);
    const fish = [{ hx: 0, hy: 4, count: 5 }];
    expect(refusalsOf(draft({ terrain: terrain({ fish }) }))).toEqual(['shape.lane @ terrain fish']);
  });

  it("checks a sub-map's documents as it checks the main map's", () => {
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const subMaps = { s1: subMap('s1', { terrain: terrain({ height: 0 }, 's1') }) };
    expect(refusalsOf(draft({ meta: listed, subMaps }))).toEqual(['shape.invalid @ s1/terrain height']);
  });
});

describe('shape cache', () => {
  it('reads an unchanged document from the last check, parses a changed one anew and keeps no refusal', () => {
    const shapes = shapeCache();
    const check = (map: Draft) => validateMap(filesOf(map), NAMES, undefined, shapes);
    const first = check(draft());
    const again = check(draft());
    expect(again).toEqual(validateMap(filesOf(draft()), NAMES));
    expect(again.map?.main.terrain).toBe(first.map?.main.terrain);
    const moved = draft({ script: script({ units: [{ ...PERSON, hx: 2 }] }) });
    const changed = check(moved);
    expect(changed).toEqual(validateMap(filesOf(moved), NAMES));
    expect(changed.map?.main.script).not.toBe(again.map?.main.script);
    expect(changed.map?.main.terrain).toBe(first.map?.main.terrain);
    const refused = draft({ script: script({ typeIds: [] }) });
    for (let round = 0; round < 2; round++)
      expect(check(refused)).toEqual(validateMap(filesOf(refused), NAMES));
  });
});
