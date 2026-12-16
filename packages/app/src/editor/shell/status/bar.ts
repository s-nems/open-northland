import { bcp47Tag, formatMessage, pluralForm } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import {
  button,
  element,
  isDisabled,
  setAttribute,
  setDisabled,
  setHidden,
  setTip,
  write,
} from '@open-northland/ui/parts/dom';
import { nodeBounds } from '@open-northland/world-view/picking';
import type { EditorMessages } from '../../../i18n/editor/index.js';
import { EDITOR_ZOOM_RANGE } from '../../view/camera.js';
import { SHELL_GLYPH } from '../glyphs.js';
import { BLOCKING_SIGN, type ProblemSummary, paintMark } from '../marks.js';
import type { HexLine } from './hex-line.js';
import { createMouseLine, type ToolHint } from './mouse-line.js';
import { type CursorPosition, createPositionReadout } from './position.js';
import { writeRich } from './rich-text.js';

/** Cells across and down. */
interface MapSize {
  readonly width: number;
  readonly height: number;
}

/** The readout shows whole percent; a zoom stands at a bound of the range once the readout shows it. */
const PERCENT = 100;
/** Layout px a hint may end past the hint line before one measure alone rules it out; the line is
 *  laid out again to tell for one ending nearer. */
const FIT_SLACK_PX = 2;
/** The fits kept before the oldest is let go: as many as a session's tools and their hints give. */
const KEPT_FITS = 64;

export interface StatusBarActions {
  readonly undo: () => void;
  readonly redo: () => void;
  readonly openCheck: () => void;
  readonly zoom: (direction: 1 | -1) => void;
  /** The map's size was pressed: it opens „Zmień rozmiar mapy”. */
  readonly resize: () => void;
}

/**
 * The status bar: undo and redo, the problem summary that opens Check, the trail,
 * the mouse line, the map's size, which opens the resize, the cursor's position with the hex line, the
 * view's layers, the minimap's buttons and the zoom.
 */
export interface StatusBar {
  readonly element: HTMLElement;
  /** The view's layers, which `shell/view-bar/bar.ts` fills. */
  readonly view: HTMLElement;
  /** Where the minimap's buttons stand, beside the zoom under it, which `shell/minimap/` fills. */
  readonly minimap: HTMLElement;
  /** The next steps to undo and redo, named in their tooltips; null when there is none. */
  setHistory(undo: string | null, redo: string | null): void;
  setSummary(summary: ProblemSummary): void;
  showPosition(position: CursorPosition): void;
  /** The hex line after the position; empty while the cursor is on no hex. */
  showHexLine(line: HexLine | null): void;
  /** The editor world lags the map, or is the map's again: what a hex allows dims meanwhile. */
  setWorldStale(stale: boolean): void;
  setZoom(scale: number): void;
  /** What the left button does now, and the keys of the stage's tool after it; null on a stage without
   *  a tool of its own. */
  setMouse(left: string | null, tool: readonly ToolHint[]): void;
  /** What the wheel over the map does now. */
  setWheel(does: string): void;
  /** The stage's tool armed by its name, which Esc puts down; null for the pointer. */
  setArmed(name: string | null): void;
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

  // In cells, as the map is made, and in the hexes „Pozycja” counts; it opens the resize.
  const cells = button('editor-status__link editor-status__item editor-status__size');
  cells.addEventListener('click', actions.resize);
  // One flex item, so the link's gap stands round the reading and never between its words.
  const cellsText = element('span', '');
  cells.append(cellsText);
  const nodes = nodeBounds(size);
  const tag = bcp47Tag();
  writeRich(
    cellsText,
    words.size,
    {
      width: size.width,
      height: size.height,
      cells: pluralForm(size.height, words.cells, tag),
      hexWidth: nodes.width,
      hexHeight: nodes.height,
      hexes: pluralForm(nodes.height, words.hexes, tag),
    },
    ['width', 'height', 'hexWidth', 'hexHeight'],
  );
  setTip(cells, formatMessage(words.sizeTip, { width: nodes.width, height: nodes.height }));
  const position = createPositionReadout(words, nodes);
  const hexLine = element('span', 'editor-status__item editor-hexline');
  const hexWhat = element('span', '');
  const hexState = element('span', 'editor-hexline__state');
  hexLine.append(hexWhat, hexState);
  const writeHexLine = (line: HexLine | null): void => {
    write(hexWhat, line?.what ?? '');
    write(hexState, line?.state ?? '');
  };

  const zoom = element('div', 'editor-zoom');
  const zoomOut = button('on-medallion', GLYPH.minus);
  zoomOut.setAttribute('aria-label', words.zoomOut);
  zoomOut.addEventListener('click', () => {
    if (!isDisabled(zoomOut)) actions.zoom(-1);
  });
  const zoomIn = button('on-medallion', GLYPH.plus);
  zoomIn.setAttribute('aria-label', words.zoomIn);
  zoomIn.addEventListener('click', () => {
    if (!isDisabled(zoomIn)) actions.zoom(1);
  });
  const percent = element('span', 'editor-zoom__value');
  setTip(percent, words.zoomTip);
  zoom.append(zoomOut, percent, zoomIn);
  const percentFormat = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });

  const view = element('div', 'editor-viewbar');
  const minimap = element('div', 'editor-minimap-controls');

  bar.append(
    undo,
    redo,
    summary,
    trail,
    mouse.element,
    cells,
    position.element,
    hexLine,
    view,
    minimap,
    zoom,
  );
  // A narrow bar drops whole parts, never a cut word: the constant mouse hints from
  // the right, then the tool's keys from the right, then the map's size, the left button's hint, last the
  // way back to the pointer and the armed tool's name.
  let toolHints: readonly HTMLElement[] = [];
  /** How many parts left the bar, by the line's width, whether the size showed and what the line and
   *  the size say: a line laid out alike leaves alike, so a tool's hints coming back fit without laying
   *  the page out. */
  const fits = new Map<string, number>();
  /** Hides the first `count` parts of `leaving` and shows the rest. */
  const leave = (leaving: readonly HTMLElement[], count: number): void => {
    for (const [at, part] of leaving.entries()) setHidden(part, at < count);
  };
  /** How many parts of `leaving` the line sheds to fit, laying it out as it goes; `before` is the part
   *  the hints stand after, the line's last once they all left. */
  const measure = (
    line: HTMLElement,
    hints: readonly HTMLElement[],
    before: HTMLElement,
    leaving: readonly HTMLElement[],
  ): number => {
    leave(leaving, 0);
    if (line.scrollWidth <= line.clientWidth) return 0;
    // The hints are the line's last parts and leave from its end, so the ones staying keep their place:
    // one measure of the line as it stands rules out each count of hints that leaves it more than
    // FIT_SLACK_PX too long, and settles one whose last hint ends more than that short of the edge;
    // only the counts between lay it out again.
    const room = line.getBoundingClientRect();
    const slack = (FIT_SLACK_PX * room.width) / (line.offsetWidth || 1);
    const ends = [...hints, before].map((part) => part.getBoundingClientRect().right);
    let gone = 0;
    while (gone < hints.length && (ends[gone] ?? 0) > room.right + slack) gone++;
    leave(leaving, gone);
    const lastEnd = ends[gone];
    if (lastEnd !== undefined && lastEnd < room.right - slack) return gone;
    for (; gone < leaving.length; gone++) {
      if (line.scrollWidth <= line.clientWidth) return gone;
      const part = leaving[gone];
      if (part !== undefined) part.hidden = true;
    }
    return gone;
  };
  const fit = (entries?: readonly ResizeObserverEntry[]): void => {
    const line = mouse.element;
    const hints = [...[...mouse.constants].reverse(), ...[...toolHints].reverse()];
    const leaving = [...hints, cells, mouse.left, ...mouse.armed];
    const width = entries?.at(-1)?.contentRect.width;
    if (width === undefined) {
      measure(line, hints, mouse.left, leaving);
      return;
    }
    // A font still loading lays the text out at other widths once it lands.
    if (document.fonts.status !== 'loaded') {
      fits.clear();
      measure(line, hints, mouse.left, leaving);
      return;
    }
    // The size stands beside the line, so the width reported depends on whether the size shows.
    const key = [width, cells.hidden, cells.textContent, mouse.said()].join('\n');
    const known = fits.get(key);
    if (known !== undefined) {
      leave(leaving, known);
      return;
    }
    if (fits.size >= KEPT_FITS) fits.clear();
    fits.set(key, measure(line, hints, mouse.left, leaving));
  };
  const observer = new ResizeObserver(fit);
  observer.observe(mouse.element);
  // A line observed anew is reported after the frame's layout, so a change fits once a frame on a fresh
  // layout instead of forcing one in the task that wrote it.
  const refit = (): void => {
    observer.unobserve(mouse.element);
    observer.observe(mouse.element);
  };

  let scale = 1;
  /** A zoom button refuses at its bound of the range. */
  const showZoom = (): void => {
    const shown = Math.round(scale * PERCENT);
    const atMin = shown <= Math.round(EDITOR_ZOOM_RANGE.min * PERCENT);
    const atMax = shown >= Math.round(EDITOR_ZOOM_RANGE.max * PERCENT);
    setDisabled(zoomOut, atMin);
    setDisabled(zoomIn, atMax);
    const bound = (template: string, at: number): string =>
      formatMessage(template, { zoom: percentFormat.format(at) });
    setTip(zoomOut, atMin ? bound(words.zoomMin, EDITOR_ZOOM_RANGE.min) : words.zoomOut);
    setTip(zoomIn, atMax ? bound(words.zoomMax, EDITOR_ZOOM_RANGE.max) : words.zoomIn);
    write(percent, percentFormat.format(scale));
  };
  const step = (control: HTMLButtonElement, next: string | null, template: string, none: string): void => {
    setDisabled(control, next === null);
    setTip(control, next === null ? none : formatMessage(template, { step: next }));
  };
  return {
    element: bar,
    view,
    minimap,
    setHistory(nextUndo, nextRedo) {
      step(undo, nextUndo, words.undoStep, words.nothingToUndo);
      step(redo, nextRedo, words.redoStep, words.nothingToRedo);
    },
    setSummary({ state, text }) {
      paintMark(summaryMark, state, state === 'blocking' ? BLOCKING_SIGN : '');
      write(summaryText, text);
      setAttribute(summary, 'aria-label', `${text}. ${words.openCheck}`);
    },
    showPosition(at) {
      position.show(at);
    },
    showHexLine(line) {
      writeHexLine(line);
    },
    setWorldStale(stale) {
      hexState.classList.toggle('editor-hexline__state--stale', stale);
    },
    setZoom(next) {
      scale = next;
      showZoom();
    },
    setMouse(left, tool) {
      const said = mouse.setLeft(left);
      const hints = mouse.setTool(tool);
      if (!said && hints === toolHints) return;
      toolHints = hints;
      refit();
    },
    setWheel(does) {
      if (mouse.setWheel(does)) refit();
    },
    setArmed(name) {
      if (mouse.setArmed(name)) refit();
    },
    dispose: () => observer.disconnect(),
  };
}
