/** The pointer events that say which buttons are held. */
const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

/** Whether a pointer button is held anywhere in `root`'s window: a brush stroke, a drag or a press
 *  under way. Read off each pointer event's buttons, so a release outside the window is caught by the
 *  next move; a window losing the focus holds nothing. */
export function watchHeldPointer(root: Window, signal: AbortSignal): () => boolean {
  let held = false;
  const follow = (event: PointerEvent): void => {
    held = event.buttons !== 0;
  };
  for (const type of POINTER_EVENTS) root.addEventListener(type, follow, { capture: true, signal });
  root.addEventListener(
    'blur',
    () => {
      held = false;
    },
    { signal },
  );
  return () => held;
}
