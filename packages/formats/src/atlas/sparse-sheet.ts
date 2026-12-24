import { GREY_ALPHA_INDEXED } from './paletted-sheet.js';

/**
 * An index-coverage sheet held as runs of drawn texels, row by row. A served sheet leaves most texels
 * uncovered (59 % over CnMod 1.3.2's paletted sheets) and covers most of the rest fully (39 %), so
 * the runs keep about a quarter of the sheet's bytes; any row decodes on its own.
 */
export interface SparseIndexedSheet {
  readonly width: number;
  readonly height: number;
  /** Row `y`'s runs are `rowRuns[y]` up to `rowRuns[y + 1]`; its bytes start at `rowBytes[y]`. */
  readonly rowRuns: Uint32Array;
  readonly rowBytes: Uint32Array;
  /** Per run, its first column. */
  readonly runStart: Uint16Array;
  /** Per run, its texel count, with {@link PARTIAL_RUN} set on a run that keeps each texel's coverage. */
  readonly runLength: Uint16Array;
  /** Run after run: a full run's palette index per texel, a partial run's index and coverage. */
  readonly bytes: Uint8Array;
}

/** The flag of a run whose texels keep their own coverage; any other run is fully covered. */
const PARTIAL_RUN = 0x8000;
/** The widest row a run's start and length hold. */
const SPARSE_SHEET_MAX_WIDTH = PARTIAL_RUN - 1;
const FULL_COVERAGE = 255;
const BYTES_PER_TEXEL = GREY_ALPHA_INDEXED.bytesPerPixel;
const COVERAGE = GREY_ALPHA_INDEXED.coverage;

/** Whether typed-array views store their first byte lowest, so a `Uint16Array` reads and writes a texel's
 *  index and coverage as one number. */
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;
/** A fully covered texel's coverage byte, where a 16-bit store of its pair puts it: a pair is fully covered
 *  from here on. */
const FULL_PAIR = FULL_COVERAGE << 8;
/** A texel with neither index nor coverage, which takes no bytes. */
const EMPTY_PAIR = 0;

/** Each texel of `pixels` as one number, its coverage over its index. */
function texelPairs(pixels: Uint8Array): Uint16Array {
  const texels = pixels.length / BYTES_PER_TEXEL;
  if (LITTLE_ENDIAN && pixels.byteOffset % BYTES_PER_TEXEL === 0)
    return new Uint16Array(pixels.buffer, pixels.byteOffset, texels);
  return Uint16Array.from({ length: texels }, (_, texel) => {
    const at = texel * BYTES_PER_TEXEL;
    return ((pixels[at + COVERAGE] ?? 0) << 8) | (pixels[at] ?? 0);
  });
}

/** Calls `run` with each run of the texels `first` up to `end`: its first texel, its count and whether it is
 *  fully covered, which keeps each texel's index alone. */
function forEachRun(
  pairs: Uint16Array,
  first: number,
  end: number,
  run: (start: number, length: number, full: boolean) => void,
): void {
  let at = first;
  while (at < end) {
    const pair = pairs[at] ?? EMPTY_PAIR;
    let next = at + 1;
    if (pair === EMPTY_PAIR) {
      while (next < end && pairs[next] === EMPTY_PAIR) next++;
    } else if (pair >= FULL_PAIR) {
      while (next < end && (pairs[next] ?? EMPTY_PAIR) >= FULL_PAIR) next++;
      run(at, next - at, true);
    } else {
      while (next < end) {
        const other = pairs[next] ?? EMPTY_PAIR;
        if (other === EMPTY_PAIR || other >= FULL_PAIR) break;
        next++;
      }
      run(at, next - at, false);
    }
    at = next;
  }
}

/** The sparse form of `pixels`, an index-coverage sheet of `width` x `height` as it is stored. */
export function sparseIndexedSheet(pixels: Uint8Array, width: number, height: number): SparseIndexedSheet {
  if (pixels.length !== width * height * BYTES_PER_TEXEL) {
    throw new Error(`sparse sheet: ${pixels.length} bytes for ${width}x${height}`);
  }
  if (width > SPARSE_SHEET_MAX_WIDTH) throw new Error(`sparse sheet: ${width} texels wide`);
  const pairs = texelPairs(pixels);
  let runs = 0;
  let byteCount = 0;
  for (let y = 0; y < height; y++) {
    forEachRun(pairs, y * width, (y + 1) * width, (_, length, full) => {
      runs++;
      byteCount += full ? length : length * BYTES_PER_TEXEL;
    });
  }
  const sheet: SparseIndexedSheet = {
    width,
    height,
    rowRuns: new Uint32Array(height + 1),
    rowBytes: new Uint32Array(height + 1),
    runStart: new Uint16Array(runs),
    runLength: new Uint16Array(runs),
    bytes: new Uint8Array(byteCount),
  };
  let r = 0;
  let b = 0;
  for (let y = 0; y < height; y++) {
    sheet.rowRuns[y] = r;
    sheet.rowBytes[y] = b;
    const first = y * width;
    forEachRun(pairs, first, first + width, (start, length, full) => {
      sheet.runStart[r] = start - first;
      sheet.runLength[r] = full ? length : length | PARTIAL_RUN;
      r++;
      if (!full) {
        const from = start * BYTES_PER_TEXEL;
        sheet.bytes.set(pixels.subarray(from, from + length * BYTES_PER_TEXEL), b);
        b += length * BYTES_PER_TEXEL;
        return;
      }
      // The store keeps the pair's low byte, its index.
      for (let t = start; t < start + length; t++) sheet.bytes[b++] = pairs[t] ?? 0;
    });
  }
  sheet.rowRuns[height] = r;
  sheet.rowBytes[height] = b;
  return sheet;
}

/**
 * Writes columns `x` up to `x + width` of `sheet`'s rows `y` up to `y + height` into `out` as the
 * sheet stores them, index then coverage, `width` texels a row from `out[0]`; every texel of the box is
 * written, an uncovered one as zeros.
 */
export function readSparseBox(
  sheet: SparseIndexedSheet,
  x: number,
  y: number,
  width: number,
  height: number,
  out: Uint8Array | Uint8ClampedArray,
): void {
  const { rowRuns, rowBytes, runStart, runLength, bytes } = sheet;
  const pairs =
    LITTLE_ENDIAN && out.byteOffset % BYTES_PER_TEXEL === 0
      ? new Uint16Array(out.buffer, out.byteOffset, Math.floor(out.length / BYTES_PER_TEXEL))
      : null;
  const end = x + width;
  for (let row = 0; row < height; row++) {
    const rowOut = row * width * BYTES_PER_TEXEL;
    // Every texel of the row before `written` holds its bytes.
    let written = x;
    const sheetRow = y + row;
    let b = rowBytes[sheetRow] ?? 0;
    const lastRun = rowRuns[sheetRow + 1] ?? 0;
    for (let r = rowRuns[sheetRow] ?? 0; r < lastRun; r++) {
      const start = runStart[r] ?? 0;
      if (start >= end) break;
      const flagged = runLength[r] ?? 0;
      const partial = (flagged & PARTIAL_RUN) !== 0;
      const length = flagged & ~PARTIAL_RUN;
      const texelBytes = partial ? BYTES_PER_TEXEL : 1;
      const from = Math.max(start, written);
      const to = Math.min(start + length, end);
      if (to > from) {
        const o = rowOut + (from - x) * BYTES_PER_TEXEL;
        if (from > written) out.fill(0, rowOut + (written - x) * BYTES_PER_TEXEL, o);
        const src = b + (from - start) * texelBytes;
        if (partial) copyBytes(bytes, src, (to - from) * BYTES_PER_TEXEL, out, o);
        else if (pairs !== null) fillFullPairs(bytes, src, to - from, pairs, o / BYTES_PER_TEXEL);
        else fillFullBytes(bytes, src, to - from, out, o);
        written = to;
      }
      b += length * texelBytes;
    }
    if (written < end)
      out.fill(0, rowOut + (written - x) * BYTES_PER_TEXEL, rowOut + width * BYTES_PER_TEXEL);
  }
}

/** A loop rather than `set` over a `subarray`: a partial run is a few texels, its view costs more. */
function copyBytes(
  from: Uint8Array,
  at: number,
  count: number,
  out: Uint8Array | Uint8ClampedArray,
  o: number,
): void {
  for (let i = 0; i < count; i++) out[o + i] = from[at + i] ?? 0;
}

function fillFullPairs(indices: Uint8Array, at: number, count: number, pairs: Uint16Array, p: number): void {
  for (let i = 0; i < count; i++) pairs[p + i] = (indices[at + i] ?? 0) | FULL_PAIR;
}

function fillFullBytes(
  indices: Uint8Array,
  at: number,
  count: number,
  out: Uint8Array | Uint8ClampedArray,
  o: number,
): void {
  for (let i = 0; i < count; i++) {
    out[o + i * BYTES_PER_TEXEL] = indices[at + i] ?? 0;
    out[o + i * BYTES_PER_TEXEL + COVERAGE] = FULL_COVERAGE;
  }
}

/** The whole of `sheet` as it is stored, index then coverage, into a zeroed buffer. */
export function readSparseSheet(sheet: SparseIndexedSheet): Uint8Array<ArrayBuffer> {
  const { width, height, rowRuns, rowBytes, runStart, runLength, bytes } = sheet;
  const out = new Uint8Array(width * height * BYTES_PER_TEXEL);
  const pairs = LITTLE_ENDIAN ? new Uint16Array(out.buffer) : null;
  for (let y = 0; y < height; y++) {
    let b = rowBytes[y] ?? 0;
    const rowTexel = y * width;
    const lastRun = rowRuns[y + 1] ?? 0;
    for (let r = rowRuns[y] ?? 0; r < lastRun; r++) {
      const flagged = runLength[r] ?? 0;
      const texel = rowTexel + (runStart[r] ?? 0);
      if ((flagged & PARTIAL_RUN) !== 0) {
        const count = (flagged & ~PARTIAL_RUN) * BYTES_PER_TEXEL;
        copyBytes(bytes, b, count, out, texel * BYTES_PER_TEXEL);
        b += count;
      } else if (pairs !== null) {
        fillFullPairs(bytes, b, flagged, pairs, texel);
        b += flagged;
      } else {
        fillFullBytes(bytes, b, flagged, out, texel * BYTES_PER_TEXEL);
        b += flagged;
      }
    }
  }
  return out;
}
