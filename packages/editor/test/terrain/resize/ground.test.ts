import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { transitionRef } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import {
  type EditorTerrain,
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
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  triangleKinds,
} from '../../../src/terrain/transition-rule.js';
import { triangleRankA, triangleRankB } from '../../../src/terrain/triangles.js';
import { GROUND_TRANSITIONS, GROUND_VIEW } from '../../support/ground.js';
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

/** The rank of the material of each pattern the rules give, by its name. */
const RANK_OF_PATTERN = new Map(
  RULES.materials.flatMap((_, rank) =>
    Array.from({ length: SIZE.width * SIZE.height }, (_, cell) => [
      RULES.patternAt(rank, cell % SIZE.width, Math.floor(cell / SIZE.width)),
      rank,
    ]),
  ) as [string, number][],
);

/** Each triangle whose stored pattern is not of the material the rules give it, the lowest-priority one
 *  of its corners: `column row triangle`. A cell the old map did not have must hold the pattern the
 *  rules give its very place. */
function misbaked(terrain: EditorTerrain, isNew: (column: number, row: number) => boolean): string[] {
  const { width, height, lanes, names } = terrain;
  const ranks = names.materials.map((name) => RULES.rankOf(name));
  const wrong: string[] = [];
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const cell = row * width + column;
      const ruled = {
        a: triangleRankA(lanes.materials, ranks, width, height, column, row),
        b: triangleRankB(lanes.materials, ranks, width, height, column, row),
      };
      for (const triangle of ['a', 'b'] as const) {
        const stored = names.patterns[(triangle === 'a' ? lanes.groundA : lanes.groundB)[cell] ?? 0] ?? '';
        const right = isNew(column, row)
          ? stored === RULES.patternAt(ruled[triangle], column, row)
          : RANK_OF_PATTERN.get(stored) === ruled[triangle];
        if (!right) wrong.push(`${column} ${row} ${triangle}`);
      }
    }
  }
  return wrong;
}

/**
 * Each layer whose stored overlay is not the rule's answer for the whole terrain: `column row slot`. A
 * layer may hold either of the kind's records the rule writes, picked by place, where the map before
 * held it; a cell the old map did not have must hold the very record the rule picks there.
 */
function misruled(terrain: EditorTerrain, isNew: (column: number, row: number) => boolean): string[] {
  const { width, height, lanes, names } = terrain;
  const kinds = names.patterns.map((name) => RULES.transitions.kindOf(name));
  const whole = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const read = triangleKinds(
    width,
    whole,
    (cell) => kinds[lanes.groundA[cell] ?? 0] ?? 0,
    (cell) => kinds[lanes.groundB[cell] ?? 0] ?? 0,
  );
  const ruled = ruledLayers(width, height, read, whole, RULES.transitions.drawn);
  const slots = [
    ['transitionsA1', 'a', 0],
    ['transitionsB1', 'b', 0],
    ['transitionsA2', 'a', 1],
    ['transitionsB2', 'b', 1],
  ] as const;
  const wrong: string[] = [];
  for (let cell = 0; cell < width * height; cell++) {
    const [column, row] = [cell % width, Math.floor(cell / width)];
    for (const [slot, [lane, triangle, layer]] of slots.entries()) {
      const answer = ruled[cell * LAYERS_PER_CELL + slot] ?? BARE_LAYER;
      const ref = transitionRef(lanes[lane][cell] ?? 0);
      const record = ref === undefined ? null : (names.transitions[ref.record] ?? '');
      const right =
        answer === BARE_LAYER
          ? ref === undefined
          : ref !== undefined &&
            record !== null &&
            ref.pair === pairOfCorners(triangle, ruledCorners(answer)) &&
            (isNew(column, row)
              ? record === RULES.transitions.recordAt(ruledKind(answer), column, row, triangle, layer)
              : RULES.transitions.kindOfRecord(record) === ruledKind(answer));
      if (!right) wrong.push(`${column} ${row} ${slot}`);
    }
  }
  return wrong;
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
      expect(misbaked(terrain, isNew), anchor).toEqual([]);
      expect(misruled(terrain, isNew), anchor).toEqual([]);
    }
  });

  it('bakes the edges of a crop as the rules bake a whole map', () => {
    for (const anchor of ['se', 'nw', 'e'] as const) {
      const { model } = ruledMap(RULES);
      settle(model, { width: 60, height: 60, anchor });
      expect(
        misbaked(model.main.terrain, () => false),
        anchor,
      ).toEqual([]);
      expect(
        misruled(model.main.terrain, () => false),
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
