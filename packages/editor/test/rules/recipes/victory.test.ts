import { describe, expect, it } from 'vitest';
import { victory } from '../../../src/rules/recipes/victory.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Wygrana po celu', rule: 'Wygrana', page: 'Wygrana' };

describe('„Wygrana po celu”', () => {
  it('shows the page, declares the winner and switches every rule off once another rule fired', () => {
    const { model } = openWithScript(rulesScript());
    const written = victory(
      model,
      null,
      { winner: 0, trigger: { kind: 'rule', rule: 'r2' }, page: { held: 'pg1' } },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      active: true,
      conditions: [{ op: 'IsMissionDone', rule: 'r2' }],
      actions: [
        { op: 'PlayCutscene', page: 'pg1', replay: false },
        { op: 'MissionWon', player: 0 },
        { op: 'DisableAll' },
      ],
    });
  });

  it('wins once someone reached a place, without a page', () => {
    const { model } = openWithScript(rulesScript());
    const trigger = { kind: 'reached', who: { seat: 0 }, area: { held: 'a1' } } as const;
    const [rule] =
      swapped(model, victory(model, null, { winner: 0, trigger, page: null }, NAMES)).script.folders.at(-1)
        ?.rules ?? [];
    expect([rule?.conditions, rule?.actions.map((line) => line.op)]).toEqual([
      [{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }],
      ['MissionWon', 'DisableAll'],
    ]);
  });
});
