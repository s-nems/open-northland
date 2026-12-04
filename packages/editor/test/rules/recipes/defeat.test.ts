import { describe, expect, it } from 'vitest';
import { defeatOnDeath } from '../../../src/rules/recipes/defeat.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Porażka po śmierci postaci', rule: 'Porażka', page: 'Porażka' };

describe('„Porażka po śmierci postaci”', () => {
  it('puts the character into a group of its own and loses the match once nobody of it lives', () => {
    const { model } = openWithScript(rulesScript());
    const written = defeatOnDeath(
      model,
      null,
      { hero: { label: 'Wódz', members: ['u3'] }, loser: 0, page: { title: 'Koniec', body: 'Wódz zginął.' } },
      NAMES,
    );
    const { script, briefing } = swapped(model, written);
    const group = script.groups.at(-1);
    expect(group).toMatchObject({ kind: 'people', label: 'Wódz' });
    expect(script.units.find((unit) => unit.id === 'u3')).toMatchObject({ group: group?.id });
    expect(script.folders.at(-1)?.rules).toEqual([
      {
        id: 'r6',
        label: 'Porażka',
        active: true,
        require: 'all',
        conditions: [{ kind: 'groupGone', group: group?.id }],
        actions: [
          { kind: 'showPage', page: briefing.pages.at(-1)?.id, current: false },
          { kind: 'loseMatch', seat: 0 },
          { kind: 'switchOffAllRules' },
        ],
      },
    ]);
  });

  it('waits for a group the map holds, and loses without a page when none is asked for', () => {
    const { model } = openWithScript(rulesScript());
    const written = defeatOnDeath(model, null, { hero: { held: 'gp200' }, loser: 0, page: null }, NAMES);
    const { script } = swapped(model, written);
    expect(script.groups).toBe(model.main.script.groups);
    expect(script.folders.at(-1)?.rules[0]?.actions).toEqual([
      { kind: 'loseMatch', seat: 0 },
      { kind: 'switchOffAllRules' },
    ]);
  });

  it('waits for a group of buildings to be gone, such as a headquarters put into a group of its own', () => {
    const { model } = openWithScript(rulesScript());
    const written = defeatOnDeath(
      model,
      null,
      { hero: { label: 'Siedziba', members: ['u2'] }, lost: 'buildings', loser: 1, page: null },
      NAMES,
    );
    const { script } = swapped(model, written);
    const group = script.groups.at(-1);
    expect(group).toMatchObject({ kind: 'buildings', label: 'Siedziba' });
    expect(script.units.find((unit) => unit.id === 'u2')).toMatchObject({ group: group?.id });
    expect(script.folders.at(-1)?.rules[0]?.conditions).toEqual([
      { kind: 'buildingsGone', buildings: group?.id },
    ]);
  });
});
