// @vitest-environment jsdom

import { halfTurnedRegion, mirroredRegion, NO_OBJECT } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { openTerrainStage, useTerrainStageDom, WIDTH } from '../../../support/terrain-stage.js';

useTerrainStageDom();

describe('„Zaznacz” of the Terrain stage', () => {
  it('selects with a drag under „Zaznacz”, copies, pastes where a click lands as one step, until Esc', async () => {
    const { view, key, chosenTool, seen, pointer, click, terrain, history, stepName, clipboard } =
      await openTerrainStage();
    key('s');
    expect(chosenTool()).toBe('select');
    expect(seen.mouse?.left).toBe('zaznacza prostokąt');
    // The pond at (9, 9) with a cell of meadow round it.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    expect(seen.region?.selection?.cells).toEqual({ minCol: 8, maxCol: 10, minRow: 8, maxRow: 10 });
    // F frames the cells corner to corner: an even row's south-west corner at node 2 * 8 - 1, the odd
    // row's north-east one at 2 * 10 + 1 + 2, the last row's south edge at 2 * 10 + 2.
    expect(view.framed()).toEqual({ x0: 15, x1: 23, y0: 16, y1: 22 });
    key('c', { ctrlKey: true });
    expect(clipboard.held?.region).toMatchObject({ columns: 3, rows: 3 });
    key('v', { ctrlKey: true });
    expect(seen.mouse?.left).toBe('wkleja fragment');
    pointer('pointermove', 4, 4, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({
      refused: false,
      label: 'Wklejasz, bez zmian. Kliknij, żeby wkleić',
    });
    const water = terrain.names.materials.indexOf('water shallow');
    click(4, 4);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    expect(terrain.lanes.materials[4 * WIDTH + 4]).toBe(water);
    // The paste stays armed; Esc ends it, then lets the selection go.
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['kończy wklejanie']);
    key('Escape');
    expect(seen.mouse?.left).toBe('zaznacza prostokąt');
    key('Escape');
    expect(seen.region?.selection).toBeNull();
    history.undo();
    expect(terrain.lanes.materials[4 * WIDTH + 4]).not.toBe(water);
  });

  it('pastes „Bez tła” only what stands out of the ground round a copy, and the map keeps its own there', async () => {
    const { key, pointer, click, terrain, seen } = await openTerrainStage();
    key('s');
    // The pond at (9, 9) with a cell of meadow round it: the meadow is its background.
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const [water, house] = ['water shallow', 'house all'].map((name) =>
      terrain.names.materials.indexOf(name),
    );
    const bare = document.querySelector<HTMLElement>('[data-key="region.withoutBackground"]');
    bare?.click();
    key('v', { ctrlKey: true });
    // The pond lands beside the house ground at (10, 2), its meadow on it.
    const ponds = (): number => terrain.lanes.materials.filter((material) => material === water).length;
    pointer('pointermove', 9, 2, { buttons: 0 });
    click(9, 2);
    expect(ponds()).toBe(2);
    expect(terrain.lanes.materials[2 * WIDTH + 10]).toBe(house);
    // With the background the same paste lays its meadow over the house ground.
    bare?.click();
    pointer('pointermove', 9, 2, { buttons: 0 });
    click(9, 2);
    expect(ponds()).toBe(2);
    expect(terrain.lanes.materials[2 * WIDTH + 10]).not.toBe(house);
    expect(seen.said).toEqual([]);
  });

  it('moves a selection with D only on the drop, as one step its objects and units go along with, and an undo puts them back', async () => {
    const { model, terrain, history, key, pointer, click, seen, stepName, clipboard } =
      await openTerrainStage();
    // A beech on the vertex of the cell (2, 1), beside the fixture's person on node (4, 2).
    const beech = { hx: 5, hy: 2 };
    const beechNode = beech.hy * 2 * WIDTH + beech.hx;
    const plant = model.editTerrain(null);
    plant.set('objectType', beechNode, plant.nameIndex('objects', 'beech 01'));
    plant.finish({ name: { key: 'test', params: {} }, stage: 'terrain' });
    const objects = Array.from(terrain.lanes.objectType);
    const materials = Array.from(terrain.lanes.materials);
    const { units } = model.main.script;
    key('s');
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held;
    key('d');
    expect(seen.mouse?.left).toBe('upuszcza fragment');
    pointer('pointermove', 7, 7, { buttons: 0 });
    // Until the drop the map, the script and the clipboard stay as they were.
    expect(history.nextUndo).toBeNull();
    expect(Array.from(terrain.lanes.objectType)).toEqual(objects);
    expect(model.main.script.units).toBe(units);
    expect(clipboard.held).toBe(copied);
    click(7, 7);
    expect(stepName()).toBe('przeniesienie fragmentu (3 x 3)');
    expect(terrain.lanes.objectType[beechNode]).toBe(NO_OBJECT);
    expect(Array.from(terrain.lanes.objectType).filter((type) => type !== NO_OBJECT)).toHaveLength(1);
    // The person keeps its id on its new node.
    const person = model.main.script.units.find((unit) => unit.id === 'u2');
    expect(person).toBeDefined();
    expect([person?.hx, person?.hy]).not.toEqual([4, 2]);
    history.undo();
    expect(Array.from(terrain.lanes.objectType)).toEqual(objects);
    expect(Array.from(terrain.lanes.materials)).toEqual(materials);
    expect(model.main.script.units).toEqual(units);
    expect(history.nextUndo).toBeNull();
  });

  it('refuses a paste past the map’s edge under the pointer and pastes nothing', async () => {
    const { key, seen, pointer, click, history } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 7, 6);
    pointer('pointerup', 7, 6, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 0, 0, { buttons: 0 });
    expect(seen.region?.ghost).toMatchObject({ refused: true, label: 'Fragment nie mieści się tu na mapie' });
    click(0, 0);
    expect(history.nextUndo).toBeNull();
  });

  it('lays the clipboard out with X, Y and O, a turn twice as copied, and shows it at once', async () => {
    const { key, seen, pointer, clipboard } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 8, 7);
    pointer('pointermove', 11, 10);
    pointer('pointerup', 11, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held?.region;
    key('x');
    expect(clipboard.held?.layout).toBe('mirroredX');
    // A turn arms the paste, so its ghost follows the pointer.
    expect(seen.mouse?.left).toBe('wkleja fragment');
    key('y');
    expect(clipboard.held?.layout).toBe('halfTurned');
    key('o');
    expect(clipboard.held?.layout).toBe('same');
    expect(clipboard.held?.region).toEqual(copied);
    expect(clipboard.held?.region).not.toBe(copied);
  });

  it('turns the clipboard a quarter with Shift + O, says it stretches, and twice is the exact half turn', async () => {
    const { view, key, seen, pointer, click, clipboard, stepName } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 7, 6);
    pointer('pointermove', 11, 9);
    pointer('pointerup', 11, 9, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held?.region;
    if (copied === undefined) throw new Error('nothing was copied');
    const note = () =>
      [...view.element.querySelectorAll('.editor-region .editor-note')]
        .map((line) => line.textContent ?? '')
        .find((text) => text.startsWith('Skopiowano'));
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('quarterTurned');
    expect(clipboard.held?.region).toMatchObject({ columns: copied.rows, rows: copied.columns });
    expect(note()).toBe(
      `Skopiowano: ${copied.rows} x ${copied.columns} pól, obrócony o 90° (rozciągnięty). Ćwierć obrotu rozciąga kształt, bo siatka mapy nie jest kwadratowa. Styki podłoży dobiorą się na nowo, a ręcznie poprawione pola i zapisana w mapie trudność chodzenia wrócą do doboru automatycznego.`,
    );
    pointer('pointermove', 5, 5, { buttons: 0 });
    expect(seen.region?.ghost?.label).toBe('Wklejasz, obrócony o 90° (rozciągnięty). Kliknij, żeby wkleić');
    click(5, 5);
    expect(stepName()).toBe(`wklejenie fragmentu (${copied.rows} x ${copied.columns})`);
    // A mirror of the turned region keeps it turned; the next quarter is the exact half turn of it.
    key('x');
    expect(clipboard.held?.layout).toBe('quarterTurnedMirroredX');
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('mirroredX');
    expect(clipboard.held?.region).toEqual(mirroredRegion(copied, 'horizontal'));
    key('x');
    key('O', { shiftKey: true });
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('halfTurned');
    expect(clipboard.held?.region).toEqual(halfTurnedRegion(copied));
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('threeQuarterTurned');
    key('O', { shiftKey: true });
    expect(clipboard.held?.layout).toBe('same');
    expect(clipboard.held?.region).toEqual(copied);
  });

  it('closes a paste’s question when the map changes under it, the paste still armed', async () => {
    const { key, pointer, click, history, stepName, model } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 6, 6, { buttons: 0 });
    click(6, 6);
    expect(stepName()).toBe('wklejenie fragmentu (3 x 3)');
    // Over the fixture's person on node (4, 2) the paste asks first; an undo lands meanwhile.
    pointer('pointermove', 2, 2, { buttons: 0 });
    click(2, 2);
    const primary = () => document.querySelector<HTMLButtonElement>('dialog .on-button--primary');
    const person = () =>
      model.main.script.units.some((unit) => unit.hx === 4 && unit.hy === 2 && unit.id === 'u2');
    expect(primary()).not.toBeNull();
    history.undo();
    expect([primary(), history.nextUndo, person()]).toEqual([null, null, true]);
    // The next click asks again, and its answer pastes.
    pointer('pointermove', 2, 2, { buttons: 0 });
    click(2, 2);
    primary()?.click();
    expect([stepName(), person()]).toEqual(['wklejenie fragmentu (3 x 3)', false]);
  });

  it('keeps the clipboard when a cut is cancelled at its question', async () => {
    const { key, pointer, clipboard, history } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    const copied = clipboard.held;
    // Round the fixture's person on node (4, 2): the cut asks first.
    pointer('pointerdown', 1, 0);
    pointer('pointermove', 3, 2);
    pointer('pointerup', 3, 2, { buttons: 0 });
    key('x', { ctrlKey: true });
    const cancel = [...document.querySelectorAll<HTMLButtonElement>('dialog .on-button')].find(
      (button) => !button.classList.contains('on-button--primary'),
    );
    cancel?.click();
    expect(history.nextUndo).toBeNull();
    expect(clipboard.held).toBe(copied);
  });

  it('takes a drag back when the right button joins it, and keeps what was selected before', async () => {
    const { key, seen, pointer } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 4, 4);
    pointer('pointerup', 4, 4, { buttons: 0 });
    const before = seen.region?.selection?.cells;
    pointer('pointerdown', 6, 6);
    pointer('pointermove', 8, 8);
    pointer('pointermove', 8, 8, { buttons: 3 });
    pointer('contextmenu', 8, 8, { button: 2, buttons: 3 });
    expect(before).toBeDefined();
    expect(seen.region?.selection?.cells).toEqual(before);
  });

  it('moves the ghost with the map that slides under a still pointer, and hides it over the interface', async () => {
    const { key, seen, pointer, view } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 3, 3);
    pointer('pointerup', 3, 3, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 5, 5, { buttons: 0 });
    // The shell tells the node under the pointer once the view has moved.
    view.hover({ col: 8, row: 12 });
    expect(seen.region?.ghost?.pointer).toEqual({ hx: 8, hy: 12 });
    view.hover(null);
    expect(seen.region?.ghost).toBeNull();
  });

  it('says why a drop is refused where it landed, also where the map slid under a still pointer', async () => {
    const { key, seen, pointer, click } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 7, 6);
    pointer('pointerup', 7, 6, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    pointer('pointermove', 5, 5, { buttons: 0 });
    click(0, 0);
    expect(seen.region?.ghost).toMatchObject({ refused: true, label: 'Fragment nie mieści się tu na mapie' });
  });
});
