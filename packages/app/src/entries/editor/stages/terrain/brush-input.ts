import type { BrushStroke } from '@open-northland/editor/terrain';
import { stampsAlong, type Vertex } from './path.js';

const LEFT_BUTTON = 0;

/** A stroke the pointer paints: its brush, and how its stamps follow a drag. */
export interface OpenStroke {
  readonly stroke: BrushStroke;
  /** Writes the stamp centred on a vertex. */
  readonly stamp: (at: Vertex) => void;
  /** How many vertices the pointer travels between two stamps. */
  readonly spacing: number;
  /** Whether the stroke stamps where the pointer comes up, as a tool whose stamp adds nothing to
   *  itself does; a tool that adds with every stamp keeps to its spacing. */
  readonly reachesPointer: boolean;
}

export interface BrushInputDeps {
  readonly canvas: HTMLCanvasElement;
  /** The vertex under a client point of the map, or null off the map or over the interface. */
  readonly vertexAt: (clientX: number, clientY: number) => Vertex | null;
  /** Whether a held Space gives the left button to grabbing the map, as the camera decides. */
  readonly spaceGrabs: () => boolean;
  /** Whether the left button paints now: the stage is open and the map is not armed for a pick. */
  readonly paints: () => boolean;
  /** Alt + click on a vertex; false where the tool takes nothing from the map, and the press paints. */
  readonly pick: (at: Vertex) => boolean;
  /** Begins a stroke with the tool and options as they stand. */
  readonly begin: () => OpenStroke;
  /** A stroke began or ended. */
  readonly stroking: (on: boolean) => void;
}

export interface BrushInput {
  /** Ends a stroke the pointer still holds, as leaving the stage does. */
  end(): void;
  dispose(): void;
}

/**
 * The left button on the map as the brush: a press begins a stroke and stamps, a drag stamps along its
 * way, and the release ends the stroke, which is one undo step. The other buttons, the wheel and a
 * Space grab stay the camera's, also while a stroke is held.
 */
export function createBrushInput(deps: BrushInputDeps): BrushInput {
  const { canvas } = deps;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let open: (OpenStroke & { readonly pointer: number; last: Vertex }) | null = null;

  const end = (at: Vertex | null): void => {
    const ending = open;
    if (ending === null) return;
    open = null;
    try {
      const reached = at === null || (at.column === ending.last.column && at.row === ending.last.row);
      if (ending.reachesPointer && at !== null && !reached) ending.stamp(at);
    } finally {
      try {
        ending.stroke.end();
      } finally {
        deps.stroking(false);
      }
    }
  };

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== LEFT_BUTTON || open !== null || !deps.paints() || deps.spaceGrabs()) return;
      const at = deps.vertexAt(event.clientX, event.clientY);
      if (at === null) return;
      if (event.altKey && deps.pick(at)) return;
      open = { ...deps.begin(), pointer: event.pointerId, last: at };
      deps.stroking(true);
      canvas.setPointerCapture(event.pointerId);
      try {
        open.stamp(at);
      } catch (error) {
        end(null);
        throw error;
      }
    },
    { signal },
  );
  // The browser sends one move a frame, so a frame's stamps are one redraw of the ground.
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (open === null || open.pointer !== event.pointerId) return;
      const to = deps.vertexAt(event.clientX, event.clientY);
      if (to === null) return;
      try {
        for (const at of stampsAlong(open.last, to, open.spacing)) {
          open.stamp(at);
          open.last = at;
        }
      } catch (error) {
        end(null);
        throw error;
      }
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerup',
    (event) => {
      if (open?.pointer === event.pointerId) end(deps.vertexAt(event.clientX, event.clientY));
    },
    { signal },
  );
  // A press the browser took back, as a gesture of the system, keeps what it painted.
  canvas.addEventListener(
    'pointercancel',
    (event) => {
      if (open?.pointer === event.pointerId) end(null);
    },
    { signal },
  );

  return {
    end: () => end(null),
    dispose() {
      end(null);
      lifetime.abort();
    },
  };
}
