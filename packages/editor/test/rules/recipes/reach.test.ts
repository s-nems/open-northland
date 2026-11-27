import type { Place } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { reachPlace } from '../../../src/rules/recipes/reach.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = {
  folder: 'Dotrzyj do miejsca',
  rule: (area: Place) => `Dotarcie: ${area.label}`,
  page: 'Dotarcie',
};

describe('„Dotrzyj do miejsca”', () => {
  it('waits for anyone of the seat in the area, reveals, switches on and shows the next objective, then the page', () => {
    const { model } = openWithScript(rulesScript());
    const written = reachPlace(
      model,
      {
        who: { seat: 0 },
        area: { held: 'a1' },
        page: { held: 'pg1' },
        reveal: { player: 0, area: 'wholeMap' },
        next: 'r4',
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
        { op: 'ActivateMission', rule: 'r4' },
        { op: 'SetVisible', rule: 'r4', flag: true },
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
    const { script } = swapped(model, reachPlace(model, values, NAMES));
    const area = script.places.at(-1);
    const [rule] = script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      label: 'Dotarcie: Brama',
      conditions: [{ op: 'FindPosByHumans', people: 'g1', area: area?.id }],
      actions: [{ op: 'ExploreArea', player: 1, area: 'a2' }],
    });
    expect(reachPlace(model, { ...values, who: { group: { held: 'g9' } } }, NAMES).refused).toBe('gone');
    expect(() => reachPlace(model, { ...values, reveal: null }, NAMES)).toThrow(RangeError);
  });
});
