import { element, setAttribute } from '../../../hud/dom/parts/dom.js';

/** Design px between a popover and its control, and between a popover and the frame's edge. */
const ANCHOR_GAP = 4;
const FRAME_EDGE = 8;

/**
 * A small panel under the control that opened it (above it when there is no room below), inside the
 * frame. A press outside it closes it; its control again or Esc through its owner close it and hand the
 * keyboard back to the control.
 */
export interface Popover {
  readonly body: HTMLElement;
  readonly open: boolean;
  toggle(): void;
  close(): void;
  dispose(): void;
}

export function createPopover(frame: HTMLElement, anchor: HTMLButtonElement, className: string): Popover {
  const body = element('div', `editor-popover on-panel ${className}`);
  body.hidden = true;
  setAttribute(anchor, 'aria-expanded', 'false');
  frame.append(body);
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
    body.hidden = true;
    setAttribute(anchor, 'aria-expanded', 'false');
    window.removeEventListener('pointerdown', outside, true);
  };
  // A press elsewhere keeps the keyboard where the press puts it.
  const outside = (event: PointerEvent): void => {
    if (!(event.target instanceof Node)) return;
    if (!body.contains(event.target) && !anchor.contains(event.target)) hide();
  };
  const close = (): void => {
    if (body.hidden) return;
    hide();
    anchor.focus();
  };
  const show = (): void => {
    body.hidden = false;
    setAttribute(anchor, 'aria-expanded', 'true');
    place();
    window.addEventListener('pointerdown', outside, true);
    body.querySelector<HTMLElement>('button, input')?.focus();
  };
  return {
    body,
    get open() {
      return !body.hidden;
    },
    toggle: () => (body.hidden ? show() : close()),
    close,
    dispose() {
      window.removeEventListener('pointerdown', outside, true);
      body.remove();
    },
  };
}
