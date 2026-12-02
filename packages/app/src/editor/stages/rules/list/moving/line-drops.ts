import type { FolderId, RuleId } from '@open-northland/map-format';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { edgeScrollStep } from '../../../../controls/edge-scroll.js';
import { LINE_DRAG_TYPE } from '../../../../rule-lines/line-drag.js';
import type { ListItem } from '../layout.js';
import { UNFOLD_AFTER_MS } from './drag.js';

/** What a rule's row says while a line of the opened rule is dragged over it: whether it takes the
 *  line, and where the line lands or why it does not. */
export interface LineDropView {
  readonly takes: boolean;
  readonly text: string;
}

/** The rule a dragged line is over, and what its row says. */
export interface LineAim {
  readonly rule: RuleId;
  readonly view: LineDropView;
}

export interface LineDropsDeps {
  /** The list's view, which holds the note over the lines. */
  readonly view: HTMLElement;
  readonly scroller: HTMLElement;
  /** The rule or the folder's heading whose line holds `target`; null for anything else. */
  readonly itemAt: (target: EventTarget | null) => ListItem | null;
  /** The top of rule `id`'s row among the lines, in design px; undefined for a rule the list lacks. */
  readonly rowTop: (id: RuleId) => number | undefined;
  readonly rowHeight: number;
  /** What rule `id` does with the carried line; null while no line is carried. */
  readonly lineDrop: (id: RuleId) => LineDropView | null;
  readonly takeLine: (id: RuleId) => void;
  readonly unfold: (folder: FolderId) => void;
  /** Mark the row a dragged line is over; null once it left. */
  readonly mark: (aim: LineAim | null) => void;
}

/**
 * A line of the opened rule dragged over the rule list: the rule row under it lights up and a note
 * over the row says where the line lands or why it does not; a release on a row that takes the line
 * moves it there. A folded folder the drag rests on unfolds, and the list scrolls at its edges. The
 * line's drag data type tells it apart from a dragged rule row, which moves by pointer events.
 */
export function followLineDrops(deps: LineDropsDeps): { dispose(): void } {
  const { view, scroller } = deps;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const note = element('div', 'editor-rules__line-note');
  note.hidden = true;
  view.append(note);
  let aim: LineAim | null = null;
  let pointerY: number | null = null;
  let scrollFrame: number | null = null;
  let unfolding: { readonly folder: FolderId; readonly timer: ReturnType<typeof setTimeout> } | null = null;

  const carriesLine = (event: DragEvent): boolean =>
    event.dataTransfer?.types.includes(LINE_DRAG_TYPE) === true;
  const stopUnfold = (): void => {
    if (unfolding !== null) clearTimeout(unfolding.timer);
    unfolding = null;
  };
  /** The note over the aimed row, as the dragged line's picture hangs below the pointer; under the
   *  row where the view has no room above it. */
  const placeNote = (): void => {
    const top = aim === null ? undefined : deps.rowTop(aim.rule);
    note.hidden = aim === null || top === undefined;
    if (aim === null || top === undefined) return;
    write(note, aim.view.text);
    note.dataset.takes = String(aim.view.takes);
    const y = top - scroller.scrollTop;
    const below = y < note.offsetHeight;
    note.style.top = below ? `${y + deps.rowHeight}px` : '';
    note.style.bottom = below ? '' : `${view.clientHeight - y}px`;
  };
  const aimAt = (next: LineAim | null): void => {
    if (next?.rule !== aim?.rule || next?.view.text !== aim?.view.text) {
      aim = next;
      deps.mark(next);
    }
    placeNote();
  };
  const edgeScroll = (): void => {
    scrollFrame = null;
    if (pointerY === null) return;
    const step = edgeScrollStep(view, pointerY);
    if (step === 0) return;
    scroller.scrollTop += step;
    scrollFrame = requestAnimationFrame(edgeScroll);
  };
  const clear = (): void => {
    pointerY = null;
    stopUnfold();
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
    aimAt(null);
  };
  /** Rest on a folded folder's heading unfolds it; anything else lets a waiting unfold go. */
  const restOn = (item: ListItem | null): void => {
    if (item?.kind !== 'folder' || item.open) {
      stopUnfold();
      return;
    }
    if (unfolding?.folder === item.folder) return;
    stopUnfold();
    const { folder } = item;
    unfolding = { folder, timer: setTimeout(() => deps.unfold(folder), UNFOLD_AFTER_MS) };
  };

  view.addEventListener(
    'dragover',
    (event) => {
      if (!carriesLine(event)) return;
      pointerY = event.clientY;
      if (scrollFrame === null) scrollFrame = requestAnimationFrame(edgeScroll);
      const item = deps.itemAt(event.target);
      restOn(item);
      const said = item?.kind === 'rule' ? deps.lineDrop(item.rule) : null;
      aimAt(item?.kind === 'rule' && said !== null ? { rule: item.rule, view: said } : null);
      // A row that refuses the line takes no drop, and the pointer says so.
      if (said?.takes !== true || event.dataTransfer === null) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
    },
    { signal },
  );
  view.addEventListener(
    'dragleave',
    (event) => {
      // A leave between two of the list's own parts is no leave: the pointer is still over it.
      const box = view.getBoundingClientRect();
      const { clientX: x, clientY: y } = event;
      if (x <= box.left || x >= box.right || y <= box.top || y >= box.bottom) clear();
    },
    { signal },
  );
  view.addEventListener(
    'drop',
    (event) => {
      if (!carriesLine(event)) return;
      clear();
      const item = deps.itemAt(event.target);
      if (item?.kind !== 'rule' || deps.lineDrop(item.rule)?.takes !== true) return;
      event.preventDefault();
      deps.takeLine(item.rule);
    },
    { signal },
  );
  window.addEventListener('dragend', clear, { signal });
  scroller.addEventListener('scroll', placeNote, { signal });
  return {
    dispose() {
      clear();
      lifetime.abort();
    },
  };
}
