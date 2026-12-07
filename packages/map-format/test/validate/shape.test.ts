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
import {
  draft,
  meta,
  multiplayerMeta,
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
    const tooTall = script({ units: [{ id: 'u1', kind: 'signpost', hx: 1, hy: 1, seat: 16 }] });
    expect(refusalsOf(draft({ script: tooTall }))).toEqual(['shape.invalid @ script units.0.seat']);
  });

  it('refuses a lobby table on a map not listed for multiplayer and on a sub-map', () => {
    const lobby = { offers: [] };
    expect(refusalsOf(draft({ script: script({ lobby }), meta: multiplayerMeta() }))).toEqual([]);
    expect(refusalsOf(draft({ script: script({ lobby }) }))).toEqual(['shape.invalid @ script lobby']);
  });

  it('refuses a weapon on a line that permits, discovers or asks of a profession, and on a permit', () => {
    const armed = { profession: 'soldier', weapon: 'pike' };
    const allow = rule('r0', [], [{ kind: 'allowProfession', seat: 0, figure: armed }]);
    expect(refusalsOf(draft({ script: scriptWithRules([allow]) }))).toEqual([
      'shape.invalid @ script folders.0.rules.0.actions.0.figure.weapon',
    ]);
    const spawn = rule(
      'r0',
      [],
      [{ kind: 'spawnPeople', seat: 0, figure: armed, count: 1, point: 'p1', into: 'none' }],
    );
    expect(refusalsOf(draft({ script: scriptWithRules([spawn]) }))).not.toContain(
      'shape.invalid @ script folders.0.rules.0.actions.0.figure.weapon',
    );
    const permit = { seat: 0, kind: 'learnPermit', ...armed };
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
  });

  it('refuses a siege on a map that is no converted original', () => {
    const siege = {
      stronghold: { seat: 0, houseType: 'keep', at: { hx: 2, hy: 2 }, range: 3 },
      tribe: 'viking',
      soldierMix: [{ weight: 1 }],
      attacks: {
        launches: [{ landPeople: 4, ships: 0, atSeconds: 600 }],
        repeat: { everySeconds: 900, waves: [{ landPeople: 5, ships: 0 }] },
        endDeadPct: 60,
        endAfterSeconds: 600,
        targets: [{ seat: 1, raider: 2, at: { hx: 4, hy: 4 } }],
      },
      guard: {
        base: 10,
        perSeatStep: 2,
        stepSeconds: 300,
        perSeatMax: 20,
        refill: { everySeconds: 60, basePeople: 2, stepPeople: 1, stepSeconds: 300, maxPeople: 6 },
      },
    };
    const besieged = script({ modules: { siege } });
    expect(refusalsOf(draft({ script: besieged }))).toEqual(['shape.originalOnly @ script modules.siege']);
    const listed = meta({ subMaps: [{ id: 's1', title: { pol: 'Jaskinia' } }] });
    const subMaps = { s1: subMap('s1', { script: script({ modules: { siege } }, 's1') }) };
    expect(refusalsOf(draft({ meta: listed, subMaps }))).toEqual([
      'shape.originalOnly @ s1/script modules.siege',
    ]);
    // A converted original holds one.
    const original = refusalsOf(draft({ meta: originalMeta('maps/forteca'), script: besieged }));
    expect(original.filter((found) => found.startsWith('shape.'))).toEqual([]);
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
