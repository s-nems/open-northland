import { describe, expect, it } from 'vitest';
import type { Change } from '../../src/history/index.js';
import type { EditorTerrain, MapModel } from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { type GroundPaint, groundStroke } from '../../src/terrain/ground-stroke.js';
import { terrainUpkeep } from '../../src/terrain/terrain-upkeep.js';
import { triangleRankA, triangleRankB } from '../../src/terrain/triangles.js';
import {
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  type GroundFixture,
  openGround,
  randomBelow,
  uniformGround,
} from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const PROTECTED = { protectHandPicked: true };
const STEP = { name: { key: 'groundStroke', params: {} }, stage: 'terrain' } as const;

/** Paints each list of `stamps` as one stamp of one stroke and returns the stroke's undo step. */
function stroke(model: MapModel, terrain: EditorTerrain, paint: GroundPaint, stamps: readonly number[][]) {
  const edit = model.editTerrain(null);
  const upkeep = terrainUpkeep(terrain, edit, RULES, PROTECTED);
  let step: Change | null = null;
  try {
    const painting = groundStroke(terrain, edit, RULES, upkeep, paint);
    for (const cells of stamps) {
      painting.paint(cells);
      edit.flush();
    }
    upkeep.settle();
  } finally {
    step = edit.finish(STEP);
  }
  return step;
}

const materialNames = ({ names, lanes }: EditorTerrain) =>
  [...lanes.materials].map((at) => names.materials[at]);
const patternNames = ({ names }: EditorTerrain, lane: ArrayLike<number>) =>
  Array.from(lane, (at) => names.patterns[at]);
/** The cells whose triangle A, then B, no longer holds `pattern`. */
const rebaked = (terrain: EditorTerrain, pattern: string) =>
  [terrain.lanes.groundA, terrain.lanes.groundB].map((lane) =>
    patternNames(terrain, lane).flatMap((name, cell) => (name === pattern ? [] : [cell])),
  );

describe('ground stroke', () => {
  // 5 x 5 cells. The vertex 12 is (2, 2); beside it lie 13 and 11, 17 and 16 below, 7 and 6 above.
  const WIDTH = 5;
  const meadowMap = () => openGround(uniformGround(WIDTH, WIDTH, 'meadow green', 'meadow 01'));
  const plasterMap = () => openGround(uniformGround(WIDTH, WIDTH, 'plaster 1x1', 'block plaster 00 00 00'));

  it('stamps a vertex and its lower neighbours, which changes the six triangles around the vertex', () => {
    const { model, terrain } = plasterMap();
    stroke(model, terrain, { material: 'meadow green', spread: true }, [[12]]);
    expect(materialNames(terrain).flatMap((name, cell) => (name === 'meadow green' ? [cell] : []))).toEqual([
      6, 7, 11, 12, 13, 16, 17,
    ]);
    // A of the cells 6, 7 and 12, B of the cells 6, 11 and 12 have all three corners in the stamp.
    expect(rebaked(terrain, 'block plaster 00 00 00')).toEqual([
      [6, 7, 12],
      [6, 11, 12],
    ]);
    expect([6, 7, 12].map((cell) => terrain.names.patterns[terrain.lanes.groundA[cell] ?? 0])).toEqual([
      'block meadow 00 02 01', // column 1, row 1 of the period
      'block meadow 00 03 01',
      'block meadow 00 03 02',
    ]);
  });

  it('gives a low material to the same six triangles, and leaves a higher neighbour its material', () => {
    const { model, terrain } = meadowMap();
    stroke(model, terrain, { material: 'plaster 1x1', spread: true }, [[12]]);
    expect(materialNames(terrain).filter((name) => name === 'plaster 1x1')).toHaveLength(1);
    // Every triangle with the vertex as a corner: A of 12, 6 and 7, B of 12, 11 and 6.
    expect(rebaked(terrain, 'meadow 01')).toEqual([
      [6, 7, 12],
      [6, 11, 12],
    ]);
  });

  it('paints exactly the given vertices without the spread, so one high vertex changes no triangle', () => {
    const { model, terrain } = plasterMap();
    stroke(model, terrain, { material: 'meadow green', spread: false }, [[12]]);
    expect(materialNames(terrain).flatMap((name, cell) => (name === 'meadow green' ? [cell] : []))).toEqual([
      12,
    ]);
    expect(rebaked(terrain, 'block plaster 00 00 00')).toEqual([[], []]);
  });

  it('keeps the pattern of a triangle whose material stays, whatever pattern it is', () => {
    // The map holds a single pattern the tile never gives. Painting its own material changes
    // nothing, and painting another rewrites only the triangles that take the new material.
    const { model, terrain } = meadowMap();
    expect(stroke(model, terrain, { material: 'meadow green', spread: true }, [[12], [0, 24]])).toBeNull();
    expect(terrain.names.materials).toEqual(['meadow green']);
    stroke(model, terrain, { material: 'water shallow', spread: true }, [[12]]);
    const kept = patternNames(terrain, terrain.lanes.groundA).filter((name) => name === 'meadow 01');
    expect(kept).toHaveLength(WIDTH * WIDTH - 3);
  });

  it('gives both triangles of a cell one pattern, and undoes a stroke with the names it added', () => {
    const { model, terrain } = meadowMap();
    const step = stroke(model, terrain, { material: 'mud 2x2', spread: true }, [[12, 13], [17]]);
    const { groundA, groundB } = terrain.lanes;
    expect([12, 6].map((cell) => groundA[cell] === groundB[cell])).toEqual([true, true]);
    expect(terrain.names.patterns[groundA[12] ?? 0]).toBe('block mud 00 03 02');
    step?.revert();
    expect(terrain.names).toMatchObject({ materials: ['meadow green'], patterns: ['meadow 01'] });
    expect([...groundA, ...groundB, ...terrain.lanes.materials].every((at) => at === 0)).toBe(true);
  });

  it('refuses a material the content lacks and a cell off the map', () => {
    const { model, terrain } = meadowMap();
    expect(() => stroke(model, terrain, { material: 'moss', spread: true }, [[12]])).toThrow(RangeError);
    expect(() => stroke(model, terrain, { material: 'mud 2x2', spread: true }, [[25]])).toThrow(RangeError);
  });

  it('bakes stamp by stamp the ground one comparison of the whole map before and after gives', () => {
    const WIDE = 23;
    const HIGH = 18;
    const names = RULES.materials.map(({ name }) => name);
    for (let seed = 1; seed <= 40; seed++) {
      const below = randomBelow(seed);
      // Imported-like ground: patches of materials, and patterns the rules would not choose.
      const used = names.slice(0, 2 + below(names.length - 1));
      const patterns = ['meadow 01', 'mountain 01', 'border', 'block mud 10 01 00'];
      const cells = Array.from({ length: WIDE * HIGH }, (_, cell) =>
        below(4) === 0 ? below(used.length) : Math.floor(cell / 7) % used.length,
      );
      const fixture: GroundFixture = {
        width: WIDE,
        height: HIGH,
        materials: used,
        patterns,
        cells,
        a: cells.map(() => below(patterns.length)),
        b: cells.map(() => below(patterns.length)),
      };
      const { model, terrain } = openGround(fixture);
      const before = {
        ranks: materialNames(terrain).map((name) => RULES.rankOf(name ?? '')),
        a: patternNames(terrain, terrain.lanes.groundA),
        b: patternNames(terrain, terrain.lanes.groundB),
      };
      const paint = { material: names[below(names.length)] ?? '', spread: below(3) !== 0 };
      const stamps = Array.from({ length: 1 + below(6) }, () => {
        const column = below(WIDE);
        const row = below(HIGH);
        const reach = below(4);
        const stamp: number[] = [];
        for (let y = Math.max(0, row - reach); y <= Math.min(HIGH - 1, row + reach); y++) {
          for (let x = Math.max(0, column - reach); x <= Math.min(WIDE - 1, column + reach); x++)
            stamp.push(y * WIDE + x);
        }
        return stamp;
      });
      stroke(model, terrain, paint, stamps);

      const after = materialNames(terrain).map((name) => RULES.rankOf(name ?? ''));
      const identity = Array.from({ length: names.length }, (_, rank) => rank);
      const expected = (triangle: typeof triangleRankA, stored: readonly (string | undefined)[]) =>
        stored.map((pattern, cell) => {
          const column = cell % WIDE;
          const row = Math.floor(cell / WIDE);
          const was = triangle(before.ranks, identity, WIDE, HIGH, column, row);
          const is = triangle(after, identity, WIDE, HIGH, column, row);
          return was === is ? pattern : RULES.patternAt(is, column, row);
        });
      expect(patternNames(terrain, terrain.lanes.groundA), `seed ${seed}, triangle A`).toEqual(
        expected(triangleRankA, before.a),
      );
      expect(patternNames(terrain, terrain.lanes.groundB), `seed ${seed}, triangle B`).toEqual(
        expected(triangleRankB, before.b),
      );
    }
  });
});
