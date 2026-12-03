import type { CatalogueText } from '@open-northland/editor/model';
import {
  BRUSH_SIZE,
  type Brush,
  type BrushShape,
  type BrushTool,
  type GroundRules,
  HEIGHT_RANGE,
  NO_TINT,
  ROAD_WIDTH,
  type RoadMode,
  type SmoothTarget,
  type Strength,
  steppedBrushSize,
} from '@open-northland/editor/terrain';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { StrokeButton } from '../../brush/brush-input.js';
import type { BrushToolId, ToolId } from './tools.js';

/** What „Wysokość” does under the left button; the right does the other. */
export type HeightLift = 'raise' | 'lower';

/** The tool and its options, kept while the editor is open. */
export interface TerrainOptions {
  readonly tool: ToolId;
  /** The material „Podłoże” paints. */
  readonly ground: string;
  /** The material „Woda” paints. */
  readonly water: string;
  readonly size: number;
  readonly shape: BrushShape;
  readonly strength: Strength;
  readonly lift: HeightLift;
  /** What „Wygładź” moves the heights toward: „Do średniej” or „Do płaszczyzny”. */
  readonly smoothTarget: SmoothTarget;
  /** The height „Ustaw wysokość” sets. */
  readonly height: number;
  /** „Chroń ręcznie poprawione pola”: off until the author turns it on, then kept for the session. */
  readonly protect: boolean;
  /** The entry of the colour table „Barwa” paints, and „Tylko ląd”. */
  readonly tint: number;
  readonly landOnly: boolean;
  /** Whether „Droga” lays the road or lifts it, its width in nodes, and the road kind it lays by
   *  ground pattern, null for the game's own stone road. */
  readonly road: RoadMode;
  readonly roadWidth: number;
  readonly roadKind: string | null;
}

/** The materials a tool offers, in the content's order. */
export function materialsOf(rules: GroundRules, tool: 'ground' | 'water'): readonly string[] {
  return rules.materials.filter((material) => material.tool === tool).map((material) => material.name);
}

/** The options the stage opens with: the pointer, „Podłoże” with `ground`, the palette's first, and
 *  „Woda” with `water`, the first it lists. */
export function openingOptions(ground: string, water: string): TerrainOptions {
  return {
    tool: 'pointer',
    ground,
    water,
    size: BRUSH_SIZE.initial,
    shape: 'circle',
    strength: 1,
    lift: 'raise',
    smoothTarget: 'mean',
    height: HEIGHT_RANGE.initial,
    protect: false,
    tint: NO_TINT,
    landOnly: false,
    road: 'lay',
    roadWidth: ROAD_WIDTH.initial,
    roadKind: null,
  };
}

/** The options a step of `[` or `]` from `options` gives: the road's width under „Droga”, else the
 *  brush's size, inside its range. */
export function steppedSize(options: TerrainOptions, direction: 1 | -1): Partial<TerrainOptions> {
  if (options.tool === 'road') {
    const width = options.roadWidth + direction;
    return { roadWidth: Math.min(ROAD_WIDTH.most, Math.max(ROAD_WIDTH.least, width)) };
  }
  return { size: steppedBrushSize(options.size, direction) };
}

export function brushOf({ size, shape }: TerrainOptions): Brush {
  return { size, shape };
}

/** What „Wysokość” does under `button`: the right button does the opposite of the left. */
export function liftOf(options: TerrainOptions, button: StrokeButton): HeightLift {
  if (button === 'main') return options.lift;
  return options.lift === 'raise' ? 'lower' : 'raise';
}

/** What a road stroke of `button` does: the right button lifts where the left lays, and the other way. */
export function roadModeOf(options: TerrainOptions, button: StrokeButton): RoadMode {
  if (button === 'main') return options.road;
  return options.road === 'lay' ? 'remove' : 'lay';
}

/** What „Nierówności” takes from the stroke beginning: its seed, and the clock its pattern changes by. */
export interface NoiseDraw {
  readonly seed: number;
  readonly clock: () => number;
}

/** What the brush does at each stamp of `button` under `options`, whose tool is `tool`. */
export function brushToolOf(
  options: TerrainOptions,
  tool: BrushToolId,
  button: StrokeButton,
  noise: NoiseDraw,
): BrushTool {
  switch (tool) {
    case 'height':
      return { kind: liftOf(options, button), strength: options.strength };
    case 'ground':
      return { kind: 'ground', material: options.ground };
    case 'water':
      return { kind: 'water', material: options.water };
    case 'tint':
      return { kind: 'tint', entry: options.tint, landOnly: options.landOnly };
    case 'level':
      return { kind: 'level', height: options.height };
    case 'noise':
      return { kind: 'noise', strength: options.strength, ...noise };
    case 'smooth':
      return { kind: 'smooth', strength: options.strength, target: options.smoothTarget };
  }
}

/** A ground's name in the editor's words; a material the words lack keeps the content's name. */
export function groundName(words: EditorMessages['terrain'], material: string): string {
  const names: Readonly<Record<string, string>> = words.grounds;
  return names[material] ?? material;
}

/** A road kind's name in the editor's words by its ground pattern; a kind the words lack keeps the
 *  content's name. */
export function roadKindName(words: EditorMessages['terrain'], pattern: string): string {
  const names: Readonly<Record<string, string>> = words.road.kinds;
  return names[pattern] ?? pattern;
}

/** The name of the undo step a stroke of `tool` and `button` under `options` leaves. */
export function strokeName(
  options: TerrainOptions,
  tool: BrushToolId | 'road',
  words: EditorMessages['terrain'],
  button: StrokeButton,
): CatalogueText {
  switch (tool) {
    case 'height':
      return { key: `terrain.steps.${liftOf(options, button)}`, params: {} };
    case 'ground':
      return { key: 'terrain.steps.ground', params: { ground: groundName(words, options.ground) } };
    case 'water':
      return { key: 'terrain.steps.water', params: { water: groundName(words, options.water) } };
    case 'tint':
      return options.tint === NO_TINT
        ? { key: 'terrain.steps.untint', params: {} }
        : { key: 'terrain.steps.tint', params: { entry: options.tint } };
    case 'road':
      return {
        key: roadModeOf(options, button) === 'lay' ? 'terrain.steps.road' : 'terrain.steps.roadRemoved',
        params: {},
      };
    case 'level':
      return { key: 'terrain.steps.level', params: { height: options.height } };
    default:
      return { key: `terrain.steps.${tool}`, params: {} };
  }
}
