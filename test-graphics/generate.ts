/**
 * Builds synthetic test graphics for the custom peoples feature.
 *
 * The frame sizes and draw offsets come from `content/bobs/atlases.json` so the art fits the
 * existing animation slots. All pixel art is generated here and contains no extracted game data.
 * The output covers every settler-art slot of the viking people, every building body graphic and
 * a small people icon; `manifest.json` maps the files to their base graphics.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeAtlasFrames } from '../packages/data/src/index.ts';
import {
  type Bmd,
  BOB_TYPE_8BIT,
  type BobRecord,
  decodeBmd,
  decodeBobFrame,
  encodeBmd,
  PACKED_X_SHIFT,
} from '../packages/formats/src/bmd/index.ts';
import { encodePng } from '../packages/formats/src/png.ts';

interface FrameMeta {
  readonly bobId: number;
  readonly rect: { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
  readonly offsetX: number;
  readonly offsetY: number;
}

interface AtlasStem {
  readonly geometry: number;
  readonly palette?: string;
}

interface AtlasFile {
  readonly stems: Record<string, AtlasStem>;
  readonly geometries: unknown[];
}

interface ContentIr {
  readonly tribes?: readonly { readonly id?: string; readonly typeId?: number }[];
  readonly jobGraphics?: readonly {
    readonly tribe: number;
    readonly job: number;
    readonly body: string;
    readonly heads: readonly string[];
  }[];
}

const atlases = JSON.parse(readFileSync('content/bobs/atlases.json', 'utf8')) as AtlasFile;
const ir = JSON.parse(readFileSync('content/ir.json', 'utf8')) as ContentIr;

const framesOf = (stem: string): FrameMeta[] => {
  const entry = atlases.stems[stem];
  if (entry === undefined) throw new Error(`missing atlas stem ${stem}`);
  return decodeAtlasFrames(atlases.geometries[entry.geometry]) as unknown as FrameMeta[];
};

// Palette indices of cr_hum_*_00/05.test_human_00.
const C = {
  skin: 30,
  skinShade: 28,
  white: 45,
  black: 112,
  gold: 94,
  straw: 126,
  teal: 170,
  tealDark: 167,
  cyan: 175,
  cyanDark: 169,
  green: 75,
  olive: 53,
  brown: 118,
  brownDark: 101,
  wood: 120,
  red: 244,
  redDark: 209,
  orange: 109,
  grey: 181,
  purple: 182,
  cream: 140,
  tan: 249,
} as const;

// Palette indices of the house palettes, as in ls_houses_viking.house01.
const B = {
  red: 249,
  redDark: 244,
  gold: 170,
  yellow: 75,
  cream: 140,
  white: 159,
  wood: 135,
  dark: 112,
  grey: 124,
  green: 101,
} as const;

type Pixel = { readonly x: number; readonly y: number; readonly color: number };

const KEY_STRIDE = 4096;
const KEY_OFFSET = 512;

class Canvas {
  private readonly grid = new Map<number, number>();

  private key(x: number, y: number): number {
    return (y + KEY_OFFSET) * KEY_STRIDE + (x + KEY_OFFSET);
  }

  px(x: number, y: number, color: number): void {
    if (color <= 0) return;
    this.grid.set(this.key(Math.round(x), Math.round(y)), color);
  }

  rect(x: number, y: number, width: number, height: number, color: number): void {
    for (let yy = Math.round(y); yy < Math.round(y + height); yy++) {
      for (let xx = Math.round(x); xx < Math.round(x + width); xx++) this.px(xx, yy, color);
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: number): void {
    let x = Math.round(x0);
    let y = Math.round(y0);
    const ex = Math.round(x1);
    const ey = Math.round(y1);
    const dx = Math.abs(ex - x);
    const dy = Math.abs(ey - y);
    const sx = x < ex ? 1 : -1;
    const sy = y < ey ? 1 : -1;
    let err = dx - dy;
    for (;;) {
      this.px(x, y, color);
      if (x === ex && y === ey) break;
      const e2 = 2 * err;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
  }

  pixels(): Pixel[] {
    const out: Pixel[] = [];
    for (const [key, color] of this.grid) {
      const x = (key % KEY_STRIDE) - KEY_OFFSET;
      const y = Math.floor(key / KEY_STRIDE) - KEY_OFFSET;
      out.push({ x, y, color });
    }
    return out;
  }

  raster(width: number, height: number, fallback: number): Uint8Array {
    const image = new Uint8Array(width * height);
    let painted = false;
    for (const pixel of this.pixels()) {
      if (pixel.x < 0 || pixel.x >= width || pixel.y < 0 || pixel.y >= height) continue;
      image[pixel.y * width + pixel.x] = pixel.color;
      painted = true;
    }
    if (!painted) {
      image[Math.floor(height / 2) * width + Math.floor(width / 2)] = fallback;
    }
    return image;
  }
}

const bounce = [0, 0, 1, 1, 0, 0, -1, -1] as const;
const phaseOf = (bobId: number): number => bobId % bounce.length;

interface Outfit {
  readonly main: number;
  readonly dark: number;
  readonly accent: number;
  readonly trim: number;
  readonly leg: number;
  readonly shoe: number;
  readonly hair: number;
}

interface BodyLook {
  readonly kind: 'adult' | 'woman' | 'soldier' | 'hero' | 'child' | 'baby';
  readonly outfit: Outfit;
  readonly look: number;
}

interface HeadLook {
  readonly style:
    | 'straw'
    | 'hair'
    | 'scarf'
    | 'circlet'
    | 'scout'
    | 'druid'
    | 'helmet'
    | 'woman'
    | 'girl'
    | 'boy'
    | 'baby';
  readonly outfit: Outfit;
}

const skin: Outfit = {
  main: C.teal,
  dark: C.tealDark,
  accent: C.gold,
  trim: C.white,
  leg: C.brown,
  shoe: C.black,
  hair: C.black,
};

function outfit(over: Partial<Outfit>): Outfit {
  return { ...skin, ...over };
}

function drawBody(c: Canvas, w: number, h: number, look: BodyLook, bobId: number): void {
  const dy = bounce[phaseOf(bobId)] ?? 0;
  const cx = Math.floor(w / 2);
  const span = Math.max(4, Math.min(look.look, w - 2));
  const left = Math.max(1, cx - Math.floor(span / 2));
  const right = Math.min(w - 2, left + span - 1);
  const width = right - left + 1;
  const top = Math.max(2, Math.round(h * 0.15)) + dy;
  const bottom = Math.min(h - 2, h - Math.max(2, Math.round(h * 0.07)) + dy);
  if (bottom <= top) {
    c.px(cx, Math.floor(h / 2), look.outfit.main);
    return;
  }
  const { main, dark, accent, trim, leg, shoe, hair } = look.outfit;

  if (look.kind === 'baby') {
    for (let y = top; y <= bottom; y++) {
      const t = (y - top) / Math.max(1, bottom - top);
      const half = Math.round((width - 1) / 2 - Math.abs(t - 0.5) * 1.5);
      for (let x = cx - half; x <= cx + half; x++) c.px(x, y, Math.abs(x - cx) === half ? dark : main);
    }
    const band = top + Math.round((bottom - top) * 0.45);
    c.rect(cx - Math.max(1, Math.floor(width / 2) - 1), band, Math.max(1, width - 2), 1, accent);
    c.rect(cx - 1, top + 1, 3, 3, C.skin);
    c.px(cx - 1, top + 2, hair);
    c.px(cx + 1, top + 2, hair);
    c.rect(cx - 1, top, 3, 1, trim);
    return;
  }

  if (look.kind === 'hero') {
    const headTop = top;
    c.rect(cx - 1, headTop, 3, 1, accent);
    c.rect(cx - 1, headTop + 1, 3, 2, C.skin);
    c.px(cx - 1, headTop + 2, hair);
    c.px(cx + 1, headTop + 2, hair);
    const bodyTop = headTop + 4;
    for (let y = bodyTop; y <= bottom; y++) {
      for (let x = left; x <= right; x++) {
        const edge = x === left || x === right;
        const stripe = (y - bodyTop) % 3 === 0;
        c.px(x, y, edge ? dark : stripe ? accent : main);
      }
    }
    const belt = bodyTop + Math.round((bottom - bodyTop) * 0.55);
    c.rect(left, belt, width, 1, trim);
    c.rect(left - 1, bodyTop, 1, 2, accent);
    c.rect(right + 1, bodyTop, 1, 2, accent);
    c.rect(left, bottom, Math.max(1, Math.floor(width / 2)), 1, leg);
    c.rect(left + Math.floor(width / 2) + 1, bottom, Math.max(1, Math.floor(width / 2) - 1), 1, leg);
    const weaponX = Math.min(w - 2, right + 1);
    c.line(weaponX, bodyTop, weaponX, bottom - 2, C.grey);
    c.rect(weaponX - 1, bottom - 4, 3, 1, accent);
    return;
  }

  if (look.kind === 'child') {
    const legTop = bottom - 1;
    for (let y = top; y <= legTop; y++) {
      for (let x = left; x <= right; x++) {
        const edge = x === left || x === right;
        c.px(x, y, edge ? dark : y === top ? trim : main);
      }
    }
    const belt = top + Math.max(2, Math.round((legTop - top) * 0.6));
    c.rect(left, belt, width, 1, accent);
    c.rect(left + Math.max(1, Math.floor(width / 2) - 1), belt, 2, 1, trim);
    c.rect(left, bottom, 1, 1, shoe);
    c.rect(right, bottom, 1, 1, shoe);
    const handY = belt - 1;
    if (left - 1 >= 1) c.px(left - 1, handY, C.skin);
    if (right + 1 <= w - 2) c.px(right + 1, handY, C.skin);
    return;
  }

  if (look.kind === 'woman') {
    const bodyBottom = bottom - 1;
    const waist = top + Math.max(2, Math.round((bodyBottom - top) * 0.45));
    for (let y = top; y <= bodyBottom; y++) {
      const flare = y > waist ? Math.min(1, right - left) : 0;
      const x0 = Math.max(1, left - flare);
      const x1 = Math.min(w - 2, right + flare);
      for (let x = x0; x <= x1; x++) {
        const edge = x === x0 || x === x1;
        const apron = Math.abs(x - cx) <= 1 && y > waist;
        c.px(x, y, edge ? dark : apron ? trim : y === top ? accent : main);
      }
    }
    c.rect(left, waist, width, 1, accent);
    c.rect(left, bottom, 1, 1, shoe);
    c.rect(right, bottom, 1, 1, shoe);
    c.rect(left, bottom - 1, 1, 1, leg);
    c.rect(right, bottom - 1, 1, 1, leg);
    if (left - 1 >= 1) c.px(left - 1, waist + 1, C.skin);
    if (right + 1 <= w - 2) c.px(right + 1, waist + 1, C.skin);
    return;
  }

  if (look.kind === 'soldier') {
    const bodyBottom = bottom - 1;
    for (let y = top; y <= bodyBottom; y++) {
      for (let x = left; x <= right; x++) {
        const edge = x === left || x === right;
        const band = (y - top) % 3 === 0;
        c.px(x, y, edge ? dark : band ? accent : main);
      }
    }
    if (left - 1 >= 1) c.rect(left - 1, top, 1, 3, accent);
    if (right + 1 <= w - 2) c.rect(right + 1, top, 1, 3, accent);
    const belt = top + Math.round((bodyBottom - top) * 0.62);
    c.rect(left, belt, width, 1, C.grey);
    c.rect(left, bottom, 1, 1, shoe);
    c.rect(right, bottom, 1, 1, shoe);
    const weaponX = Math.min(w - 2, right + 1);
    c.line(weaponX, top, weaponX, bottom - 2, C.grey);
    c.rect(weaponX - 1, bodyBottom - 3, 3, 1, accent);
    return;
  }

  // Adult trades share one shape. The outfit and the accent rows keep them apart.
  const bodyBottom = bottom - 1;
  for (let y = top; y <= bodyBottom; y++) {
    for (let x = left; x <= right; x++) {
      const edge = x === left || x === right;
      const collar = y <= top + 1 && Math.abs(x - cx) <= 1;
      c.px(x, y, edge ? dark : collar ? trim : y === top ? accent : main);
    }
  }
  const belt = top + Math.max(2, Math.round((bodyBottom - top) * 0.62));
  c.rect(left, belt, width, 1, accent);
  c.rect(cx - 1, belt, 2, 1, trim);
  const sleeveY = belt - 2;
  if (left - 1 >= 1) c.rect(left - 1, sleeveY, 1, 2, main);
  if (right + 1 <= w - 2) c.rect(right + 1, sleeveY, 1, 2, main);
  if (left - 1 >= 1) c.px(left - 1, sleeveY + 2, C.skin);
  if (right + 1 <= w - 2) c.px(right + 1, sleeveY + 2, C.skin);
  c.rect(left, bottom, 1, 1, shoe);
  c.rect(right, bottom, 1, 1, shoe);
  c.rect(left, bottom - 1, 1, 1, leg);
  c.rect(right, bottom - 1, 1, 1, leg);
}

function drawHead(c: Canvas, w: number, h: number, look: HeadLook, bobId: number, variant: number): void {
  const dy = bounce[phaseOf(bobId)] ?? 0;
  const cx = Math.floor(w / 2);
  const figW = Math.max(4, Math.min(Math.round(w * 0.5), w - 2, 12));
  const figH = Math.max(5, Math.min(Math.round(h * 0.45), h - 2, 14));
  const left = Math.max(1, cx - Math.floor(figW / 2));
  const right = Math.min(w - 2, left + figW - 1);
  const top = Math.max(2, Math.round(h * 0.12)) + dy;
  const bottom = Math.min(h - 2, top + figH - 1);
  const faceW = Math.max(2, Math.min(5, right - left - 1));
  const faceH = Math.max(3, Math.min(5, figH - 3));
  const faceLeft = cx - Math.floor(faceW / 2);
  const faceTop = Math.max(top + 1, bottom - faceH + 1);
  const { main, dark, accent, trim, hair } = look.outfit;
  const accentAlt = variant % 2 === 0 ? accent : trim;

  const face = (): void => {
    c.rect(faceLeft, faceTop, faceW, faceH, C.skin);
    c.px(faceLeft + 1, faceTop + 1, C.black);
    c.px(faceLeft + faceW - 2, faceTop + 1, C.black);
    c.px(faceLeft + 1, faceTop + faceH - 1, C.skinShade);
    c.px(faceLeft + faceW - 2, faceTop + faceH - 1, C.skinShade);
  };

  switch (look.style) {
    case 'straw': {
      face();
      const brim = faceTop - 2;
      c.rect(Math.max(1, left - 1), brim, Math.min(w - 2, right - left + 3), 1, C.wood);
      for (let y = Math.max(top, brim - 4); y < brim; y++) {
        const t = brim - y;
        const half = Math.max(1, Math.round(figW * 0.3 + t * 0.3));
        c.rect(
          Math.max(1, cx - half),
          y,
          Math.min(w - 2, half * 2 + 1),
          1,
          y === brim - 1 ? accentAlt : main,
        );
      }
      c.rect(Math.max(1, left), brim + 1, right - left + 1, 1, hair);
      break;
    }
    case 'hair': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), hair);
      c.rect(left, faceTop, 1, faceH, hair);
      c.rect(right, faceTop, 1, faceH, hair);
      const bun = Math.max(1, top - 1);
      c.rect(cx - 1, bun, 3, 1, main);
      c.rect(cx - 1, bun + 1, 3, 1, accentAlt);
      break;
    }
    case 'scarf': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), trim);
      c.rect(left, faceTop, 1, faceH, trim);
      c.rect(right, faceTop, 1, faceH, trim);
      c.rect(left, top + 1, right - left + 1, 1, accentAlt);
      break;
    }
    case 'circlet': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), hair);
      c.rect(left, faceTop - 1, right - left + 1, 1, C.gold);
      c.px(cx, faceTop - 1, accentAlt);
      c.rect(left, faceTop, 1, Math.max(1, faceH - 1), hair);
      c.rect(right, faceTop, 1, Math.max(1, faceH - 1), hair);
      break;
    }
    case 'scout': {
      face();
      const brim = faceTop - 2;
      const brimLeft = Math.max(1, left - 1);
      const brimWidth = Math.min(w - 2, right - left + 3);
      c.rect(brimLeft, brim, brimWidth, 1, dark);
      c.rect(left, Math.max(top, brim - 2), right - left + 1, 2, main);
      c.rect(left, Math.max(top, brim - 2), right - left + 1, 1, accentAlt);
      const featherX = Math.min(w - 2, right);
      c.line(featherX, brim - 1, featherX, Math.max(top, brim - 4), accentAlt);
      c.rect(left, brim + 1, right - left + 1, 1, hair);
      break;
    }
    case 'druid': {
      face();
      const capBottom = faceTop - 1;
      const capTop = top;
      for (let y = capTop; y <= capBottom; y++) {
        const t = (y - capTop) / Math.max(1, capBottom - capTop);
        const half = Math.round(1 + t * Math.max(1, Math.floor((right - left) / 2)));
        c.rect(
          Math.max(1, cx - half),
          y,
          Math.min(w - 2, half * 2 + 1),
          1,
          y === capBottom ? accentAlt : main,
        );
      }
      c.px(cx, capTop, accentAlt);
      c.rect(left, capBottom + 1, right - left + 1, 1, dark);
      break;
    }
    case 'helmet': {
      face();
      const bowlBottom = Math.max(top, faceTop - 1);
      for (let y = top; y <= bowlBottom; y++) {
        const t = (y - top) / Math.max(1, bowlBottom - top);
        const half = Math.round(1 + t * Math.floor((right - left) / 2));
        c.rect(cx - half, y, half * 2 + 1, 1, greyOr(look));
      }
      c.rect(left, bowlBottom, right - left + 1, 1, accentAlt);
      c.rect(left, faceTop, 1, faceH, greyOr(look));
      c.rect(right, faceTop, 1, faceH, greyOr(look));
      c.rect(cx - 1, Math.max(1, top - 1), 2, 2, accentAlt);
      break;
    }
    case 'woman': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), hair);
      c.rect(left, faceTop, 1, faceH + 2, hair);
      c.rect(right, faceTop, 1, faceH + 2, hair);
      c.px(Math.max(1, left - 1), faceTop, accent);
      c.px(Math.max(1, left), faceTop - 1, accentAlt);
      c.px(Math.min(w - 2, right + 1), faceTop, accentAlt);
      break;
    }
    case 'girl': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), hair);
      c.rect(left, faceTop, 1, faceH, hair);
      c.rect(right, faceTop, 1, faceH, hair);
      const tailLeft = Math.max(1, left - 1);
      const tailRight = Math.min(w - 2, right + 1);
      c.rect(tailLeft, faceTop, 1, Math.min(faceH + 1, h - 1 - faceTop), hair);
      c.rect(tailRight, faceTop, 1, Math.min(faceH + 1, h - 1 - faceTop), hair);
      c.px(tailLeft, faceTop, accentAlt);
      c.px(tailRight, faceTop, accentAlt);
      break;
    }
    case 'boy': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), hair);
      c.rect(left, faceTop, 1, 1, hair);
      c.rect(right, faceTop, 1, 1, hair);
      c.rect(left + 1, top, right - left - 1, 1, accentAlt);
      break;
    }
    case 'baby': {
      face();
      c.rect(left, top, right - left + 1, Math.max(1, faceTop - top), trim);
      c.rect(left, faceTop, 1, faceH, trim);
      c.rect(right, faceTop, 1, faceH, trim);
      c.rect(left, top, right - left + 1, 1, main);
      c.px(cx, top, accentAlt);
      break;
    }
  }
}

function greyOr(look: HeadLook): number {
  return look.outfit.main === C.gold ? C.gold : C.grey;
}

interface BuiltBob {
  readonly frame: FrameMeta;
  readonly image: Uint8Array;
}

function encodeBobs(bobs: readonly (BuiltBob | null)[]): Uint8Array {
  const lineControl: number[] = [];
  const packed: number[] = [];
  const records: BobRecord[] = [];
  let nonEmpty = 0;
  let empty = 0;

  for (const bob of bobs) {
    if (bob === null) {
      records.push({
        type: 0,
        area: { x: 0, y: 0, width: 0, height: 0 },
        misc: lineControl.length,
      });
      continue;
    }
    const width = bob.frame.rect.width;
    const height = bob.frame.rect.height;
    const misc = lineControl.length;
    for (let y = 0; y < height; y++) {
      let first = -1;
      let last = -1;
      for (let x = 0; x < width; x++) {
        if ((bob.image[y * width + x] ?? 0) !== 0) {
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
      if (first > 0x3ff) throw new Error('xMin does not fit the line control word');
      let x = first;
      while (x <= last) {
        if ((bob.image[y * width + x] ?? 0) === 0) {
          let count = 0;
          while (x + count <= last && (bob.image[y * width + x + count] ?? 0) === 0 && count < 127) {
            count++;
          }
          packed.push(0x80 | count);
          x += count;
        } else {
          const start = x;
          let count = 0;
          while (x + count <= last && (bob.image[y * width + x + count] ?? 0) !== 0 && count < 127) {
            count++;
          }
          packed.push(count);
          for (let i = 0; i < count; i++) packed.push(bob.image[y * width + start + i] as number);
          x += count;
        }
      }
      packed.push(0);
      lineControl.push(((first << PACKED_X_SHIFT) | offset) >>> 0);
    }
    records.push({
      type: BOB_TYPE_8BIT,
      area: {
        x: bob.frame.offsetX,
        y: bob.frame.offsetY,
        width,
        height,
      },
      misc,
    });
  }

  const bmd: Bmd = {
    version: 0,
    firstBobId: 0,
    bobCount: records.length,
    generatedNonEmptyLines: nonEmpty,
    generatedEmptyLines: empty,
    generatedPackedLines: 0,
    bobs: records,
    packedLineData: Uint8Array.from(packed),
    lineControl: Uint32Array.from(lineControl),
  };
  return encodeBmd(bmd);
}

function verify(bytes: Uint8Array, output: string, sample: FrameMeta | undefined): void {
  if (bytes.length > 8 * 1024 * 1024) throw new Error(`${output} exceeds the 8 MiB BMD cap`);
  const decoded = decodeBmd(bytes);
  if (decoded.bobCount === 0) throw new Error(`${output} has no bobs`);
  if (sample !== undefined) {
    const index = sample.bobId - decoded.firstBobId;
    const frame = decodeBobFrame(decoded, index);
    const painted = frame.mask.reduce((sum, value) => sum + (value === 0 ? 0 : 1), 0);
    if (painted === 0) throw new Error(`${output} sample bob ${sample.bobId} has no painted pixels`);
  }
}

function buildGraphic(
  output: string,
  frames: readonly FrameMeta[],
  fallback: number,
  draw: (c: Canvas, width: number, height: number, bobId: number) => void,
): void {
  const bobs: (BuiltBob | null)[] = frames.map((frame) => {
    if (frame.rect.width <= 0 || frame.rect.height <= 0) return null;
    const canvas = new Canvas();
    draw(canvas, frame.rect.width, frame.rect.height, frame.bobId);
    return { frame, image: canvas.raster(frame.rect.width, frame.rect.height, fallback) };
  });
  const bytes = encodeBobs(bobs);
  verify(
    bytes,
    output,
    frames.find((frame) => frame.rect.width > 0 && frame.rect.height > 0),
  );
  writeFileSync(output, bytes);
  console.log(`${output}: ${bytes.length} bytes, ${frames.length} bobs`);
  return;
}

function baseName(bmd: string): string {
  return bmd.slice(bmd.lastIndexOf('/') + 1).replace(/\.bmd$/i, '');
}

function stemOf(bmd: string): string {
  return `${baseName(bmd)}.bmd`;
}

interface ManifestEntry {
  readonly file: string;
  readonly source: string;
  readonly kind: 'body' | 'head' | 'building' | 'picture';
  readonly job?: number;
  readonly part?: 'body' | 'head';
  readonly index?: number;
}

type SlotStyle = {
  readonly body: BodyLook;
  readonly heads: readonly HeadLook[];
};

const BODY_LOOKS: Readonly<Record<number, SlotStyle>> = {
  1: {
    body: {
      kind: 'baby',
      look: 6,
      outfit: outfit({ main: C.orange, dark: C.wood, accent: C.gold, trim: C.white }),
    },
    heads: [{ style: 'baby', outfit: outfit({ main: C.orange, accent: C.gold }) }],
  },
  2: {
    body: {
      kind: 'baby',
      look: 6,
      outfit: outfit({ main: C.cyan, dark: C.cyanDark, accent: C.white, trim: C.white }),
    },
    heads: [{ style: 'baby', outfit: outfit({ main: C.cyan, accent: C.white }) }],
  },
  3: {
    body: {
      kind: 'child',
      look: 6,
      outfit: outfit({ main: C.orange, dark: C.wood, accent: C.gold, trim: C.white }),
    },
    heads: [{ style: 'girl', outfit: outfit({ main: C.orange, accent: C.gold, hair: C.brownDark }) }],
  },
  4: {
    body: {
      kind: 'child',
      look: 6,
      outfit: outfit({ main: C.green, dark: C.olive, accent: C.gold, trim: C.cream }),
    },
    heads: [{ style: 'boy', outfit: outfit({ main: C.green, accent: C.gold, hair: C.brownDark }) }],
  },
  5: {
    body: {
      kind: 'woman',
      look: 8,
      outfit: outfit({ main: C.orange, dark: C.wood, accent: C.gold, trim: C.white }),
    },
    heads: [
      {
        style: 'woman',
        outfit: outfit({ main: C.orange, accent: C.gold, trim: C.white, hair: C.brownDark }),
      },
    ],
  },
  6: {
    body: { kind: 'adult', look: 8, outfit: outfit({}) },
    heads: [
      { style: 'straw', outfit: outfit({ main: C.straw, dark: C.wood, accent: C.gold, trim: C.brownDark }) },
      { style: 'hair', outfit: outfit({ main: C.teal, accent: C.gold, hair: C.black }) },
      { style: 'scarf', outfit: outfit({ accent: C.tealDark, trim: C.white, hair: C.black }) },
      { style: 'circlet', outfit: outfit({ accent: C.red, hair: C.black }) },
    ],
  },
  27: {
    body: {
      kind: 'adult',
      look: 8,
      outfit: outfit({ main: C.green, dark: C.olive, accent: C.straw, trim: C.cream }),
    },
    heads: [
      { style: 'scout', outfit: outfit({ main: C.green, dark: C.olive, accent: C.straw, trim: C.cream }) },
      { style: 'scout', outfit: outfit({ main: C.olive, dark: C.brownDark, accent: C.gold, trim: C.straw }) },
      { style: 'scout', outfit: outfit({ main: C.brown, dark: C.brownDark, accent: C.red, trim: C.cream }) },
      { style: 'scout', outfit: outfit({ main: C.teal, dark: C.tealDark, accent: C.white, trim: C.gold }) },
    ],
  },
  30: {
    body: {
      kind: 'adult',
      look: 8,
      outfit: outfit({ main: C.cyan, dark: C.cyanDark, accent: C.gold, trim: C.white }),
    },
    heads: [
      { style: 'druid', outfit: outfit({ main: C.cyan, dark: C.cyanDark, accent: C.gold, trim: C.white }) },
      { style: 'druid', outfit: outfit({ main: C.teal, dark: C.tealDark, accent: C.gold, trim: C.cream }) },
      {
        style: 'druid',
        outfit: outfit({ main: C.brownDark, dark: C.brown, accent: C.straw, trim: C.cream }),
      },
      { style: 'druid', outfit: outfit({ main: C.redDark, dark: C.red, accent: C.gold, trim: C.white }) },
    ],
  },
  31: {
    body: {
      kind: 'soldier',
      look: 9,
      outfit: outfit({ main: C.red, dark: C.redDark, accent: C.gold, trim: C.grey, leg: C.brownDark }),
    },
    heads: [
      { style: 'helmet', outfit: outfit({ main: C.grey, dark: C.black, accent: C.gold, hair: C.black }) },
      { style: 'helmet', outfit: outfit({ main: C.gold, dark: C.wood, accent: C.red, hair: C.black }) },
      { style: 'helmet', outfit: outfit({ main: C.red, dark: C.redDark, accent: C.gold, hair: C.black }) },
      {
        style: 'helmet',
        outfit: outfit({ main: C.wood, dark: C.brownDark, accent: C.cream, hair: C.black }),
      },
    ],
  },
  44: {
    body: {
      kind: 'hero',
      look: 9,
      outfit: outfit({ main: C.red, dark: C.redDark, accent: C.gold, trim: C.white, hair: C.black }),
    },
    heads: [],
  },
  45: {
    body: {
      kind: 'hero',
      look: 9,
      outfit: outfit({ main: C.teal, dark: C.tealDark, accent: C.gold, trim: C.cream, hair: C.black }),
    },
    heads: [],
  },
};

const BUILDING_SOURCES: readonly {
  readonly file: string;
  readonly stem: string;
  readonly palette: typeof B;
}[] = [
  { file: 'ls_houses_viking.bmd', stem: 'ls_houses_viking.house01', palette: B },
  {
    file: 'ls_houses_viking2.bmd',
    stem: 'ls_houses_viking2.house01',
    palette: { ...B, red: B.gold, redDark: B.red, gold: B.red },
  },
  {
    file: 'ls_houses_viking3.bmd',
    stem: 'ls_houses_viking3.house01',
    palette: { ...B, red: B.green, redDark: B.wood, gold: B.cream },
  },
  {
    file: 'ls_houses_viking4.bmd',
    stem: 'ls_houses_viking4.house01',
    palette: { ...B, red: B.wood, redDark: B.dark, gold: B.yellow },
  },
  {
    file: 'ls_wonders.bmd',
    stem: 'ls_wonders.wonders_pyramid',
    palette: { ...B, red: B.gold, redDark: B.cream, gold: B.white },
  },
  {
    file: 'ls_wonders2.bmd',
    stem: 'ls_wonders2.wonders_pyramid',
    palette: { ...B, red: B.cream, redDark: B.grey, gold: B.gold },
  },
  {
    file: 'ls_wonders3.bmd',
    stem: 'ls_wonders3.wonders_8th',
    palette: { ...B, red: B.green, redDark: B.dark, gold: B.gold },
  },
  {
    file: 'mur.bmd',
    stem: 'mur.dungeon01',
    palette: { ...B, red: B.grey, redDark: B.dark, gold: B.cream },
  },
];

function drawBuilding(c: Canvas, w: number, h: number, palette: typeof B): void {
  const inset = Math.max(1, Math.min(Math.floor(Math.min(w, h) * 0.05), 8));
  const innerW = Math.max(1, w - inset * 2);
  const innerH = Math.max(1, h - inset * 2);
  const cx = Math.floor(w / 2);
  const rightX = Math.max(inset, w - inset - 1);
  c.rect(inset, inset, innerW, 1, palette.red);
  c.rect(inset, Math.max(inset, h - inset - 1), innerW, 1, palette.redDark);
  c.rect(inset, inset, 1, innerH, palette.redDark);
  c.rect(rightX, inset, 1, innerH, palette.redDark);

  const roofMid = Math.min(h - 1, inset + Math.max(2, Math.round(innerH * 0.35)));
  const roofTop = Math.min(h - 1, inset + 1);
  c.line(cx, roofTop, inset + 1, roofMid, palette.red);
  c.line(cx, roofTop, rightX, roofMid, palette.red);
  c.line(inset + 1, roofMid, rightX, roofMid, palette.gold);

  const doorW = Math.min(8, Math.max(2, Math.floor(w * 0.1)));
  const doorH = Math.min(14, Math.max(3, Math.floor(h * 0.2)));
  const doorX = cx - Math.floor(doorW / 2);
  const doorY = Math.max(inset + 1, h - inset - doorH - 1);
  c.rect(doorX, doorY, doorW, Math.min(doorH, h - inset - 1 - doorY), palette.redDark);
  c.rect(doorX + 1, doorY, Math.max(1, doorW - 2), 1, palette.cream);

  const windowY = Math.min(h - inset - 3, Math.max(inset + 2, Math.round(h * 0.55)));
  const windowGap = Math.max(2, Math.floor(w * 0.18));
  const leftWindow = Math.max(inset + 1, cx - windowGap);
  const rightWindow = Math.min(w - inset - 3, cx + windowGap);
  c.rect(leftWindow, windowY, 2, 2, palette.white);
  c.rect(rightWindow, windowY, 2, 2, palette.white);
}

const ICON_SIDE = 64;

async function buildIcon(output: string): Promise<void> {
  const side = ICON_SIDE;
  const rgba = new Uint8Array(side * side * 4);
  const set = (x: number, y: number, r: number, g: number, b: number, a: number): void => {
    if (x < 0 || x >= side || y < 0 || y >= side) return;
    const at = (y * side + x) * 4;
    rgba[at] = r;
    rgba[at + 1] = g;
    rgba[at + 2] = b;
    rgba[at + 3] = a;
  };
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const dx = x - 31.5;
      const dy = y - 31.5;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d <= 30) set(x, y, d < 22 ? 34 : 24, d < 22 ? 40 : 64, d < 22 ? 58 : 92, 255);
    }
  }
  const petals: readonly {
    readonly cx: number;
    readonly cy: number;
    readonly rx: number;
    readonly ry: number;
  }[] = [
    { cx: 32, cy: 22, rx: 5, ry: 9 },
    { cx: 41, cy: 29, rx: 9, ry: 5 },
    { cx: 37, cy: 41, rx: 5, ry: 8 },
    { cx: 27, cy: 41, rx: 5, ry: 8 },
    { cx: 23, cy: 29, rx: 9, ry: 5 },
  ];
  for (const petal of petals) {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const dx = (x - petal.cx) / petal.rx;
        const dy = (y - petal.cy) / petal.ry;
        if (dx * dx + dy * dy <= 1) set(x, y, 246, 170, 196, 255);
      }
    }
  }
  for (let y = 27; y <= 36; y++) {
    for (let x = 27; x <= 36; x++) {
      const dx = (x - 31.5) / 4;
      const dy = (y - 31.5) / 4;
      if (dx * dx + dy * dy <= 1) set(x, y, 248, 214, 88, 255);
    }
  }
  const png = await encodePng({ width: side, height: side, rgba });
  writeFileSync(output, png);
  console.log(`${output}: ${png.length} bytes`);
}

mkdirSync('test-graphics', { recursive: true });

const manifest: ManifestEntry[] = [];
const viking = ir.tribes?.find((row) => row.id === 'viking');
if (viking?.typeId === undefined) throw new Error('content/ir.json lacks the viking people');
const jobRows = (ir.jobGraphics ?? [])
  .filter((row) => row.tribe === viking.typeId)
  .sort((a, b) => a.job - b.job);

const sharedBodies = new Map<string, string>();
for (const row of jobRows) {
  const style = BODY_LOOKS[row.job];
  if (style === undefined) throw new Error(`no test graphics style for job ${row.job}`);
  const bodyBase = stemOf(row.body);
  const bodyStem = baseName(row.body);
  const bodyFrames = framesOf(`${bodyStem}.indexed`);
  // A people draws several jobs on one body (the viking civilian, scout and druid share body 00),
  // so one imported body file serves every slot on it.
  let bodyFile = sharedBodies.get(bodyBase);
  if (bodyFile === undefined) {
    bodyFile = `sakura-body-${bodyStem}.bmd`;
    buildGraphic(`test-graphics/${bodyFile}`, bodyFrames, C.skin, (c, w, h, bobId) =>
      drawBody(c, w, h, style.body, bobId),
    );
    sharedBodies.set(bodyBase, bodyFile);
    manifest.push({ file: bodyFile, source: bodyBase, kind: 'body', part: 'body', index: 0 });
  }

  const heads: string[] = [];
  for (const head of row.heads) {
    const name = stemOf(head);
    if (!heads.includes(name)) heads.push(name);
  }
  for (const [index, headBase] of heads.entries()) {
    const headStem = baseName(headBase);
    let frames = framesOf(`${headStem}.indexed`);
    // The baby head file holds no frames; its head overlay shares the body's bob layout.
    if (frames.length === 0) frames = bodyFrames;
    const headLook = style.heads[index % Math.max(1, style.heads.length)];
    if (headLook === undefined) throw new Error(`no head style for job ${row.job} head ${index}`);
    const headFile = `sakura-${String(row.job).padStart(2, '0')}-head-${index}.bmd`;
    buildGraphic(`test-graphics/${headFile}`, frames, C.skin, (c, w, h, bobId) =>
      drawHead(c, w, h, headLook, bobId, index),
    );
    manifest.push({
      file: headFile,
      source: headBase,
      kind: 'head',
      job: row.job,
      part: 'head',
      index,
    });
  }
}

for (const source of BUILDING_SOURCES) {
  const stem = source.stem;
  const frames = framesOf(stem);
  const file = `sakura-building-${stemOf(source.file).replace(/\.bmd$/i, '')}.bmd`;
  buildGraphic(`test-graphics/${file}`, frames, B.red, (c, w, h) => drawBuilding(c, w, h, source.palette));
  manifest.push({ file, source: source.file, kind: 'building' });
}

const iconFile = 'sakura-icon.png';
await buildIcon(`test-graphics/${iconFile}`);
manifest.push({ file: iconFile, source: iconFile, kind: 'picture' });

writeFileSync('test-graphics/manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`manifest: ${manifest.length} entries`);
