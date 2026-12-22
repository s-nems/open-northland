// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { TOOL_LETTERS } from '../../../../src/stages/terrain/tools.js';
import { openTerrainStage, useTerrainStageDom } from '../../../support/terrain-stage.js';

useTerrainStageDom();

describe('„Obszar pogody”', () => {
  const area = (x0: number, y0: number, x1: number, y1: number, density = 5000) => ({
    kind: 'rain' as const,
    min: { hx: x0, hy: y0 },
    max: { hx: x1, hy: y1 },
    density,
  });
  /** The stage on „Obszar pogody” over a map that starts with `areas`. */
  const withAreas = async (areas: ReturnType<typeof area>[]) => {
    const opened = await openTerrainStage();
    const { script } = opened.model.main;
    opened.model.setDocument(null, 'script', { ...script, start: { ...script.start, weather: areas } }, [
      'terrain',
    ]);
    opened.key(TOOL_LETTERS.weather);
    return opened;
  };
  const click = (
    atNode: (type: string, hx: number, hy: number, init?: MouseEventInit) => void,
    hx: number,
    hy: number,
  ) => {
    atNode('pointerdown', hx, hy);
    atNode('pointerup', hx, hy);
  };
  const lit = (view: { element: HTMLElement }) =>
    [...view.element.querySelectorAll('.editor-weather__area')].map((row) =>
      row.getAttribute('aria-pressed'),
    );

  it('draws a weather area with a drag, changes the selected one and removes it, each a step', async () => {
    const { view, model, history, key, atNode, stepName, terrain, seen } = await openTerrainStage();
    key(TOOL_LETTERS.weather);
    const before = Array.from(terrain.lanes.elevation);
    atNode('pointerdown', 2, 2);
    atNode('pointermove', 10, 8);
    atNode('pointerup', 10, 8);
    expect(model.main.script.start.weather).toEqual([
      { kind: 'rain', min: { hx: 2, hy: 2 }, max: { hx: 10, hy: 8 }, density: 5000 },
    ]);
    expect(stepName()).toBe('obszar pogody (Deszcz)');
    expect(Array.from(terrain.lanes.elevation)).toEqual(before);
    const snow = [...view.element.querySelectorAll<HTMLElement>('.editor-weather .on-segmented button')].find(
      (option) => option.textContent === 'Śnieg',
    );
    snow?.click();
    expect(model.main.script.start.weather[0]?.kind).toBe('snow');
    expect(stepName()).toBe('zmiana obszaru pogody');
    // The east edge of the selected area drags.
    atNode('pointerdown', 10, 5);
    atNode('pointermove', 14, 5);
    atNode('pointerup', 14, 5);
    expect(model.main.script.start.weather[0]?.max).toEqual({ hx: 14, hy: 8 });
    // A drag from inside an area makes another over it; a click on one selects it.
    atNode('pointerdown', 5, 5);
    atNode('pointermove', 7, 9);
    atNode('pointerup', 7, 9);
    expect(model.main.script.start.weather[1]).toMatchObject({
      min: { hx: 5, hy: 5 },
      max: { hx: 7, hy: 9 },
    });
    atNode('pointerdown', 12, 4);
    atNode('pointerup', 12, 4);
    const rows = [...view.element.querySelectorAll<HTMLElement>('.editor-weather__area')];
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    // „Pokaż na mapie” of the second area frames it and leaves the first selected.
    view.element.querySelectorAll<HTMLElement>('.editor-weather .editor-show-on-map')[1]?.click();
    expect(seen.placesShown).toEqual([{ kind: 'nodes', box: { x0: 5, x1: 7, y0: 5, y1: 9 } }]);
    expect(rows.map((row) => row.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    view.element.querySelector<HTMLElement>('.editor-weather [data-remove]')?.click();
    expect(model.main.script.start.weather).toHaveLength(1);
    expect(stepName()).toBe('usunięcie obszaru pogody');
    history.undo();
    expect(model.main.script.start.weather).toHaveLength(2);
  });

  it('keeps the selected area selected when one before it goes, and lights no other', async () => {
    const { view, atNode } = await withAreas([area(2, 2, 4, 4), area(8, 2, 10, 4), area(14, 2, 16, 4)]);
    click(atNode, 9, 3);
    expect(lit(view)).toEqual(['false', 'true', 'false']);
    view.element.querySelector<HTMLElement>('.editor-weather [data-remove]')?.click();
    expect(lit(view)).toEqual(['true', 'false']);
  });

  it('takes back an edge drag the list changed under, and moves no other area', async () => {
    const { model, history, atNode } = await withAreas([area(2, 2, 6, 6)]);
    atNode('pointerdown', 9, 9);
    atNode('pointermove', 12, 12);
    atNode('pointerup', 12, 12);
    click(atNode, 4, 4);
    atNode('pointerdown', 6, 4);
    atNode('pointermove', 9, 4);
    history.undo();
    atNode('pointermove', 10, 4);
    atNode('pointerup', 10, 4);
    expect(model.main.script.start.weather).toEqual([area(2, 2, 6, 6)]);
  });

  it('shows a selected imported density as it is, and leaves the next area its own', async () => {
    const { view, model, key, atNode } = await withAreas([area(2, 2, 6, 6, 35)]);
    click(atNode, 4, 4);
    expect(view.element.querySelector('.editor-weather output')?.textContent).toBe('0,35');
    // A kind given to the selected area is that area's alone.
    [...view.element.querySelectorAll<HTMLElement>('.editor-weather .on-segmented button')]
      .find((option) => option.textContent === 'Śnieg')
      ?.click();
    expect(model.main.script.start.weather[0]?.kind).toBe('snow');
    key('Escape');
    atNode('pointerdown', 9, 9);
    atNode('pointermove', 12, 12);
    atNode('pointerup', 12, 12);
    expect(model.main.script.start.weather[1]).toMatchObject({ kind: 'rain', density: 5000 });
  });

  it('reaches an area under a later, larger one with a click again on the same spot', async () => {
    const { view, atNode } = await withAreas([area(4, 4, 6, 6), area(2, 2, 12, 12)]);
    click(atNode, 5, 5);
    expect(lit(view)).toEqual(['true', 'false']);
    click(atNode, 5, 5);
    expect(lit(view)).toEqual(['false', 'true']);
    click(atNode, 5, 5);
    expect(lit(view)).toEqual(['true', 'false']);
  });

  it('ends a drag whose capture was lost on a release over the panel, with the area drawn so far', async () => {
    const { view, model, history, atNode } = await withAreas([]);
    atNode('pointerdown', 2, 2);
    atNode('pointermove', 4, 4);
    atNode('lostpointercapture', 4, 4, { buttons: 1 });
    view.element.dispatchEvent(
      new MouseEvent('pointerup', { clientX: 30, clientY: 4, bubbles: true, buttons: 0 }),
    );
    expect(model.main.script.start.weather).toEqual([area(2, 2, 4, 4)]);
    expect(history.nextUndo).not.toBeNull();
  });

  it('takes an edge drag back when the right button joins it, and keeps the area selected', async () => {
    const { view, model, atNode } = await withAreas([area(2, 2, 6, 6)]);
    click(atNode, 4, 4);
    atNode('pointerdown', 6, 4);
    atNode('pointermove', 9, 4);
    // The browser tells the press as a move with both buttons and then as its menu.
    atNode('pointermove', 9, 4, { buttons: 3 });
    atNode('contextmenu', 9, 4, { button: 2, buttons: 3 });
    expect([model.main.script.start.weather, lit(view)]).toEqual([[area(2, 2, 6, 6)], ['true']]);
    // A right click of its own lets the area go.
    atNode('pointerup', 9, 4, { buttons: 0 });
    atNode('pointerdown', 9, 4, { button: 2, buttons: 2 });
    atNode('contextmenu', 9, 4, { button: 2, buttons: 2 });
    expect(lit(view)).toEqual(['false']);
  });
});
