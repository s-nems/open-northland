import type { SubMapId } from '@open-northland/data';
import { GROUND_LAND } from '@open-northland/data';
import type { ScriptDocument } from '@open-northland/map-format';
import type { CellBox } from '@open-northland/render/data';
import type { History } from '../history/index.js';
import {
  type CatalogueText,
  cellOfNode,
  type EditorTerrain,
  type MapModel,
  scopeOf,
  standsOnLand,
} from '../model/index.js';
import type { BrushStamp } from './brush.js';
import { type BrushStrokeOptions, beginStroke } from './brush-stroke.js';
import { groundFits } from './dictionary-room.js';
import type { GroundRules } from './ground-rules.js';
import { groundStroke } from './ground-stroke.js';
import { heightStroke } from './height-stroke.js';
import { terrainUpkeep } from './terrain-upkeep.js';

/**
 * What „Wypełnij podłożem…”, „Zamień podłoże…” and „Ustaw wysokość…” write over a selection: one material on
 * every vertex, the second material on each vertex of the first, or one height on every vertex.
 */
export type SelectionFill =
  | { readonly kind: 'ground'; readonly material: string }
  | { readonly kind: 'replace'; readonly from: string; readonly to: string }
  | { readonly kind: 'height'; readonly height: number };

/** Why a fill writes nothing: no vertex it reaches would take another value, or a terrain dictionary
 *  has no room for a name its ground may add. */
export type FillRefusal = 'nothing' | 'names';

/** The cells of `box` on the map, or every cell of the map without one; null where none lies on it. */
function areaOf(terrain: EditorTerrain, box: CellBox | null): CellBox | null {
  const { width, height } = terrain;
  if (box === null) return { minCol: 0, maxCol: width - 1, minRow: 0, maxRow: height - 1 };
  const area = {
    minCol: Math.max(0, box.minCol),
    maxCol: Math.min(width - 1, box.maxCol),
    minRow: Math.max(0, box.minRow),
    maxRow: Math.min(height - 1, box.maxRow),
  };
  return area.minCol > area.maxCol || area.minRow > area.maxRow ? null : area;
}

/** Calls `visit` with each cell of `area`, row by row. */
function forEachCell(terrain: EditorTerrain, area: CellBox, visit: (cell: number) => void): void {
  for (let row = area.minRow; row <= area.maxRow; row++) {
    const first = row * terrain.width;
    for (let cell = first + area.minCol; cell <= first + area.maxCol; cell++) visit(cell);
  }
}

/** Which vertices `fill` writes, a replace only those of its first ground, and which of them it gives
 *  another material or height than they hold. */
interface FillTest {
  reaches(cell: number): boolean;
  changes(cell: number): boolean;
}

function fillTest(terrain: EditorTerrain, fill: SelectionFill): FillTest {
  const { materials, elevation } = terrain.lanes;
  /** Whether each index of the material dictionary names `name`, which a forged map may hold twice. */
  const named = (name: string): Uint8Array =>
    Uint8Array.from(terrain.names.materials, (held) => (held === name ? 1 : 0));
  switch (fill.kind) {
    case 'ground': {
      const own = named(fill.material);
      return { reaches: () => true, changes: (cell) => own[materials[cell] ?? 0] !== 1 };
    }
    case 'replace': {
      const first = named(fill.from);
      const reaches = (cell: number): boolean => first[materials[cell] ?? 0] === 1;
      return { reaches, changes: (cell) => fill.from !== fill.to && reaches(cell) };
    }
    case 'height':
      return { reaches: () => true, changes: (cell) => elevation[cell] !== fill.height };
  }
}

/** How many vertices inside `box`, the whole map without one, hold each material, by its name. */
export function groundCounts(terrain: EditorTerrain, box: CellBox | null): ReadonlyMap<string, number> {
  const area = areaOf(terrain, box);
  const counts = new Uint32Array(terrain.names.materials.length);
  if (area !== null)
    forEachCell(terrain, area, (cell) => {
      const material = terrain.lanes.materials[cell] ?? 0;
      counts[material] = (counts[material] ?? 0) + 1;
    });
  const named = new Map<string, number>();
  for (const [index, count] of counts.entries()) {
    const name = terrain.names.materials[index];
    if (count > 0 && name !== undefined) named.set(name, (named.get(name) ?? 0) + count);
  }
  return named;
}

/** How many vertices inside `box`, the whole map without one, `fill` gives another material or
 *  height. */
export function fillCount(terrain: EditorTerrain, box: CellBox | null, fill: SelectionFill): number {
  const area = areaOf(terrain, box);
  const { changes } = fillTest(terrain, fill);
  let count = 0;
  if (area !== null)
    forEachCell(terrain, area, (cell) => {
      if (changes(cell)) count++;
    });
  return count;
}

/** Whether the material `name` lies as land, as its first pattern's ground says; one the content
 *  lacks lies as void. */
const isLand = (rules: GroundRules, name: string): boolean =>
  rules.grounds.groundOf(rules.patternAt(rules.rankOf(name), 0, 0)).kind === GROUND_LAND;

/**
 * How many units inside `box` of `scope`, the whole map without one, need land under them
 * (`standsOnLand`) and stand on a cell of land that `fill` gives water or void. They stay where they
 * stand, as a brush leaves them.
 */
export function strandedUnits(
  scope: { readonly terrain: EditorTerrain; readonly script: ScriptDocument },
  rules: GroundRules,
  box: CellBox | null,
  fill: SelectionFill,
): number {
  const { terrain, script } = scope;
  const area = areaOf(terrain, box);
  if (fill.kind === 'height' || area === null) return 0;
  if (isLand(rules, fill.kind === 'ground' ? fill.material : fill.to)) return 0;
  const land = terrain.names.materials.map((name) => isLand(rules, name));
  const { reaches } = fillTest(terrain, fill);
  return script.units.filter((unit) => {
    if (!standsOnLand(unit)) return false;
    const cell = cellOfNode(unit.hx, unit.hy, terrain.width);
    const column = cell % terrain.width;
    const row = (cell - column) / terrain.width;
    const inside = column >= area.minCol && column <= area.maxCol && row >= area.minRow && row <= area.maxRow;
    return inside && reaches(cell) && land[terrain.lanes.materials[cell] ?? 0] === true;
  }).length;
}

/** Why `fill` inside `box` would write nothing on `terrain`, or null when it writes. */
export function fillRefusal(
  terrain: EditorTerrain,
  rules: GroundRules,
  box: CellBox | null,
  fill: SelectionFill,
): FillRefusal | null {
  if (fillCount(terrain, box, fill) === 0) return 'nothing';
  if (fill.kind === 'height') return null;
  const material = fill.kind === 'ground' ? fill.material : fill.to;
  return groundFits(terrain, rules, material) ? null : 'names';
}

/** The most vertices one band of a fill writes. A fill is written band by band of whole rows, so a
 *  large one leaves the page time to draw between them: the view redraws each band as it lands, and
 *  smaller bands redraw the same blocks of ground more often. An editor design value. */
export const FILL_BAND_CELLS = 16_384;

/** A fill being written, band by band: one terrain edit and one undo step. */
export interface FillRun {
  /** How many bands the fill takes, at least one. */
  readonly bands: number;
  /** How many of them are written. */
  readonly written: number;
  /** Writes the next band and tells the model's listeners what it changed; whether a band is left. */
  next(): boolean;
  /** Writes the bands left and ends the fill, which leaves its undo step. */
  end(): void;
  /** Takes back every band written: the map is as before the fill, and no step is left. */
  cancel(): void;
}

/**
 * Begins writing `fill` on exactly the vertices inside `box` of the main map or sub-map `subMap` of `model`,
 * the whole map without one, as the step `name` of `history`: the brush's writes over those vertices in one
 * terrain edit, without a stamp's step to lower-ranked neighbours, so no vertex outside changes, while a
 * triangle at the edge may keep a neighbour's ground. The refusal when it would write nothing, and then no
 * step. Throws what the brush refuses: a material the content lacks, a height outside the tools' range.
 */
export function beginFill(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  box: CellBox | null,
  fill: SelectionFill,
  options: BrushStrokeOptions,
  name: CatalogueText,
): FillRun | { readonly refused: FillRefusal } {
  const { terrain } = scopeOf(model, subMap);
  const area = areaOf(terrain, box);
  const refusal = fillRefusal(terrain, rules, box, fill);
  if (refusal !== null || area === null) return { refused: refusal ?? 'nothing' };
  const { reaches } = fillTest(terrain, fill);
  const columns = area.maxCol - area.minCol + 1;
  const rowsPerBand = Math.max(1, Math.floor(FILL_BAND_CELLS / columns));
  const bands = Math.ceil((area.maxRow - area.minRow + 1) / rowsPerBand);
  const cells = new Uint32Array(rowsPerBand * columns);
  const distances = new Float32Array(cells.length);
  const stroke = beginStroke<BrushStamp>(model, history, subMap, { name, stage: 'terrain' }, (edit) => {
    const upkeep = terrainUpkeep(terrain, edit, rules, options);
    if (fill.kind === 'height') {
      const heights = heightStroke(terrain, edit, upkeep, { kind: 'level', height: fill.height });
      return { write: (stamp) => heights.stamp(stamp), upkeep };
    }
    const material = fill.kind === 'ground' ? fill.material : fill.to;
    const ground = groundStroke(terrain, edit, rules, upkeep, { material, spread: false });
    const write = (stamp: BrushStamp): void => {
      // The bands go down the map: the next one starts below this one.
      upkeep.writesFrom(stamp.box.maxRow + 1);
      ground.paint(stamp.cells);
    };
    return { write, upkeep };
  });
  let written = 0;
  const next = (): boolean => {
    if (written >= bands) return false;
    const minRow = area.minRow + written * rowsPerBand;
    const band = { ...area, minRow, maxRow: Math.min(area.maxRow, minRow + rowsPerBand - 1) };
    let count = 0;
    forEachCell(terrain, band, (cell) => {
      if (reaches(cell)) cells[count++] = cell;
    });
    written++;
    try {
      stroke.stamp({
        cells: cells.subarray(0, count),
        distances: distances.subarray(0, count),
        radius: 0,
        box: band,
      });
    } catch (error) {
      stroke.cancel();
      throw error;
    }
    return written < bands;
  };
  return {
    bands,
    get written() {
      return written;
    },
    next,
    end() {
      while (next()) {}
      stroke.end();
    },
    cancel: () => stroke.cancel(),
  };
}
