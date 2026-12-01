import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { createHistory, type History } from '../../src/history/index.js';
import type { MapModel } from '../../src/model/index.js';
import type { GroundRules } from '../../src/terrain/ground-rules.js';
import { transitionBake } from '../../src/terrain/transition-bake.js';
import { bakedGround, openGround } from './ground.js';

/** The size of the ruled map, in cells. */
export const RULED_SIZE = { width: 64, height: 62 } as const;
/** The nodes the ruled map holds its tree and its road on. */
export const RULED_TREE = { hx: 30, hy: 20 } as const;
export const RULED_ROAD = { hx: 10, hy: 10 } as const;
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;
/** The ranks of the fixture's materials, and the column past which the map is water. */
const [MEADOW, , WATER, , MUD] = [0, 1, 2, 3, 4];
const SHORE_COLUMN = 56;
/** Every so many cells along a diagonal, the first few are mud. */
const MUD_STRIPE = 13;
const MUD_CELLS = 4;

/** A map of {@link RULED_SIZE} in three grounds, baked by `rules`, its overlays the rule's, with a tree
 *  and the road on it. */
export function ruledMap(rules: GroundRules): { readonly model: MapModel; readonly history: History } {
  const { width, height } = RULED_SIZE;
  const cells = Array.from({ length: width * height }, (_, cell) => {
    const column = cell % width;
    const row = Math.floor(cell / width);
    if (column > SHORE_COLUMN) return WATER;
    return (column + row) % MUD_STRIPE < MUD_CELLS ? MUD : MEADOW;
  });
  const { model } = openGround(bakedGround(rules, width, height, cells));
  const edit = model.editTerrain(null);
  transitionBake(model.main.terrain, edit, rules.transitions).reset({
    minCol: 0,
    maxCol: width - 1,
    minRow: 0,
    maxRow: height - 1,
  });
  const nodeWidth = width * HALF_CELLS_PER_CELL;
  edit.nameIndex('objects', 'tree 01');
  edit.set('objectType', RULED_TREE.hy * nodeWidth + RULED_TREE.hx, 0);
  edit.set('objectLevel', RULED_TREE.hy * nodeWidth + RULED_TREE.hx, 1);
  edit.set('roads', RULED_ROAD.hy * nodeWidth + RULED_ROAD.hx, 1);
  edit.finish(STEP);
  return { model, history: createHistory() };
}
