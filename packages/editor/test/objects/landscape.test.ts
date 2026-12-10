import { GROUND_LAND, HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundLatticeOf, groundTable, MAX_DICTIONARY_NAMES } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import { type MapModel, NO_OBJECT, NO_OWNER, openMapModel } from '../../src/model/index.js';
import {
  EVERY_OBJECT,
  type LandscapeKind,
  type LandscapeRows,
  landscapeKinds,
  landscapeRefusal,
  landscapeRefusals,
  placeLandscapeObject,
  placeLandscapeObjects,
} from '../../src/objects/index.js';
import { HEIGHT, OBJECT_TYPES, openedFixture, WIDTH } from '../fixtures/map.js';

const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const NODES = NODE_WIDTH * HEIGHT * HALF_CELLS_PER_CELL;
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
const STEP = { name: { key: 'objects.steps.place', params: {} }, stage: 'objects' } as const;

/** A tree, a wall, a gate, a fog, a chest, a ruin and a pile of bricks of the content, with the logic rows
 *  they name, and a good kept by no pile on the type that stands anywhere. */
const ROWS: LandscapeRows = {
  goods: [{ landscapeType: 50 }, { landscapeType: 1 }, {}],
  landscape: [
    { typeId: 1, id: 'void', maxValency: 100, allowedOnEverything: true },
    { typeId: 4, id: 'tree', maxValency: 5, allowedOnLand: true },
    { typeId: 15, id: 'rock', maxValency: 6, allowedOnLand: true },
    { typeId: 21, id: 'gold_mine', maxValency: 6, allowedOnLand: true },
    { typeId: 50, id: 'brick', maxValency: 8, allowedOnLand: true },
    {
      typeId: 82,
      id: 'wall',
      maxValency: 100,
      allowedOnLand: true,
      allowedOnWater: true,
      playerIdAllowed: true,
    },
  ],
  landscapeGfx: [
    { editName: 'tree 01', editGroups: ['trees all'], logicType: 4, maxValency: 3, frames: [0, 1, 2] },
    { editName: 'rock 01', logicType: 15, maxValency: 4, frames: [0, 1, 2, 3] },
    { editName: 'gold mine 01', logicType: 21, maxValency: 5, frames: [0, 1, 2, 3, 4] },
    { editName: 'wall 01', logicType: 82, maxValency: 100, frames: [0] },
    {
      editName: 'fx fog',
      editGroups: ['effects'],
      logicType: 1,
      maxValency: 1,
      frames: [0],
      loopAnimation: true,
    },
    // A still picture of an effect group: an object.
    { editName: 'crystal 01', editGroups: ['xMissionCD_effects'], logicType: 1, frames: [{ bobIds: [0] }] },
    { editName: 'flowers 01', editGroups: ['meadows flowers'], logicType: 1, frames: [0] },
    { editName: 'chest open', editGroups: ['chests'], logicType: 1, frames: [0] },
    { editName: 'ruin 01', editGroups: ['ruins_frank'], logicType: 1, frames: [0] },
    { editName: 'brick pile 01', editGroups: ['good piles all'], logicType: 50, maxValency: 8, frames: [0] },
    { editName: 'lost 01', logicType: 99 },
    { editName: 'tree 01', logicType: 15 },
  ],
};
const KINDS = landscapeKinds(ROWS);
const kind = (name: string): LandscapeKind => {
  const found = KINDS.get(name);
  if (found === undefined) throw new Error(`no kind ${name}`);
  return found;
};

function opened(): { model: MapModel; history: ReturnType<typeof createHistory> } {
  return { model: openMapModel(openedFixture().map), history: createHistory() };
}

/** The first node without an object whose lattice kind is or is not land. */
function freeNode(model: MapModel, land: boolean): { hx: number; hy: number } {
  const { terrain } = model.main;
  const ground = { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
  const { kinds } = groundLatticeOf(WIDTH, HEIGHT, ground, GROUNDS);
  for (let node = 0; node < NODES; node++) {
    if (terrain.lanes.objectType[node] === NO_OBJECT && (kinds[node] === GROUND_LAND) === land)
      return { hx: node % NODE_WIDTH, hy: Math.floor(node / NODE_WIDTH) };
  }
  throw new Error('the fixture holds no such node');
}

describe('landscape kinds', () => {
  it('files each graphic in a section by its IR kind, a good by its landscape type, a wall a player owns by its logic row, the moving effects, the chests, the meadow’s plants and the decorations by their edit group, and what draws nothing under the markers', () => {
    const names = ['tree 01', 'rock 01', 'gold mine 01', 'wall 01', 'fx fog', 'crystal 01', 'flowers 01'];
    const rest = ['chest open', 'ruin 01', 'brick pile 01', 'lost 01'];
    expect([...names, ...rest].map((name) => [kind(name).section, kind(name).part])).toEqual([
      ['plants', 'trees'],
      ['rocks', 'stone'],
      ['deposits', null],
      ['walls', null],
      ['effects', null],
      ['ornaments', null],
      ['plants', 'meadow'],
      ['chests', null],
      ['ruins', null],
      ['goods', null],
      ['markers', null],
    ]);
    // Of the plants only a tree's levels are its growth; the flowers stand for their looks alone.
    expect([kind('tree 01').grows, kind('flowers 01').grows]).toEqual([true, false]);
  });

  it('takes the ground, the owner and the highest level from the graphic and its logic row', () => {
    const tree = kind('tree 01');
    expect(tree).toMatchObject({ ownable: false, highest: 3, states: 3 });
    expect(tree.ground).toEqual({ anywhere: false, land: true, water: false });
    expect(kind('wall 01')).toMatchObject({ ownable: true, highest: 100 });
    // A graphic without a logic row stands anywhere at level 1; a repeated name keeps its first graphic.
    expect(kind('lost 01')).toMatchObject({ ground: { anywhere: true }, highest: 1, ownable: false });
    expect(KINDS.size).toBe(ROWS.landscapeGfx.length - 1);
  });
});

describe('placing a landscape object', () => {
  it('places one object as one undo step, which undo and redo take back and put again', () => {
    const { model, history } = opened();
    const at = freeNode(model, true);
    const node = at.hy * NODE_WIDTH + at.hx;
    const place = { ...at, level: 2, owner: null };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('rock 01'), place, STEP)).toBeNull();
    const { lanes, names } = model.main.terrain;
    expect([names.objects[lanes.objectType[node] ?? NO_OBJECT], lanes.objectLevel[node]]).toEqual([
      'rock 01',
      2,
    ]);
    expect(history.undo()?.name).toEqual(STEP.name);
    expect([lanes.objectType[node], lanes.objectLevel[node], names.objects]).toEqual([
      NO_OBJECT,
      0,
      OBJECT_TYPES,
    ]);
    history.redo();
    expect(names.objects[lanes.objectType[node] ?? NO_OBJECT]).toBe('rock 01');
    expect(history.nextUndo?.name).toEqual(STEP.name);
  });

  it('refuses a second object on a taken node and changes nothing', () => {
    const { model, history } = opened();
    // Node 2 holds the fixture's tree.
    const place = { hx: 2, hy: 0, level: 1, owner: null };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('rock 01'), place, STEP)).toBe('taken');
    expect(model.main.terrain.lanes.objectType[2]).toBe(0);
    expect(history.nextUndo).toBeNull();
  });

  it('accepts an owner on a wall or a gate only', () => {
    const { model, history } = opened();
    const at = freeNode(model, true);
    const owned = { ...at, level: 1, owner: 1 };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('tree 01'), owned, STEP)).toBe('owner');
    const wall = { ...owned, level: 100 };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('wall 01'), wall, STEP)).toBeNull();
    const nobody = { ...freeNode(model, true), level: 100, owner: null };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('wall 01'), nobody, STEP)).toBeNull();
    const { lanes } = model.main.terrain;
    expect([at, nobody].map(({ hx, hy }) => lanes.objectOwner[hy * NODE_WIDTH + hx])).toEqual([1, NO_OWNER]);
  });

  it('keeps a land object off water by the ground lattice, and lays a wall and a fog there', () => {
    const { model, history } = opened();
    const water = { ...freeNode(model, false), owner: null };
    const tree = { ...water, level: 3 };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('tree 01'), tree, STEP)).toBe('landOnly');
    expect(
      placeLandscapeObject(model, history, null, GROUNDS, kind('fx fog'), { ...water, level: 1 }, STEP),
    ).toBeNull();
    // The ground answers before the fog that now stands there.
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('tree 01'), tree, STEP)).toBe('landOnly');
    const shore = { ...freeNode(model, false), level: 100, owner: 0 };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('wall 01'), shore, STEP)).toBeNull();
  });

  it('places a run of walls with their owner as one undo step, or none where one post is refused', () => {
    const { model, history } = opened();
    const wall = kind('wall 01');
    const { lanes } = model.main.terrain;
    // Row 2 holds no object; node (2, 0) holds the fixture's tree.
    const run = [0, 1, 2, 3].map((hx) => ({ hx, hy: 2, level: wall.highest, owner: 1 }));
    const blocked = [...run.slice(0, 2), { hx: 2, hy: 0, level: wall.highest, owner: 1 }];
    expect(placeLandscapeObjects(model, history, null, GROUNDS, wall, blocked, STEP)).toBe('taken');
    const twice = [...run.slice(0, 2), ...run.slice(0, 1)];
    expect(placeLandscapeObjects(model, history, null, GROUNDS, wall, twice, STEP)).toBe('taken');
    expect(history.nextUndo).toBeNull();
    expect(placeLandscapeObjects(model, history, null, GROUNDS, wall, run, STEP)).toBeNull();
    const nodes = run.map(({ hx, hy }) => hy * NODE_WIDTH + hx);
    expect(nodes.map((node) => [lanes.objectLevel[node], lanes.objectOwner[node]])).toEqual(
      run.map(() => [wall.highest, 1]),
    );
    history.undo();
    expect(nodes.map((node) => lanes.objectType[node])).toEqual(run.map(() => NO_OBJECT));
    expect(history.nextUndo).toBeNull();
  });

  it('stands a wall over the ground cover it is given, taking it off in the same undo step', () => {
    const { model, history } = opened();
    const wall = kind('wall 01');
    const { lanes, names } = model.main.terrain;
    // Node (2, 0) holds the fixture's tree, here counted as cover, and node (3, 1) its stone, here not.
    const cover = new Set(['tree 01']);
    const onTree = { hx: 2, hy: 0, level: wall.highest, owner: null };
    const onStone = { hx: 3, hy: 1, level: wall.highest, owner: null };
    expect(placeLandscapeObjects(model, history, null, GROUNDS, wall, [onTree, onStone], STEP, cover)).toBe(
      'taken',
    );
    expect(placeLandscapeObjects(model, history, null, GROUNDS, wall, [onTree], STEP, cover)).toBeNull();
    expect([names.objects[lanes.objectType[2] ?? NO_OBJECT], lanes.objectLevel[2]]).toEqual(['wall 01', 100]);
    history.undo();
    expect([names.objects[lanes.objectType[2] ?? NO_OBJECT], lanes.objectLevel[2]]).toEqual(['tree 01', 3]);
    expect(history.nextUndo).toBeNull();
  });

  it('stands over whatever object holds its node with „Zastępuj”, a player’s wall going with its owner', () => {
    const { model, history } = opened();
    const { lanes, names } = model.main.terrain;
    // Node (2, 3) holds the fixture's wall of seat 1.
    const node = 3 * NODE_WIDTH + 2;
    const tree = { hx: 2, hy: 3, level: 3, owner: null };
    expect(placeLandscapeObject(model, history, null, GROUNDS, kind('tree 01'), tree, STEP)).toBe('taken');
    expect(
      placeLandscapeObject(model, history, null, GROUNDS, kind('tree 01'), tree, STEP, EVERY_OBJECT),
    ).toBeNull();
    expect([
      names.objects[lanes.objectType[node] ?? NO_OBJECT],
      lanes.objectLevel[node],
      lanes.objectOwner[node],
    ]).toEqual(['tree 01', 3, NO_OWNER]);
    history.undo();
    expect([
      names.objects[lanes.objectType[node] ?? NO_OBJECT],
      lanes.objectLevel[node],
      lanes.objectOwner[node],
    ]).toEqual(['wall 01', 100, 1]);
  });

  it('answers for a whole box as it does node by node, past the box and off the map too', () => {
    const { model } = opened();
    const { terrain } = model.main;
    const box = { minHx: -1, maxHx: 2, minHy: 1, maxHy: 9 };
    for (const name of ['tree 01', 'wall 01', 'fx fog']) {
      const refusals = landscapeRefusals(terrain, GROUNDS, kind(name), box, 1, null);
      for (let hy = -1; hy <= NODES / NODE_WIDTH; hy++)
        for (let hx = -1; hx <= NODE_WIDTH; hx++)
          expect(refusals(hx, hy)).toBe(
            landscapeRefusal(terrain, GROUNDS, kind(name), { hx, hy, level: 1, owner: null }),
          );
    }
  });

  it('refuses a node off the map and a level the kind does not have', () => {
    const { model, history } = opened();
    const tree = kind('tree 01');
    const offMap = { hx: NODE_WIDTH, hy: 0, level: 1, owner: null };
    expect(placeLandscapeObject(model, history, null, GROUNDS, tree, offMap, STEP)).toBe('outsideMap');
    const at = freeNode(model, true);
    for (const level of [0, tree.highest + 1, 1.5]) {
      expect(
        placeLandscapeObject(model, history, null, GROUNDS, tree, { ...at, level, owner: null }, STEP),
      ).toBe('level');
    }
    expect(history.nextUndo).toBeNull();
  });

  it('refuses a kind the full dictionary has no room for, and still places a kind it holds', () => {
    const { model, history } = opened();
    const edit = model.editTerrain(null);
    for (let n = model.main.terrain.names.objects.length; n < MAX_DICTIONARY_NAMES; n++)
      edit.nameIndex('objects', `filler ${n}`);
    edit.finish(STEP);
    const at = { ...freeNode(model, true), owner: null };
    expect(
      placeLandscapeObject(model, history, null, GROUNDS, kind('rock 01'), { ...at, level: 1 }, STEP),
    ).toBe('noFreeKind');
    const known: LandscapeKind = { ...kind('rock 01'), name: OBJECT_TYPES[1] ?? '' };
    expect(placeLandscapeObject(model, history, null, GROUNDS, known, { ...at, level: 1 }, STEP)).toBeNull();
  });
});
