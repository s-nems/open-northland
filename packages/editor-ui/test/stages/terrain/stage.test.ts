// @vitest-environment jsdom

import { HEX_EDGE_COUNT, hexEdgeNeighbourX, hexEdgeNeighbourY, NEUTRAL_TINT } from '@open-northland/data';
import { MOST_NAMES } from '@open-northland/editor/model';
import { describe, expect, it } from 'vitest';
import { TOOL_LETTERS } from '../../../src/stages/terrain/tools.js';
import { pressOnFocus } from '../../support/keyboard-focus.js';
import { DARK, openTerrainStage, TORCH, useTerrainStageDom, WIDTH } from '../../support/terrain-stage.js';

useTerrainStageDom();

describe('the Terrain stage', () => {
  it('paints a stroke as one undo step named after the tool and what it paints', async () => {
    const { terrain, history, key, pointer, stepName } = await openTerrainStage();
    key('t');
    pointer('pointerdown', 3, 4);
    pointer('pointermove', 6, 4);
    pointer('pointerup', 6, 4);
    expect(stepName()).toBe('ustawienie wysokości (50)');
    expect([3, 4, 5, 6].map((column) => terrain.lanes.elevation[4 * WIDTH + column])).toEqual([
      50, 50, 50, 50,
    ]);
    history.undo();
    expect(Array.from(terrain.lanes.elevation).every((height) => height === 20)).toBe(true);
    expect(history.nextUndo).toBeNull();
  });

  it('brings the one paste an undo took back into view, not the pastes before it', async () => {
    const { view, history, key, pointer, click, seen } = await openTerrainStage();
    const settled = () => new Promise((resolve) => setTimeout(resolve));
    key('s');
    pointer('pointerdown', 8, 8);
    pointer('pointermove', 10, 10);
    pointer('pointerup', 10, 10, { buttons: 0 });
    key('c', { ctrlKey: true });
    key('v', { ctrlKey: true });
    click(10, 9);
    await settled();
    click(3, 8);
    await settled();
    history.undo();
    view.travelled();
    // Three cells round the click, two nodes to a cell; the first paste stands from cell 9 on.
    expect(seen.revealed.at(-1)?.x0).toBeLessThanOrEqual(2 * 2);
    expect(seen.revealed.at(-1)?.x1).toBeLessThan(2 * 9);
  });

  it('refuses a ground stroke whose patterns the full dictionary has no room for, and says why', async () => {
    const { model, terrain, history, seen, view, click } = await openTerrainStage();
    const fill = model.editTerrain(null);
    for (let at = terrain.names.patterns.length; at < MOST_NAMES.patterns; at++)
      fill.nameIndex('patterns', `filler ${at}`);
    const fillers = fill.finish({ name: { key: 'fillers', params: {} }, stage: 'terrain' });
    if (fillers === null) throw new Error('the fillers changed nothing');
    history.record(fillers);
    const materials = Array.from(terrain.lanes.materials);
    view.element.querySelector<HTMLButtonElement>('.editor-swatch[data-ground="mud 2x2"]')?.click();
    click(4, 4);
    expect(seen.said).toEqual(['Mapa ma już najwięcej rodzajów podłoża lub obiektów, ile zapisuje']);
    expect(Array.from(terrain.lanes.materials)).toEqual(materials);
    expect(history.nextUndo?.name.key).toBe('fillers');
  });

  it('does the opposite under the right button: „Wysokość” lowers where it raises, the road comes off', async () => {
    const { key, click, chosenTool, seen, stepName } = await openTerrainStage();
    // F, the key „Obniż” had, chooses nothing now.
    const before = chosenTool();
    key('f');
    expect(chosenTool()).toBe(before);
    key('r');
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['podnosi teren', 'obniża teren']);
    const right = { button: 2, buttons: 2 };
    click(4, 4, right);
    expect(stepName()).toBe('obniżenie terenu');
    click(4, 4);
    expect(stepName()).toBe('podniesienie terenu');
    // „Lewy przycisk: obniża” swaps the two buttons.
    [...document.querySelectorAll<HTMLButtonElement>('button')]
      .find((made) => made.textContent === 'obniża')
      ?.click();
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['obniża teren', 'podnosi teren']);
    click(4, 4, right);
    expect(stepName()).toBe('podniesienie terenu');
    key('a');
    expect([seen.mouse?.left, seen.mouse?.right]).toEqual(['kładzie drogę', 'usuwa drogę']);
    // A tool without an opposite keeps the tool and paints nothing under the right button.
    key('g');
    click(4, 4, right);
    expect([chosenTool(), stepName()]).toEqual(['smooth', 'podniesienie terenu']);
  });

  it('roughens with „Nierówności” in other bumps at every stroke, and undoes and redoes the same ones', async () => {
    const { terrain, history, key, click, stepName } = await openTerrainStage();
    const heights = (): number[] => Array.from(terrain.lanes.elevation);
    key('n');
    click(4, 4);
    expect(stepName()).toBe('nierówności terenu');
    const first = heights();
    expect(first.some((height) => height !== 20)).toBe(true);
    history.undo();
    expect(heights().every((height) => height === 20)).toBe(true);
    history.redo();
    expect(heights()).toEqual(first);
    history.undo();
    click(4, 4);
    expect(heights()).not.toEqual(first);
  });

  it('leaves no step for a stroke that changed nothing, and none for one cancelled with Esc', async () => {
    const { terrain, history, seen, key, click, pointer } = await openTerrainStage();
    key('t');
    click(4, 4);
    history.undo();
    // The ground already stands at 20.
    const field = document.querySelector<HTMLInputElement>('.editor-number');
    if (field === null) throw new Error('the stage has no height field');
    field.value = '20';
    field.dispatchEvent(new Event('change', { bubbles: true }));
    click(6, 6);
    expect(history.nextUndo).toBeNull();
    key('r');
    pointer('pointerdown', 6, 6);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(terrain.lanes.elevation[6 * WIDTH + 6]).toBe(20);
    expect(history.nextUndo).toBeNull();
    expect(seen.said).toEqual(['Pociągnięcie anulowane: mapa jest taka jak przed nim.']);
  });

  it('strokes through a press the panel keeps the keyboard through, and a letter then arms the next tool', async () => {
    const { view, terrain, pointer, chosenTool, stepName } = await openTerrainStage();
    view.element.querySelector<HTMLButtonElement>('.editor-swatch[data-ground="mud 2x2"]')?.click();
    view.element.focus();
    /** A drag along row 4; whether the press kept the keyboard, as its mousedown after the pointer's. */
    const drag = (): boolean => {
      pointer('pointerdown', 3, 4);
      const kept = !pointer('mousedown', 3, 4, { cancelable: true });
      pointer('pointermove', 6, 4);
      pointer('pointerup', 6, 4, { buttons: 0 });
      return kept;
    };
    expect([drag(), document.activeElement, stepName()]).toEqual([
      true,
      view.element,
      'malowanie podłoża (Błoto)',
    ]);
    view.putDown();
    pressOnFocus(TOOL_LETTERS.height);
    expect([drag(), chosenTool(), stepName()]).toEqual([true, 'height', 'podniesienie terenu']);
    expect(terrain.lanes.elevation[4 * WIDTH + 4]).toBeGreaterThan(20);
  });

  it('paints „Barwa” with a swatch of the table and takes it off with „Bez barwy”', async () => {
    const { view, terrain, key, click, chosenTool, stepName } = await openTerrainStage();
    key('c');
    expect(chosenTool()).toBe('tint');
    // One swatch a colour: the dark entries share one, and the neutral entries have none.
    const swatches = [...view.element.querySelectorAll<HTMLElement>('.editor-tints__groups .editor-swatch')];
    expect(swatches.map((swatch) => swatch.dataset.tint)).toEqual([String(DARK), String(TORCH)]);
    swatches[1]?.click();
    click(4, 4);
    expect(terrain.lanes.tints[4 * WIDTH + 4]).toBe(TORCH);
    expect(stepName()).toBe('malowanie barwy (#c08040)');
    view.element.querySelector<HTMLElement>('.editor-tints__none')?.click();
    click(4, 4);
    expect(terrain.lanes.tints[4 * WIDTH + 4]).toBe(NEUTRAL_TINT);
    expect(stepName()).toBe('zdjęcie barwy');
  });

  it('lays „Droga” on the nodes it passes, skips the water and says so, and widens with ]', async () => {
    const { view, terrain, key, atNode, stepName, seen, chosenTool } = await openTerrainStage();
    key('a');
    expect(chosenTool()).toBe('road');
    expect(seen.mouse?.left).toBe('kładzie drogę');
    const nodes = 2 * WIDTH;
    atNode('pointerdown', 4, 6);
    atNode('pointermove', 8, 6);
    atNode('pointerup', 8, 6);
    expect([4, 5, 6, 7, 8].map((hx) => terrain.lanes.roads[6 * nodes + hx])).toEqual([1, 1, 1, 1, 1]);
    expect(stepName()).toBe('położenie drogi');
    expect(seen.said).toEqual([]);
    // The pond's vertex, of the cell (9, 9) on an odd row, touches water alone.
    atNode('pointerdown', 19, 18);
    atNode('pointerup', 19, 18);
    expect(terrain.lanes.roads[18 * nodes + 19]).toBe(0);
    expect(seen.said).toEqual(['Część pociągnięcia pominięto: woda albo skała.']);
    expect(seen.roads).toBe(true);
    key(']');
    view.hover({ col: 6, row: 6 });
    // Width 2: the hex under the pointer and its east and south-east neighbours.
    expect(seen.footprint).toEqual([
      { hx: 6, hy: 6 },
      { hx: 7, hy: 6 },
      { hx: 6, hy: 7 },
    ]);
    key('b');
    expect(seen.roads).toBe(false);
  });

  it('keeps a road one node wide on the map up and down its side edges', async () => {
    const { terrain, key, atNode, seen } = await openTerrainStage();
    key('a');
    const nodesX = 2 * WIDTH;
    for (const [column, from, to] of [
      [0, 6, 2],
      [nodesX - 1, 1, 7],
    ] as const) {
      atNode('pointerdown', column, from);
      atNode('pointermove', column, to);
      atNode('pointerup', column, to);
    }
    const laid: [number, number][] = [];
    terrain.lanes.roads.forEach((value, node) => {
      if (value === 1) laid.push([node % nodesX, Math.floor(node / nodesX)]);
    });
    // Each edge's road keeps to its own edge, every row of the way laid, and nothing was skipped.
    const west = laid.filter(([hx]) => hx <= 1);
    const east = laid.filter(([hx]) => hx >= nodesX - 2);
    expect(west.length + east.length).toBe(laid.length);
    expect(new Set(west.map(([, hy]) => hy))).toEqual(new Set([2, 3, 4, 5, 6]));
    expect(new Set(east.map(([, hy]) => hy))).toEqual(new Set([1, 2, 3, 4, 5, 6, 7]));
    expect(seen.said).toEqual([]);
  });

  it('keeps a road one node wide joined on a slant', async () => {
    const { terrain, key, atNode } = await openTerrainStage();
    key('a');
    atNode('pointerdown', 4, 4);
    atNode('pointermove', 9, 9);
    atNode('pointermove', 5, 13);
    atNode('pointerup', 5, 13);
    const nodesX = 2 * WIDTH;
    const laid = new Set<number>();
    terrain.lanes.roads.forEach((value, node) => {
      if (value === 1) laid.add(node);
    });
    // Every laid node reaches the first through laid neighbours.
    const reached = new Set([4 * nodesX + 4]);
    const queue = [4 * nodesX + 4];
    for (let node = queue.shift(); node !== undefined; node = queue.shift()) {
      const hx = node % nodesX;
      const hy = (node - hx) / nodesX;
      for (let edge = 0; edge < HEX_EDGE_COUNT; edge++) {
        const next = hexEdgeNeighbourY(hy, edge) * nodesX + hexEdgeNeighbourX(hx, hy, edge);
        if (laid.has(next) && !reached.has(next)) {
          reached.add(next);
          queue.push(next);
        }
      }
    }
    expect(reached.size).toBe(laid.size);
    expect(laid.has(9 * nodesX + 9) && laid.has(13 * nodesX + 5)).toBe(true);
  });

  it('goes on with a ground stroke through a pan the camera took, as one step', async () => {
    const { history, terrain, key, pointer } = await openTerrainStage();
    key('t');
    pointer('pointerdown', 2, 2);
    pointer('lostpointercapture', 2, 2, { buttons: 5 });
    pointer('pointermove', 4, 2, { buttons: 5 });
    pointer('pointermove', 6, 6);
    pointer('pointerup', 6, 6);
    expect(terrain.lanes.elevation[2 * WIDTH + 2]).toBe(50);
    expect(terrain.lanes.elevation[6 * WIDTH + 6]).toBe(50);
    // The pan's way is not painted.
    expect(terrain.lanes.elevation[2 * WIDTH + 4]).toBe(20);
    history.undo();
    expect(history.nextUndo).toBeNull();
  });

  it('fills a selection from the panel of „Zaznacz” and lists its ground first in „Ostatnie”, and a letter in its dialog chooses no tool', async () => {
    const { key, chosenTool, pointer, terrain, stepName } = await openTerrainStage();
    key('s');
    pointer('pointerdown', 2, 2);
    pointer('pointermove', 4, 4);
    pointer('pointerup', 4, 4, { buttons: 0 });
    document.querySelector<HTMLButtonElement>('.editor-region__fills [data-fill="ground"]')?.click();
    const swatch = document.querySelector<HTMLButtonElement>('dialog .editor-swatch[data-ground="mud 2x2"]');
    swatch?.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true }));
    expect(chosenTool()).toBe('select');
    swatch?.click();
    document.querySelector<HTMLButtonElement>('dialog .on-button--primary')?.click();
    expect(stepName()).toBe('wypełnienie podłożem (Błoto)');
    expect(terrain.names.materials[terrain.lanes.materials[3 * WIDTH + 3] ?? 0]).toBe('mud 2x2');
    expect(terrain.names.materials[terrain.lanes.materials[3 * WIDTH + 5] ?? 0]).toBe('meadow green');
    const recent = document.querySelector<HTMLElement>('.editor-palette__recent-row .editor-swatch');
    expect(recent?.dataset.ground).toBe('mud 2x2');
  });
});
