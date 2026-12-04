import {
  derivedLink,
  drawableKinds,
  drawLink,
  type LinkKind,
  listedKinds,
} from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { escapeCancels } from '../escape.js';
import { cardRect, type FlowGrid } from '../layout.js';
import type { ViewPoint } from '../view.js';
import { createRubberBand, ruleUnder } from './band.js';
import { canvasPoint, createDragScroll, overView } from './drag.js';
import type { FlowEdits } from './editing.js';
import { type LinkMenu, openLinkMenu } from './link-menu.js';

export interface LinkDragDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly canvas: HTMLElement;
  /** The layer over the cards for the controls that keep their size on screen at every zoom. */
  readonly controls: HTMLElement;
  readonly scroll: HTMLElement;
  readonly grid: () => FlowGrid | null;
  readonly edits: FlowEdits;
  /** The mounted card of rule `id`. */
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** A link is being drawn or its menu is open, or neither any more. */
  readonly busy: (on: boolean) => void;
  /** Bring the cards of `ids` into view after an edit, the first before the rest, and flash them. */
  readonly spotlight: (ids: readonly RuleId[]) => void;
  /** A link that switches a rule off was drawn: the flow draws such links from now on. */
  readonly offDrawn: () => void;
}

/** Drawing a link from a card's handle: a rubber band to the pointer, then on a card a menu of the link
 *  it makes. Esc or a drop on no card draws nothing. */
export interface LinkDrag {
  start(from: RuleId, event: PointerEvent): void;
  cancel(): void;
}

export function createLinkDrag(deps: LinkDragDeps): LinkDrag {
  const { canvas, scroll } = deps;
  const rubber = createRubberBand();
  const band = rubber.element;
  const drawBand = rubber.draw;

  let from: RuleId | null = null;
  let source: ViewPoint = { x: 0, y: 0 };
  let pointer: { readonly x: number; readonly y: number } = { x: 0, y: 0 };
  let target: RuleId | null = null;
  let menu: LinkMenu | null = null;
  let stopEscape: (() => void) | null = null;
  const follow = createDragScroll(scroll, () => moved());

  /** Where the band ends on rule `id`'s card: its left edge's middle, or for the source itself the
   *  pointer. */
  function endOn(id: RuleId | null): ViewPoint {
    const grid = deps.grid();
    const place = id === null || id === from ? undefined : grid?.places.get(id);
    if (grid === null || place === undefined) return pointer;
    const rect = cardRect(grid, place);
    return { x: rect.x, y: rect.y + rect.h / 2 };
  }
  function markTarget(next: RuleId | null): void {
    if (next === target) return;
    if (target !== null) deps.card(target)?.classList.remove('is-target');
    target = next;
    if (next !== null) deps.card(next)?.classList.add('is-target');
  }
  let client = { x: 0, y: 0 };
  function moved(): void {
    pointer = canvasPoint(canvas, client.x, client.y);
    markTarget(overView(scroll, client.x, client.y) ? ruleUnder(deps.grid(), pointer) : null);
    drawBand(source, endOn(target), null);
  }

  const onMove = (event: PointerEvent): void => {
    client = { x: event.clientX, y: event.clientY };
    follow.follow(event.clientX, event.clientY);
    moved();
  };
  const onUp = (event: PointerEvent): void => {
    client = { x: event.clientX, y: event.clientY };
    moved();
    release();
    if (from === null || target === null) {
      end();
      return;
    }
    offer(from, target);
  };
  function release(): void {
    follow.stop();
    scroll.removeEventListener('pointermove', onMove);
    scroll.removeEventListener('pointerup', onUp);
    scroll.removeEventListener('lostpointercapture', onLost);
  }
  const onLost = (): void => {
    if (menu === null) end();
  };

  /** The menu of the links `drawer` may draw to `to`, at the drop. */
  function offer(drawer: RuleId, to: RuleId): void {
    stopEscape?.();
    stopEscape = null;
    const show = (kind: LinkKind | null): void => {
      if (kind === null) {
        drawBand(source, endOn(to), null);
        return;
      }
      // The band runs as the arrow the flow then draws: a wait points back at the waiting rule.
      const link = derivedLink(drawer, to, kind);
      const [a, b] = link.from === drawer ? [source, endOn(to)] : [endOn(to), source];
      drawBand(a, b, kind);
    };
    menu = openLinkMenu(deps.controls, pointer, {
      words: deps.words,
      kinds: listedKinds(drawer, to),
      offered: drawableKinds(deps.edits.index, drawer, to),
      pointed: show,
      chosen(kind) {
        menu = null;
        end();
        deps.edits.commit(drawLink(deps.edits.script(), drawer, to, kind));
        if (kind === 'off') deps.offDrawn();
        deps.spotlight([drawer, to]);
        scroll.focus({ preventScroll: true });
      },
      dismissed() {
        menu = null;
        end();
        scroll.focus({ preventScroll: true });
      },
    });
  }

  function end(): void {
    release();
    stopEscape?.();
    stopEscape = null;
    markTarget(null);
    band.remove();
    from = null;
    deps.busy(false);
  }

  return {
    start(id, event) {
      const grid = deps.grid();
      const place = grid?.places.get(id);
      if (grid === null || place === undefined) return;
      menu?.close();
      const rect = cardRect(grid, place);
      from = id;
      source = { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
      client = { x: event.clientX, y: event.clientY };
      deps.busy(true);
      canvas.append(band);
      scroll.setPointerCapture(event.pointerId);
      scroll.addEventListener('pointermove', onMove);
      scroll.addEventListener('pointerup', onUp);
      scroll.addEventListener('lostpointercapture', onLost);
      stopEscape = escapeCancels(end);
      moved();
    },
    cancel() {
      if (menu !== null) menu.close();
      else if (from !== null) end();
    },
  };
}
