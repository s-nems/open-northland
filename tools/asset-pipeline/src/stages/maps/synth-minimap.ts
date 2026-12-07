import {
  type GfxPattern,
  type HarvestJoinPipeline,
  type HarvestJoinRecord,
  harvestObjectsByEditName,
  type TerrainPattern,
} from '@open-northland/data';
import type { RgbaImage } from '@open-northland/formats/image';
import { encodePng } from '@open-northland/formats/png';
import {
  averagePatternColour,
  cellColourResolver,
  cellColoursFromGround,
  type MinimapFeature,
  type MinimapObjects,
  mapPreviewSize,
  minimapFeatureOfGood,
  minimapObjectLanes,
  minimapScene,
  patternSrcRect,
  rasterizeMinimap,
  type SceneTerrain,
  texturePageKey,
} from '@open-northland/render/data';

/**
 * Fill for cells whose lanes and typeId both resolve no colour, a deliberate divergence from the
 * browser preview's `flatTileColour` palette, which lives outside the pure seam.
 */
const UNRESOLVED_CELL_COLOUR = 0x18222e;

export interface MinimapSynthesizerSources {
  /** The extracted `[GfxPattern]` table - the ground-lane name → texture/UV join. */
  readonly gfxPatterns: readonly GfxPattern[];
  /** The per-typeId representative bindings - their `debugColor` is the laneless fallback. */
  readonly terrainPatterns: readonly TerrainPattern[];
  /** Read an emitted `text_NNN` page back as RGBA; null when the page was never emitted. */
  readonly readPage: (pageKey: string) => Promise<RgbaImage | null>;
  /** The `[GfxLandscape]` records and gathering pipelines that name a placed object's harvested good. */
  readonly landscapeGfx: readonly HarvestJoinRecord[];
  readonly gatheringPipeline: readonly HarvestJoinPipeline[];
}

/** The minimap feature each placed object `EditName` draws as, through the good it is harvested for. */
export function minimapFeatureByEditName(
  sources: Pick<MinimapSynthesizerSources, 'landscapeGfx' | 'gatheringPipeline'>,
): (editName: string) => MinimapFeature | undefined {
  const harvest = harvestObjectsByEditName(sources.landscapeGfx, sources.gatheringPipeline);
  return (editName) => {
    const goodId = harvest.get(editName)?.goodId;
    return goodId === undefined ? undefined : minimapFeatureOfGood(goodId);
  };
}

/** What a minimap is drawn from: a decoded `map.dat`'s lanes, or a format map's terrain lowered over
 *  the content. */
export type MinimapTerrain = Pick<
  SceneTerrain,
  'width' | 'height' | 'typeIds' | 'ground' | 'elevation' | 'brightness'
> & { readonly objects?: MinimapObjects | undefined };

/**
 * Builds the per-run synthesizer: pattern mean colours and page pixels are memoised across maps, so
 * each referenced page is read and averaged once. The returned function yields undefined when the map
 * carries no ground lanes or no lane pattern resolves a colour.
 */
export function createMinimapSynthesizer(
  sources: MinimapSynthesizerSources,
): (terrain: MinimapTerrain) => Promise<Uint8Array | undefined> {
  const patternByName = new Map<string, GfxPattern>();
  for (const row of sources.gfxPatterns) {
    if (row.editName !== undefined && row.texture !== undefined) patternByName.set(row.editName, row);
  }
  const typeColours = new Map<number, number>();
  for (const row of sources.terrainPatterns) {
    const rgb = row.debugColor;
    if (rgb !== undefined) {
      typeColours.set(row.typeId, ((rgb[0] & 0xff) << 16) | ((rgb[1] & 0xff) << 8) | (rgb[2] & 0xff));
    }
  }
  const featureOf = minimapFeatureByEditName(sources);
  const pages = new Map<string, Promise<RgbaImage | null>>();
  const readPage = (key: string): Promise<RgbaImage | null> => {
    let page = pages.get(key);
    if (page === undefined) {
      page = sources.readPage(key);
      pages.set(key, page);
    }
    return page;
  };
  const colours = new Map<string, Promise<number | undefined>>();
  const colourOf = (name: string): Promise<number | undefined> => {
    let colour = colours.get(name);
    if (colour === undefined) {
      colour = (async () => {
        const pattern = patternByName.get(name);
        if (
          pattern?.texture === undefined ||
          pattern.coordsA === undefined ||
          pattern.coordsB === undefined
        ) {
          return undefined;
        }
        const page = await readPage(texturePageKey(pattern.texture));
        if (page === null) return undefined;
        const rect = patternSrcRect(pattern.coordsA, pattern.coordsB);
        return averagePatternColour(page.rgba, page.width, page.height, rect);
      })();
      colours.set(name, colour);
    }
    return colour;
  };

  return async (terrain) => {
    const ground = terrain.ground;
    if (ground === undefined) return undefined;
    const laneColours = await Promise.all(ground.patterns.map(colourOf));
    if (!laneColours.some((colour) => colour !== undefined)) return undefined;
    const cellColours = cellColoursFromGround(
      ground,
      terrain.width * terrain.height,
      (index) => laneColours[index],
    );
    const { width, height } = mapPreviewSize(terrain.width, terrain.height);
    const scene = minimapScene(
      terrain,
      cellColourResolver(cellColours, (typeId) => typeColours.get(typeId) ?? UNRESOLVED_CELL_COLOUR),
      terrain.objects === undefined
        ? undefined
        : minimapObjectLanes(terrain.width, terrain.height, terrain.objects, featureOf),
    );
    const rgba = rasterizeMinimap(scene, width, height);
    return encodePng({ width, height, rgba });
  };
}
