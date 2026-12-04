import {
  type FlowLink,
  type RuleFlow,
  type RuleLinkEnds,
  removableLink,
  removeLink,
} from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { GLYPH } from '../../../../../hud/dom/icons.js';
import { button, setAttribute, setTip } from '../../../../../hud/dom/parts/dom.js';
import { isTypingTarget } from '../../../../../hud/hotkeys.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../../i18n/index.js';
import { DELETE_NAME } from '../../../../shell/keys.js';
import { type ArrowLayer, linkKey } from '../arrows.js';
import { editable, type FlowGrid } from '../layout.js';
import type { FlowEdits } from './editing.js';
import { createLinkGrip } from './link-grip.js';

const REMOVE_KEYS: ReadonlySet<string> = new Set(['Delete', 'Backspace']);

export interface ArrowPickDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly canvas: HTMLElement;
  /** The layer over the cards for the controls that keep their size on screen at every zoom. */
  readonly controls: HTMLElement;
  /** The scrolled view, which holds the keyboard while an arrow is selected. */
  readonly scroll: HTMLElement;
  readonly arrows: ArrowLayer;
  readonly grid: () => FlowGrid | null;
  readonly flow: () => RuleFlow | null;
  readonly edits: FlowEdits;
  /** Bring the cards of `ids` into view after an edit, the first before the rest, and flash them. */
  readonly spotlight: (ids: readonly RuleId[]) => void;
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** A link end is being dragged, or no longer. */
  readonly busy: (on: boolean) => void;
}

/** The arrow selected by a click on it: marked, with a remove mark at its middle and a grip on its
 *  named end (`createLinkGrip`), taken out with Delete or Backspace, let go with a click elsewhere or
 *  the window's Esc. Only an arrow whose lines may be taken out selects (`removableLink`), and only at
 *  a level that edits. */
export interface ArrowPick {
  /** Follow a flow laid out anew: the selection goes once its link or its arrow did, or the level
   *  edits no more. */
  relaid(): void;
  selected(): boolean;
  clear(): void;
  /** End a drag of the grip. */
  cancel(): void;
}

export function createArrowPick(deps: ArrowPickDeps): ArrowPick {
  const { canvas, scroll, arrows, words } = deps;
  const remove = button('editor-flow__unlink', GLYPH.close);
  const removeLabel = formatMessage(words.removeLink, { key: DELETE_NAME });
  setAttribute(remove, 'aria-label', removeLabel);
  setTip(remove, removeLabel);
  remove.hidden = true;
  deps.controls.append(remove);
  let selected: RuleLinkEnds | null = null;
  const levelEdits = (): boolean => {
    const grid = deps.grid();
    return grid !== null && editable(grid.level);
  };
  const grip = createLinkGrip({
    ...deps,
    relinked(link) {
      // The flow laid out anew selects the moved link's arrow again.
      selected = link;
    },
  });

  function select(link: (FlowLink & RuleLinkEnds) | null): void {
    selected = link === null ? null : { from: link.from, to: link.to, kind: link.kind };
    arrows.select(link === null ? null : linkKey(link));
    const shape = link === null ? null : arrows.shape(linkKey(link));
    remove.hidden = shape === null;
    grip.show(selected, shape);
    if (shape === null) return;
    remove.style.left = `${shape.middle.x}px`;
    remove.style.top = `${shape.middle.y}px`;
  }
  function removeSelected(): void {
    if (selected === null) return;
    const link = selected;
    select(null);
    deps.edits.commit(removeLink(deps.edits.script(), deps.edits.index, link));
    deps.spotlight([link.from, link.to]);
    scroll.focus({ preventScroll: true });
  }

  canvas.addEventListener('click', (event) => {
    if (!(event.target instanceof Element) || remove.contains(event.target) || !levelEdits()) return;
    const link = arrows.pick(event.target);
    if (link === null || !removableLink(link)) {
      if (selected !== null) select(null);
      return;
    }
    select(link);
    scroll.focus({ preventScroll: true });
  });
  remove.addEventListener('click', (event) => {
    event.stopPropagation();
    removeSelected();
  });
  scroll.addEventListener('keydown', (event) => {
    if (selected === null || event.defaultPrevented || isTypingTarget(event.target) || !levelEdits()) return;
    if (!REMOVE_KEYS.has(event.key)) return;
    event.preventDefault();
    removeSelected();
  });

  return {
    relaid() {
      if (selected === null) return;
      const key = linkKey(selected);
      const link = levelEdits() ? deps.flow()?.links.find((each) => linkKey(each) === key) : undefined;
      // A link laid out anew as stubs, or off the view, has no arrow left to hold the selection.
      if (link === undefined || !removableLink(link) || arrows.shape(key) === null) select(null);
      else select(link);
    },
    selected: () => selected !== null,
    clear: () => select(null),
    cancel: () => grip.cancel(),
  };
}
