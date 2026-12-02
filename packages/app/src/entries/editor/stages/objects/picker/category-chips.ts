import { type CategoryFilter, OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import { button, element, setAttribute, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';

/** Everything, then each category, in the order of their chips. */
const FILTERS: readonly CategoryFilter[] = ['all', ...OBJECT_CATEGORIES];
/** The row lengths a panel of the default width holds, the first that fills every row winning. */
const ROW_LENGTHS = [4, 3] as const;

/** Lay `count` category chips in `chips` on a grid whose every row is full: rows of equal cells, and where
 *  no row length divides the chips, a last row whose fewer chips share the row's width. */
export function layCategoryChips(chips: HTMLElement, count: number): void {
  const fitting = ROW_LENGTHS.find((length) => count % length === 0);
  const columns = fitting ?? ROW_LENGTHS[0];
  const last = count % columns;
  // Tracks both rows divide: a chip of a full row spans `last` of them, one of the last row `columns`.
  const tracks = last === 0 ? columns : columns * last;
  chips.classList.add('editor-objects__categories');
  chips.style.setProperty('--editor-chip-tracks', String(tracks));
  chips.style.setProperty('--editor-chip-count', String(count));
  const firstOfLast = count - last;
  for (const [at, chip] of [...chips.children].entries())
    if (chip instanceof HTMLElement)
      chip.style.setProperty(
        '--editor-chip-span',
        String(tracks / (at >= firstOfLast && last > 0 ? last : columns)),
      );
}

/** The words of a row of category chips: its caption, and the chip for everything with its tooltip. */
export interface CategoryChipWords {
  readonly caption: string;
  readonly all: string;
  readonly allTip: string;
}

export interface CategoryChips {
  /** The caption and the chips. */
  readonly parts: readonly [HTMLElement, HTMLElement];
  /** Press the chip of `filter`. */
  show(filter: CategoryFilter): void;
}

/** A caption and one chip for everything and one per category of the Objects stage, a toolbar the arrows
 *  walk; a click chooses its filter. */
export function createCategoryChips(
  words: EditorMessages['objects'],
  own: CategoryChipWords,
  choose: (filter: CategoryFilter) => void,
): CategoryChips {
  const caption = element('span', 'editor-objects__caption');
  write(caption, own.caption);
  const chips = element('div', 'editor-objects__chips');
  chips.setAttribute('role', 'toolbar');
  chips.setAttribute('aria-label', own.caption);
  const chipOf = FILTERS.map((filter) => {
    const chip = button('on-button editor-objects__filter');
    write(chip, filter === 'all' ? own.all : words.categories[filter].label);
    setTip(chip, filter === 'all' ? own.allTip : words.categories[filter].tip);
    chip.addEventListener('click', () => choose(filter));
    return { filter, chip };
  });
  chips.append(...chipOf.map(({ chip }) => chip));
  layCategoryChips(chips, chipOf.length);
  const roving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);
  return {
    parts: [caption, chips],
    show(filter) {
      for (const each of chipOf) setAttribute(each.chip, 'aria-pressed', String(each.filter === filter));
      roving.rest();
    },
  };
}
