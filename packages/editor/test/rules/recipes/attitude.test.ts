import { describe, expect, it } from 'vitest';
import { attitudeChange } from '../../../src/rules/recipes/attitude.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Zmiana stosunku', rule: 'Zmiana stosunku', page: 'Zmiana stosunku' };

describe('„Zmiana stosunku”', () => {
  it('sets the attitude both ways once the seats met, locks it and shows the page', () => {
    const { model } = openWithScript(rulesScript());
    const written = attitudeChange(
      model,
      null,
      {
        player: 0,
        other: 2,
        stance: 'friend',
        trigger: { kind: 'met', player: 0, other: 2 },
        lock: true,
        page: { held: 'pg1' },
      },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      active: true,
      conditions: [{ kind: 'seatMet', seer: 0, seen: 2 }],
      actions: [
        { kind: 'setStance', from: 0, to: 2, stance: 'friend' },
        { kind: 'setStance', from: 2, to: 0, stance: 'friend' },
        { kind: 'setStanceLocked', a: 0, b: 2, locked: true },
        { kind: 'showPage', page: 'pg1', current: false },
      ],
    });
  });

  it('changes it after a time without a lock or a page, and refuses one seat twice', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      player: 1,
      other: 2,
      stance: 'enemy',
      trigger: { kind: 'time', seconds: 600 },
      lock: false,
      page: null,
    } as const;
    const [rule] =
      swapped(model, attitudeChange(model, null, values, NAMES)).script.folders.at(-1)?.rules ?? [];
    expect([rule?.conditions, rule?.actions.map((line) => line.kind)]).toEqual([
      [{ kind: 'timePassed', seconds: 600 }],
      ['setStance', 'setStance'],
    ]);
    expect(() => attitudeChange(model, null, { ...values, other: 1 }, NAMES)).toThrow(RangeError);
  });
});
