import type { RuleId } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { revealArea } from '../../../src/rules/recipes/reveal.js';
import { openWithScript, rulesScript } from '../../fixtures/rules.js';
import { swapped } from '../../support/recipes.js';

const NAMES = { folder: 'Odkryj obszar', rule: 'Odkrycie' };

describe('„Odkryj obszar”', () => {
  it('reveals the area to the seat at the start, then moves the camera to the point', () => {
    const { model } = openWithScript(rulesScript());
    const written = revealArea(
      model,
      null,
      { player: 0, area: { held: 'a1' }, trigger: { kind: 'start' }, camera: { held: 'p1' } },
      NAMES,
    );
    const [rule] = swapped(model, written).script.folders.at(-1)?.rules ?? [];
    expect(rule).toMatchObject({
      label: 'Odkrycie',
      active: true,
      conditions: [],
      actions: [
        { op: 'ExploreArea', player: 0, area: 'a1' },
        { op: 'SetCameraPosition', point: 'p1' },
      ],
    });
  });

  it('reveals the whole map after a time, or once another rule fired', () => {
    const { model } = openWithScript(rulesScript());
    const timed = revealArea(
      model,
      null,
      { player: 1, area: 'wholeMap', trigger: { kind: 'time', seconds: 90 }, camera: null },
      NAMES,
    );
    const [rule] = swapped(model, timed).script.folders.at(-1)?.rules ?? [];
    expect([rule?.conditions, rule?.actions]).toEqual([
      [{ op: 'TimeGone', seconds: 90 }],
      [{ op: 'ExploreArea', player: 1, area: 'wholeMap' }],
    ]);
    const after = revealArea(
      model,
      null,
      { player: 0, area: 'wholeMap', trigger: { kind: 'rule', rule: 'r2' }, camera: null },
      NAMES,
    );
    expect(swapped(model, after).script.folders.at(-1)?.rules[0]?.conditions).toEqual([
      { op: 'IsMissionDone', rule: 'r2' },
    ]);
  });

  it('refuses a rule to wait for that left the map, or one the game reads as done from the start', () => {
    const { model } = openWithScript(rulesScript());
    const after = (rule: RuleId) =>
      revealArea(
        model,
        null,
        { player: 0, area: 'wholeMap', trigger: { kind: 'rule', rule }, camera: null },
        NAMES,
      );
    expect([after('r99').refused, after('r99').folder]).toEqual(['gone', null]);
    const script = rulesScript();
    const folders = script.folders.map((folder) => ({
      ...folder,
      rules: folder.rules.map((rule) => (rule.id === 'r2' ? { ...rule, conditions: [] } : rule)),
    }));
    model.setDocument(null, 'script', { ...script, folders }, ['rules']);
    expect(after('r2').refused).toBe('unfit');
  });
});
