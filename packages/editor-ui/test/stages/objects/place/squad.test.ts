// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  armedStage,
  chooseChip,
  choosePerson,
  pickIn,
  useObjectsStageDom,
} from '../../../support/objects-stage.js';

useObjectsStageDom();

describe('a squad laid by „Postaw”', () => {
  it('lays an armed squad in ranks with one drag, every body marked first, as one undo step', async () => {
    const { stage, model, history, pick, seen } = await armedStage();
    chooseChip(stage.element, 'Ludzie');
    choosePerson(stage.element, 'Żołnierz', 'Długi miecz');
    pickIn(stage.element.querySelector('.editor-objects__kit'), 'unit.equipment.armor', 'Kolczuga');
    const units = model.main.script.units.length;
    // The fixture's carrier stands on node (1, 1), which the squad skips.
    const from = { col: 1, row: 1 };
    const to = { col: 4, row: 5 };
    pick.dragging?.(from, 0);
    pick.hovering?.(to, false);
    expect(seen.ghosts.at(-1)).toBe('11 × Miecznik');
    pick.picked(from, 0, { alt: false, clientX: 0, clientY: 0 });
    const laid = model.main.script.units.slice(units);
    expect(laid).toHaveLength(11);
    expect(laid.every((unit) => unit.kind === 'person' && unit.equipment?.armor === 'armor_chain')).toBe(
      true,
    );
    expect(new Set(laid.map((unit) => unit.hy))).toEqual(new Set([1, 3, 5]));
    expect(history.nextUndo?.name).toEqual({
      key: 'objects.steps.squad',
      params: { kind: 'Miecznik', count: 11 },
    });
    history.undo();
    expect(model.main.script.units).toHaveLength(units);
    stage.dispose();
  });
});
