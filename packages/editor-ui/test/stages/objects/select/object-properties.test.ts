// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  click,
  EMPTY_AT,
  nodeOf,
  selectingStage,
  TREE,
  useObjectsStageDom,
} from '../../../support/objects-stage.js';

useObjectsStageDom();

describe('the properties of a landscape object', () => {
  it('changes the level of one object as one undo step, and the properties follow the undo', async () => {
    const { stage, model, history, canvas } = await selectingStage();
    // A beech of the catalogue at its first level on the empty node.
    const edit = model.editTerrain(null);
    edit.set('objectType', nodeOf(EMPTY_AT), edit.nameIndex('objects', 'beech 01'));
    edit.set('objectLevel', nodeOf(EMPTY_AT), 1);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const level = () =>
      stage.element.querySelector<HTMLButtonElement>(
        '.editor-objects__selected .editor-objects__options .on-res-select-btn',
      );
    level()?.click();
    [...stage.element.querySelectorAll<HTMLElement>('.editor-objects__selected .on-res-select-option')]
      .at(-1)
      ?.click();
    expect(model.main.terrain.lanes.objectLevel[nodeOf(EMPTY_AT)]).toBe(TREE?.highest);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.object', params: { kind: 'Buk 1' } });
    history.undo();
    expect(level()?.textContent).toBe('etap 1 z 3');
    stage.dispose();
  });

  it('says why a move was refused under that object alone, until the next edit', async () => {
    const { stage, model, canvas } = await selectingStage();
    const other = { col: EMPTY_AT.col + 2, row: EMPTY_AT.row };
    const edit = model.editTerrain(null);
    for (const at of [EMPTY_AT, other]) {
      edit.set('objectType', nodeOf(at), edit.nameIndex('objects', 'beech 01'));
      edit.set('objectLevel', nodeOf(at), 1);
    }
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const selected = () => stage.element.querySelector<HTMLElement>('.editor-objects__selected');
    const moveTo = (column: number) => {
      const x = selected()?.querySelector<HTMLInputElement>('input[data-key="object.x"]');
      if (x === null || x === undefined) throw new Error('no position field');
      x.value = String(column);
      x.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    };
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    moveTo(other.col);
    expect(selected()?.textContent).toContain('Nie zmieniono');
    click(canvas, other.col, other.row);
    expect(selected()?.textContent).not.toContain('Nie zmieniono');
  });
});
