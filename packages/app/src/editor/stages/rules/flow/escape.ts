/** What Esc pressed in the „Przebieg” window answers, one layer per press, innermost first. A menu or a
 *  drag of the flow answers Esc before the window hears it. */
export type FlowEscape = 'popover' | 'field' | 'focus' | 'pane' | 'link' | 'window';

/** The layers open in the window when Esc is pressed. */
export interface FlowLayers {
  /** A popover or dialog of the rule form is open, which the shell closes. */
  readonly popover: boolean;
  /** The keyboard is in a text field of the window. */
  readonly typing: boolean;
  /** One rule's neighbourhood shows. */
  readonly focus: boolean;
  /** The pane holds the rule form. */
  readonly pane: boolean;
  /** An arrow is selected. */
  readonly link: boolean;
}

export function flowEscape(layers: FlowLayers): FlowEscape {
  if (layers.popover) return 'popover';
  if (layers.typing) return 'field';
  if (layers.focus) return 'focus';
  if (layers.pane) return 'pane';
  if (layers.link) return 'link';
  return 'window';
}

/** Listen for Esc before anything else on the page while a drag of the flow lasts: it cancels the drag
 *  and no window or shell hears it. Returns the way to stop listening. */
export function escapeCancels(cancel: () => void): () => void {
  const listener = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };
  window.addEventListener('keydown', listener, { capture: true });
  return () => window.removeEventListener('keydown', listener, { capture: true });
}
