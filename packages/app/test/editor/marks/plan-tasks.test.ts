import { describe, expect, it } from 'vitest';
import type { PlanMark } from '../../../src/editor/marks/plan-marks.js';
import { createPlanTaskMarks } from '../../../src/editor/marks/plan-tasks.js';

/** World px per node step, both ways, and an area as large as a script's range reaches. */
const STEP = 10;
const RANGE = 60;
/** The view's half width as a share of the area's: a corner of it in view. */
const VIEW_SHARE = 0.1;

describe('the plans drawn on the map', () => {
  it("lays a conditional area's dashes only where its outline crosses the view drawn", () => {
    const marks = createPlanTaskMarks((hx, hy) => ({ x: hx * STEP, y: hy * STEP }));
    const area: PlanMark = {
      kind: 'area',
      place: 'a1',
      hx: 0,
      hy: 0,
      range: RANGE,
      colour: 0,
      look: 'conditional',
      label: null,
      badge: null,
    };
    marks.show([area]);
    // The view round the area's east corner.
    const east = RANGE * STEP;
    const half = east * VIEW_SHARE;
    marks.frame({ minX: east - half, maxX: east + half, minY: -half, maxY: half }, 1);
    const { width } = marks.container.getLocalBounds();
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThan(east);
    marks.dispose();
  });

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
