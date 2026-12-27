import { type Campaign, CampaignIndex } from '@open-northland/data';
import { diag } from '@open-northland/platform/log';
import { fetchJsonOrNull } from '../net.js';
import { contentFetch, contentUrl } from '../url.js';

/** A campaign with the frame its bare picture shows under, for a `framed` one. */
export interface FramedCampaign extends Campaign {
  readonly frame?: string | undefined;
}

/** What the data pack ships: its campaigns in display order and the frame of a bare picture. */
export interface ShippedCampaigns {
  readonly campaigns: readonly FramedCampaign[];
  readonly frame: string | undefined;
}
const NONE_SHIPPED: ShippedCampaigns = { campaigns: [], frame: undefined };

/** The data pack's campaigns. A missing, drifted or wrong-version index reads as none installed. */
export async function loadShippedCampaigns(): Promise<ShippedCampaigns> {
  const value = await fetchJsonOrNull<unknown>('/campaigns-index.json', contentFetch);
  if (value === null) return NONE_SHIPPED;
  const parsed = CampaignIndex.safeParse(value);
  if (!parsed.success) {
    diag.warn('content', 'campaigns-index.json does not match its schema; no campaign is offered', {
      issues: parsed.error.issues.slice(0, 1),
    });
    return NONE_SHIPPED;
  }
  const { frame } = parsed.data;
  const campaigns = [...parsed.data.campaigns]
    .sort((a, b) => a.order - b.order)
    .map((campaign) => (campaign.framed === true ? { ...campaign, frame } : campaign));
  return { campaigns, frame };
}

/** The URL of a campaign's picture: a shipped one by its content path, a player's own by the object URL it
 *  was read into. */
export function campaignPictureUrl(picture: string): string {
  return picture.startsWith('/') ? contentUrl(picture) : picture;
}
