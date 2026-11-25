import { TRANSITION_PAIRS } from '@open-northland/data';
import { NO_OVERLAY, overlayValue } from '@open-northland/data/map-format';
import { describe, expect, it } from 'vitest';
import type { Change } from '../../src/history/index.js';
import { type EditorTerrain, IN_SET, type MapModel, type TerrainEdit } from '../../src/model/index.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { type GroundPaint, groundStroke } from '../../src/terrain/ground-stroke.js';
import { terrainUpkeep } from '../../src/terrain/terrain-upkeep.js';
import {
  BARE_LAYER,
  LAYERS_PER_CELL,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  triangleKinds,
} from '../../src/terrain/transition-rule.js';
import {
  bakedGround,
  drawnLayer,
  GROUND_TRANSITIONS,
  GROUND_VIEW,
  type GroundFixture,
  openGround,
  randomBelow,
  uniformGround,
} from '../support/ground.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const STEP = { name: { key: 'groundStroke', params: {} }, stage: 'terrain' } as const;
const PROTECTED = { protectHandPicked: true };
/** A cell's layers in the order the rule gives them. */
const LAYER_LANES = [
  { lane: 'transitionsA1', triangle: 'a', layer: 0 },
  { lane: 'transitionsB1', triangle: 'b', layer: 0 },
  { lane: 'transitionsA2', triangle: 'a', layer: 1 },
  { lane: 'transitionsB2', triangle: 'b', layer: 1 },
] as const;

/** Writes what a test's map holds before its stroke. */
function prepare(model: MapModel, write: (edit: TerrainEdit) => void): void {
  const edit = model.editTerrain(null);
  write(edit);
  edit.finish(STEP);
}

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

/** The layers the rule gives the whole of `terrain` as its ground stands. */
function ruledOver({ width, height, names, lanes }: EditorTerrain): Uint16Array {
  const map = { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const kindOf = (lane: ArrayLike<number>) => (cell: number) =>
    RULES.transitions.kindOf(names.patterns[lane[cell] ?? 0] ?? '');
  const kinds = triangleKinds(width, map, kindOf(lanes.groundA), kindOf(lanes.groundB));
  return ruledLayers(width, height, kinds, map, RULES.transitions.drawn);
}

describe('transition bake', () => {
  const WIDTH = 13;
  const at = (column: number, row: number) => row * WIDTH + column;
  const mountainMap = () => uniformGround(WIDTH, WIDTH, 'mountain all', 'mountain 01');

  it('lays one of the kind’s first two records around a stamp, and its undo takes them and their names off', () => {
    const { model, terrain } = openGround(mountainMap());
    const step = stroke(model, terrain, { material: 'meadow green', spread: true }, [[at(6, 6)]]);
    const { transitionsA1, transitionsB1, transitionsA2, transitionsB2 } = terrain.lanes;
    const first = [...transitionsA1, ...transitionsB1].flatMap((value) => drawnLayer(terrain, value) ?? []);
    // The stamp is a hexagon of six triangles of meadow. Six triangles share a side with it and
    // twelve a corner alone.
    expect(first).toHaveLength(18);
    expect(new Set(first.map((layer) => layer.slice(0, -2)))).toEqual(new Set(['meadow 1', 'meadow 2']));
    // B of (4, 6) touches the hexagon in its east corner (5, 6) alone.
    expect(drawnLayer(terrain, transitionsB1[at(4, 6)] ?? 0)?.slice(-1)).toBe(String(pairOfCorners('b', 2)));
    expect([...transitionsA2, ...transitionsB2].every((value) => value === NO_OVERLAY)).toBe(true);
    step?.revert();
    expect([...transitionsA1, ...transitionsB1].every((value) => value === NO_OVERLAY)).toBe(true);
    expect(terrain.names.transitions).toEqual([]);
  });

  it('leaves a doubled layer and an overlay on void inside the compared box as they are', () => {
    const void_ = { ...mountainMap(), patterns: ['mountain 01', 'border'] };
    const a = Uint16Array.from(void_.a);
    a[at(6, 2)] = 1;
    const { model, terrain } = openGround({ ...void_, a });
    let imported = NO_OVERLAY;
    prepare(model, (edit) => {
      imported = overlayValue(edit.nameIndex('transitions', 'coast 1'), 3);
      edit.set('transitionsA1', at(6, 2), imported);
      edit.set('transitionsA1', at(6, 6), imported);
      edit.set('transitionsA2', at(6, 6), imported);
    });
    // The stamp rewrites triangles of the cells 3 and 4 of the rows 3 and 4, so it compares the
    // cells 1 to 6 of the rows 1 to 6.
    stroke(model, terrain, { material: 'meadow green', spread: true }, [[at(4, 4)]]);
    const { transitionsA1, transitionsA2 } = terrain.lanes;
    expect([transitionsA1[at(6, 2)], transitionsA1[at(6, 6)], transitionsA2[at(6, 6)]]).toEqual([
      imported,
      imported,
      imported,
    ]);
    expect([...transitionsA1].filter((value) => value !== NO_OVERLAY).length).toBeGreaterThan(2);
  });

  it('takes a doubled second layer off with the first once the ground it rested on is gone', () => {
    const { model, terrain } = openGround(mountainMap());
    stroke(model, terrain, { material: 'meadow green', spread: true }, [[at(6, 6)]]);
    // B of (4, 6) holds meadow on its east corner; an import would store it in both layers.
    const { transitionsB1, transitionsB2 } = terrain.lanes;
    const doubled = transitionsB1[at(4, 6)] ?? NO_OVERLAY;
    expect(doubled).not.toBe(NO_OVERLAY);
    prepare(model, (edit) => edit.set('transitionsB2', at(4, 6), doubled));
    // A stroke that leaves the triangle's answer alone keeps the doubled layer.
    stroke(model, terrain, { material: 'meadow green', spread: true }, [[at(10, 10)]]);
    expect(transitionsB2[at(4, 6)]).toBe(doubled);
    const everyVertex = Array.from(terrain.lanes.materials.keys());
    stroke(model, terrain, { material: 'mountain all', spread: false }, [everyVertex]);
    expect([transitionsB1[at(4, 6)], transitionsB2[at(4, 6)]]).toEqual([NO_OVERLAY, NO_OVERLAY]);
  });

  it('gives a layer back its imported value when later stamps of the stroke undo what an earlier one brought', () => {
    // Water with meadow in B of (3, 3) and a lone mountain vertex at (3, 5). Triangle A of (4, 4)
    // has the corners (4, 4) of meadow, (4, 5) of water and (3, 5): painting meadow on (4, 5) makes
    // it mountain, painting (3, 5) too makes it meadow. Triangle A of (4, 3) meets it in (4, 4).
    const rank = (name: string) => RULES.rankOf(name);
    const SIDE = 9;
    const cell = (column: number, row: number) => row * SIDE + column;
    const cells = new Array<number>(SIDE * SIDE).fill(rank('water shallow'));
    for (const meadow of [cell(3, 3), cell(4, 3), cell(4, 4)]) cells[meadow] = rank('meadow green');
    cells[cell(3, 5)] = rank('mountain all');
    const opened = (): { model: MapModel; terrain: EditorTerrain; imported: number } => {
      const { model, terrain } = openGround(bakedGround(RULES, SIDE, SIDE, cells));
      let imported = NO_OVERLAY;
      prepare(model, (edit) => {
        imported = overlayValue(edit.nameIndex('transitions', 'coast 1'), 3);
        edit.set('transitionsA2', cell(4, 3), imported);
      });
      return { model, terrain, imported };
    };
    const paint = { material: 'meadow green', spread: false };

    // One stamp: mountain shows in (4, 4), and A of (4, 3) takes it in its second layer.
    const half = opened();
    stroke(half.model, half.terrain, paint, [[cell(4, 5)]]);
    expect(drawnLayer(half.terrain, half.terrain.lanes.transitionsA2[cell(4, 3)] ?? 0)).toBe(
      `mountain 1 ${pairOfCorners('a', 4)}`,
    );

    // Both stamps in one stroke: the rule answers for that layer as before the stroke.
    const whole = opened();
    stroke(whole.model, whole.terrain, paint, [[cell(4, 5)], [cell(3, 5)]]);
    expect(whole.terrain.lanes.transitionsA2[cell(4, 3)]).toBe(whole.imported);
    // Its first layer never held the meadow the rule gives it, and the rule's answer never moved.
    expect(whole.terrain.lanes.transitionsA1[cell(4, 3)]).toBe(NO_OVERLAY);
    // B of (4, 4) now has meadow on its own and south-east corners.
    expect(drawnLayer(whole.terrain, whole.terrain.lanes.transitionsB1[cell(4, 4)] ?? 0)?.slice(-1)).toBe(
      String(pairOfCorners('b', 5)),
    );
  });

  it('rewrites box by box the layers one comparison of the whole map before and after gives', () => {
    const WIDE = 23;
    const HIGH = 18;
    const names = RULES.materials.map(({ name }) => name);
    let rewritten = 0;
    let kept = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const below = randomBelow(seed);
      // Imported-like ground: patches of materials, patterns the rules would not choose, overlays
      // the rule does not give, doubled layers among them, and hand-picked cells.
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
        a: cells.map((_, cell) => (below(3) === 0 ? below(patterns.length) : Math.floor(cell / 5) % 2)),
        b: cells.map((_, cell) => (below(3) === 0 ? below(patterns.length) : Math.floor(cell / 5) % 2)),
      };
      const { model, terrain } = openGround(fixture);
      prepare(model, (edit) => {
        const records = ['coast 1', 'meadow 2'].map((name) => edit.nameIndex('transitions', name));
        for (const cell of cells.keys()) {
          if (below(8) === 0) {
            const value = overlayValue(records[below(records.length)] ?? 0, below(TRANSITION_PAIRS));
            edit.set('transitionsA1', cell, value);
            edit.set(below(2) === 0 ? 'transitionsA2' : 'transitionsB2', cell, value);
          }
          if (below(25) === 0) edit.set('picks', cell, IN_SET);
        }
      });
      const before = {
        ruled: ruledOver(terrain),
        lanes: LAYER_LANES.map(({ lane }) => [...terrain.lanes[lane]]),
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

      const after = ruledOver(terrain);
      for (const [slot, { lane, triangle, layer }] of LAYER_LANES.entries()) {
        const expected = (before.lanes[slot] ?? []).map((held, cell) => {
          const answer = after[cell * LAYERS_PER_CELL + slot] ?? BARE_LAYER;
          // A triangle's two layers sit two slots apart; the rule's answer is both together.
          const first = cell * LAYERS_PER_CELL + (slot % 2);
          const same = [first, first + 2].every((place) => after[place] === before.ruled[place]);
          if (terrain.lanes.picks[cell] === IN_SET || same) {
            if (held !== NO_OVERLAY) kept++;
            return held;
          }
          rewritten++;
          if (answer === BARE_LAYER) return NO_OVERLAY;
          const record = RULES.transitions.recordAt(
            ruledKind(answer),
            cell % WIDE,
            Math.floor(cell / WIDE),
            triangle,
            layer,
          );
          return overlayValue(
            terrain.names.transitions.indexOf(record),
            pairOfCorners(triangle, ruledCorners(answer)),
          );
        });
        expect([...terrain.lanes[lane]], `seed ${seed}, ${lane}`).toEqual(expected);
      }
    }
    // The strokes did move the rule's answer, and passed imported overlays it left alone.
    expect(rewritten).toBeGreaterThan(1000);
    expect(kept).toBeGreaterThan(1000);
  });
});
