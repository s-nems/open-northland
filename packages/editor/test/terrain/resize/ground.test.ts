import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import {
  type MapModel,
  movedTerrain,
  NO_ROUGHNESS_EXCEPTION,
  NO_SHADE_EXCEPTION,
  type ResizeFrame,
  type ResizeRequest,
  resizeFrame,
} from '../../../src/model/index.js';
import { groundRules } from '../../../src/terrain/ground-rules.js';
import { settleResizedGround } from '../../../src/terrain/resize/ground.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
import { misbaked, misruled } from '../../support/ruled-checks.js';
import { ruledMap, RULED_SIZE as SIZE } from '../../support/ruled-map.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'test', params: {} }, stage: 'terrain' } as const;

/** The terrain of `model` put in `request`'s frame and its ground settled by the rules, as the resize
 *  does; the frame. */
function settle(model: MapModel, request: ResizeRequest): ResizeFrame {
  const before = model.main.terrain;
  const frame = resizeFrame(before, request);
  model.replaceTerrain(null, movedTerrain(before, frame), STEP, { columns: frame.west, rows: frame.north });
  const edit = model.editTerrain(null);
  settleResizedGround(before, model.main.terrain, frame, edit, RULES);
  edit.finish(STEP);
  return frame;
}

describe('settled resized ground', () => {
  it('bakes the ground a growth brings and the edges it moves as the rules bake a whole map', () => {
    for (const anchor of ['se', 'c', 'nw'] as const) {
      const { model } = ruledMap(RULES);
      const frame = settle(model, { width: SIZE.width + 9, height: SIZE.height + 6, anchor });
      const { terrain } = model.main;
      expect([terrain.width, terrain.height]).toEqual([73, 68]);
      const isNew = (column: number, row: number) =>
        column < frame.west ||
        row < frame.north ||
        column >= frame.west + SIZE.width ||
        row >= frame.north + SIZE.height;
      expect(misbaked(terrain, RULES, isNew), anchor).toEqual([]);
      expect(misruled(terrain, RULES, isNew), anchor).toEqual([]);
    }
  });

  it('bakes the edges of a crop as the rules bake a whole map', () => {
    for (const anchor of ['se', 'nw', 'e'] as const) {
      const { model } = ruledMap(RULES);
      settle(model, { width: 60, height: 60, anchor });
      expect(
        misbaked(model.main.terrain, RULES, () => false),
        anchor,
      ).toEqual([]);
      expect(
        misruled(model.main.terrain, RULES, () => false),
        anchor,
      ).toEqual([]);
    }
  });

  it('drops a roughness exception whose node lost a triangle and a shade exception the edge now gives', () => {
    const { model } = ruledMap(RULES);
    const nodeWidth = SIZE.width * HALF_CELLS_PER_CELL;
    const edit = model.editTerrain(null);
    // Cells of column 60 go; their triangles touch the nodes of column 119 on odd rows below them.
    edit.set('roughness', 5 * nodeWidth + 119, 9);
    edit.set('roughness', 30 * nodeWidth + 60, 9);
    // Cell (59, 31) lies on the new edge, where a triangle at its vertex lies off the map and the
    // shading rule gives 0.
    edit.set('shade', 31 * SIZE.width + 59, 0);
    edit.set('shade', 30 * SIZE.width + 30, 0);
    edit.finish(STEP);
    settle(model, { width: 60, height: 62, anchor: 'w' });
    const { lanes } = model.main.terrain;
    const newWidth = 60 * HALF_CELLS_PER_CELL;
    expect(lanes.roughness[5 * newWidth + 119]).toBe(NO_ROUGHNESS_EXCEPTION);
    expect(lanes.roughness[30 * newWidth + 60]).toBe(9);
    expect(lanes.shade[31 * 60 + 59]).toBe(NO_SHADE_EXCEPTION);
    expect(lanes.shade[30 * 60 + 30]).toBe(0);
  });
});
