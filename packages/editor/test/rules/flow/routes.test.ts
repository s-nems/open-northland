import type { RuleId } from '@open-northland/map-format';
import { describe, expect, it } from 'vitest';
import {
  ARC_LANES,
  ARC_ROWS,
  type FlowLink,
  type FlowLinkKind,
  flowRoutes,
  type RuleFlow,
} from '../../../src/rules/index.js';

const ids = (from: number, count: number): RuleId[] =>
  Array.from({ length: count }, (_, at) => `r${from + at}` as const);

function link(from: RuleId, to: RuleId, kind: FlowLinkKind = 'on', marks: Partial<FlowLink> = {}): FlowLink {
  return { from, to, kind, skipped: false, back: false, bundledAtFrom: false, bundledAtTo: false, ...marks };
}

/** Columns of 30, 30 and 3 rules: r1..r30, r31..r60, r61..r63; only steps and links matter to routes. */
const flowOf = (links: readonly FlowLink[]): RuleFlow => ({
  steps: [ids(1, 30), ids(31, 30), ids(61, 3)],
  never: [],
  links,
  cards: new Map(),
});

const LIMITS = { columns: 1, rows: 10 } as const;

describe('the routes of drawn links', () => {
  it('curves a link to the next column within the row limit, the rest as stub pairs', () => {
    const near = link('r1', 'r31');
    const deep = link('r1', 'r45');
    const far = link('r31', 'r61', 'waits');
    const skip = link('r1', 'r61');
    const back = link('r31', 'r2', 'on', { back: true });
    const routes = flowRoutes(flowOf([near, deep, far, skip, back]), LIMITS, false);
    expect(routes.of(near)).toEqual({ shape: 'curve' });
    expect(routes.of(deep)).toEqual({ shape: 'stub' });
    expect(routes.of(far)).toEqual({ shape: 'curve' });
    expect(routes.of(skip)).toEqual({ shape: 'stub' });
    expect(routes.of(back)).toEqual({ shape: 'stub' });
    // Each stub link marks both its cards, grouped by direction and kind.
    expect(routes.stubsAt('r1')).toEqual([{ direction: 'out', kind: 'on', links: [deep, skip] }]);
    expect(routes.stubsAt('r2')).toEqual([{ direction: 'in', kind: 'on', links: [back] }]);
    expect(routes.stubsAt('r31')).toEqual([{ direction: 'out', kind: 'on', links: [back] }]);
  });

  it('draws neither a bundled link nor, until they are shown, a link that switches a rule off', () => {
    const bundled = link('r1', 'r31', 'on', { bundledAtFrom: true });
    const off = link('r1', 'r32', 'off');
    const flow = flowOf([bundled, off]);
    expect(flowRoutes(flow, LIMITS, false).of(bundled)).toBeUndefined();
    expect(flowRoutes(flow, LIMITS, false).of(off)).toBeUndefined();
    expect(flowRoutes(flow, LIMITS, true).of(off)).toEqual({ shape: 'curve' });
    // Read once per flow, limits and switch.
    expect(flowRoutes(flow, LIMITS, true)).toBe(flowRoutes(flow, LIMITS, true));
  });

  it('nests the arcs of one column by span, short inside, a chain sharing one lane', () => {
    const short = link('r3', 'r4');
    const chained = link('r4', 'r5');
    const long = link('r2', 'r6');
    const up = link('r9', 'r7', 'waits');
    const routes = flowRoutes(flowOf([long, short, chained, up]), LIMITS, false);
    expect(routes.of(short)).toEqual({ shape: 'arc', lane: 0 });
    // r4 enters at its upper port and leaves at its lower one: the chain runs on in the same lane.
    expect(routes.of(chained)).toEqual({ shape: 'arc', lane: 0 });
    expect(routes.of(long)).toEqual({ shape: 'arc', lane: 1 });
    // Upward, beside the others' rows, it takes the inner lane.
    expect(routes.of(up)).toEqual({ shape: 'arc', lane: 0 });
    expect(routes.stubsAt('r3')).toEqual([]);
  });

  it('lets the arcs of one kind into one card share a lane, one line that branches', () => {
    const waits = [5, 6, 7, 8, 9, 10].map((at) => link(`r${at}`, 'r2', 'waits'));
    const across = link('r3', 'r12');
    const routes = flowRoutes(flowOf([...waits, across]), LIMITS, false);
    expect(waits.map((each) => routes.of(each))).toEqual(waits.map(() => ({ shape: 'arc', lane: 0 })));
    // Another kind into another card meets them and takes a lane of its own.
    expect(routes.of(across)).toEqual({ shape: 'arc', lane: 1 });
  });

  it('falls back to stubs past the lanes and past the rows an arc may span', () => {
    const nested = Array.from({ length: ARC_LANES + 1 }, (_, at) => link(`r${10 - at}`, `r${11 + at}`));
    const tall = link('r1', `r${2 + ARC_ROWS}`);
    const routes = flowRoutes(flowOf([...nested, tall]), LIMITS, false);
    expect(nested.map((each) => routes.of(each)?.shape)).toEqual([
      ...Array.from({ length: ARC_LANES }, () => 'arc'),
      'stub',
    ]);
    expect(routes.of(tall)).toEqual({ shape: 'stub' });
  });
});
