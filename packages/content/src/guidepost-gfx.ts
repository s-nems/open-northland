import { playerPaletteAtlasStem } from './ir/joins.js';

/** The scout's guidepost atlases: bob 0 the post, bobs 1..18 the direction board in ~20° angular steps
 *  around the post top. Each owner draws its own `ls_guidepost.player_NN` bake, baked rather than
 *  indexed+LUT so the bob's graded edge alpha survives; the `bridge01` bake is the single-colour
 *  fallback. */
export const GUIDEPOST_ATLAS_BAKED = 'ls_guidepost.bridge01';
export const guidepostPlayerAtlas = (player: number): string =>
  playerPaletteAtlasStem('ls_guidepost', player);
export const GUIDEPOST_POST_BOB = 0;
export const GUIDEPOST_BOARD_BOBS: readonly number[] = Array.from({ length: 18 }, (_, i) => i + 1);
