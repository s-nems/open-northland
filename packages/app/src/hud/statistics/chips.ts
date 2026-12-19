import { formatNumber } from '@open-northland/i18n';
import {
  button,
  element,
  setAttribute,
  setChildren,
  setColourVar,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';

/** One filter of a chip strip: its words, its count, and a glyph or a seat's colour before them. */
export interface FilterChip<K extends string | number> {
  readonly key: K;
  readonly label: string;
  /** Absent shows the words alone. */
  readonly count?: number;
  /** Trusted glyph markup. */
  readonly glyph?: string;
  /** A seat's colour, 0xRRGGBB, as a swatch. */
  readonly colour?: number;
  readonly tip?: string;
}

/** A row of toggle chips over a table, one pressed at a time; its owner keeps which. */
export interface FilterChips<K extends string | number> {
  readonly element: HTMLElement;
  update(chips: readonly FilterChip<K>[], active: K): void;
}

interface ChipView {
  readonly node: HTMLButtonElement;
  readonly mark: HTMLElement;
  readonly label: HTMLElement;
  readonly count: HTMLElement;
  glyph: string | undefined;
}

export function createFilterChips<K extends string | number>(
  groupLabel: string,
  onPick: (key: K) => void,
): FilterChips<K> {
  const root = element('div', 'on-stats-chips');
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', groupLabel);
  const views = new Map<K, ChipView>();

  const viewOf = (key: K): ChipView => {
    let view = views.get(key);
    if (view === undefined) {
      const node = button('on-stats-chip');
      const mark = element('span', 'on-stats-chip__mark');
      const label = element('span', 'on-stats-chip__label');
      const count = element('b', 'on-stats-chip__count');
      node.append(mark, label, count);
      node.addEventListener('click', () => onPick(key));
      view = { node, mark, label, count, glyph: undefined };
      views.set(key, view);
    }
    return view;
  };

  return {
    element: root,
    update(chips, active) {
      const shown = chips.map((chip) => {
        const view = viewOf(chip.key);
        write(view.label, chip.label);
        write(view.count, chip.count === undefined ? '' : formatNumber(chip.count));
        setHidden(view.count, chip.count === undefined);
        setAttribute(view.node, 'aria-pressed', String(chip.key === active));
        setTip(view.node, chip.tip ?? '');
        if (view.glyph !== chip.glyph) {
          view.glyph = chip.glyph;
          view.mark.innerHTML = chip.glyph ?? '';
        }
        view.mark.classList.toggle('on-stats-chip__mark--swatch', chip.colour !== undefined);
        if (chip.colour !== undefined) setColourVar(view.mark, '--seat', chip.colour);
        setHidden(view.mark, chip.glyph === undefined && chip.colour === undefined);
        return view.node;
      });
      const keys = new Set(chips.map((chip) => chip.key));
      for (const key of views.keys()) if (!keys.has(key)) views.delete(key);
      setChildren(root, shown);
    },
  };
}
