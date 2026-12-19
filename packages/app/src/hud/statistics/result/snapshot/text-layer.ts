import { diag } from '@open-northland/platform/log';

/** A run of words the snapshot sets over its canvas, in the canvas's state when it was written. */
export interface SnapshotText {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  /** A CSS `font` shorthand, as the canvas reads it back. */
  readonly font: string;
  readonly fill: string;
  readonly align: CanvasTextAlign;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ANCHOR: Readonly<Record<CanvasTextAlign, string>> = {
  left: 'start',
  start: 'start',
  center: 'middle',
  right: 'end',
  end: 'end',
};
/** Lining, equal-width figures and the faces' kerning: what canvas text cannot set. Set after each run's
 *  `font` shorthand, which resets them. */
const TEXT_FEATURES = 'font-feature-settings:"lnum","tnum";font-kerning:normal';
const TEXT_STYLE = 'text{text-rendering:geometricPrecision;white-space:pre}';
const UNICODE_MAX = 0x10ffff;
const HEX = 16;
const NORMAL_WEIGHT = 400;
const BOLD_WEIGHT = 700;

/** The fonts' files as data URLs, kept for the next snapshot. */
const embedded = new Map<string, Promise<string>>();

interface Face {
  readonly family: string;
  readonly weights: readonly [number, number];
  readonly style: string;
  readonly url: string;
  readonly ranges: readonly (readonly [number, number])[];
}

function escapeXml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** `U+0000-00FF, U+0131, U+4??` as code point intervals. */
export function unicodeRanges(value: string): [number, number][] {
  if (value.trim() === '') return [[0, UNICODE_MAX]];
  return value.split(',').flatMap((part): [number, number][] => {
    const match = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(part.trim());
    if (match === null || match[1] === undefined) return [];
    const from = match[1];
    if (from.includes('?')) {
      return [
        [Number.parseInt(from.replace(/\?/g, '0'), HEX), Number.parseInt(from.replace(/\?/g, 'f'), HEX)],
      ];
    }
    const lo = Number.parseInt(from, HEX);
    return [[lo, match[2] === undefined ? lo : Number.parseInt(match[2], HEX)]];
  });
}

function familiesOf(font: string): string[] {
  const at = font.search(/\d+(\.\d+)?px/);
  const list = at < 0 ? font : font.slice(font.indexOf(' ', at) + 1);
  return list.split(',').map((family) => family.trim().replace(/^["']|["']$/g, ''));
}

function weightOf(font: string): number {
  const weight = /^(?:\w+ )*?(\d{3})\b/.exec(font)?.[1];
  if (weight !== undefined) return Number(weight);
  return /\bbold\b/.test(font) ? BOLD_WEIGHT : NORMAL_WEIGHT;
}

function documentFaces(): Face[] {
  const faces: Face[] = [];
  for (const sheet of document.styleSheets) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (!(rule instanceof CSSFontFaceRule)) continue;
      const src = /url\(["']?([^"')]+)["']?\)/.exec(rule.style.getPropertyValue('src'))?.[1];
      if (src === undefined) continue;
      const weights = rule.style.getPropertyValue('font-weight').trim().split(/\s+/).map(Number);
      const lo = weights[0] ?? NORMAL_WEIGHT;
      faces.push({
        family: rule.style
          .getPropertyValue('font-family')
          .trim()
          .replace(/^["']|["']$/g, ''),
        weights: [lo, weights[1] ?? lo],
        style: rule.style.getPropertyValue('font-style').trim() || 'normal',
        url: new URL(src, sheet.href ?? document.baseURI).href,
        ranges: unicodeRanges(rule.style.getPropertyValue('unicode-range')),
      });
    }
  }
  return faces;
}

/** The weight distance CSS font matching goes by, near enough for the faces a page bundles. */
function weightGap(face: Pick<Face, 'weights'>, weight: number): number {
  const [lo, hi] = face.weights;
  return weight < lo ? lo - weight : weight > hi ? weight - hi : 0;
}

/** Weights above this take the heavier of two equally near faces, as CSS font matching does, so the
 *  picture sets the face the canvas measured with. */
const HEAVIER_ABOVE_WEIGHT = 500;

/** The face of `faces` whose weights lie nearest `weight`; undefined for none. */
export function nearestFace<F extends Pick<Face, 'weights'>>(
  faces: readonly F[],
  weight: number,
): F | undefined {
  let best: F | undefined;
  for (const face of faces) {
    if (best === undefined) {
      best = face;
      continue;
    }
    const nearer = weightGap(face, weight) - weightGap(best, weight);
    const heavier = weight > HEAVIER_ABOVE_WEIGHT && face.weights[0] > best.weights[0];
    if (nearer < 0 || (nearer === 0 && heavier)) best = face;
  }
  return best;
}

function dataUrl(url: string): Promise<string> {
  let made = embedded.get(url);
  if (made === undefined) {
    made = fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`font ${url}: ${response.status}`);
        return response.blob();
      })
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      );
    made.catch(() => embedded.delete(url));
    embedded.set(url, made);
  }
  return made;
}

/** The document's faces the runs are set in. */
function usedFaces(texts: readonly SnapshotText[]): Set<Face> {
  const faces = documentFaces();
  const used = new Set<Face>();
  for (const run of texts) {
    const weight = weightOf(run.font);
    const families = familiesOf(run.font);
    for (const char of run.text) {
      const point = char.codePointAt(0) ?? 0;
      for (const family of families) {
        const covering = faces.filter((face) => face.family === family && covers(face, point));
        const nearest = nearestFace(covering, weight);
        if (nearest === undefined) continue;
        used.add(nearest);
        break;
      }
    }
  }
  return used;
}

function covers(face: Pick<Face, 'ranges'>, point: number): boolean {
  return face.ranges.some(([lo, hi]) => point >= lo && point <= hi);
}

/** A character that leaves no mark, so no face can be told ready by it. */
const INKLESS = /^[\p{White_Space}\p{Cc}\p{Cf}\p{Cs}\p{Cn}]$/u;

/** A marking character within the face's ranges, one of the runs' when they hold any: a face may be
 *  used for a space alone, and words wait for it all the same. '' when the ranges hold none. */
export function probeChar(face: Pick<Face, 'ranges'>, texts: readonly Pick<SnapshotText, 'text'>[]): string {
  for (const run of texts) {
    for (const char of run.text) {
      if (!INKLESS.test(char) && covers(face, char.codePointAt(0) ?? 0)) return char;
    }
  }
  for (const [lo, hi] of face.ranges) {
    for (let point = lo; point <= hi; point++) {
      const char = String.fromCodePoint(point);
      if (!INKLESS.test(char)) return char;
    }
  }
  return '';
}

/** A face's `@font-face` rule with its file inlined: an SVG drawn as a picture loads nothing. */
async function faceRule(face: Face): Promise<string> {
  const range = face.ranges.map(([lo, hi]) => `U+${lo.toString(HEX)}-${hi.toString(HEX)}`).join(',');
  return `@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weights.join(' ')};src:url(${await dataUrl(face.url)}) format("woff2");unicode-range:${range}}`;
}

function textElement(run: SnapshotText): string {
  return `<text x="${run.x}" y="${run.y}" fill="${escapeXml(run.fill)}" text-anchor="${ANCHOR[run.align]}" style="font:${escapeXml(run.font)};${escapeXml(TEXT_FEATURES)}">${escapeXml(run.text)}</text>`;
}

/** CSS px of a probe's square cell, its character's size and baseline: room enough that a glyph of any
 *  face marks its own cell, which clips it from the next. */
const PROBE_CELL = 32;
const PROBE_FONT_PX = 16;
const PROBE_BASELINE = 22;
/** The alpha bytes' stride in RGBA pixel data. */
const RGBA = 4;

interface Probe {
  readonly face: Face;
  readonly char: string;
}

/** One character per face in a row of cells at `top`, in that face alone: the picture leaves a cell
 *  empty until it has read the face's file. */
function probeElements(probes: readonly Probe[], top: number): string {
  return probes
    .map(({ face, char }, index) => {
      const style = `font:${face.style} ${face.weights[0]} ${PROBE_FONT_PX}px &#34;${escapeXml(face.family)}&#34;`;
      return `<svg x="${index * PROBE_CELL}" y="${top}" width="${PROBE_CELL}" height="${PROBE_CELL}"><text x="${PROBE_CELL / 2}" y="${PROBE_BASELINE}" text-anchor="middle" style="${style}">${escapeXml(char)}</text></svg>`;
    })
    .join('');
}

/** Whether each of the first `cells` squares of side `cell` in a row of `width` px holds a mark. */
export function everyCellMarked(
  pixels: Uint8ClampedArray,
  width: number,
  cell: number,
  cells: number,
): boolean {
  for (let index = 0; index < cells; index++) {
    let marked = false;
    for (let y = 0; y < cell && !marked; y++) {
      const row = (y * width + index * cell) * RGBA;
      for (let x = 0; x < cell && !marked; x++) marked = (pixels[row + x * RGBA + RGBA - 1] ?? 0) > 0;
    }
    if (!marked) return false;
  }
  return true;
}

/** Ms between two looks at the picture's probes, and the longest the faces are waited for. */
const FACE_LOOK_MS = 40;
export const FACE_WAIT_MS = 8000;

/** Asks `ready` every {@link FACE_LOOK_MS} until it says yes: false once {@link FACE_WAIT_MS} have
 *  passed without one. A steady answer of no is never taken for ready. */
export async function waitUntil(ready: () => boolean): Promise<boolean> {
  const deadline = Date.now() + FACE_WAIT_MS;
  while (!ready()) {
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, FACE_LOOK_MS));
  }
  return true;
}

/** Sets `texts` with the canvas's own text drawing, in whatever faces the document has loaded. */
function drawCanvasText(ctx: CanvasRenderingContext2D, texts: readonly SnapshotText[]): void {
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  for (const run of texts) {
    ctx.font = run.font;
    ctx.fillStyle = run.fill;
    ctx.textAlign = run.align;
    ctx.fillText(run.text, run.x, run.y);
  }
  ctx.restore();
}

/**
 * Sets `texts` over the canvas through an SVG picture at `pixelRatio`, with the HUD's own faces. The
 * picture is drawn once every face it sets has marked its probe; past the wait the canvas sets the
 * words itself, without the lining figures, so a picture is never saved with words missing.
 */
export async function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  texts: readonly SnapshotText[],
  size: { readonly width: number; readonly height: number },
  pixelRatio: number,
): Promise<void> {
  const used = usedFaces(texts);
  const rules = await Promise.all([...used].map(faceRule));
  const probes = [...used]
    .map((face): Probe => ({ face, char: probeChar(face, texts) }))
    .filter((probe) => probe.char !== '');
  // The probes stand in one row under the picture, in a document as wide as they need.
  const width = Math.max(size.width, probes.length * PROBE_CELL);
  const height = size.height + PROBE_CELL;
  const svg =
    `<svg xmlns="${SVG_NS}" width="${width * pixelRatio}" height="${height * pixelRatio}" viewBox="0 0 ${width} ${height}">` +
    `<style>${rules.join('')}${TEXT_STYLE}</style>${texts.map(textElement).join('')}` +
    `${probeElements(probes, size.height)}</svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    if (await waitUntil(probeLook(picture, probes.length, size.height * pixelRatio, pixelRatio))) {
      const [w, h] = [size.width * pixelRatio, size.height * pixelRatio];
      ctx.drawImage(picture, 0, 0, w, h, 0, 0, size.width, size.height);
      return;
    }
  } finally {
    URL.revokeObjectURL(url);
  }
  diag.warn('hud', `the summary picture's faces were not ready in ${FACE_WAIT_MS} ms: canvas text used`);
  drawCanvasText(ctx, texts);
}

/** A look at the probe row of `picture`, `top` picture px down: whether all `cells` probes are marked. */
function probeLook(picture: HTMLImageElement, cells: number, top: number, pixelRatio: number): () => boolean {
  const row = document.createElement('canvas');
  row.width = Math.max(1, cells * PROBE_CELL);
  row.height = PROBE_CELL;
  const ctx = row.getContext('2d', { willReadFrequently: true });
  if (ctx === null) throw new Error('no 2d canvas');
  return () => {
    if (cells === 0) return true;
    ctx.clearRect(0, 0, row.width, row.height);
    ctx.drawImage(
      picture,
      0,
      top,
      row.width * pixelRatio,
      row.height * pixelRatio,
      0,
      0,
      row.width,
      row.height,
    );
    return everyCellMarked(ctx.getImageData(0, 0, row.width, row.height).data, row.width, PROBE_CELL, cells);
  };
}
