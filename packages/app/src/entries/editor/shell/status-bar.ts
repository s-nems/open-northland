import { GLYPH } from '../../../hud/dom/icons.js';
import { button, element, setAttribute, setDisabled, setTip, write } from '../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage, pluralForm } from '../../../i18n/index.js';
import { SHELL_GLYPH } from './glyphs.js';
import type { ProblemSummary } from './marks.js';
import { createMouseLine } from './mouse-line.js';
import { type CursorPosition, createPositionReadout } from './position.js';
import { paintMark } from './stage-tabs.js';

/** Cells across and down; a cell is two hexes across. */
interface MapSize {
  readonly width: number;
  readonly height: number;
}

const NODES_PER_CELL = 2;
/** What the summary's seal shows while something blocks play. */
const BLOCKING_SIGN = '!';

export interface StatusBarActions {
  readonly undo: () => void;
  readonly redo: () => void;
  readonly openCheck: () => void;
  readonly zoom: (direction: 1 | -1) => void;
}

/**
 * The status bar (UI.md "Status bar"): undo and redo, the problem summary that opens Check, the trail,
 * the mouse line, the map's size, the cursor's position and the zoom.
 */
export interface StatusBar {
  readonly element: HTMLElement;
  /** The next steps to undo and redo, named in their tooltips; null when there is none. */
  setHistory(undo: string | null, redo: string | null): void;
  setSummary(summary: ProblemSummary): void;
  showPosition(position: CursorPosition): void;
  setZoom(scale: number): void;
  dispose(): void;
}

export function createStatusBar(
  words: EditorMessages['shell'],
  size: MapSize,
  trail: HTMLElement,
  actions: StatusBarActions,
): StatusBar {
  const bar = element('footer', 'on-bar editor-status');
  const undo = button('on-button editor-status__step', SHELL_GLYPH.undo);
  undo.setAttribute('aria-label', words.undo);
  undo.addEventListener('click', actions.undo);
  const redo = button('on-button editor-status__step', SHELL_GLYPH.redo);
  redo.setAttribute('aria-label', words.redo);
  redo.addEventListener('click', actions.redo);

  const summary = button('editor-status__link editor-summary');
  setTip(summary, words.openCheck);
  const summaryMark = element('span', 'editor-mark');
  const summaryText = element('span', '');
  summary.append(summaryMark, summaryText);
  summary.addEventListener('click', actions.openCheck);

  const mouse = createMouseLine(words.mouse);

  const cells = element('span', 'editor-status__item');
  write(
    cells,
    formatMessage(words.size, {
      width: size.width,
      height: size.height,
      cells: pluralForm(size.height, words.cells, bcp47Tag()),
    }),
  );
  setTip(
    cells,
    formatMessage(words.sizeTip, {
      width: size.width * NODES_PER_CELL,
      height: size.height * NODES_PER_CELL,
    }),
  );
  const position = createPositionReadout(words, {
    width: size.width * NODES_PER_CELL,
    height: size.height * NODES_PER_CELL,
  });

  const zoom = element('div', 'editor-zoom');
  const zoomOut = button('on-medallion', GLYPH.minus);
  zoomOut.setAttribute('aria-label', words.zoomOut);
  setTip(zoomOut, words.zoomOut);
  zoomOut.addEventListener('click', () => actions.zoom(-1));
  const zoomIn = button('on-medallion', GLYPH.plus);
  zoomIn.setAttribute('aria-label', words.zoomIn);
  setTip(zoomIn, words.zoomIn);
  zoomIn.addEventListener('click', () => actions.zoom(1));
  const percent = element('span', 'editor-zoom__value');
  setTip(percent, words.zoomTip);
  zoom.append(zoomOut, percent, zoomIn);
  const percentFormat = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });

  bar.append(undo, redo, summary, trail, mouse.element, cells, position.element, zoom);

  const step = (control: HTMLButtonElement, next: string | null, template: string, none: string): void => {
    setDisabled(control, next === null);
    setTip(control, next === null ? none : formatMessage(template, { step: next }));
  };
  return {
    element: bar,
    setHistory(nextUndo, nextRedo) {
      step(undo, nextUndo, words.undoStep, words.nothingToUndo);
      step(redo, nextRedo, words.redoStep, words.nothingToRedo);
    },
    setSummary({ state, text }) {
      paintMark(summaryMark, state, state === 'blocking' ? BLOCKING_SIGN : '');
      write(summaryText, text);
      setAttribute(summary, 'aria-label', `${text}. ${words.openCheck}`);
    },
    showPosition: position.show,
    setZoom(scale) {
      write(percent, percentFormat.format(scale));
    },
    dispose: mouse.dispose,
  };
}
