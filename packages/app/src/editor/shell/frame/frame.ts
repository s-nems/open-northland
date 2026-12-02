import type { StageId } from '@open-northland/editor/model';
import {
  button,
  element,
  setAttribute,
  setHidden,
  setStyleVar,
  setTip,
  write,
} from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ViewInsets } from '../../../view/camera/index.js';
import { keyboardFocusWithin } from '../../controls/walk.js';
import { SHELL_GLYPH } from '../glyphs.js';
import {
  ARMED_LIST_ASIDE_PX,
  ARMED_VIEW_SHARE,
  clampPanelWidth,
  NARROW_VIEW_PX,
  PANEL_DEFAULT_PX,
  PANEL_KEY_STEP_PX,
  panelMinimum,
} from './layout.js';

/** How long the clean view's way back shows before it fades out of a screenshot, in ms. An editor
 *  design value. */
export const CLEAN_HINT_MS = 2000;

const WIDER_KEY = 'ArrowRight';
const NARROWER_KEY = 'ArrowLeft';
const RESET_KEY = 'Enter';

/**
 * The editor's frame: a top bar, a status bar, and between them the stage's panel and the map view. The
 * panel's inner edge is a handle that sets its width for every stage; the map takes the rest. On a stage
 * that `stretches`, a button at the edge spreads the panel over the whole map and back. A collapsed panel
 * leaves the map the whole width and comes back as it was; the clean view hides every part but the map.
 */
export interface ShellFrame {
  readonly element: HTMLElement;
  /** Where the map shows: nothing covers the canvas here. */
  readonly view: HTMLElement;
  /** Opens `stage`, by its tab or a link into it, a folded panel showing again; one that does not
   *  `stretch` gives a stretched panel its width back. */
  setStage(stage: StageId, stretches: boolean): void;
  /** While the map is armed it takes at least half of the frame, a stretched panel giving it back and the
   *  rule list stepping aside in a narrow frame; disarmed, the panel goes back to its width, or stays as
   *  the pick left it with `keepPanel`. */
  setArmed(armed: boolean, keepPanel?: boolean): void;
  /** The map shows a place now: a stretched panel gives it back, as arming does, and the camera hears of
   *  the view's new edges at once. */
  giveMap(): void;
  /** Folds the panel away, the map taking its width, or shows it again at its width and stretch. */
  setCollapsed(collapsed: boolean): void;
  collapsed(): boolean;
  /** Hides every part of the frame over the map, the map's own controls too, and shows `hint` a moment;
   *  null brings them back. */
  setClean(hint: string | null): void;
  /** Whether the author drags the panel's edge now. */
  dragging(): boolean;
  dispose(): void;
}

export interface ShellFrameParts {
  readonly top: HTMLElement;
  readonly panel: HTMLElement;
  readonly status: HTMLElement;
}

export interface ShellFrameEvents {
  /** The edges the frame's bars and panels cover, in screen px of the canvas, whenever they move. */
  readonly onView: (insets: ViewInsets) => void;
  /** The panel folded away or showed again; `keyboardInside` while a control of it held the keyboard. */
  readonly onFold?: (folded: boolean, keyboardInside: boolean) => void;
}

/** Where the panel's width is kept between editors: read once, written when the author sets it. */
export interface PanelWidthStore {
  read(): number;
  store(width: number): void;
}

export function createShellFrame(
  words: EditorMessages['shell'],
  parts: ShellFrameParts,
  canvas: HTMLCanvasElement,
  events: ShellFrameEvents,
  widthStore: PanelWidthStore,
): ShellFrame {
  const frame = element('div', 'editor-frame');
  const splitter = element('div', 'editor-splitter');
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  splitter.setAttribute('aria-label', words.splitter);
  splitter.tabIndex = 0;
  setTip(splitter, words.splitterTip);
  const stretch = button('editor-stretch');
  const view = element('main', 'editor-view');
  const cleanHint = element('p', 'editor-clean-hint');
  cleanHint.setAttribute('role', 'status');
  setHidden(cleanHint, true);
  setStyleVar(frame, '--editor-clean-hint-ms', `${CLEAN_HINT_MS}ms`);
  view.append(cleanHint);
  frame.append(parts.top, parts.panel, splitter, stretch, view, parts.status);

  /** The open stage lets the panel stretch over the map, and it does now: the width the author set stays
   *  `chosen` meanwhile, and both stay while the panel is `folded`. */
  let stretchable = false;
  let stretched = false;
  let folded = false;
  const showStretch = (): void => {
    setHidden(stretch, !stretchable || folded);
    setHidden(splitter, stretched || folded);
    // Out of the keyboard's and the pointer's way, laid out still.
    parts.panel.toggleAttribute('inert', folded);
    if (stretched) frame.dataset.stretched = '';
    else delete frame.dataset.stretched;
    if (folded) frame.dataset.collapsed = '';
    else delete frame.dataset.collapsed;
    stretch.innerHTML = stretched ? SHELL_GLYPH.restore : SHELL_GLYPH.stretch;
    const name = stretched ? words.panelRestore : words.panelStretch;
    setAttribute(stretch, 'aria-label', name);
    setTip(stretch, name);
  };
  const setStretched = (on: boolean): void => {
    if (stretched === on) return;
    stretched = on;
    showStretch();
  };
  stretch.addEventListener('click', () => setStretched(!stretched));
  showStretch();

  /** The width the author set; the frame shows it clamped to the room there is and the stage's least. */
  let chosen = widthStore.read();
  /** The width the map's arming set aside, put back once it is not armed. */
  let beforeArmed: number | null = null;
  let stage: StageId | undefined;
  const frameWidth = (): number => frame.offsetWidth;
  const least = (): number => panelMinimum(stage, frame.dataset.armed === 'narrow');
  // A frame not laid out yet has no room to clamp to.
  const shown = (): number =>
    frameWidth() === 0 ? Math.max(chosen, least()) : clampPanelWidth(chosen, frameWidth(), least());
  const applyWidth = (): void => setStyleVar(frame, '--editor-panel-width', `${shown()}px`);
  const keep = (width: number): void => {
    chosen = width;
    beforeArmed = null;
    widthStore.store(chosen);
    applyWidth();
  };
  const choose = (width: number): void => keep(clampPanelWidth(width, frameWidth(), least()));
  // The default stays the default on every stage, however wide this one shows it.
  const reset = (): void => keep(PANEL_DEFAULT_PX);
  applyWidth();

  // The view's box moves with the panel, the window and the interface scale alike.
  const reportView = (): void => {
    applyWidth();
    const at = view.getBoundingClientRect();
    if (at.width === 0 || at.height === 0) return;
    if (view.offsetWidth < NARROW_VIEW_PX) view.dataset.narrow = '';
    else delete view.dataset.narrow;
    const canvasAt = canvas.getBoundingClientRect();
    events.onView({
      top: at.top - canvasAt.top,
      right: canvasAt.right - at.right,
      bottom: canvasAt.bottom - at.bottom,
      left: at.left - canvasAt.left,
    });
  };
  const observer = new ResizeObserver(reportView);
  observer.observe(view);
  observer.observe(frame);

  let dragging = false;
  splitter.addEventListener('pointerdown', (event) => {
    dragging = true;
    splitter.setPointerCapture(event.pointerId);
  });
  splitter.addEventListener('lostpointercapture', () => {
    dragging = false;
  });
  splitter.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    const box = frame.getBoundingClientRect();
    // Client px over the frame's design px.
    choose(((event.clientX - box.left) * frame.offsetWidth) / box.width);
  });
  splitter.addEventListener('dblclick', reset);
  // An edge the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(splitter);
  splitter.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const step = event.key === WIDER_KEY ? 1 : event.key === NARROWER_KEY ? -1 : 0;
    if (step !== 0) choose(shown() + step * PANEL_KEY_STEP_PX);
    else if (event.key === RESET_KEY) reset();
    else return;
    event.preventDefault();
  });

  function fold(next: boolean): void {
    if (folded === next) return;
    const keyboardInside = parts.panel.contains(document.activeElement);
    folded = next;
    showStretch();
    events.onFold?.(folded, keyboardInside);
  }

  return {
    element: frame,
    view,
    setStage(next, stretches) {
      fold(false);
      stage = next;
      setAttribute(frame, 'data-stage', next);
      // Between stages that stretch, the panel stays as it is.
      stretchable = stretches;
      if (!stretches) stretched = false;
      showStretch();
      applyWidth();
    },
    setArmed(armed, keepPanel = false) {
      // Arming and disarming change the stage's least width too: a rule list stepping aside frees its column.
      if (!armed) {
        delete frame.dataset.armed;
        // A pick from a list beside the map leaves the panel as the pick opened it.
        if (beforeArmed !== null && !keepPanel) chosen = beforeArmed;
        beforeArmed = null;
      } else {
        // The map a pick needs shows again, at the width the author set.
        setStretched(false);
        frame.dataset.armed = frameWidth() < ARMED_LIST_ASIDE_PX ? 'narrow' : 'wide';
        const most = frameWidth() * (1 - ARMED_VIEW_SHARE);
        if (beforeArmed === null && shown() > most) {
          beforeArmed = chosen;
          chosen = most;
        }
      }
      applyWidth();
    },
    giveMap() {
      if (!stretched) return;
      setStretched(false);
      reportView();
    },
    setCollapsed: fold,
    collapsed: () => folded,
    setClean(hint) {
      if (hint === null) delete frame.dataset.clean;
      else frame.dataset.clean = '';
      // Shown anew, the hint fades out again from the start.
      write(cleanHint, hint ?? '');
      setHidden(cleanHint, hint === null);
    },
    dragging: () => dragging,
    dispose() {
      observer.disconnect();
      frame.remove();
    },
  };
}
