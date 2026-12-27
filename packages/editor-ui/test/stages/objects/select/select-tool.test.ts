// @vitest-environment jsdom

import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { NO_OBJECT, openMapModel, scopeOf } from '@open-northland/editor/model';
import { MOST_SELECTED } from '@open-northland/editor/objects';
import { describe, expect, it, vi } from 'vitest';
import { openedFixture, SUB_MAP } from '../../../../../editor/test/fixtures/map.js';
import { openGround, uniformGround } from '../../../../../editor/test/support/ground.js';
import { CLIPBOARD_LETTERS } from '../../../../src/shell/keys.js';
import { createObjectClipboard } from '../../../../src/stages/objects/select/clipboard.js';
import {
  BESIDE_STONE,
  CROWDED_SIZE,
  click,
  drag,
  EMPTY_AT,
  ERASE_TOOL,
  key,
  nodeOf,
  POINTER_TOOL,
  press,
  pressEscape,
  REST_MS,
  STONE_AT,
  selectingStage,
  TREE_AT,
  toolTile,
  useObjectsStageDom,
} from '../../../support/objects-stage.js';
import { HQ } from '../../../support/players-stage.js';

useObjectsStageDom();

describe('„Zaznacz” of the Objects stage', () => {
  it('copies a landscape object and pastes it where a click lands, also on another map, one undo step each', async () => {
    const clipboard = createObjectClipboard();
    const { stage, model, history, canvas, seen } = await selectingStage(undefined, undefined, clipboard);
    click(canvas, TREE_AT.col, TREE_AT.row);
    expect(seen.selected.at(-1)).toEqual([nodeOf(TREE_AT)]);
    expect(
      stage.element.querySelector('.editor-objects__properties:not([hidden]) .editor-objects__title')
        ?.textContent,
    ).toBe('tree 01');
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row, 0);
    expect(seen.ghosts.at(-1)).toBe('Kliknij, żeby wkleić');
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const { lanes, names } = model.main.terrain;
    expect(names.objects[lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT]).toBe('tree 01');
    expect(lanes.objectLevel[nodeOf(EMPTY_AT)]).toBe(lanes.objectLevel[nodeOf(TREE_AT)]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.paste', params: { count: 1 } });
    // A paste onto an object is refused, said at the pointer, and changes nothing.
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.paste', params: { count: 1 } });
    history.undo();
    expect(lanes.objectType[nodeOf(EMPTY_AT)]).toBe(NO_OBJECT);
    stage.dispose();
    // The clipboard outlives the map: another map's stage pastes it.
    const other = await selectingStage(openMapModel(openedFixture().map), undefined, clipboard);
    key('v', { ctrlKey: true });
    click(other.canvas, EMPTY_AT.col, EMPTY_AT.row);
    expect(other.model.main.terrain.lanes.objectType[nodeOf(EMPTY_AT)]).not.toBe(NO_OBJECT);
    other.stage.dispose();
  });

  it('selects and pastes on the sub-map the view shows, the main map left alone', async () => {
    const clipboard = createObjectClipboard();
    const first = await selectingStage(undefined, undefined, clipboard);
    click(first.canvas, TREE_AT.col, TREE_AT.row);
    key('c', { ctrlKey: true });
    first.stage.dispose();
    const model = openMapModel(openedFixture().map);
    const { stage, canvas, history, seen } = await selectingStage(model, undefined, clipboard, SUB_MAP);
    key('v', { ctrlKey: true });
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    const objectOn = (subMap: typeof SUB_MAP | null) =>
      scopeOf(model, subMap).terrain.lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT;
    expect(objectOn(SUB_MAP)).not.toBe(NO_OBJECT);
    expect(objectOn(null)).toBe(NO_OBJECT);
    expect(seen.selected.at(-1)).toEqual([nodeOf(EMPTY_AT)]);
    history.undo();
    expect(objectOn(SUB_MAP)).toBe(NO_OBJECT);
    stage.dispose();
  });

  it('moves the selection by a drag as one undo step, and refuses a drop onto another object', async () => {
    const { stage, model, history, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    // While the drag lasts the mouse line offers no click.
    press(canvas, 'pointerdown', TREE_AT.col, TREE_AT.row);
    press(canvas, 'pointermove', EMPTY_AT.col, EMPTY_AT.row);
    expect([seen.mouse.at(-1), seen.mouseKeys.at(-1)]).toEqual(['przenosi zaznaczone', 0]);
    press(canvas, 'pointerup', EMPTY_AT.col, EMPTY_AT.row, 0);
    press(canvas, 'click', EMPTY_AT.col, EMPTY_AT.row, 0);
    const { lanes } = model.main.terrain;
    expect([lanes.objectType[nodeOf(TREE_AT)], lanes.objectType[nodeOf(EMPTY_AT)]]).toEqual([NO_OBJECT, 0]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.move', params: { count: 1 } });
    // The selection followed its tree.
    expect(seen.selected.at(-1)).toEqual([nodeOf(EMPTY_AT)]);
    drag(canvas, EMPTY_AT, STONE_AT);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    expect(lanes.objectType[nodeOf(EMPTY_AT)]).toBe(0);
    history.undo();
    expect(lanes.objectType[nodeOf(TREE_AT)]).toBe(0);
    stage.dispose();
  });

  it('moves the ghost of a paste with the map that slides under a still pointer', async () => {
    const { stage, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    // The shell tells the node under the pointer once the view has moved: the refusal was of the other one.
    stage.hover(EMPTY_AT);
    expect(seen.ghosts.at(-1)).toBe('Kliknij, żeby wkleić');
    stage.hover(null);
    expect(seen.ghosts.at(-1)).toBeNull();
    stage.dispose();
  });

  it('takes with a rectangle what „Zaznaczaj” names, adds with Shift and sums several up', async () => {
    const { stage, canvas, seen } = await selectingStage();
    const title = () =>
      stage.element.querySelector('.editor-objects__properties:not([hidden]) .editor-objects__title');
    drag(canvas, { col: 0, row: 0 }, { col: 5, row: 3 });
    // The tree, the stone, the wall, the shoal and both carriers.
    expect(title()?.textContent).toBe('Zaznaczono 6 obiektów');
    // The inspector takes the room of „Zaznaczaj” and of the foot; both come back with the selection gone.
    const filterRow = () =>
      stage.element.querySelector<HTMLElement>('.editor-objects__select > .editor-objects__field');
    expect([filterRow()?.hidden, stage.element.hasAttribute('data-selecting')]).toEqual([true, true]);
    pressEscape();
    expect([filterRow()?.hidden, stage.element.hasAttribute('data-selecting')]).toEqual([false, false]);
    stage.element.querySelector<HTMLButtonElement>('.editor-objects__select .on-res-select-btn')?.click();
    [...stage.element.querySelectorAll<HTMLButtonElement>('.editor-objects__select [role="option"]')]
      .find((each) => each.textContent === 'Ławice ryb')
      ?.click();
    drag(canvas, { col: 0, row: 0 }, { col: 5, row: 3 });
    expect(title()?.textContent).toBe('Ławica ryb');
    click(canvas, TREE_AT.col, TREE_AT.row, true);
    expect(title()?.textContent).toBe('Zaznaczono 2 obiekty');
    expect(seen.rectangles).toBeGreaterThan(0);
    stage.dispose();
  });

  it('moves by the drag that drops, never by the plan of an earlier drag that rested on the same node', async () => {
    const { stage, model, canvas } = await selectingStage();
    vi.useFakeTimers();
    try {
      click(canvas, TREE_AT.col, TREE_AT.row);
      click(canvas, STONE_AT.col, STONE_AT.row, true);
      // A drag of the tree rests where it would take the stone off the map, and is taken back.
      press(canvas, 'pointerdown', TREE_AT.col, TREE_AT.row);
      press(canvas, 'pointermove', BESIDE_STONE.col, BESIDE_STONE.row);
      vi.advanceTimersByTime(REST_MS);
      pressEscape();
      press(canvas, 'pointerup', BESIDE_STONE.col, BESIDE_STONE.row, 0);
      // A drag of the stone drops there: both move one node east.
      drag(canvas, STONE_AT, BESIDE_STONE);
    } finally {
      vi.useRealTimers();
    }
    const { lanes, names } = model.main.terrain;
    const nameOn = (at: { col: number; row: number }) =>
      names.objects[lanes.objectType[nodeOf(at)] ?? NO_OBJECT];
    expect([nameOn(BESIDE_STONE), nameOn({ col: TREE_AT.col + 1, row: TREE_AT.row })]).toEqual([
      'stone 01',
      'tree 01',
    ]);
    stage.dispose();
  });

  it('refuses a rectangle that would take more than a selection holds, saying how many it would take', async () => {
    const { model } = openGround(uniformGround(CROWDED_SIZE, CROWDED_SIZE, 'meadow green', 'meadow 01'));
    const nodes = CROWDED_SIZE * HALF_CELLS_PER_CELL * CROWDED_SIZE * HALF_CELLS_PER_CELL;
    const edit = model.editTerrain(null);
    const tree = edit.nameIndex('objects', 'tree 01');
    for (let node = 0; node < nodes; node++) edit.set('objectType', node, tree);
    edit.finish({ name: { key: 'test', params: {} }, stage: 'objects' });
    const { stage, canvas, seen } = await selectingStage(model);
    const last = CROWDED_SIZE * HALF_CELLS_PER_CELL - 1;
    drag(canvas, { col: 0, row: 0 }, { col: last, row: last });
    const said = seen.toasts.at(-1) ?? '';
    expect(said).toMatch(/^Zaznaczenie objęłoby .+, a mieści najwyżej .+\.$/);
    // Every tree and the fixture's units.
    expect(said.replace(/\D/g, '')).toBe(`${nodes + model.main.script.units.length}${MOST_SELECTED}`);
    expect(seen.selected.filter((ringed) => ringed !== null)).toEqual([]);
    stage.dispose();
  });

  it('removes the selection with Delete as one undo step, and lets it go with Esc', async () => {
    const { stage, model, history, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    key('Delete');
    expect(model.main.terrain.lanes.objectType[nodeOf(TREE_AT)]).toBe(NO_OBJECT);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.erase', params: { count: 1 } });
    history.undo();
    click(canvas, TREE_AT.col, TREE_AT.row);
    pressEscape();
    expect(seen.selected.at(-1)).toBeNull();
    stage.dispose();
  });

  it('cuts with Ctrl + X, duplicates with Ctrl + D and takes every object with Ctrl + A from any tool', async () => {
    const clipboard = createObjectClipboard();
    const { stage, model, history, canvas, seen } = await selectingStage(undefined, undefined, clipboard);
    const { lanes, names } = model.main.terrain;
    click(canvas, TREE_AT.col, TREE_AT.row);
    key(CLIPBOARD_LETTERS.cut, { ctrlKey: true });
    expect(lanes.objectType[nodeOf(TREE_AT)]).toBe(NO_OBJECT);
    expect(clipboard.held).not.toBeNull();
    history.undo();
    click(canvas, STONE_AT.col, STONE_AT.row);
    expect(stage.framed()).toEqual({
      x0: STONE_AT.col,
      x1: STONE_AT.col,
      y0: STONE_AT.row,
      y1: STONE_AT.row,
    });
    // The browser's own Ctrl + D would bookmark the page.
    const duplicate = new KeyboardEvent('keydown', {
      key: CLIPBOARD_LETTERS.duplicate,
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(duplicate);
    expect([duplicate.defaultPrevented, seen.mouse.at(-1)]).toEqual([true, 'wkleja']);
    click(canvas, EMPTY_AT.col, EMPTY_AT.row);
    expect(names.objects[lanes.objectType[nodeOf(EMPTY_AT)] ?? NO_OBJECT]).toBe('stone 01');
    pressEscape();
    toolTile(stage.element, ERASE_TOOL)?.click();
    key(CLIPBOARD_LETTERS.all, { ctrlKey: true });
    expect(seen.tools.at(-1)).toBeNull();
    expect(seen.selected.at(-1)).toEqual(
      expect.arrayContaining([nodeOf(TREE_AT), nodeOf(STONE_AT), nodeOf(EMPTY_AT)]),
    );
    expect(stage.framed()).toMatchObject({ x0: 0, y0: 0 });
    stage.dispose();
  });

  it('ends a drag of the selection when an undo changes what it carries, and moves nothing on the release', async () => {
    const { stage, model, history, canvas } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    drag(canvas, TREE_AT, EMPTY_AT);
    press(canvas, 'pointerdown', EMPTY_AT.col, EMPTY_AT.row);
    press(canvas, 'pointermove', BESIDE_STONE.col, BESIDE_STONE.row);
    history.undo();
    press(canvas, 'pointerup', BESIDE_STONE.col, BESIDE_STONE.row, 0);
    press(canvas, 'click', BESIDE_STONE.col, BESIDE_STONE.row, 0);
    expect(model.main.terrain.lanes.objectType[nodeOf(TREE_AT)]).toBe(0);
    // The move undone still waits to be redone.
    expect([history.nextUndo, history.nextRedo?.name.key]).toEqual([null, 'objects.steps.move']);
    stage.dispose();
  });

  it('forgets why a drop was refused once another tool was chosen', async () => {
    const { stage, canvas, seen } = await selectingStage();
    click(canvas, TREE_AT.col, TREE_AT.row);
    drag(canvas, TREE_AT, STONE_AT);
    expect(seen.ghosts.at(-1)).toBe('tree 01 · zajęte: stone 01');
    toolTile(stage.element, ERASE_TOOL)?.click();
    toolTile(stage.element, POINTER_TOOL)?.click();
    expect(seen.ghosts.at(-1)).toBeNull();
    stage.dispose();
  });

  it('asks once before a removal that costs a start, and a cut cancelled there keeps the copy before it', async () => {
    const model = openMapModel(openedFixture().map);
    const { script } = model.main;
    const headquarters = {
      id: 'u9',
      kind: 'building',
      ...{ hx: 3, hy: 3 },
      seat: 0,
      houseType: HQ,
      set: 'viking',
    } as const;
    model.setDocument(null, 'script', { ...script, units: [...script.units, headquarters] }, ['units']);
    const clipboard = createObjectClipboard();
    const { stage, history, canvas } = await selectingStage(model, undefined, clipboard);
    click(canvas, TREE_AT.col, TREE_AT.row);
    key(CLIPBOARD_LETTERS.copy, { ctrlKey: true });
    const copied = clipboard.held;
    click(canvas, headquarters.hx, headquarters.hy);
    key(CLIPBOARD_LETTERS.cut, { ctrlKey: true });
    const questions = () => document.querySelectorAll('dialog');
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('dialog button')].find(
      (button) => button.textContent === 'Anuluj',
    );
    // Delete pressed again, or still held, falls on the question's own button.
    cancel?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    expect(questions()).toHaveLength(1);
    cancel?.click();
    expect([questions().length, history.nextUndo]).toEqual([0, null]);
    expect(copied).not.toBeNull();
    expect(clipboard.held).toBe(copied);
    stage.dispose();
  });
});
