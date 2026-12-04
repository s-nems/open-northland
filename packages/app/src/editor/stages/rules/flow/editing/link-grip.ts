import { namedEnd, type RuleLinkEnds, retargetLink, retargetOutcome } from '@open-northland/editor/rules';
import type { RuleId } from '@open-northland/map-format';
import { element, setTip } from '../../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../../i18n/editor/index.js';
import { LEFT_BUTTON } from '../../../../controls/pointer-buttons.js';
import { escapeCancels } from '../escape.js';
import { cardRect, type FlowGrid } from '../layout.js';
import type { LinkShape } from '../shapes.js';
import type { ViewPoint } from '../view.js';
import { createRubberBand, ruleUnder } from './band.js';
import { canvasPoint, createDragScroll, overView } from './drag.js';
import type { FlowEdits } from './editing.js';

export interface LinkGripDeps {
  readonly words: EditorMessages['rules']['flow'];
  readonly canvas: HTMLElement;
  /** The layer over the cards for the controls that keep their size on screen at every zoom. */
  readonly controls: HTMLElement;
  readonly scroll: HTMLElement;
  readonly grid: () => FlowGrid | null;
  readonly edits: FlowEdits;
  readonly card: (id: RuleId) => HTMLElement | undefined;
  /** A link end is being dragged, or no longer. */
  readonly busy: (on: boolean) => void;
  /** Bring the cards of `ids` into view after an edit and flash them. */
  readonly spotlight: (ids: readonly RuleId[]) => void;
  /** The link a drop is about to make out of the selected one, which stays selected. */
  readonly relinked: (link: RuleLinkEnds) => void;
}

/** The grip on the selected arrow's end at the rule its lines name: dragged onto another card it hooks
 *  the link there. A drop on no card, on the card it names or Esc changes nothing; a card the link may
 *  not reach shows refused and takes nothing. */
export interface LinkGrip {
  /** Stand on `link`'s named end, drawn as `shape`, or hide for null. */
  show(link: RuleLinkEnds | null, shape: LinkShape | null): void;
  cancel(): void;
}

export function createLinkGrip(deps: LinkGripDeps): LinkGrip {
  const { canvas, scroll } = deps;
  const grip = element('span', 'editor-flow__grip');
  grip.setAttribute('aria-hidden', 'true');
  setTip(grip, deps.words.relinkTip);
  grip.hidden = true;
  deps.controls.append(grip);
  const band = createRubberBand();
  let shown: { readonly link: RuleLinkEnds; readonly shape: LinkShape } | null = null;
  let drag: { readonly link: RuleLinkEnds; readonly fixed: ViewPoint; readonly head: boolean } | null = null;
  let target: { readonly id: RuleId; readonly allowed: boolean } | null = null;
  /** The card the pointer was last over, which `target` judged. */
  let probed: RuleId | null = null;
  let client = { x: 0, y: 0 };
  let stopEscape: (() => void) | null = null;
  const follow = createDragScroll(scroll, () => moved());

  function mark(next: typeof target): void {
    if (target !== null) deps.card(target.id)?.classList.remove('is-target', 'is-refused');
    target = next;
    if (next !== null) deps.card(next.id)?.classList.add(next.allowed ? 'is-target' : 'is-refused');
  }
  /** Where the band's moving end stands: on an allowed card in another column than the link's fixed
   *  end, its edge facing that end; else at the pointer, as a same-column arc enters a card from its
   *  gutter and no edge is the arc's. */
  function looseEnd(at: ViewPoint): ViewPoint {
    const grid = deps.grid();
    const place = target?.allowed === true ? grid?.places.get(target.id) : undefined;
    if (drag === null || grid === null || place === undefined) return at;
    const fixed = grid.places.get(drag.head ? drag.link.from : drag.link.to);
    if (fixed?.column === place.column) return at;
    const rect = cardRect(grid, place);
    return { x: drag.head ? rect.x : rect.x + rect.w, y: rect.y + rect.h / 2 };
  }
  function moved(): void {
    if (drag === null) return;
    const at = canvasPoint(canvas, client.x, client.y);
    const id = overView(scroll, client.x, client.y) ? ruleUnder(deps.grid(), at) : null;
    if (id !== probed) {
      // Asked once per card the pointer comes to, never per move.
      probed = id;
      const outcome = id === null ? 'same' : retargetOutcome(deps.edits.index, drag.link, id);
      mark(id === null || outcome === 'same' ? null : { id, allowed: outcome === 'allowed' });
    }
    const loose = looseEnd(at);
    if (drag.head) band.draw(drag.fixed, loose, drag.link.kind);
    else band.draw(loose, drag.fixed, drag.link.kind);
  }

  const onMove = (event: PointerEvent): void => {
    client = { x: event.clientX, y: event.clientY };
    follow.follow(event.clientX, event.clientY);
    moved();
  };
  const onUp = (event: PointerEvent): void => {
    client = { x: event.clientX, y: event.clientY };
    moved();
    const link = drag?.link;
    const to = target?.allowed === true ? target.id : null;
    end();
    if (link === undefined || to === null) return;
    const made = retargetLink(deps.edits.script(), deps.edits.index, link, to);
    if (made.kind !== 'edit') return;
    deps.relinked(made.link);
    deps.edits.commit(made.edit);
    deps.spotlight([made.link.from, made.link.to]);
    scroll.focus({ preventScroll: true });
  };
  function end(): void {
    follow.stop();
    stopEscape?.();
    stopEscape = null;
    scroll.removeEventListener('pointermove', onMove);
    scroll.removeEventListener('pointerup', onUp);
    scroll.removeEventListener('lostpointercapture', end);
    mark(null);
    probed = null;
    band.element.remove();
    if (drag === null) return;
    drag = null;
    grip.hidden = shown === null;
    deps.busy(false);
  }

  grip.addEventListener('pointerdown', (event) => {
    if (event.button !== LEFT_BUTTON || shown === null) return;
    event.preventDefault();
    event.stopPropagation();
    const head = namedEnd(shown.link) === 'to';
    drag = { link: shown.link, fixed: head ? shown.shape.start : shown.shape.end, head };
    client = { x: event.clientX, y: event.clientY };
    grip.hidden = true;
    deps.busy(true);
    canvas.append(band.element);
    scroll.setPointerCapture(event.pointerId);
    scroll.addEventListener('pointermove', onMove);
    scroll.addEventListener('pointerup', onUp);
    scroll.addEventListener('lostpointercapture', end);
    stopEscape = escapeCancels(end);
    moved();
  });
  // A press on the grip is never a click on the arrow or the card under it.
  for (const type of ['click', 'dblclick'] as const)
    grip.addEventListener(type, (event) => event.stopPropagation());

  return {
    show(link, shape) {
      shown = link === null || shape === null ? null : { link, shape };
      grip.hidden = shown === null || drag !== null;
      if (shown === null) return;
      const at = namedEnd(shown.link) === 'to' ? shown.shape.end : shown.shape.start;
      grip.style.left = `${at.x}px`;
      grip.style.top = `${at.y}px`;
    },
    cancel: end,
  };
}
