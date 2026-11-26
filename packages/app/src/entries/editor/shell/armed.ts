import { hexDistanceBetween } from '@open-northland/sim';
import { button, element, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { Tile } from '../../../view/picking.js';

const LEFT_BUTTON = 0;

/**
 * What the next click on the map means while it is armed (UI.md "Toasts and the trail": the armed
 * banner). A press picks the node under the pointer; where `drag` names a size, the drag from it sets
 * that size: the range in hexes of an area, or the half side of a square in nodes either way.
 */
export interface MapPick {
  /** The banner's words: what the click is for, in one short line. */
  readonly purpose: string;
  /** The banner's tooltip, which may say it at length. */
  readonly detail?: string;
  /** The banner's button, „Anuluj” unless the pick ends rather than cancels, as „Zakończ”. */
  readonly end?: string;
  /** What the left button does while the map is armed, for the status bar. */
  readonly mouse: string;
  readonly drag: 'range' | 'half' | null;
  /** While the button is down: the node pressed and the size the drag gives so far. */
  readonly dragging?: (at: Tile, size: number) => void;
  /** The press was taken back before the button came up: what `dragging` showed goes. */
  readonly dropped?: () => void;
  /** The button came up: the node pressed and the size dragged, 0 for a click without a drag. */
  readonly picked: (at: Tile, size: number) => void;
  /** The map stays armed after a pick, until Esc, as member picking does. */
  readonly stays: boolean;
  /** The pick goes on through undo and redo, which step back and forth through what it made, as member
   *  picking does; any other pick ends before them. */
  readonly continuous?: boolean;
  /** Enter on the banner picks node `at`, the one at the middle of the view, as a click there would:
   *  the way to pick by keyboard. */
  readonly enter?: (at: Tile) => void;
  /** The map pane stays open after the pick ends, as the author picked from a list beside it. */
  readonly keepsPane?: boolean;
  /** Esc, the right button, „Anuluj”, another stage or another pick ended it before it landed. */
  readonly cancelled: () => void;
}

export interface ArmedMapDeps {
  readonly words: EditorMessages['shell'];
  /** The map view, whose top centre holds the banner. */
  readonly view: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** The node under a client point of the map, or null off the map or over the interface. */
  readonly nodeAt: (clientX: number, clientY: number) => Tile | null;
  /** Whether a held Space gives the left button to grabbing the map, as the camera decides. */
  readonly spaceGrabs: () => boolean;
  /** The map was armed with the left button's hint, or disarmed with null, the pane kept open after it
   *  when `keepPane`. */
  readonly armed: (mouse: string | null, keepPane: boolean) => void;
}

export interface ArmedMap {
  arm(pick: MapPick): void;
  /** End an armed pick as cancelled. */
  cancel(): void;
  /** End an armed pick its owner is done with, without calling it cancelled. */
  release(): void;
  /** The armed pick, which Esc cancels, and whether it goes on through undo and redo; null while the map
   *  is not armed. */
  current(): { close(): void; readonly continuous: boolean } | null;
  dispose(): void;
}

/** The size a drag from `from` to `to` gives. */
function sizeOf(drag: MapPick['drag'], from: Tile, to: Tile): number {
  if (drag === 'range') return hexDistanceBetween(from.col, from.row, to.col, to.row);
  if (drag === 'half') return Math.max(Math.abs(to.col - from.col), Math.abs(to.row - from.row));
  return 0;
}

/**
 * The map's armed state: the banner with its purpose and „Anuluj”, the pick a left press makes (a press
 * the camera takes for its Space grab picks nothing), and the right button, which cancels. One pick at a time:
 * arming again cancels the one before.
 */
export function createArmedMap(deps: ArmedMapDeps): ArmedMap {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const banner = element('div', 'editor-armed on-panel');
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  const text = element('span', 'editor-armed__text');
  const cancelButton = button('on-button');
  write(cancelButton, deps.words.armedCancel);
  banner.append(text, cancelButton);
  deps.view.prepend(banner);

  let pick: MapPick | null = null;
  let pressed: { readonly at: Tile; readonly pointer: number } | null = null;

  const end = (): void => {
    const keepPane = pick?.keepsPane === true;
    pick = null;
    pressed = null;
    banner.hidden = true;
    delete deps.view.dataset.armed;
    deps.armed(null, keepPane);
  };
  const cancel = (): void => {
    const ending = pick;
    if (ending === null) return;
    end();
    ending.cancelled();
  };
  cancelButton.addEventListener('click', cancel);
  // Enter on the banner picks the node at the middle of the view, where the pick takes it.
  cancelButton.addEventListener('keydown', (event) => {
    const picking = pick;
    if (event.key !== 'Enter' || picking?.enter === undefined) return;
    event.preventDefault();
    const box = deps.view.getBoundingClientRect();
    const at = deps.nodeAt(box.left + box.width / 2, box.top + box.height / 2);
    if (at === null) return;
    if (!picking.stays) end();
    picking.enter(at);
  });

  deps.canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (pick === null || event.button !== LEFT_BUTTON || deps.spaceGrabs()) return;
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at === null) return;
      pressed = { at, pointer: event.pointerId };
      deps.canvas.setPointerCapture(event.pointerId);
      pick.dragging?.(at, 0);
    },
    { signal },
  );
  deps.canvas.addEventListener(
    'pointermove',
    (event) => {
      if (pick === null || pressed === null || pressed.pointer !== event.pointerId || pick.drag === null)
        return;
      const to = deps.nodeAt(event.clientX, event.clientY);
      if (to !== null) pick.dragging?.(pressed.at, sizeOf(pick.drag, pressed.at, to));
    },
    { signal },
  );
  deps.canvas.addEventListener(
    'pointerup',
    (event) => {
      const landing = pick;
      if (landing === null || pressed === null || pressed.pointer !== event.pointerId) return;
      const to = deps.nodeAt(event.clientX, event.clientY) ?? pressed.at;
      const { at } = pressed;
      pressed = null;
      if (!landing.stays) end();
      landing.picked(at, sizeOf(landing.drag, at, to));
      // A pick that stays keeps the keyboard on its banner, which the press on the map took it from.
      if (pick === landing) cancelButton.focus({ preventScroll: true });
    },
    { signal },
  );
  // A press the browser took back, as a gesture of the system, picks nothing.
  deps.canvas.addEventListener(
    'pointercancel',
    (event) => {
      if (pick === null || pressed === null || pressed.pointer !== event.pointerId) return;
      pressed = null;
      pick.dropped?.();
    },
    { signal },
  );
  deps.canvas.addEventListener(
    'contextmenu',
    (event) => {
      if (pick === null) return;
      event.preventDefault();
      cancel();
    },
    { signal },
  );

  return {
    arm(next) {
      cancel();
      pick = next;
      write(text, next.purpose);
      setTip(text, next.detail ?? '');
      write(cancelButton, next.end ?? deps.words.armedCancel);
      banner.hidden = false;
      deps.view.dataset.armed = '';
      deps.armed(next.mouse, false);
      // The keyboard waits on the banner, whose Esc and Enter answer the pick, never on a control the
      // armed layout hides.
      cancelButton.focus({ preventScroll: true });
    },
    cancel,
    release: end,
    current: () => (pick === null ? null : { close: cancel, continuous: pick.continuous === true }),
    dispose() {
      lifetime.abort();
      banner.remove();
    },
  };
}

/** After a pick ended, give `control` the keyboard back unless the author took it elsewhere meanwhile, as
 *  a click on another row does: only from the banner or from nowhere. */
export function focusBack(control: HTMLElement): void {
  const active = document.activeElement;
  if (active === null || active === document.body || active.closest('.editor-armed') !== null)
    control.focus();
}
