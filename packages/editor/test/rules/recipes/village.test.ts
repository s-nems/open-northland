import { describe, expect, it } from 'vitest';
import { type Takeover, takeOver } from '../../../src/rules/recipes/village.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Wioska się przyłącza', rule: 'Wioska się przyłącza', page: 'Wioska' };
const NOTHING_AFTER = { next: null, page: null };

describe('„Wioska się przyłącza” and „Postać dołącza”', () => {
  it('hands everything of the village to the player once they met, then shows the page', () => {
    const { model } = openWithScript(rulesScript());
    const written = takeOver(
      model,
      null,
      {
        taken: { kind: 'all', village: 2 },
        player: 0,
        trigger: { kind: 'met', player: 0, other: 2 },
        after: { next: null, page: { title: 'Sojusz', body: 'Wioska jest z nami.' } },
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

  it('hands over what stands in an area, a group of people or ships after a time, and refuses a seat joining itself', () => {
    const { model } = openWithScript(rulesScript());
    const values = (taken: Takeover['taken']): Takeover => ({
      taken,
      player: 0,
      trigger: { kind: 'time', seconds: 300 },
      after: NOTHING_AFTER,
    });
    const lines = [
      { kind: 'area', village: 1, area: { held: 'a1' } },
      { kind: 'people', group: { held: 'g1' } },
    ].map((taken) => {
      const written = takeOver(model, null, values(taken as Takeover['taken']), NAMES);
      const rule = swapped(model, written).script.folders.at(-1)?.rules[0];
      expect(rule?.conditions).toEqual([{ op: 'TimeGone', seconds: 300 }]);
      return rule?.actions[0];
    });
    expect(lines).toEqual([
      { op: 'ChangePlayerIdInArea', player: 1, otherPlayer: 0, area: 'a1' },
      { op: 'ChangeHumanPlayerId', people: 'g1', player: 0 },
    ]);
    // A group of vehicles the map lacks is gone.
    expect(takeOver(model, null, values({ kind: 'vehicles', group: { held: 'g1' } }), NAMES).refused).toBe(
      'gone',
    );
    expect(() => takeOver(model, null, values({ kind: 'all', village: 0 }), NAMES)).toThrow(RangeError);
  });
});
