import { SelectionSprite } from '../../src/gpu/selection/sprite-effect.js';

/** The packed blood a drawn element shows; 0 for one that takes none. */
export const bloodOf = (sprite: object): number =>
  sprite instanceof SelectionSprite ? sprite.bloodEffect : 0;
