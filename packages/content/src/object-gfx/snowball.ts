import { type ParticleRef, readSpriteAtlas, type SpriteLayer } from '@open-northland/render';
import { loadLayer, MissingAtlasError } from '../ir/load.js';

/** `WEAPON_MUNITION_TYPE_SNOWBALL` (`logicdefines.inc`). */
export const SNOWBALL_MUNITION = 3;

/**
 * Not a served stem: a derived family key for the one-frame crop below, so a projectile can draw from
 * the original snowball sheet without claiming the whole landscape atlas.
 */
export const SNOWBALL_LAYER = 'ls_xmas_snowballs.snowball';

/** The original's `snow ball` particle names no bob art; this is the sheet that holds a snowball. */
const SNOWBALL_ATLAS = 'ls_xmas_snowballs.xmas_snowballs';

/**
 * `ls_xmas_snowballs.bmd` frame 1 is a heap with one detached 9×8 snowball on its left edge. Crop just
 * that ball and centre it on the projectile anchor; the ball is already at the original's native size.
 */
const SNOWBALL_FRAME = 1;
const SNOWBALL_CROP = { x: 0, y: 10, width: 9, height: 8 } as const;
const SNOWBALL_OFFSET = { x: -4, y: -4 } as const;

/** The munition binding's pseudo-particle: one static frame, every heading draws the same round ball. */
export const SNOWBALL_PARTICLE: ParticleRef = {
  layer: SNOWBALL_LAYER,
  valencies: [[0]],
  loop: true,
  directional: false,
};

/**
 * Load the original snowball sheet and derive a single-frame layer around the detached ball. Returns
 * `undefined` when the atlas is not served so the pool can keep its round marker fallback.
 */
export async function loadSnowballLayer(): Promise<SpriteLayer | undefined> {
  try {
    const layer = await loadLayer(SNOWBALL_ATLAS);
    const frame = layer.atlas.frames.get(SNOWBALL_FRAME);
    if (frame === undefined) return undefined;
    const atlas = readSpriteAtlas(layer.atlas.width, layer.atlas.height, (add) => {
      add(
        0,
        frame.x + SNOWBALL_CROP.x,
        frame.y + SNOWBALL_CROP.y,
        SNOWBALL_CROP.width,
        SNOWBALL_CROP.height,
        SNOWBALL_OFFSET.x,
        SNOWBALL_OFFSET.y,
      );
    });
    return { source: layer.source, atlas };
  } catch (err) {
    if (err instanceof MissingAtlasError) return undefined;
    throw err;
  }
}
