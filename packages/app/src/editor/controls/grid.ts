import { type GridPlace, gridWalk, keyboardFocusWithin } from './walk.js';

/** The controls of a list, line by line, in order. */
export type GridLines = readonly (readonly HTMLElement[])[];

export interface RovingGrid {
  /** After the controls were drawn anew: one of them takes the tab stop, the one with the focus or
   *  else the first. */
  rest(): void;
}

function placeOf(lines: GridLines, control: EventTarget | null): GridPlace | null {
  if (!(control instanceof HTMLElement)) return null;
  for (const [line, controls] of lines.entries()) {
    const column = controls.indexOf(control);
    if (column >= 0) return { line, column };
  }
  return null;
}

/**
 * The controls of `root` as one tab stop: Tab reaches one of them, and once the
 * keyboard put the focus there the arrows, Home and End walk them by {@link gridWalk}; after a click
 * the arrows stay the map's. `lines` reads the controls as they are drawn now; `controls` reads them in
 * order without their lines, for a list whose lines cost a layout to read.
 */
export function rovingGrid(
  root: HTMLElement,
  lines: () => GridLines,
  controls: () => readonly HTMLElement[] = () => lines().flat(),
): RovingGrid {
  const keyboardFocused = keyboardFocusWithin(root);
  const restOn = (resting: HTMLElement | undefined, drawn = controls()): void => {
    for (const control of drawn) {
      // The attribute, not the property: a control without one reads its element's default.
      const tabIndex = control === resting ? '0' : '-1';
      if (control.getAttribute('tabindex') !== tabIndex) control.setAttribute('tabindex', tabIndex);
    }
  };
  root.addEventListener('focusin', (event) => {
    const drawn = controls();
    if (event.target instanceof HTMLElement && drawn.includes(event.target)) restOn(event.target, drawn);
  });
  root.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const drawn = lines();
    const at = placeOf(drawn, event.target);
    if (at === null) return;
    const to = gridWalk(
      event,
      at,
      drawn.map((controls) => controls.length),
    );
    const control = to === null ? undefined : drawn[to.line]?.[to.column];
    if (control === undefined) return;
    event.preventDefault();
    restOn(control);
    control.focus();
  });
  return {
    rest() {
      const drawn = controls();
      const focused = drawn.find((control) => control === document.activeElement);
      restOn(focused ?? drawn[0], drawn);
    },
  };
}
