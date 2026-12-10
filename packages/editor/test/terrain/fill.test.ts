import { HALF_CELLS_PER_CELL } from '@open-northland/data';
import { overlayValue, transitionRef } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import { describe, expect, it } from 'vitest';
import { createHistory } from '../../src/history/index.js';
import {
  type EditorTerrain,
  IN_SET,
  MAP_SIDE,
  type MapModel,
  MOST_NAMES,
  scopeOf,
  type TerrainLane,
} from '../../src/model/index.js';
import { addSubMap } from '../../src/sub-maps/index.js';
import { beginStroke } from '../../src/terrain/brush-stroke.js';
import {
  beginFill,
  FILL_BAND_CELLS,
  fillCount,
  fillRefusal,
  groundCounts,
  type SelectionFill,
  strandedUnits,
} from '../../src/terrain/fill.js';
import { groundRules } from '../../src/terrain/ground-rules.js';
import { groundStroke } from '../../src/terrain/ground-stroke.js';
import { terrainUpkeep } from '../../src/terrain/terrain-upkeep.js';
import { ruledTransitions } from '../../src/terrain/transition-bake.js';
import { playersScript, seatRow } from '../fixtures/players.js';
import { bakedGround, GROUND_TRANSITIONS, GROUND_VIEW, openGround, randomBelow } from '../support/ground.js';
import { misbaked, misruled } from '../support/ruled-checks.js';

const RULES = groundRules(GROUND_VIEW, GROUND_TRANSITIONS);
const PROTECTED = { protectHandPicked: true };
const NAME = { key: 'fill', params: {} };
const SIDE = 9;
/** The selection: columns 2 to 5 of rows 3 to 6. */
const BOX = { minCol: 2, maxCol: 5, minRow: 3, maxRow: 6 };
const inBox = (cell: number): boolean => {
  const [column, row] = [cell % SIDE, Math.floor(cell / SIDE)];
  return column >= BOX.minCol && column <= BOX.maxCol && row >= BOX.minRow && row <= BOX.maxRow;
};
const MUD = RULES.rankOf('mud 2x2');
const PLASTER = RULES.rankOf('plaster 1x1');
const WATER = RULES.rankOf('water shallow');

/** A 9 x 9 map of mud, plaster and water by a seeded pattern, its ground baked, its heights 20 to 39. */
function patchwork() {
  const below = randomBelow(7);
  const kinds = [MUD, PLASTER, WATER];
  const cells = Array.from({ length: SIDE * SIDE }, () => kinds[below(kinds.length)] ?? MUD);
  const elevation = Array.from({ length: SIDE * SIDE }, () => 20 + below(20));
  return openGround({ ...bakedGround(RULES, SIDE, SIDE, cells), elevation });
}

const lanesOf = (terrain: EditorTerrain) => Object.keys(terrain.lanes) as TerrainLane[];
const snapshot = (terrain: EditorTerrain) => ({
  lanes: Object.fromEntries(lanesOf(terrain).map((lane) => [lane, Array.from(terrain.lanes[lane])])),
  names: structuredClone(terrain.names),
});
const materialNames = ({ names, lanes }: EditorTerrain) =>
  Array.from(lanes.materials, (at) => names.materials[at] ?? '');

/** `fill` over `box` as one step of a new history, protected or not. */
function fill(model: MapModel, filling: SelectionFill, box: CellBox | null = BOX, options = PROTECTED) {
  const history = createHistory();
  const run = beginFill(model, history, null, RULES, box, filling, options, NAME);
  if ('refused' in run) return { history, refused: run.refused };
  run.end();
  return { history, refused: null };
}

describe('a fill of a selection', () => {
  it('writes the ground on exactly the vertices inside, bakes the ground and is one step undone byte for byte', () => {
    const { model, terrain } = patchwork();
    const before = snapshot(terrain);
    const materials = materialNames(terrain);
    const changing = materials.filter((name, cell) => inBox(cell) && name !== 'meadow green').length;
    expect(fillCount(terrain, BOX, { kind: 'ground', material: 'meadow green' })).toBe(changing);

    const { history, refused } = fill(model, { kind: 'ground', material: 'meadow green' });
    expect(refused).toBeNull();
    // Meadow ranks above them all, so a stamp would have spread it to every neighbour outside.
    expect(materialNames(terrain)).toEqual(
      materials.map((name, cell) => (inBox(cell) ? 'meadow green' : name)),
    );
    const isNew = () => false;
    expect(misbaked(terrain, RULES, isNew)).toEqual([]);
    expect(misruled(terrain, RULES, isNew)).toEqual([]);
    const after = snapshot(terrain);

    expect(history.undo()).toEqual({ name: NAME, stage: 'terrain', subMap: null });
    expect(snapshot(terrain)).toEqual(before);
    history.redo();
    expect(snapshot(terrain)).toEqual(after);
  });

  it('writes void, the last ground', () => {
    const { model, terrain } = patchwork();
    fill(model, { kind: 'ground', material: 'misc' });
    expect(materialNames(terrain).filter((name, cell) => inBox(cell) && name !== 'misc')).toEqual([]);
  });

  it('replaces exactly the vertices of the first ground and counts them', () => {
    const { model, terrain } = patchwork();
    const materials = materialNames(terrain);
    const replace = { kind: 'replace', from: 'mud 2x2', to: 'plaster 1x1' } as const;
    const muddy = materials.filter((name, cell) => inBox(cell) && name === 'mud 2x2').length;
    expect(muddy).toBeGreaterThan(0);
    expect(fillCount(terrain, BOX, replace)).toBe(muddy);
    expect(groundCounts(terrain, BOX).get('mud 2x2')).toBe(muddy);

    fill(model, replace);
    expect(materialNames(terrain)).toEqual(
      materials.map((name, cell) => (inBox(cell) && name === 'mud 2x2' ? 'plaster 1x1' : name)),
    );
  });

  it('replaces over the whole map with nothing selected', () => {
    const { model, terrain } = patchwork();
    const materials = materialNames(terrain);
    const replace = { kind: 'replace', from: 'water shallow', to: 'mud 2x2' } as const;
    expect(fillCount(terrain, null, replace)).toBe(
      materials.filter((name) => name === 'water shallow').length,
    );
    fill(model, replace, null);
    expect(materialNames(terrain)).toEqual(
      materials.map((name) => (name === 'water shallow' ? 'mud 2x2' : name)),
    );
  });

  it('sets one height on every vertex inside, water as land', () => {
    const { model, terrain } = patchwork();
    const heights = Array.from(terrain.lanes.elevation);
    const materials = materialNames(terrain);
    fill(model, { kind: 'height', height: 140 });
    expect(Array.from(terrain.lanes.elevation)).toEqual(
      heights.map((height, cell) => (inBox(cell) ? 140 : height)),
    );
    expect(materialNames(terrain)).toEqual(materials);
  });

  it('keeps hand-picked cells inside under „Chroń ręcznie poprawione pola”, and frees them with it off', () => {
    const picked = 4 * SIDE + 3;
    const handPicked = (protectHandPicked: boolean) => {
      const { model, terrain } = patchwork();
      const hand = model.editTerrain(null);
      hand.set('picks', picked, IN_SET);
      hand.set('transitionsA1', picked, overlayValue(hand.nameIndex('transitions', 'coast 1'), 2));
      hand.finish({ name: NAME, stage: 'terrain' });
      const overlay = terrain.lanes.transitionsA1[picked];
      fill(model, { kind: 'ground', material: 'meadow green' }, BOX, { protectHandPicked });
      return {
        picked: terrain.lanes.picks[picked] === IN_SET,
        kept: terrain.lanes.transitionsA1[picked] === overlay,
      };
    };
    expect(handPicked(true)).toEqual({ picked: true, kept: true });
    expect(handPicked(false)).toEqual({ picked: false, kept: false });
  });

  it('clips a selection past the map to the map', () => {
    const { model, terrain } = patchwork();
    const past = { minCol: 6, maxCol: SIDE + 4, minRow: 7, maxRow: SIDE + 4 };
    fill(model, { kind: 'height', height: 0 }, past);
    const flattened = Array.from(terrain.lanes.elevation).flatMap((height, cell) =>
      height === 0 ? [cell] : [],
    );
    expect(flattened).toEqual([69, 70, 71, 78, 79, 80]);
    expect(fill(model, { kind: 'height', height: 0 }, { ...past, minCol: SIDE, minRow: SIDE }).refused).toBe(
      'nothing',
    );
  });

  it('writes a fill larger than a band band by band of whole rows as one step, and a cancel takes every band back', () => {
    const side = 256;
    const bandRows = Math.floor(FILL_BAND_CELLS / side);
    const { model, terrain } = openGround(
      bakedGround(RULES, side, side, new Array<number>(side * side).fill(MUD)),
    );
    const history = createHistory();
    const told: number[] = [];
    model.listen((change) => {
      if (change.kind === 'cells' && change.lane === 'elevation') told.push(change.box.maxRow);
    });
    const rowsAt = (height: number): number[] => [
      ...new Set(
        Array.from(terrain.lanes.elevation).flatMap((at, cell) =>
          at === height ? [Math.floor(cell / side)] : [],
        ),
      ),
    ];
    const level = { kind: 'height', height: 140 } as const;
    const cancelled = beginFill(model, history, null, RULES, null, level, PROTECTED, NAME);
    if ('refused' in cancelled) throw new Error(`refused: ${cancelled.refused}`);
    expect(cancelled.bands).toBe(Math.ceil(side / bandRows));
    expect(cancelled.next()).toBe(true);
    expect(rowsAt(140)).toEqual(Array.from({ length: bandRows }, (_, row) => row));
    expect(history.nextUndo).toBeNull();
    cancelled.cancel();
    expect(rowsAt(140)).toEqual([]);
    expect(history.nextUndo).toBeNull();

    told.length = 0;
    const run = beginFill(model, history, null, RULES, null, level, PROTECTED, NAME);
    if ('refused' in run) throw new Error(`refused: ${run.refused}`);
    run.end();
    expect(told).toEqual(
      Array.from({ length: run.bands }, (_, band) => Math.min(side, (band + 1) * bandRows) - 1),
    );
    expect(rowsAt(140)).toHaveLength(side);
    expect(history.nextUndo?.name).toEqual(NAME);
    history.undo();
    expect(rowsAt(140)).toEqual([]);
  });

  it('writes band by band what one stamp of every vertex writes, on mixed ground, water, roads and heights', () => {
    // Three bands of rows, the last one short.
    const [width, height] = [128, 300];
    const kinds = [MUD, PLASTER, WATER, RULES.rankOf('meadow green'), RULES.rankOf('mountain all')];
    // Patches of a few cells a side, so transitions run between them.
    const patchSide = 5;
    const patchColumns = Math.ceil(width / patchSide);
    const [lowest, heights] = [20, 60];
    /** How many cells and nodes take a shade exception, a hand pick, a road or a roughness exception. */
    const marks = 4000;
    const open = () => {
      const below = randomBelow(11);
      const patch = Array.from({ length: patchColumns * Math.ceil(height / patchSide) }, () =>
        below(kinds.length),
      );
      const cells = Array.from({ length: width * height }, (_, cell) => {
        const [column, row] = [cell % width, Math.floor(cell / width)];
        const at = Math.floor(row / patchSide) * patchColumns + Math.floor(column / patchSide);
        return kinds[patch[at] ?? 0] ?? MUD;
      });
      const elevation = Array.from({ length: width * height }, () => lowest + below(heights));
      const opened = openGround({ ...bakedGround(RULES, width, height, cells), elevation });
      // The rule's overlays everywhere, then roads, exceptions and hand picks over them.
      const { terrain } = opened;
      const ground = { names: terrain.names.patterns, a: terrain.lanes.groundA, b: terrain.lanes.groundB };
      const ruled = ruledTransitions(width, height, ground, RULES.transitions);
      const edit = opened.model.editTerrain(null);
      const record = ruled.names.map((name) => edit.nameIndex('transitions', name));
      const [over, under] = ruled.layers;
      const lanes = [
        ['transitionsA1', over.a],
        ['transitionsB1', over.b],
        ['transitionsA2', under.a],
        ['transitionsB2', under.b],
      ] as const;
      for (const [lane, values] of lanes)
        values.forEach((value, cell) => {
          const ref = transitionRef(value);
          if (ref !== undefined) edit.set(lane, cell, overlayValue(record[ref.record] ?? 0, ref.pair));
        });
      const nodeWidth = width * HALF_CELLS_PER_CELL;
      for (let at = 0; at < marks; at++) {
        const cell = below(width * height);
        if (at % 4 === 0) edit.set('shade', cell, lowest + below(heights));
        if (at % 4 === 1) edit.set('picks', cell, IN_SET);
        const node = below(nodeWidth * height * HALF_CELLS_PER_CELL);
        if (at % 2 === 0) edit.set('roads', node, IN_SET);
        else edit.set('roughness', node, below(kinds.length));
      }
      edit.finish({ name: NAME, stage: 'terrain' });
      return opened;
    };
    /** `fill` over `box` as the one stamp of a stroke, the path a fill of one band takes. */
    const oneStamp = (
      model: MapModel,
      terrain: EditorTerrain,
      box: CellBox,
      material: string,
      from: string | null,
      options: typeof PROTECTED,
    ) => {
      const cells: number[] = [];
      for (let row = box.minRow; row <= box.maxRow; row++)
        for (let column = box.minCol; column <= box.maxCol; column++) {
          const cell = row * width + column;
          if (from === null || terrain.names.materials[terrain.lanes.materials[cell] ?? 0] === from)
            cells.push(cell);
        }
      const stroke = beginStroke(model, createHistory(), null, { name: NAME, stage: 'terrain' }, (edit) => {
        const upkeep = terrainUpkeep(terrain, edit, RULES, options);
        const ground = groundStroke(terrain, edit, RULES, upkeep, { material, spread: false });
        return { write: (stamp: readonly number[]) => ground.paint(stamp), upkeep };
      });
      stroke.stamp(cells);
      stroke.end();
    };
    const box = { minCol: 3, maxCol: width - 7, minRow: 2, maxRow: height - 1 };
    for (const options of [PROTECTED, { protectHandPicked: false }]) {
      for (const filling of [
        { kind: 'ground', material: 'meadow green' },
        { kind: 'replace', from: 'mud 2x2', to: 'water shallow' },
      ] as const) {
        const banded = open();
        const run = beginFill(banded.model, createHistory(), null, RULES, box, filling, options, NAME);
        if ('refused' in run) throw new Error(run.refused);
        expect(run.bands).toBe(3);
        run.end();
        const plain = open();
        const material = filling.kind === 'ground' ? filling.material : filling.to;
        oneStamp(
          plain.model,
          plain.terrain,
          box,
          material,
          filling.kind === 'replace' ? filling.from : null,
          options,
        );
        expect(snapshot(banded.terrain)).toEqual(snapshot(plain.terrain));
      }
    }
  });

  it('replaces a ground a forged dictionary names twice wherever either index stands', () => {
    const { model, terrain } = openGround({
      ...bakedGround(RULES, SIDE, SIDE, new Array<number>(SIDE * SIDE).fill(MUD)),
      materials: [...RULES.materials.map(({ name }) => name), 'mud 2x2'],
      cells: Array.from({ length: SIDE * SIDE }, (_, cell) =>
        cell % 2 === 0 ? MUD : RULES.materials.length,
      ),
    });
    const replace = { kind: 'replace', from: 'mud 2x2', to: 'plaster 1x1' } as const;
    expect(groundCounts(terrain, null).get('mud 2x2')).toBe(SIDE * SIDE);
    expect(fillCount(terrain, null, replace)).toBe(SIDE * SIDE);
    fill(model, replace, null);
    expect(materialNames(terrain).every((name) => name === 'plaster 1x1')).toBe(true);
  });

  it('writes the sub-map it is given and leaves the main map as it was', () => {
    const { model, terrain } = patchwork();
    const history = createHistory();
    const added = addSubMap(
      model,
      history,
      { size: { width: MAP_SIDE.least, height: MAP_SIDE.least }, ground: 'mud 2x2', title: 'pod' },
      RULES,
    );
    if ('refused' in added) throw new Error(added.refused);
    const main = snapshot(terrain);
    const run = beginFill(
      model,
      history,
      added.subMap,
      RULES,
      BOX,
      { kind: 'height', height: 140 },
      PROTECTED,
      NAME,
    );
    if ('refused' in run) throw new Error(run.refused);
    run.end();
    const sub = scopeOf(model, added.subMap).terrain;
    const raised = Array.from(sub.lanes.elevation).flatMap((height, cell) => (height === 140 ? [cell] : []));
    const inSub = (cell: number): boolean => {
      const [column, row] = [cell % sub.width, Math.floor(cell / sub.width)];
      return column >= BOX.minCol && column <= BOX.maxCol && row >= BOX.minRow && row <= BOX.maxRow;
    };
    expect(raised).toEqual(Array.from(sub.lanes.elevation.keys()).filter(inSub));
    expect(snapshot(terrain)).toEqual(main);
    history.undo();
    expect(Array.from(sub.lanes.elevation).includes(140)).toBe(false);
  });

  it('counts the units inside that need land and stand where a fill lays water or void', () => {
    const { terrain } = patchwork();
    const materials = materialNames(terrain);
    const nodeOf = (cell: number) => ({
      hx: 2 * (cell % SIDE) + (Math.floor(cell / SIDE) & 1),
      hy: 2 * Math.floor(cell / SIDE),
    });
    const cells = (want: (cell: number) => boolean) =>
      materials.flatMap((_, cell) => (want(cell) ? [cell] : []));
    const [first, second] = cells((cell) => inBox(cell) && materials[cell] === 'mud 2x2');
    const [wet] = cells((cell) => inBox(cell) && materials[cell] === 'water shallow');
    const [outside] = cells((cell) => !inBox(cell) && materials[cell] === 'mud 2x2');
    if (first === undefined || second === undefined || wet === undefined || outside === undefined)
      throw new Error('the patchwork lacks the cells the test stands units on');
    const person = { kind: 'person', seat: 0, profession: 'carrier' } as const;
    // Two people on mud inside, one in the water inside and one on mud outside; a ship inside.
    const units = [
      { id: 'u1', ...person, ...nodeOf(first) },
      { id: 'u2', ...person, ...nodeOf(second) },
      { id: 'u3', ...person, ...nodeOf(wet) },
      { id: 'u4', ...person, ...nodeOf(outside) },
      { id: 'u5', kind: 'vehicle', seat: 0, vehicleType: 'ship', ...nodeOf(first) },
    ];
    const scope = {
      terrain,
      script: playersScript({ seats: [seatRow(0, 'blue', { control: 'human' })], units }),
    };
    const stranded = (fill: SelectionFill) => strandedUnits(scope, RULES, BOX, fill);
    expect(stranded({ kind: 'ground', material: 'water shallow' })).toBe(2);
    expect(stranded({ kind: 'ground', material: 'misc' })).toBe(2);
    expect(stranded({ kind: 'replace', from: 'mud 2x2', to: 'misc' })).toBe(2);
    expect(stranded({ kind: 'replace', from: 'plaster 1x1', to: 'misc' })).toBe(0);
    expect(stranded({ kind: 'ground', material: 'meadow green' })).toBe(0);
    expect(stranded({ kind: 'height', height: 0 })).toBe(0);
  });

  it('refuses a fill that changes nothing, and leaves no step', () => {
    const { model, terrain } = patchwork();
    fill(model, { kind: 'height', height: 140 });
    const { history, refused } = fill(model, { kind: 'height', height: 140 });
    expect(refused).toBe('nothing');
    expect(history.nextUndo).toBeNull();
    expect(fillRefusal(terrain, RULES, BOX, { kind: 'replace', from: 'mud 2x2', to: 'mud 2x2' })).toBe(
      'nothing',
    );
    expect(fillRefusal(terrain, RULES, BOX, { kind: 'replace', from: 'lava 1x1', to: 'mud 2x2' })).toBe(
      'nothing',
    );
  });

  it('refuses a ground the full material dictionary does not hold, and leaves no step', () => {
    const fillers = Array.from({ length: MOST_NAMES.materials - 1 }, (_, at) => `filler ${at}`);
    const { model, terrain } = openGround({
      ...bakedGround(RULES, SIDE, SIDE, new Array<number>(SIDE * SIDE).fill(0)),
      materials: ['meadow green', ...fillers],
    });
    const before = snapshot(terrain);
    const { history, refused } = fill(model, { kind: 'ground', material: 'mud 2x2' });
    expect(refused).toBe('names');
    expect(history.nextUndo).toBeNull();
    expect(snapshot(terrain)).toEqual(before);
  });
});
