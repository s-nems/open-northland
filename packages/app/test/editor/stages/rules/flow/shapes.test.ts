import { type FlowLink, flowRoutes, type RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import { cardRect, FLOW_METRICS, flowGrid } from '../../../../../src/editor/stages/rules/flow/layout.js';
import { arcShape, linkShape } from '../../../../../src/editor/stages/rules/flow/shapes.js';

const FULL = FLOW_METRICS.full;

const link = (from: RuleId, to: RuleId): FlowLink => ({
  from,
  to,
  kind: 'waits',
  skipped: false,
  back: false,
  bundledAtFrom: false,
  bundledAtTo: false,
});

const flowOf = (links: readonly FlowLink[]): RuleFlow => ({
  steps: [['r1', 'r2', 'r3'], ['r4']],
  never: ['r5'],
  links,
  cards: new Map(),
});

describe('the shapes of drawn links', () => {
  it("runs an arc out of the source's port facing its target, along its lane and into the target", () => {
    const grid = flowGrid(flowOf([]), 'full');
    const top = cardRect(grid, { column: 0, row: 0 });
    const bottom = cardRect(grid, { column: 0, row: 2 });
    const right = top.x + top.w;
    const lane = right + FULL.arc.first + FULL.arc.step;
    const up = arcShape(grid, { column: 0, row: 2 }, { column: 0, row: 0 }, 1);
    const leaves = bottom.y + FULL.arc.inset;
    const enters = top.y + top.h - FULL.arc.inset - FULL.arc.split;
    expect(up.path.startsWith(`M${right} ${leaves}H`)).toBe(true);
    expect(up.path.endsWith(`H${right}`)).toBe(true);
    expect(up.path).toContain(`Q${lane} ${enters}`);
    expect(up.middle).toEqual({ x: lane, y: (leaves + enters) / 2 });
  });

  it('shapes a curve or an arc by its route, and nothing for a stub pair', () => {
    const curve = link('r1', 'r4');
    const arc = link('r1', 'r3');
    const stub = link('r1', 'r5');
    const flow = flowOf([curve, arc, stub]);
    const grid = flowGrid(flow, 'full');
    const routes = flowRoutes(flow, FULL.curve, false);
    expect(linkShape(grid, routes, curve)?.path).toMatch(/^M\S+ \S+C/);
    expect(linkShape(grid, routes, arc)?.middle.x).toBe(
      cardRect(grid, { column: 0, row: 0 }).x + FULL.cardWidth + FULL.arc.first,
    );
    expect(linkShape(grid, routes, stub)).toBeNull();
  });
});
