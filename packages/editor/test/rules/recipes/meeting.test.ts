import { describe, expect, it } from 'vitest';
import { meeting } from '../../../src/rules/recipes/meeting.js';
import { PEOPLE } from '../../fixtures/people.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = {
  folder: 'Spotkanie',
  rule: 'Spotkanie',
  page: 'Spotkanie',
  paid: 'Trybut',
  tribute: 'Trybut',
};

describe('„Spotkanie plemienia”', () => {
  it('reveals and shows the page once the player met the tribe, and opens a tribute that a second rule rewards', () => {
    const { model } = openWithScript(rulesScript());
    const written = meeting(
      model,
      null,
      {
        player: 0,
        other: 2,
        after: { reveal: { player: 0, area: 'wholeMap' }, next: null, page: { held: 'pg1' } },
        tribute: {
          text: 'Złoto za pokój',
          price: [{ good: 'gold', amount: 40 }],
          reward: { kind: 'attitude', other: 2, stance: 'friend' },
          repeat: false,
        },
      },
      NAMES,
      PEOPLE,
    );
    const { script } = swapped(model, written);
    const tribute = script.tributes.at(-1)?.id;
    const [met, paid] = script.folders.at(-1)?.rules ?? [];
    expect(met?.conditions).toEqual([{ kind: 'seatMet', seer: 0, seen: 2 }]);
    expect(met?.actions.map((line) => line.kind)).toEqual([
      'revealArea',
      'showPage',
      'openTribute',
      'addTributeGoods',
      'switchOnRule',
    ]);
    expect(met?.actions[2]).toMatchObject({ tribute, from: 0, to: 2 });
    expect(paid).toMatchObject({
      conditions: [{ kind: 'tributePaid', tribute }],
      actions: [
        { kind: 'setStance', from: 0, to: 2, stance: 'friend' },
        { kind: 'setStance', from: 2, to: 0, stance: 'friend' },
      ],
    });
  });

  it('writes one rule without a tribute, and refuses a seat meeting itself', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      player: 0,
      other: 1,
      after: { reveal: null, next: null, page: { held: 'pg1' } },
      tribute: null,
    } as const;
    expect(
      swapped(model, meeting(model, null, values, NAMES, PEOPLE)).script.folders.at(-1)?.rules,
    ).toHaveLength(1);
    expect(() => meeting(model, null, { ...values, other: 0 }, NAMES, PEOPLE)).toThrow(RangeError);
  });
});
