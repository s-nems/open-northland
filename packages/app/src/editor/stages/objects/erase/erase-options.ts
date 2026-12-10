import type { ObjectSection } from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { element } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { noteLine } from '../../../controls/note.js';
import { createSlider } from '../../../controls/slider.js';
import { createTreeNav } from '../picker/tree-nav.js';
import type { EraserOptions } from './erase-tool.js';

export interface EraseOptionsPanel {
  readonly element: HTMLElement;
  show(options: EraserOptions): void;
}

/**
 * The block of „Gumka”: „Co usuwa gumka” as the catalogue's tree of the sections `present` holds,
 * „Rozmiar gumki”, and the line that says what a stroke does.
 */
export function createEraseOptions(
  words: EditorMessages['objects'],
  present: ReadonlySet<ObjectSection>,
  onChange: (next: Partial<EraserOptions>) => void,
  signal: AbortSignal,
): EraseOptionsPanel {
  const root = element('div', 'editor-objects__eraser');
  const { eraser } = words;
  const nav = createTreeNav(
    words,
    { caption: eraser.filter, label: eraser.filter, all: eraser.all, allTip: eraser.allTip },
    present,
    (filter) => onChange({ filter }),
    signal,
  );
  const size = createSlider(eraser.size, eraser.sizeTip, BRUSH_SIZE, (value) => onChange({ size: value }));
  const note = noteLine(eraser.note);
  root.append(nav.element, size.element, note);
  return {
    element: root,
    show(options) {
      nav.show(options.filter);
      size.show(options.size);
    },
  };
}
