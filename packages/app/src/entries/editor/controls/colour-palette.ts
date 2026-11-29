import { button, element, setAttribute, setStyleVar, setTip, write } from '../../../hud/dom/parts/dom.js';
import { KEY_ATTRIBUTE } from '../shell/control-key.js';
import { type GridPlace, gridWalk, keyboardFocusWithin } from '../shell/keys.js';
import './controls.css';

/** One colour the palette offers. */
export interface PaletteColour<Id extends string> {
  readonly id: Id;
  /** The swatch's CSS colour, and the CSS ink its mark reads in on it. */
  readonly fill: string;
  readonly ink: string;
  /** Its name, shown only as the swatch's tip and spoken label. */
  readonly name: string;
  /** What else stands on the swatch: the number of the seat that wears it. */
  readonly mark?: string;
}

export interface ColourPalette<Id extends string> {
  readonly element: HTMLElement;
  /** Show `colours` in their order with `chosen` lit; the chosen swatch carries `key`. */
  show(colours: readonly PaletteColour<Id>[], chosen: Id, key: string): void;
}

/**
 * A grid of colour swatches, one tab stop walked with the arrows; a click or Enter picks one. A colour
 * has no words on its swatch: its name is the tip and the spoken label.
 */
export function createColourPalette<Id extends string>(
  label: string,
  pick: (id: Id) => void,
): ColourPalette<Id> {
  const root = element('div', 'editor-colours');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-label', label);
  let ids: readonly Id[] = [];
  const swatches: HTMLButtonElement[] = [];
  const swatchAt = (at: number): HTMLButtonElement => {
    const held = swatches[at];
    if (held !== undefined) return held;
    const swatch = button('editor-colours__swatch');
    swatch.addEventListener('click', () => {
      const id = ids[swatches.indexOf(swatch)];
      if (id !== undefined) pick(id);
    });
    swatches.push(swatch);
    return swatch;
  };

  const keyboardFocused = keyboardFocusWithin(root);
  root.addEventListener('keydown', (event) => {
    const at = event.target instanceof HTMLButtonElement ? swatches.indexOf(event.target) : -1;
    if (at < 0 || at >= ids.length || !keyboardFocused(event)) return;
    // The rows wrap to the palette's width: a row holds as many swatches as stand level with the first.
    const top = swatches[0]?.offsetTop;
    const across = Math.max(
      1,
      swatches.slice(0, ids.length).filter((swatch) => swatch.offsetTop === top).length,
    );
    const place: GridPlace = { line: Math.floor(at / across), column: at % across };
    const lines = Math.ceil(ids.length / across);
    const columns = Array.from({ length: lines }, (_, line) => Math.min(across, ids.length - line * across));
    const next = gridWalk(event, place, columns);
    const target = next === null ? undefined : swatches[next.line * across + next.column];
    if (target === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    for (const swatch of swatches) swatch.tabIndex = swatch === target ? 0 : -1;
    target.focus();
  });

  return {
    element: root,
    show(colours, chosen, key) {
      ids = colours.map((colour) => colour.id);
      const shown = colours.map((colour, at) => {
        const swatch = swatchAt(at);
        const lit = colour.id === chosen;
        setStyleVar(swatch, '--editor-colour-fill', colour.fill);
        setStyleVar(swatch, '--editor-colour-ink', colour.ink);
        write(swatch, colour.mark ?? '');
        swatch.setAttribute('aria-label', colour.name);
        setTip(swatch, colour.name);
        setAttribute(swatch, 'aria-pressed', String(lit));
        setAttribute(swatch, 'data-taken', String(colour.mark !== undefined));
        if (lit) swatch.setAttribute(KEY_ATTRIBUTE, key);
        else swatch.removeAttribute(KEY_ATTRIBUTE);
        return swatch;
      });
      // The keyboard enters at the chosen swatch, or stays on the one it holds.
      const held = shown.find((swatch) => swatch === document.activeElement);
      for (const [at, swatch] of shown.entries())
        swatch.tabIndex = (held === undefined ? colours[at]?.id === chosen : swatch === held) ? 0 : -1;
      if (shown.length !== root.childElementCount || shown.some((swatch, at) => root.children[at] !== swatch))
        root.replaceChildren(...shown);
    },
  };
}
