import {
  type CustomGraphic,
  type CustomItem,
  type CustomPeople,
  encodeAtlasGeometry,
  type ServedBobAtlas,
} from '@open-northland/data';
import { indexedToGreyAlpha } from '@open-northland/formats/atlas/bake';
import { packIndexedBobAtlas, packShadowBobAtlas } from '@open-northland/formats/atlas/pack';
import { decodeAtlasPalette } from '@open-northland/formats/atlas/paletted-sheet';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { decodeBmd } from '@open-northland/formats/bmd/container';
import type { RgbaImage } from '@open-northland/formats/image';
import { pictureHeader } from '@open-northland/formats/picture-header';
import { decodeRgbaPng } from '@open-northland/formats/png';
import { diag } from '@open-northland/platform/log';
import { atlasSourceFromImageData, RecolouredPageSource } from '@open-northland/render';
import { registerLocalAtlasSource, registerLocalRecolouredPage } from '../atlas-sheet/index.js';
import { registerLocalBobAtlas } from '../bob-atlases.js';
import { itemGroundAtlasStem, itemGroundPictureAssets } from '../custom-items/ground.js';
import { readImageData } from '../net.js';

/** Reads the bytes of a map asset by id; null when the map does not hold it. */
export type MapGraphicAssetReader = (asset: string) => Promise<Uint8Array | null | undefined>;

interface GraphicTarget {
  body: boolean;
  shadow: boolean;
  /** Palette name to base64 palette; the first name wins when two entries repeat it. */
  readonly palettes: Map<string, string>;
}

/** Every graphic a map's custom peoples reference, merged by content-addressed asset id. */
function graphicTargets(peoples: readonly CustomPeople[] | undefined): Map<string, GraphicTarget> {
  const targets = new Map<string, GraphicTarget>();
  const add = (graphic: CustomGraphic): void => {
    let target = targets.get(graphic.asset);
    if (target === undefined) {
      target = { body: false, shadow: false, palettes: new Map() };
      targets.set(graphic.asset, target);
    }
    if (graphic.shadow) target.shadow = true;
    else target.body = true;
    for (const palette of graphic.palettes) {
      if (!target.palettes.has(palette.name)) target.palettes.set(palette.name, palette.palette);
    }
  };
  for (const people of peoples ?? []) {
    for (const graphic of people.settlerArt.graphics ?? []) add(graphic);
    for (const slot of people.settlerArt.slots ?? []) {
      for (const graphic of slot.graphics ?? []) add(graphic);
    }
    for (const look of people.buildings.looks) {
      if (look.custom !== undefined) add(look.custom);
    }
  }
  return targets;
}

/**
 * Registers a map's imported `.bmd` graphics and item ground pictures as local atlases before its
 * sprite sheets load. Each `.bmd` graphic is decoded once and its stems follow the served naming:
 * `<asset>.indexed` and `<asset>.<palette>` for bodies and heads, `<asset>.shadow` for shadows. A
 * graphic or picture that cannot be read is warned and skipped, so the rest of the map still draws.
 */
export async function registerMapGraphics(
  peoples: readonly CustomPeople[] | undefined,
  readAsset: MapGraphicAssetReader,
  items?: readonly CustomItem[],
): Promise<void> {
  const targets = graphicTargets(peoples);
  await Promise.all([
    ...[...targets].map(async ([asset, target]) => {
      try {
        const bytes = await readAsset(asset);
        if (bytes === null || bytes === undefined) {
          diag.warn('content', `custom graphic ${asset} has no file; its art is skipped`);
          return;
        }
        const decoded = decodeBmd(bytes);
        if (decoded.bobCount === 0) {
          diag.warn('content', `custom graphic ${asset} has no bobs; its art is skipped`);
          return;
        }
        if (target.body) registerBody(asset, decoded, target);
        if (target.shadow) registerShadow(asset, decoded);
      } catch (err) {
        diag.warn('content', `custom graphic ${asset} could not be read; its art is skipped`, err);
      }
    }),
    ...itemGroundPictureAssets(items).map(async (asset) => {
      try {
        const bytes = await readAsset(asset);
        if (bytes === null || bytes === undefined) {
          diag.warn('content', `item ground picture ${asset} has no file; its art is skipped`);
          return;
        }
        const image = await decodePicture(bytes);
        if (image === null) {
          diag.warn('content', `item ground picture ${asset} could not be decoded; its art is skipped`);
          return;
        }
        registerItemGround(asset, image);
      } catch (err) {
        diag.warn('content', `item ground picture ${asset} could not be read; its art is skipped`, err);
      }
    }),
  ]);
}

/** Reads a map picture as straight RGBA through the PNG decoder or the page's canvas. */
async function decodePicture(bytes: Uint8Array): Promise<RgbaImage | null> {
  const header = pictureHeader(bytes);
  if (header === null) return null;
  if (header.format === 'png') {
    try {
      return await decodeRgbaPng(bytes);
    } catch {
      // The canvas reads PNG variants the pure decoder does not.
    }
  }
  try {
    const image = await readImageData(new Blob([bytes.slice()]));
    return {
      width: image.width,
      height: image.height,
      rgba: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
    };
  } catch {
    return null;
  }
}

/** Registers one item ground picture as a single-frame RGBA atlas centred on the tile. */
function registerItemGround(asset: string, image: RgbaImage): void {
  if (image.width <= 0 || image.height <= 0) return;
  const imageName = `map-item-ground-${asset}`;
  const geometry = encodeAtlasGeometry({
    width: image.width,
    height: image.height,
    frames: [
      {
        bobId: 0,
        rect: { x: 0, y: 0, width: image.width, height: image.height },
        offsetX: -Math.floor(image.width / 2),
        offsetY: -Math.floor(image.height / 2),
      },
    ],
  });
  const rgba = new Uint8ClampedArray(image.rgba);
  registerLocalAtlasSource(imageName, 'rgba', () =>
    atlasSourceFromImageData(rgba, image.width, image.height, 'rgba'),
  );
  registerLocalBobAtlas(itemGroundAtlasStem(asset), { sheet: { image: imageName }, geometry });
}

function registerBody(asset: string, decoded: ReturnType<typeof decodeBmd>, target: GraphicTarget): void {
  const image = `map-${asset}`;
  const indexed = packIndexedBobAtlas(decoded);
  const geometry = encodeAtlasGeometry({
    width: indexed.manifest.width,
    height: indexed.manifest.height,
    frames: indexed.manifest.frames,
  });
  const grey = indexedToGreyAlpha(indexed.image);
  const sheet = sparseIndexedSheet(grey.pixels, grey.width, grey.height);
  registerLocalAtlasSource(image, 'indexed', () =>
    atlasSourceFromImageData(
      new Uint8ClampedArray(indexed.image.rgba),
      indexed.manifest.width,
      indexed.manifest.height,
      'indexed',
    ),
  );
  registerLocalRecolouredPage(image, async () => new RecolouredPageSource(sheet, grey.pixels));
  registerLocalBobAtlas(`${asset}.indexed`, { sheet: { image }, geometry });
  for (const [name, palette] of target.palettes) {
    try {
      decodeAtlasPalette(palette);
    } catch (err) {
      diag.warn('content', `custom graphic ${asset} palette ${name} is invalid; skipped`, err);
      continue;
    }
    const atlas: ServedBobAtlas = {
      sheet: { image, palette, imageEncoding: 'index-coverage-png' },
      geometry,
    };
    registerLocalBobAtlas(`${asset}.${name}`, atlas);
  }
}

function registerShadow(asset: string, decoded: ReturnType<typeof decodeBmd>): void {
  const image = `map-${asset}-shadow`;
  const shadow = packShadowBobAtlas(decoded);
  const geometry = encodeAtlasGeometry({
    width: shadow.manifest.width,
    height: shadow.manifest.height,
    frames: shadow.manifest.frames,
  });
  registerLocalAtlasSource(image, 'rgba', () =>
    atlasSourceFromImageData(
      new Uint8ClampedArray(shadow.image.rgba),
      shadow.manifest.width,
      shadow.manifest.height,
      'rgba',
    ),
  );
  registerLocalBobAtlas(`${asset}.shadow`, { sheet: { image }, geometry });
}
