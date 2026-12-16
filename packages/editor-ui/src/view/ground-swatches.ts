import { fetchImageData } from '@open-northland/content/net';
import type { GroundRules } from '@open-northland/editor/terrain';
import { averagePatternColour, patternSrcRect, type TerrainTextureSet } from '@open-northland/render';
import { setAttribute, setColourVar } from '@open-northland/ui/parts/dom';
import { createStaticPictures } from '@open-northland/ui/static-picture';

/** How a ground shows in a palette: its own pattern, over its mean colour. */
export interface GroundSwatch {
  /** `0xRRGGBB`; none for a page that was not read. */
  readonly colour: number | undefined;
  /** The pattern alone as a picture URL, which a chip scales to cover itself; none for a page that was
   *  not read. A texture page packs unrelated patterns side by side, so a chip never shows the page. */
  readonly picture: string | undefined;
}

const pictures = createStaticPictures();
/** Void's swatch: a void cell takes the shade of the map's border, which draws it black whatever its
 *  pattern's texture (`shadeRule` of `@open-northland/map-format`). */
const VOID_SWATCH: GroundSwatch = { colour: 0x000000, picture: undefined };

/**
 * The swatch of each material a tool paints, as the ground's pages give it: the pattern the material
 * takes at the map's first cell, and void black as the map shows it. A material whose pattern the
 * texture set lacks has none. With `only`, the swatches of those materials alone, reading their pages
 * alone.
 */
export async function loadGroundSwatches(
  rules: Pick<GroundRules, 'materials' | 'patternAt' | 'rankOf'>,
  textures: Pick<TerrainTextureSet, 'groundFor'>,
  only?: readonly string[],
): Promise<ReadonlyMap<string, GroundSwatch>> {
  // Void is the last material.
  const voidMaterial = rules.materials.at(-1)?.name;
  const painted = rules.materials.filter(
    (material) =>
      material.tool !== null &&
      material.name !== voidMaterial &&
      (only === undefined || only.includes(material.name)),
  );
  const patterns = painted.map((material) =>
    textures.groundFor?.(rules.patternAt(rules.rankOf(material.name), 0, 0)),
  );
  const pageKeys = new Set(patterns.flatMap((pattern) => (pattern === undefined ? [] : [pattern.pageKey])));
  const pages = new Map<string, ImageData>();
  await Promise.all(
    [...pageKeys].map(async (key) => {
      const page = await fetchImageData(`/textures/${key}.png`);
      if (page !== null) pages.set(key, page);
    }),
  );
  const swatches = new Map<string, GroundSwatch>();
  if (voidMaterial !== undefined && (only === undefined || only.includes(voidMaterial)))
    swatches.set(voidMaterial, VOID_SWATCH);
  for (const [index, material] of painted.entries()) {
    const pattern = patterns[index];
    if (pattern === undefined) continue;
    const page = pages.get(pattern.pageKey);
    const rect = patternSrcRect(pattern.coordsA, pattern.coordsB);
    // The pattern's corners are inclusive, so it spans one texel past their difference.
    const width = rect.w + 1;
    const height = rect.h + 1;
    const picture =
      page === undefined
        ? null
        : pictures.picture(
            `${pattern.pageKey}:${rect.x}:${rect.y}:${width}:${height}`,
            width,
            height,
            (ctx) => ctx.putImageData(page, -rect.x, -rect.y, rect.x, rect.y, width, height),
          );
    swatches.set(material.name, {
      colour: page === undefined ? undefined : averagePatternColour(page.data, page.width, page.height, rect),
      picture: picture?.url,
    });
  }
  return swatches;
}

/** The picture each chip shows, as last set. */
const chipPictures = new WeakMap<HTMLElement, string>();

/** Shows `tile`'s ground as `swatches` give it, pressed when it is `chosen`. */
export function paintSwatch(
  tile: HTMLButtonElement,
  swatches: ReadonlyMap<string, GroundSwatch>,
  chosen: string,
): void {
  const material = tile.dataset.ground ?? '';
  const swatch = swatches.get(material);
  const chip = tile.firstElementChild;
  if (swatch !== undefined && chip instanceof HTMLElement) {
    if (swatch.colour !== undefined) setColourVar(chip, '--editor-ground', swatch.colour);
    // A data URL restyles its chip each time it is set, though it names the same picture.
    if (swatch.picture !== undefined && chipPictures.get(chip) !== swatch.picture) {
      chip.style.backgroundImage = `url("${swatch.picture}")`;
      chipPictures.set(chip, swatch.picture);
    }
  }
  setAttribute(tile, 'aria-pressed', String(material === chosen));
}
