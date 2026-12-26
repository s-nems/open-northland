// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { drawnLayer } from '../../../../../editor/test/support/ground.js';
import { openTerrainStage, useTerrainStageDom, WIDTH } from '../../../support/terrain-stage.js';

useTerrainStageDom();

describe('„Popraw pole”', () => {
  /** The cell (9, 8) above the pond, whose water triangle A the rule lays meadow over. */
  const SHORE = 8 * WIDTH + 9;
  const stateOf = (view: { element: HTMLElement }) =>
    view.element.querySelector('.editor-fix .editor-note')?.textContent ?? '';
  /** „Teraz”, then the variants. */
  const tilesOf = (view: { element: HTMLElement }) => [
    ...view.element.querySelectorAll<HTMLButtonElement>('.editor-fix__variant'),
  ];
  /** The panel reads the cell again once the edit ended. */
  const settled = () => Promise.resolve();

  it('chooses a cell, writes a variant as one step and lets the cell go with Esc', async () => {
    const opened = await openTerrainStage();
    const { view, terrain, history, key, click, pointer, seen, chosenTool, stepName } = opened;
    key('h');
    expect(chosenTool()).toBe('fix');
    expect(seen.mouse?.left).toBe('wybiera pole');
    expect(seen.mouse?.keys.map((hint) => hint.does)).toEqual(['odznacza pole']);
    expect(stateOf(view)).toBe('Kliknij pole na mapie, a potem wybierz dla niego styk podłoży albo cień.');
    click(9, 8);
    expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
    // The map stores no overlay there, and the rule lays meadow.
    expect(stateOf(view)).toBe(
      'Pole przy hexie 18, 16. Styk zapisany w mapie różni się od doboru automatycznego.',
    );
    const tiles = tilesOf(view);
    expect(tiles).toHaveLength(13);
    // „Teraz” is the cell as it looks: no variant holds both its triangles.
    expect(tiles[0]?.getAttribute('aria-pressed')).toBe('true');
    expect(tiles.map((tile) => tile.getAttribute('aria-label')).slice(0, 5)).toEqual([
      'Pole tak, jak wyglądało, gdy je wybrano. Kliknij, żeby do tego wrócić.',
      'Styk w rogach: lewy górny (wzór 1)',
      'Styk w rogach: lewy górny (wzór 2)',
      'Styk w rogach: prawy górny, prawy dolny i lewy dolny (wzór 1)',
      'Styk w rogach: prawy górny, prawy dolny i lewy dolny (wzór 2)',
    ]);
    const before = [terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]];
    tiles[2]?.click();
    expect(stepName()).toBe('wybór styku podłoży');
    expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toBe('meadow 2 5');
    expect(drawnLayer(terrain, terrain.lanes.transitionsB1[SHORE] ?? 0)).toBe('meadow 2 5');
    expect(terrain.lanes.picks[SHORE]).toBe(1);
    await settled();
    expect(
      tilesOf(view)
        .map((tile) => tile.getAttribute('aria-pressed'))
        .indexOf('true'),
    ).toBe(2);
    expect(stateOf(view)).toBe('Pole przy hexie 18, 16. Styk wybrany ręcznie.');
    // „Teraz” puts back the look the cell had when it was chosen, as a step of its own.
    tilesOf(view)[0]?.click();
    expect(stepName()).toBe('powrót do wyglądu pola z chwili wyboru');
    expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
    await settled();
    expect(tilesOf(view)[0]?.getAttribute('aria-pressed')).toBe('true');
    history.undo();
    expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toBe('meadow 2 5');
    history.undo();
    expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
    key('Escape');
    expect(seen.cells?.chosen).toBeNull();
    expect(stateOf(view)).toBe('Kliknij pole na mapie, a potem wybierz dla niego styk podłoży albo cień.');
    // The right button lets the cell go as Esc does, under the app's own catch of every right press.
    const catchRight = (event: Event) => event.preventDefault();
    window.addEventListener('contextmenu', catchRight, { capture: true });
    click(9, 8);
    pointer('contextmenu', 9, 8, { buttons: 2 });
    expect(seen.cells?.chosen).toBeNull();
    // Both take back a choice still in progress, and the cell chosen before it stays with the look it
    // had when it was chosen.
    click(9, 8);
    tilesOf(view)[2]?.click();
    pointer('pointerdown', 4, 4);
    expect(seen.cells?.chosen).toEqual({ column: 4, row: 4 });
    pointer('contextmenu', 4, 4, { buttons: 2 });
    expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
    tilesOf(view)[0]?.click();
    expect([terrain.lanes.transitionsA1[SHORE], terrain.lanes.picks[SHORE]]).toEqual(before);
    pointer('pointerdown', 4, 4);
    key('Escape');
    expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
    window.removeEventListener('contextmenu', catchRight, { capture: true });
    key('b');
    // A tool put down draws nothing.
    expect(seen.cells).toBeNull();
  });

  it('restores the automatic choice as one step, and says where the cell has it already', async () => {
    const { view, terrain, history, key, click, seen, stepName } = await openTerrainStage();
    key('h');
    click(9, 8);
    const restore = () => view.element.querySelector<HTMLButtonElement>('.editor-fix__restore')?.click();
    restore();
    expect(stepName()).toBe('dobór automatyczny pola');
    expect(drawnLayer(terrain, terrain.lanes.transitionsA1[SHORE] ?? 0)).toMatch(/^meadow [12] \d$/);
    await settled();
    expect(stateOf(view)).toBe('Pole przy hexie 18, 16. Styk i cień są dobrane automatycznie.');
    const step = history.nextUndo;
    restore();
    expect(history.nextUndo).toBe(step);
    expect(seen.said).toEqual(['To pole ma już dobór automatyczny, więc nic się nie zmieniło.']);
    tilesOf(view)[0]?.click();
    expect(seen.said).toEqual([]);
  });

  it('goes back to the cell chosen before when the right button joins a choice', async () => {
    const { key, click, pointer, seen } = await openTerrainStage();
    key('h');
    click(9, 8);
    pointer('pointerdown', 4, 4);
    pointer('pointermove', 4, 4, { buttons: 3 });
    pointer('contextmenu', 4, 4, { button: 2, buttons: 3 });
    expect(seen.cells?.chosen).toEqual({ column: 9, row: 8 });
  });
});
