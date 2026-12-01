import { MISSION_TELEPORT_HUMANS } from '@open-northland/data';
import type { GoalLine, ResultLine } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  entrySentence,
  goalSentence,
  resultSentence,
  shortcutSentence,
} from '../../../src/rules/sentences/line.js';
import { type Sentence, sentenceText } from '../../../src/rules/sentences/sentence.js';
import { testContext, testNames, testVocabulary } from '../../support/rule-vocabulary.js';

const context = testContext();
const goal = (line: GoalLine) => sentenceText(goalSentence(line, context));
const result = (line: ResultLine) => sentenceText(resultSentence(line, context));

const spawn = {
  op: 'SetHumanX',
  player: 2,
  tribe: 'viking',
  job: 'smith',
  point: 'p1',
  people: 'none',
  behaviour: 0,
  count: 8,
} as const satisfies ResultLine;

function optionalParts(sentence: Sentence) {
  return sentence.flatMap((part) => (part.kind === 'optional' ? [[part.field, part.shown]] : []));
}

describe('line sentences', () => {
  it('picks the plural form the count takes, and the many form for an unfilled count', () => {
    const population = (amount: number | null) => goal({ op: 'Population', player: 2, amount });
    expect([1, 2, 5, 22, null].map(population)).toEqual([
      'Population player=2 (red) amount=1 (one)',
      'Population player=2 (red) amount=2 (few)',
      'Population player=2 (red) amount=5 (many)',
      'Population player=2 (red) amount=22 (few)',
      'Population player=2 (red) amount=… (many)',
    ]);
  });

  it('hides an optional part at its neutral value and shows it otherwise', () => {
    expect(optionalParts(resultSentence(spawn, context))).toEqual([
      ['tribe', false],
      ['people', false],
      ['behaviour', false],
    ]);
    const changed = resultSentence({ ...spawn, tribe: 'frank', people: 'g1', behaviour: 512 }, context);
    expect(optionalParts(changed).every(([, shown]) => shown)).toBe(true);
    expect(sentenceText(changed)).toBe(
      'SetHumanX player=2 (red) tribe=tribe:frank job=job:smith point="Beach" people="Wave" behaviour=walks_slowly count=8',
    );
  });

  it('shows an optional part whose reference was emptied, as a gap', () => {
    const parts = resultSentence({ ...spawn, people: null }, context);
    expect(optionalParts(parts)).toContainEqual(['people', true]);
    expect(sentenceText(parts)).toContain('people=…');
  });

  it('hides a tribe beside a seat that is not filled yet', () => {
    const blank = { ...spawn, player: null, tribe: null };
    expect(optionalParts(resultSentence(blank, context))).toContainEqual(['tribe', false]);
  });

  it('reads a weather density as its percent, a tint by its row and a limit of all in words', () => {
    const weather = { op: 'SetWeather', square: 'sq1', snow: true } as const;
    expect(result({ ...weather, density: 0 })).toContain('(clear)');
    expect(result({ ...weather, density: 50 })).toContain('(snow)');
    // A density counts hundredths of the full one.
    expect(result({ ...weather, density: 50 })).toContain('density=50%');
    const tint = { op: 'SetVertexColor', area: 'a1', tint: 53 } as const;
    expect(result(tint)).toContain('tint=tint 53');
    expect(result({ ...tint, tint: 0 })).toContain('tint=no tint');
    const handover = {
      op: 'ChangeAnimalPlayerIdInArea',
      player: 'wild',
      species: 'wolves',
      area: 'a1',
      otherPlayer: 2,
    } as const;
    expect(result({ ...handover, limit: 12 })).toContain('limit=up to 12 ');
    expect(result({ ...handover, limit: 'all' })).toContain('limit=all ');
  });

  it('reads a line in the reading its row picks', () => {
    expect(result({ op: 'SetVisible', rule: 'r1', visible: false })).toBe('SetVisible rule="Wave 2" (off)');
    expect(result({ op: 'ExploreArea', player: 2, area: 'wholeMap' })).toContain('(wholeMap)');
    const landscape = { op: 'SetLandscape', point: 'p1', landscape: 'stone', force: true } as const;
    expect(result({ ...landscape, size: 0 })).toContain('(clear)');
    expect(result({ ...landscape, size: 1 })).toBe(
      'SetLandscape point="Beach" landscape=landscape:stone (force)',
    );
    expect(result({ op: 'InfoClear', player: 'every', line: 4 })).toBe(
      'InfoClear player=20 (every player) line=5 (every)',
    );
  });

  it('names places, groups and rules by their label, and by their numbers without one', () => {
    expect(goal({ op: 'FindPosByHumans', people: 'g2', area: 'a1' })).toBe(
      'FindPosByHumans people=no. 60 area=120, 88 (range 3 hexes (few))',
    );
    expect(result({ op: 'ActivateMission', rule: 'r2' })).toBe('ActivateMission rule=#7');
    expect(goal({ op: 'HumansDied', people: 'untagged' })).toBe('HumansDied people=0 (untagged)');
    const renumbered = { op: 'ChangeMissionIdOfPlayer', player: 2, people: 'none' } as const;
    expect(result(renumbered)).toContain('people=0 (no group)');
    expect(result({ op: 'ActivateMission', rule: 'r9' })).toBe('ActivateMission rule=r9');
  });

  it('writes times, info lines, traits and chest kinds as the reader counts them', () => {
    const quake = (seconds: number) => result({ op: 'StartEarthQuake', seconds });
    expect([605, 600, 45].map(quake)).toEqual([
      'StartEarthQuake seconds=10 min 5 s',
      'StartEarthQuake seconds=10 min',
      'StartEarthQuake seconds=45 s',
    ]);
    const flag = { op: 'SetHumanBehaviourFlag', people: 'g1', on: true } as const;
    expect(result({ ...flag, behaviour: 272507 })).toContain('behaviour=guard');
    expect(result({ ...flag, behaviour: 512 | 8192 })).toContain(
      'behaviour=walks_slowly, hidden_from_animals',
    );
    expect(result({ ...flag, behaviour: 2 ** 9 + 2 ** 10 + 2 ** 31 })).toContain(
      'behaviour=walks_slowly, other (2147484672)',
    );
    const animal = {
      op: 'SetAnimal',
      player: 'wild',
      species: 'wolves',
      age: 'adult_animal',
      point: 'p1',
      animals: 'none',
    } as const;
    expect(result({ ...animal, behaviour: 2 | 8 })).toContain('behaviour=never_breeds, takes_no_damage');
    expect(result({ op: 'SetRandomChestOnRandomPos', chestKinds: 1 + 8 + 64 })).toBe(
      'SetRandomChestOnRandomPos chestKinds=soldiers, goods, potions',
    );
    expect(result({ op: 'SetRandomChestOnRandomPos', chestKinds: 0 })).toContain('chestKinds=none');
  });

  it("takes a building's level, a sound's name and a separate map's numbers", () => {
    const house = { op: 'SetHouse', player: 2, house: 'smithy', level: 1, built: true, point: 'p1' } as const;
    expect(result({ ...house, buildings: 'none' })).toBe(
      'SetHouse player=2 (red) house=smithy L1 point="Beach" (on)',
    );
    expect(result({ op: 'PlaySound', sound: 56, point: 'p1' })).toContain('sound="Magic Horn"');
    expect(result({ op: 'PlaySound', sound: 7, point: 'p1' })).toContain('sound=7');
    expect(result({ op: 'AllowMap', map: { campaign: 2, mission: 5 } })).toBe('AllowMap map=5 of 2');
  });

  it('fills the numbers a template names beside the fields', () => {
    expect(goal({ op: 'RandomTimeGone', seconds: 61 })).toBe('RandomTimeGone seconds=1 min 1 s half=30 s');
    expect(result({ op: 'MoveHuman', people: 'g1', point: 'p1' })).toBe(
      `MoveHuman people="Wave" point="Beach" most=${MISSION_TELEPORT_HUMANS} (many)`,
    );
  });

  it('reads a marker taken away without the point it has none of', () => {
    expect(result({ op: 'SetGuiMarker', marker: 3, point: 'p1' })).toBe(
      'SetGuiMarker marker=3 point="Beach" (place)',
    );
    expect(result({ op: 'SetGuiMarker', marker: 3, point: 'clear' })).toContain('(clear)');
  });

  it('reads a text in the shown language, and says so when it has none', () => {
    const show = { op: 'InfoShowString', player: 2, line: 0 } as const;
    expect(result({ ...show, text: 't1' })).toContain('text="Hello"');
    expect(result({ ...show, text: 't2' })).toContain('text=(no text)');
  });

  it('gives a picker entry its gaps and hides its optional parts, the people entry one person', () => {
    expect(sentenceText(entrySentence({ table: 'results', op: 'SetHumanX' }, context))).toBe(
      'SetHuman player=… job=… point=… count=1',
    );
    expect(sentenceText(entrySentence({ table: 'shortcuts', op: 'unlockHouse' }, context))).toBe(
      'unlockHouse player=… houseType=…',
    );
  });

  it('reads a shortcut from its first line and refuses any other', () => {
    const allow = { op: 'AllowHouse', player: 2, tribe: 'frank', houseType: 'barracks' } as const;
    expect(sentenceText(shortcutSentence('unlockHouse', allow, context))).toBe(
      'unlockHouse player=2 (red) tribe=tribe:frank houseType=houseType:barracks',
    );
    expect(() => shortcutSentence('unlockHouse', { ...allow, op: 'EnableHouse' }, context)).toThrow(
      'AllowHouse',
    );
  });

  it('shows a seat without a roster entry by its number', () => {
    const names = testNames({ seatName: () => undefined });
    const sentence = goalSentence(
      { op: 'PlayerDied', player: 9 },
      { ...context, names, vocabulary: testVocabulary() },
    );
    expect(sentenceText(sentence)).toBe('PlayerDied player=9');
  });

  it('leaves the asides out of a line when the context is brief', () => {
    const vocabulary = testVocabulary();
    const words = {
      ...vocabulary,
      goals: { ...vocabulary.goals, PlayerDied: 'player {player} is out (lost every man)' },
    };
    const line = { op: 'PlayerDied', player: 2 } as const;
    expect(sentenceText(goalSentence(line, { ...context, vocabulary: words }))).toBe(
      'player 2 (red) is out (lost every man)',
    );
    expect(sentenceText(goalSentence(line, { ...context, vocabulary: words, brief: true }))).toBe(
      'player 2 (red) is out',
    );
  });
});
