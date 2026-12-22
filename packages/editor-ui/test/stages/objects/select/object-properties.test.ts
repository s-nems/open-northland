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
});
