import type { StageId } from '@open-northland/editor/model';
import { element, setAttribute, setStyleVar, setTip } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import type { ViewInsets } from '../../../view/camera/index.js';
import {
  clampPaneWidth,
  defaultPaneWidth,
  PANE_KEY_STEP_PX,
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
  /** Show or hide the open wide stage's map pane; a side stage has none. */
  togglePane(): void;
  dispose(): void;
}

export interface ShellFrameParts {
  readonly top: HTMLElement;
  readonly panel: HTMLElement;
  readonly status: HTMLElement;
}

/**
 * `onView` hears, in screen px of `canvas`, the edges the frame's bars and panels cover whenever they
 * move; `onPane` whether the open stage's map pane shows.
 */
export function createShellFrame(
  words: EditorMessages['shell'],
  parts: ShellFrameParts,
  canvas: HTMLCanvasElement,
  onView: (insets: ViewInsets) => void,
  onPane: (open: boolean) => void,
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
  const paneOpen = new Map<StageId, boolean>();
  let paneWidth: number | null = null;
  const frameWidth = (): number => frame.offsetWidth;
  const wide = (): boolean => stage !== null && STAGE_LAYOUT[stage] === 'wide';
  const isPaneOpen = (): boolean => stage !== null && wide() && paneOpen.get(stage) === true;

  const setPaneWidth = (width: number): void => {
    paneWidth = clampPaneWidth(width, frameWidth());
    setStyleVar(frame, '--editor-pane-width', `${paneWidth}px`);
  };
  const applyPane = (): void => {
    const open = isPaneOpen();
    if (wide()) setAttribute(frame, 'data-pane', open ? 'open' : 'closed');
    else frame.removeAttribute('data-pane');
    onPane(open);
  };
  const setPane = (open: boolean): void => {
    if (stage === null || !wide()) return;
    paneOpen.set(stage, open);
    applyPane();
  };

  // The view's box moves with the layout, the window and the interface scale alike.
  const observer = new ResizeObserver(() => {
    const at = view.getBoundingClientRect();
    if (at.width === 0 || at.height === 0) return;
    const canvasAt = canvas.getBoundingClientRect();
    onView({
      top: at.top - canvasAt.top,
      right: canvasAt.right - at.right,
      bottom: canvasAt.bottom - at.bottom,
      left: at.left - canvasAt.left,
    });
    if (paneWidth !== null) setPaneWidth(paneWidth);
  });
  observer.observe(view);
  observer.observe(frame);

  splitter.addEventListener('pointerdown', (event) => splitter.setPointerCapture(event.pointerId));
  splitter.addEventListener('pointermove', (event) => {
    if (!splitter.hasPointerCapture(event.pointerId)) return;
    const box = frame.getBoundingClientRect();
    // Client px over the frame's design px.
    setPaneWidth(((box.right - event.clientX) * frame.offsetWidth) / box.width);
  });
  splitter.addEventListener('dblclick', () => setPane(false));
  splitter.addEventListener('keydown', (event) => {
    const step = event.key === WIDER_KEY ? 1 : event.key === NARROWER_KEY ? -1 : 0;
    if (step !== 0) {
      // The arrows move the splitter here, not the map.
      event.preventDefault();
      setPaneWidth(view.offsetWidth + step * PANE_KEY_STEP_PX);
    } else if (event.key === HIDE_KEY) setPane(false);
  });

  return {
    element: frame,
    view,
    setStage(next) {
      stage = next;
      setAttribute(frame, 'data-stage', next);
      setAttribute(frame, 'data-layout', STAGE_LAYOUT[next]);
      setStyleVar(frame, '--editor-panel-width', `${sidePanelWidth(next)}px`);
      if (wide()) {
        if (paneWidth === null) setPaneWidth(defaultPaneWidth(frameWidth()));
        if (!paneOpen.has(next)) paneOpen.set(next, paneStartsOpen(next, frameWidth()));
      }
      applyPane();
    },
    togglePane() {
      setPane(!isPaneOpen());
    },
    dispose() {
      observer.disconnect();
      frame.remove();
    },
  };
}
