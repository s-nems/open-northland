import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import type { ToolId } from '../tools/keys.js';
import type { PlaceChoice } from './kind-picker.js';
import type { Picker } from './picker.js';

export interface ShelfDeps {
  readonly words: EditorMessages['objects'];
  /** The catalogue's tiles and its „Ostatnie”. */
  readonly picker: Pick<Picker<PlaceChoice>, 'element'>;
  /** The stage's panel, whose room a selection's inspector takes. */
  readonly panel: HTMLElement;
  readonly tool: () => ToolId;
  readonly selected: () => number;
}

/** The catalogue under its heading, which folds it under the properties of a selection, with „Ostatnie”
 *  above its tiles. */
export interface Shelf {
  readonly element: HTMLElement;
  /** The catalogue as the tool and the selection stand: under the pointer whole while nothing is
   *  selected, and with a selection folded to its heading unless the author opened it, when the two share
   *  the block at a fixed split, so a change of the selection moves neither. */
  lay(): void;
}

export function createShelf(deps: ShelfDeps): Shelf {
  const { words, picker } = deps;
  /** Whether the catalogue shows under the properties of a selection; with nothing selected it always
   *  shows. */
  let shelfOpen = false;
  const shelf = element('div', 'editor-objects__shelf');
  const shelfHead = button('editor-objects__shelf-head');
  write(shelfHead, words.shelf.label);
  setTip(shelfHead, words.shelf.tip);
  shelfHead.addEventListener('click', () => {
    shelfOpen = !shelfOpen;
    lay();
  });
  shelf.append(shelfHead, picker.element);
  function lay(): void {
    const tool = deps.tool();
    const pointing = tool === 'pointer';
    const selecting = pointing && deps.selected() > 0;
    const browsing = tool === 'place' || (pointing && (!selecting || shelfOpen));
    setHidden(shelf, tool === 'erase' || tool === 'tint');
    setHidden(shelfHead, !selecting);
    setAttribute(shelfHead, 'aria-expanded', String(browsing));
    shelf.toggleAttribute('data-split', selecting && shelfOpen);
    // A selection's inspector takes the room: the foot leaves unless it is open, the heading grows slim.
    deps.panel.toggleAttribute('data-selecting', selecting);
    setHidden(picker.element, !browsing);
  }
  return { element: shelf, lay };
}
