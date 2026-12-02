import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { createSegmented } from '../../../../hud/dom/parts/segmented.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { walkStripWithArrows } from '../../shell/strip-keys.js';
import { BRUSH_LETTER, MODES, type PlaceMode, SINGLE_LETTER, type ToolId } from './keys.js';
import type { PlaceChoice } from './kind-picker.js';
import type { Picker } from './picker.js';

export interface ShelfDeps {
  readonly words: EditorMessages['objects'];
  /** The catalogue's tiles and its „Ostatnie”. */
  readonly picker: Pick<Picker<PlaceChoice>, 'element' | 'recent'>;
  /** The stage's panel, whose room a selection's inspector takes. */
  readonly panel: HTMLElement;
  readonly tool: () => ToolId;
  /** How many things the pointer holds selected. */
  readonly selected: () => number;
  /** „Pojedynczo” or „Pędzlem” was pressed. */
  readonly pickMode: (mode: PlaceMode) => void;
}

/** The catalogue under its heading, which folds it under the properties of a selection, with the way
 *  „Postaw” places above its tiles. */
export interface Shelf {
  readonly element: HTMLElement;
  /** The catalogue as the tool and the selection stand: under the pointer whole while nothing is
   *  selected, and with a selection folded to its heading unless the author opened it, when the two share
   *  the block at a fixed split, so a change of the selection moves neither. */
  lay(): void;
  /** „Pojedynczo” and „Pędzlem” with `mode` lit; `brushRefusal` says why the choice takes no brush, null
   *  where it takes one. */
  showModes(mode: PlaceMode, brushRefusal: string | null): void;
}

export function createShelf(deps: ShelfDeps): Shelf {
  const { words, picker } = deps;
  /** Whether the catalogue shows under the properties of a selection; with nothing selected it always
   *  shows. */
  let shelfOpen = false;
  // „Pojedynczo” and „Pędzlem”, the way „Postaw” places, named by their own words, and „Ostatnie” on the
  // same line where it fits.
  const leadRow = element('div', 'editor-objects__lead');
  const modes = createSegmented(MODES, words.mode.label, (next) => deps.pickMode(next));
  const syncModeKeys = walkStripWithArrows(modes.element);
  leadRow.append(modes.element, picker.recent);
  const shelf = element('div', 'editor-objects__shelf');
  const shelfHead = button('editor-objects__shelf-head');
  write(shelfHead, words.shelf.label);
  setTip(shelfHead, words.shelf.tip);
  shelfHead.addEventListener('click', () => {
    shelfOpen = !shelfOpen;
    lay();
  });
  shelf.append(shelfHead, leadRow, picker.element);
  function lay(): void {
    const tool = deps.tool();
    const pointing = tool === 'pointer';
    const selecting = pointing && deps.selected() > 0;
    const browsing = tool === 'place' || (pointing && (!selecting || shelfOpen));
    setHidden(shelf, tool === 'erase');
    setHidden(shelfHead, !selecting);
    setAttribute(shelfHead, 'aria-expanded', String(browsing));
    shelf.toggleAttribute('data-split', selecting && shelfOpen);
    // A selection's inspector takes the room: the foot leaves unless it is open, the heading grows slim.
    deps.panel.toggleAttribute('data-selecting', selecting);
    setHidden(picker.element, !browsing);
    setHidden(leadRow, !browsing);
    setHidden(modes.element, tool !== 'place');
  }
  return {
    element: shelf,
    lay,
    showModes(mode, brushRefusal) {
      modes.update(
        {
          single: {
            label: words.mode.single,
            tooltip: formatMessage(words.mode.singleTip, { key: SINGLE_LETTER.toUpperCase() }),
          },
          brush:
            brushRefusal !== null
              ? { label: words.mode.brush, enabled: false, tooltip: brushRefusal }
              : {
                  label: words.mode.brush,
                  tooltip: formatMessage(words.mode.brushTip, { key: BRUSH_LETTER.toUpperCase() }),
                },
        },
        mode,
      );
      syncModeKeys();
    },
  };
}
