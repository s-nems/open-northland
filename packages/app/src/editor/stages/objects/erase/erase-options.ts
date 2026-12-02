import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { element } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { createSlider } from '../../../controls/slider.js';
import { createCategoryChips } from '../picker/category-chips.js';
import type { EraserOptions } from './erase-tool.js';

export interface EraseOptionsPanel {
  readonly element: HTMLElement;
  show(options: EraserOptions): void;
}

/**
 * The block of „Gumka”: „Co usuwa gumka” with „Wszystko” and one chip per category,
 * „Rozmiar gumki”, and the line that says what a stroke does.
 */
export function createEraseOptions(
  words: EditorMessages['objects'],
  onChange: (next: Partial<EraserOptions>) => void,
): EraseOptionsPanel {
  const root = element('div', 'editor-objects__eraser');
  const chips = createCategoryChips(
    words,
    { caption: words.eraser.filter, all: words.eraser.all, allTip: words.eraser.allTip },
    (filter) => onChange({ filter }),
  );
  const size = createSlider(words.eraser.size, words.eraser.sizeTip, BRUSH_SIZE, (value) =>
    onChange({ size: value }),
  );
  const note = noteLine(words.eraser.note);
  root.append(...chips.parts, size.element, note);
  return {
    element: root,
    show(options) {
      chips.show(options.filter);
      size.show(options.size);
    },
  };
}
