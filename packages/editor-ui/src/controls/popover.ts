import { element, setAttribute } from '@open-northland/ui/parts/dom';

/** Design px between a popover and its control, and between a popover and the frame's edge. */
const ANCHOR_GAP = 4;
const FRAME_EDGE = 8;
/** Design px a popover cut to its room still keeps, about five entries of a list; only for less does
 *  its scrolled column move. Editor design value. */
const LEAST_ROOM = 240;

/**
 * A small panel under the control that opened it (above it when there is no room below), inside the
 * frame, next to its control in the focus order, or at the end of `host` where the control's own
 * container takes keys of its own. Opening it puts the focus on the panel itself, so no key presses a
 * control in it by accident; it closes when the focus leaves it, and tells `hidden` however it closed.
 * Its control again or Esc through its owner close it and hand the keyboard back to the control.
 */
export interface Popover {
  readonly body: HTMLElement;
  readonly open: boolean;
  toggle(): void;
  close(): void;
  /** Close it as what it stands beside goes out of view: the keyboard goes back to the control only from
   *  the popover itself, not from where the author took it meanwhile. */
  drop(): void;
  /** Fit an open popover again to its control and the room it has, after its content changed size. */
  place(): void;
  dispose(): void;
}

/** Where a popover stands beyond its control: the element it lives at the end of, the box it keeps
 *  inside, as a scrolled column's visible part (the frame by default), which scrolls the control up
 *  only where neither side has {@link LEAST_ROOM}, and what it tells once hidden. */
interface PopoverPlace {
  readonly host?: HTMLElement;
  readonly within?: () => HTMLElement;
  /** The focus is leaving the popover for elsewhere; false keeps it open. */
  readonly leaving?: () => boolean;
  readonly hidden?: () => void;
  /** What it stands beside rather than over: a popover that would cover it moves to its left. */
  readonly beside?: () => HTMLElement;
}

export function createPopover(
  frame: HTMLElement,
  anchor: HTMLButtonElement,
  className: string,
  label: string,
  where: PopoverPlace = {},
): Popover {
  const body = element('div', `editor-popover on-panel ${className}`);
  body.setAttribute('role', 'dialog');
  body.setAttribute('aria-label', label);
  body.tabIndex = -1;
  body.hidden = true;
  setAttribute(anchor, 'aria-expanded', 'false');
  if (where.host === undefined) anchor.after(body);
  else where.host.append(body);
  const place = (): void => {
    const box = frame.getBoundingClientRect();
    // The frame is a scaled plane: client px over its design px.
    const scale = box.width / frame.offsetWidth;
    const within = where.within?.();
    const area = within?.getBoundingClientRect() ?? box;
    const lowest = Math.min(frame.offsetHeight, (area.bottom - box.top) / scale) - FRAME_EDGE;
    const highest = Math.max(0, (area.top - box.top) / scale) + FRAME_EDGE;
    body.style.maxHeight = '';
    const height = body.offsetHeight;
    /** Where the control stands now, in design px of the frame. */
    const sides = () => {
      const at = anchor.getBoundingClientRect();
      const below = (at.bottom - box.top) / scale + ANCHOR_GAP;
      const above = (at.top - box.top) / scale - ANCHOR_GAP;
      return { at, below, above, roomBelow: lowest - below, roomAbove: above - highest };
    };
    let side = sides();
    // The column stays where the author left it: a popover too tall for either side is cut to the
    // roomier one. Only where neither side has the least room does the column take the control up, as
    // far as that room below it and the column's top allow; a scroll counts design px.
    const needed = Math.min(height, LEAST_ROOM);
    if (within !== undefined && needed > side.roomBelow && needed > side.roomAbove) {
      within.scrollTop += Math.min(needed - side.roomBelow, side.above - highest);
      side = sides();
    }
    const { at, below, above, roomBelow, roomAbove } = side;
    // Below, else above, else on the roomier side, cut to the room it has.
    const downward = height <= roomBelow || (height > roomAbove && roomBelow >= roomAbove);
    const room = downward ? roomBelow : roomAbove;
    if (height > room) body.style.maxHeight = `${Math.max(0, room)}px`;
    const top = downward ? below : above - Math.min(height, room);
    // Across, it keeps inside the box too, narrowed to it where it is wider.
    const leftmost = Math.max(0, (area.left - box.left) / scale) + FRAME_EDGE;
    const rightmost = Math.min(frame.offsetWidth, (area.right - box.left) / scale) - FRAME_EDGE;
    body.style.maxWidth = within === undefined ? '' : `${Math.max(0, rightmost - leftmost)}px`;
    let left = Math.max(leftmost, Math.min((at.left - box.left) / scale, rightmost - body.offsetWidth));
    const placedTop = Math.max(FRAME_EDGE, top);
    const beside = where.beside?.();
    if (beside !== undefined && !beside.hidden) {
      const kept = beside.getBoundingClientRect();
      const keptLeft = (kept.left - box.left) / scale;
      const covers =
        left + body.offsetWidth > keptLeft &&
        placedTop + body.offsetHeight > (kept.top - box.top) / scale &&
        placedTop < (kept.bottom - box.top) / scale;
      if (covers) left = Math.max(leftmost, keptLeft - ANCHOR_GAP - body.offsetWidth);
    }
    body.style.left = `${left}px`;
    body.style.top = `${placedTop}px`;
  };
  const hide = (): void => {
    if (body.hidden) return;
    body.hidden = true;
    setAttribute(anchor, 'aria-expanded', 'false');
    where.hidden?.();
  };
  // Focus moving to the control is its toggle's to handle.
  body.addEventListener('focusout', (event) => {
    const to = event.relatedTarget;
    if (to instanceof Node && (body.contains(to) || anchor.contains(to))) return;
    if (where.leaving?.() === false) return;
    hide();
  });
  const close = (): void => {
    if (body.hidden) return;
    hide();
    anchor.focus();
  };
  const show = (): void => {
    body.hidden = false;
    setAttribute(anchor, 'aria-expanded', 'true');
    place();
    body.focus();
  };
  return {
    body,
    get open() {
      return !body.hidden;
    },
    toggle: () => (body.hidden ? show() : close()),
    close,
    drop: () => (body.contains(document.activeElement) ? close() : hide()),
    place: () => {
      if (!body.hidden) place();
    },
    dispose: () => body.remove(),
  };
}
