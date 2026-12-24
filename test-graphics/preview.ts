/** Writes a contact sheet of the generated synthetic test graphics for a quick visual check. */
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeAtlasFrames } from '../packages/data/src/index.ts';
import { decodeAtlasPalette } from '../packages/formats/src/atlas/paletted-sheet.ts';
import { decodeBmd, decodeBobFrame } from '../packages/formats/src/bmd/index.ts';
import { encodePng } from '../packages/formats/src/png.ts';

const atlas = JSON.parse(readFileSync('content/bobs/atlases.json', 'utf8')) as {
  stems: Record<string, { geometry: number; palette?: string }>;
  geometries: unknown[];
};
const paletteOf = (stem: string): Uint8Array => {
  const entry = atlas.stems[stem];
  if (entry?.palette === undefined) throw new Error(`no palette for ${stem}`);
  return decodeAtlasPalette(entry.palette);
};
const framesOf = (stem: string) => {
  const entry = atlas.stems[stem];
  if (entry === undefined) throw new Error(`no geometry for ${stem}`);
  return decodeAtlasFrames(atlas.geometries[entry.geometry]) as unknown as {
    bobId: number;
    rect: { width: number; height: number };
    offsetX: number;
    offsetY: number;
  }[];
};
const findFrame = (stem: string, offsetX: number, offsetY: number, width: number, height: number) => {
  const frame = framesOf(stem).find(
    (item) =>
      item.offsetX === offsetX &&
      item.offsetY === offsetY &&
      item.rect.width === width &&
      item.rect.height === height,
  );
  if (frame === undefined) throw new Error(`no frame ${offsetX},${offsetY} ${width}x${height} in ${stem}`);
  return frame;
};

const sheetWidth = 840;
const sheetHeight = 460;
const rgba = new Uint8Array(sheetWidth * sheetHeight * 4);
for (let i = 0; i < sheetWidth * sheetHeight; i++) {
  rgba[i * 4] = 42;
  rgba[i * 4 + 1] = 46;
  rgba[i * 4 + 2] = 54;
  rgba[i * 4 + 3] = 255;
}
const put = (x: number, y: number, r: number, g: number, b: number) => {
  if (x < 0 || x >= sheetWidth || y < 0 || y >= sheetHeight) return;
  const i = (y * sheetWidth + x) * 4;
  rgba[i] = r;
  rgba[i + 1] = g;
  rgba[i + 2] = b;
  rgba[i + 3] = 255;
};

const drawHuman = (
  file: string,
  parts: readonly { readonly file: string; readonly frame: ReturnType<typeof findFrame> }[],
  paletteStem: string,
  originX: number,
  originY: number,
  scale: number,
) => {
  const palette = paletteOf(paletteStem);
  for (const part of parts) {
    const bmd = decodeBmd(readFileSync(part.file));
    const frame = decodeBobFrame(bmd, part.frame.bobId - bmd.firstBobId);
    const width = part.frame.rect.width;
    const height = part.frame.rect.height;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if ((frame.mask[y * width + x] ?? 0) === 0) continue;
        const index = frame.pixels[y * width + x] ?? 0;
        const r = palette[index * 3] ?? 0;
        const g = palette[index * 3 + 1] ?? 0;
        const b = palette[index * 3 + 2] ?? 0;
        const wx = part.frame.offsetX + x;
        const wy = part.frame.offsetY + y;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            put(originX + wx * scale + sx, originY + wy * scale + sy, r, g, b);
          }
        }
      }
    }
  }
};

const civilianBody = findFrame('cr_hum_body_00.indexed', -10, -27, 20, 34);
const civilianHead = findFrame('cr_hum_head_00.indexed', -9, -37, 20, 31);
drawHuman(
  'test-graphics/cr_hum_body_00.bmd',
  [
    { file: 'test-graphics/cr_hum_body_00.bmd', frame: civilianBody },
    { file: 'test-graphics/cr_hum_head_00.bmd', frame: civilianHead },
  ],
  'cr_hum_body_00.test_human_00',
  130,
  345,
  5,
);

const samuraiBody = findFrame('cr_hum_body_05.indexed', -13, -26, 23, 34);
const samuraiHead = findFrame('cr_hum_head_05.indexed', -11, -44, 23, 37);
drawHuman(
  'test-graphics/cr_hum_body_05.bmd',
  [
    { file: 'test-graphics/cr_hum_body_05.bmd', frame: samuraiBody },
    { file: 'test-graphics/cr_hum_head_05.bmd', frame: samuraiHead },
  ],
  'cr_hum_body_05.test_human_00',
  345,
  360,
  5,
);

const farm = decodeBmd(readFileSync('test-graphics/ls_houses_viking.bmd'));
const farmFrame = decodeBobFrame(farm, 60 - farm.firstBobId);
const farmPalette = paletteOf('ls_houses_viking.house01');
const farmScale = 2;
const farmX = 560;
const farmY = 135;
for (let y = 0; y < 150; y++) {
  for (let x = 0; x < 129; x++) {
    if ((farmFrame.mask[y * 129 + x] ?? 0) === 0) continue;
    const index = farmFrame.pixels[y * 129 + x] ?? 0;
    const r = farmPalette[index * 3] ?? 0;
    const g = farmPalette[index * 3 + 1] ?? 0;
    const b = farmPalette[index * 3 + 2] ?? 0;
    for (let sy = 0; sy < farmScale; sy++) {
      for (let sx = 0; sx < farmScale; sx++)
        put(farmX + x * farmScale + sx, farmY + y * farmScale + sy, r, g, b);
    }
  }
}

const png = await encodePng({ width: sheetWidth, height: sheetHeight, rgba });
writeFileSync('test-graphics/preview.png', png);
console.log(`test-graphics/preview.png: ${png.length} bytes`);
