import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { describe, expect, it } from 'vitest';
import { brushNodes } from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 12;
const HEIGHT = 12;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const node = (hx: number, hy: number) => hy * NODE_WIDTH + hx;

describe('the nodes of a brush', () => {
  it('cover its node alone at one cell wide, the six neighbours at three, and stop at the map', () => {
    const { terrain } = openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01'));
    const sorted = (nodes: number[]) => nodes.sort((a, b) => a - b);
    expect(brushNodes(terrain, { hx: 6, hy: 6 }, 1)).toEqual([node(6, 6)]);
    // An odd node row lies a quarter cell east, so the neighbours above and below are hx 5 and 6.
    const six = [node(5, 5), node(6, 5), node(5, 6), node(6, 6), node(7, 6), node(5, 7), node(6, 7)];
    expect(sorted(brushNodes(terrain, { hx: 6, hy: 6 }, 3))).toEqual(expect.arrayContaining(six));
    expect(brushNodes(terrain, { hx: 6, hy: 6 }, 3)).not.toContain(node(6, 10));
    expect(brushNodes(terrain, { hx: 0, hy: 0 }, 1)).toEqual([0]);
  });
});
