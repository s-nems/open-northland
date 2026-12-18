import { BUTTON_ICONS, type ButtonIcon } from '@open-northland/data';
import { buttonIconMarkup as sheetCell } from '@open-northland/ui/parts/button-icon';
import { button, element, setAttribute, setTip } from '@open-northland/ui/parts/dom';
import { KEY_ATTRIBUTE } from '../../../controls/control-key.js';
import { rovingGrid } from '../../../controls/grid.js';
import { lineGlyph } from '../../../shell/glyphs.js';
import './button-icon.css';

/** The cells the arrows take for a line before the grid was laid out. */
const ICONS_PER_LINE = 9;
/** The key of the cell that picks no picture, after the picker's own key. */
export const NO_ICON_KEY = 'none';

/** The picture of a map button's icon as the game's HUD draws it, sized by the editor's stylesheet. */
export const buttonIconMarkup = (icon: ButtonIcon): string =>
  sheetCell(BUTTON_ICONS.indexOf(icon), 'editor-button-icon');

export interface IconPicker {
  readonly element: HTMLElement;
  /** Light `icon`, null for no picture, and let the author pick another while `enabled`. */
  show(icon: ButtonIcon | null, enabled: boolean): void;
  /** Put the keyboard on the lit cell. */
  focus(): void;
}

/** The glyph of the cell that takes a picture off: a circle struck through. */
export const NO_ICON_GLYPH = lineGlyph('<circle cx="12" cy="12" r="8"/><path d="M6.5 17.5l11-11"/>');

/**
 * Every picture a button may carry as a grid of buttons, one tab stop walked with the arrows; a click or
 * Enter picks one. A picture has no words beside it: `names` gives its tip and its spoken label. With
 * `none` the grid starts with a cell under its words that takes the picture off.
 */
export function createIconPicker(options: {
  readonly key: string;
  readonly label: string;
  readonly names: Readonly<Record<ButtonIcon, string>>;
  readonly pick: (icon: ButtonIcon) => void;
  readonly none?: { readonly label: string; readonly pick: () => void };
}): IconPicker {
  const root = element('div', 'editor-button-icons');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', options.label);
  const cell = (markup: string, name: string, key: string, pick: () => void): HTMLButtonElement => {
    const made = button('editor-button-icons__cell', markup);
    made.setAttribute(KEY_ATTRIBUTE, `${options.key}.${key}`);
    made.setAttribute('aria-label', name);
    setTip(made, name);
    made.addEventListener('click', pick);
    root.append(made);
    return made;
  };
  const { none: taken } = options;
  const none = taken === undefined ? [] : [cell(NO_ICON_GLYPH, taken.label, NO_ICON_KEY, taken.pick)];
  const pictures = BUTTON_ICONS.map((icon) =>
    cell(buttonIconMarkup(icon), options.names[icon], icon, () => options.pick(icon)),
  );
  const cells: readonly HTMLButtonElement[] = [...none, ...pictures];
  const iconAt = (at: number): ButtonIcon | null =>
    none.length === 0 ? (BUTTON_ICONS[at] ?? null) : at === 0 ? null : (BUTTON_ICONS[at - 1] ?? null);
  const lines = (): HTMLElement[][] => {
    const rows: HTMLElement[][] = [];
    // The grid fits as many cells to a line as its width takes: the first line's count is every line's.
    const top = cells[0]?.offsetTop;
    const fitted = cells.findIndex((each) => each.offsetTop !== top);
    const perLine = fitted > 0 ? fitted : ICONS_PER_LINE;
    for (let at = 0; at < cells.length; at += perLine) rows.push(cells.slice(at, at + perLine));
    return rows;
  };
  rovingGrid(root, lines, () => [...cells]);
  return {
    element: root,
    show(icon, enabled) {
      const walking = root.contains(document.activeElement);
      for (const [at, each] of cells.entries()) {
        const lit = iconAt(at) === icon;
        setAttribute(each, 'aria-pressed', String(lit));
        each.disabled = !enabled;
        // The tab stop rests on the lit picture, unless the keyboard walks the grid now.
        if (!walking) each.setAttribute('tabindex', lit ? '0' : '-1');
      }
    },
    focus() {
      (cells.find((each) => each.getAttribute('tabindex') === '0') ?? cells[0])?.focus();
    },
  };
}
