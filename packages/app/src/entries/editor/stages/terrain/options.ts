import type { CatalogueText } from '@open-northland/editor/model';
import {
  BRUSH_SIZE,
  type Brush,
  type BrushShape,
  type BrushTool,
  type GroundRules,
  HEIGHT_RANGE,
  type Strength,
} from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { BrushToolId } from './tools.js';

/** The tool and its options, kept while the editor is open (UI.md "Stored in the map or only in the
 *  session"). */
export interface TerrainOptions {
  readonly tool: BrushToolId;
  /** The material „Podłoże” paints. */
  readonly ground: string;
  /** The material „Woda” paints. */
  readonly water: string;
  readonly size: number;
  readonly shape: BrushShape;
  readonly strength: Strength;
  /** The height „Ustaw wysokość” sets. */
  readonly height: number;
  readonly protect: boolean;
}

/** The materials a tool offers, in the content's order. */
export function materialsOf(rules: GroundRules, tool: 'ground' | 'water'): readonly string[] {
  return rules.materials.filter((material) => material.tool === tool).map((material) => material.name);
}

/** The options the stage opens with: „Podłoże” with `ground`, the palette's first, and the first water
 *  the content offers. */
export function openingOptions(rules: GroundRules, ground: string): TerrainOptions {
  return {
    tool: 'ground',
    ground,
    water: materialsOf(rules, 'water')[0] ?? '',
    size: BRUSH_SIZE.initial,
    shape: 'circle',
    strength: 1,
    height: HEIGHT_RANGE.initial,
    protect: true,
  };
}

/** The brush size a step of `[` or `]` from `size` gives, inside the brush's range. */
export function steppedSize(size: number, direction: 1 | -1): number {
  return Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, size + direction * BRUSH_SIZE.step));
}

export function brushOf({ size, shape }: TerrainOptions): Brush {
  return { size, shape };
}

/** What the brush does at each stamp under `options`. */
export function brushToolOf(options: TerrainOptions): BrushTool {
  switch (options.tool) {
    case 'ground':
      return { kind: 'ground', material: options.ground };
    case 'water':
      return { kind: 'water', material: options.water };
    case 'level':
      return { kind: 'level', height: options.height };
    default:
      return { kind: options.tool, strength: options.strength };
  }
}

/** A ground's name in the editor's words; a material the words lack keeps the content's name. */
export function groundName(words: EditorMessages['terrain'], material: string): string {
  const names: Readonly<Record<string, string>> = words.grounds;
  return names[material] ?? material;
}

/** The name of the undo step a stroke under `options` leaves (UI.md "Undo"). */
export function strokeName(options: TerrainOptions, words: EditorMessages['terrain']): CatalogueText {
  switch (options.tool) {
    case 'ground':
      return { key: 'terrain.steps.ground', params: { ground: groundName(words, options.ground) } };
    case 'water':
      return { key: 'terrain.steps.water', params: { water: groundName(words, options.water) } };
    case 'level':
      return { key: 'terrain.steps.level', params: { height: options.height } };
    default:
      return { key: `terrain.steps.${options.tool}`, params: {} };
  }
}
