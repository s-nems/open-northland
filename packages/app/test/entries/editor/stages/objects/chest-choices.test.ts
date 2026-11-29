import { systems } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import {
  type ChestRewardKind,
  type ChestRewardName,
  chestChoices,
} from '../../../../../src/entries/editor/stages/objects/chest-choices.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

const HIGHEST = Math.max(...systems.CHEST_CONTENTS.keys());
const KINDS: Readonly<Record<systems.ChestReward['kind'], ChestRewardKind>> = {
  goods: 'goods',
  paper: 'papers',
  workshop: 'papers',
  settlers: 'settlers',
  animals: 'animals',
  vehicle: 'vehicles',
};
/** Each row of the game's table named by what it hands out, so alike rows share their words. */
function reward(contents: number): ChestRewardName | null {
  const row = systems.CHEST_CONTENTS.get(contents);
  if (row === undefined) return null;
  const { kind, ...rest } = row;
  return { kind: KINDS[kind], label: `${kind} ${Object.values(rest).join(' ')}` };
}
/** Contents types the table gives nothing for, and the two alike place-any papers. */
const NOTHING = { inside: 13, outside: 0, later: 40 } as const;
const ANY_PAPER = { first: 50, second: 51 } as const;

describe('the chest contents list', () => {
  it('names every reward once by its words, grouped by kind, and one empty chest for the rest', async () => {
    const { options } = (await loadEditorMessages('pol')).objects;
    const choices = chestChoices(options, HIGHEST, 1, reward);
    const empty = choices.filter((choice) => choice.group === null);
    expect(empty).toEqual([{ label: options.chestEmpty, group: null, contents: NOTHING.inside }]);
    expect(choices.some((choice) => /\d+\s*·|^\d+$/.test(choice.label))).toBe(false);
    expect(new Set(choices.map((choice) => choice.label)).size).toBe(choices.length);
    const groups = choices.flatMap((choice) => (choice.group === null ? [] : [choice.group]));
    // Each kind's rewards stand together.
    expect(groups.filter((group, at) => group !== groups[at - 1])).toEqual([
      options.chestGroupGoods,
      options.chestGroupPapers,
      options.chestGroupSettlers,
      options.chestGroupAnimals,
      options.chestGroupVehicles,
    ]);
    const paper = choices.find((choice) => choice.contents === ANY_PAPER.first);
    expect(choices.some((choice) => choice.contents === ANY_PAPER.second)).toBe(false);
    expect(paper?.group).toBe(options.chestGroupPapers);
  });

  it('keeps the exact number a chest loaded from a map holds', async () => {
    const { options } = (await loadEditorMessages('pol')).objects;
    for (const held of [NOTHING.outside, NOTHING.later]) {
      const empty = chestChoices(options, HIGHEST, held, reward).filter((choice) => choice.group === null);
      expect(empty).toEqual([{ label: options.chestEmpty, group: null, contents: held }]);
    }
    const alike = chestChoices(options, HIGHEST, ANY_PAPER.second, reward);
    expect(alike.some((choice) => choice.contents === ANY_PAPER.second)).toBe(true);
    expect(alike.some((choice) => choice.contents === ANY_PAPER.first)).toBe(false);
  });
});
