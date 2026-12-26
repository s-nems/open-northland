import type { UiCue } from '@open-northland/audio';

/**
 * The GUI clicks the unit controls answer with. A fresh formation query delays only its own press's
 * confirmation, not later selection feedback. `readOnly` tells a session that takes no orders: each one
 * fails where it is sent, so none of them confirms.
 */
export function createOrderFeedback(
  play: ((kind: UiCue) => void) | undefined,
  readOnly: () => boolean = () => false,
): {
  /** The click of a selection or a button. */
  cue(kind: UiCue): void;
  /** The click of an order. */
  orderCue(kind: UiCue): void;
  deferGroundConfirmation(): () => void;
} {
  let deferred: { requested: boolean } | undefined;
  const cue = (kind: UiCue): void => {
    if (kind === 'confirm' && deferred !== undefined) {
      deferred.requested = true;
      deferred = undefined;
    } else play?.(kind);
  };
  return {
    cue,
    orderCue: (kind) => {
      if (kind !== 'confirm' || !readOnly()) cue(kind);
    },
    deferGroundConfirmation: () => {
      const press = { requested: false };
      deferred = press;
      // The caller acknowledges input synchronously. Other input after that press keeps its own cue.
      queueMicrotask(() => {
        if (deferred === press) deferred = undefined;
      });
      return () => {
        if (press.requested) play?.('confirm');
      };
    },
  };
}
