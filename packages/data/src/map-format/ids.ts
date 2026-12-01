import { z } from 'zod';
import { MAP_PLAYER_SLOTS } from '../schema/maps/terrain/layers.js';
import { ID_DIGITS } from './module-limits.js';
import { Int32 } from './values.js';

/** `n` of a numbered id: a decimal integer without leading zeros, at most {@link ID_DIGITS} digits. */
const ID_NUMBER = `(0|[1-9][0-9]{0,${ID_DIGITS - 1}})`;

/** An id `<prefix><n>`, typed as the template literal the editor names it by. */
function numberedId<const Prefix extends string>(prefix: Prefix) {
  return z.templateLiteral([prefix, z.number()]).check(z.regex(new RegExp(`^${prefix}${ID_NUMBER}$`)));
}

/** The most characters a map's id holds. */
export const MAP_ID_LENGTH = 128;

/** A map's id: the folder slug of a converted original, or the lowercase UUID v4 an editor or
 *  generator map gets, which the slug form also admits. */
export const MapId = z.string().regex(new RegExp(`^[a-z0-9_-]{1,${MAP_ID_LENGTH}}$`));
export type MapId = z.infer<typeof MapId>;

export const SubMapId = numberedId('s');
export type SubMapId = z.infer<typeof SubMapId>;
/** The campaign number a lowered `StartSubMission` names a sub-map of its own map by, with the
 *  sub-map's place in the map's list, counted from 1, as its mission number. */
export const SUB_MAP_CAMPAIGN_ID = 2 ** 31 - 1;
/** A separate map by the campaign and mission numbers its listing carries; the sub-map campaign
 *  number is lowering's alone. */
export const CampaignPair = z.strictObject({
  campaign: Int32.refine((campaign) => campaign !== SUB_MAP_CAMPAIGN_ID, 'reserved for sub-maps'),
  mission: Int32,
});
export const RuleId = numberedId('r');
export type RuleId = z.infer<typeof RuleId>;
export const FolderId = numberedId('f');
export type FolderId = z.infer<typeof FolderId>;
export const PointId = numberedId('p');
export type PointId = z.infer<typeof PointId>;
export const AreaId = numberedId('a');
export type AreaId = z.infer<typeof AreaId>;
export const SquareId = numberedId('sq');
export type SquareId = z.infer<typeof SquareId>;
export const GroupId = numberedId('g');
export type GroupId = z.infer<typeof GroupId>;
export const UnitId = numberedId('u');
export type UnitId = z.infer<typeof UnitId>;
export const TributeId = numberedId('tr');
export type TributeId = z.infer<typeof TributeId>;
export const SignalId = numberedId('sg');
export type SignalId = z.infer<typeof SignalId>;
/** Its `n` is the string id the lowered program uses. */
export const TextId = numberedId('t');
export type TextId = z.infer<typeof TextId>;
/** Its `n` is the cutscene id the lowered program uses. */
export const PageId = numberedId('pg');
export type PageId = z.infer<typeof PageId>;

export const MAX_LABEL_CHARS = 256;

/** The name an author gives a page, rule, place or other thing of the map, which the player never sees. */
export const Label = z.string().min(1).max(MAX_LABEL_CHARS);

/** How many hex digits of its bytes' SHA-256 name an asset. */
export const ASSET_ID_HEX_DIGITS = 16;
/** The first lowercase hex digits of the SHA-256 of the asset's stored bytes. */
export const AssetId = z.string().regex(new RegExp(`^[0-9a-f]{${ASSET_ID_HEX_DIGITS}}$`));
export type AssetId = z.infer<typeof AssetId>;

/** The highest seat: seats are the script numbers 0..15, one per sim player. */
export const SEAT_MAX = MAP_PLAYER_SLOTS - 1;
export const Seat = z.number().int().min(0).max(SEAT_MAX);
export type Seat = z.infer<typeof Seat>;

/** The script player every named seat form stands for. */
export const NAMED_SEAT_PLAYER = 20;
/** The mission object id `'untagged'` stands for in a group field. */
export const UNTAGGED_GROUP_NUMBER = 0;
/** The mission object id `'keep'` stands for in a `BuildHumans` goal: the one id the goal leaves its
 *  matches' ids alone for (reading). */
export const KEEP_GROUP_NUMBER = 12345;

/** The number of a numbered id: `12` of `t12`. */
export function idNumber(id: string): number {
  return Number(id.replace(/^\D+/, ''));
}

/** A seat, or a named form of script player 20 where the game reads 20 that way: `wild` the owner of
 *  wild animals, `every` every existing player, `any` any player. */
export function seatOr<const Form extends 'wild' | 'every' | 'any'>(form: Form) {
  return z.union([Seat, z.literal(form)]);
}
