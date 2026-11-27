const LEFT_BUTTON = 0;
/** The left button alone in a pointer event's `buttons`. */
const LEFT_HELD = 1;
/** A press and release this far apart on screen or nearer is a click; farther, a drag that jumps
 *  nowhere. In px. */
const CLICK_TOLERANCE_PX = 6;
/** A thing drawn smaller than this on the screen is never a target of the jump (UI.md "Mouse"). In px. */
export const JUMP_TARGET_PX = 12;

export interface MapJumpDeps {
  readonly canvas: HTMLCanvasElement;
  /** Whether a click on the map may jump now: the open stage has no tool of its own and the map waits
   *  for no pick. */
  readonly jumps: () => boolean;
  /** Whether a held Space gives the left button to grabbing the map. */
  readonly spaceGrabs: () => boolean;
  /** Jump to what is drawn under the client point, if anything. */
  readonly jumpAt: (clientX: number, clientY: number) => void;
}

/**
 * A click with the selecting pointer of a stage without a tool of its own on a thing of another stage
 * (UI.md "Mouse", SPEC.md "Shell"): a press and release of the left button without a drag, which
 * `jumpAt` answers. A press the camera takes for its Space grab or with another button held jumps
 * nowhere. Listens until `signal` aborts.
 */
export function watchMapJumps(deps: MapJumpDeps, signal: AbortSignal): void {
  let pressed: { readonly pointer: number; readonly x: number; readonly y: number } | null = null;
  deps.canvas.addEventListener(
    'pointerdown',
    (event) => {
      pressed =
        event.button === LEFT_BUTTON && event.buttons === LEFT_HELD && deps.jumps() && !deps.spaceGrabs()
          ? { pointer: event.pointerId, x: event.clientX, y: event.clientY }
          : null;
    },
    { signal },
  );
  deps.canvas.addEventListener(
    'pointerup',
    (event) => {
      const press = pressed;
      pressed = null;
      if (press === null || press.pointer !== event.pointerId || event.button !== LEFT_BUTTON) return;
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > CLICK_TOLERANCE_PX) return;
      if (deps.jumps()) deps.jumpAt(event.clientX, event.clientY);
    },
    { signal },
  );
}
