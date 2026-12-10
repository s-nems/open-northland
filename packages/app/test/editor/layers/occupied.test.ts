// @vitest-environment jsdom
import { NODE_FACT, type NodeFactsAnswer } from '@open-northland/sim';
import type { Mesh } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { createOccupiedLayer } from '../../../src/editor/layers/occupied.js';

const WIDTH = 8;
const FLAT = { width: WIDTH, height: WIDTH, liftAt: () => 0 };
const RANGE = { x0: 0, x1: WIDTH - 1, y0: 0, y1: WIDTH - 1 };
/** A node an object's body blocks and one it keeps free. */
const BODY = 2 * WIDTH + 2;
const KEPT = 2 * WIDTH + 3;
/** The indices of one hex's quad. */
const QUAD_INDICES = 6;

function lattice(): NodeFactsAnswer & { readonly facts: Uint8Array } {
  return {
    width: WIDTH,
    height: WIDTH,
    facts: new Uint8Array(WIDTH * WIDTH).fill(NODE_FACT.walk),
    taken: new Uint32Array(),
    takerEntities: new Int32Array(),
    takerLandscapes: new Int32Array(),
    ground: new Uint8Array(),
  };
}

const shown = (meshes: readonly Mesh[]): number[] =>
  meshes.filter((mesh) => mesh.visible).map((mesh) => mesh.geometry.indices.length);

describe('„Zajęte hexy”', () => {
  it('shows no mesh while nothing is taken, also after the last taken hex went', () => {
    const hexes = lattice();
    const layer = createOccupiedLayer(FLAT, () => hexes);
    const meshes = () => layer.container.children as Mesh[];
    layer.draw(RANGE);
    expect(shown(meshes())).toEqual([]);
    hexes.facts[BODY] = NODE_FACT.blocked;
    hexes.facts[KEPT] = NODE_FACT.walk | NODE_FACT.kept;
    layer.draw(RANGE);
    expect(shown(meshes())).toEqual([QUAD_INDICES, QUAD_INDICES]);
    hexes.facts[KEPT] = NODE_FACT.walk;
    layer.draw(RANGE);
    expect(shown(meshes())).toEqual([QUAD_INDICES]);
    hexes.facts[BODY] = NODE_FACT.walk;
    layer.draw(RANGE);
    expect(shown(meshes())).toEqual([]);
    layer.dispose();
  });
});
