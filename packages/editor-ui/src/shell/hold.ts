/** The editor held still: its parts take no pointer, focus or key, and the shell's own keys ask
 *  `held` before they answer. */
export interface EditorHold {
  readonly held: boolean;
  set(held: boolean): void;
}

/** A hold over `parts`, the frame of the panels and the map's canvas. */
export function createEditorHold(parts: readonly HTMLElement[]): EditorHold {
  let held = false;
  return {
    get held() {
      return held;
    },
    set(next) {
      held = next;
      for (const part of parts) part.toggleAttribute('inert', next);
    },
  };
}
