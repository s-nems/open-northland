import { describe, expect, it } from 'vitest';
import { openingBriefing } from '../../../src/rules/recipes/opening.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Odprawa na start', rule: 'Odprawa na start', page: 'Odprawa' };

describe('„Odprawa na start”', () => {
  it('shows a new page at the start and keeps the mission book open on it, listed with its objective', () => {
    const { model } = openWithScript(rulesScript());
    const page = { title: 'Wyprawa', body: 'Zbuduj osadę i przetrwaj zimę.' };
    const written = openingBriefing(model, null, { page, objective: 'Przetrwaj do wiosny' }, NAMES);
    const { script, strings, briefing } = swapped(model, written);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    const made = briefing.pages.at(-1);
    expect(rule).toEqual({
      id: 'r6',
      label: 'Odprawa na start',
      active: true,
      visible: true,
      goalText: rule?.goalText,
      require: 'all',
      conditions: [{ op: 'True' }],
      actions: [{ op: 'PlayCutscene', page: made?.id, replay: true }],
    });
    expect(strings.texts[rule?.goalText ?? 't0']).toEqual({ pol: 'Przetrwaj do wiosny' });
    expect(made?.label).toBe('Odprawa');
  });

  it('shows a page the map holds, and without an objective stays out of the mission objectives', () => {
    const { model } = openWithScript(rulesScript());
    const written = openingBriefing(model, null, { page: { held: 'pg1' }, objective: ' ' }, NAMES);
    const { script, briefing } = swapped(model, written);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      visible: false,
      actions: [{ op: 'PlayCutscene', page: 'pg1', replay: true }],
    });
    expect(rule?.goalText).toBeUndefined();
    expect(briefing).toBe(model.main.briefing);
  });
});
