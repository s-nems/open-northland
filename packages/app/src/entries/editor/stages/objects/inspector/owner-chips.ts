import { button, element, setChildren, setTip, write } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { KEY_ATTRIBUTE } from '../../../shell/control-key.js';
import { type GridLines, rovingGrid } from '../../../shell/grid.js';
import { type OwnerChoice, paintOwnerChip } from '../options/options.js';

/** One chip of the owner's row: a player, „niczyje” for null, or a chip of its own words that only shows
 *  who owns the thing now. */
export interface OwnerChip {
  readonly choice: OwnerChoice | null | { readonly label: string; readonly tip: string };
  readonly checked: boolean;
  /** Give the thing to this owner; left out for a chip that only shows. */
  readonly pick?: () => void;
}

/** The owner's chips of an inspector, one radio group the arrows walk. */
export interface OwnerChips {
  readonly element: HTMLElement;
  show(chips: readonly OwnerChip[]): void;
}

/** The chips named `label`, whose controls take the keys `key.<index>`. */
export function createOwnerChips(words: EditorMessages['objects'], label: string, key: string): OwnerChips {
  const root = element('div', 'editor-objects__owners');
  root.setAttribute('role', 'radiogroup');
  root.setAttribute('aria-label', label);
  let controls: HTMLButtonElement[] = [];
  const roving = rovingGrid(root, (): GridLines => [controls]);
  return {
    element: root,
    show(chips) {
      controls = chips.map(({ choice, checked, pick }, at) => {
        const chip = button('on-button editor-objects__owner');
        chip.setAttribute('role', 'radio');
        if (choice !== null && 'label' in choice) {
          write(chip, choice.label);
          setTip(chip, choice.tip);
        } else paintOwnerChip(words, chip, choice);
        chip.setAttribute('aria-checked', String(checked));
        chip.setAttribute(KEY_ATTRIBUTE, `${key}.${at}`);
        if (pick !== undefined) chip.addEventListener('click', pick);
        return chip;
      });
      setChildren(root, controls);
      roving.rest();
    },
  };
}
