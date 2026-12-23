import type { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { makeElevationField } from '../../../src/data/terrain/index.js';
import {
  type LostGoalMarker,
  type OrderMarker,
  OrderMarkerLayer,
} from '../../../src/gpu/overlays/order-marker-layer.js';
import { halfCellToScreen } from '../../../src/index.js';

const FLAT = makeElevationField(undefined, 0, 0);
const WIDE_VIEW = { minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 };
const marker = (id: number, progress: number, kind: OrderMarker['kind'] = 'move'): OrderMarker => ({
  id,
  kind,
  hx: 6,
  hy: 4,
  progress,
});

const lost = (node: number, hx: number, hy: number): LostGoalMarker => ({ node, hx, hy });

describe('OrderMarkerLayer', () => {
  it('stands each marker on its node and retires the ones that played out', () => {
    const layer = new OrderMarkerLayer();
    layer.draw([marker(1, 0.3), marker(2, 0.3, 'attack')], [], 0, FLAT, WIDE_VIEW);
    expect(layer.container.children).toHaveLength(2);
    const spot = halfCellToScreen(6, 4);
    const [first] = layer.container.children as Container[];
    expect(first?.position.x).toBeCloseTo(spot.x);
    expect(first?.position.y).toBeCloseTo(spot.y);

    layer.draw([marker(2, 0.6, 'attack')], [], 0, FLAT, WIDE_VIEW);
    expect(layer.container.children).toHaveLength(1);
    layer.draw([], [], 0, FLAT, WIDE_VIEW);
    expect(layer.container.children).toHaveLength(0);
  });

  it('draws nothing for a marker off the screen', () => {
    const layer = new OrderMarkerLayer();
    layer.draw([marker(1, 0.3)], [lost(9, 6, 4)], 0, FLAT, { minX: 1e5, minY: 1e5, maxX: 2e5, maxY: 2e5 });
    expect(layer.container.children).toHaveLength(0);
  });
});
