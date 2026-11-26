// @vitest-environment jsdom

import { groundTable } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { openMapModel } from '@open-northland/editor/model';
import { landscapeKinds } from '@open-northland/editor/objects';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import type { NodeRange } from '../../../../../src/entries/editor/layers/range.js';
import type { MapPick } from '../../../../../src/entries/editor/shell/armed.js';
import { createObjectsStage } from '../../../../../src/entries/editor/stages/objects/stage.js';
import { loadEditorMessages } from '../../../../../src/i18n/editor/index.js';

/** The fixture's patterns: `meadow 01` walks, `water 01` is water. */
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
const TREE = landscapeKinds({
  landscape: [{ typeId: 4, id: 'tree', maxValency: 3, allowedOnEverything: true }],
  landscapeGfx: [{ editName: 'beech 01', logicType: 4, maxValency: 3, frames: [0, 1, 2] }],
}).get('beech 01');
/** The fixture's node 0 holds nothing. */
const FREE_NODE = { col: 0, row: 0 };

/** jsdom lays nothing out, so it has no scrolling into view. */
const scrollIntoView = Element.prototype.scrollIntoView;

beforeEach(() => {
  Element.prototype.scrollIntoView = () => {};
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
});
afterEach(() => {
  Element.prototype.scrollIntoView = scrollIntoView;
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

async function openedStage() {
  if (TREE === undefined) throw new Error('no tree kind');
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const canvas = document.body.appendChild(document.createElement('canvas'));
  const seen = { pick: null as MapPick | null, revealed: [] as NodeRange[], mouse: [] as (string | null)[] };
  const stage = createObjectsStage({
    words: await loadEditorMessages('pol'),
    model,
    history,
    content: {
      catalogue: [
        {
          thing: 'landscape',
          kind: TREE,
          label: 'Buk 1',
          gameName: null,
          level: { kind: 'growth' },
          group: null,
          rarelyPlaced: false,
          size: null,
          bodyCells: 0,
          alike: null,
          search: { name: ['buk', '1'], graphic: ['beech', '01'], category: [] },
        },
      ],
      grounds: GROUNDS,
      sprite: async () => null,
      chestReward: () => null,
      graphicLabel: () => null,
    },
    map: {
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      arm: (pick) => {
        seen.pick = pick;
      },
      release: () => {},
      setMouse: (mouse) => seen.mouse.push(mouse?.left ?? null),
      reveal: (box) => seen.revealed.push(box),
      ghost: () => {},
      buildingAt: () => null,
      objectAt: () => null,
      walkable: () => true,
      ownerColour: () => 0,
    },
    toast: () => {},
  });
  document.body.append(stage.element);
  stage.opened();
  const { pick } = seen;
  if (pick === null) throw new Error('the stage armed nothing');
  return { stage, history, canvas, pick, seen };
}

describe('the Objects stage', () => {
  it('brings an undone or redone placement into view', async () => {
    const { stage, history, pick, seen } = await openedStage();
    pick.picked(FREE_NODE, 0, { alt: false, clientX: 0, clientY: 0 });
    history.undo();
    stage.travelled();
    history.redo();
    stage.travelled();
    const node = { x0: FREE_NODE.col, x1: FREE_NODE.col, y0: FREE_NODE.row, y1: FREE_NODE.row };
    expect(seen.revealed).toEqual([node, node]);
    stage.dispose();
  });

  it('keeps the keyboard on its panel after a press on the map, never on the page', async () => {
    const { stage, canvas } = await openedStage();
    (document.activeElement as HTMLElement | null)?.blur();
    canvas.dispatchEvent(new Event('pointerup'));
    expect(document.activeElement).toBe(stage.element);
    stage.dispose();
  });

  it('says on the mouse line that the tool is put down, also when the stage opens again, and nothing once left', async () => {
    const { stage, pick, seen } = await openedStage();
    pick.cancelled();
    stage.left();
    stage.opened();
    expect(seen.mouse.slice(-4)).toEqual([null, 'nic, narzędzie odłożone', null, 'nic, narzędzie odłożone']);
    stage.dispose();
  });

  it('keeps the keyboard on a tile chosen by keyboard', async () => {
    const { stage } = await openedStage();
    const tile = stage.element.querySelector<HTMLButtonElement>('.editor-objects__tile');
    if (tile === null) throw new Error('no tile');
    tile.focus();
    tile.click();
    expect(document.activeElement).toBe(tile);
    stage.dispose();
  });

  it('takes the tool up again with Alt + click on a placed kind while it is put down', async () => {
    const { stage, canvas, pick, seen } = await openedStage();
    pick.picked(FREE_NODE, 0, { alt: false, clientX: 0, clientY: 0 });
    pick.cancelled();
    canvas.dispatchEvent(
      new MouseEvent('pointerup', {
        altKey: true,
        button: 0,
        clientX: FREE_NODE.col,
        clientY: FREE_NODE.row,
      }),
    );
    expect([seen.pick !== pick, seen.mouse.at(-1)]).toEqual([true, 'stawia: Buk 1']);
    stage.dispose();
  });

  it('leaves the mouse line alone when another stage opens while it is not open', async () => {
    const { stage, seen } = await openedStage();
    stage.left();
    const said = seen.mouse.length;
    // The Terrain tab clicked again, or a trail entry to another stage.
    stage.left();
    expect(seen.mouse.length).toBe(said);
    stage.dispose();
  });
});
