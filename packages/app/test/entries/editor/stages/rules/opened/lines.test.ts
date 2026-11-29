import type { Rule } from '@open-northland/data/map-format';
import { type RuleSituation, type SentenceContext, sentenceText } from '@open-northland/editor/rules';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CHECK_SECONDS,
  polishPlural,
  testNames,
} from '../../../../../../../editor/test/support/rule-vocabulary.js';
import {
  actionLines,
  changedWords,
  conditionLines,
  type EquipmentLines,
  emptySlots,
} from '../../../../../../src/entries/editor/stages/rules/opened/lines.js';
import { optionalLabel } from '../../../../../../src/entries/editor/stages/rules/sentence-view.js';
import { loadEditorMessages } from '../../../../../../src/i18n/editor/index.js';

let context: SentenceContext;
beforeAll(async () => {
  const words = await loadEditorMessages('pol');
  context = {
    vocabulary: words.rules.vocabulary,
    names: testNames(),
    plural: polishPlural,
    checkSeconds: CHECK_SECONDS,
  };
});

const ONCE: RuleSituation = { switchedOnAgain: false };
/** Equipment no line offers. */
const UNEQUIPPED: EquipmentLines = { offer: () => 'none', refused: { text: '', tip: '' } };
const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r9',
  active: true,
  visible: false,
  require: 'all',
  conditions: [],
  actions: [],
  ...fields,
});

describe('the lines of the opened rule', () => {
  it('reads a shortcut pair as one row from its first line, the switch beside it saying the rest', () => {
    const lines = actionLines(
      rule({
        actions: [
          { op: 'SetDiplomacy', player: 2, otherPlayer: 3, stance: 'friend' },
          { op: 'SetDiplomacy', player: 3, otherPlayer: 2, stance: 'friend' },
          { op: 'AllowHouse', player: 2, tribe: 'viking', houseType: 'barracks' },
        ],
      }),
      ONCE,
      context,
      UNEQUIPPED,
    );
    expect(lines.map((line) => [line.index, line.names, line.shortcut])).toEqual([
      [0, ['SetDiplomacy', 'SetDiplomacy'], { shortcut: 'bothWays', on: true }],
      [2, ['AllowHouse'], { shortcut: 'unlockHouse', on: false }],
    ]);
    expect(sentenceText(lines[0]?.sentence ?? [])).toBe(
      'ustaw stosunek gracza 2 (red) wobec gracza 3 (yellow): friend',
    );
    expect(lines[0]?.seat('player')).toBe(2);
    expect(lines[0]?.seat('stance')).toBeUndefined();
  });

  it('marks the pause of a repeating rule and reads its time as the pause', () => {
    const lines = conditionLines(
      rule({
        repeat: true,
        conditions: [
          { op: 'PlayerDied', player: 2 },
          { op: 'TimeGone', seconds: 60 },
        ],
      }),
      ONCE,
      context,
    );
    expect(lines.map((line) => line.pause)).toEqual([false, true]);
    expect(sentenceText(lines[1]?.sentence ?? [])).toBe('nie częściej niż co 1 min');
  });

  it('says why the game reads a line otherwise than its sentence', () => {
    const conditions: Rule['conditions'] = [
      { op: 'raw', tokens: ['NumberOfHumansNearPos', '1'] },
      { op: 'IsLandscapePlayer10ConstructionSignOnPoint', point: 'p1' },
      { op: 'PlayerDied', player: 2 },
      // An opcode the game knows with a value no typed form holds: the game reads it as written.
      { op: 'raw', tokens: ['Population', '1001', '0'] },
    ];
    const notes = (require: Rule['require']) =>
      conditionLines(rule({ require, conditions }), ONCE, context).map((line) => line.note);
    // A condition the game cannot check keeps a rule that needs every condition known from firing.
    expect(notes('all')).toEqual(['raw', 'blocks', null, 'rawValues']);
    expect(notes('none')).toEqual(['raw', 'blocks', null, 'rawValues']);
    expect(notes('any')).toEqual(['raw', 'undecided', null, 'rawValues']);
  });

  it('lists the slots left empty in order, a slot of a shown optional part with that part', () => {
    const empty = emptySlots(
      actionLines(
        rule({
          actions: [
            { op: 'MissionWon', player: null },
            { op: 'AllowHouse', player: 2, tribe: null, houseType: null },
          ],
        }),
        ONCE,
        context,
        UNEQUIPPED,
      ),
    );
    expect(empty.map(({ index, field }) => [index, field])).toEqual([
      [0, 'player'],
      [1, 'houseType'],
      [1, 'tribe'],
    ]);
    const within = empty[2]?.within;
    expect(within === null || within === undefined ? null : optionalLabel(within)).toBe('plemię');
  });

  it('finds the words a flip changes between two readings of a line', () => {
    expect(
      changedWords('ustaw pogodę: deszcz, natężenie 20 %', 'ustaw pogodę: śnieg, natężenie 20 %'),
    ).toEqual({
      from: 'deszcz',
      to: 'śnieg',
    });
    expect(changedWords('pokaż odprawę „Wstęp”', 'pokaż odprawę „Wstęp” (księga się otworzy)')).toEqual({
      from: '',
      to: 'księga się otworzy',
    });
  });
});
