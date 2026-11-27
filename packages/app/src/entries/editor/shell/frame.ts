import type { StageId } from '@open-northland/editor/model';
import { element, setAttribute, setStyleVar, setTip } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ViewInsets } from '../../../view/camera/index.js';
import { keyboardFocusWithin } from './keys.js';
import {
  ARMED_LIST_ASIDE_PX,
  ARMED_PANE_SHARE,
  clampPaneWidth,
  defaultPaneWidth,
  NARROW_VIEW_PX,
  PANE_KEY_STEP_PX,
  type PaneState,
  paneStartsOpen,
  STAGE_LAYOUT,
  sidePanelWidth,
} from './layout.js';

const WIDER_KEY = 'ArrowLeft';
const NARROWER_KEY = 'ArrowRight';
const HIDE_KEY = 'Enter';

/**
 * The editor's frame (UI.md "Shell"): a top bar, a status bar, and between them a stage's panel and the
 * map view. A side stage puts its tool panel beside the map; a wide stage's panel is the workspace and
 * the map a pane on the right, behind a splitter, that the author shows, hides and resizes.
 */
export interface ShellFrame {
  readonly element: HTMLElement;
  /** Where the map shows: nothing covers the canvas here. */
  readonly view: HTMLElement;
  setStage(stage: StageId): void;
  /** Give side stage `stage` the wide layout while a table of it is open, or its own again. */
  setWide(stage: StageId, wide: boolean): void;
  /** Show or hide the open wide stage's map pane; a side stage has none. */
  togglePane(): void;
  /** While the map is armed a wide stage's pane shows, at least half of the frame, the rule list
   *  stepping aside in a narrow frame; disarmed, the pane goes back to how it stood, or stays as the pick
   *  opened it with `keepPane`. */
  setArmed(armed: boolean, keepPane?: boolean): void;
  /** Whether the author drags the splitter now. */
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
  /** Where the open stage's map stands now. */
  readonly onPane: (state: PaneState) => void;
  /** The splitter's Enter hid the pane: the keyboard goes to the button that shows it again. */
  readonly onPaneHiddenByKey: () => void;
}

export function createShellFrame(
  words: EditorMessages['shell'],
  parts: ShellFrameParts,
  canvas: HTMLCanvasElement,
  events: ShellFrameEvents,
): ShellFrame {
  const frame = element('div', 'editor-frame');
  const splitter = element('div', 'editor-splitter');
  splitter.setAttribute('role', 'separator');
  splitter.setAttribute('aria-orientation', 'vertical');
  splitter.setAttribute('aria-label', words.splitter);
  splitter.tabIndex = 0;
  setTip(splitter, words.splitterTip);
  const view = element('main', 'editor-view');
  frame.append(parts.top, parts.panel, splitter, view, parts.status);

  let stage: StageId | null = null;
  /** The side stages a table of which takes the wide layout now. */
  const widened = new Set<StageId>();
  const layoutOf = (of: StageId) => (widened.has(of) ? 'wide' : STAGE_LAYOUT[of]);
  const paneOpen = new Map<StageId, boolean>();
  let paneWidth: number | null = null;
  /** How the pane stood when the map was armed, put back once it is not. */
  let beforeArmed: { readonly open: boolean; readonly width: number | null } | null = null;
  const frameWidth = (): number => frame.offsetWidth;
  const wide = (): boolean => stage !== null && layoutOf(stage) === 'wide';
  const paneState = (): PaneState => {
    if (stage === null || !wide()) return 'side';
    return paneOpen.get(stage) === true ? 'open' : 'closed';
  };

  const setPaneWidth = (width: number): void => {
    paneWidth = clampPaneWidth(width, frameWidth());
    setStyleVar(frame, '--editor-pane-width', `${paneWidth}px`);
  };
  const applyPane = (): void => {
    const state = paneState();
    if (state === 'side') frame.removeAttribute('data-pane');
    else setAttribute(frame, 'data-pane', state);
    events.onPane(state);
  };
  const setPane = (open: boolean): void => {
    if (stage === null || !wide()) return;
    paneOpen.set(stage, open);
    applyPane();
  };

  const applyLayout = (): void => {
    if (stage === null) return;
    setAttribute(frame, 'data-layout', layoutOf(stage));
    if (wide()) {
      if (paneWidth === null) setPaneWidth(defaultPaneWidth(frameWidth()));
      if (!paneOpen.has(stage)) paneOpen.set(stage, paneStartsOpen(stage, frameWidth()));
    }
    applyPane();
  };

  // The view's box moves with the layout, the window and the interface scale alike.
  const observer = new ResizeObserver(() => {
    if (paneWidth !== null) setPaneWidth(paneWidth);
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
    setPaneWidth(((box.right - event.clientX) * frame.offsetWidth) / box.width);
  });
  splitter.addEventListener('dblclick', () => setPane(false));
  // A splitter the mouse focused leaves the arrows to the map (UI.md "Keyboard").
  const keyboardFocused = keyboardFocusWithin(splitter);
  splitter.addEventListener('keydown', (event) => {
    if (!keyboardFocused(event)) return;
    const step = event.key === WIDER_KEY ? 1 : event.key === NARROWER_KEY ? -1 : 0;
    if (step !== 0) {
      event.preventDefault();
      setPaneWidth(view.offsetWidth + step * PANE_KEY_STEP_PX);
    } else if (event.key === HIDE_KEY) {
      event.preventDefault();
      setPane(false);
      events.onPaneHiddenByKey();
    }
  });

  return {
    element: frame,
    view,
    setStage(next) {
      stage = next;
      setAttribute(frame, 'data-stage', next);
      setStyleVar(frame, '--editor-panel-width', `${sidePanelWidth(next)}px`);
      applyLayout();
    },
    setWide(of, on) {
      if (on) widened.add(of);
      else widened.delete(of);
      if (of === stage) applyLayout();
    },
    togglePane() {
      setPane(paneState() === 'closed');
    },
    setArmed(armed, keepPane = false) {
      if (!armed) {
        delete frame.dataset.armed;
        // A pick from a list beside the map leaves the pane as the pick opened it.
        if (keepPane) beforeArmed = null;
        if (beforeArmed !== null) {
          const { open, width } = beforeArmed;
          beforeArmed = null;
          if (width !== null) setPaneWidth(width);
          setPane(open);
        }
        return;
      }
      frame.dataset.armed = frameWidth() < ARMED_LIST_ASIDE_PX ? 'narrow' : 'wide';
      if (!wide() || beforeArmed !== null) return;
      beforeArmed = { open: paneState() === 'open', width: paneWidth };
      setPaneWidth(Math.max(paneWidth ?? 0, frameWidth() * ARMED_PANE_SHARE));
      setPane(true);
    },
    dragging: () => dragging,
    dispose() {
      observer.disconnect();
      frame.remove();
    },
  };
}
