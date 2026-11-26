import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundLatticeOf } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import { groundKindsIn } from '../../src/terrain/ground-kinds.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround, randomBelow } from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const WIDTH = 13;
const HEIGHT = 11;
const SEED = 7;
const BOXES = 40;

describe('ground kinds in a box', () => {
  it('give every node of the box the kind the lattice of the whole map gives it', () => {
    const random = randomBelow(SEED);
    const ranks = RULES.materials.map((_, rank) => rank);
    const cells = Array.from({ length: WIDTH * HEIGHT }, () => ranks[random(ranks.length)] ?? 0);
    const { terrain } = openGround(bakedGround(RULES, WIDTH, HEIGHT, cells));
    const ground = { patterns: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
    const whole = groundLatticeOf(WIDTH, HEIGHT, ground, RULES.grounds).kinds;
    const nodesX = WIDTH * HALF_CELLS_PER_CELL;
    const nodesY = HEIGHT * HALF_CELLS_PER_CELL;
    for (let box = 0; box < BOXES; box++) {
      const [x0, x1] = [random(nodesX), random(nodesX)].sort((a, b) => a - b) as [number, number];
      const [y0, y1] = [random(nodesY), random(nodesY)].sort((a, b) => a - b) as [number, number];
      const kinds = groundKindsIn(terrain, RULES.grounds, { minHx: x0, maxHx: x1, minHy: y0, maxHy: y1 });
      for (let hy = y0; hy <= y1; hy++) {
        for (let hx = x0; hx <= x1; hx++) expect(kinds.kindAt(hx, hy)).toBe(whole[hy * nodesX + hx]);
      }
    }
  });
});
