// @vitest-environment jsdom

import { groundTable } from '@open-northland/data/map-format';
import { createHistory } from '@open-northland/editor/history';
import { NO_OBJECT, openMapModel } from '@open-northland/editor/model';
import { landscapeKinds } from '@open-northland/editor/objects';
import { describe, expect, it } from 'vitest';
import { openedFixture } from '../../../../../../editor/test/fixtures/map.js';
import { createArmedMap, type MapPick } from '../../../../../src/entries/editor/shell/armed.js';
import type { CatalogueEntry } from '../../../../../src/entries/editor/stages/objects/catalogue.js';
import type { GhostView } from '../../../../../src/entries/editor/stages/objects/ghost.js';
import { createPlaceTool } from '../../../../../src/entries/editor/stages/objects/place-tool.js';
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
const ROCK = landscapeKinds({
  landscape: [{ typeId: 15, id: 'rock', maxValency: 6, allowedOnEverything: true }],
  landscapeGfx: [{ editName: 'rock 01', logicType: 15, maxValency: 4, frames: [0, 1, 2, 3] }],
}).get('rock 01');
/** The fixture's node 2 holds its tree at level 3; node 0 holds nothing; node 4 lies under a building and node 20 holds a wall of seat 1. */
const TREE_NODE = { col: 2, row: 0 };
const FREE_NODE = { col: 0, row: 0 };
const BUILDING_NODE = { col: 4, row: 0 };

/** The tool over the fixture, arming `arm` (by default a stand-in that keeps the pick). */
async function toolOver(arm?: (pick: MapPick) => void, release?: () => void) {
  if (ROCK === undefined) throw new Error('no rock kind');
  const words = (await loadEditorMessages('pol')).objects;
  const model = openMapModel(openedFixture().map);
  const history = createHistory();
  const entry: CatalogueEntry = {
    kind: ROCK,
    label: 'Skała',
    gameName: null,
    level: { kind: 'fixed' },
    search: '',
  };
  const seen = {
    hints: [] as string[],
    ghosts: [] as (GhostView | null)[],
    took: [] as unknown[],
    pick: null as MapPick | null,
    putDowns: 0,
  };
  const tool = createPlaceTool({
    words,
    model,
    history,
    grounds: GROUNDS,
    map: {
      arm: (pick) => {
        seen.pick = pick;
        arm?.(pick);
      },
      release: () => release?.(),
      hint: (mouse) => seen.hints.push(mouse),
      ghost: (view) => seen.ghosts.push(view),
      buildingAt: (hx, hy) => hx === BUILDING_NODE.col && hy === BUILDING_NODE.row,
      ownerColour: () => 0,
    },
    sprite: async () => null,
    toast: () => {},
    placing: () => ({ entry, level: 4, owner: null }),
    took: (...taken) => seen.took.push(taken),
    putDown: () => {
      seen.putDowns++;
    },
  });
  return { tool, model, history, seen };
}

async function armedTool() {
  const opened = await toolOver();
  opened.tool.arm();
  const { pick } = opened.seen;
  if (pick === null) throw new Error('the tool armed nothing');
  return { ...opened, pick };
}

describe('the place tool', () => {
  it('shows the ghost with the reason where a click places nothing, and the hint says it', async () => {
    const { pick, seen } = await armedTool();
    pick.hovering?.(TREE_NODE);
    expect(seen.ghosts.at(-1)?.refusal).toBe('to miejsce jest zajęte');
    expect(seen.hints.at(-1)).toBe('nic nie stawia: to miejsce jest zajęte');
    pick.hovering?.(BUILDING_NODE);
    expect(seen.ghosts.at(-1)?.refusal).toBe('to miejsce jest zajęte');
    pick.hovering?.(FREE_NODE);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1)]).toEqual([null, 'stawia: Skała']);
  });

  it('places one undo step a click, hides the ghost over it until the pointer moves, and refuses a taken node', async () => {
    const { model, history, pick, seen } = await armedTool();
    pick.hovering?.(FREE_NODE);
    pick.picked(FREE_NODE, 0, false);
    const { lanes, names } = model.main.terrain;
    expect([names.objects[lanes.objectType[0] ?? NO_OBJECT], lanes.objectLevel[0]]).toEqual(['rock 01', 4]);
    expect(history.nextUndo?.name).toEqual({ key: 'objects.steps.place', params: { kind: 'Skała' } });
    expect(seen.ghosts.at(-1)).toBeNull();
    pick.picked(TREE_NODE, 0, false);
    pick.picked(BUILDING_NODE, 0, false);
    expect([lanes.objectType[2], lanes.objectType[4]]).toEqual([0, NO_OBJECT]);
    history.undo();
    expect([lanes.objectType[0], history.nextUndo]).toEqual([NO_OBJECT, null]);
  });

  it('takes the kind, level and owner of the object on a node on Alt + click', async () => {
    const { model, pick, seen } = await armedTool();
    pick.picked(TREE_NODE, 0, true);
    pick.picked({ col: 2, row: 3 }, 0, true);
    expect(seen.took).toEqual([
      ['tree 01', 3, null],
      ['wall 01', 100, 1],
    ]);
    expect(model.main.terrain.lanes.objectType[0]).toBe(NO_OBJECT);
  });

  it('stays armed with its ghost and its clicks when armed again on the shell’s armed map', async () => {
    const view = document.body.appendChild(document.createElement('div'));
    const canvas = document.body.appendChild(document.createElement('canvas'));
    canvas.setPointerCapture = () => {};
    const shell = (await loadEditorMessages('pol')).shell;
    const map = createArmedMap({
      words: shell,
      view,
      canvas,
      nodeAt: (x, y) => ({ col: x, row: y }),
      spaceGrabs: () => false,
      armed: () => {},
      hint: () => {},
    });
    const { tool, model, seen } = await toolOver(
      (pick) => map.arm(pick),
      () => map.release(),
    );
    tool.arm();
    tool.arm();
    map.hover(FREE_NODE);
    expect([seen.ghosts.at(-1)?.refusal, seen.hints.at(-1), seen.putDowns]).toEqual([
      null,
      'stawia: Skała',
      0,
    ]);
    const press = (type: string) =>
      canvas.dispatchEvent(
        new MouseEvent(type, { clientX: FREE_NODE.col, clientY: FREE_NODE.row, button: 0 }),
      );
    press('pointerdown');
    press('pointerup');
    expect(model.main.terrain.lanes.objectType[0]).not.toBe(NO_OBJECT);
    document.body.replaceChildren();
  });
});
