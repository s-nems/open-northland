import { type FlowRoutes, type FlowStub, flowRoutes, type RuleFlow } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { type FlowGrid, type LinkColumns, linkColumns, linksIn, type VisibleRange } from './layout.js';
import { linkShape, type ShapedLink } from './shapes.js';

/** The routes of the flow shown and its drawn links filed by the columns they cross, read anew with
 *  each grid; between layouts a view asks it only for what is in sight. */
export interface FlowRouting {
  route(flow: RuleFlow, grid: FlowGrid, offShown: boolean): void;
  stubsAt(id: RuleId): readonly FlowStub[];
  /** The links in `range` of `grid` with their shapes. */
  shapesIn(grid: FlowGrid, range: VisibleRange): ShapedLink[];
  /** How many of `flow`'s links draw as a line of their own. */
  lines(flow: RuleFlow): number;
}

export function createFlowRouting(): FlowRouting {
  let routes: FlowRoutes | null = null;
  let filed: LinkColumns = [];
  return {
    route(flow, grid, offShown) {
      routes = flowRoutes(flow, grid.metrics.curve, offShown);
      filed = linkColumns(grid, flow.links, routes);
    },
    stubsAt: (id) => routes?.stubsAt(id) ?? [],
    shapesIn(grid, range) {
      const routed = routes;
      if (routed === null) return [];
      return linksIn(grid, filed, range).flatMap((link) => {
        const shape = linkShape(grid, routed, link);
        return shape === null ? [] : [{ link, shape, arc: routed.of(link)?.shape === 'arc' }];
      });
    },
    lines(flow) {
      let count = 0;
      for (const link of flow.links) {
        const shape = routes?.of(link)?.shape;
        if (shape === 'curve' || shape === 'arc') count += 1;
      }
      return count;
    },
  };
}
