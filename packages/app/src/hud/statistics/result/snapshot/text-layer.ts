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

/** The `@font-face` rules the runs need, their files inlined: an SVG drawn as a picture loads nothing. */
async function faceRules(texts: readonly SnapshotText[]): Promise<string> {
  const faces = documentFaces();
  const wanted = new Set<Face>();
  for (const run of texts) {
    const weight = weightOf(run.font);
    const families = familiesOf(run.font);
    for (const char of run.text) {
      const point = char.codePointAt(0) ?? 0;
      for (const family of families) {
        const covering = faces.filter(
          (face) => face.family === family && face.ranges.some(([lo, hi]) => point >= lo && point <= hi),
        );
        const nearest = nearestFace(covering, weight);
        if (nearest === undefined) continue;
        wanted.add(nearest);
        break;
      }
    }
  }
  const rules = await Promise.all(
    [...wanted].map(async (face) => {
      const range = face.ranges.map(([lo, hi]) => `U+${lo.toString(HEX)}-${hi.toString(HEX)}`).join(',');
      return `@font-face{font-family:"${face.family}";font-style:${face.style};font-weight:${face.weights.join(' ')};src:url(${await dataUrl(face.url)}) format("woff2");unicode-range:${range}}`;
    }),
  );
  return rules.join('');
}

function textElement(run: SnapshotText): string {
  return `<text x="${run.x}" y="${run.y}" fill="${escapeXml(run.fill)}" text-anchor="${ANCHOR[run.align]}" style="font:${escapeXml(run.font)};${escapeXml(TEXT_FEATURES)}">${escapeXml(run.text)}</text>`;
}

/** Sets `texts` over the canvas through an SVG picture at `pixelRatio`, with the HUD's own faces. */
export async function drawTextLayer(
  ctx: CanvasRenderingContext2D,
  texts: readonly SnapshotText[],
  size: { readonly width: number; readonly height: number },
  pixelRatio: number,
): Promise<void> {
  const svg =
    `<svg xmlns="${SVG_NS}" width="${size.width * pixelRatio}" height="${size.height * pixelRatio}" viewBox="0 0 ${size.width} ${size.height}">` +
    `<style>${await faceRules(texts)}${TEXT_STYLE}</style>${texts.map(textElement).join('')}</svg>`;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const picture = new Image();
    picture.src = url;
    await picture.decode();
    await settled(picture, size);
    ctx.drawImage(picture, 0, 0, size.width, size.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Ms between two looks at a decoded picture, and the most looks before it is taken as it stands. */
const SETTLE_MS = 60;
const SETTLE_LOOKS = 12;
/** The alpha bytes' stride in RGBA pixel data. */
const RGBA = 4;

/** Waits until two draws of `picture` a moment apart match: a decoded SVG picture may still set some of
 *  its words on the first draws while its faces load. */
async function settled(picture: HTMLImageElement, size: { readonly width: number; readonly height: number }) {
  const probe = document.createElement('canvas');
  probe.width = size.width;
  probe.height = size.height;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (ctx === null) return;
  let last = -1;
  for (let look = 0; look < SETTLE_LOOKS; look++) {
    ctx.clearRect(0, 0, size.width, size.height);
    ctx.drawImage(picture, 0, 0, size.width, size.height);
    const pixels = ctx.getImageData(0, 0, size.width, size.height).data;
    let ink = 0;
    for (let i = RGBA - 1; i < pixels.length; i += RGBA) ink += pixels[i] ?? 0;
    if (ink === last) return;
    last = ink;
    await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  }
}
