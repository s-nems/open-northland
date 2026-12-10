import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundTable, type ScriptDocument } from '@open-northland/map-format';
import { newMapDocuments } from '../../src/io/save-documents.js';
import type { MapModel } from '../../src/model/index.js';
import {
  type CopiedObjects,
  copyObjects,
  type LandscapeKind,
  type ObjectSet,
  type OwnedScope,
  type SetChecks,
  unitsNear,
} from '../../src/objects/index.js';
import { openGround } from '../support/ground.js';
import { STORED_STAMP } from '../support/save-stamps.js';
import { testGround } from './start-ground.js';

type Unit = ScriptDocument['units'][number];

export const WIDTH = 16;
export const HEIGHT = 16;
export const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const NODE_HEIGHT = HEIGHT * HALF_CELLS_PER_CELL;
export const STEP = { name: { key: 'test', params: {} }, stage: 'objects' } as const;
/** `meadow 01` is land, `water 01` water. */
export const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});
const kind = (name: string, ownableKind = false): LandscapeKind => ({
  name,
  section: ownableKind ? 'walls' : 'plants',
  part: ownableKind ? null : 'trees',
  ground: { anywhere: false, land: true, water: false },
  ownable: ownableKind,
  grows: !ownableKind,
  chest: false,
  highest: 3,
  states: 3,
});
export const KINDS = new Map([
  ['tree', kind('tree')],
  ['wall', kind('wall', true)],
]);
/** The columns of cells that are water: the map's east. */
const WATER_FROM_COLUMN = 12;
export const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;
/** Nodes of the west meadow and of the east water. */
export const TREE = { hx: 4, hy: 4 };
export const WALL = { hx: 6, hy: 4 };
export const WATER = { hx: 28, hy: 8 };
export const HOUSE: Unit = {
  id: 'u5',
  kind: 'building',
  hx: 8,
  hy: 10,
  seat: 1,
  houseType: 'hq',
  set: 'viking',
};
export const CART: Unit = {
  id: 'u6',
  kind: 'vehicle',
  hx: 4,
  hy: 12,
  seat: 1,
  vehicleType: 'cart',
};
export const CARRIER: Unit = {
  id: 'u7',
  kind: 'person',
  hx: 6,
  hy: 14,
  seat: 1,
  profession: 'carrier',
  group: 'gp1',
  work: 'u5',
  crews: { vehicle: 'u6', inside: true },
  equipment: { misc: ['mead'] },
};
/** Where the copy of everything lands whole, its shoal on the water. */
export const FITS = { hx: 16, hy: 20 };
export const DEER: Unit = { id: 'u8', kind: 'animal', hx: 10, hy: 6, seat: 'wild', species: 'deer' };

/** A meadow with water in its east: a tree and a wall of seat 1, a shoal, a house, a cart, a carrier of
 *  group g1 who lives in the house and crews the cart, and a deer. */
export function opened(): MapModel {
  const cells = WIDTH * HEIGHT;
  const water = Uint16Array.from({ length: cells }, (_, cell) => (cell % WIDTH >= WATER_FROM_COLUMN ? 1 : 0));
  const { model } = openGround({
    width: WIDTH,
    height: HEIGHT,
    materials: ['meadow'],
    patterns: ['meadow 01', 'water 01'],
    cells: new Uint16Array(cells),
    a: water,
    b: water,
  });
  const edit = model.editTerrain(null);
  edit.set('objectType', node(TREE.hx, TREE.hy), edit.nameIndex('objects', 'tree'));
  edit.set('objectLevel', node(TREE.hx, TREE.hy), 2);
  edit.set('objectType', node(WALL.hx, WALL.hy), edit.nameIndex('objects', 'wall'));
  edit.set('objectLevel', node(WALL.hx, WALL.hy), 1);
  edit.set('objectOwner', node(WALL.hx, WALL.hy), 1);
  edit.addFish({ ...WATER, count: 7 });
  edit.finish(STEP);
  const { script } = model.main;
  model.setDocument(
    null,
    'script',
    {
      ...script,
      groups: [{ id: 'gp1', kind: 'people' }],
      units: [...script.units, HOUSE, CART, CARRIER, DEER],
    },
    ['units', 'rules'],
  );
  return model;
}

const ground = testGround(NODE_WIDTH, NODE_HEIGHT);
export const checksOf = (model: MapModel): SetChecks => ({
  grounds: GROUNDS,
  kinds: KINDS,
  buildingOn: () => null,
  stands: () => true,
  owned: (): OwnedScope => ({
    ground,
    start: null,
    sails: () => false,
    near: unitsNear(model.main.script.units),
  }),
});
export const textsOf = (model: MapModel): string[] =>
  newMapDocuments(model, STORED_STAMP).writes.map((write) => write.text);
export const everything = (): ObjectSet => ({
  nodes: new Set([node(TREE.hx, TREE.hy), node(WALL.hx, WALL.hy)]),
  shoals: new Set([node(WATER.hx, WATER.hy)]),
  units: new Set(['u5', 'u6', 'u7', 'u8'] as const),
});

/** The copy of `set` on the main map of `model`; throws where it copies nothing. */
export function copiedOf(model: MapModel, set: ObjectSet): CopiedObjects {
  const copied = copyObjects(model.main, set);
  if (typeof copied === 'string') throw new Error(`copied ${copied}`);
  return copied;
}
