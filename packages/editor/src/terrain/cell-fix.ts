import { BRIGHTNESS_NEUTRAL, SHADE_MAX, type SubMapId } from '@open-northland/data';
import {
  NO_OVERLAY,
  overlayValue,
  shadeRule,
  TRANSITION_VARIANTS,
  transitionRef,
} from '@open-northland/map-format';
import { growBox } from '@open-northland/render/data';
import type { History } from '../history/index.js';
import {
  type CatalogueText,
  type CellLane,
  type EditorTerrain,
  IN_SET,
  type MapModel,
  NO_SHADE_EXCEPTION,
  OUT_OF_SET,
  scopeOf,
  type TerrainEdit,
} from '../model/index.js';
import { beginStroke, type Stroke } from './brush-stroke.js';
import type { GroundRules } from './ground-rules.js';
import { terrainUpkeep } from './terrain-upkeep.js';
import { transitionBake } from './transition-bake.js';
import {
  BARE_LAYER,
  OVERLAY_REACH,
  pairOfCorners,
  ruledCorners,
  ruledKind,
  ruledLayers,
  TRIANGLES,
  triangleKinds,
} from './transition-rule.js';

/** A cell's place on the map. */
export interface Cell {
  readonly column: number;
  readonly row: number;
}

/** One overlay of a transition record: the record by its name, and the pair, which says the corners it
 *  covers. */
export interface TransitionVariant {
  readonly record: string;
  readonly pair: number;
}

/** A cell's overlays, in the order A1, B1, A2, B2, each a variant or null where it draws none, and
 *  whether the cell is in `picks`: what „Teraz” puts back. */
export interface CellLook {
  readonly layers: readonly (TransitionVariant | null)[];
  readonly picked: boolean;
}

/** One cell as „Popraw pole” offers it (MAP-FORMAT.md "Terrain document"). */
export interface CellFix extends CellLook {
  /**
   * What layer 1 of both triangles may take: the six pairs of each record of the ground kind that
   * lies over the cell, record by record. The kind is the one the transition rule lays in layer 1 as
   * the ground stands, or where it lays none, the one the cell holds there; no variant where neither
   * names a kind with records.
   */
  readonly variants: readonly TransitionVariant[];
  /** The variant layer 1 of both triangles holds, or null where they hold none of them alike. */
  readonly held: TransitionVariant | null;
  /** The shade the cell is drawn with, and whether it is an exception to the shading rule's. */
  readonly shade: number;
  readonly shadeSet: boolean;
  /** Whether the cell is as „Przywróć dobór automatyczny” leaves it: out of `picks`, without a
   *  `shade` exception and with the rule's overlays in every layer. */
  readonly automatic: boolean;
}

/** The shades „Cień zbocza” sets: the format's brightness (MAP-FORMAT.md `shade`), `flat` on level
 *  ground. */
export const SHADE_RANGE = { least: 0, most: SHADE_MAX, flat: BRIGHTNESS_NEUTRAL } as const;

/** Each layer of a cell, in the order the rule gives them. */
const CELL_LAYERS = [
  { lane: 'transitionsA1', triangle: 'a', layer: 0 },
  { lane: 'transitionsB1', triangle: 'b', layer: 0 },
  { lane: 'transitionsA2', triangle: 'a', layer: 1 },
  { lane: 'transitionsB2', triangle: 'b', layer: 1 },
] as const satisfies readonly {
  readonly lane: CellLane;
  readonly triangle: 'a' | 'b';
  readonly layer: number;
}[];
const FIRST_LAYERS = CELL_LAYERS.slice(0, TRIANGLES);

const sameVariant = (a: TransitionVariant | null, b: TransitionVariant | null): boolean =>
  a !== null && b !== null && a.record === b.record && a.pair === b.pair;

/** Whether two cells hold the same overlays in every layer, `picks` aside. */
export function sameLayers(a: CellLook, b: CellLook): boolean {
  return CELL_LAYERS.every((_, slot) => {
    const left = a.layers[slot] ?? null;
    const right = b.layers[slot] ?? null;
    return left === null ? right === null : sameVariant(left, right);
  });
}

/** The variant a lane value draws, by the terrain's dictionary; null for none. */
function heldVariant(terrain: EditorTerrain, value: number): TransitionVariant | null {
  const ref = transitionRef(value);
  const record = ref === undefined ? undefined : terrain.names.transitions[ref.record];
  return ref === undefined || record === undefined ? null : { record, pair: ref.pair };
}

/** What the transition rule lays in each layer of the cell as the ground stands, in the order of
 *  {@link CELL_LAYERS}: a kind and the variant of it, or null. */
function ruledAt(
  terrain: EditorTerrain,
  rules: GroundRules,
  { column, row }: Cell,
): readonly ({ readonly kind: number; readonly variant: TransitionVariant } | null)[] {
  const { width, height, names, lanes } = terrain;
  const { transitions } = rules;
  const box = { minCol: column, maxCol: column, minRow: row, maxRow: row };
  const kindOf = (lane: Uint16Array) => (cell: number) =>
    transitions.kindOf(names.patterns[lane[cell] ?? 0] ?? '');
  const around = growBox(box, OVERLAY_REACH, width, height);
  const kinds = triangleKinds(width, around, kindOf(lanes.groundA), kindOf(lanes.groundB));
  const ruled = ruledLayers(width, height, kinds, box, transitions.drawn);
  return CELL_LAYERS.map(({ triangle, layer }, slot) => {
    const answer = ruled[slot] ?? BARE_LAYER;
    if (answer === BARE_LAYER) return null;
    const kind = ruledKind(answer);
    const record = transitions.recordAt(kind, column, row, triangle, layer);
    return { kind, variant: { record, pair: pairOfCorners(triangle, ruledCorners(answer)) } };
  });
}

/** One cell of `terrain` as „Popraw pole” shows it under `rules`. Throws a RangeError for a cell off
 *  the map. */
export function cellFixAt(terrain: EditorTerrain, rules: GroundRules, cell: Cell): CellFix {
  assertOnMap(terrain, cell);
  const { width, lanes } = terrain;
  const { transitions } = rules;
  const index = cell.row * width + cell.column;
  const ruled = ruledAt(terrain, rules, cell);
  const held = CELL_LAYERS.map(({ lane }) => heldVariant(terrain, lanes[lane][index] ?? 0));
  const kinds = [
    ...ruled.slice(0, TRIANGLES).map((answer) => answer?.kind),
    ...held
      .slice(0, TRIANGLES)
      .map((variant) => (variant === null ? undefined : transitions.kindOfRecord(variant.record))),
  ];
  const kind = kinds.find((known) => known !== undefined && transitions.recordsOf(known).length > 0);
  const records = kind === undefined ? [] : transitions.recordsOf(kind);
  const variants = records.flatMap((record) =>
    Array.from({ length: TRANSITION_VARIANTS }, (_, pair) => ({ record, pair })),
  );
  const [heldA = null, heldB = null] = held;
  const shadeException = lanes.shade[index] ?? NO_SHADE_EXCEPTION;
  const shadeSet = shadeException !== NO_SHADE_EXCEPTION;
  const shade = shadeSet ? shadeException : shadeAtCell(terrain, rules, cell);
  const picked = lanes.picks[index] === IN_SET;
  const ruledEverywhere = sameLayers(
    { layers: held, picked },
    { layers: ruled.map((answer) => answer?.variant ?? null), picked },
  );
  return {
    variants,
    layers: held,
    held: sameVariant(heldA, heldB)
      ? (variants.find((variant) => sameVariant(variant, heldA)) ?? null)
      : null,
    picked,
    shade,
    shadeSet,
    automatic: !picked && !shadeSet && ruledEverywhere,
  };
}

/** The shade the shading rule gives the cell. */
function shadeAtCell(terrain: EditorTerrain, rules: GroundRules, { column, row }: Cell): number {
  const { width, height, names, lanes } = terrain;
  const ground = { names: names.patterns, a: lanes.groundA, b: lanes.groundB };
  return shadeRule({ width, height, elevation: lanes.elevation, ground }, rules.grounds)(column, row);
}

/** Throws a RangeError for a cell off `terrain`. */
function assertOnMap({ width, height }: EditorTerrain, { column, row }: Cell): void {
  if (
    !Number.isInteger(column) ||
    !Number.isInteger(row) ||
    column < 0 ||
    row < 0 ||
    column >= width ||
    row >= height
  )
    throw new RangeError(`cell fix: cell (${column}, ${row}) lies off the map`);
}

/**
 * Writes `variant` into layer 1 of both triangles of the cell of the main map or sub-map `subMap` of `model`
 * and puts the cell in `picks`, as one undo step `name` of `history`, none where the cell holds it already;
 * it leaves layer 2 as it is. Throws a RangeError for a cell off the map or a variant {@link cellFixAt} does
 * not offer there.
 */
export function pickTransition(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  cell: Cell,
  variant: TransitionVariant,
  name: CatalogueText,
): void {
  const { terrain } = scopeOf(model, subMap);
  if (!cellFixAt(terrain, rules, cell).variants.some((offered) => sameVariant(offered, variant)))
    throw new RangeError(`cell fix: ${variant.record} ${variant.pair} is no variant of the cell`);
  const index = cell.row * terrain.width + cell.column;
  writeOnce(model, history, subMap, rules, name, (edit) => {
    const value = overlayValue(edit.nameIndex('transitions', variant.record), variant.pair);
    for (const { lane } of FIRST_LAYERS)
      if (terrain.lanes[lane][index] !== value) edit.set(lane, index, value);
    if (terrain.lanes.picks[index] !== IN_SET) edit.set('picks', index, IN_SET);
  });
}

/**
 * Begins „Cień zbocza” on the cell of the main map or sub-map `subMap` of `model`, as the step `name` of
 * `history`: each stamp gives the cell a shade, so a slider's run is one undo step. A shade the shading rule
 * gives the cell leaves no exception. Throws a RangeError for a cell off the map, and a stamp throws one for
 * a shade outside {@link SHADE_RANGE}.
 */
export function beginShadeStroke(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  cell: Cell,
  name: CatalogueText,
): Stroke<number> {
  const { terrain } = scopeOf(model, subMap);
  assertOnMap(terrain, cell);
  const index = cell.row * terrain.width + cell.column;
  // The stroke changes no height or ground, so the rule's answer holds through it.
  const ruled = shadeAtCell(terrain, rules, cell);
  return beginStroke<number>(model, history, subMap, { name, stage: 'terrain' }, (edit) => ({
    upkeep: terrainUpkeep(terrain, edit, rules, { protectHandPicked: true }),
    write(shade) {
      if (!Number.isInteger(shade) || shade < SHADE_RANGE.least || shade > SHADE_RANGE.most)
        throw new RangeError(`cell fix: no shade ${shade}`);
      const value = shade === ruled ? NO_SHADE_EXCEPTION : shade;
      if (terrain.lanes.shade[index] !== value) edit.set('shade', index, value);
    },
  }));
}

/**
 * „Przywróć dobór automatyczny”: takes the cell of the main map or sub-map `subMap` of `model` out of
 * `picks`, drops its `shade` exception and gives it the transition rule's overlays in every layer, as one
 * undo step `name` of `history`, none where the cell is {@link CellFix.automatic} already. Throws a
 * RangeError for a cell off the map.
 */
export function restoreAutomatic(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  cell: Cell,
  name: CatalogueText,
): void {
  const { terrain } = scopeOf(model, subMap);
  assertOnMap(terrain, cell);
  const index = cell.row * terrain.width + cell.column;
  writeOnce(model, history, subMap, rules, name, (edit) => {
    if (terrain.lanes.picks[index] !== OUT_OF_SET) edit.set('picks', index, OUT_OF_SET);
    if (terrain.lanes.shade[index] !== NO_SHADE_EXCEPTION) edit.set('shade', index, NO_SHADE_EXCEPTION);
    transitionBake(terrain, edit, rules.transitions).reset({
      minCol: cell.column,
      maxCol: cell.column,
      minRow: cell.row,
      maxRow: cell.row,
    });
  });
}

/**
 * „Teraz”: gives the cell of the main map or sub-map `subMap` of `model` the overlays and the place in
 * `picks` of `look`, as one undo step `name` of `history`, none where it holds them already; its shade stays.
 * Throws a RangeError for a cell off the map or a look of other than four layers.
 */
export function restoreLook(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  cell: Cell,
  look: CellLook,
  name: CatalogueText,
): void {
  const { terrain } = scopeOf(model, subMap);
  assertOnMap(terrain, cell);
  if (look.layers.length !== CELL_LAYERS.length)
    throw new RangeError(`cell fix: a look of ${look.layers.length} layers`);
  const index = cell.row * terrain.width + cell.column;
  writeOnce(model, history, subMap, rules, name, (edit) => {
    for (const [slot, { lane }] of CELL_LAYERS.entries()) {
      const variant = look.layers[slot] ?? null;
      const value =
        variant === null
          ? NO_OVERLAY
          : overlayValue(edit.nameIndex('transitions', variant.record), variant.pair);
      if (terrain.lanes[lane][index] !== value) edit.set(lane, index, value);
    }
    const picks = look.picked ? IN_SET : OUT_OF_SET;
    if (terrain.lanes.picks[index] !== picks) edit.set('picks', index, picks);
  });
}

/** One write of the main map or sub-map `subMap` of `model` as the step `name`, which a write that changed
 *  nothing leaves out of `history`. */
function writeOnce(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  name: CatalogueText,
  write: (edit: TerrainEdit) => void,
): void {
  const { terrain } = scopeOf(model, subMap);
  const stroke = beginStroke<null>(model, history, subMap, { name, stage: 'terrain' }, (edit) => ({
    upkeep: terrainUpkeep(terrain, edit, rules, { protectHandPicked: true }),
    write: () => write(edit),
  }));
  try {
    stroke.stamp(null);
  } catch (error) {
    stroke.cancel();
    throw error;
  }
  stroke.end();
}
