import { DEFAULT_MINIMAP_FILTERS } from '@open-northland/client-shell/minimap/filters';
import { terrainWorldBounds } from '@open-northland/render';
import { positionOfNode } from '@open-northland/sim';
import { describe, expect, it } from 'vitest';
import { snapshotOf } from '../../../../world/test/support/snapshot.js';
import { forEachMinimapDot, NO_PEOPLE } from '../../../../world-view/test/support/minimap-plot.js';
import { alarmPoint, ringCentre } from '../../../src/hud/minimap/alarms.js';

const MAP_CELLS = 8;
const BOUNDS = terrainWorldBounds(MAP_CELLS, MAP_CELLS);
const SCALE = 0.5;
const VIEWER = 0;
const CIVILIAN_JOB = 7;

describe('ringCentre', () => {
  /** The shown part of a zoomed raster. */
  const VISIBLE = { x: 100, y: 50, w: 200, h: 120 };

  it('closes the rings on the edge point toward a hit zoomed out of view', () => {
    expect(ringCentre({ x: 20, y: 90 }, VISIBLE)).toEqual({ x: 100, y: 90 });
    expect(ringCentre({ x: 150, y: 400 }, VISIBLE)).toEqual({ x: 150, y: 170 });
    // Past a corner on both axes, the corner.
    expect(ringCentre({ x: 900, y: -30 }, VISIBLE)).toEqual({ x: 300, y: 50 });
  });
});

describe('alarmPoint', () => {
  it('centres on the raster px where a marker standing on the same node is stamped', () => {
    for (const at of [
      { hx: 3, hy: 4 },
      { hx: 6, hy: 7 },
    ]) {
      const dots: { bx: number; by: number }[] = [];
      const person = {
        id: 1,
        components: {
          Settler: { jobType: CIVILIAN_JOB },
          Person: { person: true },
          Owner: { player: VIEWER },
          Position: positionOfNode(at.hx, at.hy),
        },
      };
      forEachMinimapDot(
        snapshotOf([person]),
        {
          fog: null,
          bounds: BOUNDS,
          scale: SCALE,
          filters: DEFAULT_MINIMAP_FILTERS,
          isFighterJob: () => false,
          isHeroJob: () => false,
          people: NO_PEOPLE,
          viewer: VIEWER,
          stanceToward: () => 'neutral',
        },
        (bx, by, _mark, _colour, part) => {
          if (part === 'fills') dots.push({ bx, by });
        },
      );
      const point = alarmPoint(at, BOUNDS, SCALE);
      expect(dots).toEqual([{ bx: point.x, by: point.y }]);
    }
  });
});
