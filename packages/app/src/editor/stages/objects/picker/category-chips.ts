import { type CategoryFilter, OBJECT_CATEGORIES } from '@open-northland/editor/objects';
import { button, element, setAttribute, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { type GridLines, rovingGrid } from '../../../controls/grid.js';

/** Everything, then each category, in the order of their chips. */
const FILTERS: readonly CategoryFilter[] = ['all', ...OBJECT_CATEGORIES];
/** The row lengths a narrow panel holds, the first that fills every row winning. */
const ROW_LENGTHS = [4, 3] as const;
/** The fewest rows tried before those: one, then two. */
const FEWEST_ROWS = [1, 2] as const;

/** Lay `count` chips in rows of `columns` on a grid whose every row but the last is full: rows of equal
 *  cells, and a last row of fewer chips sharing the row's width. */
function layColumns(chips: HTMLElement, count: number, columns: number): void {
  const last = count % columns;
  // Tracks both rows divide: a chip of a full row spans `last` of them, one of the last row `columns`.
  const tracks = last === 0 ? columns : columns * last;
  chips.style.setProperty('--editor-chip-tracks', String(tracks));
  const firstOfLast = count - last;
  for (const [at, chip] of [...chips.children].entries())
    if (chip instanceof HTMLElement)
      chip.style.setProperty(
        '--editor-chip-span',
        String(tracks / (at >= firstOfLast && last > 0 ? last : columns)),
      );
}

/** Lay `count` category chips in `chips` on as few rows as show every chip's word on one line: one row,
 *  else two, else rows of the narrow panel's length, laid again as the panel's width changes until
 *  `signal` ends. */
export function layCategoryChips(chips: HTMLElement, count: number, signal: AbortSignal): void {
  chips.classList.add('editor-objects__categories');
  const narrow = ROW_LENGTHS.find((length) => count % length === 0) ?? ROW_LENGTHS[0];
  const words = document.createRange();
  /** Whether every chip's word, on one line, takes no more than the chip's room inside its padding. */
  const fits = (): boolean =>
    [...chips.children].every((chip) => {
      const style = getComputedStyle(chip);
      const edges = ['borderLeftWidth', 'paddingLeft', 'paddingRight', 'borderRightWidth'] as const;
      const room = edges.reduce(
        (left, edge) => left - parseFloat(style[edge]),
        chip.getBoundingClientRect().width,
      );
      words.selectNodeContents(chip);
      return words.getBoundingClientRect().width <= room;
    });
  const fit = (): void => {
    // A hidden row has no width to measure; it is laid again once it shows.
    if (chips.clientWidth === 0) return;
    // Each try lays the words on one line, where a word too long for its chip reaches past its room.
    chips.style.setProperty('--editor-chip-wrap', 'nowrap');
    const columns =
      FEWEST_ROWS.map((rows) => Math.ceil(count / rows)).find((tried) => {
        layColumns(chips, count, tried);
        return fits();
      }) ?? narrow;
    chips.style.removeProperty('--editor-chip-wrap');
    layColumns(chips, count, columns);
  };
  layColumns(chips, count, narrow);
  const observer = new ResizeObserver(fit);
  observer.observe(chips);
  // The words are measured again in the interface's own font once it has loaded.
  void document.fonts.ready.then(fit);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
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
 *  walk; a click chooses its filter. The chips follow the panel's width until `signal` ends. */
export function createCategoryChips(
  words: EditorMessages['objects'],
  own: CategoryChipWords,
  choose: (filter: CategoryFilter) => void,
  signal: AbortSignal,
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
  layCategoryChips(chips, chipOf.length, signal);
  const roving = rovingGrid(chips, (): GridLines => [chipOf.map(({ chip }) => chip)]);
  return {
    parts: [caption, chips],
    show(filter) {
      for (const each of chipOf) setAttribute(each.chip, 'aria-pressed', String(each.filter === filter));
      roving.rest();
    },
  };
}
