import { element } from '../../../../hud/dom/parts/dom.js';
import { createHudWindow } from '../../../../hud/dom/window.js';
import { messages } from '../../../../i18n/index.js';
import { LEFT_BUTTON } from '../../../controls/pointer-buttons.js';
import './floating-window.css';

/** A window's place and size in design px of the frame it stands in. */
export interface FloatingBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/** A window's least size, cut to a frame smaller than it. */
const leastIn = (least: FrameSize, frame: FrameSize): FrameSize => ({
  width: Math.min(least.width, frame.width),
  height: Math.min(least.height, frame.height),
});
const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high);

export type FrameSize = Pick<FloatingBox, 'width' | 'height'>;

/** `box` dragged in `frame`: its size between `least` and the frame, its whole head, `head` design px
 *  tall, inside the frame. */
export function keptBox(box: FloatingBox, least: FrameSize, frame: FrameSize, head: number): FloatingBox {
  const floor = leastIn(least, frame);
  const width = clamp(box.width, floor.width, frame.width);
  const height = clamp(box.height, floor.height, frame.height);
  const left = clamp(box.left, 0, frame.width - width);
  const top = clamp(box.top, 0, Math.max(0, frame.height - head));
  return { left, top, width, height };
}

/** `box` wholly inside `frame`, its size between `least` and the frame: where a window stands when
 *  it opens and whenever the frame changes size. */
export function fittedBox(box: FloatingBox, least: FrameSize, frame: FrameSize): FloatingBox {
  const floor = leastIn(least, frame);
  const width = clamp(box.width, floor.width, frame.width);
  const height = clamp(box.height, floor.height, frame.height);
  return {
    left: clamp(box.left, 0, frame.width - width),
    top: clamp(box.top, 0, frame.height - height),
    width,
    height,
  };
}

/** The edges and corners a window is sized by, as compass points. */
export const WINDOW_EDGES = ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'] as const;
export type WindowEdge = (typeof WINDOW_EDGES)[number];

/** `from` with `edge` dragged by (`dx`, `dy`) design px: the edges it names move, the others stay, and
 *  the box stays at least `least` and inside `frame`. */
export function resizedBox(
  from: FloatingBox,
  edge: WindowEdge,
  dx: number,
  dy: number,
  least: FrameSize,
  frame: FrameSize,
): FloatingBox {
  const floor = leastIn(least, frame);
  let left = from.left;
  let top = from.top;
  let right = from.left + from.width;
  let bottom = from.top + from.height;
  if (edge.includes('w')) left = clamp(left + dx, 0, right - floor.width);
  if (edge.includes('e')) right = clamp(right + dx, left + floor.width, frame.width);
  if (edge.includes('n')) top = clamp(top + dy, 0, bottom - floor.height);
  if (edge.includes('s')) bottom = clamp(bottom + dy, top + floor.height, frame.height);
  return { left, top, width: right - left, height: bottom - top };
}

export interface FloatingWindowSpec {
  readonly title: string;
  /** The frame the window stands over and is dragged inside. */
  readonly frame: HTMLElement;
  /** Where it stands, null to stand at `place`. */
  readonly box: FloatingBox | null;
  /** Where it stands without a box, read again whenever the frame changes size. */
  readonly place: () => FloatingBox;
  readonly least: FrameSize;
  readonly className: string;
  /** After a drag or a resize ended. */
  readonly moved: (box: FloatingBox) => void;
  /** After the close medallion or Esc closed it. */
  readonly closed: () => void;
  /** Esc pressed in the window, which a part of it may answer before the window closes: true when one
   *  took the press, preventing its default unless the shell is to answer it. */
  readonly escape?: (event: KeyboardEvent) => boolean;
}

/** A window over the editor that leaves the rest working: dragged by its head, sized by any edge or
 *  corner, kept in the frame as it changes size, closed by its medallion or Esc while the keyboard is
 *  in it. */
export interface FloatingWindow {
  readonly element: HTMLElement;
  /** Where the owner's controls stand in the head, before the close medallion. */
  readonly tools: HTMLElement;
  readonly body: HTMLElement;
  /** Where the window stands now. */
  box(): FloatingBox;
  /** Stand at `box`, kept in the frame, or at the spec's `place` for null. */
  moveTo(box: FloatingBox | null): void;
  isOpen(): boolean;
  open(): void;
  /** Close without telling `closed`. */
  close(): void;
  dispose(): void;
}

export function createFloatingWindow(spec: FloatingWindowSpec): FloatingWindow {
  const { frame } = spec;
  const frameSize = (): FrameSize => ({ width: frame.offsetWidth, height: frame.offsetHeight });
  let box = spec.box ?? spec.place();
  const window = createHudWindow(frame, {
    title: spec.title,
    closeLabel: messages().hud.shell.close,
    width: box.width,
    compact: true,
  });
  const root = window.element;
  root.classList.add('editor-floating', spec.className);
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', spec.title);
  const head = root.querySelector('.on-window__head');
  const close = root.querySelector('.on-window__close');
  if (!(head instanceof HTMLElement) || close === null) throw new Error('floating window: head missing');
  const tools = element('div', 'editor-floating__tools');
  close.before(tools);

  // A frame not laid out yet has no size to keep the window in.
  const laidOut = (): boolean => frame.offsetWidth > 0;
  let wanted = spec.box;
  const show = (next: FloatingBox): void => {
    box = next;
    root.style.left = `${box.left}px`;
    root.style.top = `${box.top}px`;
    root.style.width = `${box.width}px`;
    root.style.height = `${box.height}px`;
  };
  const fit = (): void => {
    if (!laidOut()) return;
    const size = frameSize();
    show(fittedBox(wanted ?? spec.place(), spec.least, size));
  };
  /** Client px over the frame's design px. */
  const scale = (): number => frame.getBoundingClientRect().width / frame.offsetWidth || 1;
  /** Design px from the window's top to its head's bottom, its rim included. */
  const headReach = (): number =>
    (head.getBoundingClientRect().bottom - root.getBoundingClientRect().top) / scale();

  /** A drag of `handle` that changes the box from where it began by the pointer's way in design px. */
  const dragging = (
    handle: HTMLElement,
    starts: (target: EventTarget | null) => boolean,
    change: (from: FloatingBox, dx: number, dy: number) => FloatingBox,
  ): void => {
    let start: { readonly x: number; readonly y: number; readonly box: FloatingBox } | null = null;
    handle.addEventListener('pointerdown', (event) => {
      if (event.button !== LEFT_BUTTON || !starts(event.target)) return;
      start = { x: event.clientX, y: event.clientY, box };
      handle.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    handle.addEventListener('pointermove', (event) => {
      if (start === null || !laidOut()) return;
      const by = scale();
      show(change(start.box, (event.clientX - start.x) / by, (event.clientY - start.y) / by));
    });
    handle.addEventListener('lostpointercapture', () => {
      if (start === null) return;
      start = null;
      wanted = box;
      spec.moved(box);
    });
  };
  // The head's own controls take their presses; the rest of it drags the window.
  dragging(
    head,
    (target) => target instanceof Element && target.closest('button, input, label') === null,
    (from, dx, dy) =>
      keptBox({ ...from, left: from.left + dx, top: from.top + dy }, spec.least, frameSize(), headReach()),
  );
  for (const edge of WINDOW_EDGES) {
    const handle = element('div', `editor-floating__edge editor-floating__edge--${edge}`);
    handle.setAttribute('aria-hidden', 'true');
    root.append(handle);
    dragging(
      handle,
      () => true,
      (from, dx, dy) => resizedBox(from, edge, dx, dy, spec.least, frameSize()),
    );
  }
  const framed = new ResizeObserver(() => {
    if (window.isOpen()) fit();
  });
  framed.observe(frame);

  const dismiss = (): void => {
    window.close();
    spec.closed();
  };
  window.onDismiss(spec.closed);
  root.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.defaultPrevented || spec.escape?.(event) === true) return;
    // The window was the innermost thing: the shell's Esc waits for the next press.
    event.preventDefault();
    dismiss();
  });

  return {
    element: root,
    tools,
    body: window.body,
    box: () => box,
    moveTo(next) {
      wanted = next;
      fit();
    },
    isOpen: () => window.isOpen(),
    open() {
      window.open();
      fit();
    },
    close: () => window.close(),
    dispose() {
      framed.disconnect();
      window.dispose();
    },
  };
}
