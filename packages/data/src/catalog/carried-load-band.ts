/**
 * Where a woman's carried load is drawn apart from her dress. Project choice, not the original's: a
 * woman's body draws the load in the band her player recipe paints her dress with, so the original shows
 * food, crockery and the rest in the team colour. The pipeline moves each carry walk's load pixels of
 * {@link CarriedLoadBand.fromBand} into {@link CarriedLoadBand.band}, which the body draws nothing else
 * in, and the renderer paints that band with the good's colours.
 */
export interface CarriedLoadBand {
  /** The body library, every variant included, whose sheets carry the moved load. */
  readonly body: string;
  /** The library whose `[bobseq]` table lays out a body that ships none of its own. */
  readonly layout?: string;
  /** The walk without a load; each `<plainWalk>_<good>` carry walk draws the same body frame by frame. */
  readonly plainWalk: string;
  /** The dress band the load shares, which `woman_NN` paints in the team colour. */
  readonly fromBand: number;
  /** A band the body draws nothing in and no recipe of its look writes. */
  readonly band: number;
}

const WOMAN_PLAIN_WALK = 'human_woman_generic_walk';
const WOMAN_DRESS_BAND = 15;
const VIKING_WOMAN_BODY = 'cr_hum_body_10';

export const CARRIED_LOAD_BANDS: readonly CarriedLoadBand[] = [
  { body: VIKING_WOMAN_BODY, plainWalk: WOMAN_PLAIN_WALK, fromBand: WOMAN_DRESS_BAND, band: 12 },
  // The egyptian woman draws nothing of her own in bands 0, 5, 10, 14 and 15, and 0 is the one of
  // them no recipe of hers writes; band 12 is full of her body.
  {
    body: 'cr_hum_body_77',
    layout: VIKING_WOMAN_BODY,
    plainWalk: WOMAN_PLAIN_WALK,
    fromBand: WOMAN_DRESS_BAND,
    band: 0,
  },
];

/** The load band entry of body library `library` (variant suffix already stripped), if it has one. */
export function carriedLoadBandOf(library: string): CarriedLoadBand | undefined {
  return CARRIED_LOAD_BANDS.find((entry) => entry.body === library);
}
