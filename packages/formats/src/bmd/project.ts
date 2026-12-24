/**
 * Converts a `.bmd` container to a modder project of RGBA PNG frames, palette and metadata, and packs
 * such a project back into a `.bmd`. The project is the template a modder edits: one PNG per visible
 * frame, an optional grayscale second-byte PNG for type 3/4 bobs, `palette.pcx` and `metadata.csv`.
 *
 * The PNG carries palette colours for editing; packing maps each opaque pixel back to its palette
 * index (exact colour first, nearest colour otherwise). Types, rectangle offsets and sizes come from
 * `metadata.csv`, so the packed bob geometry stays under the modder's control.
 */

import { unzlibSync, zlibSync } from 'fflate';
import { assertPaletteBytes, type RgbaImage } from '../image.js';
import { decodePcx, encodePcx } from '../pcx.js';
import { decodeRgbaPng, encodePng } from '../png.js';
import {
  type Bmd,
  BOB_TYPE_1BIT,
  BOB_TYPE_8BIT,
  BOB_TYPE_DOUBLE8BIT,
  BOB_TYPE_EMPTY,
  BOB_TYPE_TIMEMASK,
  type BobRecord,
  decodeBmd,
  encodeBmd,
  PACKED_OFFSET_MASK,
  PACKED_X_SHIFT,
} from './container.js';
import { decodeBobFrame } from './frame.js';

export const BMD_PROJECT_FORMAT = 1;
const BMD_PROJECT_FALLBACK_NAME = 'graphic';
export const BMD_PROJECT_README = `Open Northland .bmd converter project
=====================================

This folder is an exported .bmd sprite project. Edit the PNG frames, the
metadata and the palette, then pack the folder back to .bmd in the editor.

Files
-----
metadata.csv   Frame table. Lines starting with # hold project settings.
palette.pcx    The 256-colour palette used for the PNG colours (16 x 16 swatch).
frames/NNNN.png         The visible frame (8-bit RGBA PNG, transparent = no pixel).
frames/NNNN.second.png  Only for types 3 and 4: grayscale second byte
                        (building construction time or per-pixel alpha).

metadata.csv columns
--------------------
index   Frame number, starting at 0 and in order.
type    0 = empty, 1 = 8-bit, 2 = 1-bit shadow mask, 3 = time mask,
        4 = double byte (alpha or time second byte).
x, y    Draw offset relative to the anchor; negative values are allowed.
width, height  Frame size in pixels; the PNG must have the same size.
image   PNG path; leave empty for an empty frame.
second  Grayscale second-byte PNG path, or empty.

Packing rules
-------------
- Transparent PNG pixels are skipped; every pixel with alpha > 0 is written.
- An opaque colour is taken as a palette index: exact palette.pcx colour
  first, otherwise the nearest palette colour.
- Keep x, y, width and height equal to the graphic you replace, or edit
  them together with the frame sizes when you make a new sprite.
- Save PNG as 8-bit RGBA, RGB, greyscale, greyscale + alpha or indexed
  (8-bit); interlaced or 16-bit PNGs are refused.
- A 1-bit shadow mask (type 2) writes every pixel with alpha > 0 as shape.

How to use
----------
1. Edit the PNG frames or draw your own frames with the same names.
2. Change metadata.csv when you add, remove or move frames.
3. Pack this folder or its ZIP in the editor's Converter tool.
4. Upload the resulting .bmd as Custom art for a people or building.
`;

export type BmdProjectErrorCode =
  | 'bmd'
  | 'noMetadata'
  | 'metadata'
  | 'noPalette'
  | 'noImage'
  | 'image'
  | 'size'
  | 'limit'
  | 'pack';

/** A conversion the project cannot finish; `detail` names the offending file or value. */
export class BmdProjectError extends Error {
  constructor(
    readonly code: BmdProjectErrorCode,
    readonly detail: string,
    readonly frame?: number,
  ) {
    super(`bmd project: ${detail}`);
    this.name = 'BmdProjectError';
  }
}

export interface BmdProjectHeader {
  readonly name: string;
  readonly version: number;
  readonly firstBobId: number;
  readonly generatedNonEmptyLines: number;
  readonly generatedEmptyLines: number;
  readonly generatedPackedLines: number;
}

export interface BmdProject {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly header: BmdProjectHeader;
  readonly frameCount: number;
  /** Project paths of the visible frame PNGs, in frame order. */
  readonly previews: readonly string[];
}

export interface BmdPackedProject {
  readonly bytes: Uint8Array;
  readonly header: BmdProjectHeader;
  readonly frameCount: number;
}

/** One frame of an atlas sheet: palette indices and coverage cut to the frame rectangle. */
export interface BmdProjectFrame {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly width: number;
  readonly height: number;
  /** Palette index per pixel, row-major; empty when width or height is 0. */
  readonly indices: Uint8Array;
  /** Coverage per pixel, row-major; any nonzero value writes the pixel. */
  readonly coverage: Uint8Array;
}

const PALETTE_BYTES = 768;
const SWATCH_SIDE = 16;
const MAX_FRAMES = 8192;
const MAX_FRAME_SIDE = 4096;
const MAX_FRAME_PIXELS = 4 * 1024 * 1024;
const HEADER_COLUMNS = ['index', 'type', 'x', 'y', 'width', 'height', 'image', 'second'] as const;
const REQUIRED_COLUMNS = ['index', 'type', 'x', 'y', 'width', 'height'] as const;
/** PNG streams are compressed one frame at a time by the Web Streams API; this many run at once. */
const PNG_CONCURRENCY = 24;

// Frame-sized Web Streams zlib calls are slow in a browser; fflate's synchronous zlib is fast and gives
// the same bytes on every machine.
const encodeFramePng = (image: RgbaImage): Promise<Uint8Array> =>
  encodePng(image, { deflate: async (bytes) => zlibSync(bytes) });

const decodeFramePng = (bytes: Uint8Array): Promise<RgbaImage> =>
  decodeRgbaPng(bytes, { inflate: async (packed) => unzlibSync(packed) });

async function forEachLimited<T>(
  items: readonly T[],
  limit: number,
  run: (item: T, index: number) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const worker = async (): Promise<void> => {
    while (cursor < items.length) {
      const at = cursor;
      cursor += 1;
      const item = items[at];
      if (item !== undefined) await run(item, at);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

/** A neutral 256-colour palette: index `i` is the grey value `i`. */
export function greyPalette(): Uint8Array {
  const palette = new Uint8Array(PALETTE_BYTES);
  for (let i = 0; i < 256; i++) {
    palette[i * 3] = i;
    palette[i * 3 + 1] = i;
    palette[i * 3 + 2] = i;
  }
  return palette;
}

function palettePcx(palette: Uint8Array): Uint8Array {
  assertPaletteBytes(palette, 'bmd project');
  const pixels = new Uint8Array(SWATCH_SIDE * SWATCH_SIDE);
  for (let i = 0; i < pixels.length; i++) pixels[i] = i;
  return encodePcx({ width: SWATCH_SIDE, height: SWATCH_SIDE, pixels, palette });
}

function sanitiseName(name: string): string {
  const pieces = name
    .replace(/\.bmd$/i, '')
    .replace(/[\\/\p{Cc}]+/gu, '_')
    .replace(/\s+/gu, '_')
    .replace(/^\.+|\.+$/gu, '');
  return pieces === '' ? BMD_PROJECT_FALLBACK_NAME : pieces.slice(0, 80);
}

function framePath(index: number, suffix: '' | '.second'): string {
  return `frames/${String(index).padStart(4, '0')}${suffix}.png`;
}

function metadataText(header: BmdProjectHeader, rows: readonly string[]): string {
  const lines = [
    `# bmd-project ${BMD_PROJECT_FORMAT}`,
    `# name=${sanitiseName(header.name)}`,
    `# version=${header.version}`,
    `# firstBobId=${header.firstBobId}`,
    `# generatedNonEmptyLines=${header.generatedNonEmptyLines}`,
    `# generatedEmptyLines=${header.generatedEmptyLines}`,
    `# generatedPackedLines=${header.generatedPackedLines}`,
    HEADER_COLUMNS.join(','),
    ...rows,
  ];
  return `${lines.join('\n')}\n`;
}

function rawFrame(
  bmd: Bmd,
  index: number,
): {
  readonly record: BobRecord;
  readonly pixels: Uint8Array;
  readonly written: Uint8Array;
  readonly second: Uint8Array | undefined;
} {
  const record = bmd.bobs[index];
  if (record === undefined) throw new BmdProjectError('bmd', `missing bob ${index}`);
  if (record.type === BOB_TYPE_EMPTY || record.area.width <= 0 || record.area.height <= 0) {
    const width = Math.max(0, record.area.width);
    const height = Math.max(0, record.area.height);
    const length = width * height;
    return {
      record,
      pixels: new Uint8Array(length),
      written: new Uint8Array(length),
      second:
        record.type === BOB_TYPE_TIMEMASK || record.type === BOB_TYPE_DOUBLE8BIT
          ? new Uint8Array(length)
          : undefined,
    };
  }
  const pairs = record.type === BOB_TYPE_TIMEMASK || record.type === BOB_TYPE_DOUBLE8BIT;
  const frame = decodeBobFrame(bmd, index, pairs ? 'time' : 'alpha');
  return {
    record,
    pixels: frame.pixels,
    written: frame.mask,
    second: pairs ? (frame.time ?? new Uint8Array(frame.pixels.length)) : undefined,
  };
}

function frameRgba(
  records: ReturnType<typeof rawFrame>,
  palette: Uint8Array,
  secondPass: boolean,
): RgbaImage | null {
  const { record, pixels, written, second } = records;
  const width = Math.max(0, record.area.width);
  const height = Math.max(0, record.area.height);
  if (width === 0 || height === 0) return null;
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if ((written[i] ?? 0) === 0) continue;
    const o = i * 4;
    if (secondPass) {
      const value = second?.[i] ?? 0;
      rgba[o] = value;
      rgba[o + 1] = value;
      rgba[o + 2] = value;
      rgba[o + 3] = 0xff;
      continue;
    }
    if (record.type === BOB_TYPE_1BIT) {
      rgba[o] = 255;
      rgba[o + 1] = 255;
      rgba[o + 2] = 255;
      rgba[o + 3] = 0xff;
      continue;
    }
    const p = (pixels[i] ?? 0) * 3;
    rgba[o] = palette[p] ?? 0;
    rgba[o + 1] = palette[p + 1] ?? 0;
    rgba[o + 2] = palette[p + 2] ?? 0;
    rgba[o + 3] = record.type === BOB_TYPE_DOUBLE8BIT ? (second?.[i] ?? 0) : 0xff;
  }
  return { width, height, rgba };
}

/**
 * Converts `bmdBytes` to a project: PNG frames (in `palette` colours), `metadata.csv`, `palette.pcx`
 * and the README. `name` is the suggested packed file name without `.bmd`.
 */
export async function bmdToProject(
  bmdBytes: Uint8Array,
  palette: Uint8Array,
  name: string,
): Promise<BmdProject> {
  assertPaletteBytes(palette, 'bmd project');
  let bmd: Bmd;
  try {
    bmd = decodeBmd(bmdBytes);
  } catch (err) {
    throw new BmdProjectError('bmd', err instanceof Error ? err.message : 'unreadable .bmd');
  }
  const previews: string[] = [];
  const rows: string[] = [];
  const images: { readonly path: string; readonly image: RgbaImage }[] = [];
  const declared: BmdProjectHeader = {
    name: sanitiseName(name),
    version: bmd.version,
    firstBobId: bmd.firstBobId,
    generatedNonEmptyLines: bmd.generatedNonEmptyLines,
    generatedEmptyLines: bmd.generatedEmptyLines,
    generatedPackedLines: bmd.generatedPackedLines,
  };
  for (let index = 0; index < bmd.bobCount; index++) {
    const raw = rawFrame(bmd, index);
    const { record } = raw;
    const width = Math.max(0, record.area.width);
    const height = Math.max(0, record.area.height);
    const visible = record.type !== BOB_TYPE_EMPTY && width > 0 && height > 0;
    const imagePath = visible ? framePath(index, '') : '';
    const secondPath =
      visible && (record.type === BOB_TYPE_TIMEMASK || record.type === BOB_TYPE_DOUBLE8BIT)
        ? framePath(index, '.second')
        : '';
    const image = visible ? frameRgba(raw, palette, false) : null;
    if (image !== null) {
      images.push({ path: imagePath, image });
      previews.push(imagePath);
    }
    if (secondPath !== '') {
      const second = frameRgba(raw, palette, true);
      if (second !== null) images.push({ path: secondPath, image: second });
    }
    rows.push(
      [
        String(index),
        String(record.type),
        String(record.area.x),
        String(record.area.y),
        String(width),
        String(height),
        imagePath,
        secondPath,
      ].join(','),
    );
  }
  return assembleProject(declared, rows, images, palette, previews);
}

async function assembleProject(
  declared: BmdProjectHeader,
  rows: readonly string[],
  images: readonly { readonly path: string; readonly image: RgbaImage }[],
  palette: Uint8Array,
  previews: readonly string[],
): Promise<BmdProject> {
  const files = new Map<string, Uint8Array>();
  const encoded = new Array<readonly [string, Uint8Array] | undefined>(images.length);
  await forEachLimited(images, PNG_CONCURRENCY, async (job, at) => {
    encoded[at] = [job.path, await encodeFramePng(job.image)];
  });
  for (const entry of encoded) if (entry !== undefined) files.set(entry[0], entry[1]);
  files.set('metadata.csv', new TextEncoder().encode(metadataText(declared, rows)));
  files.set('palette.pcx', palettePcx(palette));
  files.set('README.txt', new TextEncoder().encode(BMD_PROJECT_README));
  return { files, header: declared, frameCount: rows.length, previews };
}

/**
 * Builds a project from atlas frames: every non-empty frame becomes a type 1 8-bit bob, using
 * `palette` for the PNG colours. The frame offsets and sizes come from the atlas geometry.
 */
export async function projectFromAtlasFrames(
  name: string,
  palette: Uint8Array,
  firstBobId: number,
  frames: readonly BmdProjectFrame[],
): Promise<BmdProject> {
  assertPaletteBytes(palette, 'bmd project');
  const declared: BmdProjectHeader = {
    name: sanitiseName(name),
    version: 0,
    firstBobId,
    generatedNonEmptyLines: 0,
    generatedEmptyLines: 0,
    generatedPackedLines: 0,
  };
  const rows: string[] = [];
  const images: { readonly path: string; readonly image: RgbaImage }[] = [];
  const previews: string[] = [];
  for (const [index, frame] of frames.entries()) {
    const width = Math.max(0, frame.width);
    const height = Math.max(0, frame.height);
    const visible = width > 0 && height > 0;
    const type = visible ? BOB_TYPE_8BIT : BOB_TYPE_EMPTY;
    const imagePath = visible ? framePath(index, '') : '';
    if (visible) {
      const pixels = width * height;
      if (frame.indices.length !== pixels || frame.coverage.length !== pixels) {
        throw new BmdProjectError(
          'size',
          `frame ${index}: pixel data does not match ${width}x${height}`,
          index,
        );
      }
      const rgba = new Uint8Array(pixels * 4);
      for (let i = 0; i < pixels; i++) {
        if ((frame.coverage[i] ?? 0) === 0) continue;
        const p = (frame.indices[i] ?? 0) * 3;
        const o = i * 4;
        rgba[o] = palette[p] ?? 0;
        rgba[o + 1] = palette[p + 1] ?? 0;
        rgba[o + 2] = palette[p + 2] ?? 0;
        rgba[o + 3] = 0xff;
      }
      images.push({ path: imagePath, image: { width, height, rgba } });
      previews.push(imagePath);
    }
    rows.push(
      [
        String(index),
        String(type),
        String(frame.offsetX),
        String(frame.offsetY),
        String(width),
        String(height),
        imagePath,
        '',
      ].join(','),
    );
  }
  return assembleProject(declared, rows, images, palette, previews);
}

/** Removes a single wrapping directory and normalises separators; rejects unrooted `..` steps. */
export function normaliseProjectFiles(input: ReadonlyMap<string, Uint8Array>): Map<string, Uint8Array> {
  const raw: [string, Uint8Array][] = [];
  for (const [original, bytes] of input) {
    const path = original.replace(/\\/gu, '/').replace(/^\.\/+/u, '');
    if (path === '' || path.endsWith('/')) continue;
    if (path.startsWith('/') || /^[A-Za-z]:\//u.test(path)) {
      throw new BmdProjectError('metadata', `absolute path ${original}`);
    }
    const parts = path.split('/');
    if (parts.some((part) => part === '' || part === '..' || part === '.')) {
      throw new BmdProjectError('metadata', `unsafe path ${original}`);
    }
    if (parts[0] === '__MACOSX' || parts.at(-1) === '.DS_Store') continue;
    raw.push([parts.join('/'), bytes]);
  }
  // Archives and folder pickers wrap a project in its own folder; keep only its contents.
  const wrapped =
    raw.length > 0 &&
    raw.every(([path]) => path.includes('/')) &&
    raw.every(([path]) => path.split('/')[0] === raw[0]?.[0].split('/')[0]);
  const files = new Map<string, Uint8Array>();
  for (const [path, bytes] of raw) files.set(wrapped ? path.slice(path.indexOf('/') + 1) : path, bytes);
  return files;
}

function findFile(files: ReadonlyMap<string, Uint8Array>, path: string): Uint8Array | undefined {
  const wanted = path.replace(/\\/gu, '/').replace(/^\.\/+/u, '');
  if (wanted === '' || wanted.startsWith('/') || wanted.split('/').includes('..')) return undefined;
  const lower = wanted.toLowerCase();
  for (const [key, bytes] of files) if (key.toLowerCase() === lower) return bytes;
  return undefined;
}

function csvInteger(value: string, row: number, column: string): number {
  if (!/^-?\d+$/u.test(value)) {
    throw new BmdProjectError('metadata', `frame ${row}: ${column} is not an integer (${value})`, row);
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < -0x80000000 || number > 0x7fffffff) {
    throw new BmdProjectError('metadata', `frame ${row}: ${column} is out of range (${value})`, row);
  }
  return number;
}

/** Packs the project files into a `.bmd`, reading `metadata.csv`, `palette.pcx` and the PNGs. */
export async function projectFilesToBmd(input: ReadonlyMap<string, Uint8Array>): Promise<BmdPackedProject> {
  const files = normaliseProjectFiles(input);
  const metadataBytes = findFile(files, 'metadata.csv');
  if (metadataBytes === undefined) throw new BmdProjectError('noMetadata', 'metadata.csv');
  const metadata = new TextDecoder().decode(metadataBytes);
  const settings = new Map<string, string>();
  const dataLines: string[] = [];
  for (const rawLine of metadata.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (line === '') continue;
    if (line.startsWith('#')) {
      const match = /^([A-Za-z][A-Za-z0-9]*)\s*=\s*(.*)$/u.exec(line.slice(1).trimStart());
      if (match !== null) settings.set((match[1] ?? '').toLowerCase(), (match[2] ?? '').trim());
      continue;
    }
    dataLines.push(line);
  }
  const format = settings.get('format');
  if (format !== undefined && format !== String(BMD_PROJECT_FORMAT)) {
    throw new BmdProjectError('metadata', `unsupported project format ${format}`);
  }
  if (dataLines.length === 0) throw new BmdProjectError('metadata', 'metadata.csv has no header row');
  const headerLine = dataLines[0] ?? '';
  const columns = headerLine.split(',').map((column) => column.trim().toLowerCase());
  const columnAt = new Map<string, number>();
  for (const [at, name] of columns.entries()) columnAt.set(name, at);
  for (const required of REQUIRED_COLUMNS) {
    if (!columnAt.has(required)) {
      throw new BmdProjectError('metadata', `metadata.csv lacks the ${required} column`);
    }
  }
  const dataRows = dataLines.slice(1);
  if (dataRows.length > MAX_FRAMES) {
    throw new BmdProjectError('limit', `${dataRows.length} frames exceed the ${MAX_FRAMES} frame cap`);
  }

  const paletteBytes = findFile(files, 'palette.pcx');
  if (paletteBytes === undefined) throw new BmdProjectError('noPalette', 'palette.pcx');
  let palette: Uint8Array; // 768-byte RGB palette
  try {
    const decoded = decodePcx(paletteBytes, 4 * 1024 * 1024);
    if (decoded.palette === undefined) {
      throw new BmdProjectError('noPalette', 'palette.pcx has no 256-colour palette');
    }
    palette = decoded.palette;
    assertPaletteBytes(palette, 'bmd project');
  } catch (err) {
    if (err instanceof BmdProjectError) throw err;
    throw new BmdProjectError('noPalette', err instanceof Error ? err.message : 'palette.pcx cannot be read');
  }
  const exact = new Map<number, number>();
  for (let i = 0; i < 256; i++) {
    const rgb = ((palette[i * 3] ?? 0) << 16) | ((palette[i * 3 + 1] ?? 0) << 8) | (palette[i * 3 + 2] ?? 0);
    if (!exact.has(rgb)) exact.set(rgb, i);
  }
  const nearest = new Map<number, number>();
  const indexOf = (rgb: number): number => {
    const known = exact.get(rgb);
    if (known !== undefined) return known;
    const cached = nearest.get(rgb);
    if (cached !== undefined) return cached;
    const r = (rgb >> 16) & 0xff;
    const g = (rgb >> 8) & 0xff;
    const b = rgb & 0xff;
    let best = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (let i = 0; i < 256; i++) {
      const dr = (palette[i * 3] ?? 0) - r;
      const dg = (palette[i * 3 + 1] ?? 0) - g;
      const db = (palette[i * 3 + 2] ?? 0) - b;
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    nearest.set(rgb, best);
    return best;
  };

  interface PlannedFrame {
    readonly row: number;
    readonly type: number;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly empty: boolean;
    readonly imagePath: string;
    readonly secondPath: string;
    readonly imageBytes: Uint8Array | undefined;
    readonly secondBytes: Uint8Array | undefined;
    image: RgbaImage | undefined;
    secondImage: RgbaImage | undefined;
    error: BmdProjectError | undefined;
  }
  const plans: PlannedFrame[] = [];
  for (let row = 0; row < dataRows.length; row++) {
    const cells = (dataRows[row] ?? '').split(',').map((cell) => cell.trim());
    const cell = (name: string): string => {
      const at = columnAt.get(name);
      return at === undefined ? '' : (cells[at] ?? '');
    };
    const index = csvInteger(cell('index'), row, 'index');
    if (index !== row) {
      throw new BmdProjectError('metadata', `frame ${row}: index is ${index}, expected ${row}`, row);
    }
    const type = csvInteger(cell('type'), row, 'type');
    if (type < BOB_TYPE_EMPTY || type > BOB_TYPE_DOUBLE8BIT) {
      throw new BmdProjectError('metadata', `frame ${row}: unknown type ${type}`, row);
    }
    const x = csvInteger(cell('x'), row, 'x');
    const y = csvInteger(cell('y'), row, 'y');
    const width = csvInteger(cell('width'), row, 'width');
    const height = csvInteger(cell('height'), row, 'height');
    if (width < 0 || height < 0) {
      throw new BmdProjectError('metadata', `frame ${row}: negative frame size ${width}x${height}`, row);
    }
    if (width > MAX_FRAME_SIDE || height > MAX_FRAME_SIDE || width * height > MAX_FRAME_PIXELS) {
      throw new BmdProjectError('limit', `frame ${row}: frame ${width}x${height} is too large`, row);
    }
    if (type === BOB_TYPE_EMPTY || width === 0 || height === 0) {
      plans.push({
        row,
        type,
        x,
        y,
        width,
        height,
        empty: true,
        imagePath: '',
        secondPath: '',
        imageBytes: undefined,
        secondBytes: undefined,
        image: undefined,
        secondImage: undefined,
        error: undefined,
      });
      continue;
    }
    const declaredImage = columnAt.has('image') ? cell('image') : framePath(row, '');
    const imagePath = declaredImage === '' ? framePath(row, '') : declaredImage;
    const imageBytes = findFile(files, imagePath);
    if (imageBytes === undefined) {
      throw new BmdProjectError('noImage', `missing ${imagePath}`, row);
    }
    const secondColumn = columnAt.has('second');
    const declaredSecond = secondColumn ? cell('second') : framePath(row, '.second');
    let secondPath = '';
    let secondBytes: Uint8Array | undefined;
    if (declaredSecond !== '') {
      secondPath = declaredSecond;
      secondBytes = findFile(files, secondPath);
      if (secondBytes === undefined) {
        if (secondColumn) {
          throw new BmdProjectError('noImage', `missing ${secondPath}`, row);
        }
        secondPath = '';
      }
    }
    plans.push({
      row,
      type,
      x,
      y,
      width,
      height,
      empty: false,
      imagePath,
      secondPath,
      imageBytes,
      secondBytes,
      image: undefined,
      secondImage: undefined,
      error: undefined,
    });
  }

  interface DecodeJob {
    readonly plan: PlannedFrame;
    readonly second: boolean;
    readonly bytes: Uint8Array;
    readonly path: string;
  }
  const decodeJobs: DecodeJob[] = [];
  for (const plan of plans) {
    if (plan.empty) continue;
    if (plan.imageBytes !== undefined) {
      decodeJobs.push({ plan, second: false, bytes: plan.imageBytes, path: plan.imagePath });
    }
    if (plan.secondBytes !== undefined) {
      decodeJobs.push({ plan, second: true, bytes: plan.secondBytes, path: plan.secondPath });
    }
  }
  const decoded = new Array<{ readonly image?: RgbaImage; readonly error?: BmdProjectError } | undefined>(
    decodeJobs.length,
  );
  await forEachLimited(decodeJobs, PNG_CONCURRENCY, async (job, at) => {
    try {
      const image = await decodeFramePng(job.bytes);
      if (image.width !== job.plan.width || image.height !== job.plan.height) {
        decoded[at] = {
          error: new BmdProjectError(
            'size',
            `${job.second ? 'second PNG' : 'PNG'} is ${image.width}x${image.height}, metadata says ${job.plan.width}x${job.plan.height}`,
            job.plan.row,
          ),
        };
        return;
      }
      decoded[at] = { image };
    } catch (err) {
      decoded[at] = {
        error: new BmdProjectError(
          'image',
          `${job.path}: ${err instanceof Error ? err.message : 'unreadable PNG'}`,
          job.plan.row,
        ),
      };
    }
  });
  for (const [at, job] of decodeJobs.entries()) {
    const outcome = decoded[at];
    if (outcome?.error !== undefined) {
      job.plan.error ??= outcome.error;
      continue;
    }
    if (outcome?.image === undefined) continue;
    if (job.second) job.plan.secondImage = outcome.image;
    else job.plan.image = outcome.image;
  }

  const frames: {
    type: number;
    x: number;
    y: number;
    width: number;
    height: number;
    pixels: Uint8Array;
    written: Uint8Array;
    second: Uint8Array | undefined;
  }[] = [];
  for (const plan of plans) {
    if (plan.error !== undefined) throw plan.error;
    const { type, x, y, width, height } = plan;
    if (plan.empty) {
      frames.push({
        type,
        x,
        y,
        width,
        height,
        pixels: new Uint8Array(0),
        written: new Uint8Array(0),
        second: undefined,
      });
      continue;
    }
    const image = plan.image;
    if (image === undefined) {
      throw new BmdProjectError('image', `${plan.imagePath}: unreadable PNG`, plan.row);
    }
    const secondImage = plan.secondImage;
    const pixels = new Uint8Array(width * height);
    const written = new Uint8Array(width * height);
    const pairs = type === BOB_TYPE_TIMEMASK || type === BOB_TYPE_DOUBLE8BIT;
    const second = pairs ? new Uint8Array(width * height) : undefined;
    for (let i = 0; i < width * height; i++) {
      const a = image.rgba[i * 4 + 3] ?? 0;
      if (a === 0) continue;
      written[i] = 1;
      if (type === BOB_TYPE_1BIT) {
        pixels[i] = 0xff;
        continue;
      }
      const rgb =
        ((image.rgba[i * 4] ?? 0) << 16) | ((image.rgba[i * 4 + 1] ?? 0) << 8) | (image.rgba[i * 4 + 2] ?? 0);
      pixels[i] = indexOf(rgb);
      if (second !== undefined) {
        if (secondImage !== undefined) second[i] = secondImage.rgba[i * 4] ?? 0;
        else second[i] = type === BOB_TYPE_DOUBLE8BIT ? a : 0;
      }
    }
    frames.push({ type, x, y, width, height, pixels, written, second });
  }

  const lineControl: number[] = [];
  const packed: number[] = [];
  const records: BobRecord[] = [];
  let nonEmpty = 0;
  let empty = 0;
  for (const [index, frame] of frames.entries()) {
    const misc = lineControl.length;
    if (frame.type === BOB_TYPE_EMPTY || frame.width === 0 || frame.height === 0) {
      records.push({
        type: frame.type,
        area: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
        misc,
      });
      continue;
    }
    const { width, height, pixels, written, second, type } = frame;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      let first = -1;
      let last = -1;
      for (let x = 0; x < width; x++) {
        if ((written[row + x] ?? 0) !== 0) {
          if (first < 0) first = x;
          last = x;
        }
      }
      if (first < 0) {
        lineControl.push(0xffffffff);
        empty++;
        continue;
      }
      nonEmpty++;
      const offset = packed.length;
      if (offset > PACKED_OFFSET_MASK) {
        throw new BmdProjectError(
          'pack',
          `frame ${index}: packed data exceeds the 4 MiB offset limit`,
          index,
        );
      }
      if (first > 0x3ff) {
        throw new BmdProjectError(
          'pack',
          `frame ${index}: first pixel column ${first} does not fit the line control word`,
          index,
        );
      }
      let x = first;
      while (x <= last) {
        const opaque = (written[row + x] ?? 0) !== 0;
        let count = 0;
        while (x + count <= last && ((written[row + x + count] ?? 0) !== 0) === opaque && count < 127) {
          count++;
        }
        if (!opaque) {
          packed.push(0x80 | count);
        } else {
          packed.push(count);
          for (let i = 0; i < count; i++) {
            const at = row + x + i;
            if (type === BOB_TYPE_1BIT) continue;
            packed.push(pixels[at] ?? 0);
            if (type === BOB_TYPE_TIMEMASK || type === BOB_TYPE_DOUBLE8BIT) {
              packed.push(second?.[at] ?? 0);
            }
          }
        }
        x += count;
      }
      packed.push(0);
      lineControl.push(((first << PACKED_X_SHIFT) | offset) >>> 0);
    }
    records.push({
      type,
      area: { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
      misc,
    });
  }

  const positive = (key: string, fallback: number): number => {
    const value = settings.get(key);
    if (value === undefined) return fallback;
    if (!/^\d+$/u.test(value)) {
      throw new BmdProjectError('metadata', `${key} is not a non-negative integer (${value})`);
    }
    const number = Number(value);
    if (!Number.isSafeInteger(number) || number > 0xffffffff) {
      throw new BmdProjectError('metadata', `${key} is out of range (${value})`);
    }
    return number;
  };
  const hasGenerated =
    settings.has('generatednonemptylines') ||
    settings.has('generatedemptylines') ||
    settings.has('generatedpackedlines');
  const header: BmdProjectHeader = {
    name: sanitiseName(settings.get('name') ?? BMD_PROJECT_FALLBACK_NAME),
    version: positive('version', 0),
    firstBobId: positive('firstbobid', 0),
    generatedNonEmptyLines: positive('generatednonemptylines', hasGenerated ? 0 : nonEmpty),
    generatedEmptyLines: positive('generatedemptylines', hasGenerated ? 0 : empty),
    generatedPackedLines: positive('generatedpackedlines', hasGenerated ? 0 : 0),
  };
  const bmd: Bmd = {
    version: header.version,
    firstBobId: header.firstBobId,
    bobCount: records.length,
    generatedNonEmptyLines: header.generatedNonEmptyLines,
    generatedEmptyLines: header.generatedEmptyLines,
    generatedPackedLines: header.generatedPackedLines,
    bobs: records,
    packedLineData: Uint8Array.from(packed),
    lineControl: Uint32Array.from(lineControl),
  };
  let bytes: Uint8Array;
  try {
    bytes = encodeBmd(bmd);
  } catch (err) {
    throw new BmdProjectError('pack', err instanceof Error ? err.message : 'cannot encode .bmd');
  }
  return { bytes, header, frameCount: records.length };
}
