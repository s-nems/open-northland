import { setClass, setHidden } from '@open-northland/ui/parts/dom';
import { createRoundButton } from '@open-northland/ui/parts/round-button';

/** The chip of a {@link TitleFold}. */
export interface TitleFoldChip {
  readonly glyph: string;
  readonly label: string;
  readonly tooltip: string;
  /** A dot on the chip: what the fold holds is in use. */
  readonly marked: boolean;
  /** Fades the chip and keeps the fold shut; the tooltip then carries the reason. */
  readonly refused: boolean;
}

/** A rarely used part of the panel kept folded: a small chip on the Storage title, pressed while its
 *  list under the title is unfolded. */
export interface TitleFold {
  readonly control: HTMLElement;
  /** Null takes the chip away. `fresh` is another house: the list folds again. */
  update(chip: TitleFoldChip | null, fresh: boolean): void;
}

export function createTitleFold(
  list: HTMLElement,
  /** The list unfolded or folded, so the panel's height changed. */
  onFold: () => void,
): TitleFold {
  let open = false;
  let unfolded = false;
  let shown: TitleFoldChip | null = null;
  const paint = (): void => {
    chip.update(
      shown === null
        ? null
        : {
            face: { glyph: shown.glyph },
            label: shown.label,
            tooltip: shown.tooltip,
            enabled: !shown.refused,
            pressed: open,
          },
    );
    setClass(chip.element, 'on-title-chip--marked', shown?.marked === true);
    setHidden(list, !open);
    if (unfolded === open) return;
    unfolded = open;
    onFold();
  };
  const chip = createRoundButton('ledger', () => {
    open = !open;
    paint();
  });
  setHidden(list, true);
  return {
    control: chip.element,
    update(next, fresh): void {
      shown = next;
      if (fresh || next === null || next.refused) open = false;
      paint();
    },
  };
}
