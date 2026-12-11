import { BRUSH_SIZE, type BrushShape } from '@open-northland/editor/terrain';
import { createSegmented } from '../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { KEY_ATTRIBUTE } from '../control-key.js';
import { createSlider } from '../slider.js';
import { walkStripWithArrows } from '../walk.js';
import { controlRow } from './rows.js';

/** The keys of a brush's rows, which find them again in any stage. */
export const BRUSH_KEYS = { size: 'brush.size', shape: 'brush.shape' } as const;

const SHAPES = ['circle', 'square'] as const satisfies readonly BrushShape[];

/** The rows every brush of the editor shows under one name each: its size, and its shape where the tool
 *  takes one. */
export interface BrushRows {
  readonly size: HTMLElement;
  /** „Kształt”; null for a brush that is always round. */
  readonly shape: HTMLElement | null;
  show(size: number, shape?: BrushShape): void;
}

type SizeTaker = (size: number) => void;
type ShapeTaker = (shape: BrushShape) => void;

export function createBrushRows(
  words: EditorMessages['shell']['brush'],
  on: { readonly size: SizeTaker; readonly shape: ShapeTaker },
): BrushRows & { readonly shape: HTMLElement };
export function createBrushRows(
  words: EditorMessages['shell']['brush'],
  on: { readonly size: SizeTaker },
): BrushRows;
export function createBrushRows(
  words: EditorMessages['shell']['brush'],
  on: { readonly size: SizeTaker; readonly shape?: ShapeTaker },
): BrushRows {
  const size = createSlider(words.size, words.sizeTip, BRUSH_SIZE, on.size);
  size.input.setAttribute(KEY_ATTRIBUTE, BRUSH_KEYS.size);
  const { shape: pickShape } = on;
  const shape = pickShape === undefined ? null : createSegmented(SHAPES, words.shape, pickShape);
  shape?.element.setAttribute(KEY_ATTRIBUTE, BRUSH_KEYS.shape);
  const syncShapeKeys = shape === null ? null : walkStripWithArrows(shape.element);
  return {
    size: size.element,
    shape: shape === null ? null : controlRow(words.shape, shape.element),
    show(nextSize, nextShape) {
      size.show(nextSize);
      if (shape === null || nextShape === undefined) return;
      shape.update({ circle: { label: words.circle }, square: { label: words.square } }, nextShape);
      syncShapeKeys?.();
    },
  };
}
