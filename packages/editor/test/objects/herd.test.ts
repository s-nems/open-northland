import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { groundTable } from '@open-northland/data/map-format';
import { halfCellToScreenX, halfCellToScreenY } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import type { MapModel } from '../../src/model/index.js';
import { herdNodes, herdRefusal, placeAnimals, unitNodes } from '../../src/objects/index.js';
import { openGround, uniformGround } from '../support/ground.js';

const WIDTH = 20;
const HEIGHT = 20;
const NODE_WIDTH = WIDTH * HALF_CELLS_PER_CELL;
const STEP = { name: { key: 'objects.steps.herd', params: {} }, stage: 'objects' } as const;
const CELL_PX = halfCellToScreenX(HALF_CELLS_PER_CELL, 0);
const everywhere = () => true;
/** Meadow walks; the water pattern is water. */
const GROUNDS = groundTable({
  patterns: [
    { editName: 'meadow 01', logicType: 2 },
    { editName: 'water 01', logicType: 1 },
  ],
  triangleTypes: [
    { type: 1, isWater: true, humanCanWalkOn: false },
    { type: 2, isWater: false, humanCanWalkOn: true },
  ],
});

function opened(): MapModel {
  return openGround(uniformGround(WIDTH, HEIGHT, 'meadow green', 'meadow 01')).model;
}

/** A deer on each of `nodes`. */
const deerAt = (nodes: readonly { hx: number; hy: number }[]) =>
  nodes.map((node) => ({ ...node, species: 'deer' }));

describe('placing a herd', () => {
  it('places a herd of N as N wild animal units with new ids, one undo step', () => {
    const model = opened();
    const history = createHistory();
    const { terrain } = model.main;
    const before = model.main.script;
    const at = { hx: 20, hy: 20 };
    const nodes = herdNodes(terrain, unitNodes(terrain, before.units), at, 6, everywhere);
    expect(nodes).toHaveLength(6);
    expect(nodes[0]).toEqual(at);
    expect(placeAnimals(model, history, null, deerAt(nodes), STEP)).toBeNull();

    const animals = model.main.script.units.filter((unit) => unit.kind === 'animal');
    expect(animals).toEqual(
      nodes.map((node, at) => ({
        id: `u${before.units.length + 1 + at}`,
        kind: 'animal',
        ...node,
        seat: 'wild',
        species: 'deer',
      })),
    );
    expect(history.undo()?.name).toEqual(STEP.name);
    expect(model.main.script).toBe(before);
    expect(history.nextUndo).toBeNull();
  });

  it('places a herd that belongs to a player from the start', () => {
    const model = opened();
    const owned = deerAt([{ hx: 20, hy: 20 }]).map((animal) => ({ ...animal, seat: 1 }));
    expect(placeAnimals(model, createHistory(), null, owned, STEP)).toBeNull();
    expect(model.main.script.units.find((unit) => unit.kind === 'animal')?.seat).toBe(1);
  });

  it('spreads a herd a cell apart over nodes an animal can walk and no unit stands on', () => {
    const model = opened();
    const { terrain, script } = model.main;
    // The fixture's people stand on nodes (1, 1) and (4, 2); the column hx 5 is no ground to walk.
    const stands = (hx: number) => hx !== 5;
    const nodes = herdNodes(terrain, unitNodes(terrain, script.units), { hx: 1, hy: 1 }, 20, stands);
    expect(nodes).toHaveLength(20);
    const screen = nodes.map(({ hx, hy }) => ({ x: halfCellToScreenX(hx, hy), y: halfCellToScreenY(hy) }));
    for (const [at, a] of screen.entries())
      for (const b of screen.slice(at + 1))
        expect((a.x - b.x) ** 2 + (a.y - b.y) ** 2).toBeGreaterThanOrEqual(CELL_PX ** 2);
    const taken = nodes.filter(({ hx, hy }) => hx === 5 || (hx === 1 && hy === 1) || (hx === 4 && hy === 2));
    expect(taken).toEqual([]);
  });

  it('refuses a node off the map, water, a node no animal walks, and a size the editor does not offer', () => {
    const { terrain } = opened().main;
    const { terrain: lake } = openGround(uniformGround(WIDTH, HEIGHT, 'water shallow', 'water 01')).model
      .main;
    expect(herdRefusal(terrain, GROUNDS, { hx: NODE_WIDTH, hy: 0 }, 4, everywhere)).toBe('outsideMap');
    expect(herdRefusal(lake, GROUNDS, { hx: 3, hy: 3 }, 4, () => false)).toBe('water');
    expect(herdRefusal(terrain, GROUNDS, { hx: 3, hy: 3 }, 4, () => false)).toBe('noWay');
    expect(herdRefusal(terrain, GROUNDS, { hx: 3, hy: 3 }, 21, everywhere)).toBe('count');
    expect(herdRefusal(terrain, GROUNDS, { hx: 3, hy: 3 }, 20, everywhere)).toBeNull();
  });

  it('refuses a herd the units’ ids have no room for and places none of it', () => {
    const model = opened();
    const history = createHistory();
    const { script } = model.main;
    const [first, ...rest] = script.units;
    if (first === undefined) throw new Error('the fixture holds units');
    model.setDocument(null, 'script', { ...script, units: [{ ...first, id: 'u999999998' }, ...rest] }, [
      'units',
    ]);
    const nodes = [
      { hx: 10, hy: 10 },
      { hx: 14, hy: 10 },
    ];
    const held = model.main.script;
    expect(placeAnimals(model, history, null, deerAt(nodes), STEP)).toBe('noFreeId');
    expect(model.main.script).toBe(held);
    expect(placeAnimals(model, history, null, [], STEP)).toBe('noRoom');
    expect(history.nextUndo).toBeNull();
  });
});
