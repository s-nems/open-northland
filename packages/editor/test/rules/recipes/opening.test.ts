import { describe, expect, it } from 'vitest';
import { openingBriefing } from '../../../src/rules/recipes/opening.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Odprawa na start', rule: 'Odprawa na start', page: 'Odprawa' };

describe('„Odprawa na start”', () => {
  it('shows a new page at the start and keeps the mission book open on it, listed with its objective', () => {
    const { model } = openWithScript(rulesScript());
    const page = { title: 'Wyprawa', body: 'Zbuduj osadę i przetrwaj zimę.' };
    const written = openingBriefing(
      model,
      null,
      { page, objective: 'Przetrwaj do wiosny', after: { reveal: null, next: null } },
      NAMES,
    );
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
      conditions: [{ kind: 'always' }],
      actions: [{ kind: 'showPage', page: made?.id, current: true }],
    });
    expect(strings.texts[rule?.goalText ?? 't0']).toEqual({ pol: 'Przetrwaj do wiosny' });
    expect(made?.label).toBe('Odprawa');
  });

  it('shows a page the map holds, and without an objective stays out of the mission objectives', () => {
    const { model } = openWithScript(rulesScript());
    const after = { reveal: null, next: null };
    const written = openingBriefing(model, null, { page: { held: 'pg1' }, objective: ' ', after }, NAMES);
    const { script, briefing } = swapped(model, written);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      visible: false,
      actions: [{ kind: 'showPage', page: 'pg1', current: true }],
    });
    expect(rule?.goalText).toBeUndefined();
    expect(briefing).toBe(model.main.briefing);
  });

  it('reveals an area at the start and switches the first objective on and shows it', () => {
    const script = rulesScript();
    const goals = {
      ...script,
      folders: script.folders.map((folder) => ({
        ...folder,
        rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, goalText: 't1' as const } : rule)),
      })),
    };
    const { model } = openWithScript(goals);
    const after = { reveal: { player: 0, area: { held: 'a1' } }, next: 'r2' } as const;
    const written = openingBriefing(model, null, { page: { held: 'pg1' }, objective: '', after }, NAMES);
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect(rule?.actions).toEqual([
      { kind: 'showPage', page: 'pg1', current: true },
      { kind: 'revealArea', seat: 0, area: 'a1' },
      { kind: 'switchOnRule', rule: 'r2' },
      { kind: 'setRuleVisible', rule: 'r2', visible: true },
    ]);
  });
});
