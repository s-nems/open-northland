import type { BrushStroke } from '@open-northland/editor/terrain';
import {
  CLICK_TOLERANCE_PX,
  LEFT_BUTTON,
  LEFT_HELD,
  RIGHT_BUTTON,
  RIGHT_HELD,
} from '../controls/pointer-buttons.js';
import { joinRightPress } from './joined-right.js';
import type { Vertex } from './path.js';

/** The button a stroke paints with: the left does the tool's own work, the right its opposite where the
 *  tool has one, as „Wysokość” lowers where it raises. */
export type StrokeButton = 'main' | 'opposite';

/** A point of the screen, in client px. */
export interface ClientPoint {
  readonly x: number;
  readonly y: number;
}

/** A stroke the pointer paints: its brush, and how its stamps follow a drag. */
export interface OpenStroke {
  readonly stroke: Pick<BrushStroke, 'end' | 'cancel'>;
  /** Writes the stamp centred on a vertex. */
  readonly stamp: (at: Vertex) => void;
  /** The points a drag from the last stamp `from` to `to` stamps, `from` left out. */
  readonly along: (from: Vertex, to: Vertex) => readonly Vertex[];
  /** Whether the stroke stamps where the pointer comes up, as a tool whose stamp adds nothing to
   *  itself does; a tool that adds with every stamp keeps to the stamps of its way. */
  readonly reachesPointer: boolean;
  /** A tool that adds with every stamp stamps again under a held pointer once this many ms passed
   *  without a stamp; null for a tool that does not repeat. */
  readonly repeatMs: number | null;
}

export interface BrushInputDeps {
  readonly canvas: HTMLCanvasElement;
  /** The vertex under a client point of the map, or the node for a tool that stamps on nodes; null
   *  off the map or over the interface. */
  readonly vertexAt: (clientX: number, clientY: number) => Vertex | null;
  /** Whether a held Space gives the left button to grabbing the map, as the camera decides. */
  readonly spaceGrabs: () => boolean;
  /** Whether `button` paints now: the stage is open, the map is not armed for a pick, and for the right
   *  button the tool has an opposite. */
  readonly paints: (button: StrokeButton) => boolean;
  /** Alt + click on a vertex, which takes from the map and never paints. */
  readonly pick: (at: Vertex) => void;
  /** Begins a stroke of `button` with the tool and options as they stand; null when the tool refuses to
   *  begin, having said why. */
  readonly begin: (button: StrokeButton) => OpenStroke | null;
  /** A stroke began, or ended: kept as one undo step, or `cancelled` and taken back. */
  readonly stroking: (state: 'began' | 'ended' | 'cancelled') => void;
  /** What a click of `button` does, a press that comes up without a drag, in place of a stroke, given
   *  the client point it was pressed on; null, or omitted, where every press of it strokes. */
  readonly clickOf?: (button: StrokeButton) => ((client: ClientPoint) => void) | null;
}

export interface BrushInput {
  /** Ends a stroke the pointer still holds, as leaving the stage does. */
  end(): void;
  dispose(): void;
}

/**
 * The left button on the map as the brush and the right as its opposite: a press begins a stroke, a drag
 * stamps along it, and the release ends it as one undo step, as does a buttonless move, a capture lost
 * without the button or a lost window focus. Esc or the other button cancels it. A button with a click of
 * its own begins its stroke only once the pointer leaves the click's tolerance. The wheel, the middle
 * button and a Space grab stay the camera's, and no stamp falls while the view moves.
 */
export function createBrushInput(deps: BrushInputDeps): BrushInput {
  const { canvas } = deps;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let open:
    | (OpenStroke & {
        readonly pointer: number;
        /** The stroke's button in a pointer event's `buttons`, and the other of left and right. */
        readonly held: number;
        readonly other: number;
        last: Vertex;
        /** Where the pointer stands: on the screen, and the vertex last read under it. */
        client: ClientPoint;
        at: Vertex;
        /** The middle button is held with the stroke's: the camera has the drag. */
        paused: boolean;
        /** The canvas lost the pointer's capture while the stroke's button stayed down. */
        released: boolean;
        stampedAt: number;
        timer: number | null;
      })
    | null = null;

  const stamp = (at: Vertex): void => {
    if (open === null) return;
    open.stamp(at);
    open.last = at;
    open.stampedAt = performance.now();
  };
  /** Ends the open stroke: kept, with a last stamp at `at` for a tool that reaches the pointer, or
   *  cancelled. */
  const end = (at: Vertex | null, cancel = false): void => {
    const ending = open;
    if (ending === null) return;
    open = null;
    if (ending.timer !== null) window.clearInterval(ending.timer);
    try {
      const reached = at === null || (at.column === ending.last.column && at.row === ending.last.row);
      if (!cancel && ending.reachesPointer && at !== null && !reached) ending.stamp(at);
    } finally {
      try {
        if (cancel) ending.stroke.cancel();
        else ending.stroke.end();
      } finally {
        deps.stroking(cancel ? 'cancelled' : 'ended');
      }
    }
  };
  /** Run a stamping step of the open stroke; a stamp that throws ends the stroke with what it wrote. */
  const guarded = (step: () => void): void => {
    try {
      step();
    } catch (error) {
      end(null);
      throw error;
    }
  };

  const rightTaken = joinRightPress(canvas, signal);
  /** A press of a button with a click of its own, until it comes up as that click or a drag strokes. */
  let pressed: {
    readonly pointer: number;
    readonly button: StrokeButton;
    readonly client: ClientPoint;
    readonly at: Vertex;
    readonly click: (client: ClientPoint) => void;
  } | null = null;
  /** Begin a stroke of `button` pressed at vertex `at`, the pointer on `client`, unless the tool refuses. */
  const begin = (button: StrokeButton, pointer: number, client: ClientPoint, at: Vertex): void => {
    const began = deps.begin(button);
    if (began === null) return;
    const timer =
      began.repeatMs === null
        ? null
        : window.setInterval(() => {
            const held = open;
            if (held === null || held.repeatMs === null || held.paused) return;
            // The map slid under a still pointer, as the arrows and the edge slide it: wait for it.
            const under = deps.vertexAt(held.client.x, held.client.y);
            const slid = under === null || under.column !== held.at.column || under.row !== held.at.row;
            if (under !== null) held.at = under;
            if (slid) return;
            if (performance.now() - held.stampedAt >= held.repeatMs) guarded(() => stamp(held.at));
          }, began.repeatMs);
    open = {
      ...began,
      pointer,
      held: button === 'main' ? LEFT_HELD : RIGHT_HELD,
      other: button === 'main' ? RIGHT_HELD : LEFT_HELD,
      last: at,
      client,
      at,
      paused: false,
      released: false,
      stampedAt: 0,
      timer,
    };
    deps.stroking('began');
    canvas.setPointerCapture(pointer);
    guarded(() => stamp(at));
  };

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      const button =
        event.button === LEFT_BUTTON ? 'main' : event.button === RIGHT_BUTTON ? 'opposite' : null;
      if (button === null || open !== null || pressed !== null || !deps.paints(button)) return;
      if (button === 'main' && deps.spaceGrabs()) return;
      const at = deps.vertexAt(event.clientX, event.clientY);
      if (at === null) return;
      if (event.altKey && button === 'main') {
        deps.pick(at);
        return;
      }
      const client = { x: event.clientX, y: event.clientY };
      const click = deps.clickOf?.(button) ?? null;
      if (click === null) {
        begin(button, event.pointerId, client, at);
        return;
      }
      pressed = { pointer: event.pointerId, button, client, at, click };
      canvas.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  // A click's press dragged past its tolerance strokes from where it was pressed; another button joining
  // it takes it back.
  canvas.addEventListener(
    'pointermove',
    (event) => {
      const press = pressed;
      if (press === null || press.pointer !== event.pointerId) return;
      const held = press.button === 'main' ? LEFT_HELD : RIGHT_HELD;
      if (event.buttons !== held) {
        pressed = null;
        return;
      }
      if (Math.hypot(event.clientX - press.client.x, event.clientY - press.client.y) <= CLICK_TOLERANCE_PX)
        return;
      pressed = null;
      begin(press.button, press.pointer, press.client, press.at);
    },
    { signal },
  );
  // The browser sends one move a frame, so a frame's stamps are one redraw of the ground.
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (open === null || open.pointer !== event.pointerId) return;
      if ((event.buttons & open.other) !== 0) {
        if (open.other === RIGHT_HELD) rightTaken();
        end(null, true);
        return;
      }
      // The stroke's button came up while another was held: no `pointerup` tells of it.
      if ((event.buttons & open.held) === 0) {
        end(null);
        return;
      }
      open.client = { x: event.clientX, y: event.clientY };
      // The middle button with the stroke's grabs the view: its moves are the camera's, and none stamps.
      if (event.buttons !== open.held) {
        open.paused = true;
        return;
      }
      const to = deps.vertexAt(event.clientX, event.clientY);
      if (to === null) return;
      open.at = to;
      if (open.released) {
        open.released = false;
        retake(open.pointer);
      }
      // After a grab the stroke goes on from where the pointer stands, not along the way the map went.
      if (open.paused) {
        open.paused = false;
        guarded(() => stamp(to));
        return;
      }
      const { last } = open;
      guarded(() => {
        for (const at of open?.along(last, to) ?? []) stamp(at);
      });
    },
    { signal },
  );
  // A release on the canvas reaches the pointer; one the canvas lost, over the panel too, reaches only
  // the window and stamps nothing.
  const released = (event: PointerEvent): void => {
    const press = pressed;
    if (press !== null && press.pointer === event.pointerId) {
      pressed = null;
      if (event.button === (press.button === 'main' ? LEFT_BUTTON : RIGHT_BUTTON)) press.click(press.client);
      return;
    }
    const button = open?.held === LEFT_HELD ? LEFT_BUTTON : RIGHT_BUTTON;
    if (open?.pointer !== event.pointerId || event.button !== button) return;
    end(event.target === canvas ? deps.vertexAt(event.clientX, event.clientY) : null);
  };
  // A press the browser took back, a capture lost with the stroke's button up or a window left keeps
  // what the stroke painted.
  const cancelled = (event: PointerEvent): void => {
    if (pressed !== null && pressed.pointer === event.pointerId) pressed = null;
    if (open?.pointer === event.pointerId) end(null);
  };
  listenOnAndOff(canvas, signal, released, cancelled);
  canvas.addEventListener(
    'lostpointercapture',
    (event) => {
      if (open === null || open.pointer !== event.pointerId) return;
      if ((event.buttons & open.held) === 0) end(null);
      else open.released = true;
    },
    { signal },
  );
  window.addEventListener(
    'blur',
    () => {
      pressed = null;
      end(null);
    },
    { signal },
  );
  // The right button's menu press during a stroke of the left takes it back, where no move told of it.
  canvas.addEventListener(
    'contextmenu',
    () => {
      if (open?.held === LEFT_HELD) end(null, true);
    },
    { signal },
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || (open === null && pressed === null)) return;
      event.preventDefault();
      pressed = null;
      end(null, true);
    },
    { signal, capture: true },
  );

  /** Take the pointer's capture back for the canvas, unless the pointer is gone meanwhile. */
  function retake(pointer: number): void {
    try {
      canvas.setPointerCapture(pointer);
    } catch {
      // A pointer no longer active has nothing to capture; its stroke ends on the next move.
    }
  }

  return {
    end() {
      pressed = null;
      end(null);
    },
    dispose() {
      pressed = null;
      end(null);
      lifetime.abort();
    },
  };
}

/**
 * `released` and `cancelled` hear a pointer's `pointerup` and `pointercancel` on `canvas`, and off it
 * too: a pointer the canvas lost the capture of ends over the panel, where only the window hears it.
 */
export function listenOnAndOff(
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  released: (event: PointerEvent) => void,
  cancelled: (event: PointerEvent) => void,
): void {
  for (const [type, heard] of [
    ['pointerup', released],
    ['pointercancel', cancelled],
  ] as const) {
    canvas.addEventListener(type, heard, { signal });
    window.addEventListener(
      type,
      (event) => {
        if (event.target !== canvas) heard(event);
      },
      { signal, capture: true },
    );
  }
}
