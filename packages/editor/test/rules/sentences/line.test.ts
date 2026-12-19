import { MISSION_TELEPORT_HUMANS } from '@open-northland/data';
import { type ActionLine, type ConditionLine, NEUTRAL_TINT_COLOUR } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { TRAIT_PRESETS } from '../../../src/rules/catalogue.js';
import { blankResult } from '../../../src/rules/script/blank.js';
import {
  entrySentence,
  goalSentence,
  resultSentence,
  shortcutSentence,
} from '../../../src/rules/sentences/line.js';
import { type Sentence, sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext, testNames, testVocabulary } from '../../support/rule-vocabulary.js';

const context = testContext();
const goal = (line: ConditionLine) => sentenceText(goalSentence(line, context));
const result = (line: ActionLine) => sentenceText(resultSentence(line, context));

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

  it('shows an optional part whose reference was emptied, as a gap', () => {
    const parts = resultSentence({ ...spawn, into: null }, context);
    expect(optionalParts(parts)).toContainEqual(['into', true]);
    expect(sentenceText(parts)).toContain('into=…');
  });

  it('says nothing of groups for a count that keeps them, and whether one joins a group or leaves its own', () => {
    const count = { kind: 'buildingCount', seat: 2, houseType: 'house', count: 1 } as const;
    expect(goal({ ...count, into: 'keep' })).toBe(
      'buildingCount seat=2 (red) houseType=houseType:house count=1 (join)',
    );
    expect(goal({ ...count, into: 'gp200' })).toContain('into="Wave" (join)');
    expect(goal({ ...count, into: 'none' })).toContain('into=their groups (leave)');
  });

  it('hides a tribe beside a seat that is not filled yet', () => {
    const blank = { ...blankResult('spawnVehicle'), seat: null };
    expect(optionalParts(resultSentence(blank, context))).toContainEqual(['tribe', false]);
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

  it('tells apart by sex two civilians whose jobs share a name, as the babies, and no others', () => {
    // The content names both babies alike, as the game does; the children keep names of their own.
    const shared = (kind: string, name: string) => (name.startsWith('baby_') ? 'Baby' : `${kind}:${name}`);
    const names = testNames({ content: shared });
    const read = (figure: object) =>
      sentenceText(resultSentence({ ...spawn, seat: 3, figure } as ActionLine, { ...context, names }));
    expect(read({ profession: 'civilian', stage: 'baby', sex: 'female' })).toContain(
      'figure=Baby, girl point',
    );
    expect(read({ tribe: 'viking', profession: 'civilian', stage: 'baby' })).toContain(
      'figure=Baby, boy of tribe:viking point',
    );
    expect(read({ profession: 'civilian', stage: 'child', sex: 'female' })).toContain(
      'figure=job:child_female point',
    );
  });

  it('reads a weather density as its percent, a tint by its colour and a limit of all in words', () => {
    const weather = { kind: 'setWeather', square: 'sq1', weather: 'snow' } as const;
    expect(result({ ...weather, density: 0 })).toContain('(clear)');
    expect(result({ ...weather, density: 5000 })).toContain('(snow)');
    // A density counts hundredths of the full one in hundreds.
    expect(result({ ...weather, density: 5000 })).toContain('density=50%');
    const tint = { kind: 'tintArea', area: 'a1', tint: '#675e57', landOnly: false } as const;
    expect(result(tint)).toContain('tint=#675e57');
    expect(result({ ...tint, tint: NEUTRAL_TINT_COLOUR })).toContain('tint=no tint');
    const handover = {
      kind: 'transferAnimalsInArea',
      from: 'wild',
      species: 'wolves',
      area: 'a1',
      to: 2,
    } as const;
    expect(result({ ...handover, limit: 12 })).toContain('limit=up to 12 ');
    expect(result({ ...handover, limit: 'all' })).toContain('limit=all ');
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

  it('fills the numbers a template names beside the fields', () => {
    expect(goal({ kind: 'randomTimePassed', seconds: 61 })).toBe(
      'randomTimePassed seconds=1 min 1 s half=30 s (half)',
    );
    expect(goal({ kind: 'randomTimePassed', seconds: 61, minSeconds: 20 })).toBe(
      'randomTimePassed seconds=1 min 1 s minSeconds=20 s half=30 s (bounded)',
    );
    expect(result({ kind: 'teleportPeople', people: 'gp200', point: 'p1' })).toBe(
      `teleportPeople people="Wave" point="Beach" most=${MISSION_TELEPORT_HUMANS} (many)`,
    );
  });

  it("reads a seat's casualty tally in place of a number, with no area beside it", () => {
    expect(
      result({ kind: 'setCounter', counter: 'ct1', value: { kind: 'peopleKilled', seat: 2 } }),
    ).toContain('value=the people killed 2 (red)');
  });

  it('reads a marker taken away without the point it has none of', () => {
    expect(result({ kind: 'setScreenMarker', marker: 3, point: 'p1' })).toBe(
      'setScreenMarker marker=3 point="Beach" (place)',
    );
    expect(result({ kind: 'setScreenMarker', marker: 3, point: 'clear' })).toContain('(clear)');
  });

  it('reads a text in the shown language, and says so when it has none', () => {
    const show = { kind: 'showInfoText', seat: 2, infoLine: 0 } as const;
    expect(result({ ...show, text: 't1' })).toContain('text="Hello"');
    expect(result({ ...show, text: 't2' })).toContain('text=(no text)');
  });

  it('gives a picker entry its gaps and hides its optional parts, the people entry one person', () => {
    expect(sentenceText(entrySentence({ table: 'results', kind: 'spawnPeople' }, context))).toBe(
      'spawnPeople seat=… figure=… point=… count=1',
    );
    expect(sentenceText(entrySentence({ table: 'shortcuts', kind: 'unlockHouse' }, context))).toBe(
      'unlockHouse seat=… houseType=…',
    );
  });

  it('reads a shortcut from its first line and refuses any other', () => {
    const allow = { kind: 'allowHouseType', seat: 2, tribe: 'frank', houseType: 'barracks' } as const;
    expect(sentenceText(shortcutSentence('unlockHouse', allow, context))).toBe(
      'unlockHouse seat=2 (red) tribe=tribe:frank houseType=houseType:barracks',
    );
    expect(() => shortcutSentence('unlockHouse', { ...allow, kind: 'discoverHouseType' }, context)).toThrow(
      'allowHouseType',
    );
  });

  it('shows a seat without a roster entry by its number', () => {
    const names = testNames({ seatName: () => undefined });
    const sentence = goalSentence(
      { kind: 'seatDefeated', seat: 9 },
      { ...context, names, vocabulary: testVocabulary() },
    );
    expect(sentenceText(sentence)).toBe('seatDefeated seat=9');
  });

  it('leaves the asides out of a line when the context is brief', () => {
    const vocabulary = testVocabulary();
    const words = {
      ...vocabulary,
      goals: { ...vocabulary.goals, seatDefeated: 'player {seat} is out (lost every man)' },
    };
    const line = { kind: 'seatDefeated', seat: 2 } as const;
    expect(sentenceText(goalSentence(line, { ...context, vocabulary: words }))).toBe(
      'player 2 (red) is out (lost every man)',
    );
    expect(sentenceText(goalSentence(line, { ...context, vocabulary: words, brief: true }))).toBe(
      'player 2 (red) is out',
    );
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
