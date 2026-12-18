import { button, setTip } from '@open-northland/ui/parts/dom';
import './controls.css';

/** What marks the one icon of a row that takes its thing away, which stands apart at the row's end. */
export const REMOVING = 'remove';

/**
 * A button that shows `glyph` alone, for an action every row of a list repeats and an author reads at a
 * glance: remove, rename, copy, write out. `label` is its name to a screen reader and its tip.
 * `kind` {@link REMOVING} sets it apart from the icons before it.
 */
export function iconButton(glyph: string, label: string, kind?: typeof REMOVING): HTMLButtonElement {
  const control = button(
    `editor-icon-button${kind === undefined ? '' : ` editor-icon-button--${kind}`}`,
    glyph,
  );
  control.setAttribute('aria-label', label);
  setTip(control, label);
  return control;
}
