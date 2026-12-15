import { expect, it } from 'vitest';
import type { EditorWorld } from '../../../../src/editor/view/world/build.js';
import { appliedDelta, worldDelta } from '../../../../src/editor/view/world/world-delta.js';

const NODES = 64;

function world(): EditorWorld {
  return {
    snapshot: {
      tick: 1,
      entities: [
        { id: 1, components: { Position: { x: 1, y: 2 } } },
        { id: 4, components: { Position: { x: 3, y: 4 }, Owner: { player: 0 } } },
      ],
      events: [],
    },
    pooledNodes: Uint32Array.of(5),
    sandboxLooks: null,
    missions: undefined,
    landscapeEdits: { revision: 0, removed: [], added: [], tints: new Uint32Array(4), tintColumns: 2 },
    hexes: {
      width: 8,
      height: 8,
      facts: new Uint8Array(NODES).fill(1),
      ground: new Uint8Array(NODES).fill(3),
      taken: Uint32Array.of(2, 9),
      takerEntities: Int32Array.of(1, 4),
      takerLandscapes: Int32Array.of(-1, -1),
    },
    groundEdges: new Uint8Array(NODES).fill(63),
    resourceGoods: Int32Array.of(-1, 7),
    resourceGraphics: Int32Array.of(-1, 9),
    minimapObjects: { types: ['forest'], placements: Int32Array.of(1, 1, 0) },
  };
}

/** `delta` through a post and applied after `before` as the view's host has it. */
const crossed = (before: EditorWorld | null, after: EditorWorld): EditorWorld =>
  appliedDelta(before === null ? null : structuredClone(before), structuredClone(worldDelta(before, after)));

it('carries a first world whole and a later one as what changed, the world it gives equal to the posted', () => {
  const first = world();
  expect(crossed(null, first)).toEqual(first);
  const facts = first.hexes.facts.slice();
  facts[3] = 0;
  facts[40] = 0;
  const next: EditorWorld = {
    ...world(),
    snapshot: {
      tick: 1,
      entities: [
        { id: 1, components: { Position: { x: 1, y: 3 } } },
        { id: 7, components: { Position: { x: 5, y: 5 } } },
      ],
      events: [],
    },
    hexes: { ...first.hexes, facts, taken: Uint32Array.of(2, 9, 11), takerEntities: Int32Array.of(1, 4, 7) },
    resourceGoods: Int32Array.of(-1, 8),
  };
  const delta = worldDelta(first, next);
  expect(Object.keys(delta.parts)).toEqual(['resourceGoods']);
  expect(delta.hexes?.lanes.facts).toEqual({
    kind: 'items',
    at: Uint32Array.of(3, 40),
    values: Uint8Array.of(0, 0),
  });
  expect(delta.hexes?.lanes.ground).toBeUndefined();
  expect(delta.entities?.changed.map((entity) => entity.id)).toEqual([1, 7]);
  expect(delta.entities?.removed).toEqual([4]);
  expect(crossed(first, next)).toEqual(next);
});

it('carries nothing of a world equal to the one before', () => {
  const delta = worldDelta(world(), world());
  expect(delta).toEqual({ parts: {}, entities: null, hexes: null });
  expect(crossed(world(), world())).toEqual(world());
});

it("carries the node facts' new size when only their shape changed", () => {
  const first = world();
  const reshaped: EditorWorld = { ...first, hexes: { ...first.hexes, width: NODES / 2, height: 2 } };
  expect(crossed(first, reshaped)).toEqual(reshaped);
});
