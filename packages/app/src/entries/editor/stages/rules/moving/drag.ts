import type { FolderId, RuleId } from '@open-northland/data/map-format';
import { element, write } from '../../../../../hud/dom/parts/dom.js';
import { ESCAPE_KEY } from '../../../shell/keys.js';
import type { ListLayout } from '../layout.js';
import { type DropPlace, placeOf } from './place.js';
import { type DropTarget, dropTarget } from './target.js';

const LEFT_BUTTON = 0;
const RIGHT_HELD = 2;
/** Design px the pointer travels with the button held before a press becomes a drag, so a click with
 *  a shaky hand still opens the rule. Editor design value. */
const DRAG_FROM_PX = 5;
/** Design px from the view's top or bottom edge within which a drag scrolls the list, and the most it
 *  scrolls a frame at the very edge. Editor design values. */
const EDGE_PX = 36;
const EDGE_SCROLL_PX = 14;
/** How long a drag rests on a folded folder's heading before the folder unfolds. Editor design value. */
const UNFOLD_AFTER_MS = 650;
/** Design px between the pointer and the ghost's corner, so the ghost never hides the insertion line. */
const GHOST_OFFSET_PX = 14;

export interface RowDragDeps {
  /** The list's view, which holds the ghost and the insertion line over the lines. */
  readonly view: HTMLElement;
  readonly scroller: HTMLElement;
  readonly layout: () => ListLayout;
  /** The rule of row `row`; null for another line. */
  readonly ruleOf: (row: HTMLElement) => RuleId | null;
  /** The folder of the stuck heading under the pointer at `clientX`, `clientY`; null off it. */
  readonly stuckAt: (clientX: number, clientY: number) => FolderId | null;
  /** The rules a drag of rule `id` moves, in run order. */
  readonly moving: (id: RuleId) => readonly RuleId[];
  /** What the ghost of rules `ids` says. */
  readonly ghost: (ids: readonly RuleId[]) => string;
  /** Whether rules may land between two rows; else only a heading takes them. */
  readonly betweenRows: () => boolean;
  /** Whether rules `ids` moved to `place` would change the script. */
  readonly changes: (ids: readonly RuleId[], place: DropPlace) => boolean;
  /** Mark the rules a drag holds, and the heading it would drop them on; empty and null after it. */
  readonly mark: (ids: ReadonlySet<RuleId>, heading: FolderId | null) => void;
  readonly unfold: (folder: FolderId) => void;
  readonly drop: (ids: readonly RuleId[], place: DropPlace) => void;
}

/** A press on a row: where it went down and where the pointer is. */
interface Press {
  readonly pointer: number;
  readonly row: HTMLElement;
  readonly rule: RuleId;
  readonly fromX: number;
  readonly fromY: number;
  clientX: number;
  clientY: number;
}

/** A press that became a drag: the rules it carries and where they would land. */
interface Drag {
  readonly ids: readonly RuleId[];
  readonly marked: ReadonlySet<RuleId>;
  /** What the pointer is over, by key, so the drop is weighed only when that changes. */
  aimed: string;
  /** Where a release drops the rules; null where it would change nothing. */
  target: DropTarget | null;
  /** Taken back while the button is still held: its release drops nothing and clicks nothing. */
  cancelled: boolean;
}

const keyOf = (target: DropTarget | null): string =>
  target === null
    ? ''
    : target.kind === 'folder'
      ? `f ${target.folder}`
      : `b ${target.folder} ${target.before}`;

/**
 * The drag of rule rows in the list, by pointer events alone: past {@link DRAG_FROM_PX} a press
 * carries its rule, or the selection it is in, under a ghost; an insertion line or a lit heading
 * shows where they land, a folded heading the drag rests on unfolds, and the list scrolls at its
 * edges. Esc, the right button or a lost window take the drag back; a release where nothing would
 * change does nothing. The click that ends a drag opens no rule.
 */
export function createRowDrag(deps: RowDragDeps): { dispose(): void } {
  const { view, scroller } = deps;
  const ghost = element('div', 'editor-rules__ghost');
  const line = element('div', 'editor-rules__insert');
  ghost.hidden = true;
  line.hidden = true;
  view.append(ghost, line);

  let press: Press | null = null;
  let drag: Drag | null = null;
  let listening: AbortController | null = null;
  let unfoldTimer: ReturnType<typeof setTimeout> | null = null;
  let scrollFrame: number | null = null;

  /** Client px per design px: the editor's plane is scaled. */
  const scale = (): number => {
    const height = view.offsetHeight;
    return height > 0 ? view.getBoundingClientRect().height / height : 1;
  };
  const stopUnfold = (): void => {
    if (unfoldTimer !== null) clearTimeout(unfoldTimer);
    unfoldTimer = null;
  };

  function targetUnder(held: Press, layout: ListLayout): DropTarget | null {
    const stuck = deps.stuckAt(held.clientX, held.clientY);
    if (stuck !== null) {
      const at = layout.items.findIndex((item) => item.kind === 'folder' && item.folder === stuck);
      return { kind: 'folder', folder: stuck, line: at };
    }
    const y = (held.clientY - scroller.getBoundingClientRect().top) / scale() + scroller.scrollTop;
    return dropTarget(layout, y, !deps.betweenRows());
  }

  /** Weigh what the pointer is over, and show it. */
  function aim(held: Press, moving: Drag): void {
    const layout = deps.layout();
    const found = targetUnder(held, layout);
    const key = keyOf(found);
    if (key !== moving.aimed) {
      moving.aimed = key;
      moving.target = found !== null && deps.changes(moving.ids, placeOf(found)) ? found : null;
      deps.mark(moving.marked, moving.target?.kind === 'folder' ? moving.target.folder : null);
      stopUnfold();
      const heading = found?.kind === 'folder' ? layout.items[found.line] : undefined;
      if (heading?.kind === 'folder' && !heading.open) {
        const { folder } = heading;
        unfoldTimer = setTimeout(() => {
          unfoldTimer = null;
          deps.unfold(folder);
          // The rules it shows now stand under the pointer.
          if (press !== null && drag !== null && !drag.cancelled) aim(press, drag);
        }, UNFOLD_AFTER_MS);
      }
    } else if (moving.target !== null) moving.target = found;
    const between = moving.target?.kind === 'between' ? moving.target : null;
    line.hidden = between === null;
    if (between !== null) line.style.top = `${between.y - scroller.scrollTop}px`;
    const box = view.getBoundingClientRect();
    const by = scale();
    const x = (held.clientX - box.left) / by + GHOST_OFFSET_PX;
    const y = (held.clientY - box.top) / by + GHOST_OFFSET_PX;
    ghost.style.transform = `translate(${x}px, ${y}px)`;
  }

  /** Scroll while the pointer stands within the view's edges, the faster the nearer it is. */
  function edgeScroll(): void {
    scrollFrame = null;
    if (press === null || drag === null || drag.cancelled) return;
    const box = view.getBoundingClientRect();
    const by = scale();
    const fromTop = Math.max(0, (press.clientY - box.top) / by);
    const fromBottom = Math.max(0, (box.bottom - press.clientY) / by);
    const step =
      fromTop < EDGE_PX
        ? -EDGE_SCROLL_PX * (1 - fromTop / EDGE_PX)
        : fromBottom < EDGE_PX
          ? EDGE_SCROLL_PX * (1 - fromBottom / EDGE_PX)
          : 0;
    if (step === 0) return;
    // The scroll event aims again.
    scroller.scrollTop += step;
    scrollFrame = requestAnimationFrame(edgeScroll);
  }

  function hideMarks(): void {
    stopUnfold();
    if (scrollFrame !== null) cancelAnimationFrame(scrollFrame);
    scrollFrame = null;
    ghost.hidden = true;
    line.hidden = true;
    delete view.dataset.dragging;
    deps.mark(new Set(), null);
  }

  /** The drag taken back; its release, still to come, clicks nothing. */
  function cancel(): void {
    if (drag === null || drag.cancelled) return;
    drag.cancelled = true;
    hideMarks();
  }

  /** The press let go: a drag drops where it aims, and the click of its release opens nothing. */
  function finish(): void {
    const ended = drag;
    const row = press?.row;
    press = null;
    drag = null;
    listening?.abort();
    listening = null;
    if (ended === null) return;
    // The click lands on the row, or on an ancestor once the drop drew the row anew.
    const swallow = (event: Event): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
      letClicksBe();
    };
    const letClicksBe = (): void => {
      window.removeEventListener('click', swallow, { capture: true });
      row?.removeEventListener('click', swallow, { capture: true });
    };
    window.addEventListener('click', swallow, { capture: true });
    row?.addEventListener('click', swallow, { capture: true });
    // A release that makes no click lets the next click be.
    setTimeout(letClicksBe);
    if (ended.cancelled) return;
    hideMarks();
    if (ended.target !== null) deps.drop(ended.ids, placeOf(ended.target));
  }

  function start(held: Press): Drag {
    const ids = deps.moving(held.rule);
    const moving: Drag = { ids, marked: new Set(ids), aimed: '', target: null, cancelled: false };
    drag = moving;
    view.dataset.dragging = '';
    window.getSelection()?.removeAllRanges();
    write(ghost, deps.ghost(ids));
    ghost.hidden = false;
    return moving;
  }

  function onMove(event: PointerEvent): void {
    const held = press;
    if (held === null || event.pointerId !== held.pointer) return;
    if ((event.buttons & RIGHT_HELD) !== 0) {
      if (drag === null) finish();
      else cancel();
      return;
    }
    if (drag?.cancelled === true) return;
    held.clientX = event.clientX;
    held.clientY = event.clientY;
    let moving = drag;
    if (moving === null) {
      const travelled = Math.hypot(event.clientX - held.fromX, event.clientY - held.fromY) / scale();
      if (travelled < DRAG_FROM_PX) return;
      moving = start(held);
    }
    aim(held, moving);
    if (scrollFrame === null) scrollFrame = requestAnimationFrame(edgeScroll);
  }

  /** The window's events while a press lasts. */
  function follow(signal: AbortSignal): void {
    const on = <Type extends keyof WindowEventMap>(
      type: Type,
      run: (event: WindowEventMap[Type]) => void,
      capture = false,
    ): void => window.addEventListener(type, run, { signal, capture });
    on('pointermove', onMove);
    on('pointerup', (event) => {
      if (event.pointerId === press?.pointer) finish();
    });
    on('pointercancel', (event) => {
      if (event.pointerId !== press?.pointer) return;
      cancel();
      finish();
    });
    on('blur', () => {
      cancel();
      finish();
    });
    on(
      'keydown',
      (event) => {
        if (event.key !== ESCAPE_KEY || drag === null || drag.cancelled) return;
        event.preventDefault();
        // The drag was the innermost thing: neither the selection nor the shell hears this Esc.
        event.stopPropagation();
        cancel();
      },
      true,
    );
    on(
      'contextmenu',
      (event) => {
        if (drag === null) return;
        event.preventDefault();
        event.stopPropagation();
      },
      true,
    );
    on(
      'selectstart',
      (event) => {
        if (drag !== null) event.preventDefault();
      },
      true,
    );
  }

  const lifetime = new AbortController();
  scroller.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== LEFT_BUTTON || press !== null || !(event.target instanceof Element)) return;
      const row = event.target.closest<HTMLElement>('.editor-rules__row');
      if (row === null) return;
      const rule = deps.ruleOf(row);
      if (rule === null) return;
      const { clientX, clientY } = event;
      press = { pointer: event.pointerId, row, rule, fromX: clientX, fromY: clientY, clientX, clientY };
      listening = new AbortController();
      follow(listening.signal);
    },
    { signal: lifetime.signal },
  );
  scroller.addEventListener(
    'scroll',
    () => {
      if (press !== null && drag !== null && !drag.cancelled) aim(press, drag);
    },
    { signal: lifetime.signal },
  );

  return {
    dispose() {
      cancel();
      press = null;
      drag = null;
      listening?.abort();
      lifetime.abort();
    },
  };
}
