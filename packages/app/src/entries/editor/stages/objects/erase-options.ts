import { type EraserFilter, OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import { BRUSH_SIZE } from '@open-northland/editor/terrain';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { createSlider } from '../../controls/slider.js';
import { type GridLines, rovingGrid } from '../../shell/grid.js';
import type { EraserOptions } from './erase-tool.js';

/** What „Gumka” offers to take off: everything, or one category of the ones the stage places so far. */
const FILTERS: readonly EraserFilter[] = [
  'all',
  ...OBJECT_CATEGORIES.filter((category) => category !== 'owned'),
];

export interface EraseOptionsPanel {
  readonly element: HTMLElement;
  show(options: EraserOptions): void;
}

/**
 * The block of „Gumka” (UI.md "Eraser"): „Co usuwa gumka” with „Wszystko” and one chip per category,
 * „Rozmiar gumki”, and the line that says what a stroke does.
 */
export function createEraseOptions(
  words: EditorMessages['objects'],
  onChange: (next: Partial<EraserOptions>) => void,
): EraseOptionsPanel {
  const root = element('div', 'editor-objects__eraser');
  const caption = element('span', 'editor-objects__caption');
  write(caption, words.eraser.filter);
  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', words.eraser.filter);
  const chipOf = FILTERS.map((filter) => {
    const chip = button('on-button editor-objects__filter');
    write(chip, filter === 'all' ? words.eraser.all : words.categories[filter].label);
    setTip(chip, filter === 'all' ? words.eraser.allTip : words.categories[filter].tip);
    chip.addEventListener('click', () => onChange({ filter }));
    return { filter, chip };
  });
  chips.append(...chipOf.map(({ chip }) => chip));
  const roving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);
  const size = createSlider(words.eraser.size, words.eraser.sizeTip, BRUSH_SIZE, (value) =>
    onChange({ size: value }),
  );
  const note = element('p', 'editor-note');
  write(note, words.eraser.note);
  root.append(caption, chips, size.element, note);
  return {
    element: root,
    show(options) {
      for (const { filter, chip } of chipOf)
        setAttribute(chip, 'aria-pressed', String(filter === options.filter));
      roving.rest();
      size.show(options.size);
    },
  };
}
