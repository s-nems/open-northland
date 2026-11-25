import { element, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { Tile } from '../../../view/picking.js';
import { writeRich } from './rich-text.js';

/** Where the cursor is: on a node of the map, past its edge, or over the interface or out of the window. */
export type CursorPosition = Tile | 'offMap' | null;

/** The cursor's position in the script's units, the status bar's „Pozycja” (UI.md section 2). */
export interface PositionReadout {
  readonly element: HTMLElement;
  show(position: CursorPosition): void;
}

const VALUES = ['x', 'y'];

/** `nodes` is the map's half-cell lattice: its last node is the widest number the readout shows. */
export function createPositionReadout(
  words: EditorMessages['shell'],
  nodes: { readonly width: number; readonly height: number },
): PositionReadout {
  const item = element('span', 'editor-status__item editor-position');
  setTip(item, words.positionTip);
  const text = element('span', '');
  // Unseen copies of the widest texts hold the item's width, so it never jumps as the numbers change.
  const widest = element('span', 'editor-position__sizer');
  writeRich(widest, words.position, { x: nodes.width - 1, y: nodes.height - 1 }, VALUES);
  const offMap = element('span', 'editor-position__sizer');
  write(offMap, words.positionOffMap);
  for (const sizer of [widest, offMap]) sizer.setAttribute('aria-hidden', 'true');
  item.append(text, widest, offMap);
  const show = (position: CursorPosition): void => {
    if (position === null) write(text, words.positionNone);
    else if (position === 'offMap') write(text, words.positionOffMap);
    else writeRich(text, words.position, { x: position.col, y: position.row }, VALUES);
  };
  show(null);
  return { element: item, show };
}
