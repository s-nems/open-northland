import {
  type CustomGraphic,
  type CustomPeople,
  encodeAtlasGeometry,
  type ServedBobAtlas,
} from '@open-northland/data';
import { indexedToGreyAlpha } from '@open-northland/formats/atlas/bake';
import { packIndexedBobAtlas, packShadowBobAtlas } from '@open-northland/formats/atlas/pack';
import { decodeAtlasPalette } from '@open-northland/formats/atlas/paletted-sheet';
import { sparseIndexedSheet } from '@open-northland/formats/atlas/sparse-sheet';
import { decodeBmd } from '@open-northland/formats/bmd/container';
import { diag } from '@open-northland/platform/log';
import { atlasSourceFromImageData, RecolouredPageSource } from '@open-northland/render';
import { registerLocalAtlasSource, registerLocalRecolouredPage } from '../atlas-sheet/index.js';
import { registerLocalBobAtlas } from '../bob-atlases.js';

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
 * Registers a map's imported `.bmd` graphics as local atlases before its sprite sheets load. Each
 * graphic is decoded once and its stems follow the served naming: `<asset>.indexed` and
 * `<asset>.<palette>` for bodies and heads, `<asset>.shadow` for shadows. A graphic that cannot be
 * read is warned and skipped, so the rest of the map still draws.
 */
export async function registerMapGraphics(
  peoples: readonly CustomPeople[] | undefined,
  readAsset: MapGraphicAssetReader,
): Promise<void> {
  const targets = graphicTargets(peoples);
  await Promise.all(
    [...targets].map(async ([asset, target]) => {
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
  );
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
