import { LEFT_BUTTON, LEFT_HELD } from '../../controls/pointer-buttons.js';

/** A press and release this far apart on screen or nearer is a click; farther, a drag that jumps
 *  nowhere. In px. */
const CLICK_TOLERANCE_PX = 6;
/** A thing drawn smaller than this on the screen is never a target of the jump. In px. */
export const JUMP_TARGET_PX = 12;

export interface MapJumpDeps<Thing> {
  readonly canvas: HTMLCanvasElement;
  /** Whether the open stage has no tool of its own and nothing else holds the keys. */
  readonly jumps: () => boolean;
  /** Whether the map waits for a pick, which takes the click instead. */
  readonly picking: () => boolean;
  /** Whether a held Space gives the left button to grabbing the map. */
  readonly spaceGrabs: () => boolean;
  /** Whether a mark the open stage draws over the map at the client point takes the click before any
   *  thing under it. */
  readonly claims: (clientX: number, clientY: number) => boolean;
  /** The thing drawn front-most under the client point in a picture `leastPx` px or more on the screen;
   *  null for none. */
  readonly thingAt: (clientX: number, clientY: number, leastPx: number) => Thing | null;
  /** Open the stage that owns `thing` with it selected. */
  readonly jump: (thing: Thing) => void;
}

/**
 * A click with the selecting pointer of a stage without a tool of its own on a thing of another stage: a
 * press and release of the left button without a drag on a thing drawn {@link JUMP_TARGET_PX} or more. A pick
 * the map waits for takes the click; a press the camera takes for its Space grab or with another button held
 * jumps nowhere. Listens until `signal` aborts.
 */
export function watchMapJumps<Thing>(deps: MapJumpDeps<Thing>, signal: AbortSignal): void {
  const free = (): boolean => deps.jumps() && !deps.picking();
  let pressed: { readonly pointer: number; readonly x: number; readonly y: number } | null = null;
  deps.canvas.addEventListener(
    'pointerdown',
    (event) => {
      pressed =
        event.button === LEFT_BUTTON && event.buttons === LEFT_HELD && free() && !deps.spaceGrabs()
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
      if (!free() || deps.claims(event.clientX, event.clientY)) return;
      const thing = deps.thingAt(event.clientX, event.clientY, JUMP_TARGET_PX);
      if (thing !== null) deps.jump(thing);
    },
    { signal },
  );
}
