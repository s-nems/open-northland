import { Container } from 'pixi.js';
import { litUp } from '../../data/lighting/light-sites.js';
import { SelectionSprite } from '../selection/sprite-effect.js';
import { worldBatched } from '../world-batch/batcher.js';
import { steppedShare } from './night-mask.js';
import type { PaintedOpenings } from './opening-page.js';

/** The packed `aNight` of a texel the night leaves in its own colour. */
const FULLY_LIT = 1;

/** The lit openings of one drawn body, marked in the night's lit mask so it leaves them bright. The caller
 *  stands {@link container} on the body's draw anchor, over the body. */
export class OpeningSprites {
  readonly container = new Container();
  private readonly sprites: SelectionSprite[];
  private readonly shares: number[];

  constructor(pictures: readonly PaintedOpenings[], scale: number) {
    this.sprites = pictures.map(({ texture, left, top }) => {
      const sprite = worldBatched(new SelectionSprite(texture));
      sprite.position.set(left * scale, top * scale);
      sprite.scale.set(scale);
      sprite.nightLit = FULLY_LIT;
      sprite.alpha = 0;
      return sprite;
    });
    this.shares = pictures.map(() => 0);
    if (this.sprites.length > 0) this.container.addChild(...this.sprites);
  }

  /** Show the openings under a night `level`, each group from its own point of the dusk, as far as
   *  `fade` leaves the body drawn. */
  light(seed: number, level: number, fade = 1): void {
    this.sprites.forEach((sprite, group) => {
      const share = steppedShare(litUp(seed, level, group) * fade);
      if (share === this.shares[group]) return;
      this.shares[group] = share;
      sprite.alpha = share;
    });
  }

  /** Free the nodes; a body destroyed with its container took them already. */
  destroy(): void {
    if (!this.container.destroyed) this.container.destroy({ children: true });
  }
}
