import { describe, expect, it } from 'vitest';
import { villageJoins } from '../../../src/rules/recipes/village.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Wioska się przyłącza', rule: 'Wioska się przyłącza', page: 'Wioska' };

describe('„Wioska się przyłącza”', () => {
  it('hands everything of the village to the player once they met, then shows the page', () => {
    const { model } = openWithScript(rulesScript());
    const written = villageJoins(
      model,
      null,
      {
        village: 2,
        player: 0,
        trigger: { kind: 'met', player: 0, other: 2 },
        page: { title: 'Sojusz', body: 'Wioska jest z nami.' },
      },
      NAMES,
    );
    const { script, briefing } = swapped(model, written);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      active: true,
      conditions: [{ op: 'PlayerSeen', player: 0, otherPlayer: 2 }],
      actions: [
        { op: 'ChangePlayerPlayerId', player: 2, otherPlayer: 0 },
        { op: 'PlayCutscene', page: briefing.pages.at(-1)?.id, replay: false },
      ],
    });
  });

  it('joins once someone of the player reached an area, and refuses a seat joining itself', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      village: 1,
      player: 0,
      trigger: { kind: 'reached', who: { seat: 0 }, area: { held: 'a1' } },
      page: null,
    } as const;
    const [rule] =
      swapped(model, villageJoins(model, null, values, NAMES)).script.folders.at(-1)?.rules ?? [];
    expect(rule?.conditions).toEqual([{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }]);
    expect(() => villageJoins(model, null, { ...values, village: 0 }, NAMES)).toThrow(RangeError);
  });
});
