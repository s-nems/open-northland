import {
  type ConversionTables,
  type ConvertedMap,
  joinSubMaps,
  type SubMapPlace,
} from '@open-northland/map-import';
import { type ConvertedCampaign, isCampaignStage } from './campaigns.js';
import { writeMapTree } from './maps/index.js';

export interface ShippedMaps {
  /** Every shipped map the content tree serves, base maps first, the joined targets left out. */
  readonly maps: readonly ConvertedMap[];
  /** Each joined target's place, by its id. */
  readonly joined: ReadonlyMap<string, SubMapPlace>;
}

/**
 * Joins the shipped maps' sub-mission targets into the maps that start them. A pair resolves among
 * the maps the game resolves it among: a campaign map's among its campaign's maps, a base map's among
 * every shipped map. A target joins only a parent of its own campaign, or a base parent when it is a
 * base map, and never when a stage shows it on the campaign screen.
 */
function joinShippedSubMaps(
  base: readonly ConvertedMap[],
  campaigns: readonly ConvertedCampaign[],
  tables: ConversionTables,
): ShippedMaps {
  const campaignOf = new Map(campaigns.flatMap((campaign) => campaign.maps.map((map) => [map, campaign])));
  const shipped = [...base, ...campaigns.flatMap((campaign) => campaign.maps)];
  return joinSubMaps(shipped, {
    poolOf: (parent) => campaignOf.get(parent)?.maps ?? shipped,
    joinable: (parent, target) => {
      const campaign = campaignOf.get(target);
      return (
        campaignOf.get(parent) === campaign &&
        (campaign === undefined || !isCampaignStage(campaign.source, target))
      );
    },
    tables,
    onWarning: (message) => console.warn(`[pipeline] ${message}`),
  });
}

/** Joins the shipped sub-maps and writes every shipped map into `<outDir>/maps/`. */
export async function writeShippedMaps(
  outDir: string,
  base: readonly ConvertedMap[],
  campaigns: readonly ConvertedCampaign[],
  tables: ConversionTables,
): Promise<ShippedMaps> {
  const shipped = joinShippedSubMaps(base, campaigns, tables);
  await writeMapTree(outDir, shipped.maps);
  return shipped;
}
