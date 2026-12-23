import { setCanvasCursor } from '@open-northland/client-shell/cursors/element';
import type { CursorState } from '@open-northland/client-shell/cursors/model';
import { hexDistanceBetween } from '@open-northland/data';
import { isTypingTarget } from '@open-northland/ui/hotkeys';
import { button, element, setTip, write } from '@open-northland/ui/parts/dom';
import type { Tile } from '@open-northland/world-view/picking';
import { joinRightPress } from '../../brush/joined-right.js';
import { createFlash } from '../../controls/flash.js';
import { CLICK_TOLERANCE_PX, LEFT_BUTTON, LEFT_HELD, RIGHT_HELD } from '../../controls/pointer-buttons.js';
import type { EditorMessages } from '../../i18n/index.js';

/** What every pick of the map answers: a press picks the node under the pointer; where `drag` names a
 *  size, the drag from it sets that size: the range in hexes of an area, or the half side of a square in
 *  nodes either way. */
interface PickAnswers {
  readonly drag: 'range' | 'half' | null;
  /** While the button is down: the node pressed and the size the drag gives so far. */
  readonly dragging?: (at: Tile, size: number) => void;
  /** The press was taken back before the button came up: what `dragging` showed goes. */
  readonly dropped?: () => void;
  /** The button came up: the node pressed, the size dragged (0 for a click without a drag) and the
   *  press itself. */
  readonly picked: (at: Tile, size: number, press: MapPress) => void;
  /** The map stays armed after a pick, until Esc, as member picking does. */
  readonly stays: boolean;
  /** The pick goes on through undo and redo, which step back and forth through what it made, as member
   *  picking does; any other pick ends before them. */
  readonly continuous?: boolean;
  /** Esc, the right button, „Anuluj”, another stage or another pick ended it before it landed. */
  readonly cancelled: () => void;
}

/** A pick the map shows a banner for (the armed banner). */
export interface BannerPick extends PickAnswers {
  readonly tool?: false;
  /** The banner's words: what the click is for, in one short line. */
  readonly purpose: string;
  /** The banner's tooltip, which may say it at length. */
  readonly detail?: string;
  /** The banner's button, „Anuluj” unless the pick ends rather than cancels, as „Zakończ”. */
  readonly end?: string;
  /** The banner's button runs this in place of cancelling the pick, which ends itself. */
  readonly done?: () => void;
  /** What the left button does while the map is armed, for the status bar. */
  readonly mouse: string;
  /** Enter on the banner picks node `at`, the one at the middle of the view, as a click there would:
   *  the way to pick by keyboard. */
  readonly enter?: (at: Tile) => void;
  /** The map keeps the room it took after the pick ends, as the author picked from a list beside it. */
  readonly keepsView?: boolean;
  /** The node under the pointer, null over the interface or out of the window, past the map's edge the
   *  node it would be on with `offMap` set: what the left button does there, in place of `mouse`, or
   *  null for `mouse`. Arming hands it the pointer's last node at once. */
  readonly hovering?: (at: Tile | null, offMap: boolean) => string | null;
  /** The cursor over the map while it is armed; the map's own without one. */
  readonly cursor?: CursorState;
}

/** A stage's tool, armed while the author keeps it chosen: no banner, no gold edge, no
 *  change of layout and no word to the status bar, which the stage tells itself; the keyboard stays where
 *  it is. */
export interface ToolPick extends PickAnswers {
  readonly tool: true;
  /** The node under the pointer, as a banner pick's: what the tool's ghost follows. */
  readonly hovering?: (at: Tile | null, offMap: boolean) => void;
}

/** What the next click on the map means while it is armed. */
export type MapPick = BannerPick | ToolPick;

/** A press on the map: whether Alt was held, and where on the page it landed. */
export interface MapPress {
  readonly alt: boolean;
  readonly clientX: number;
  readonly clientY: number;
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
  /** The map was armed with the left button's hint, or disarmed with null, the map keeping its room after
   *  it when `keepView`. A stage's tool arms neither: it tells the status bar itself. */
  readonly armed: (mouse: string | null, keepView: boolean) => void;
  /** The left button's hint changed while a banner pick stays armed. */
  readonly hint: (mouse: string) => void;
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
  /** The node under the pointer, or past the map's edge the node it would be on with `offMap` set; null
   *  over the interface: the armed pick follows it. */
  hover(at: Tile | null, offMap: boolean): void;
  /** What the map holds changed under the pointer: the armed pick hovers its node again. */
  refresh(): void;
  dispose(): void;
}

/** The size a drag from `from` to `to` gives. */
function sizeOf(drag: MapPick['drag'], from: Tile, to: Tile): number {
  if (drag === 'range') return hexDistanceBetween(from.col, from.row, to.col, to.row);
  if (drag === 'half') return Math.max(Math.abs(to.col - from.col), Math.abs(to.row - from.row));
  return 0;
}

/**
 * The map's armed state: the banner with its purpose and „Anuluj”, the pick a left press makes (a press the
 * camera takes for its Space grab picks nothing), and the right button, which takes back a press the left
 * holds, else cancels a banner pick. One pick at a time: arming again cancels the one before.
 */
export function createArmedMap(deps: ArmedMapDeps): ArmedMap {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  const banner = element('div', 'editor-armed on-panel');
  banner.setAttribute('role', 'status');
  banner.hidden = true;
  // A banner pick's keyboard waits on the banner itself: Enter there picks, Enter on „Anuluj” presses it.
  banner.tabIndex = -1;
  const text = element('span', 'editor-armed__text');
  const cancelButton = button('on-button');
  write(cancelButton, deps.words.armedCancel);
  banner.append(text, cancelButton);
  deps.view.prepend(banner);
  const lit = createFlash();

  let pick: MapPick | null = null;
  /** The pointer's last node, which a pick armed while it stays still takes at once. */
  let last: { readonly at: Tile | null; readonly offMap: boolean } | null = null;
  /** The press on the map: where, by which pointer, with Alt held or not, and the control that held the
   *  keyboard before it, which a press on the canvas takes the focus from. */
  let pressed: {
    readonly at: Tile;
    readonly pointer: number;
    readonly press: MapPress;
    readonly focused: Element | null;
  } | null = null;

  /** The armed pick hovers the pointer's last node: a banner pick's answer is the left button's hint. */
  const hover = (): void => {
    const at = last?.at ?? null;
    const offMap = last?.offMap ?? false;
    if (pick === null) return;
    if (pick.tool === true) {
      pick.hovering?.(at, offMap);
      return;
    }
    if (pick.hovering !== undefined) deps.hint(pick.hovering(at, offMap) ?? pick.mouse);
  };
  const end = (): void => {
    const ending = pick;
    pick = null;
    pressed = null;
    banner.hidden = true;
    delete deps.view.dataset.armed;
    // A tool arms neither the banner, the cursor nor the status bar, so it ends none of them.
    if (ending === null || ending.tool === true) return;
    if (ending.cursor !== undefined) setCanvasCursor(deps.canvas, 'pick', null);
    deps.armed(null, ending.keepsView === true);
  };
  const cancel = (): void => {
    const ending = pick;
    if (ending === null) return;
    end();
    ending.cancelled();
  };
  cancelButton.addEventListener('click', () => {
    if (pick !== null && pick.tool !== true && pick.done !== undefined) pick.done();
    else cancel();
  });
  // Enter on the banner picks the node at the middle of the view, where the pick takes it.
  banner.addEventListener('keydown', (event) => {
    const picking = pick;
    if (
      event.key !== 'Enter' ||
      event.target !== banner ||
      picking === null ||
      picking.tool === true ||
      picking.enter === undefined
    )
      return;
    event.preventDefault();
    const box = deps.view.getBoundingClientRect();
    const at = deps.nodeAt(box.left + box.width / 2, box.top + box.height / 2);
    if (at === null) return;
    if (!picking.stays) end();
    picking.enter(at);
  });

  const rightTaken = joinRightPress(deps.canvas, signal);
  deps.canvas.addEventListener(
    'pointerdown',
    (event) => {
      // Another button held with the left gives the press to the camera, as a Space grab does.
      const otherHeld = (event.buttons & ~LEFT_HELD) !== 0;
      if (pick === null || event.button !== LEFT_BUTTON || otherHeld || deps.spaceGrabs()) return;
      const at = deps.nodeAt(event.clientX, event.clientY);
      if (at === null) return;
      const press = { alt: event.altKey, clientX: event.clientX, clientY: event.clientY };
      pressed = { at, pointer: event.pointerId, press, focused: document.activeElement };
      deps.canvas.setPointerCapture(event.pointerId);
      pick.dragging?.(at, 0);
    },
    { signal },
  );
  deps.canvas.addEventListener(
    'pointermove',
    (event) => {
      if (pick === null || pressed === null || pressed.pointer !== event.pointerId) return;
      // Another button joined the press, which is taken back: the right one steps back once by it, and the
      // others move the view.
      if ((event.buttons & ~LEFT_HELD) !== 0) {
        if ((event.buttons & RIGHT_HELD) !== 0) rightTaken();
        pressed = null;
        pick.dropped?.();
        return;
      }
      if (pick.drag === null) return;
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
      const { at, press, focused } = pressed;
      pressed = null;
      // A banner pick's press dragged away is no click and picks nothing; a tool's press and strokes are
      // its own.
      const dragged = Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY);
      if (landing.tool !== true && landing.drag === null && dragged > CLICK_TOLERANCE_PX) {
        landing.dropped?.();
        return;
      }
      if (!landing.stays) end();
      landing.picked(at, sizeOf(landing.drag, at, to), press);
      // A pick that stays keeps the keyboard on its banner, which the press on the map took it from; a
      // tool gives it back to the control that held it, but never to a text field, where Space and the
      // arrows would type instead of moving the view.
      if (pick !== landing) return;
      if (landing.tool !== true) banner.focus({ preventScroll: true });
      else if (
        focused instanceof HTMLElement &&
        focused !== document.body &&
        focused.isConnected &&
        !isTypingTarget(focused)
      )
        focused.focus({ preventScroll: true });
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
      // A tool's right button is its own, the opposite of what it does where it has one.
      if (pick === null || pick.tool === true) return;
      event.preventDefault();
      cancel();
    },
    { signal },
  );

  return {
    arm(next) {
      const before = pick;
      cancel();
      pick = next;
      if (next.tool === true) {
        if (last !== null) next.hovering?.(last.at, last.offMap);
        return;
      }
      write(text, next.purpose);
      setTip(text, next.detail ?? '');
      write(cancelButton, next.end ?? deps.words.armedCancel);
      banner.hidden = false;
      deps.view.dataset.armed = '';
      deps.armed(next.mouse, false);
      if (next.cursor !== undefined) setCanvasCursor(deps.canvas, 'pick', next.cursor);
      if (last !== null) hover();
      // The keyboard waits on the banner, whose Esc and Enter answer the pick, never on a control the
      // armed layout hides.
      banner.focus({ preventScroll: true });
      // Armed again for the same purpose, the map would look as it did: the banner lights up instead.
      if (before !== null && before.tool !== true && before.purpose === next.purpose) lit.show(banner);
    },
    cancel,
    release: end,
    current: () => (pick === null ? null : { close: cancel, continuous: pick.continuous === true }),
    hover(at, offMap) {
      if (last !== null && last.offMap === offMap && last.at?.col === at?.col && last.at?.row === at?.row)
        return;
      last = { at, offMap };
      hover();
    },
    refresh: hover,
    dispose() {
      lifetime.abort();
      lit.dispose();
      banner.remove();
    },
  };
}

/** After a pick ended, give `control` the keyboard back unless the author took it elsewhere meanwhile, as
 *  a click on another row does: only from the banner or from nowhere, and never to a hidden control. */
export function focusBack(control: HTMLElement): void {
  if (!control.isConnected || control.closest('[hidden]') !== null) return;
  const active = document.activeElement;
  if (active === null || active === document.body || active.closest('.editor-armed') !== null)
    control.focus();
}
