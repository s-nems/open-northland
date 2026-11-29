import type { StageId } from '@open-northland/editor/model';
import { button, element, setAttribute, setHidden, setStyleVar, setTip } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ViewInsets } from '../../../view/camera/index.js';
import { SHELL_GLYPH } from './glyphs.js';
import { keyboardFocusWithin } from './keys.js';
import {
  ARMED_LIST_ASIDE_PX,
  ARMED_VIEW_SHARE,
  clampPanelWidth,
  NARROW_VIEW_PX,
  PANEL_DEFAULT_PX,
  PANEL_KEY_STEP_PX,
} from './layout.js';

const WIDER_KEY = 'ArrowRight';
const NARROWER_KEY = 'ArrowLeft';
const RESET_KEY = 'Enter';

/**
 * The editor's frame: a top bar, a status bar, and between them the stage's panel and the map view. The
 * panel's inner edge is a handle that sets its width for every stage; the map takes the rest. On a stage
 * that `stretches`, a button at the edge spreads the panel over the whole map and back.
 */
export interface ShellFrame {
  readonly element: HTMLElement;
  /** Where the map shows: nothing covers the canvas here. */
  readonly view: HTMLElement;
  /** Opens `stage`; one that does not `stretch` gives a stretched panel its width back. */
  setStage(stage: StageId, stretches: boolean): void;
  /** While the map is armed it takes at least half of the frame, a stretched panel giving it back and the
   *  rule list stepping aside in a narrow frame; disarmed, the panel goes back to its width, or stays as
   *  the pick left it with `keepPanel`. */
  setArmed(armed: boolean, keepPanel?: boolean): void;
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
  frame.append(parts.top, parts.panel, splitter, stretch, view, parts.status);

  /** The open stage lets the panel stretch over the map, and it does now: the width the author set stays
   *  `chosen` meanwhile. */
  let stretchable = false;
  let stretched = false;
  const showStretch = (): void => {
    setHidden(stretch, !stretchable);
    setHidden(splitter, stretched);
    if (stretched) frame.dataset.stretched = '';
    else delete frame.dataset.stretched;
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

  /** The width the author set; the frame shows it clamped to the room there is. */
  let chosen = widthStore.read();
  /** The width the map's arming set aside, put back once it is not armed. */
  let beforeArmed: number | null = null;
  const frameWidth = (): number => frame.offsetWidth;
  // A frame not laid out yet has no room to clamp to.
  const shown = (): number => (frameWidth() === 0 ? chosen : clampPanelWidth(chosen, frameWidth()));
  const applyWidth = (): void => setStyleVar(frame, '--editor-panel-width', `${shown()}px`);
  const choose = (width: number): void => {
    chosen = clampPanelWidth(width, frameWidth());
    beforeArmed = null;
    widthStore.store(chosen);
    applyWidth();
  };
  applyWidth();

  // The view's box moves with the panel, the window and the interface scale alike.
  const observer = new ResizeObserver(() => {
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
  });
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
  splitter.addEventListener('dblclick', () => choose(PANEL_DEFAULT_PX));
  // An edge the mouse focused leaves the arrows to the map.
  const keyboardFocused = keyboardFocusWithin(splitter);
  splitter.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const step = event.key === WIDER_KEY ? 1 : event.key === NARROWER_KEY ? -1 : 0;
    if (step !== 0) choose(shown() + step * PANEL_KEY_STEP_PX);
    else if (event.key === RESET_KEY) choose(PANEL_DEFAULT_PX);
    else return;
    event.preventDefault();
  });

  return {
    element: frame,
    view,
    setStage(next, stretches) {
      setAttribute(frame, 'data-stage', next);
      // Between stages that stretch, the panel stays as it is.
      stretchable = stretches;
      if (!stretches) stretched = false;
      showStretch();
    },
    setArmed(armed, keepPanel = false) {
      if (!armed) {
        delete frame.dataset.armed;
        // A pick from a list beside the map leaves the panel as the pick opened it.
        if (beforeArmed !== null && !keepPanel) {
          chosen = beforeArmed;
          applyWidth();
        }
        beforeArmed = null;
        return;
      }
      // The map a pick needs shows again, at the width the author set.
      setStretched(false);
      frame.dataset.armed = frameWidth() < ARMED_LIST_ASIDE_PX ? 'narrow' : 'wide';
      const most = frameWidth() * (1 - ARMED_VIEW_SHARE);
      if (beforeArmed !== null || shown() <= most) return;
      beforeArmed = chosen;
      chosen = most;
      applyWidth();
    },
    dragging: () => dragging,
    dispose() {
      observer.disconnect();
      frame.remove();
    },
  };
}
