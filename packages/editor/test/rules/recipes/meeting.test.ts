import { describe, expect, it } from 'vitest';
import { meeting } from '../../../src/rules/recipes/meeting.js';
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
    );
    const { script } = swapped(model, written);
    const tribute = script.tributes.at(-1)?.id;
    const [met, paid] = script.folders.at(-1)?.rules ?? [];
    expect(met?.conditions).toEqual([{ op: 'PlayerSeen', player: 0, otherPlayer: 2 }]);
    expect(met?.actions.map((line) => line.op)).toEqual([
      'ExploreArea',
      'PlayCutscene',
      'CreateTribute',
      'AddTributeGoods',
      'ActivateMission',
    ]);
    expect(met?.actions[2]).toMatchObject({ tribute, player: 0, otherPlayer: 2 });
    expect(paid).toMatchObject({
      active: false,
      conditions: [{ op: 'PayTribute', tribute }],
      actions: [
        { op: 'SetDiplomacy', player: 0, otherPlayer: 2, stance: 'friend' },
        { op: 'SetDiplomacy', player: 2, otherPlayer: 0, stance: 'friend' },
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
    expect(swapped(model, meeting(model, null, values, NAMES)).script.folders.at(-1)?.rules).toHaveLength(1);
    expect(() => meeting(model, null, { ...values, other: 0 }, NAMES)).toThrow(RangeError);
  });
});
