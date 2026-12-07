import type { SubMapId } from '@open-northland/data';
import type { History } from '../history/index.js';
import {
  type CatalogueText,
  type EditStep,
  type MapModel,
  scopeOf,
  type TerrainEdit,
} from '../model/index.js';
import type { BrushStamp } from './brush.js';
import { groundFits } from './dictionary-room.js';
import type { GroundRules } from './ground-rules.js';
import { groundStroke } from './ground-stroke.js';
import { cappedHeight, type HeightTool, heightStroke } from './height-stroke.js';
import { type TerrainUpkeep, terrainUpkeep } from './terrain-upkeep.js';
import { type TintTool, tintStroke } from './tint-stroke.js';

/** What a brush does at each stamp: „Podłoże” and „Woda” with their material, a height tool, or
 *  „Barwa” with its colour. */
export type BrushTool =
  | { readonly kind: 'ground'; readonly material: string }
  | { readonly kind: 'water'; readonly material: string }
  | HeightTool
  | TintTool;

export interface BrushStrokeOptions {
  /** „Chroń ręcznie poprawione pola” as it stands when the stroke begins. */
  readonly protectHandPicked: boolean;
}

/** One stroke of a tool on the main map, of stamps of `Stamp`: one terrain edit and one undo step. */
export interface Stroke<Stamp> {
  /** Writes one stamp and tells the model's listeners what it changed. */
  stamp(stamp: Stamp): void;
  /** Ends the stroke, which leaves one undo step, or none when it changed nothing. */
  end(): void;
  /** Ends the stroke and takes back everything it wrote: the map is as before it, and no step is left. */
  cancel(): void;
}

export type BrushStroke = Stroke<BrushStamp>;

/** What a stroke writes through its edit: each stamp, and what follows from them once, before the edit
 *  finishes; a stroke of lanes nothing is derived from has no upkeep. */
interface StrokeWrites<Stamp> {
  write(stamp: Stamp): void;
  readonly upkeep: TerrainUpkeep | null;
}

/**
 * Begins a stroke on the main map or sub-map `subMap` of `model`, as the step `step` of `history`: `open`
 * makes its writes over the stroke's one terrain edit. Throws what `open` refuses, and then leaves no step
 * open.
 */
export function beginStroke<Stamp>(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  step: EditStep,
  open: (edit: TerrainEdit) => StrokeWrites<Stamp>,
): Stroke<Stamp> {
  const { name } = step;
  history.begin(name);
  let ended = false;
  let edit: TerrainEdit | null = null;
  const finish = (settle: () => void, keep: boolean): void => {
    if (ended) return;
    ended = true;
    try {
      try {
        if (keep) settle();
      } finally {
        const change = edit?.finish(step) ?? null;
        if (change !== null && keep) history.record(change);
        else change?.revert();
      }
    } finally {
      history.end();
    }
  };
  try {
    const opened = model.editTerrain(subMap);
    edit = opened;
    const { write, upkeep } = open(opened);
    return {
      stamp(stamp) {
        if (ended) throw new Error('stroke: stamped after its end');
        write(stamp);
        opened.flush();
      },
      end: () => finish(() => upkeep?.settle(), true),
      cancel: () => finish(() => {}, false),
    };
  } catch (error) {
    finish(() => {}, false);
    throw error;
  }
}

/**
 * Begins a stroke of `tool` on the main map or sub-map `subMap` of `model`, as the step `name` of `history`.
 * „Woda” writes its material on the covered vertices as „Podłoże” does and levels those that were not water
 * before the stroke to the height the vertex under the brush's centre had when it began, so new water lies
 * flat at the level of the place and a sea keeps its floor. Throws what the tool refuses, before it writes
 * anything: a material the content lacks, or one whose names the terrain's dictionaries have no room for
 * (`groundFits`); then it leaves no step open.
 */
export function beginBrushStroke(
  model: MapModel,
  history: History,
  subMap: SubMapId | null,
  rules: GroundRules,
  tool: BrushTool,
  options: BrushStrokeOptions,
  name: CatalogueText,
): BrushStroke {
  const { terrain } = scopeOf(model, subMap);
  // A dictionary that fills in the middle of a stamp would leave its triangles half baked.
  if ((tool.kind === 'ground' || tool.kind === 'water') && !groundFits(terrain, rules, tool.material))
    throw new RangeError(`brush stroke: the dictionaries have no room for ${tool.material}`);
  return beginStroke(model, history, subMap, { name, stage: 'terrain' }, (open) => {
    const upkeep = terrainUpkeep(terrain, open, rules, options);
    const { elevation } = terrain.lanes;
    const wasWater = (cell: number): boolean =>
      rules.isWater(terrain.names.materials[open.before('materials', cell)] ?? '');
    if (tool.kind === 'tint') {
      const tints = tintStroke(terrain, open, rules.grounds, tool);
      return { write: (stamp) => tints.stamp(stamp), upkeep };
    }
    if (tool.kind !== 'ground' && tool.kind !== 'water') {
      const heights = heightStroke(terrain, open, upkeep, tool);
      return { write: (stamp) => heights.stamp(stamp), upkeep };
    }
    const ground = groundStroke(terrain, open, rules, upkeep, { material: tool.material, spread: true });
    const floods = tool.kind === 'water';
    /** The height the water lies at, read under the first stamp's centre before it writes. */
    let level: number | null = null;
    const write = (stamp: BrushStamp): void => {
      level ??= elevation[stamp.cells[0] ?? 0] ?? 0;
      ground.paint(stamp.cells);
      if (!floods) return;
      let changed = false;
      for (const cell of stamp.cells) {
        const now = elevation[cell] ?? 0;
        const to = wasWater(cell) ? now : cappedHeight(now, level);
        if (to === now) continue;
        open.set('elevation', cell, to);
        changed = true;
      }
      if (changed) upkeep.elevationChanged(stamp.box);
    };
    return { write, upkeep };
  });
}
