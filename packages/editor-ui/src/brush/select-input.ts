import { isFieldKey } from '@open-northland/ui/hotkeys';
import type { Tile } from '@open-northland/world-view/picking';
import { LEFT_BUTTON, LEFT_HELD, RIGHT_HELD } from '../controls/pointer-buttons.js';
import { listenOnAndOff } from './brush-input.js';
import { joinRightPress } from './joined-right.js';

const ESCAPE_KEY = 'Escape';

/** What a press of the left button does: drag a selection, put the ghost down where it is clicked, or
 *  take hold of what is selected, which a drag moves and a click without one selects. */
export type SelectPointer = 'select' | 'drop' | 'grab';

/** A point on the page. */
export interface ClientPoint {
  readonly clientX: number;
  readonly clientY: number;
}

/** A press on the map: where on the page it landed, and whether Shift was held. */
export interface SelectPress extends ClientPoint {
  readonly shift: boolean;
}

export interface SelectInputDeps {
  readonly canvas: HTMLCanvasElement;
  readonly nodeAt: (clientX: number, clientY: number) => Tile | null;
  readonly spaceGrabs: () => boolean;
  /** Whether the left button is the tool's now: the tool is chosen and the map not armed or covered. */
  readonly active: () => boolean;
  /** What a press on node `at` does, decided as it lands. */
  readonly pointer: (at: Tile, press: SelectPress) => SelectPointer;
  /** The node under the pointer, which the ghost follows; null off the map. */
  readonly hovered: (node: Tile | null) => void;
  /** A drag of a selection holds the nodes from `from` to `to`, or ended with them (`done`), its pointer
   *  now at `pointer`. Once the drag has left its node it is told every move of the pointer. */
  readonly dragged: (from: Tile, to: Tile, done: boolean, pointer: ClientPoint) => void;
  /** A press of `select` or `grab` without a drag: a click on `node`. */
  readonly clicked: (node: Tile, press: SelectPress) => void;
  /** A `drop` press, or a `grab` that dragged, lands on `node`. */
  readonly dropped: (node: Tile) => void;
  /** Esc or the right button: a drag of a selection or of what is held was taken back (`dragging`), or
   *  there was none. Answers whether it stepped back from anything, so the key goes no further. */
  readonly back: (dragging: boolean) => boolean;
}

export interface SelectInput {
  /** The node under the pointer, told as the view moves too and while the tool is put away, so its ghost
   *  shows where a click lands. A press keeps the node it was dragged to, where its release lands. */
  hover(node: Tile | null): void;
  /** Takes back a drag the pointer still holds, as leaving the tool does. */
  cancel(): void;
  dispose(): void;
}

/**
 * The left button on the map for a selecting tool („Zaznacz” of Teren and of Obiekty):
 * a drag selects the rectangle it covers, a click while a ghost follows the pointer puts it down where
 * it is released, and a press on what is selected drags it along. Esc and the right button step back
 * once, the drag first. The camera keeps the wheel, the middle button and a Space grab.
 */
export function createSelectInput(deps: SelectInputDeps): SelectInput {
  const { canvas } = deps;
  const lifetime = new AbortController();
  const { signal } = lifetime;
  /** A press of the left button. A drop lands with the press's click, after every listener of the
   *  release, so the panel holds the keyboard again before a question the drop asks takes it and hands
   *  it back. */
  let drag: {
    readonly pointer: number;
    readonly does: SelectPointer;
    readonly press: SelectPress;
    readonly from: Tile;
    to: Tile;
    point: ClientPoint;
    moved: boolean;
  } | null = null;

  /** Where a released drop lands at its click. */
  let dropAt: Tile | null = null;
  const rightTaken = joinRightPress(canvas, signal);

  const end = (keep: boolean): void => {
    const ending = drag;
    if (ending === null) return;
    drag = null;
    if (!keep) return;
    if (ending.does === 'drop' || (ending.does === 'grab' && ending.moved)) dropAt = ending.to;
    else if (ending.moved) deps.dragged(ending.from, ending.to, true, ending.point);
    else deps.clicked(ending.from, ending.press);
  };
  /** A press that ended without its release: a drag keeps its rectangle, a drop lands nowhere. */
  const lost = (): void => end(drag?.does === 'select');
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (event.button !== LEFT_BUTTON || drag !== null || !deps.active() || deps.spaceGrabs()) return;
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at === null) return;
      dropAt = null;
      const press = { clientX: event.clientX, clientY: event.clientY, shift: event.shiftKey };
      drag = {
        pointer: event.pointerId,
        does: deps.pointer(at, press),
        press,
        from: at,
        to: at,
        point: press,
        moved: false,
      };
      canvas.setPointerCapture(event.pointerId);
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (event) => {
      if (drag === null) {
        if (deps.active()) deps.hovered(deps.nodeAt(event.clientX, event.clientY));
        return;
      }
      if (drag.pointer !== event.pointerId) return;
      if ((event.buttons & RIGHT_HELD) !== 0) {
        const dragging = drag.does !== 'drop';
        rightTaken();
        end(false);
        deps.back(dragging);
        return;
      }
      if ((event.buttons & LEFT_HELD) === 0) return end(true);
      // Another button with the left moves the view: the rectangle waits where it stands.
      if (event.buttons !== LEFT_HELD) return;
      // Past the map's edge the drag keeps the last node on it.
      const at = deps.nodeAt(event.clientX, event.clientY) ?? drag.to;
      const point = { clientX: event.clientX, clientY: event.clientY };
      if (at.col !== drag.to.col || at.row !== drag.to.row) {
        drag.to = at;
        drag.moved = true;
      } else if (!drag.moved || drag.does !== 'select') return;
      drag.point = point;
      if (drag.does === 'select') deps.dragged(drag.from, at, false, point);
      else deps.hovered(at);
    },
    { signal },
  );
  listenOnAndOff(
    canvas,
    signal,
    (event) => {
      if (drag?.pointer === event.pointerId && event.button === LEFT_BUTTON) end(true);
    },
    (event) => {
      if (drag?.pointer === event.pointerId) lost();
    },
  );
  canvas.addEventListener(
    'click',
    () => {
      const at = dropAt;
      dropAt = null;
      if (at !== null && deps.active()) deps.dropped(at);
    },
    { signal },
  );
  window.addEventListener('blur', lost, { signal });
  const back = (event: Event): void => {
    if (!deps.active()) return;
    const dragging = drag !== null && drag.does !== 'drop';
    end(false);
    if (!deps.back(dragging)) return;
    event.preventDefault();
    // The key or the button was the tool's: the shell's own answer to it waits for the next press.
    event.stopPropagation();
  };
  canvas.addEventListener('contextmenu', back, { signal });
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === ESCAPE_KEY && !isFieldKey(event)) back(event);
    },
    { signal, capture: true },
  );
  return {
    hover(node) {
      if (drag === null) deps.hovered(node);
    },
    cancel: () => end(false),
    dispose() {
      end(false);
      lifetime.abort();
    },
  };
}
