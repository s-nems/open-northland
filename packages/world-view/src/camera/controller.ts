import { setCanvasCursor } from '@open-northland/client-shell/cursors/element';
import { cursorConfined } from '@open-northland/client-shell/page/cursor-confine';
import type { Camera, Viewport, WorldBounds } from '@open-northland/render';
import { isFieldKey } from '@open-northland/ui/hotkeys';
import { bindingFromKeyboardEvent, type KeyBindings } from '@open-northland/ui/keybindings';
import type { CameraGestures } from './camera-gestures.js';
import { createDragCapture } from './drag-capture.js';
import {
  type CameraTuning,
  clampCameraToBounds,
  DEBUG_MIN_ZOOM,
  DEFAULT_CAMERA_TUNING,
  edgeExitPoint,
  edgePanVelocity,
  GAME_ZOOM_RANGE,
  HUD_EDGE_SCROLL_REACH,
  integerZoomLevels,
  type MapReach,
  NO_VIEW_INSETS,
  nearestZoomLevel,
  panCamera,
  stepZoomLevel,
  stepZoomToward,
  type ViewInsets,
  type ZoomRange,
  zoomCameraAt,
} from './pan-zoom.js';
import { clientToScreen, screenScale } from './screen-scale.js';

/**
 * App-layer DOM controller wrapping the pure pan and zoom reducers around live input. The deterministic
 * `?shot` entry never installs it, so a reproducible PNG is unaffected.
 */

/** Per-wheel-notch zoom factor (one notch in multiplies, one out divides). */
const WHEEL_ZOOM_STEP = 1.1;
/** Approximation: ms one integer zoom level step holds off the next, so a trackpad's stream of small
 *  wheel events walks the levels at a readable pace instead of leaping to a bound. */
const LEVEL_STEP_COOLDOWN_MS = 150;
/** Max wall-clock ms one held-key pan step integrates - a backgrounded tab resumes smoothly, not with a lurch. */
const MAX_PAN_STEP_MS = 100;
const LEFT_BUTTON = 0;
const MIDDLE_BUTTON = 1;
const SPACE_CODE = 'Space';
/** A dialog shown modally makes the map beneath it inert. Not `:modal` alone, which a fullscreen element
 *  matches too. */
const MODAL_DIALOG = 'dialog:modal';

type PanAction = 'panLeft' | 'panRight' | 'panUp' | 'panDown';
const PAN_ACTIONS: readonly PanAction[] = ['panLeft', 'panRight', 'panUp', 'panDown'];
/** Original behavior: the numpad scrolls beside the bindable pan keys, its corners diagonally. Fixed, but a
 *  numpad key the player bound to another action is that action's alone. */
const NUMPAD_PAN: Readonly<Record<string, readonly PanAction[]>> = {
  Numpad8: ['panUp'],
  Numpad2: ['panDown'],
  Numpad4: ['panLeft'],
  Numpad6: ['panRight'],
  Numpad7: ['panUp', 'panLeft'],
  Numpad9: ['panUp', 'panRight'],
  Numpad1: ['panDown', 'panLeft'],
  Numpad3: ['panDown', 'panRight'],
};

export interface CameraController {
  camera(): Camera;
  readonly gestures: CameraGestures;
  /** Apply camera input preferences immediately, including to an in-flight middle drag. */
  setInputSettings(settings: CameraInputSettings): void;
  /**
   * Set the map's projected bounds (render's `WorldBounds`, as the minimap reads them) the view clamps
   * to, and clamp the current camera at once; `null` removes the limit.
   */
  setMapBounds(bounds: WorldBounds | null): void;
  /**
   * The canvas's edges an interface covers, in screen px. The bounds, the zoom steps and the view's
   * centre count from the rest, and the world point at that centre stays there as the edges change.
   */
  setViewInsets(insets: ViewInsets): void;
  /** Apply changed shortcuts immediately and release any key held under the previous mapping. */
  setBindings(bindings: KeyBindings): void;
  /** Apply held-arrow-key panning for a wall-clock delta in ms; call once per frame. */
  update(dtMs: number): void;
  /** One wheel notch in (+1) or out (-1) about the uncovered view's centre, for zoom keys and buttons. */
  zoomStep(direction: 1 | -1): void;
  /** Zoom to `scale` at once about the uncovered view's centre, within the view's range. */
  zoomTo(scale: number): void;
  /** Move the view so world point `(x, y)` stands at the uncovered view's centre. */
  centreOn(x: number, y: number): void;
  /** The world box the uncovered part of the view shows. */
  uncoveredView(): Viewport;
  /** Replace the frame outright; an in-flight drag keeps panning from the new frame. */
  jumpTo(next: Camera): void;
  /** Lower the zoom-out floor to {@link DEBUG_MIN_ZOOM}; relocking snaps a wider view back to the
   *  range's floor about the uncovered view's centre. */
  setZoomOutUnlocked(unlocked: boolean): void;
  /** Suspend camera gestures and discard held, dragged, edge-pan, and glide state. */
  setSuspended(suspended: boolean): void;
  /**
   * Claim a client point for the HUD so wheel zoom, dragging and a held Space yield to its controls and
   * edge scrolling narrows to {@link HUD_EDGE_SCROLL_REACH}. `null` clears the guard.
   */
  setPointerGuard(guard: ((clientX: number, clientY: number) => boolean) | null): void;
  /** Hold edge scrolling while a HUD gesture steers the camera itself; `null` clears. */
  setEdgeHold(hold: (() => boolean) | null): void;
  /** Whether a held Space gives the left button to grabbing the map now. */
  spaceGrabs(): boolean;
  dispose(): void;
}

export interface CameraInputSettings {
  readonly keyboardScrollSpeed: number;
  readonly edgeScrollSpeed: number;
  readonly dragScrollSpeed: number;
  readonly edgeScrollEnabled: boolean;
  readonly invertDragScroll: boolean;
  /** Zoom only to {@link integerZoomLevels}, jumping instead of gliding. */
  readonly integerScaling: boolean;
}

/** What a view asks of its camera beyond the game's world view. */
export interface CameraViewOptions {
  /** The game's {@link GAME_ZOOM_RANGE} when absent. */
  readonly zoom?: ZoomRange;
  /** The left button drags the view while Space is held over it, and the cursor shows the grab. The
   *  game leaves Space to its own binding. */
  readonly spaceDrag?: boolean;
  /** Every drag grabs the map: the point under the cursor stays under it and the cursor shows, whatever
   *  the game's drag-scroll speed and direction. */
  readonly grabDrag?: boolean;
  /** A zoom step that would pass this scale stops on it, so the steps find their way back to it. */
  readonly stepStop?: number;
  /** Which part of the view the camera limit keeps over the map: the whole uncovered view (`'view'`,
   *  the default) or only its centre (`'centre'`), so a map edge can be panned to the middle of the
   *  screen. */
  readonly mapReach?: MapReach;
}

/** A scale within this of a view's step stop counts as on it, so a key step from a wheel zoom that ended
 *  a hair short of the stop leaves it instead of landing back on it. */
const STEP_STOP_SNAP = 0.005;

/** CSS px a display-covering window may fall short of the screen by, for page-zoom rounding. */
const DISPLAY_FIT_SLACK = 1;

/** True when the window fills its display, as in browser or desktop fullscreen, so no other window
 *  borders it on this display. */
function windowCoversDisplay(): boolean {
  return (
    window.innerWidth >= window.screen.width - DISPLAY_FIT_SLACK &&
    window.innerHeight >= window.screen.height - DISPLAY_FIT_SLACK
  );
}

/** The wheel's delta, positive zooming in. Held Shift turns a mouse wheel into horizontal scroll on
 *  macOS (`deltaY` 0, the notch in `deltaX`), so that delta stands in for it. */
function wheelZoomDelta(e: WheelEvent): number {
  return -(e.deltaY !== 0 ? e.deltaY : e.deltaX);
}

/** `resolution` reads the owning renderer's live device px per screen px, needed to map mouse deltas on
 *  a HiDPI canvas; a captured value would go stale when a DPR change re-sizes the renderer. */
export function createCameraController(
  canvas: HTMLCanvasElement,
  initial: Camera,
  resolution: () => number,
  bindings: KeyBindings,
  inputSettings: CameraInputSettings,
  options: CameraViewOptions = {},
): CameraController {
  const zoomRange = options.zoom ?? GAME_ZOOM_RANGE;
  const mapReach = options.mapReach ?? 'view';
  let cam: Camera = initial;
  let activeBindings = bindings;
  let activeInputSettings = inputSettings;
  const tuning: CameraTuning = DEFAULT_CAMERA_TUNING;
  // Null until an entry hands in the map's projected bounds; the clamp then guards every pan, zoom and
  // jump assignment below. The viewport size in screen px matches the space `onLevel` zooms about.
  let mapBounds: WorldBounds | null = null;
  let insets: ViewInsets = NO_VIEW_INSETS;
  const clampCam = (next: Camera): Camera => {
    if (mapBounds === null) return next;
    const res = resolution();
    return clampCameraToBounds(next, mapBounds, canvas.width / res, canvas.height / res, insets, mapReach);
  };
  /** The middle of the canvas part no interface covers, in screen px. */
  const viewCentre = (): { x: number; y: number } => {
    const res = resolution();
    return {
      x: (insets.left + canvas.width / res - insets.right) / 2,
      y: (insets.top + canvas.height / res - insets.bottom) / 2,
    };
  };
  const panActionFor = (event: KeyboardEvent): PanAction | undefined => {
    const binding = bindingFromKeyboardEvent(event);
    return binding === null ? undefined : PAN_ACTIONS.find((action) => activeBindings[action] === binding);
  };
  const held = new Set<PanAction>();
  const heldNumpad = new Set<string>();
  const numpadPans = (e: KeyboardEvent): boolean => {
    if (NUMPAD_PAN[e.code] === undefined || e.ctrlKey || e.altKey || e.metaKey) return false;
    const binding = bindingFromKeyboardEvent(e);
    return !Object.values(activeBindings).some((bound) => bound === binding);
  };
  let dragging = false;
  // The button whose release ends the drag scroll it started.
  let dragButton = MIDDLE_BUTTON;
  let spaceHeld = false;
  let pointerGuard: ((clientX: number, clientY: number) => boolean) | null = null;
  let edgeHold: (() => boolean) | null = null;
  // The clamped scale the wheel glide eases toward, anchored at the last wheel cursor in screen px, so
  // a burst of notches magnifies smoothly about one point.
  let targetScale = initial.scale ?? 1;
  // The range in force: the view's, or a floor the admin tools lowered.
  let range: ZoomRange = zoomRange;
  let zoomAnchorX = 0;
  let zoomAnchorY = 0;
  let lastLevelStepMs = Number.NEGATIVE_INFINITY;
  // Rebuilt only when the resolution or the zoom-out floor moves, since `onLevel` runs every frame.
  let levelsKey = { resolution: 0, range };
  let levels: readonly number[] = [];
  const zoomLevels = (): readonly number[] => {
    const res = resolution();
    if (levelsKey.resolution !== res || levelsKey.range !== range) {
      levelsKey = { resolution: res, range };
      levels = integerZoomLevels(res, range);
    }
    return levels;
  };
  /** `next` on an integer zoom level about the uncovered view's centre when the mode is on; else unchanged. */
  const onLevel = (next: Camera): Camera => {
    if (!activeInputSettings.integerScaling) return next;
    const scale = next.scale ?? 1;
    const level = nearestZoomLevel(zoomLevels(), scale);
    if (level === scale) return next;
    const centre = viewCentre();
    return zoomCameraAt(next, level / scale, centre.x, centre.y, range);
  };
  // The edge-scroll probe: the last `mousemove` sample in client px, whatever element it hit, so HUD
  // chrome along a screen edge still scrolls. Pinned to the edge a cursor left a display-covering window
  // through, and null after a blur, after leaving a smaller window or before any move.
  let pointerSample: { readonly x: number; readonly y: number } | null = null;
  let suspended = false;
  const endDrag = (): void => {
    dragging = false;
    dragCapture.end();
  };
  const grabDrag = options.grabDrag === true;
  const dragCapture = createDragCapture(canvas, endDrag, !grabDrag);

  const beginDrag = (e: MouseEvent): void => {
    if (suspended) return;
    dragging = true;
    dragButton = e.button;
    dragCapture.begin(e.clientX, e.clientY);
    // Suppresses the middle-click autoscroll widget, and tells a left-button tool the press is taken.
    e.preventDefault();
  };
  const pressDrag = (e: MouseEvent): void => {
    if (e.button === MIDDLE_BUTTON) beginDrag(e);
  };
  const onMouseDown = (e: MouseEvent): void => {
    if (e.button !== MIDDLE_BUTTON && !(e.button === LEFT_BUTTON && spaceHeld)) return;
    // After the button: the guard's hit test lays out what the press's own handlers changed.
    if (pointerGuard?.(e.clientX, e.clientY) === true) return;
    beginDrag(e);
  };
  // The page cannot hold the cursor inside the window. One that leaves a window covering its display
  // went to another display, so it keeps scrolling as if pressed against the edge it crossed until it
  // returns or focus moves; leaving a smaller window lands on another application and disarms, unless
  // the desktop shell holds the cursor and puts it back at that edge. Above the page is the title bar.
  const pinToExitEdge = (clientX: number, clientY: number): void => {
    if (!windowCoversDisplay() && (!cursorConfined() || clientY < 0)) {
      pointerSample = null;
      return;
    }
    const { rect } = screenScale(canvas, resolution());
    const exit = edgeExitPoint(clientX - rect.left, clientY - rect.top, rect.width, rect.height);
    pointerSample = { x: exit.x + rect.left, y: exit.y + rect.top };
  };
  const onMouseMove = (e: MouseEvent): void => {
    if (suspended) return;
    // Every move re-arms the probe, because `mouseenter` fires only on a boundary crossing and a refocus
    // gets none. A held button keeps moves coming from beyond the window, which pin like an exit.
    if (e.clientX < 0 || e.clientY < 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      pinToExitEdge(e.clientX, e.clientY);
    } else {
      pointerSample = { x: e.clientX, y: e.clientY };
    }
    if (!dragging) return;
    const { sx, sy } = screenScale(canvas, resolution());
    const direction = !grabDrag && activeInputSettings.invertDragScroll ? -1 : 1;
    const speed = grabDrag ? 1 : activeInputSettings.dragScrollSpeed;
    const { dx, dy } = dragCapture.step(e);
    cam = clampCam(panCamera(cam, dx * sx * speed * direction, dy * sy * speed * direction));
  };
  const onMouseUp = (e: MouseEvent): void => {
    if (dragging && e.button === dragButton) endDrag();
  };
  // A null `relatedTarget` marks leaving the window; moves between page elements carry one.
  const onMouseOut = (e: MouseEvent): void => {
    if (e.relatedTarget !== null || pointerSample === null) return;
    pinToExitEdge(e.clientX, e.clientY);
  };
  /** `notches` about screen point `(x, y)`, positive zooming in: a level jump under integer scaling, else
   *  a glide retarget. */
  const zoomNotches = (notches: number, x: number, y: number): void => {
    if (activeInputSettings.integerScaling) {
      const scale = cam.scale ?? 1;
      const level = stepZoomLevel(zoomLevels(), scale, notches > 0 ? 1 : -1);
      cam = clampCam(zoomCameraAt(cam, level / scale, x, y, range));
      targetScale = cam.scale ?? 1;
      return;
    }
    // Retarget the glide rather than zoom outright, so stacked notches read as one magnification.
    glideTo(targetScale * WHEEL_ZOOM_STEP ** notches, x, y);
  };
  const glideTo = (scale: number, x: number, y: number): void => {
    targetScale = Math.min(range.max, Math.max(range.min, scale));
    zoomAnchorX = x;
    zoomAnchorY = y;
  };
  const wheelZoom = (e: WheelEvent): void => {
    if (suspended) return;
    e.preventDefault(); // don't scroll the page
    const delta = wheelZoomDelta(e);
    if (delta === 0) return;
    if (activeInputSettings.integerScaling) {
      if (e.timeStamp - lastLevelStepMs < LEVEL_STEP_COOLDOWN_MS) return;
      lastLevelStepMs = e.timeStamp;
    }
    const { x, y } = clientToScreen(canvas, resolution(), e.clientX, e.clientY);
    zoomNotches(Math.sign(delta), x, y);
  };
  const onWheel = (e: WheelEvent): void => {
    // The event is left for the claiming panel's own handler, which scrolls its list and preventDefaults.
    if (!pointerGuard?.(e.clientX, e.clientY)) wheelZoom(e);
  };
  const holdPanKey = (e: KeyboardEvent): boolean => {
    // A focused control that took the key (a tab strip's arrows) keeps it from the camera.
    if (suspended || e.defaultPrevented || isFieldKey(e)) return false;
    const action = panActionFor(e);
    if (action !== undefined) held.add(action);
    else if (numpadPans(e)) heldNumpad.add(e.code);
    else return false;
    e.preventDefault(); // arrow keys (the default bindings) would otherwise scroll the page
    return true;
  };
  const setSpaceHeld = (next: boolean): void => {
    spaceHeld = next;
    // The cursor shows the grab a press would take; a running drag shows its own.
    setCanvasCursor(canvas, 'grab', next ? 'grab' : null);
  };
  // A modal window, a text field and a control the keyboard focused keep Space wherever the pointer is,
  // as Tab then Space presses a button on any page; a HUD control under the pointer keeps it too. A
  // control the mouse last clicked does not, so Space over the map grabs it rather than pressing that
  // control again.
  const holdSpace = (e: KeyboardEvent): void => {
    if (options.spaceDrag !== true || e.code !== SPACE_CODE || suspended || e.defaultPrevented) return;
    if (isFieldKey(e) || document.querySelector(MODAL_DIALOG) !== null) return;
    const focused = document.activeElement;
    if (focused instanceof HTMLElement && !focused.contains(canvas) && focused.matches(':focus-visible'))
      return;
    if (pointerSample !== null && pointerGuard?.(pointerSample.x, pointerSample.y) === true) return;
    if (!spaceHeld) setSpaceHeld(true);
    e.preventDefault();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    if (!holdPanKey(e)) holdSpace(e);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    if (e.code === SPACE_CODE && spaceHeld) setSpaceHeld(false);
    heldNumpad.delete(e.code);
    const releasedModifier = e.code.startsWith('Control')
      ? 'Ctrl'
      : e.code.startsWith('Shift')
        ? 'Shift'
        : e.code.startsWith('Alt')
          ? 'Alt'
          : e.code.startsWith('Meta')
            ? 'Meta'
            : null;
    for (const action of PAN_ACTIONS) {
      const binding = activeBindings[action];
      if (binding === null) continue;
      const parts = binding.split('+');
      const usesReleasedModifier =
        releasedModifier !== null &&
        (parts.includes(releasedModifier) ||
          (parts.includes('Primary') && (releasedModifier === 'Ctrl' || releasedModifier === 'Meta')));
      if (parts.at(-1) === e.code || usesReleasedModifier) held.delete(action);
    }
  };
  // Losing focus mid-gesture drops the keyup or mouseup, which would leave a key stuck in `held` or
  // `dragging` stuck true.
  const onBlur = (): void => {
    held.clear();
    heldNumpad.clear();
    if (spaceHeld) setSpaceHeld(false);
    endDrag();
    pointerSample = null;
  };

  cam = onLevel(cam);
  targetScale = cam.scale ?? 1;

  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('mouseout', onMouseOut);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);

  return {
    camera: () => cam,
    gestures: { key: holdPanKey, press: pressDrag, wheel: wheelZoom },
    setInputSettings: (next) => {
      activeInputSettings = next;
      cam = clampCam(onLevel(cam));
      targetScale = cam.scale ?? 1;
    },
    setMapBounds: (bounds) => {
      mapBounds = bounds;
      cam = clampCam(cam);
    },
    setViewInsets: (next) => {
      const before = viewCentre();
      insets = next;
      const after = viewCentre();
      cam = clampCam(panCamera(cam, after.x - before.x, after.y - before.y));
    },
    setBindings: (next) => {
      activeBindings = next;
      held.clear();
      heldNumpad.clear();
    },
    jumpTo: (next) => {
      cam = clampCam(onLevel(next));
      // Retargeted, so a jump never carries the old glide into the new view.
      targetScale = cam.scale ?? 1;
    },
    setZoomOutUnlocked: (unlocked) => {
      range = unlocked ? { min: DEBUG_MIN_ZOOM, max: zoomRange.max } : zoomRange;
      targetScale = Math.max(range.min, targetScale);
      const scale = cam.scale ?? 1;
      if (scale >= range.min) return;
      const centre = viewCentre();
      cam = clampCam(onLevel(zoomCameraAt(cam, range.min / scale, centre.x, centre.y, range)));
      targetScale = cam.scale ?? 1;
    },
    setSuspended: (next) => {
      suspended = next;
      if (!next) return;
      held.clear();
      heldNumpad.clear();
      if (spaceHeld) setSpaceHeld(false);
      endDrag();
      pointerSample = null;
      targetScale = cam.scale ?? 1;
    },
    setPointerGuard: (guard) => {
      pointerGuard = guard;
    },
    setEdgeHold: (hold) => {
      edgeHold = hold;
    },
    spaceGrabs: () => spaceHeld,
    update: (dtMs) => {
      if (suspended) return;
      const dt = Math.min(dtMs, MAX_PAN_STEP_MS);
      // A display or render-scale change moves the device px under a level, so it is checked per frame.
      const settled = clampCam(onLevel(cam));
      if (settled !== cam) {
        cam = settled;
        targetScale = cam.scale ?? 1;
      }
      if (targetScale !== (cam.scale ?? 1)) {
        cam = clampCam(
          stepZoomToward(cam, targetScale, zoomAnchorX, zoomAnchorY, dt, tuning.zoomGlideRate, range),
        );
      }
      // Pan velocity in screen px/s, applied directly with no ramp-up or glide-out, so the pan starts
      // and stops with the input. Scroll convention: an input reveals the world in its direction, so
      // looking right slides the world left and shrinks the offset.
      let desiredX = 0;
      let desiredY = 0;
      const keyboardSpeed = tuning.arrowPanSpeed * activeInputSettings.keyboardScrollSpeed;
      const panning = (action: PanAction): boolean => {
        if (held.has(action)) return true;
        for (const code of heldNumpad) if (NUMPAD_PAN[code]?.includes(action) === true) return true;
        return false;
      };
      if (panning('panLeft')) desiredX += keyboardSpeed;
      if (panning('panRight')) desiredX -= keyboardSpeed;
      if (panning('panUp')) desiredY += keyboardSpeed;
      if (panning('panDown')) desiredY -= keyboardSpeed;
      // Edge scroll is suppressed while the window is unfocused and while a drag steers the camera (a
      // middle-drag or an edge hold). HUD surfaces over the margin only narrow it, so chrome along an
      // edge never blocks scrolling. A left-drag marquee is deliberately not suppressed, so dragging a
      // selection box into the margin pans under it.
      if (
        activeInputSettings.edgeScrollEnabled &&
        pointerSample &&
        !dragging &&
        edgeHold?.() !== true &&
        document.hasFocus()
      ) {
        const { sx, sy, rect } = screenScale(canvas, resolution());
        const x = pointerSample.x - rect.left;
        const y = pointerSample.y - rect.top;
        if (x >= 0 && y >= 0 && x <= rect.width && y <= rect.height) {
          let edge = edgePanVelocity(x, y, rect.width, rect.height, tuning.edgeScrollSpeed);
          // The guard hit-tests the page, so it runs only for a pointer already inside the margin.
          if ((edge.vx !== 0 || edge.vy !== 0) && pointerGuard?.(pointerSample.x, pointerSample.y) === true) {
            edge = edgePanVelocity(
              x,
              y,
              rect.width,
              rect.height,
              tuning.edgeScrollSpeed,
              HUD_EDGE_SCROLL_REACH,
            );
          }
          desiredX += edge.vx * sx * activeInputSettings.edgeScrollSpeed; // CSS px/s to screen px/s
          desiredY += edge.vy * sy * activeInputSettings.edgeScrollSpeed;
        }
      }
      if (desiredX !== 0 || desiredY !== 0) {
        cam = clampCam(panCamera(cam, (desiredX * dt) / 1000, (desiredY * dt) / 1000));
      }
    },
    zoomTo: (scale) => {
      if (suspended) return;
      const { x, y } = viewCentre();
      cam = clampCam(onLevel(zoomCameraAt(cam, scale / (cam.scale ?? 1), x, y, range)));
      targetScale = cam.scale ?? 1;
    },
    centreOn: (x, y) => {
      const centre = viewCentre();
      const scale = cam.scale ?? 1;
      cam = clampCam({ offsetX: centre.x - x * scale, offsetY: centre.y - y * scale, scale });
      // A zoom still gliding ends about the point, not about where the wheel turned.
      zoomAnchorX = centre.x;
      zoomAnchorY = centre.y;
    },
    uncoveredView: () => {
      const res = resolution();
      const scale = cam.scale ?? 1;
      return {
        minX: (insets.left - cam.offsetX) / scale,
        minY: (insets.top - cam.offsetY) / scale,
        maxX: (canvas.width / res - insets.right - cam.offsetX) / scale,
        maxY: (canvas.height / res - insets.bottom - cam.offsetY) / scale,
      };
    },
    zoomStep: (direction) => {
      if (suspended) return;
      const { x, y } = viewCentre();
      const stop = options.stepStop;
      if (stop !== undefined && Math.abs(targetScale - stop) < STEP_STOP_SNAP) targetScale = stop;
      const next = targetScale * WHEEL_ZOOM_STEP ** direction;
      const passesStop = stop !== undefined && (targetScale - stop) * (next - stop) < 0;
      if (passesStop && !activeInputSettings.integerScaling) glideTo(stop, x, y);
      else zoomNotches(direction, x, y);
    },
    dispose: () => {
      dragging = false;
      if (spaceHeld) setSpaceHeld(false);
      dragCapture.dispose();
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('mouseout', onMouseOut);
      canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    },
  };
}
