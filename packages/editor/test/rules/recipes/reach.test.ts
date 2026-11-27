import { type Place, type RuleId, ScriptDocument } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { reachPlace } from '../../../src/rules/recipes/reach.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

/** The fixture with `r2`, off at the start, given the text `t1` in the mission objectives. */
function withObjective(): ScriptDocument {
  const script = rulesScript();
  const folders = script.folders.map((folder) => ({
    ...folder,
    rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, goalText: 't1' as const } : rule)),
  }));
  return ScriptDocument.parse({ ...script, folders });
}

const NAMES = {
  folder: 'Dotrzyj do miejsca',
  rule: (area: Place) => `Dotarcie: ${area.label}`,
  page: 'Dotarcie',
};

describe('„Dotrzyj do miejsca”', () => {
  it('waits for anyone of the seat in the area, reveals, switches on and shows the next objective, then the page', () => {
    const { model } = openWithScript(withObjective());
    const written = reachPlace(
      model,
      null,
      {
        who: { seat: 0 },
        area: { held: 'a1' },
        page: { held: 'pg1' },
        reveal: { player: 0, area: 'wholeMap' },
        next: 'r2',
      },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      label: 'Dotarcie: Wioska',
      active: true,
      conditions: [{ op: 'FindPosByPlayersMapMoveable', player: 0, area: 'a1' }],
      actions: [
        { op: 'ExploreArea', player: 0, area: 'wholeMap' },
        { op: 'ActivateMission', rule: 'r2' },
        { op: 'SetVisible', rule: 'r2', flag: true },
        { op: 'PlayCutscene', page: 'pg1', replay: false },
      ],
    });
  });

  it('waits for someone of a group in a new area named after it, and refuses a group that left', () => {
    const { model } = openWithScript(rulesScript());
    const values = {
      who: { group: { held: 'g1' } },
      area: { place: { kind: 'area', hx: 8, hy: 8, range: 4 }, label: 'Brama' },
      page: null,
      reveal: { player: 1, area: { held: 'a2' } },
      next: null,
    } as const;
    const { script } = swapped(model, reachPlace(model, null, values, NAMES));
    const area = script.places.at(-1);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      label: 'Dotarcie: Brama',
      conditions: [{ op: 'FindPosByHumans', people: 'g1', area: area?.id }],
      actions: [{ op: 'ExploreArea', player: 1, area: 'a2' }],
    });
    expect(reachPlace(model, null, { ...values, who: { group: { held: 'g9' } } }, NAMES).refused).toBe(
      'gone',
    );
    expect(() => reachPlace(model, null, { ...values, reveal: null }, NAMES)).toThrow(RangeError);
  });

  it('refuses a next objective on at the start or without a text in the mission objectives', () => {
    const { model } = openWithScript(rulesScript());
    const next = (rule: RuleId) =>
      reachPlace(
        model,
        null,
        { who: { seat: 0 }, area: { held: 'a1' }, page: null, reveal: null, next: rule },
        NAMES,
      ).refused;
    // r4 is on at the start, r2 has no text.
    expect([next('r4'), next('r2')]).toEqual(['unfit', 'unfit']);
  });
});
