import type { CatalogueText } from '@open-northland/editor/model';
import {
  BRUSH_SIZE,
  type Brush,
  type BrushShape,
  type BrushTool,
  type GroundRules,
  HEIGHT_RANGE,
  NO_TINT,
  NOISE_PATTERNS,
  ROAD_WIDTH,
  type RoadMode,
  type Strength,
} from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { BrushToolId, ToolId } from './tools.js';

/** The tool and its options, kept while the editor is open (UI.md "Stored in the map or only in the
 *  session"). */
export interface TerrainOptions {
  readonly tool: ToolId;
  /** The material „Podłoże” paints. */
  readonly ground: string;
  /** The material „Woda” paints. */
  readonly water: string;
  readonly size: number;
  readonly shape: BrushShape;
  readonly strength: Strength;
  /** The pattern of the bumps „Nierówności” makes. */
  readonly pattern: number;
  /** The height „Ustaw wysokość” sets. */
  readonly height: number;
  readonly protect: boolean;
  /** The entry of the colour table „Barwa” paints, and „Tylko ląd”. */
  readonly tint: number;
  readonly landOnly: boolean;
  /** Whether „Droga” lays the road or lifts it, and its width in nodes. */
  readonly road: RoadMode;
  readonly roadWidth: number;
}

/** The materials a tool offers, in the content's order. */
export function materialsOf(rules: GroundRules, tool: 'ground' | 'water'): readonly string[] {
  return rules.materials.filter((material) => material.tool === tool).map((material) => material.name);
}

/** The options the stage opens with: the pointer, „Podłoże” with `ground`, the palette's first, and the
 *  first water the content offers. */
export function openingOptions(rules: GroundRules, ground: string): TerrainOptions {
  return {
    tool: 'pointer',
    ground,
    water: materialsOf(rules, 'water')[0] ?? '',
    size: BRUSH_SIZE.initial,
    shape: 'circle',
    strength: 1,
    pattern: NOISE_PATTERNS.initial,
    height: HEIGHT_RANGE.initial,
    protect: true,
    tint: NO_TINT,
    landOnly: false,
    road: 'lay',
    roadWidth: ROAD_WIDTH.initial,
  };
}

/** The options a step of `[` or `]` from `options` gives: the road's width under „Droga”, else the
 *  brush's size, inside its range. */
export function steppedSize(options: TerrainOptions, direction: 1 | -1): Partial<TerrainOptions> {
  if (options.tool === 'road') {
    const width = options.roadWidth + direction;
    return { roadWidth: Math.min(ROAD_WIDTH.most, Math.max(ROAD_WIDTH.least, width)) };
  }
  const size = options.size + direction * BRUSH_SIZE.step;
  return { size: Math.min(BRUSH_SIZE.most, Math.max(BRUSH_SIZE.least, size)) };
}

/** The pattern „Inny wzór” takes after `pattern`: the next one, the first after the last. */
export function nextPattern(pattern: number): number {
  return pattern >= NOISE_PATTERNS.most ? NOISE_PATTERNS.least : pattern + 1;
}

export function brushOf({ size, shape }: TerrainOptions): Brush {
  return { size, shape };
}

/** What the brush does at each stamp under `options`, whose tool is `tool`. */
export function brushToolOf(options: TerrainOptions, tool: BrushToolId): BrushTool {
  switch (tool) {
    case 'ground':
      return { kind: 'ground', material: options.ground };
    case 'water':
      return { kind: 'water', material: options.water };
    case 'tint':
      return { kind: 'tint', entry: options.tint, landOnly: options.landOnly };
    case 'level':
      return { kind: 'level', height: options.height };
    case 'noise':
      return { kind: 'noise', strength: options.strength, pattern: options.pattern };
    default:
      return { kind: tool, strength: options.strength };
  }
}

/** A ground's name in the editor's words; a material the words lack keeps the content's name. */
export function groundName(words: EditorMessages['terrain'], material: string): string {
  const names: Readonly<Record<string, string>> = words.grounds;
  return names[material] ?? material;
}

/** The name of the undo step a stroke of `tool` under `options` leaves (UI.md "Undo"). */
export function strokeName(
  options: TerrainOptions,
  tool: BrushToolId | 'road',
  words: EditorMessages['terrain'],
): CatalogueText {
  switch (tool) {
    case 'ground':
      return { key: 'terrain.steps.ground', params: { ground: groundName(words, options.ground) } };
    case 'water':
      return { key: 'terrain.steps.water', params: { water: groundName(words, options.water) } };
    case 'tint':
      return options.tint === NO_TINT
        ? { key: 'terrain.steps.untint', params: {} }
        : { key: 'terrain.steps.tint', params: { entry: options.tint } };
    case 'road':
      return { key: options.road === 'lay' ? 'terrain.steps.road' : 'terrain.steps.roadRemoved', params: {} };
    case 'level':
      return { key: 'terrain.steps.level', params: { height: options.height } };
    case 'noise':
      return { key: 'terrain.steps.noise', params: { pattern: options.pattern } };
    default:
      return { key: `terrain.steps.${tool}`, params: {} };
  }
}
