import type { History } from '../history/index.js';
import type { CatalogueText, MapModel, TerrainEdit } from '../model/index.js';
import type { BrushStamp } from './brush.js';
import type { GroundRules } from './ground-rules.js';
import { groundStroke } from './ground-stroke.js';
import { type HeightTool, heightStroke } from './height-stroke.js';
import { terrainUpkeep } from './terrain-upkeep.js';

/** What a brush does at each stamp: „Podłoże” and „Woda” with their material, or a height tool. */
export type BrushTool =
  | { readonly kind: 'ground'; readonly material: string }
  | { readonly kind: 'water'; readonly material: string }
  | HeightTool;

export interface BrushStrokeOptions {
  /** „Chroń ręcznie poprawione pola” as it stands when the stroke begins. */
  readonly protectHandPicked: boolean;
}

/** One stroke of a brush on the main map: one terrain edit and one undo step. */
export interface BrushStroke {
  /** Writes one stamp and tells the model's listeners what it changed. */
  stamp(stamp: BrushStamp): void;
  /** Ends the stroke, which leaves one undo step, or none when it changed nothing. */
  end(): void;
  /** Ends the stroke and takes back everything it wrote: the map is as before it, and no step is left. */
  cancel(): void;
}

/**
 * Begins a stroke of `tool` on the main map of `model`, as the step `name` of `history`. „Woda”
 * writes its material on the covered vertices as „Podłoże” does and levels them to the height the
 * vertex under the brush's centre had when the stroke began, so water lies flat at the level of the
 * place. Throws what the tool refuses, a material the content lacks among it, and then leaves no
 * step open.
 */
export function beginBrushStroke(
  model: MapModel,
  history: History,
  rules: GroundRules,
  tool: BrushTool,
  options: BrushStrokeOptions,
  name: CatalogueText,
): BrushStroke {
  const { terrain } = model.main;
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
        const change = edit?.finish({ name, stage: 'terrain' }) ?? null;
        if (change !== null && keep) history.record(change);
        else change?.revert();
      }
    } finally {
      history.end();
    }
  };
  try {
    const open = model.editTerrain(null);
    edit = open;
    const upkeep = terrainUpkeep(terrain, open, rules, options);
    const { elevation } = terrain.lanes;
    let write: (stamp: BrushStamp) => void;
    if (tool.kind === 'ground' || tool.kind === 'water') {
      const ground = groundStroke(terrain, open, rules, upkeep, { material: tool.material, spread: true });
      const floods = tool.kind === 'water';
      /** The height the water lies at, read under the first stamp's centre before it writes. */
      let level: number | null = null;
      write = (stamp) => {
        level ??= elevation[stamp.cells[0] ?? 0] ?? 0;
        ground.paint(stamp.cells);
        if (!floods) return;
        let changed = false;
        for (const cell of stamp.cells) {
          if (elevation[cell] === level) continue;
          open.set('elevation', cell, level);
          changed = true;
        }
        if (changed) upkeep.elevationChanged(stamp.box);
      };
    } else {
      const heights = heightStroke(terrain, open, upkeep, tool);
      write = (stamp) => heights.stamp(stamp);
    }
    return {
      stamp(stamp) {
        if (ended) throw new Error('brush stroke: stamped after its end');
        write(stamp);
        open.flush();
      },
      end: () => finish(() => upkeep.settle(), true),
      cancel: () => finish(() => {}, false),
    };
  } catch (error) {
    finish(() => {}, false);
    throw error;
  }
}
