import { describe, expect, it } from 'vitest';
import type { PlanMark } from '../../src/marks/plan-marks.js';
import { createPlanTaskMarks } from '../../src/marks/plan-tasks.js';

/** World px per node step, both ways, and an area as large as a script's range reaches. */
const STEP = 10;
const RANGE = 60;

describe('the plans drawn on the map', () => {
  it('draws an arrow that ends on a point, as a patrol leg does', () => {
    const marks = createPlanTaskMarks((hx, hy) => ({ x: hx * STEP, y: hy * STEP }));
    const leg: PlanMark = {
      kind: 'arrow',
      from: { hx: 0, hy: 0 },
      to: { hx: RANGE, hy: 0, range: 0 },
      colour: 0,
      look: 'standing',
    };
    marks.show([leg]);
    const east = RANGE * STEP;
    marks.frame({ minX: 0, maxX: east, minY: -east, maxY: east }, 1);
    expect(marks.container.getLocalBounds().width).toBeGreaterThanOrEqual(east);
    marks.dispose();
  });
});
