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
      conditions: [{ kind: 'ruleLastHeld', rule: 'r2' }],
      actions: [
        { kind: 'showPage', page: 'pg1', current: false },
        { kind: 'winMatch', seat: 0 },
        { kind: 'switchOffAllRules' },
      ],
    });
  });
});
