import { element, setTip, write } from '../../../../hud/dom/parts/dom.js';
import type { EditorMessages } from '../../../../i18n/editor/index.js';
import { formatMessage } from '../../../../i18n/index.js';
import { columnLeft, type FlowGrid } from './layout.js';
import type { PlanBand } from './plans/band.js';

/** Design px a heading keeps clear of the next one, and the least room „Od początku” takes before it
 *  reads as its step's number, 1: editor design values. */
const HEADING_GAP = 8;
const START_ROOM = 96;

/** The heads over `grid`'s columns in `row` and the lines between them in `separators`: a name over the
 *  first and the never-switched-on column and over the plan band, its step's number over every other
 *  column, `step` giving a column's step in the whole flow, the first counted as step 0. */
export function drawHeads(
  row: HTMLElement,
  separators: HTMLElement,
  grid: FlowGrid,
  band: PlanBand | null,
  words: EditorMessages['rules']['flow'],
  step: (column: number) => number,
): void {
  const { columnGap } = grid.metrics;
  row.style.width = `${grid.width}px`;
  row.replaceChildren();
  separators.replaceChildren();
  const separator = (left: number, className: string): void => {
    const line = element('i', className);
    line.style.left = `${left - columnGap / 2}px`;
    separators.append(line);
  };
  const heads: { left: number; text: string; tip: string }[] = [];
  grid.columns.forEach((column, at) => {
    const left = columnLeft(grid, at);
    if (column.kind === 'step') {
      const number = step(at) + 1;
      heads.push({ left, text: String(number), tip: formatMessage(words.stepTip, { step: number }) });
      if (at > 0) separator(left, 'editor-flow__separator');
      return;
    }
    const start = column.kind === 'start';
    heads.push({ left, text: start ? words.start : words.never, tip: start ? words.startTip : words.never });
    if (column.kind === 'never' && at > 0)
      separator(left, 'editor-flow__separator editor-flow__separator--never');
  });
  if (band !== null) {
    heads.push({ left: band.rect.x, text: words.plans.title, tip: words.plans.title });
    separator(band.rect.x, 'editor-flow__separator editor-flow__separator--plans');
  }
  // A heading may run on over the gap after its column, up to the next; the last runs free.
  heads.forEach(({ left, text, tip }, at) => {
    const head = element('span', 'editor-flow__heading');
    head.style.left = `${left}px`;
    const next = heads[at + 1];
    const room = next === undefined ? Number.POSITIVE_INFINITY : next.left - left - HEADING_GAP;
    if (next !== undefined) head.style.width = `${room}px`;
    const narrowStart = grid.columns[at]?.kind === 'start' && room < START_ROOM;
    write(head, narrowStart ? String(step(at) + 1) : text);
    setTip(head, tip);
    row.append(head);
  });
}
