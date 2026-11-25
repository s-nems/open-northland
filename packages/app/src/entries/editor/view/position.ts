import { element, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { formatMessage } from '../../../i18n/index.js';
import type { Tile } from '../../../view/picking.js';

/** Where the cursor is: on a node of the map, past its edge, or over the interface or out of the window. */
export type CursorPosition = Tile | 'offMap' | null;

/** The cursor's position in the script's units, the status bar's „Pozycja” (UI.md section 2). */
export interface PositionReadout {
  show(position: CursorPosition): void;
}

/** `nodes` is the map's half-cell lattice: its last node is the widest number the readout shows. */
export function mountPositionReadout(
  parent: HTMLElement,
  words: EditorMessages['shell'],
  nodes: { readonly width: number; readonly height: number },
): PositionReadout {
  const bar = element('div', 'on-bar editor-view__status');
  setTip(bar, words.positionTip);
  const text = element('span', '');
  // Unseen copies of the widest texts hold the bar's width, so it never jumps as the numbers change.
  const widest = [
    formatMessage(words.position, { x: nodes.width - 1, y: nodes.height - 1 }),
    words.positionOffMap,
  ].map((sample) => {
    const sizer = element('span', 'editor-view__sizer');
    sizer.setAttribute('aria-hidden', 'true');
    write(sizer, sample);
    return sizer;
  });
  bar.append(text, ...widest);
  parent.append(bar);
  const show = (position: CursorPosition): void => {
    write(
      text,
      position === null
        ? words.positionNone
        : position === 'offMap'
          ? words.positionOffMap
          : formatMessage(words.position, { x: position.col, y: position.row }),
    );
  };
  show(null);
  return { show };
}
