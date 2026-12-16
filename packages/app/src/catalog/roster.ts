import { PLAYER_COLOR_NAMES } from '@open-northland/data';

/** The palette slug of the indexed (recolourable) atlas the human palette LUT is read through. */
export const INDEXED_CHARACTER_PALETTE = 'indexed';

export const PLAYER_COLOR_COUNT = PLAYER_COLOR_NAMES.length;

/**
 * One flat `0xRRGGBB` per player id for UI swatches, slot order = `PLAYER_COLOR_NAMES`. An
 * approximation: the real team colours exist only as band-limited ramps in the player palette recipes,
 * so each name gets one hand-picked representative at its `playerNN.pcx` or tone.
 */
export const PLAYER_SWATCH_COLORS: readonly number[] = [
  0x2f62d8, // blue
  0xd0342c, // red
  0xe6d33e, // yellow
  0x35c4d0, // cyan
  0x2f9e33, // green
  0x8a3fc4, // purple
  0x9a9a9a, // grey
  0xe6862a, // orange
  0x9fe62e, // neon
  0x2c2c2c, // black
  0x21d961, // spring (hue 140)
  0x14d9a8, // teal (hue 168)
  0x2e96e6, // azure (hue 205)
  0x5a46e0, // indigo (hue 250)
  0xd92cb0, // magenta (hue 312)
  0xe64887, // pink (hue 336)
  0x731726, // maroon
  0x172e73, // navy
  0xc8c27a, // khaki
  0x734829, // brown
  0x207327, // forest
  0x8c4a86, // plum
  0xf5f5f5, // white
  0xbc99ee, // lavender
];

/** The `ls_temp` atlas a player colour's signs, flags and markers draw from: the original's own
 *  `human_playerNN` (one-based) for 0-9, after that the one the pipeline's `convertSignPlayerAtlases`
 *  tones under the same name. */
export function playerSignAtlasStem(colorId: number): string {
  return `ls_temp.human_player${String(colorId + 1).padStart(2, '0')}`;
}

/** A player swatch as a CSS hex colour; unknown ids fall to black. */
export function playerSwatchHex(colorId: number): string {
  return `#${(PLAYER_SWATCH_COLORS[colorId] ?? 0).toString(16).padStart(6, '0')}`;
}
