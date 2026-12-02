/** The presses of the map no tool takes in the clean view. The camera listens to the mouse events, which
 *  still come, so its drag and its wheel go on. */
const HELD_PRESSES = ['pointerdown', 'pointerup', 'click', 'dblclick', 'auxclick', 'contextmenu'] as const;

export interface CleanViewDeps {
  readonly canvas: HTMLCanvasElement;
  /** Hides the editor's parts over the map and shows `hint` a moment; null shows them again. */
  readonly showHint: (hint: string | null) => void;
  readonly hint: string;
  /** The open stage's tool lets go of the map (true) or takes it up again (false). */
  readonly holdTools: (held: boolean) => void;
  /** The marks and the layers the editor draws over the world. */
  readonly showAids: (shown: boolean) => void;
}

export interface CleanView {
  shown(): boolean;
  /** Into the clean view, or back to the editor as it was. */
  toggle(): void;
}

/**
 * The clean view, for a screenshot: the world alone, every part of the editor and every mark over the map
 * hidden. No press of the map reaches a tool meanwhile, and the keyboard leaves the control that held it;
 * leaving gives both back.
 */
export function createCleanView(deps: CleanViewDeps, signal: AbortSignal): CleanView {
  let from: { readonly focus: Element | null } | null = null;
  /** The presses that began in the clean view, whose releases it keeps too. */
  const held = new Set<number>();
  const set = (on: boolean): void => {
    if ((from !== null) === on) return;
    if (on) {
      from = { focus: document.activeElement };
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    } else {
      const focus = from?.focus;
      from = null;
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus({ preventScroll: true });
    }
    deps.holdTools(on);
    deps.showAids(!on);
    deps.showHint(on ? deps.hint : null);
  };
  for (const type of HELD_PRESSES)
    window.addEventListener(
      type,
      (event) => {
        if (event.target !== deps.canvas) return;
        const pointer = event instanceof PointerEvent ? event.pointerId : null;
        if (from === null) {
          // A press begun in the clean view and let go of after it keeps its release from the tools too.
          if (type !== 'pointerup' || pointer === null || !held.delete(pointer)) return;
        } else if (type === 'pointerdown' && pointer !== null) held.add(pointer);
        else if (type === 'pointerup' && pointer !== null && !held.delete(pointer)) return;
        event.stopPropagation();
        if (type === 'contextmenu') event.preventDefault();
      },
      { capture: true, signal },
    );
  // A move with a button held would carry on a stroke begun before the clean view.
  window.addEventListener(
    'pointermove',
    (event) => {
      if (from !== null && event.target === deps.canvas && event.buttons !== 0) event.stopPropagation();
    },
    { capture: true, signal },
  );
  return {
    shown: () => from !== null,
    toggle: () => set(from === null),
  };
}
