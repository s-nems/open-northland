import { Container, type Texture } from 'pixi.js';
import type { BodyLights } from '../../data/lighting/night-openings.js';
import { SelectionSprite } from '../selection/sprite-effect.js';
import { worldBatched } from '../world-batch/batcher.js';
import { OPENING_PAD } from './opening-page.js';

/** A share is drawn in steps of this, so a fade repacks an opening's quad only when it shows. */
const SHARE_STEPS = 64;
/** The packed `aNight` of a texel the night leaves in its own colour. */
const FULLY_LIT = 1;

/** The lit openings of one drawn body, marked in the night's lit mask so it leaves them bright. The caller
 *  stands {@link container} on the body's draw anchor, over the body. */
export class OpeningSprites {
  readonly container = new Container();
  private readonly sprites: SelectionSprite[] = [];
  private share = 0;

  /** `textures`: one per opening of `lights`, as `OpeningPages` paints them. */
  constructor(lights: BodyLights, textures: readonly Texture[], scale: number) {
    textures.forEach((texture, i) => {
      const bounds = lights.openings[i]?.bounds;
      if (bounds === undefined) return;
      const sprite = worldBatched(new SelectionSprite(texture));
      sprite.position.set((bounds.left - OPENING_PAD) * scale, (bounds.top - OPENING_PAD) * scale);
      sprite.scale.set(scale);
      sprite.nightLit = FULLY_LIT;
      sprite.alpha = 0;
      this.sprites.push(sprite);
      this.container.addChild(sprite);
    });
  }

  /** Show the openings at `share` of their light, 0..1. */
  light(share: number): void {
    const stepped = Math.round(share * SHARE_STEPS) / SHARE_STEPS;
    if (stepped === this.share) return;
    this.share = stepped;
    for (const sprite of this.sprites) sprite.alpha = stepped;
  }

  /** Free the nodes; a body destroyed with its container took them already. */
  destroy(): void {
    if (!this.container.destroyed) this.container.destroy({ children: true });
  }
}
