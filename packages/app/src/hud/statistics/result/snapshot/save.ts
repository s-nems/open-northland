import { downloadFile } from '@open-northland/client-shell/diag/download';
import { formatNumber, messages } from '@open-northland/i18n';
import { safeFileStem } from '@open-northland/map-import/file-name';
import type { StatChartData } from '../../chart/stat-chart.js';
import { POINTS_PARTS } from '../model.js';
import { lineName, outcomeText, peakText, type ResultLine } from '../table.js';
import { SNAPSHOT_PIXEL_RATIO, snapshotLayout } from './layout.js';
import {
  paintSnapshot,
  type SnapshotContent,
  type SnapshotPalette,
  type SnapshotTableColumn,
} from './paint.js';
import { drawTextLayer, type SnapshotText } from './text-layer.js';

/** The file's name before the map and the time it was saved. */
const FILE_PREFIX = 'open-northland';
const PNG_TYPE = 'image/png';
/** Code points of the map's name the file name keeps. */
const MAP_STEM_CHARS = 40;
/** CSS px of the table's columns in the picture; the player's name takes the rest. */
const RANK_W = 30;
const POINTS_W = 150;
const PEAK_W = 110;
const COUNT_W = 92;
const CREDIT = 'Open Northland';

export interface SummarySnapshot {
  readonly title: string;
  readonly caption: string;
  readonly score: string;
  /** The chart's metric, as its switch names it. */
  readonly metric: string;
  readonly chart: StatChartData;
  readonly lines: readonly ResultLine[];
  readonly mapName: string | null;
}

/** The saved picture's file name: the map's and the client's local date and time, as a file system
 *  takes them. */
function snapshotFileName(mapName: string | null, at: Date): string {
  const pad = (value: number): string => String(value).padStart(2, '0');
  const date = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  const time = `${pad(at.getHours())}${pad(at.getMinutes())}`;
  const map = safeFileStem(mapName ?? '', MAP_STEM_CHARS).replace(/ /g, '-');
  return `${[FILE_PREFIX, map, date, time].filter((part) => part !== '').join('-')}.png`;
}

function snapshotColumns(): SnapshotTableColumn[] {
  const copy = messages().hud.matchSummary.columns;
  const short = messages().hud.matchSummary.columnsShort;
  const count = (id: keyof typeof short, value: (line: ResultLine) => number): SnapshotTableColumn => ({
    id,
    label: short[id],
    width: COUNT_W,
    align: 'right',
    text: (line) => formatNumber(value(line)),
  });
  return [
    // The result's glyph, painted in place of words.
    { id: 'rank', label: '', width: RANK_W, align: 'left', text: () => '' },
    { id: 'player', label: copy.player, width: null, align: 'left', text: lineName },
    {
      id: 'points',
      label: copy.points,
      width: POINTS_W,
      align: 'right',
      text: (line) => (line.row.points === null ? '-' : formatNumber(line.row.points.total)),
    },
    { id: 'peak', label: copy.peak, width: PEAK_W, align: 'right', text: (line) => peakText(line.row) },
    count('populationMax', (line) => line.row.populationMax),
    count('born', (line) => line.row.born),
    count('fallen', (line) => line.row.fallen),
    count('killed', (line) => line.row.killed),
    count('built', (line) => line.row.built),
    count('razed', (line) => line.row.razed),
  ];
}

/** The grid's and the own row's tint: the muted tone at this opacity, as the chart's dark grid. */
const RULE_ALPHA = 0.22;
const BYTE = 255;
const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/** A `#rrggbb` colour at `alpha`; any other colour as it is. */
function withAlpha(colour: string, alpha: number): string {
  if (!HEX_COLOUR.test(colour)) return colour;
  return `${colour}${Math.round(alpha * BYTE)
    .toString(16)
    .padStart(2, '0')}`;
}

/** Paints of the summary at most: the first measures, each next one follows faces read for the last. */
const MEASURE_PASSES = 3;

/** Reads the document's faces the runs are set in that it has not read yet; false when it had them all. */
async function readFaces(texts: readonly SnapshotText[]): Promise<boolean> {
  const unread = texts.filter((run) => !document.fonts.check(run.font, run.text));
  await Promise.all(unread.map((run) => document.fonts.load(run.font, run.text)));
  return unread.length > 0;
}

const cssVar = (style: CSSStyleDeclaration, name: string): string => style.getPropertyValue(name).trim();

/**
 * Draws the summary onto a canvas from its data, its words over it through SVG in the HUD's own faces
 * with lining figures, and hands it to the player as a PNG download: the browser's download, or the desktop shell's save of one. `surface` is the
 * result window, whose theme gives the colours and fonts. Resolves the file's name.
 */
export async function saveSummarySnapshot(surface: HTMLElement, snapshot: SummarySnapshot): Promise<string> {
  const style = getComputedStyle(surface);
  const fonts = { body: cssVar(style, '--font-body'), title: cssVar(style, '--font-title') };
  const palette: SnapshotPalette = {
    background: cssVar(style, '--deep'),
    text: cssVar(style, '--text'),
    muted: cssVar(style, '--muted'),
    title: cssVar(style, '--result-color') || cssVar(style, '--bronze-hi'),
    rule: withAlpha(cssVar(style, '--muted'), RULE_ALPHA),
    own: cssVar(style, '--bronze-hi'),
  };
  const copy = messages().hud.matchSummary;
  const columns = snapshotColumns();
  const layout = snapshotLayout(snapshot.lines.length, columns);
  const canvas = document.createElement('canvas');
  canvas.width = layout.width * SNAPSHOT_PIXEL_RATIO;
  canvas.height = layout.height * SNAPSHOT_PIXEL_RATIO;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('no 2d canvas');
  ctx.scale(SNAPSHOT_PIXEL_RATIO, SNAPSHOT_PIXEL_RATIO);
  const content: SnapshotContent = {
    title: snapshot.title,
    caption: snapshot.caption,
    score: snapshot.score,
    metric: snapshot.metric,
    chart: snapshot.chart,
    columns,
    lines: snapshot.lines,
    verdict: (line) => outcomeText(line),
    parts: POINTS_PARTS.map((part) => ({ part, label: copy.parts[part] })),
    credit: CREDIT,
  };
  // The canvas measures words in a stand-in face while their own is unread, so a pass that had faces
  // to read is painted again; a word cut shorter then may show a character of one more face.
  let texts = paintSnapshot(ctx, layout, content, palette, fonts);
  for (let pass = 1; pass < MEASURE_PASSES && (await readFaces(texts)); pass++) {
    texts = paintSnapshot(ctx, layout, content, palette, fonts);
  }
  await drawTextLayer(ctx, texts, layout, SNAPSHOT_PIXEL_RATIO);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((made) => (made === null ? reject(new Error('no picture')) : resolve(made)), PNG_TYPE),
  );
  const name = snapshotFileName(snapshot.mapName, new Date());
  downloadFile(name, blob, PNG_TYPE);
  return name;
}
