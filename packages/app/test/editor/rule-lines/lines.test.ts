import { type RuleSituation, type SentenceContext, sentenceText } from '@open-northland/editor/rules';
import type { Rule } from '@open-northland/map-format';
import { beforeAll, describe, expect, it } from 'vitest';
import { CHECK_SECONDS, polishPlural, testNames } from '../../../../editor/test/support/rule-vocabulary.js';
import {
  actionLines,
  conditionLines,
  type EquipmentLines,
  emptySlots,
} from '../../../src/editor/rule-lines/lines.js';
import { optionalLabel } from '../../../src/editor/rule-lines/sentence-view.js';
import { loadEditorMessages } from '../../../src/i18n/editor/index.js';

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

const ONCE: RuleSituation = { switchedOnAgain: false, named: false };
/** Equipment no line offers. */
const UNEQUIPPED: EquipmentLines = { offer: () => 'none', refused: { text: '', tip: '' } };
const rule = (fields: Partial<Rule>): Rule => ({
  id: 'r9',
  active: true,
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
          { kind: 'setStance', from: 2, to: 3, stance: 'friend' },
          { kind: 'setStance', from: 3, to: 2, stance: 'friend' },
          { kind: 'allowHouseType', seat: 2, tribe: 'viking', houseType: 'barracks' },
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
    expect(lines[0]?.seat('from')).toBe(2);
    expect(lines[0]?.seat('stance')).toBeUndefined();
  });

  it('marks the pause of a repeating rule and reads its time as the pause', () => {
    const lines = conditionLines(
      rule({
        repeat: true,
        conditions: [
          { kind: 'seatDefeated', seat: 2 },
          { kind: 'timePassed', seconds: 60 },
        ],
      }),
      ONCE,
      context,
    );
    expect(lines.map((line) => line.pause)).toEqual([false, true]);
    expect(sentenceText(lines[1]?.sentence ?? [])).toBe('nie częściej niż co 1 min');
  });

  it('hangs the prices of a tribute under its opening, and no price of another tribute', () => {
    const price = (tribute: 'tr1' | 'tr2') =>
      ({ kind: 'addTributeGoods', tribute, good: 'wood', amount: 5 }) as const;
    const lines = actionLines(
      rule({
        actions: [
          { kind: 'openTribute', tribute: 'tr1', from: 2, to: 3, text: null },
          price('tr1'),
          price('tr1'),
          price('tr2'),
        ],
      }),
      ONCE,
      context,
      UNEQUIPPED,
    );
    expect(lines.map((line) => line.follows)).toEqual([false, true, true, false]);
  });

  it('reads a line that puts people in no group as their leaving it, the group a chip to pick', () => {
    const [leaving] = actionLines(
      rule({ actions: [{ kind: 'groupPeopleOfSeat', seat: 2, into: 'none' }] }),
      ONCE,
      context,
      UNEQUIPPED,
    );
    expect(sentenceText(leaving?.sentence ?? [])).toBe(
      'wszyscy ludzie gracza 2 (red) wychodzą ze swoich grup',
    );
    expect(leaving?.unshown).toEqual(['into']);
  });

  it('reads a comparison in the words of the sentence, a choice of its wordings and no field left out', () => {
    const [compares] = conditionLines(
      rule({ conditions: [{ kind: 'counterIs', counter: 'ct1', comparison: 'atMost', value: 3 }] }),
      ONCE,
      context,
    );
    expect([compares?.unshown, compares?.choices]).toEqual([[], ['comparison']]);
  });

  it('lists the slots left empty in order, a slot of a shown optional part with that part', () => {
    const empty = emptySlots(
      actionLines(
        rule({
          actions: [
            { kind: 'winMatch', seat: null },
            { kind: 'allowHouseType', seat: 2, tribe: null, houseType: null },
          ],
        }),
        ONCE,
        context,
        UNEQUIPPED,
      ),
    );
    expect(empty.map(({ index, field }) => [index, field])).toEqual([
      [0, 'seat'],
      [1, 'houseType'],
      [1, 'tribe'],
    ]);
    const within = empty[2]?.within;
    expect(within === null || within === undefined ? null : optionalLabel(within)).toBe('plemię');
  });
});
