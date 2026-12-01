import { MIN_START_GAP_HEXES } from '@open-northland/editor/players';
import { components } from '@open-northland/sim';
import { button, element, setAttribute, setHidden, setTip, write } from '../../../../hud/dom/parts/dom.js';
import { CHEST_DOT_COLOUR } from '../../../../hud/minimap/dots.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { bcp47Tag, formatMessage } from '../../../../i18n/index.js';
import {
  DRAWS_FROM_ZOOM,
  HEX_WASH,
  LEGEND_ROWS,
  type LegendSign,
  TAKEN_RIM,
  VIEW_LAYERS,
  type ViewLayerId,
  type Wash,
} from '../../layers/catalogue.js';
import { HEIGHT_RAMP, heightRampColour } from '../../layers/height-ramp.js';
import type { HeightRange } from '../../layers/land-heights.js';

const RED_SHIFT = 16;
const GREEN_SHIFT = 8;
const BYTE = 0xff;
const HEX_DIGITS = 6;
const LEGEND_ROWS_ID = 'editor-legend-rows';
/** Where on the ramp land of one height takes its colour. */
const RAMP_MIDDLE = 0.5;

/** A row of the legend: its sign, none for a note, and its words. */
interface Row {
  readonly sign: string | null;
  readonly text: string;
}

function cssColour(colour: number): string {
  return `#${colour.toString(16).padStart(HEX_DIGITS, '0')}`;
}

function cssWash({ colour, alpha }: Wash): string {
  return `rgb(${(colour >> RED_SHIFT) & BYTE} ${(colour >> GREEN_SHIFT) & BYTE} ${colour & BYTE} / ${alpha})`;
}

export interface Legend {
  /** The card in the view's top right corner. */
  readonly element: HTMLElement;
  /** The rows of `layers`, the ones on now; none hides the card. */
  show(layers: ReadonlySet<ViewLayerId>): void;
  /** The view's zoom, which a row names while its layer waits for a closer one. */
  setZoom(scale: number): void;
  /** The rows of what the open stage draws on the map itself, after the layers' rows; none to clear. */
  setStageRows(signs: readonly LegendSign[]): void;
  /** `layer`'s rows in place of its own; null gives its own back. */
  setLayerRows(layer: ViewLayerId, signs: readonly LegendSign[] | null): void;
  dispose(): void;
}

/**
 * The legend of the view layers that are on, whose title folds it. The fold is
 * kept for the session; until the author folds or opens it, it is folded in a narrow view
 * (`data-narrow`). `heights` gives the ends of the „Wysokości” wash as they stand.
 */
export function createLegend(
  words: EditorMessages['shell'],
  heights: () => HeightRange,
  view: HTMLElement,
): Legend {
  const legend = element('div', 'editor-legend');
  const head = button('editor-legend__head');
  write(head, words.legendTitle);
  const rowList = element('ul', 'editor-legend__rows');
  rowList.id = LEGEND_ROWS_ID;
  head.setAttribute('aria-controls', LEGEND_ROWS_ID);
  // A screen reader hears the rows a layer or the zoom changes.
  rowList.setAttribute('aria-live', 'polite');
  legend.append(head, rowList);
  // The signs take the colours the layers draw with.
  for (const [state, wash] of Object.entries(HEX_WASH))
    legend.style.setProperty(`--editor-hex-${state}`, cssWash(wash));
  legend.style.setProperty('--editor-taken-rim', cssColour(TAKEN_RIM));
  legend.style.setProperty('--editor-chest', cssColour(CHEST_DOT_COLOUR));
  legend.style.setProperty(
    '--editor-heights-ramp',
    `linear-gradient(90deg, ${HEIGHT_RAMP.map(cssColour).join(', ')})`,
  );
  legend.style.setProperty('--editor-heights-middle', cssColour(heightRampColour(RAMP_MIDDLE)));
  /** Whether the author folded the legend; null follows the view's width. */
  let folded: boolean | null = null;
  const showFold = (): void => {
    const shut = folded ?? 'narrow' in view.dataset;
    setHidden(rowList, shut);
    setAttribute(head, 'aria-expanded', String(!shut));
    setTip(head, shut ? words.legendShow : words.legendHide);
  };
  head.addEventListener('click', () => {
    folded = head.getAttribute('aria-expanded') === 'true';
    showFold();
  });
  const observer = new ResizeObserver(showFold);
  observer.observe(view);
  const percent = new Intl.NumberFormat(bcp47Tag(), { style: 'percent', maximumFractionDigits: 0 });
  let on: ReadonlySet<ViewLayerId> = new Set();
  /** The layers whose rows stand in place of their own. */
  const rowsInstead = new Map<ViewLayerId, readonly LegendSign[]>();
  let stageRows: readonly LegendSign[] = [];
  let scale = 1;
  /** The rows as last drawn; null before the first draw. */
  let shown: string | null = null;

  /** „Wysokości”'s row, the land counted only once the layer is on: the ramp's ends, an end some land
   *  lies past said so, or on land of one height that height in the ramp's middle colour. */
  const heightsRow = (): Row => {
    const range = heights();
    if (range.low === range.high)
      return { sign: 'heightsFlat', text: formatMessage(words.legend.heightsFlat, { low: range.low }) };
    const ends = {
      low: range.below ? formatMessage(words.heightAtMost, { value: range.low }) : range.low,
      high: range.above ? formatMessage(words.heightAtLeast, { value: range.high }) : range.high,
    };
    return { sign: 'heights', text: formatMessage(words.legend.heights, ends) };
  };
  /** A layer's rows, and while the layer waits for a closer zoom, a note from which zoom it draws: a row
   *  without a sign. */
  const rowsOf = (layer: ViewLayerId): Row[] => {
    const rows = (rowsInstead.get(layer) ?? LEGEND_ROWS[layer]).map(
      (sign): Row =>
        sign === 'heights' ? heightsRow() : { sign, text: formatMessage(words.legend[sign], {}) },
    );
    const from = DRAWS_FROM_ZOOM[layer];
    const said = words.layers[layer];
    if (from === undefined || scale >= from || !('later' in said)) return rows;
    const zooms = { zoom: percent.format(from), now: percent.format(scale) };
    return [...rows, { sign: null, text: formatMessage(said.later, zooms) }];
  };
  const draw = (): void => {
    const rows = [
      ...VIEW_LAYERS.filter((layer) => on.has(layer)).flatMap(rowsOf),
      ...stageRows.map((sign) => ({
        sign,
        text: formatMessage(words.legend[sign], {
          gap: MIN_START_GAP_HEXES,
          spacing: components.SIGNPOST_SPACING_NODES,
        }),
      })),
    ];
    const key = rows.map(({ sign, text }) => `${sign}:${text}`).join('\n');
    if (key === shown) return;
    shown = key;
    rowList.replaceChildren(
      ...rows.map(({ sign, text }) => {
        const row = element(
          'li',
          sign === null ? 'editor-legend__row editor-legend__note' : 'editor-legend__row',
        );
        const said = element('span', '');
        write(said, text);
        if (sign === null) {
          row.append(said);
          return row;
        }
        row.dataset.sign = sign;
        const mark = element('i', 'editor-legend__sign');
        mark.setAttribute('aria-hidden', 'true');
        row.append(mark, said);
        return row;
      }),
    );
    setHidden(legend, rows.length === 0);
  };
  draw();
  showFold();
  return {
    element: legend,
    show(layers) {
      on = layers;
      draw();
    },
    setZoom(next) {
      scale = next;
      draw();
    },
    setStageRows(signs) {
      stageRows = signs;
      draw();
    },
    setLayerRows(layer, signs) {
      if (signs === null) rowsInstead.delete(layer);
      else rowsInstead.set(layer, signs);
      draw();
    },
    dispose: () => observer.disconnect(),
  };
}
