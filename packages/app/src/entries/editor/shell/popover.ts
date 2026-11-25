import { element, setAttribute } from '../../../hud/dom/parts/dom.js';

/** Design px between a popover and its control, and between a popover and the frame's edge. */
const ANCHOR_GAP = 4;
const FRAME_EDGE = 8;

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
  dispose(): void;
}

export function createPopover(
  frame: HTMLElement,
  anchor: HTMLButtonElement,
  className: string,
  label: string,
  where: { readonly host?: HTMLElement; readonly hidden?: () => void } = {},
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
    const at = anchor.getBoundingClientRect();
    const below = (at.bottom - box.top) / scale + ANCHOR_GAP;
    const top =
      below + body.offsetHeight > frame.offsetHeight - FRAME_EDGE
        ? (at.top - box.top) / scale - body.offsetHeight - ANCHOR_GAP
        : below;
    const left = Math.min((at.left - box.left) / scale, frame.offsetWidth - body.offsetWidth - FRAME_EDGE);
    body.style.left = `${Math.max(FRAME_EDGE, left)}px`;
    body.style.top = `${Math.max(FRAME_EDGE, top)}px`;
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
    dispose: () => body.remove(),
  };
}
