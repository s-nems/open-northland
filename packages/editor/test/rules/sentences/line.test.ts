import type { ActionLine, ConditionLine } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { TRAIT_PRESETS } from '../../../src/rules/catalogue.js';
import { blankResult } from '../../../src/rules/script/blank.js';
import { goalSentence, resultSentence } from '../../../src/rules/sentences/line.js';
import { type Sentence, sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext } from '../../support/rule-vocabulary.js';

const context = testContext();
const goal = (line: ConditionLine) => sentenceText(goalSentence(line, context));
const result = (line: ActionLine) => sentenceText(resultSentence(line, context));

const gaps = (sentence: Sentence) =>
  sentence.flatMap((part) => (part.kind === 'slot' && part.text === null ? [part.field] : []));

const spawn = {
  kind: 'spawnPeople',
  seat: 2,
  figure: { profession: 'smith' },
  point: 'p1',
  into: 'none',
  behavior: [] as never[],
  count: 8,
} as const satisfies ActionLine;

function optionalParts(sentence: Sentence) {
  return sentence.flatMap((part) => (part.kind === 'optional' ? [[part.field, part.shown]] : []));
}

describe('line sentences', () => {
  it('picks the plural form the count takes, and the many form for an unfilled count', () => {
    const population = (amount: number | null) => goal({ kind: 'inhabitantCount', seat: 2, count: amount });
    expect([1, 2, 5, 22, null].map(population)).toEqual([
      'inhabitantCount seat=2 (red) count=1 (one)',
      'inhabitantCount seat=2 (red) count=2 (few)',
      'inhabitantCount seat=2 (red) count=5 (many)',
      'inhabitantCount seat=2 (red) count=22 (few)',
      'inhabitantCount seat=2 (red) count=… (many)',
    ]);
  });

  it('hides an optional part at its neutral value and shows it otherwise', () => {
    expect(optionalParts(resultSentence(spawn, context))).toEqual([
      ['into', false],
      ['behavior', false],
    ]);
    const changed = resultSentence(
      { ...spawn, figure: { tribe: 'frank', profession: 'smith' }, into: 'gp200', behavior: ['walksSlowly'] },
      context,
    );
    expect(optionalParts(changed).every(([, shown]) => shown)).toBe(true);
    expect(sentenceText(changed)).toBe(
      'spawnPeople seat=2 (red) figure=job:smith of tribe:frank point="Beach" into="Wave" behavior=walksslowly count=8',
    );
  });

  it('shows a gap for an unfilled field the reading leaves out, until it is filled', () => {
    const { vocabulary } = context;
    const read = { on: 'goods of {seat} in {area}', off: 'goods on the ground in {area}' };
    const own = {
      ...context,
      vocabulary: { ...vocabulary, results: { ...vocabulary.results, addGoodsInArea: read } },
    };
    const goods = (seat: number | null) =>
      ({
        ...blankResult('addGoodsInArea'),
        seat,
        area: 'a1',
        amount: 2,
        good: 'wood',
        housesFirst: false,
      }) as ActionLine;
    expect(gaps(resultSentence(goods(null), own))).toEqual(['seat']);
    expect(gaps(resultSentence(goods(0), own))).toEqual([]);
  });

  it('names who a line makes by his job, another people beside it, and a monster by its people and form', () => {
    const made = (figure: (typeof spawn)['figure'] | { readonly species: string }) =>
      result({ ...spawn, figure } as ActionLine);
    expect(made({ profession: 'soldier', weapon: 'bow_long' } as never)).toContain(
      'figure=job:soldier_bow_long point',
    );
    expect(made({ species: 'weresnake' })).toContain('figure=tribe:weresnake point');
    expect(made({ species: 'weresnake_bear' })).toContain(
      'figure=tribe:weresnake as job:soldier_sword_long point',
    );
    expect(
      goal({
        kind: 'personCount',
        seat: 2,
        identity: { profession: 'civilian', sex: 'female' },
        count: 3,
        into: 'none',
      }),
    ).toContain('identity=job:woman');
  });

  it('reads a line in the reading its row picks', () => {
    expect(result({ kind: 'setRuleVisible', rule: 'r1', visible: false })).toBe(
      'setRuleVisible rule=#41 "Wave 2" (off)',
    );
    expect(result({ kind: 'revealArea', seat: 2, area: 'wholeMap' })).toContain('(wholeMap)');
    const landscape = { kind: 'placeObject', point: 'p1', object: 'stone', force: true } as const;
    expect(result({ ...landscape, size: 0 })).toContain('(clear)');
    expect(result({ ...landscape, size: 1 })).toBe(
      'placeObject point="Beach" object=landscape:stone (force)',
    );
    expect(result({ kind: 'clearInfoLine', seat: 'every', infoLine: 4 })).toBe(
      'clearInfoLine seat=20 (every player) infoLine=5 (every)',
    );
    const carried = { kind: 'peopleCarryEquipment', group: 'gp200', good: 'mead' } as const;
    expect(goal(carried)).toBe('peopleCarryEquipment group="Wave" good=good:mead (some)');
    expect(goal({ ...carried, members: 'every' })).toContain('(every)');
    const march = { kind: 'sendGroup', group: 'gp200', destination: 'rt1' } as const;
    const reading = (line: ActionLine) => result(line).split(' ').at(-1);
    expect(reading(march)).toBe('(peopleStay)');
    expect(reading({ ...march, destination: 'p1' })).toBe('(people)');
    expect(reading({ ...march, group: 'gv60', atEnd: 'loop' })).toBe('(vehiclesLoop)');
    expect(
      [
        { atEnd: 'loop' },
        { atEnd: 'backAndForth' },
        { fromEnd: true },
        { fromEnd: true, atEnd: 'loop' },
        { fromEnd: true, atEnd: 'backAndForth' },
      ].map((fields) => reading({ ...march, ...fields } as ActionLine)),
    ).toEqual([
      '(peopleLoop)',
      '(peopleBackAndForth)',
      '(peopleStayFromEnd)',
      '(peopleLoopFromEnd)',
      '(peopleBackAndForthFromEnd)',
    ]);
  });

  it("names whose units a counting info line counts, and leaves out its reader's own", () => {
    const line = {
      kind: 'showInfoSoldierCountInArea',
      seat: 'every',
      infoLine: 0,
      text: 't1',
      area: 'a1',
      secondNumber: 0,
    } as const satisfies ActionLine;
    expect(result(line)).not.toContain('countedSeat');
    expect(result({ ...line, countedSeat: 2 })).toContain('countedSeat=2');
    expect(result({ ...line, countedSeat: 'enemies' })).toContain('countedSeat=their enemies');
    expect(result({ ...line, countedSeat: 'enemies' })).toContain('(everyEnemies)');
  });

  it('names places, groups and rules by their label, and by their numbers without one', () => {
    expect(goal({ kind: 'groupInArea', group: 'gv60', area: 'a1' })).toBe(
      'groupInArea group=no. 60 area=120, 88 (range 3 hexes (few)) (vehicles)',
    );
    expect(result({ kind: 'switchOnRule', rule: 'r2' })).toBe('switchOnRule rule=#7');
    expect(result({ kind: 'sendGroup', group: 'gp200', destination: 'rt1' })).toContain(
      'destination=4, 6 to 30, 22 (peopleStay)',
    );
    expect(goal({ kind: 'groupInArea', group: 'untaggedPeople', area: 'a1' })).toBe(
      'groupInArea group=0 (untagged people) area=120, 88 (range 3 hexes (few)) (people)',
    );
    expect(goal({ kind: 'groupInArea', group: 'untaggedVehicles', area: 'a1' })).toBe(
      'groupInArea group=0 (untagged vehicles) area=120, 88 (range 3 hexes (few)) (vehicles)',
    );
    const renumbered = { kind: 'groupPeopleOfSeat', seat: 2, into: 'none' } as const;
    expect(result(renumbered)).toContain('into=0 (no group)');
    expect(result({ kind: 'switchOnRule', rule: 'r9' })).toBe('switchOnRule rule=r9');
  });

  it('writes times, info lines, traits and chest kinds as the reader counts them', () => {
    const quake = (seconds: number) => result({ kind: 'startEarthquake', seconds });
    expect([605, 600, 45].map(quake)).toEqual([
      'startEarthquake seconds=10 min 5 s',
      'startEarthquake seconds=10 min',
      'startEarthquake seconds=45 s',
    ]);
    const flag = { kind: 'setPeopleBehavior', people: 'gp200', active: true } as const;
    const guard = TRAIT_PRESETS.find((preset) => preset.name === 'guard')?.traits ?? [];
    expect(result({ ...flag, behavior: [...guard] })).toContain('behavior=guard');
    expect(result({ ...flag, behavior: ['walksSlowly', 'hiddenFromAnimals'] })).toContain(
      'behavior=walksslowly, hiddenfromanimals',
    );
    expect(result({ ...flag, behavior: ['walksSlowly', 'bit10', 'bit31'] })).toContain(
      'behavior=walksslowly, other (2147484672)',
    );
    const animal = {
      kind: 'spawnAnimal',
      seat: 'wild',
      species: 'wolves',
      age: 'adult',
      point: 'p1',
      into: 'none',
    } as const;
    expect(result({ ...animal, behavior: ['neverBreeds', 'takesNoDamage'] })).toContain(
      'behavior=neverbreeds, takesnodamage',
    );
    const chest = { kind: 'dropChest', point: 'anywhere' } as const;
    expect(result({ ...chest, chestContents: ['soldiers', 'goods', 'potions'] })).toBe(
      'dropChest chestContents=soldiers, goods, potions point=anywhere (anywhere)',
    );
    expect(result({ ...chest, chestContents: [] })).toContain('chestContents=none');
  });

  it("reads a building as its house type, and takes a sound's name and a separate map's numbers", () => {
    const house = {
      kind: 'spawnBuilding',
      seat: 2,
      houseType: 'smithy',
      set: 'viking',
      stage: 1,
      built: true,
      point: 'p1',
    } as const;
    expect(result({ ...house, into: 'none' })).toBe(
      'spawnBuilding seat=2 (red) houseType=houseType:smithy point="Beach" (on)',
    );
    expect(result({ kind: 'playSound', sound: 'openWoodenChest', point: 'p1' })).toContain(
      'sound="Magic Horn"',
    );
    expect(result({ kind: 'playSound', sound: 'shovelClay', point: 'p1' })).toContain('sound=shovelClay');
    expect(result({ kind: 'unlockMap', map: { campaign: 2, mission: 5 } })).toBe('unlockMap map=5 of 2');
  });
});

describe('a condition that says not', () => {
  it('reads in its kind words as failing, or behind the words that deny it', () => {
    expect(goal({ kind: 'soldierCount', seat: 2, count: 3, not: true })).toBe(
      'not soldierCount seat=2 (red) count=3 (few)',
    );
    expect(goal({ kind: 'seatMet', seer: 2, seen: 1, not: true })).toBe(
      `not so: ${goal({ kind: 'seatMet', seer: 2, seen: 1 })}`,
    );
  });

  it('names a counter and every rule a list draws among', () => {
    expect(goal({ kind: 'counterIs', counter: 'ct1', comparison: 'atMost', value: -2 })).toBe(
      'counterIs counter="Waves" value=-2 (atMost)',
    );
    expect(result({ kind: 'switchOnRandomRules', rules: ['r1', 'r2'], count: 1 })).toBe(
      'switchOnRandomRules rules=#41 "Wave 2", #7 count=1 (one)',
    );
  });
});
