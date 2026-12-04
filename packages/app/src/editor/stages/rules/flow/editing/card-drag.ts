import {
  moveRule,
  type OrderDrop,
  orderDrop,
  type RuleFlow,
  setRule,
  startDrop,
} from '@open-northland/editor/rules';
import type { Folder, RuleId } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { LEFT_BUTTON, LEFT_HELD } from '../../../../controls/pointer-buttons.js';
import { escapeCancels } from '../escape.js';
import { cardRect, editable, type FlowGrid, type GridPlace } from '../layout.js';
import type { ViewPoint } from '../view.js';
import { type CardDrop, cardDrop, createDropMarks } from './card-drop.js';
import { canvasPoint, createDragScroll, overView } from './drag.js';
import type { FlowEdits } from './editing.js';

/** Client px a press on a card travels before it drags the card, an editor design value that keeps a
 *  click and a double click what they were. */
const DRAG_THRESHOLD_PX = 5;

export interface CardDragDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly root: HTMLElement;
  readonly canvas: HTMLElement;
  readonly scroll: HTMLElement;
  readonly grid: () => FlowGrid | null;
  readonly flow: () => RuleFlow | null;
  readonly edits: FlowEdits;
  /** The rule whose card holds `node`. */
  readonly cardAt: (node: Element) => RuleId | undefined;
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** A card is being dragged, or no longer. */
  readonly busy: (on: boolean) => void;
  /** Bring the cards of `ids` into view after an edit and flash them. */
  readonly spotlight: (ids: readonly RuleId[]) => void;
}

/** A card being dragged: from where, its folder, its card, which may be scrolled away meanwhile, and
 *  the drop it would make now with its judgement. */
interface Drag {
  readonly id: RuleId;
  readonly from: GridPlace;
  readonly folder: Folder | undefined;
  readonly node: HTMLElement;
  readonly ghost: HTMLElement;
  drop: CardDrop;
  order: OrderDrop | null;
}

/**
 * A card's body dragged (`cardDrop`): up or down its own column it moves in the rule order of its
 * folder, shown by an insertion line; into „Od początku” it switches its rule on at the start, out of it
 * off, shown by that column's outline. The other columns are derived and take nothing.
 */
export function watchCardDrag(deps: CardDragDeps): { cancel(): void } {
  const { root, canvas, scroll } = deps;
  const marks = createDropMarks(deps.words.otherFolder);
  let pressed: {
    readonly id: RuleId;
    readonly pointer: number;
    readonly x: number;
    readonly y: number;
    readonly grab: ViewPoint;
  } | null = null;
  let drag: Drag | null = null;
  let client = { x: 0, y: 0 };
  let stopEscape: (() => void) | null = null;
  /** A drag just ended, so the click its release makes opens nothing. */
  let dropped = false;
  const follow = createDragScroll(scroll, () => moved());

  /** The drop at the pointer, and for a reorder its judgement, asked again only when its line moves. */
  function judge(now: Drag): void {
    const grid = deps.grid();
    const over = grid !== null && overView(scroll, client.x, client.y);
    const drop = over ? cardDrop(grid, now.from, canvasPoint(canvas, client.x, client.y)) : null;
    const before = now.drop;
    now.drop = drop;
    if (drop?.kind !== 'order') now.order = null;
    else if (before?.kind !== 'order' || before.line !== drop.line) {
      const column = grid?.columns[now.from.column]?.rules ?? [];
      now.order = now.folder === undefined ? null : orderDrop(now.folder, now.id, column, drop.line);
    }
  }
  function moved(): void {
    if (drag === null || pressed === null) return;
    const at = canvasPoint(canvas, client.x, client.y);
    drag.ghost.style.left = `${at.x - pressed.grab.x}px`;
    drag.ghost.style.top = `${at.y - pressed.grab.y}px`;
    judge(drag);
    marks.show(drag.drop, drag.order);
  }
  function begin(): void {
    const grid = deps.grid();
    if (pressed === null || grid === null) return;
    const { id } = pressed;
    const from = grid.places.get(id);
    const card = deps.flow()?.cards.get(id);
    const node = deps.card(id);
    if (from === undefined || card === undefined || node === undefined) return;
    const ghost = node.cloneNode(true);
    if (!(ghost instanceof HTMLElement)) return;
    ghost.classList.add('editor-flow__ghost');
    ghost.removeAttribute('aria-current');
    ghost.tabIndex = -1;
    // Looked up once per drag, never per move.
    const folder = deps.edits.script().folders.find((each) => each.rules.some((rule) => rule.id === id));
    drag = { id, from, folder, node, ghost, drop: null, order: null };
    marks.begin(canvas, grid, from, card.entry === 'start');
    canvas.append(ghost);
    node.classList.add('is-dragged');
    root.dataset.dragging = '';
    scroll.setPointerCapture(pressed.pointer);
    stopEscape = escapeCancels(end);
    deps.busy(true);
    moved();
  }
  function end(): void {
    follow.stop();
    stopEscape?.();
    stopEscape = null;
    if (drag !== null) {
      drag.node.classList.remove('is-dragged');
      drag.ghost.remove();
      marks.end();
      delete root.dataset.dragging;
      deps.busy(false);
    }
    drag = null;
    pressed = null;
  }
  /** Make the drop `ended` judged at the release. */
  function commit(ended: Drag): void {
    const { drop, order } = ended;
    if (drop?.kind === 'order') {
      if (order?.kind !== 'move') return;
      deps.edits.commit(moveRule(deps.edits.script(), ended.id, order.to));
    } else {
      const card = deps.flow()?.cards.get(ended.id);
      const active = card === undefined || drop === null ? null : startDrop(card, drop.inStart);
      if (active === null) return;
      deps.edits.commit(setRule(deps.edits.script(), ended.id, { setting: 'active', value: active }));
    }
    deps.spotlight([ended.id]);
    // The edit lays the column out again, which may take the pressed card and the keyboard with it.
    scroll.focus({ preventScroll: true });
  }

  scroll.addEventListener('pointerdown', (event) => {
    dropped = false;
    if (event.button !== LEFT_BUTTON || !(event.target instanceof Element)) return;
    const id = deps.cardAt(event.target);
    const grid = deps.grid();
    const place = id === undefined ? undefined : grid?.places.get(id);
    if (id === undefined || grid === null || !editable(grid.level) || place === undefined) return;
    const at = canvasPoint(canvas, event.clientX, event.clientY);
    const rect = cardRect(grid, place);
    pressed = {
      id,
      pointer: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      grab: { x: at.x - rect.x, y: at.y - rect.y },
    };
  });
  scroll.addEventListener('pointermove', (event) => {
    if (pressed === null || event.pointerId !== pressed.pointer) return;
    // A release this view never heard, outside it before the drag began: the press is over.
    if ((event.buttons & LEFT_HELD) === 0) {
      end();
      return;
    }
    client = { x: event.clientX, y: event.clientY };
    if (drag === null) {
      if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < DRAG_THRESHOLD_PX) return;
      begin();
      return;
    }
    follow.follow(event.clientX, event.clientY);
    moved();
  });
  scroll.addEventListener('pointerup', (event) => {
    if (pressed === null || event.pointerId !== pressed.pointer) return;
    client = { x: event.clientX, y: event.clientY };
    const ended = drag;
    if (ended !== null) judge(ended);
    end();
    if (ended === null) return;
    dropped = true;
    // Where the release makes no click, the next click is a card's own again.
    setTimeout(() => {
      dropped = false;
    });
    commit(ended);
  });
  scroll.addEventListener('pointercancel', end);
  scroll.addEventListener('lostpointercapture', () => {
    if (drag !== null) end();
  });
  // The click a drop makes on release is not a click on a card.
  root.addEventListener(
    'click',
    (event) => {
      if (!dropped) return;
      dropped = false;
      event.stopPropagation();
    },
    { capture: true },
  );
  return { cancel: end };
}
