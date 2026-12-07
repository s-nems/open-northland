import type { CampaignIndex } from '@open-northland/data';
import type { ConversionTables, MapDatTerrainFile } from '@open-northland/map-import';
import type { CampaignSource } from '../../../../scripts/data-pack.mjs';
import type { SourceRoots } from '../../src/roots.js';
import { convertCampaignMaps, writeCampaignIndex } from '../../src/stages/campaigns.js';
import {
  convertMapDatTree,
  type MapDatConversion,
  summarizeConversion,
} from '../../src/stages/maps/index.js';
import { writeShippedMaps } from '../../src/stages/sub-maps.js';

type Minimap = (terrain: MapDatTerrainFile) => Promise<Uint8Array | undefined>;

/** The base maps of `roots` as the pipeline ships them without a campaign: converted, joined and
 *  written into `outDir`; one summary per shipped map. */
export async function shipBaseMaps(
  roots: SourceRoots,
  outDir: string,
  tables: ConversionTables,
  minimap?: Minimap,
): Promise<MapDatConversion[]> {
  const shipped = await writeShippedMaps(
    outDir,
    await convertMapDatTree(roots, tables, minimap),
    [],
    [],
    tables,
  );
  return shipped.maps.map(summarizeConversion);
}

/** The pack's campaigns as the pipeline ships them beside no base map: their maps written into
 *  `outDir` and their index; one summary per shipped map. */
export async function shipCampaigns(
  roots: SourceRoots,
  packRoot: string,
  campaigns: readonly CampaignSource[],
  outDir: string,
  baseMapIds: ReadonlySet<string>,
  tables: ConversionTables,
): Promise<{ readonly maps: readonly MapDatConversion[]; readonly index: CampaignIndex }> {
  const converted = await convertCampaignMaps(roots, packRoot, campaigns, baseMapIds, tables);
  const shipped = await writeShippedMaps(outDir, [], converted, [], tables);
  const index = await writeCampaignIndex(roots, packRoot, outDir, converted, shipped.joined);
  return { maps: shipped.maps.map(summarizeConversion), index };
}
