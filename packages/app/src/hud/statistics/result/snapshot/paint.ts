import { formatNumber } from '@open-northland/i18n';
import { GLYPH } from '@open-northland/ui/icons';
import { colourHex } from '@open-northland/ui/parts/dom';
import { formatSimMinutes } from '../../../summary/model.js';
import type { StatChartData } from '../../chart/stat-chart.js';
import {
  chartWindow,
  gridLevels,
  labelStepMinutes,
  lastValueIndex,
  lineDashes,
  linePath,
  plotRuns,
  spreadLabels,
  valuesUntil,
  xLabelTicks,
  yScale,
} from '../../chart/stat-chart-model.js';
import { POINTS_PARTS, type PointsPart, pointsShares } from '../model.js';
import type { ResultLine } from '../table.js';
import { type Box, type SnapshotColumnSpec, type SnapshotLayout, wrapWords } from './layout.js';
import type { SnapshotText } from './text-layer.js';

/** Sets words where the canvas would, in its current font, fill and alignment. */
type Write = (text: string, x: number, y: number) => void;

/** The summary's colours as the HUD's theme sets them, CSS colour strings. */
export interface SnapshotPalette {
  readonly background: string;
  readonly text: string;
  readonly muted: string;
  readonly title: string;
  readonly rule: string;
  readonly own: string;
}

/** CSS font families of the HUD's body text and titles. */
export interface SnapshotFonts {
  readonly body: string;
  readonly title: string;
}

export interface SnapshotTableColumn extends SnapshotColumnSpec {
  readonly label: string;
  /** The cell's words; the player and points columns draw more than words around them. */
  readonly text: (line: ResultLine) => string;
}

export interface SnapshotContent {
  readonly title: string;
  readonly caption: string;
  /** At the caption's other end: the points of a ranked match, empty for another. */
  readonly score: string;
  readonly metric: string;
  readonly chart: StatChartData;
  readonly columns: readonly SnapshotTableColumn[];
  readonly lines: readonly ResultLine[];
  /** The verdict written after a player's name. */
  readonly verdict: (line: ResultLine) => string;
  readonly parts: readonly { readonly part: PointsPart; readonly label: string }[];
  readonly credit: string;
}

/** CSS px of the chart's y labels' margin, its names' room at the right and its x labels' band. */
const Y_LABEL_MARGIN = 44;
const END_LABEL_ROOM = 120;
const X_LABEL_BAND = 22;
const PLOT_TOP_ROOM = 10;
const END_LABEL_GAP = 16;
const LABEL_PAD = 6;
const LINE_W = 2;
const OWN_LINE_W = 3;
const GLYPH_BOX = 24;
const GLYPH_STROKE = 1.8;
const MARKER_GLYPH = 16;
const HEAD_ICON = 15;
/** Lines a table head's words may take, and their step. */
const HEAD_LINES = 2;
const HEAD_LINE_H = 13;
const SAMPLE_W = 22;
const BAR_H = 8;
const BAR_W = 64;
const FONT = { title: 30, caption: 16, metric: 15, axis: 12, label: 13, head: 12, cell: 14 } as const;
const ELLIPSIS = '…';
/** CSS px at least between the caption and the points on its line. */
const SCORE_GAP = 24;
/** Fill of each points part in the bar and key: solid, hatched, light, so they read apart without
 *  colour. */
const HATCH_STEP = 4;
const LIGHT_PART_ALPHA = 0.35;
/** CSS px of a defeated player's name beside the skull at his line's end, and the room it needs. */
const AT_LABEL_W = 110;
/** The result's glyph by the player's verdict. */
const RESULT_GLYPH = { victory: GLYPH.crown, defeat: GLYPH.skull, undecided: GLYPH.banner } as const;

function font(size: number, family: string, weight = 400): string {
  return `${weight} ${size}px ${family}`;
}

/** `text` cut to `width` with an ellipsis. */
function fitText(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const chars = [...text];
  while (chars.length > 0 && ctx.measureText(chars.join('') + ELLIPSIS).width > width) chars.pop();
  return chars.join('') + ELLIPSIS;
}

/** `text` in at most `lines` lines of `width`, the last cut with an ellipsis. */
function wrapText(ctx: CanvasRenderingContext2D, text: string, width: number, lines: number): string[] {
  const measure = (part: string): number => ctx.measureText(part).width;
  return wrapWords(text, width, lines, measure).map((line) => fitText(ctx, line, width));
}

/** A line glyph's strokes, from its own markup: its paths and circles on the 24 px box. */
function glyphPaths(markup: string): Path2D[] {
  const paths: Path2D[] = [];
  for (const match of markup.matchAll(/<path d="([^"]+)"/g)) paths.push(new Path2D(match[1]));
  for (const match of markup.matchAll(/<circle cx="([\d.]+)" cy="([\d.]+)" r="([\d.]+)"/g)) {
    const circle = new Path2D();
    const [cx, cy, r] = [Number(match[1]), Number(match[2]), Number(match[3])];
    circle.arc(cx, cy, r, 0, 2 * Math.PI);
    paths.push(circle);
  }
  return paths;
}

function drawGlyph(
  ctx: CanvasRenderingContext2D,
  markup: string,
  cx: number,
  cy: number,
  size: number,
  colour: string,
): void {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / GLYPH_BOX, size / GLYPH_BOX);
  ctx.strokeStyle = colour;
  ctx.lineWidth = GLYPH_STROKE;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  for (const path of glyphPaths(markup)) ctx.stroke(path);
  ctx.restore();
}

function drawPart(ctx: CanvasRenderingContext2D, part: PointsPart, box: Box, colour: string): void {
  if (box.width <= 0) return;
  ctx.save();
  ctx.fillStyle = colour;
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1;
  if (part === 'military') ctx.fillRect(box.x, box.y, box.width, box.height);
  else if (part === 'economy') {
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.width, box.height);
    ctx.clip();
    ctx.beginPath();
    for (let x = box.x - box.height; x < box.x + box.width; x += HATCH_STEP) {
      ctx.moveTo(x, box.y + box.height);
      ctx.lineTo(x + box.height, box.y);
    }
    ctx.stroke();
  } else {
    ctx.globalAlpha = LIGHT_PART_ALPHA;
    ctx.fillRect(box.x, box.y, box.width, box.height);
  }
  ctx.restore();
}

function paintChart(
  ctx: CanvasRenderingContext2D,
  write: Write,
  box: Box,
  content: SnapshotContent,
  palette: SnapshotPalette,
  fonts: SnapshotFonts,
): void {
  const { chart: data } = content;
  const left = box.x + Y_LABEL_MARGIN;
  const right = box.x + box.width - END_LABEL_ROOM;
  const top = box.y + PLOT_TOP_ROOM;
  const bottom = box.y + box.height - X_LABEL_BAND;
  const window = chartWindow(data.nowTick, data.rangeMinutes);
  const dashes = lineDashes(data.series);
  const shown = data.series
    .map((series, index) => ({ series, dash: dashes[index] ?? '' }))
    .filter(({ series }) => series.hidden !== true);
  const values = shown.map(({ series }) => valuesUntil(data.ticks, series.values, series.endTick));
  let peak = 0;
  for (const list of values) for (const value of list) peak = Math.max(peak, value ?? 0);
  const scale = yScale(peak);
  const span = Math.max(1, window.toTick - window.fromTick);
  const xOf = (tick: number): number => left + ((tick - window.fromTick) / span) * (right - left);
  const yOf = (value: number): number =>
    bottom - (value / Math.max(scale.max, Number.MIN_VALUE)) * (bottom - top);

  ctx.font = font(FONT.axis, fonts.body);
  ctx.lineWidth = 1;
  ctx.setLineDash([]);
  ctx.textAlign = 'right';
  for (const level of peak === 0 ? [] : gridLevels(scale, false)) {
    const y = Math.round(yOf(level)) + 0.5;
    ctx.strokeStyle = palette.rule;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.fillStyle = palette.muted;
    write(formatNumber(level), left - LABEL_PAD, y + FONT.axis / 3);
  }
  ctx.strokeStyle = palette.muted;
  ctx.beginPath();
  ctx.moveTo(left, bottom + 0.5);
  ctx.lineTo(right, bottom + 0.5);
  ctx.stroke();
  ctx.fillStyle = palette.muted;
  write(formatNumber(0), left - LABEL_PAD, bottom + FONT.axis / 3);
  for (const tick of xLabelTicks(window, labelStepMinutes(data.rangeMinutes, window))) {
    const x = xOf(tick);
    ctx.textAlign = x - left < X_LABEL_BAND ? 'left' : right - x < X_LABEL_BAND ? 'right' : 'center';
    write(formatSimMinutes(tick), x, bottom + X_LABEL_BAND - LABEL_PAD);
  }

  for (const marker of data.markers ?? []) {
    if (marker.tick < window.fromTick || marker.tick > window.toTick) continue;
    const x = Math.round(xOf(marker.tick)) + 0.5;
    ctx.strokeStyle = palette.muted;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x, bottom);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = palette.background;
    ctx.beginPath();
    ctx.arc(x, top, MARKER_GLYPH / 2 + 1, 0, 2 * Math.PI);
    ctx.fill();
    drawGlyph(
      ctx,
      marker.kind === 'peace' ? GLYPH.peace : GLYPH.skull,
      x,
      top,
      MARKER_GLYPH - 2,
      palette.muted,
    );
  }

  const order = shown.map((entry, index) => ({ ...entry, values: values[index] ?? [] }));
  order.sort((a, b) => Number(a.series.own === true) - Number(b.series.own === true));
  for (const { series, dash, values: drawn } of order) {
    ctx.strokeStyle = series.colour === undefined ? palette.text : colourHex(series.colour);
    ctx.lineWidth = series.own === true ? OWN_LINE_W : LINE_W;
    ctx.lineJoin = 'round';
    ctx.setLineDash(dash === '' ? [] : dash.split(' ').map(Number));
    for (const run of plotRuns(data.ticks, drawn, window, xOf, yOf, right - left)) {
      ctx.stroke(new Path2D(linePath(run, false)));
    }
  }
  ctx.setLineDash([]);

  const ends = order.flatMap(({ series, values: drawn }) => {
    const at = lastValueIndex(drawn);
    return at < 0 ? [] : [{ series, x: xOf(data.ticks[at] ?? 0), y: yOf(drawn[at] ?? 0) }];
  });
  ctx.font = font(FONT.label, fonts.body, 600);
  ctx.textAlign = 'left';
  // A line that ends well inside the plot names its player beside the skull at its end.
  const atEnd = (end: (typeof ends)[number]): boolean =>
    end.series.endTick !== undefined && end.x + AT_LABEL_W < right;
  for (const end of ends) {
    if (end.series.endTick === undefined) continue;
    ctx.fillStyle = palette.background;
    ctx.beginPath();
    ctx.arc(end.x, end.y, MARKER_GLYPH / 2, 0, 2 * Math.PI);
    ctx.fill();
    drawGlyph(ctx, GLYPH.skull, end.x, end.y, MARKER_GLYPH - 2, palette.text);
    if (!atEnd(end)) continue;
    const name = fitText(ctx, end.series.label, AT_LABEL_W - LABEL_PAD);
    const x = end.x + MARKER_GLYPH / 2 + LABEL_PAD / 2;
    ctx.fillStyle = palette.background;
    ctx.fillRect(x, end.y - FONT.label / 2 - 1, ctx.measureText(name).width + LABEL_PAD, FONT.label + 2);
    ctx.fillStyle = end.series.colour === undefined ? palette.text : colourHex(end.series.colour);
    write(name, x + LABEL_PAD / 2, end.y + FONT.label / 3);
  }
  const listed = ends.filter((end) => !atEnd(end));
  const labelYs = spreadLabels(
    listed.map((end) => end.y),
    END_LABEL_GAP,
    top,
    bottom,
  );
  for (const [index, end] of listed.entries()) {
    ctx.fillStyle = end.series.colour === undefined ? palette.text : colourHex(end.series.colour);
    const y = labelYs[index] ?? end.y;
    write(fitText(ctx, end.series.label, END_LABEL_ROOM - LABEL_PAD), right + LABEL_PAD, y + FONT.label / 3);
  }
}

function paintPlayer(
  ctx: CanvasRenderingContext2D,
  write: Write,
  x: number,
  mid: number,
  width: number,
  text: string,
  line: ResultLine,
  content: SnapshotContent,
  palette: SnapshotPalette,
  fonts: SnapshotFonts,
): void {
  ctx.strokeStyle = colourHex(line.colour);
  ctx.lineWidth = line.own ? OWN_LINE_W : LINE_W;
  ctx.setLineDash(line.dash === '' ? [] : line.dash.split(' ').map(Number));
  ctx.beginPath();
  ctx.moveTo(x, mid);
  ctx.lineTo(x + SAMPLE_W, mid);
  ctx.stroke();
  ctx.setLineDash([]);
  const verdict = content.verdict(line);
  ctx.font = font(FONT.label, fonts.body);
  const verdictWidth = ctx.measureText(verdict).width;
  ctx.font = font(FONT.cell, fonts.body, line.own ? 700 : 400);
  const nameX = x + SAMPLE_W + LABEL_PAD;
  const name = fitText(ctx, text, Math.max(0, width - SAMPLE_W - 2 * LABEL_PAD - verdictWidth));
  ctx.fillStyle = line.own ? palette.own : palette.text;
  ctx.textAlign = 'left';
  write(name, nameX, mid + FONT.cell / 3);
  const after = nameX + ctx.measureText(name).width + LABEL_PAD;
  ctx.font = font(FONT.label, fonts.body);
  ctx.fillStyle = palette.muted;
  write(verdict, after, mid + FONT.cell / 3);
}

function paintPoints(
  ctx: CanvasRenderingContext2D,
  write: Write,
  right: number,
  mid: number,
  text: string,
  line: ResultLine,
  most: number,
  palette: SnapshotPalette,
  fonts: SnapshotFonts,
): void {
  const points = line.row.points;
  const barX = right - BAR_W;
  if (points !== null && most > 0) {
    // The bar's length is the player's points against the most any player has; its parts split it.
    const shares = pointsShares(points);
    const length = (points.total / most) * BAR_W;
    let x = barX;
    for (const part of POINTS_PARTS) {
      const width = shares[part] * length;
      drawPart(ctx, part, { x, y: mid - BAR_H / 2, width, height: BAR_H }, palette.text);
      x += width;
    }
  }
  ctx.font = font(FONT.cell, fonts.body, 600);
  ctx.fillStyle = palette.text;
  ctx.textAlign = 'right';
  write(text, barX - LABEL_PAD, mid + FONT.cell / 3);
}

function paintTable(
  ctx: CanvasRenderingContext2D,
  write: Write,
  layout: SnapshotLayout,
  content: SnapshotContent,
  palette: SnapshotPalette,
  fonts: SnapshotFonts,
): void {
  const { table } = layout;
  const headBottom = table.y + layout.headHeight;
  const most = Math.max(0, ...content.lines.map((line) => line.row.points?.total ?? 0));
  ctx.font = font(FONT.head, fonts.body, 700);
  for (const column of layout.columns) {
    const spec = content.columns.find((c) => c.id === column.id);
    if (spec === undefined) continue;
    const right = column.x + column.width;
    const anchor = column.align === 'right' ? right : column.x;
    ctx.fillStyle = palette.muted;
    const lines = wrapText(ctx, spec.label, column.width, HEAD_LINES);
    ctx.textAlign = column.align === 'right' ? 'right' : 'left';
    for (const [index, text] of lines.entries()) {
      write(text, anchor, headBottom - LABEL_PAD - (lines.length - 1 - index) * HEAD_LINE_H);
    }
  }
  ctx.strokeStyle = palette.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(table.x, headBottom + 0.5);
  ctx.lineTo(table.x + table.width, headBottom + 0.5);
  ctx.stroke();

  for (const [index, line] of content.lines.entries()) {
    const rowTop = layout.rowTops[index];
    if (rowTop === undefined) continue;
    const mid = rowTop + layout.rowHeight / 2;
    if (line.own) {
      ctx.fillStyle = palette.rule;
      ctx.fillRect(table.x, rowTop, table.width, layout.rowHeight);
    }
    ctx.strokeStyle = palette.rule;
    ctx.beginPath();
    ctx.moveTo(table.x, rowTop + layout.rowHeight + 0.5);
    ctx.lineTo(table.x + table.width, rowTop + layout.rowHeight + 0.5);
    ctx.stroke();
    for (const column of layout.columns) {
      const spec = content.columns.find((c) => c.id === column.id);
      if (spec === undefined) continue;
      const text = spec.text(line);
      if (column.id === 'player') {
        paintPlayer(ctx, write, column.x, mid, column.width, text, line, content, palette, fonts);
        continue;
      }
      if (column.id === 'points') {
        paintPoints(ctx, write, column.x + column.width, mid, text, line, most, palette, fonts);
        continue;
      }
      if (column.id === 'rank') {
        const size = HEAD_ICON;
        const x = column.align === 'right' ? column.x + column.width - size / 2 : column.x + size / 2;
        drawGlyph(ctx, RESULT_GLYPH[line.row.outcome], x, mid, size, line.own ? palette.own : palette.text);
        continue;
      }
      ctx.font = font(FONT.cell, fonts.body);
      ctx.fillStyle = palette.text;
      ctx.textAlign = column.align === 'right' ? 'right' : 'left';
      write(
        fitText(ctx, text, column.width),
        column.align === 'right' ? column.x + column.width : column.x,
        mid + FONT.cell / 3,
      );
    }
  }
}

/** Draws the saved summary: the verdict, the chart of the shown metric and the table, on the result
 *  screen's dark ground. Returns its words, which the text layer sets over the canvas. */
export function paintSnapshot(
  ctx: CanvasRenderingContext2D,
  layout: SnapshotLayout,
  content: SnapshotContent,
  palette: SnapshotPalette,
  fonts: SnapshotFonts,
): SnapshotText[] {
  const texts: SnapshotText[] = [];
  const write: Write = (text, x, y) => {
    if (text === '') return;
    texts.push({ text, x, y, font: ctx.font, fill: String(ctx.fillStyle), align: ctx.textAlign });
  };
  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, layout.width, layout.height);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  // Measures with unrounded advances, as the text layer sets the words: a hinted measure runs wider
  // and cuts a name short of its room.
  ctx.textRendering = 'geometricPrecision';
  ctx.fillStyle = palette.title;
  ctx.font = font(FONT.title, fonts.title, 600);
  write(content.title, layout.margin, layout.titleY);
  ctx.fillStyle = palette.muted;
  ctx.font = font(FONT.caption, fonts.body);
  const score = content.score === '' ? 0 : ctx.measureText(content.score).width + SCORE_GAP;
  const room = layout.width - 2 * layout.margin - score;
  write(fitText(ctx, content.caption, room), layout.margin, layout.captionY);
  ctx.fillStyle = palette.own;
  ctx.textAlign = 'right';
  write(content.score, layout.width - layout.margin, layout.captionY);
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.text;
  ctx.font = font(FONT.metric, fonts.body, 700);
  write(content.metric, layout.margin, layout.metricY);
  paintChart(ctx, write, layout.chart, content, palette, fonts);
  paintTable(ctx, write, layout, content, palette, fonts);

  ctx.font = font(FONT.label, fonts.body);
  let x = layout.margin;
  for (const { part, label } of content.parts) {
    drawPart(ctx, part, { x, y: layout.keyY - BAR_H, width: BAR_H * 2, height: BAR_H }, palette.text);
    x += BAR_H * 2 + LABEL_PAD;
    ctx.fillStyle = palette.muted;
    ctx.textAlign = 'left';
    write(label, x, layout.keyY);
    x += ctx.measureText(label).width + 3 * LABEL_PAD;
  }
  ctx.textAlign = 'right';
  write(content.credit, layout.width - layout.margin, layout.creditY);
  return texts;
}
