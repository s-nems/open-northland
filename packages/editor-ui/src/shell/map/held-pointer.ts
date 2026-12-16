/** The pointer events that say which buttons a pointer holds. */
const POINTER_EVENTS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const;

/** Whether any pointer holds a button anywhere in `root`'s window: a brush stroke, a drag or a press
 *  under way. Each pointer is followed by its own events, so lifting a second finger leaves the first
 *  one's stroke held; a pointer released outside the window lets go at its next move, and a window
 *  losing the focus holds nothing. */
export function watchHeldPointer(root: Window, signal: AbortSignal): () => boolean {
  const held = new Set<number>();
  const follow = (event: PointerEvent): void => {
    if (event.buttons !== 0) held.add(event.pointerId);
    else held.delete(event.pointerId);
  };
  for (const type of POINTER_EVENTS) root.addEventListener(type, follow, { capture: true, signal });
  root.addEventListener('blur', () => held.clear(), { signal });
  return () => held.size > 0;
}
