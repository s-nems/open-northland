import { Graphics, Mesh } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { SelectionLayer } from '../../../src/gpu/selection/layer.js';
import { mintRangeRing } from '../../../src/gpu/selection/range-ring.js';
import { makeElevationField, tileToScreen } from '../../../src/index.js';
import { entity, snapshotOf } from '../../support/fixtures.js';

function settler(id: number, tileX: number, tileY: number): ReturnType<typeof entity> {
  return entity(id, tileX, tileY, { Settler: { tribe: 0 } });
}

// The ring anchors at a unit's feet, so it must ride the same lift the sprite pool applies to the bob.
describe('SelectionLayer elevation lift', () => {
  const W = 4;
  const H = 12;
  const elev = new Array<number>(W * H).fill(0);
  elev[8 * W + 1] = 160; // a hill under cell (col 1, row 8)
  const field = makeElevationField(elev, W, H);

  it('lifts a selected unit’s ring by the terrain height at its feet', () => {
    const layer = new SelectionLayer();
    const ent = settler(1, 1, 8);
    layer.draw({ selectionStyle: 'ring-white', snapshot: snapshotOf([ent]), elevation: field }, new Set([1]));
    const ring = layer.container.children[0];
    const feet = tileToScreen(1, 8);
    expect(ring?.position.x).toBe(feet.x);
    expect(ring?.position.y).toBeCloseTo(feet.y - field.liftAt(1, 8), 6);
    // The hill cell is 160, so the ring clears the flat-ground anchor by far more than 100.
    expect(ring?.position.y).toBeLessThan(feet.y - 100);
  });
});

describe('SelectionLayer id resolution', () => {
  it('rings every selected id wherever it sits among unselected entities, and only those', () => {
    const layer = new SelectionLayer();
    const crowd = [1, 2, 3, 4, 5, 6, 7].map((id) => settler(id, id, 1));
    layer.draw({ selectionStyle: 'ring-white', snapshot: snapshotOf(crowd) }, new Set([1, 4, 7]));
    expect(layer.container.children.length).toBe(3);
    const drawnX = layer.container.children.map((c) => c.position.x).sort((a, b) => a - b);
    expect(drawnX).toEqual([1, 4, 7].map((id) => tileToScreen(id, 1).x).sort((a, b) => a - b));
  });

  it('retires the ring of a selected id that left the snapshot', () => {
    const layer = new SelectionLayer();
    const selection = new Set([1, 2]);
    layer.draw(
      { selectionStyle: 'ring-white', snapshot: snapshotOf([settler(1, 1, 1), settler(2, 2, 1)]) },
      selection,
    );
    expect(layer.container.children.length).toBe(2);
    // Entity 2 died; the app still holds it selected until its next selection pass.
    layer.draw({ selectionStyle: 'ring-white', snapshot: snapshotOf([settler(1, 1, 1)]) }, selection);
    expect(layer.container.children.length).toBe(1);
    expect(layer.container.children[0]?.position.x).toBe(tileToScreen(1, 1).x);
  });
});

it('switches selected buildings between green rings and sprite effects without stale rings', () => {
  const layer = new SelectionLayer();
  const snapshot = snapshotOf([entity(2, 1, 8, { Building: {}, Owner: { player: 3 } })]);
  const selected = new Set([2]);
  layer.draw(
    {
      snapshot,
      selectionStyle: 'ring-green',
    },
    selected,
  );
  const ring = layer.container.children[0];
  if (!(ring instanceof Graphics)) throw new Error('Missing selection ring');
  const colours = () =>
    ring.context.instructions
      .filter((entry) => entry.action === 'stroke')
      .map((entry) => entry.data.style.color);
  expect(colours()).toContain(0x66ff66);
  layer.draw({ snapshot, selectionStyle: 'ring-white' }, selected);
  expect(layer.container.children[0]).toBe(ring);
  expect(colours()).toContain(0xf2e8c9);
  expect(colours()).not.toContain(0x66ff66);
  for (const selectionStyle of ['outline', 'pulse'] as const) {
    layer.draw({ snapshot, selectionStyle }, selected);
    expect(layer.container.children).toHaveLength(0);
  }
  layer.draw(
    {
      snapshot,
      selectionStyle: 'ring-green',
    },
    selected,
  );
  expect(layer.container.children).toHaveLength(1);
  layer.destroy();
});

it('leaves work flags to their sprite outline and keeps their work radii in every selection style', () => {
  const layer = new SelectionLayer();
  const snapshot = snapshotOf([entity(2, 3, 1, { DeliveryFlag: {}, Owner: { player: 1 } })]);
  const flags = new Set([2]);
  const areas = [{ entity: 2, radiusNodes: 4, metric: 'manhattan' as const, kind: 'work' as const }];
  for (const selectionStyle of ['outline', 'pulse', 'ring-white', 'ring-green'] as const) {
    layer.draw({ snapshot, selectionStyle }, flags, flags);
    expect(layer.container.children).toHaveLength(0);
    layer.draw({ snapshot, selectionStyle }, flags, flags, areas);
    expect(layer.container.children).toHaveLength(1);
    const area = layer.container.children[0];
    if (!(area instanceof Mesh)) throw new Error('Missing work radius');
    expect(area.getLocalBounds().width).toBeGreaterThan(150);
    expect(area.tint).toBe(0xffc020);
  }
  layer.draw({ snapshot }, new Set());
  expect(layer.container.children).toHaveLength(0);
  layer.destroy();
});

it('draws a defence range red beside a work range on the same centre', () => {
  const layer = new SelectionLayer();
  const snapshot = snapshotOf([entity(2, 3, 1, { Building: { buildingType: 1 }, Owner: { player: 1 } })]);
  const ranges = [
    { entity: 2, radiusNodes: 4, metric: 'manhattan' as const, kind: 'work' as const },
    { entity: 2, radiusNodes: 6, metric: 'hex' as const, kind: 'defence' as const },
    { entity: 2, radiusNodes: 50, metric: 'hex' as const, kind: 'blessing' as const },
  ];
  layer.draw({ snapshot }, new Set(), new Set(), ranges);
  const colours = layer.container.children.map((ring) => {
    if (!(ring instanceof Mesh)) throw new Error('Missing range');
    return ring.tint;
  });
  expect(colours).toEqual([0xffc020, 0xe03a2a, 0xc5edff]);
  layer.draw({ snapshot }, new Set(), new Set(), ranges.slice(0, 1));
  expect(layer.container.children).toHaveLength(1);
  layer.destroy();
});

it('draws a range inside its true shape: a Manhattan diamond at 1/√2 of its radius, a hexagon at √3/2 across', () => {
  const NODE_PX = 34;
  const RADIUS = 10;
  const STROKE = 2;
  const width = (metric: 'manhattan' | 'hex'): number => {
    const ring = mintRangeRing(RADIUS, metric, 'work');
    const w = ring.getLocalBounds().width - STROKE;
    ring.destroy();
    return w;
  };
  expect(width('manhattan')).toBeCloseTo(2 * RADIUS * NODE_PX * Math.SQRT1_2, 0);
  expect(width('hex')).toBeCloseTo((2 * RADIUS * NODE_PX * Math.sqrt(3)) / 2, 0);
});
