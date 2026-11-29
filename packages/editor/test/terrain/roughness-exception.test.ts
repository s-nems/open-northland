import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { roughnessExceptionAt } from '../../src/terrain/roughness-exception.js';
import { GROUND_TRANSITIONS, GROUND_VIEW, openGround, uniformGround } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'groundStroke', params: {} }, stage: 'terrain' } as const;
const SIDE = 30;

describe('a roughness exception at a node', () => {
  it('walks quicker or slower than the meadow it lies on, and is none where the lane holds none', () => {
    // Meadow walks at 2 well inside a map of one continent.
    const { model, terrain } = openGround(uniformGround(SIDE, SIDE, 'meadow green', 'meadow 01'));
    const nodeWidth = SIDE * HALF_CELLS_PER_CELL;
    const edit = model.editTerrain(null);
    edit.set('roughness', 20 * nodeWidth + 20, 1);
    edit.set('roughness', 20 * nodeWidth + 24, 4);
    edit.finish(STEP);
    expect([20, 22, 24].map((hx) => roughnessExceptionAt(terrain, RULES, hx, 20))).toEqual([
      'quicker',
      null,
      'slower',
    ]);
  });
});
